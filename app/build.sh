#!/usr/bin/env bash
# Gera dist/ (versão instalável no celular) a partir de app.html.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p dist
{
  echo '<!doctype html>'
  echo '<html lang="pt-BR"><head><meta charset="utf-8">'
  echo '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
  echo '<meta name="theme-color" content="#070b14">'
  echo '<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon.svg">'
  echo '<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}[hidden]{display:none!important}</style>'
  echo '</head><body>'
  cat app.html
  echo '<script>if("serviceWorker" in navigator){navigator.serviceWorker.register("sw.js").catch(()=>{})}</script>'
  echo '</body></html>'
} > dist/index.html
# Leaflet local (o app funciona sem depender do CDN)
sed -i 's#https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js#leaflet.js#' dist/index.html
# Endereço do servidor de dados (API_URL=https://... ./build.sh). Vazio = mesmo endereço do app.
API_URL="${API_URL:-}"
[ -n "$API_URL" ] && sed -i "s|\"__API__\"|\"${API_URL%/}\"|" dist/index.html
# De onde o app busca as festas cadastradas (padrão: data/festas.json no GitHub)
[ -n "${FESTAS_URL:-}" ] && sed -i "s|\"__FESTAS__\"|\"${FESTAS_URL}\"|" dist/index.html
cp manifest.webmanifest sw.js icon.svg vendor/leaflet.js dist/
# rede SIMULADA (só usada sem linhas oficiais) e horários oficiais do Embaixador
mkdir -p dist/data && cp data/*.json dist/data/
echo "ok: dist/index.html"
