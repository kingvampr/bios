# Rio Grande com você — app de ônibus de Rio Grande (protótipo)

Protótipo de um app melhor para acompanhar os ônibus de Rio Grande (RS).

- **Agora**: abre direto na sua parada, com os próximos ônibus e os minutos que faltam. Embaixo, cada linha aparece como uma faixa com os ônibus andando (▲ ida, ▼ volta). Tocar numa bolinha da faixa troca a sua parada.
- **Mapa**: linhas, paradas e ônibus. O botão "Perto de mim" acha a parada mais próxima pelo GPS e centraliza o mapa nela e em você.
- **Ônibus**: lista de todos os ônibus rodando agora (linha, para onde vai, entre quais paradas, carro). Tocar num deles abre o mapa acompanhando o ônibus.
- **Cidade**: eventos e festas (com "como chegar de ônibus" até cada um) e avisos da prefeitura sobre as linhas. Dados em `EVENTOS` e `AVISOS` no `app.html`.
- **Embaixador**: horários Rio Grande ⇄ Pelotas, com contagem até a próxima saída.

## Importante
Linhas, paradas, horários e a posição dos ônibus são **dados de exemplo / simulação**.
Para virar app de verdade, precisa:
1. Trocar `STOPS`, `LINES` e `EMB` (no início do `<script>` em `app.html`) pelos dados oficiais.
2. Trocar `Provider.buses` e `Provider.arrivals` por chamadas à API de GPS dos ônibus (precisa de autorização da prefeitura/operadora).

## Rodar
- `app.html` é o código-fonte.
- `./build.sh` gera `dist/` (versão instalável no celular). Publique `dist/` em qualquer hospedagem com HTTPS (ex.: GitHub Pages) e use "Adicionar à tela inicial".

## APK (Android)
`RioGrandeComVoce.apk` é a versão de teste (debug) para instalar direto no celular.
Para gerar de novo: `./build.sh && cd apk && npm install && npm run sync && cd android && ./gradlew assembleDebug`
(precisa do Android SDK; o APK sai em `apk/android/app/build/outputs/apk/debug/`).

## Visual e desempenho
- Visual de HUD (tema escuro por padrão, tema claro automático pelo celular).
- Sem framework: HTML + JS puro (~88 KB) + Leaflet (~147 KB). O app inteiro tem ~3,9 MB.
- Cada tela é montada uma vez e depois só atualiza o que muda (≈0,1 ms por atualização).
- Mapa base: OpenStreetMap, sem chave. No tema escuro o próprio app escurece o mapa por CSS. Com muitos usuários, a política do OpenStreetMap pede um servidor de mapa próprio ou contratado; aí é só trocar a URL em `MapV.restyle()`.
- Notícias da prefeitura: o app lê `riogrande.rs.gov.br` (página inicial e /noticias), pega os links de notícia e separa o que é evento (festa, show, feira, Natal, Carnaval…) e o que é aviso (trânsito, obras, ônibus, Defesa Civil). No APK a leitura sai pelo Android (CapacitorHttp), então não sofre bloqueio de CORS; no navegador fica o que estava salvo.
- Linhas: C1 Cassino, F2 FURG, 13 Parque Marinha, 18 Cohab IV/Santa Rosa/Águeda e 30 Junção. Paradas em posições reais (OpenStreetMap) e trajetos pelas ruas (OSRM); itinerário e horários aproximados até chegarem os oficiais.
- Aba Festas: Gold Lounge, Lambe, Salento e Orla, com linha de ônibus e parada mais perto, e atalhos para Cheers, Sympla e Instagram (nenhum deles libera a agenda para outros apps).
