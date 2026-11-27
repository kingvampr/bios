"use strict";
// Eventos do Sympla pela API oficial. A API do Sympla só lista os eventos do próprio produtor,
// então cada casa que quiser aparecer gera um token no painel dela (Minha Conta > Integrações)
// e ele entra em SYMPLA_TOKENS no formato "gold:TOKEN1,salento:TOKEN2".

function parseTokens(s) {
  const out = [];
  for (const part of String(s || "").split(",")) {
    const i = part.indexOf(":"); if (i < 1) continue;
    out.push({ venue: part.slice(0, i).trim(), token: part.slice(i + 1).trim() });
  }
  return out;
}

const toISO = s => { if (!s) return null; const d = new Date(String(s).replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? "" : "-03:00")); return isNaN(d) ? null : d.toISOString(); };

async function run(cfg, http, venues, now = new Date()) {
  const tokens = parseTokens(cfg.tokens);
  if (!tokens.length) { const e = new Error("nenhum token de produtor em SYMPLA_TOKENS"); e.disabled = true; throw e; }
  const events = [], perVenue = {};
  for (const { venue, token } of tokens) {
    const v = venues.find(x => x.id === venue) || { id: venue, name: venue };
    try {
      const j = await http.json("https://api.sympla.com.br/public/v4/events?published=true&page_size=100&field_sort=start_date&sort=ASC&from=" + now.toISOString().slice(0, 10), { headers: { s_token: token } });
      const list = j.data || [];
      let n = 0;
      for (const e of list) {
        const start = toISO(e.start_date), end = toISO(e.end_date);
        if (!start || new Date(end || start) < now || e.cancelled) continue;
        n++;
        events.push({
          id: "sympla-" + e.id, title: e.name, start, end, hasTime: true,
          venue: v.id, place: (e.address && e.address.name) || v.name, addr: v.addr || null, pos: v.pos || null,
          image: e.image || null, text: null, postedAt: null,
          source: { kind: "sympla", name: "Sympla", url: e.url },
        });
      }
      perVenue[venue] = { ok: true, events: n };
    } catch (e) { perVenue[venue] = { ok: false, error: e.message }; }
  }
  if (!Object.values(perVenue).some(a => a.ok)) throw new Error("nenhum produtor lido: " + JSON.stringify(perVenue));
  return { events, perVenue };
}

module.exports = { run, parseTokens };
