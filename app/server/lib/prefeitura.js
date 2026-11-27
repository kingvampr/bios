"use strict";
// Notícias do site da Prefeitura do Rio Grande. Lê a página inicial e a de notícias,
// pega os links de notícia e depois abre cada notícia para ler data, resumo e imagem.

const RX_EV = /festa|festival|show|evento|carnaval|natal|r[eé]veillon|virada|feira|programa[cç][aã]o|apresenta|concerto|desfile|corrida|campeonato|torneio|copa|mostra|exposi[cç]|semana d|encontro|celebra|anivers[aá]rio|iemanj|navegantes|cultura|teatro|cinema|oficina|vacina[cç]|mutir[aã]o|sarau|baile|bloco|ver[aã]o/i;
const RX_AV = /interdi|desvio|tr[aâ]nsito|bloqueio|[oô]nibus|transporte coletivo|itiner[aá]rio|obra|alerta|defesa civil|falta d.[aá]gua|abastecimento|energia el|temporal|ciclone|suspens|hor[aá]rio especial|tarifa|passagem/i;

const decodeEnt = t => t.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
const clean = t => decodeEnt(String(t || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const sentence = t => (t && t === t.toUpperCase() && /[A-Z]/.test(t)) ? t.charAt(0) + t.slice(1).toLowerCase() : t;

function parseList(html, base) {
  const out = new Map();
  const rx = /<a\b[^>]*href\s*=\s*["']([^"']*(?:\/noticia\/\d+|noticias\/detalhes\+)[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rx.exec(html))) {
    let url;
    try { url = new URL(decodeEnt(m[1]), base); } catch { continue; }
    if (!/(^|\.)riogrande\.rs\.gov\.br$/i.test(url.hostname)) continue;
    url.protocol = "https:"; if (!url.hostname.startsWith("www.")) url.hostname = "www." + url.hostname;
    const idm = url.pathname.match(/\/noticia\/(\d+)/) || url.pathname.match(/detalhes\+([0-9a-f]+)/i);
    if (!idm) continue;
    let title = url.searchParams.get("titulo") || clean(m[2]);
    if (!title || title.length < 12) { const slug = url.pathname.match(/,,([^/]+?)\.html/); if (slug) title = slug[1].replace(/-/g, " "); }
    if (!title || title.length < 12) continue;
    const id = idm[1], prev = out.get(id);
    if (!prev || title.length > prev.title.length) out.set(id, { id, title: sentence(title.trim()), url: url.href });
  }
  return [...out.values()];
}

function meta(html, prop) {
  const re = new RegExp(`<meta[^>]+(?:property|name)\\s*=\\s*["']${prop}["'][^>]*>`, "i"), tag = html.match(re);
  if (!tag) return null;
  const c = tag[0].match(/content\s*=\s*["']([^"']*)["']/i);
  return c ? decodeEnt(c[1]).trim() : null;
}

// Data da notícia: meta article:published_time, <time datetime>, ou a primeira dd/mm/aaaa do texto.
function parseArticle(html, url) {
  let date = meta(html, "article:published_time") || meta(html, "date");
  if (!date) { const t = html.match(/<time[^>]+datetime\s*=\s*["']([^"']+)["']/i); if (t) date = t[1]; }
  if (!date) {
    const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ");
    const d = body.match(/\b(\d{2})\/(\d{2})\/(20\d{2})\b/);
    if (d) date = `${d[3]}-${d[2]}-${d[1]}`;
  }
  let iso = null;
  if (date) { const p = new Date(/^\d{4}-\d{2}-\d{2}$/.test(date) ? date + "T12:00:00-03:00" : date); if (!isNaN(p)) iso = p.toISOString(); }
  let image = meta(html, "og:image");
  if (image) { try { image = new URL(image, url).href; } catch { image = null; } }
  const desc = meta(html, "og:description") || meta(html, "description");
  const title = meta(html, "og:title");
  return { date: iso, image: image || null, summary: desc ? clean(desc).slice(0, 280) : null, title: title ? sentence(clean(title)) : null };
}

function classify(n) {
  const t = n.title + " " + (n.summary || "");
  return { ...n, kind: RX_AV.test(n.title) ? "aviso" : RX_EV.test(t) ? "evento" : "noticia" };
}

async function run(cfg, http, prev) {
  const found = new Map();
  const errors = [];
  for (const page of cfg.pages) {
    try { for (const n of parseList(await http.text(page), page)) if (!found.has(n.id)) found.set(n.id, n); }
    catch (e) { errors.push(`${page}: ${e.message}`); }
  }
  if (!found.size) throw new Error("nenhuma notícia lida (" + errors.join("; ") + ")");
  const known = new Map((prev || []).map(n => [n.id, n]));
  const list = [...found.values()].sort((a, b) => (+b.id || 0) - (+a.id || 0) || b.id.localeCompare(a.id));
  const out = [];
  let read = 0;
  for (const n of list) {
    const k = known.get(n.id);
    if (k && k.date) { out.push({ ...k, title: n.title.length > k.title.length ? n.title : k.title }); continue; }
    if (read >= cfg.articlesToRead) { out.push(classify({ ...n, date: null, image: null, summary: null })); continue; }
    read++;
    try {
      const a = parseArticle(await http.text(n.url), n.url);
      out.push(classify({ ...n, title: a.title && a.title.length >= n.title.length ? a.title : n.title, date: a.date, image: a.image, summary: a.summary }));
    } catch (e) { out.push(classify({ ...n, date: null, image: null, summary: null })); }
  }
  out.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (+b.id || 0) - (+a.id || 0));
  return out.slice(0, 60).map(n => ({ ...n, source: { kind: "prefeitura", name: "Prefeitura do Rio Grande", url: n.url } }));
}

module.exports = { run, parseList, parseArticle, classify };
