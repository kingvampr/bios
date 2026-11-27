# Rio Grande com você

App de ônibus e agenda da cidade de Rio Grande (RS). Notícias, festas e horários do Embaixador vêm de **fontes reais**, sempre com o link. Enquanto a prefeitura não libera o GPS dos ônibus, o app mostra uma **simulação**: os ônibus andam pelo trajeto conforme o horário, sempre com a etiqueta **SIMULADO** e o aviso de que não é o rastreador real. A simulação não acessa o GPS de ninguém.

```
 fontes oficiais ──► server/ (Node, sem dependências) ──► /v1/*.json ──► app (APK / PWA)
```

## O app (`app.html` → `dist/` → APK)
- **Início**: sua parada, com os próximos ônibus. "GPS" indica posição ao vivo, com atraso ou adiantamento; "tabela" indica horário oficial. Abaixo, as faixas das linhas com os ônibus andando.
- **Ônibus**: todos os ônibus no GPS, com linha, destino, carro, entre quais paradas está e há quantos segundos chegou a última posição.
- **Mapa**: trajetos e paradas vindos do GTFS, ônibus ao vivo e opção de acompanhar um carro. Entre duas leituras de GPS, o ônibus anda pelo trajeto na velocidade medida (por no máximo 25 s). Posições com mais de 5 min não aparecem.
- **Cidade**:
  - Agenda: festas com data confirmada, cada uma com a fonte e o link.
  - Casas: casas de festa, qual ônibus pegar e a agenda de cada uma.
  - Prefeitura: notícias, avisos e eventos tirados do site oficial.
- **Embaixador**: horários oficiais Rio Grande ⇄ Pelotas, lidos no site de passagens da empresa (`data/embaixador.json`, com link e data da conferência). O painel pode substituir esses horários. Também mostra os ônibus "na estrada agora", SIMULADOS pela hora de saída e pela duração da viagem.
- **Simulação** (`Sim` e `EmbSim` em `app.html`): sem GPS liberado, calcula onde cada ônibus deveria estar pela tabela. Sem as linhas oficiais (GTFS), usa `data/sim-network.json`: paradas em lugares reais (OpenStreetMap), trajetos pelas ruas (OSRM), itinerários e intervalos **estimados**. Quando o GTFS oficial chega, ele substitui a rede simulada sozinho. Quando o GTFS-Realtime chega, os ônibus simulados dão lugar aos de GPS.
- **Vou me atrasar** (Início, gaveta da parada e Embaixador): mostra quanto tempo você ainda tem para sair e pegar cada ônibus. Conta o tempo de caminhada (pelo GPS, com 30% a mais por causa das ruas, a 4,8 km/h, ou pelo tempo que você informar) e uma folga. Mostra "saia em X min", "saia agora", "corre!" ou "não dá mais", com contagem regressiva.
- **Fontes e atualização**: abre pelo relógio ou pelo botão no Início. Mostra o estado de cada fonte e quando foi lida pela última vez.

## O servidor (`server/`)
| Fonte | Como entra | Variáveis |
|---|---|---|
| Linhas, paradas e horários | GTFS oficial (zip) | `GTFS_URL` |
| Ônibus ao vivo | GTFS-Realtime (VehiclePositions e TripUpdates) | `GTFS_RT_VEHICLES_URL`, `GTFS_RT_TRIPS_URL`, `GTFS_RT_AUTH_HEADER`, `GTFS_RT_AUTH_VALUE` |
| Notícias, avisos e eventos da prefeitura | Site riogrande.rs.gov.br, a cada 15 min | (nenhuma) |
| Festas no Instagram das casas | Instagram Graph API · Business Discovery, a cada 30 min | `IG_USER_ID`, `IG_TOKEN` + `instagram` em `data/venues.json` |
| Festas no Sympla | API oficial do Sympla, com o token de cada produtor | `SYMPLA_TOKENS` (`casa:token,casa:token`) |
| Cheers e outras | Painel `/admin` ou `data/festas.json` (sem servidor), com o link obrigatório | `ADMIN_TOKEN` |
| Horários do Embaixador | Painel `/admin`, com o link obrigatório | `ADMIN_TOKEN` |

Rotas: `/v1/status`, `/v1/bundle`, `/v1/live`, `/v1/vehicles`, `/v1/news`, `/v1/events`, `/v1/intercity` e `/admin`. O servidor também entrega o app em `/`.

### Rodar
```
./build.sh                           # gera dist/
cd server && cp .env.example .env    # preencha
set -a; . ./.env; set +a; node server.js
node --test test/*.test.js           # 74 testes
```
Para colocar no ar, use Docker (`docker build -f server/Dockerfile -t rgcv .` dentro de `app/`) em servidor no Brasil, por exemplo na região São Paulo (gru). O site da prefeitura costuma recusar acesso de fora do país.

### APK apontando para o servidor
```
API_URL=https://seu-servidor ./build.sh && cd apk && npm run sync && cd android && ./gradlew assembleDebug
```
Sem `API_URL`, o APK funciona sozinho, sem servidor:
- **Prefeitura**: o próprio celular lê riogrande.rs.gov.br (notícias, avisos e eventos, com data e resumo).
- **Casas**: vão dentro do app (`data/venues.json`).
- **Festas**: o app busca `data/festas.json` no GitHub a cada abertura. Para pôr uma festa, edite esse arquivo pelo site do GitHub, com o link da fonte; não precisa gerar outro APK. O endereço pode ser trocado com `FESTAS_URL=... ./build.sh`.
- Instagram e Sympla automáticos continuam precisando do servidor, porque os tokens não podem ir dentro do APK.

## O que falta para lançar
1. **GTFS e GTFS-Realtime**: pedidos à prefeitura pela LAI. A Mobilibus (app Cartão Rio Grande, `br.mobilibus.cartaorg`) é quem tem o GPS. Peça os links do feed e a chave de acesso.
2. **Instagram**:
   - Uma conta Instagram Profissional ligada a uma Página do Facebook.
   - Um app na Meta com `instagram_basic` e `pages_show_list`.
   - O token de longa duração, renovado a cada 60 dias.
   - Os @ das casas em `data/venues.json`. As contas das casas precisam ser Profissionais e públicas.
3. **Sympla**: cada casa gera um token no painel do Sympla, que entra em `SYMPLA_TOKENS`.
4. **Cheers**: não tem API pública. Até haver parceria, os links das festas entram pelo painel.
5. **Mapa**: com muitos usuários, contratar um serviço de mapa. É só trocar a URL em `MapV.restyle()`.

As casas em `data/venues.json` só têm endereços com fonte pública. A fonte de cada endereço está no campo `sources`.
