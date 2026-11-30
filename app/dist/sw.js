// Guarda o app no aparelho para abrir rápido, mesmo com internet fraca.
const CACHE = "rgcv-v7";
const CORE = ["./", "./index.html", "./manifest.webmanifest", "./icon.svg",
  "./leaflet.js", "./data/sim-network.json", "./data/embaixador.json", "./data/venues.json", "./data/festas.json"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  // dados ao vivo nunca vêm do cache do service worker (o app guarda o que precisa)
  const u = new URL(e.request.url);
  // outros sites (prefeitura, GitHub, mapa) vão direto pela rede, sem passar por aqui
  if (u.origin !== location.origin || u.pathname.startsWith("/v1/")) return;
  // rede primeiro (dados frescos), cache se estiver sem internet
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
