'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const { decodeFeed, encodeFeed } = require('../lib/gtfsrt.js');

// Compares vehicles: lat/lon within 1e-5, everything else exactly.
function assertVehiclesClose(actual, expected) {
  assert.strictEqual(actual.length, expected.length);
  actual.forEach((a, i) => {
    const e = expected[i];
    for (const k of ['lat', 'lon']) {
      if (e[k] === null) assert.strictEqual(a[k], null, `${k} of vehicle ${i}`);
      else assert.ok(Math.abs(a[k] - e[k]) < 1e-5, `${k} of vehicle ${i}: ${a[k]} vs ${e[k]}`);
    }
    const { lat: _la, lon: _lo, ...restA } = a;
    const { lat: _le, lon: _lno, ...restE } = e;
    assert.deepStrictEqual(restA, restE, `vehicle ${i}`);
  });
}

// ---- test-local raw encoders (independent of lib, used for unknown-field tests) ----
function varint(n) {
  const out = [];
  let v = BigInt(n);
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v !== 0n) b |= 0x80;
    out.push(b);
  } while (v !== 0n);
  return Buffer.from(out);
}
const key = (num, wt) => varint((num << 3) | wt);
const vf = (num, n) => Buffer.concat([key(num, 0), varint(n)]);
const lf = (num, b) => {
  const body = Buffer.isBuffer(b) ? b : Buffer.from(b, 'utf8');
  return Buffer.concat([key(num, 2), varint(body.length), body]);
};
const f32field = (num, x) => {
  const b = Buffer.alloc(4);
  b.writeFloatLE(x, 0);
  return Buffer.concat([key(num, 5), b]);
};
const fixed64Junk = (num) => Buffer.concat([key(num, 1), Buffer.alloc(8, 0xcd)]);
const fixed32Junk = (num) => Buffer.concat([key(num, 5), Buffer.alloc(4, 0xab)]);

test('round-trip: 2 vehicles (full + minimal) and a trip update with negative delay and int64 times', () => {
  const feed = {
    timestamp: 1795000100,
    vehicles: [
      {
        id: 'ent-1',
        vehicleId: 'bus-42',
        label: '42-A',
        tripId: 'T100',
        routeId: 'R7',
        dir: 1,
        lat: -23.55052,
        lon: -46.633308,
        bearing: 270.5,
        speed: 12.25,
        ts: 1795000090,
        stopId: 'S555',
        seq: 4,
        status: 2,
      },
      {
        id: 'ent-2',
        vehicleId: null,
        label: null,
        tripId: null,
        routeId: null,
        dir: null,
        lat: -23.6,
        lon: -46.7,
        bearing: null,
        speed: null,
        ts: null,
        stopId: null,
        seq: null,
        status: null,
      },
    ],
    updates: [
      {
        tripId: 'T200',
        routeId: 'R9',
        dir: 0,
        vehicleId: 'bus-42',
        ts: 1795000080,
        delay: -60,
        stops: [
          { seq: 1, stopId: 'S10', arr: { time: 1795000000, delay: -120 }, dep: null },
          { seq: 2, stopId: 'S11', arr: null, dep: { time: 1795000090, delay: 30 } },
        ],
      },
    ],
  };

  const decoded = decodeFeed(encodeFeed(feed));
  assert.strictEqual(decoded.timestamp, 1795000100);
  assertVehiclesClose(decoded.vehicles, feed.vehicles);
  assert.deepStrictEqual(decoded.updates, feed.updates);
});

test('unknown fields (varint 15, LEN 99, fixed32/64 and others) are skipped', () => {
  const tripBody = Buffer.concat([lf(1, 'T9'), vf(15, 300)]);
  const positionBody = Buffer.concat([f32field(1, -23.5), f32field(2, -46.5), fixed32Junk(40)]);
  const vehicleBody = Buffer.concat([
    lf(1, tripBody),
    lf(2, positionBody),
    vf(15, 300),
    lf(99, 'junk-bytes'),
    fixed64Junk(41),
    lf(7, 'S9'),
    vf(3, 5),
  ]);
  const vehicleEntity = Buffer.concat([
    lf(1, 'e9'),
    vf(15, 42),
    lf(99, 'entity-junk'),
    fixed64Junk(98),
    lf(4, vehicleBody),
  ]);
  const tripUpdateEntity = Buffer.concat([
    lf(1, 'e8'),
    lf(3, Buffer.concat([lf(1, lf(1, 'T8')), vf(9, 1), fixed32Junk(10)])),
  ]);
  const feedBuf = Buffer.concat([
    lf(1, Buffer.concat([vf(3, 1700000500), vf(77, 1)])),
    lf(2, vehicleEntity),
    vf(1000, 1),
    lf(2, tripUpdateEntity),
    lf(1001, 'top-level junk'),
  ]);

  const decoded = decodeFeed(feedBuf);
  assert.strictEqual(decoded.timestamp, 1700000500);
  assertVehiclesClose(decoded.vehicles, [
    {
      id: 'e9',
      vehicleId: null,
      label: null,
      tripId: 'T9',
      routeId: null,
      dir: null,
      lat: -23.5,
      lon: -46.5,
      bearing: null,
      speed: null,
      ts: null,
      stopId: 'S9',
      seq: 5,
      status: null,
    },
  ]);
  assert.deepStrictEqual(decoded.updates, [
    { tripId: 'T8', routeId: null, dir: null, vehicleId: null, ts: null, delay: null, stops: [] },
  ]);
});

test('empty buffer decodes to an empty feed', () => {
  assert.deepStrictEqual(decodeFeed(Buffer.alloc(0)), { timestamp: null, vehicles: [], updates: [] });
});

test('encodeFeed of an empty feed decodes back to an empty feed', () => {
  const buf = encodeFeed({ timestamp: null, vehicles: [], updates: [] });
  assert.deepStrictEqual(decodeFeed(buf), { timestamp: null, vehicles: [], updates: [] });
});

test('hand-crafted bytes (not via encodeFeed): single vehicle', () => {
  const bytes = Buffer.from([
    // FeedMessage.entity (field 2, LEN 44)
    0x12, 0x2c,
    //   FeedEntity.id (field 1) = "v1"
    0x0a, 0x02, 0x76, 0x31,
    //   FeedEntity.vehicle (field 4, LEN 38)
    0x22, 0x26,
    //     VehiclePosition.trip (field 1, LEN 8)
    0x0a, 0x06,
    //       trip_id (field 1) = "T1"
    0x0a, 0x02, 0x54, 0x31,
    //       direction_id (field 6, varint) = 1
    0x30, 0x01,
    //     VehiclePosition.position (field 2, LEN 10)
    0x12, 0x0a,
    //       latitude (field 1, fixed32 LE) = -23.5 (0xC1BC0000)
    0x0d, 0x00, 0x00, 0xbc, 0xc1,
    //       longitude (field 2, fixed32 LE) = -46.5 (0xC23A0000)
    0x15, 0x00, 0x00, 0x3a, 0xc2,
    //     current_stop_sequence (field 3, varint) = 5
    0x18, 0x05,
    //     timestamp (field 5, varint) = 1700000000
    0x28, 0x80, 0xe2, 0xcf, 0xaa, 0x06,
    //     stop_id (field 7) = "S1"
    0x3a, 0x02, 0x53, 0x31,
    //     VehiclePosition.vehicle (field 8, LEN 4)
    0x42, 0x04,
    //       VehicleDescriptor.id (field 1) = "B1"
    0x0a, 0x02, 0x42, 0x31,
  ]);
  assert.strictEqual(bytes.length, 46);

  assert.deepStrictEqual(decodeFeed(bytes), {
    timestamp: null,
    vehicles: [
      {
        id: 'v1',
        vehicleId: 'B1',
        label: null,
        tripId: 'T1',
        routeId: null,
        dir: 1,
        lat: -23.5,
        lon: -46.5,
        bearing: null,
        speed: null,
        ts: 1700000000,
        stopId: 'S1',
        seq: 5,
        status: null,
      },
    ],
    updates: [],
  });
});

test('hand-crafted bytes: negative int32 delay is a 10-byte varint, int64 time is read fully', () => {
  const bytes = Buffer.from([
    // FeedMessage.entity (field 2, LEN 25)
    0x12, 0x19,
    //   FeedEntity.trip_update (field 3, LEN 23)
    0x1a, 0x17,
    //     StopTimeUpdate container (field 2, LEN 21)
    0x12, 0x15,
    //       stop_sequence (field 1) = 1
    0x08, 0x01,
    //       arrival (field 2, LEN 17)
    0x12, 0x11,
    //         delay (field 1, int32 -120 as 10-byte varint)
    0x08, 0x88, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01,
    //         time (field 2, int64) = 1795000000
    0x10, 0xc0, 0x8d, 0xf6, 0xd7, 0x06,
  ]);
  assert.deepStrictEqual(decodeFeed(bytes), {
    timestamp: null,
    vehicles: [],
    updates: [
      {
        tripId: null,
        routeId: null,
        dir: null,
        vehicleId: null,
        ts: null,
        delay: null,
        stops: [{ seq: 1, stopId: null, arr: { time: 1795000000, delay: -120 }, dep: null }],
      },
    ],
  });
});

test('truncated input throws a clear error', () => {
  assert.throws(() => decodeFeed(Buffer.from([0x12, 0x05, 0x01])), /truncated/);
});
