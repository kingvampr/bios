# Servidor de dados — contrato dos módulos

Node.js 18+ puro (sem dependências npm). CommonJS (`module.exports`). Testes com `node --test test/`.

## lib/zip.js
`readZip(buffer) -> Map<string, Buffer>`: lê um .zip (central directory), suporta método 0 (stored) e 8 (deflate, via `zlib.inflateRawSync`). Ignora diretórios. Lança Error claro se não for zip.

## lib/csv.js
`parseCSV(text) -> Array<Object>`: CSV RFC 4180 (aspas, aspas duplas escapadas, vírgulas e quebras de linha dentro de aspas, CRLF/LF, BOM UTF-8 no início). Primeira linha = cabeçalho (trim nos nomes). Linhas vazias ignoradas.

## lib/gtfs.js
`compileGTFS(files: Map<string, Buffer>, { today: 'YYYY-MM-DD', days: 14 }) -> Bundle`

Usa stops.txt, routes.txt, trips.txt, stop_times.txt, calendar.txt e/ou calendar_dates.txt, shapes.txt (opcional), agency.txt, feed_info.txt (opcional).

Bundle:
```
{
  generatedAt: ISO string,
  feed: { publisher: string|null, version: string|null, agency: [names] },
  stops: { [stop_id]: { name, pos: [lat, lon] } },           // só paradas usadas por alguma viagem
  lines: [{
    id: route_id, code: route_short_name || route_id, name: route_long_name || '',
    color: '#RRGGBB' | null, text: '#RRGGBB' | null,
    pats: [{ dir: 0|1, headsign: string, stops: [stop_id...], shape: [[lat, lon], ...] }],
    trips: { 'YYYY-MM-DD': [[patIndex, depMin, [offMin...]] ...] }
  }]
}
```
- Padrão (pat) = rota + direction_id + sequência exata de stop_ids. Viagens com a mesma sequência compartilham o padrão.
- shape: do shapes.txt (shape_id da primeira viagem do padrão), ordenado por shape_pt_sequence, simplificado com Douglas-Peucker tolerância 8 m, coordenadas arredondadas em 5 casas. Sem shape: usar as posições das paradas.
- depMin = minutos desde a meia-noite da data de serviço do horário de partida da 1ª parada (aceita >= 24:00:00, ex. 25:10:00 => 1510). Usa departure_time, ou arrival_time se vazio.
- offMin = lista com, para cada parada do padrão, (arrival_time ou departure_time) - partida, em minutos com 1 casa decimal. Paradas sem horário (timepoint vazio) => interpolar linearmente pela ordem entre as conhecidas.
- trips por data: para cada data de `today` até `today + days - 1`, as viagens cujo service_id está ativo (calendar.txt: dia da semana + start_date..end_date; calendar_dates.txt: exception_type 1 adiciona, 2 remove). Ordenar por depMin.
- Cores sem '#' no GTFS: adicionar '#'. Vazio => null.
- Linhas sem nenhuma viagem no período ainda aparecem (trips = {}).

## lib/gtfsrt.js
Decodificador protobuf mínimo (wire format: varint, 64-bit, length-delimited, 32-bit) para GTFS-Realtime (https://gtfs.org/realtime/reference/).
`decodeFeed(buffer) -> { timestamp: number|null, vehicles: [...], updates: [...] }`
- vehicles: de entity.vehicle (VehiclePosition): `{ id: entity.id, vehicleId: vehicle.vehicle.id|null, label: vehicle.vehicle.label|null, tripId, routeId, dir: trip.direction_id|null, lat, lon, bearing|null, speed|null (m/s), ts: vehicle.timestamp|null, stopId|null, seq: current_stop_sequence|null, status: current_status|null }`
- updates: de entity.trip_update: `{ tripId, routeId, dir, vehicleId|null, ts|null, delay: trip_update.delay|null, stops: [{ seq|null, stopId|null, arr: {time|null, delay|null}|null, dep: {...}|null }] }`
- Números de campo (FeedMessage: header=1, entity=2; FeedHeader.timestamp=3; FeedEntity: id=1, trip_update=3, vehicle=4; TripUpdate: trip=1, stop_time_update=2, vehicle=3, timestamp=4, delay=5; StopTimeUpdate: stop_sequence=1, arrival=2, departure=3, stop_id=4; StopTimeEvent: delay=1 (int32), time=2 (int64); VehiclePosition: trip=1, position=2, current_stop_sequence=3, current_status=4, timestamp=5, stop_id=7, vehicle=8; TripDescriptor: trip_id=1, start_time=2, start_date=3, route_id=5, direction_id=6; VehicleDescriptor: id=1, label=2; Position: latitude=1 (float), longitude=2 (float), bearing=3 (float), odometer=4 (double), speed=5 (float)).
- int32 negativo vem como varint de 10 bytes (complemento de 2): converter. int64 de timestamp cabe em Number.
- Campos desconhecidos são pulados.
Também exportar `encodeFeed(obj)` só para testes (gera o mesmo formato a partir de {timestamp, vehicles, updates}).

## lib/ptdate.js
`extractEvent(caption: string, postedAt: Date, now: Date) -> null | { start: Date, end: Date|null, hasTime: boolean, title: string }`
Lê legendas de Instagram em português do Brasil de casas de festa e acha a data do evento:
- "06/12", "6/12", "06.12", "06/12/2026", "dia 6", "sábado (06/12)", "6 de dezembro", "06 DEZ", "SÁB 06.12", "hoje", "hoje à noite", "amanhã", "nesse sábado", "neste sábado", "próxima sexta", "sexta-feira".
- Horário: "23h", "23:00", "às 22h30", "a partir das 23h", "22hrs". Sem horário => hasTime false, start às 22:00.
- Ano: o da data do post; se a data resultante ficar mais de 60 dias antes do post, usar ano seguinte.
- Dia da semana relativo ("sábado") = próximo sábado a partir do postedAt (o mesmo dia se o post for no sábado antes das 18h).
- Retorna null se não houver data, ou se a data for mais de 120 dias depois do post.
- end: se houver "até 5h"/"até às 05h" => no dia seguinte quando menor que o início; senão null.
- title: primeira linha não vazia da legenda, sem emojis e hashtags, máx. 80 caracteres.
- Se houver várias datas, usar a primeira que seja >= início do dia do post.
Funções auxiliares exportadas para teste são livres.
