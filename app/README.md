# Na Parada — app de ônibus de Rio Grande (protótipo)

Protótipo de um app melhor para acompanhar os ônibus de Rio Grande (RS).

- **Agora**: abre direto na sua parada, com os próximos ônibus e os minutos que faltam. Embaixo, cada linha aparece como uma faixa com os ônibus andando (▲ ida, ▼ volta). Tocar numa bolinha da faixa troca a sua parada.
- **Mapa**: linhas, paradas e ônibus. O botão "Perto de mim" acha a parada mais próxima pelo GPS e centraliza o mapa nela e em você.
- **Embaixador**: horários Rio Grande ⇄ Pelotas, com contagem até a próxima saída.

## Importante
Linhas, paradas, horários e a posição dos ônibus são **dados de exemplo / simulação**.
Para virar app de verdade, precisa:
1. Trocar `STOPS`, `LINES` e `EMB` (no início do `<script>` em `app.html`) pelos dados oficiais.
2. Trocar `Provider.buses` e `Provider.arrivals` por chamadas à API de GPS dos ônibus (precisa de autorização da prefeitura/operadora).

## Rodar
- `app.html` é o código-fonte.
- `./build.sh` gera `dist/` (versão instalável no celular). Publique `dist/` em qualquer hospedagem com HTTPS (ex.: GitHub Pages) e use "Adicionar à tela inicial".
