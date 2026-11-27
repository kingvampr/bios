// Guarda o app no aparelho para abrir rápido, mesmo com internet fraca.
const CACHE = "rgcv-v6";
const CORE = ["./", "./index.html", "./manifest.webmanifest", "./icon.svg",
  "./leaflet.js", "./data/sim-network.json", "./data/embaixador.json", "./data/venues.json", "./data/festas.json"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  // dados ao vivo nunca vêm do cache do service worker (o app guarda o que precisa)
  if (new URL(e.request.url).pathname.startsWith("/v1/")) return;
  // rede primeiro (dados frescos), cache se estiver sem internet
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && new URL(e.request.url).origin === location.origin) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
