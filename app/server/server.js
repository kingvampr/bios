"use strict";
// Rio Grande com você — servidor de dados.
// Junta as fontes reais (GTFS e GTFS-Realtime da operadora, site da prefeitura, Instagram, Sympla e
// cadastros manuais com link da fonte) e entrega JSON pronto para o app. Cada item tem "source" e
// cada fonte tem estado em /v1/status. Nada é inventado: fonte sem acesso fica "desligada".
//
// Uso: node server.js            (lê config.json, venues.json e variáveis de ambiente)
//      PORT=8787 GTFS_URL=... IG_TOKEN=... node server.js

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const crypto = require("node:crypto");

const ROOT = __dirname;
const DATA = process.env.DATA_DIR || path.join(ROOT, "data");
const WEB = process.env.WEB_DIR || path.join(ROOT, "..", "dist");
fs.mkdirSync(DATA, { recursive: true });

// ---------- configuração ----------
function resolveEnv(v) {
  if (typeof v === "string" && v.startsWith("env:")) return process.env[v.slice(4)] || null;
  if (Array.isArray(v)) return v.map(resolveEnv);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveEnv(x)]));
  return v;
}
const CFG = resolveEnv(JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8")));
const PORT = +(process.env.PORT || CFG.port || 8787);
// As casas ficam em data/venues.json (o mesmo arquivo vai dentro do app).
const loadVenues = () => { for (const f of [path.join(WEB, "data", "venues.json"), path.join(ROOT, "..", "data", "venues.json")]) { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch {} } return []; };

// ---------- armazenamento simples em arquivo ----------
const readJSON = (name, def) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, name), "utf8")); } catch { return def; } };
const writeJSON = (name, obj) => { const f = path.join(DATA, name); fs.writeFileSync(f + ".tmp", JSON.stringify(obj)); fs.renameSync(f + ".tmp", f); };

// ---------- HTTP de saída ----------
const UA = "RioGrandeComVoce/1.0 (+app de transporte e agenda da cidade)";
async function fetchRaw(url, { headers = {}, timeout = 20000 } = {}) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, ...headers }, signal: ctl.signal, redirect: "follow" });
    if (!r.ok) { const e = new Error(`HTTP ${r.status} em ${new URL(url).host}`); e.status = r.status; throw e; }
    return r;
  } catch (e) { if (e.name === "AbortError") throw new Error("tempo esgotado em " + new URL(url).host); throw e; }
  finally { clearTimeout(t); }
}
const net = {
  text: async (u, o) => (await fetchRaw(u, o)).text(),
  json: async (u, o) => (await fetchRaw(u, o)).json(),
  buffer: async (u, o) => Buffer.from(await (await fetchRaw(u, o)).arrayBuffer()),
};

// ---------- fontes ----------
const S = {}; // estado por fonte
function source(id, label, everyMs, job) {
  S[id] = { id, label, state: "iniciando", lastOk: readJSON(`${id}.meta.json`, {}).lastOk || null, lastTry: null, error: null, count: null, everyMs };
  const tick = async () => {
    S[id].lastTry = new Date().toISOString();
    try {
      const n = await job();
      Object.assign(S[id], { state: "ok", lastOk: new Date().toISOString(), error: null, count: n });
      writeJSON(`${id}.meta.json`, { lastOk: S[id].lastOk });
    } catch (e) {
      Object.assign(S[id], { state: e.disabled ? "desligada" : "erro", error: e.message });
      if (!e.disabled) console.error(`[${id}]`, e.message);
    }
  };
  tick(); setInterval(tick, everyMs).unref();
}

// Transporte: GTFS (linhas, paradas, horários oficiais)
let bundle = readJSON("bundle.json", null);
source("gtfs", "Linhas e horários (GTFS da operadora)", (CFG.transit.gtfsEveryHours || 12) * 3600e3, async () => {
  if (!CFG.transit.gtfsUrl) { const e = new Error("aguardando GTFS_URL (link do GTFS oficial)"); e.disabled = true; throw e; }
  const { readZip } = require("./lib/zip"), { compileGTFS } = require("./lib/gtfs");
  const today = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const files = readZip(await net.buffer(CFG.transit.gtfsUrl, { timeout: 120000 }));
  const b = compileGTFS(files, { today, days: 14 });
  b.source = { kind: "gtfs", name: (b.feed && b.feed.publisher) || "Operadora", url: CFG.transit.gtfsUrl };
  bundle = b; writeJSON("bundle.json", b); bump("bundle");
  return b.lines.length;
});

// Transporte: GTFS-Realtime (posição dos ônibus e previsões)
let vehicles = { at: null, vehicles: [], updates: [] };
const rtHeaders = () => CFG.transit.authHeader && CFG.transit.authValue ? { [CFG.transit.authHeader]: CFG.transit.authValue } : {};
source("rt", "Ônibus ao vivo (GTFS-Realtime)", (CFG.transit.vehiclesEverySec || 15) * 1000, async () => {
  if (!CFG.transit.vehiclesUrl) { const e = new Error("aguardando GTFS_RT_VEHICLES_URL (rastreio liberado pela prefeitura/operadora)"); e.disabled = true; throw e; }
  const { decodeFeed } = require("./lib/gtfsrt");
  const v = decodeFeed(await net.buffer(CFG.transit.vehiclesUrl, { headers: rtHeaders(), timeout: 10000 }));
  let updates = [];
  if (CFG.transit.tripUpdatesUrl) {
    try { updates = decodeFeed(await net.buffer(CFG.transit.tripUpdatesUrl, { headers: rtHeaders(), timeout: 10000 })).updates; } catch (e) { console.error("[rt] previsões:", e.message); }
  }
  vehicles = { at: new Date().toISOString(), feedTs: v.timestamp, vehicles: v.vehicles.filter(x => x.lat && x.lon), updates,
    source: { kind: "gtfs-rt", name: "Rastreio oficial", url: null } };
  bump("vehicles");
  return vehicles.vehicles.length;
});

// Prefeitura: notícias, avisos e eventos
let news = readJSON("news.json", []);
source("prefeitura", "Site da Prefeitura do Rio Grande", (CFG.prefeitura.everyMin || 15) * 60e3, async () => {
  news = await require("./lib/prefeitura").run(CFG.prefeitura, net, news);
  writeJSON("news.json", news); bump("news");
  return news.length;
});

// Festas: Instagram (Business Discovery), Sympla (token do produtor) e cadastro manual com link
let igEvents = readJSON("ig.json", []), symEvents = readJSON("sympla.json", []);
source("instagram", "Instagram das casas", (CFG.instagram.everyMin || 30) * 60e3, async () => {
  const r = await require("./lib/instagram").run(CFG.instagram, net, loadVenues());
  igEvents = r.events; writeJSON("ig.json", igEvents); bump("events");
  S.instagram.detail = r.perAccount;
  return igEvents.length;
});
source("sympla", "Sympla (produtores)", (CFG.sympla.everyMin || 30) * 60e3, async () => {
  const r = await require("./lib/sympla").run(CFG.sympla, net, loadVenues());
  symEvents = r.events; writeJSON("sympla.json", symEvents); bump("events");
  S.sympla.detail = r.perVenue;
  return symEvents.length;
});

let manual = readJSON("manual.json", { events: [], intercity: null });
// Sem cadastro no painel, usa os horários oficiais que vão junto com o app (data/embaixador.json, com o link da fonte).
const embFile = () => { for (const f of [path.join(WEB, "data", "embaixador.json"), path.join(ROOT, "..", "data", "embaixador.json")]) { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch {} } return null; };

// ---------- montagem das respostas ----------
const versions = { bundle: 1, vehicles: 1, news: 1, events: 1 };
function bump(k) { versions[k]++; }

function allEvents() {
  const now = Date.now(), venues = loadVenues();
  const fromNews = news.filter(n => n.kind === "evento").map(n => ({
    id: "pref-" + n.id, title: n.title, start: null, end: null, hasTime: false, venue: null, place: null, pos: null,
    image: n.image, text: n.summary, postedAt: n.date, source: n.source, newsOnly: true }));
  const list = [...igEvents, ...symEvents, ...manual.events.map(e => {
    const v = venues.find(x => x.id === e.venue);
    return { ...e, place: e.place || (v && v.name) || null, addr: e.addr || (v && v.addr) || null, pos: e.pos || (v && v.pos) || null };
  })].filter(e => new Date(e.end || new Date(new Date(e.start).getTime() + 6 * 3600e3)) >= now);
  // mesma festa vinda de duas fontes (ex.: Sympla e Instagram): mantém a com ingresso e guarda o outro link
  const byKey = new Map();
  for (const e of list) {
    const k = (e.venue || e.place || "") + "|" + String(e.start).slice(0, 10);
    const prev = byKey.get(k);
    if (!prev) { byKey.set(k, { ...e, also: [] }); continue; }
    const keep = prev.source.kind === "sympla" ? prev : e.source.kind === "sympla" ? { ...e, also: prev.also } : prev;
    const other = keep === prev ? e : prev;
    keep.also = [...(keep.also || []), other.source];
    byKey.set(k, keep);
  }
  return { items: [...byKey.values()].sort((a, b) => a.start.localeCompare(b.start)), news: fromNews };
}

const status = () => ({ at: new Date().toISOString(), sources: Object.values(S).map(({ everyMs, ...s }) => s) });

// ---------- servidor HTTP ----------
function send(req, res, code, body, type = "application/json; charset=utf-8", extra = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : JSON.stringify(body));
  const etag = '"' + crypto.createHash("sha1").update(buf).digest("base64").slice(0, 20) + '"';
  const h = { "content-type": type, "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, authorization", etag, ...extra };
  if (req.headers["if-none-match"] === etag) { res.writeHead(304, h); return res.end(); }
  if (buf.length > 1024 && /\bgzip\b/.test(req.headers["accept-encoding"] || "") && /json|html|javascript|css|svg|text/.test(type)) {
    h["content-encoding"] = "gzip"; res.writeHead(code, h); return res.end(zlib.gzipSync(buf));
  }
  res.writeHead(code, h); res.end(buf);
}
const isAdmin = req => CFG.adminToken && req.headers.authorization === "Bearer " + CFG.adminToken;
const readBody = req => new Promise((ok, bad) => { let d = ""; req.on("data", c => { d += c; if (d.length > 1e6) req.destroy(); }); req.on("end", () => { try { ok(JSON.parse(d || "{}")); } catch (e) { bad(e); } }); });
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".json": "application/json" };

function validEvent(e) {
  const errs = [];
  if (!e.title || String(e.title).length < 3) errs.push("título");
  if (!e.start || isNaN(new Date(e.start))) errs.push("início");
  if (!e.sourceUrl || !/^https:\/\//.test(e.sourceUrl)) errs.push("link da fonte (https)");
  return errs;
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"), p = u.pathname;
  try {
    if (req.method === "OPTIONS") return send(req, res, 204, "");
    const cache = s => ({ "cache-control": `public, max-age=${s}` });
    if (p === "/v1/status") return send(req, res, 200, status(), undefined, cache(10));
    if (p === "/v1/bundle") return bundle ? send(req, res, 200, bundle, undefined, cache(600)) : send(req, res, 404, { error: "sem dados oficiais de linhas ainda", status: S.gtfs });
    if (p === "/v1/vehicles") return send(req, res, 200, { ...vehicles, state: S.rt.state }, undefined, cache(5));
    if (p === "/v1/news") return send(req, res, 200, { at: S.prefeitura.lastOk, state: S.prefeitura.state, items: news }, undefined, cache(120));
    if (p === "/v1/events") return send(req, res, 200, { at: new Date().toISOString(), ...allEvents(), venues: loadVenues(),
      sources: { instagram: S.instagram.state, sympla: S.sympla.state, prefeitura: S.prefeitura.state } }, undefined, cache(120));
    if (p === "/v1/intercity") return send(req, res, 200, manual.intercity || embFile() || { state: "sem horários oficiais cadastrados" }, undefined, cache(600));
    if (p === "/v1/live") { // tudo o que muda rápido, numa chamada só
      return send(req, res, 200, { at: new Date().toISOString(), versions, vehicles: { ...vehicles, state: S.rt.state } }, undefined, cache(5));
    }
    // ---- administração (cadastro com fonte obrigatória) ----
    if (p.startsWith("/v1/admin/")) {
      if (!isAdmin(req)) return send(req, res, 401, { error: "token de administrador inválido" });
      if (p === "/v1/admin/events" && req.method === "GET") return send(req, res, 200, manual.events);
      if (p === "/v1/admin/events" && req.method === "POST") {
        const e = await readBody(req), errs = validEvent(e);
        if (errs.length) return send(req, res, 400, { error: "faltou: " + errs.join(", ") });
        const host = new URL(e.sourceUrl).hostname.replace(/^www\./, "");
        const kind = /cheers/.test(host) ? "cheers" : /instagram/.test(host) ? "instagram" : /sympla/.test(host) ? "sympla" : /riogrande\.rs\.gov\.br/.test(host) ? "prefeitura" : "link";
        const item = { id: "m-" + crypto.randomUUID().slice(0, 8), title: String(e.title).slice(0, 120), start: new Date(e.start).toISOString(),
          end: e.end ? new Date(e.end).toISOString() : null, hasTime: e.hasTime !== false, venue: e.venue || null, place: e.place || null, addr: e.addr || null,
          pos: Array.isArray(e.pos) ? e.pos : null, image: e.image || null, text: e.text ? String(e.text).slice(0, 600) : null, postedAt: new Date().toISOString(),
          source: { kind, name: kind === "cheers" ? "Cheers" : kind === "instagram" ? "Instagram" : kind === "sympla" ? "Sympla" : host, url: e.sourceUrl } };
        manual.events.push(item); writeJSON("manual.json", manual); bump("events");
        return send(req, res, 201, item);
      }
      const del = p.match(/^\/v1\/admin\/events\/([\w-]+)$/);
      if (del && req.method === "DELETE") { manual.events = manual.events.filter(e => e.id !== del[1]); writeJSON("manual.json", manual); bump("events"); return send(req, res, 200, { ok: true }); }
      if (p === "/v1/admin/intercity" && req.method === "PUT") {
        const t = await readBody(req);
        if (!t.sourceUrl || !t.dirs) return send(req, res, 400, { error: "precisa de dirs e sourceUrl" });
        manual.intercity = { ...t, updatedAt: new Date().toISOString() }; writeJSON("manual.json", manual);
        return send(req, res, 200, manual.intercity);
      }
      return send(req, res, 404, { error: "rota de admin desconhecida" });
    }
    if (p === "/admin") return send(req, res, 200, fs.readFileSync(path.join(ROOT, "admin.html")), MIME[".html"]);
    // ---- app (PWA) ----
    let f = path.normalize(path.join(WEB, p === "/" ? "index.html" : p));
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(WEB, "index.html");
    if (!fs.existsSync(f)) return send(req, res, 404, { error: "não encontrado" });
    return send(req, res, 200, fs.readFileSync(f), MIME[path.extname(f)] || "application/octet-stream", { "cache-control": "no-cache" });
  } catch (e) {
    console.error(e); return send(req, res, 500, { error: "erro interno" });
  }
});
if (require.main === module) server.listen(PORT, () => console.log(`Rio Grande com você — dados em http://localhost:${PORT}/v1/status`));
module.exports = { server, allEvents, S };
