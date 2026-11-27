"use strict";
// Posts públicos das casas pelo Instagram Graph API (Business Discovery), a forma oficial da Meta.
// Precisa: conta Instagram Profissional (Business/Creator) do dono do app ligada a uma Página do Facebook,
// um app na Meta com instagram_basic + pages_show_list (+ pages_read_engagement), o IG_USER_ID dessa conta
// e um token de longa duração (IG_TOKEN). A casa precisa ter conta Profissional e pública.
const { extractEvent } = require("./ptdate");

function discoveryUrl(cfg, handle) {
  const fields = `business_discovery.username(${handle}){username,name,profile_picture_url,media.limit(${cfg.postsPerAccount}){id,caption,timestamp,permalink,media_type,media_url,thumbnail_url}}`;
  return `https://graph.facebook.com/${cfg.graphVersion}/${encodeURIComponent(cfg.igUserId)}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(cfg.token)}`;
}

// Transforma os posts em eventos quando a legenda tem data futura (ou de hoje).
function postsToEvents(venue, media, now) {
  const out = [];
  for (const p of media || []) {
    if (!p.caption) continue;
    const posted = new Date(p.timestamp);
    const ev = extractEvent(p.caption, posted, now);
    if (!ev) continue;
    const end = ev.end || new Date(ev.start.getTime() + 6 * 3600e3);
    if (end < now) continue;
    out.push({
      id: "ig-" + p.id, title: ev.title || venue.name, start: ev.start.toISOString(), end: ev.end ? ev.end.toISOString() : null, hasTime: ev.hasTime,
      venue: venue.id, place: venue.name, addr: venue.addr, pos: venue.pos,
      image: p.media_type === "VIDEO" ? (p.thumbnail_url || null) : (p.media_url || null),
      text: p.caption.slice(0, 600), postedAt: posted.toISOString(),
      source: { kind: "instagram", name: "@" + venue.instagram, url: p.permalink },
    });
  }
  return out;
}

async function run(cfg, http, venues, now = new Date()) {
  if (!cfg.igUserId || !cfg.token) { const e = new Error("faltam IG_USER_ID e IG_TOKEN"); e.disabled = true; throw e; }
  const withIg = venues.filter(v => v.instagram);
  if (!withIg.length) { const e = new Error("nenhuma casa com @ do Instagram em venues.json"); e.disabled = true; throw e; }
  const events = [], perAccount = {};
  for (const v of withIg) {
    try {
      const j = await http.json(discoveryUrl(cfg, v.instagram));
      if (j.error) throw new Error(j.error.message || "erro da Meta");
      const bd = j.business_discovery || {};
      const media = (bd.media && bd.media.data) || [];
      const evs = postsToEvents(v, media, now);
      events.push(...evs);
      perAccount[v.instagram] = { ok: true, posts: media.length, events: evs.length };
    } catch (e) { perAccount[v.instagram] = { ok: false, error: e.message }; }
  }
  if (!Object.values(perAccount).some(a => a.ok)) throw new Error("nenhuma conta lida: " + JSON.stringify(perAccount));
  return { events, perAccount };
}

module.exports = { run, postsToEvents, discoveryUrl };
