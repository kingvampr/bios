'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const { parseCSV } = require('../lib/csv');
const { readZip } = require('../lib/zip');
const { compileGTFS } = require('../lib/gtfs');

// ---------- feed sintético ----------
const FEED = {
  'stops.txt':
    '﻿stop_id,stop_name,stop_lat,stop_lon,stop_desc\n' +
    'S1,"Terminal Centro, Plataforma 1",-23.5500,-46.6500,\n' +
    'S2,Av. Brasil,-23.5550,-46.6550,\n' +
    'S3,"Praça ""da Sé""",-23.5600,-46.6600,\n' +
    'S4,Bairro Alto,-23.5650,-46.6650,\n' +
    'S5,Vila Nova Ponto A,-23.5100,-46.7000,\n' +
    'S6,Vila Nova Ponto B,-23.5200,-46.7100,\n' +
    'S7,Não usada,-23.6000,-46.8000,\n',
  'routes.txt':
    'route_id,agency_id,route_short_name,route_long_name,route_type,route_color,route_text_color\n' +
    'R1,A1,1,"Centro, Bairro Alto",3,FF0000,FFFFFF\n' +
    'R2,A1,,"Vila Nova, via Centro",3,,\n' +
    'R3,A1,3,Sem viagens,3,00FF00,\n',
  'agency.txt': 'agency_id,agency_name,agency_url\nA1,"Viação Teste, Ltda",http://example.invalid\n',
  'feed_info.txt': 'feed_publisher_name,feed_publisher_url,feed_lang,feed_version\nPrefeitura Teste,http://example.invalid,pt,2026.1\n',
  'calendar.txt':
    'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n' +
    'WKD,1,1,1,1,1,0,0,20261101,20261231\n' +
    'WKE,0,0,0,0,0,1,1,20261101,20261231\n',
  // Sexta 27 remove WKD; sábado 28 adiciona WKD.
  'calendar_dates.txt': 'service_id,date,exception_type\nWKD,20261127,2\nWKD,20261128,1\n',
  'trips.txt':
    'route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\n' +
    'R1,WKD,T1,Bairro Alto,0,SH1\n' +
    'R1,WKD,T2,Bairro Alto,0,SH1\n' +
    'R1,WKE,T3,Bairro Alto,0,SH1\n' +
    'R1,WKD,T4,Centro,1,\n' +
    'R1,WKD,T5,Centro,1,\n' +
    'R1,WKD,T6,Bairro Alto,0,SH1\n' +
    'R2,WKD,T7,"Vila Nova, Ponto B",0,\n' +
    'R2,WKE,T8,Vila Nova,,\n',
  'stop_times.txt':
    'trip_id,arrival_time,departure_time,stop_id,stop_sequence\n' +
    // T1 06:00 -> 06:30
    'T1,06:00:00,06:00:00,S1,1\nT1,06:10:00,06:10:00,S2,2\nT1,06:20:00,06:20:00,S3,3\nT1,06:30:00,06:30:00,S4,4\n' +
    // T2 com horário vazio em S2 (interpolado 07:10)
    'T2,07:00:00,07:00:00,S1,1\nT2,,,S2,2\nT2,07:20:00,07:20:00,S3,3\nT2,07:30:00,07:30:00,S4,4\n' +
    // T3 (fim de semana) 08:00 -> 08:30
    'T3,08:00:00,08:00:00,S1,1\nT3,08:10:00,08:10:00,S2,2\nT3,08:20:00,08:20:00,S3,3\nT3,08:30:00,08:30:00,S4,4\n' +
    // T4 fora de ordem no arquivo; sentido 1: S4 -> S1 06:45 -> 07:15
    'T4,06:55:00,06:55:00,S3,2\nT4,07:15:00,07:15:00,S1,4\nT4,06:45:00,06:45:00,S4,1\nT4,07:05:00,07:05:00,S2,3\n' +
    // T5 cruza a meia-noite: 25:10 -> 25:30 (depMin 1510)
    'T5,25:10:00,25:10:00,S4,1\nT5,25:15:00,25:15:00,S3,2\nT5,25:20:00,25:20:00,S2,3\nT5,25:30:00,25:30:00,S1,4\n' +
    // T6 começa 24:30:00 (depMin 1470)
    'T6,24:30:00,24:30:00,S1,1\nT6,24:40:00,24:40:00,S2,2\nT6,24:50:00,24:50:00,S3,3\nT6,25:00:00,25:00:00,S4,4\n' +
    // R2 sem shapes
    'T7,05:50:00,05:50:00,S5,1\nT7,06:00:00,06:00:00,S6,2\n' +
    'T8,22:00:00,22:00:00,S5,1\nT8,22:05:00,22:05:00,S6,2\n',
  // SH1 fora de ordem; ponto 2 é colinear (deve sair), ponto 4 é um desvio grande (deve ficar)
  'shapes.txt':
    'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n' +
    'SH1,-23.5600,-46.6600,5\n' +
    'SH1,-23.5500,-46.6500,1\n' +
    'SH1,-23.5520,-46.6520,3\n' +
    'SH1,-23.5520,-46.6600,4\n' +
    'SH1,-23.5510,-46.6510,2\n',
};

const SHAPE_SH1 = [
  [-23.55, -46.65],
  [-23.552, -46.652],
  [-23.552, -46.66],
  [-23.56, -46.66],
];

function feedMap(overrides = {}) {
  const files = new Map();
  for (const [name, text] of Object.entries({ ...FEED, ...overrides })) files.set(name, Buffer.from(text, 'utf8'));
  return files;
}

const OPTS = { today: '2026-11-27', days: 4 }; // sexta, sábado, domingo, segunda

// ---------- CSV ----------
test('parseCSV: BOM, cabeçalho com trim, aspas, CRLF, linhas vazias', () => {
  const text =
    '﻿ a , b ,c\r\n' +
    '1,"Rua A, 10",x\r\n' +
    '\r\n' +
    '2,"Ele disse ""oi""",y\n' +
    '3,"linha1\nlinha2",z\n' +
    '\n';
  assert.deepEqual(parseCSV(text), [
    { a: '1', b: 'Rua A, 10', c: 'x' },
    { a: '2', b: 'Ele disse "oi"', c: 'y' },
    { a: '3', b: 'linha1\nlinha2', c: 'z' },
  ]);
});

test('parseCSV: texto vazio e linha curta', () => {
  assert.deepEqual(parseCSV(''), []);
  assert.deepEqual(parseCSV('a,b\n1'), [{ a: '1', b: '' }]);
});

// ---------- ZIP ----------
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// entries: [{ name, data: Buffer, method: 0 | 8 }]; nome terminado em '/' vira diretório
function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const raw = e.method === 8 ? zlib.deflateRawSync(e.data) : e.data;
    const crc = crc32(e.data);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(LOC_SIG, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6); // nomes em UTF-8
    lh.writeUInt16LE(e.method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(raw.length, 18);
    lh.writeUInt32LE(e.data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, raw);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(CEN_SIG, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(e.method, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(raw.length, 20);
    ch.writeUInt32LE(e.data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);

    offset += lh.length + name.length + raw.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(EOCD_SIG, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const LOC_SIG = 0x04034b50;
const CEN_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;

test('readZip: stored, deflate e diretório no zip sintético', () => {
  const zip = buildZip([
    { name: 'pasta/', data: Buffer.alloc(0), method: 0 },
    { name: 'stops.txt', data: Buffer.from(FEED['stops.txt']), method: 8 },
    { name: 'routes.txt', data: Buffer.from(FEED['routes.txt']), method: 0 },
  ]);
  const files = readZip(zip);
  assert.deepEqual([...files.keys()], ['stops.txt', 'routes.txt']);
  assert.equal(files.get('stops.txt').toString('utf8'), FEED['stops.txt']);
  assert.equal(files.get('routes.txt').toString('utf8'), FEED['routes.txt']);
});

test('readZip: não-zip gera Error claro', () => {
  assert.throws(() => readZip(Buffer.from('isto não é um zip, é só texto qualquer')), /readZip: .*zip/);
  assert.throws(() => readZip(Buffer.alloc(0)), /readZip/);
});

const hasZipCmd = spawnSync('zip', ['-v']).error === undefined;
test('readZip: zip real criado pelo comando zip', { skip: !hasZipCmd && 'comando zip ausente' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtfs-zip-'));
  try {
    const feedDir = path.join(dir, 'feed');
    fs.mkdirSync(path.join(feedDir, 'sub'), { recursive: true });
    for (const [name, text] of Object.entries(FEED)) fs.writeFileSync(path.join(feedDir, name), text);
    fs.writeFileSync(path.join(feedDir, 'sub', 'extra.txt'), 'extra');
    const zipPath = path.join(dir, 'feed.zip');
    spawnSync('zip', ['-q', '-r', zipPath, '.'], { cwd: feedDir, stdio: 'ignore' });

    const files = readZip(fs.readFileSync(zipPath));
    const norm = (k) => k.replace(/^\.\//, '');
    const byName = new Map([...files].map(([k, v]) => [norm(k), v]));
    for (const [name, text] of Object.entries(FEED)) {
      assert.equal(byName.get(name).toString('utf8'), text, name);
    }
    assert.equal(byName.get('sub/extra.txt').toString('utf8'), 'extra');
    assert.ok(![...files.keys()].some((k) => k.endsWith('/')), 'diretórios ignorados');

    // o mesmo bundle a partir do zip real e do Map original
    const a = compileGTFS(feedMap(), OPTS);
    const b = compileGTFS(files, OPTS);
    delete a.generatedAt;
    delete b.generatedAt;
    assert.deepEqual(b, a);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- GTFS ----------
const bundle = compileGTFS(feedMap(), OPTS);
const line = (id) => bundle.lines.find((l) => l.id === id);

test('bundle: forma geral e feed', () => {
  assert.ok(!Number.isNaN(Date.parse(bundle.generatedAt)));
  assert.deepEqual(bundle.feed, { publisher: 'Prefeitura Teste', version: '2026.1', agency: ['Viação Teste, Ltda'] });
  assert.deepEqual(
    bundle.lines.map((l) => l.id),
    ['R1', 'R2', 'R3'],
  );
});

test('stops: somente paradas usadas, com nome e posição', () => {
  assert.deepEqual(Object.keys(bundle.stops).sort(), ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']);
  assert.equal(bundle.stops.S1.name, 'Terminal Centro, Plataforma 1');
  assert.equal(bundle.stops.S3.name, 'Praça "da Sé"');
  assert.deepEqual(bundle.stops.S5.pos, [-23.51, -46.7]);
});

test('lines: código, nome, cores com #, vazio => null', () => {
  assert.deepEqual(
    { code: line('R1').code, name: line('R1').name, color: line('R1').color, text: line('R1').text },
    { code: '1', name: 'Centro, Bairro Alto', color: '#FF0000', text: '#FFFFFF' },
  );
  assert.deepEqual(
    { code: line('R2').code, name: line('R2').name, color: line('R2').color, text: line('R2').text },
    { code: 'R2', name: 'Vila Nova, via Centro', color: null, text: null },
  );
  assert.equal(line('R3').color, '#00FF00');
  assert.equal(line('R3').text, null);
});

test('patterns: agrupados por direção e sequência de paradas', () => {
  const r1 = line('R1');
  assert.equal(r1.pats.length, 2);
  assert.deepEqual(r1.pats[0].stops, ['S1', 'S2', 'S3', 'S4']);
  assert.equal(r1.pats[0].dir, 0);
  assert.equal(r1.pats[0].headsign, 'Bairro Alto');
  assert.deepEqual(r1.pats[1].stops, ['S4', 'S3', 'S2', 'S1']);
  assert.equal(r1.pats[1].dir, 1);
  assert.equal(r1.pats[1].headsign, 'Centro');

  // direction_id vazio conta como 0: T7 e T8 compartilham o padrão
  assert.equal(line('R2').pats.length, 1);
  assert.equal(line('R2').pats[0].dir, 0);
});

test('shape: Douglas-Peucker mantém extremos, remove colineares, mantém desvios', () => {
  const shape = line('R1').pats[0].shape;
  assert.deepEqual(shape, SHAPE_SH1);
  assert.deepEqual(shape[0], [-23.55, -46.65]);
  assert.deepEqual(shape[shape.length - 1], [-23.56, -46.66]);
});

test('shape: sem shape_id usa as posições das paradas; linha sem shapes também', () => {
  assert.deepEqual(line('R1').pats[1].shape, [
    [-23.565, -46.665],
    [-23.56, -46.66],
    [-23.555, -46.655],
    [-23.55, -46.65],
  ]);
  assert.deepEqual(line('R2').pats[0].shape, [
    [-23.51, -46.7],
    [-23.52, -46.71],
  ]);
});

test('trips: calendário, calendar_dates, depMin e offMin', () => {
  const r1 = line('R1');
  // sexta 27: WKD removido pelo calendar_dates; WKE não roda na sexta
  assert.equal(r1.trips['2026-11-27'], undefined);
  assert.deepEqual(Object.keys(r1.trips), ['2026-11-28', '2026-11-29', '2026-11-30']);

  // sábado 28: WKD adicionado + WKE (T3); ordenado por depMin
  assert.deepEqual(r1.trips['2026-11-28'], [
    [0, 360, [0, 10, 20, 30], 'T1'], // 06:00
    [1, 405, [0, 10, 20, 30], 'T4'], // 06:45, fora de ordem no arquivo
    [0, 420, [0, 10, 20, 30], 'T2'], // 07:00, S2 interpolado 07:10
    [0, 480, [0, 10, 20, 30], 'T3'], // 08:00 (WKE)
    [0, 1470, [0, 10, 20, 30], 'T6'], // 24:30:00
    [1, 1510, [0, 5, 10, 20], 'T5'], // 25:10:00
  ]);

  // domingo 29: só WKE
  assert.deepEqual(r1.trips['2026-11-29'], [[0, 480, [0, 10, 20, 30], 'T3']]);

  // segunda 30: WKD sem a viagem de fim de semana
  assert.deepEqual(r1.trips['2026-11-30'], [
    [0, 360, [0, 10, 20, 30], 'T1'],
    [1, 405, [0, 10, 20, 30], 'T4'],
    [0, 420, [0, 10, 20, 30], 'T2'],
    [0, 1470, [0, 10, 20, 30], 'T6'],
    [1, 1510, [0, 5, 10, 20], 'T5'],
  ]);
});

test('trips: linha R2 e linha sem viagens', () => {
  const r2 = line('R2');
  assert.equal(r2.trips['2026-11-27'], undefined);
  assert.deepEqual(r2.trips['2026-11-28'], [
    [0, 350, [0, 10], 'T7'], // 05:50 (WKD adicionado no sábado)
    [0, 1320, [0, 5], 'T8'], // 22:00 (WKE)
  ]);
  assert.deepEqual(r2.trips['2026-11-29'], [[0, 1320, [0, 5], 'T8']]);
  assert.deepEqual(r2.trips['2026-11-30'], [[0, 350, [0, 10], 'T7']]);

  assert.deepEqual(line('R3').trips, {});
  assert.deepEqual(line('R3').pats, []);
});

test('trips: janela de dias respeitada', () => {
  const one = compileGTFS(feedMap(), { today: '2026-11-27', days: 1 });
  assert.deepEqual(one.lines.find((l) => l.id === 'R1').trips, {});
  assert.deepEqual(one.lines.find((l) => l.id === 'R2').trips, {});
});

test('depMin aceita horas >= 24 (25:10:00 => 1510)', () => {
  const t5 = line('R1').trips['2026-11-30'].find((x) => x[1] === 1510);
  assert.ok(t5, 'viagem das 25:10 presente');
  assert.equal(t5[0], 1);
});
