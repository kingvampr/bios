'use strict';
// Minimal protobuf reader/writer for GTFS-Realtime (https://gtfs.org/realtime/reference/).
// No dependencies. Wire types: 0 varint, 1 fixed64, 2 length-delimited,
// 3/4 start/end group (skipped), 5 fixed32.
// Unknown fields are skipped. Absent optional fields are returned as null.

const EMPTY = Buffer.alloc(0);

function toBuffer(input) {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof Uint8Array) return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  throw new TypeError('gtfsrt: expected a Buffer or Uint8Array');
}

// ---------- reader ----------

function readVarint(buf, pos) {
  let value = 0n;
  let shift = 0n;
  for (let i = 0; ; i++) {
    if (pos >= buf.length) throw new Error('gtfsrt: truncated varint');
    if (i === 10) throw new Error('gtfsrt: varint longer than 10 bytes');
    const b = buf[pos++];
    value |= BigInt(b & 0x7f) << shift;
    shift += 7n;
    if ((b & 0x80) === 0) return { value, pos };
  }
}

function readFixed(buf, pos, n) {
  if (pos + n > buf.length) throw new Error('gtfsrt: truncated fixed field');
  return { value: buf.subarray(pos, pos + n), pos: pos + n };
}

function readValue(buf, pos, wt, num) {
  switch (wt) {
    case 0:
      return readVarint(buf, pos);
    case 1:
      return readFixed(buf, pos, 8);
    case 2: {
      const len = readVarint(buf, pos);
      const n = Number(len.value);
      const start = len.pos;
      if (start + n > buf.length) throw new Error('gtfsrt: truncated length-delimited field');
      return { value: buf.subarray(start, start + n), pos: start + n };
    }
    case 3:
      return { value: undefined, pos: skipGroup(buf, pos, num) };
    case 5:
      return readFixed(buf, pos, 4);
    default:
      throw new Error(`gtfsrt: unsupported wire type ${wt}`);
  }
}

function skipGroup(buf, pos, num) {
  for (;;) {
    const k = readVarint(buf, pos);
    const n = Number(k.value >> 3n);
    const wt = Number(k.value & 7n);
    if (n === 0) throw new Error('gtfsrt: field number 0');
    if (wt === 4) {
      if (n !== num) throw new Error('gtfsrt: mismatched end group');
      return k.pos;
    }
    pos = readValue(buf, k.pos, wt, n).pos;
  }
}

// Returns [{ num, wt, value }]. Varints are BigInt, LEN/fixed are Buffer slices.
function readFields(buf) {
  const fields = [];
  let pos = 0;
  while (pos < buf.length) {
    const k = readVarint(buf, pos);
    pos = k.pos;
    const num = Number(k.value >> 3n);
    const wt = Number(k.value & 7n);
    if (num === 0) throw new Error('gtfsrt: field number 0');
    if (wt === 4) throw new Error('gtfsrt: unexpected end group');
    const r = readValue(buf, pos, wt, num);
    pos = r.pos;
    if (r.value !== undefined) fields.push({ num, wt, value: r.value });
  }
  return fields;
}

// Last occurrence wins for singular fields.
function last(fields, num, wt) {
  let out;
  for (const f of fields) if (f.num === num && f.wt === wt) out = f.value;
  return out;
}

function all(fields, num, wt) {
  return fields.filter((f) => f.num === num && f.wt === wt).map((f) => f.value);
}

// Absent sub-message => no fields (every getter then yields null).
const parse = (buf) => (buf === undefined ? [] : readFields(buf));

const asStr = (b) => (b === undefined ? null : b.toString('utf8'));
const asU32 = (v) => (v === undefined ? null : Number(BigInt.asUintN(32, v)));
const asI32 = (v) => (v === undefined ? null : Number(BigInt.asIntN(32, v)));
const asU64 = (v) => (v === undefined ? null : Number(BigInt.asUintN(64, v)));
const asI64 = (v) => (v === undefined ? null : Number(BigInt.asIntN(64, v)));
const asF32 = (b) => (b === undefined ? null : b.readFloatLE(0));

function decodeTripDescriptor(buf) {
  const f = parse(buf);
  return {
    tripId: asStr(last(f, 1, 2)),
    routeId: asStr(last(f, 5, 2)),
    dir: asU32(last(f, 6, 0)),
  };
}

function decodeVehicleDescriptor(buf) {
  const f = parse(buf);
  return { id: asStr(last(f, 1, 2)), label: asStr(last(f, 2, 2)) };
}

function decodePosition(buf) {
  const f = parse(buf);
  return {
    lat: asF32(last(f, 1, 5)),
    lon: asF32(last(f, 2, 5)),
    bearing: asF32(last(f, 3, 5)),
    speed: asF32(last(f, 5, 5)),
  };
}

function decodeVehicle(entityId, buf) {
  const f = readFields(buf);
  const trip = decodeTripDescriptor(last(f, 1, 2));
  const pos = decodePosition(last(f, 2, 2));
  const veh = decodeVehicleDescriptor(last(f, 8, 2));
  return {
    id: entityId,
    vehicleId: veh.id,
    label: veh.label,
    tripId: trip.tripId,
    routeId: trip.routeId,
    dir: trip.dir,
    lat: pos.lat,
    lon: pos.lon,
    bearing: pos.bearing,
    speed: pos.speed,
    ts: asU64(last(f, 5, 0)),
    stopId: asStr(last(f, 7, 2)),
    seq: asU32(last(f, 3, 0)),
    status: asU32(last(f, 4, 0)),
  };
}

function decodeStopTimeEvent(buf) {
  const f = readFields(buf);
  return { time: asI64(last(f, 2, 0)), delay: asI32(last(f, 1, 0)) };
}

function decodeStopTimeUpdate(buf) {
  const f = readFields(buf);
  const arr = last(f, 2, 2);
  const dep = last(f, 3, 2);
  return {
    seq: asU32(last(f, 1, 0)),
    stopId: asStr(last(f, 4, 2)),
    arr: arr === undefined ? null : decodeStopTimeEvent(arr),
    dep: dep === undefined ? null : decodeStopTimeEvent(dep),
  };
}

function decodeTripUpdate(buf) {
  const f = readFields(buf);
  const trip = decodeTripDescriptor(last(f, 1, 2));
  const veh = decodeVehicleDescriptor(last(f, 3, 2));
  return {
    tripId: trip.tripId,
    routeId: trip.routeId,
    dir: trip.dir,
    vehicleId: veh.id,
    ts: asU64(last(f, 4, 0)),
    delay: asI32(last(f, 5, 0)),
    stops: all(f, 2, 2).map(decodeStopTimeUpdate),
  };
}

function decodeFeed(buffer) {
  const f = readFields(toBuffer(buffer));
  const header = parse(last(f, 1, 2));
  const timestamp = asU64(last(header, 3, 0));
  const vehicles = [];
  const updates = [];
  for (const entityBuf of all(f, 2, 2)) {
    const e = readFields(entityBuf);
    const id = asStr(last(e, 1, 2));
    const vp = last(e, 4, 2);
    if (vp !== undefined) vehicles.push(decodeVehicle(id, vp));
    const tu = last(e, 3, 2);
    if (tu !== undefined) updates.push(decodeTripUpdate(tu));
  }
  return { timestamp, vehicles, updates };
}

// ---------- writer (for tests) ----------

function varintBytes(n) {
  let v = BigInt.asUintN(64, BigInt(n));
  const out = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v !== 0n) b |= 0x80;
    out.push(b);
  } while (v !== 0n);
  return Buffer.from(out);
}

const tag = (num, wt) => varintBytes((num << 3) | wt);
const bytesField = (num, b) => Buffer.concat([tag(num, 2), varintBytes(b.length), b]);
const cat = (...parts) => Buffer.concat(parts);
const vint = (num, n) => (n == null ? EMPTY : cat(tag(num, 0), varintBytes(n)));
const str = (num, s) => (s == null ? EMPTY : bytesField(num, Buffer.from(String(s), 'utf8')));
const msg = (num, b) => bytesField(num, b);
const f32 = (num, x) => {
  if (x == null) return EMPTY;
  const b = Buffer.alloc(4);
  b.writeFloatLE(x, 0);
  return cat(tag(num, 5), b);
};

function encodeVehicleEntity(v) {
  const trip = msg(1, cat(str(1, v.tripId), str(5, v.routeId), vint(6, v.dir)));
  const position =
    v.lat == null && v.lon == null
      ? EMPTY
      : msg(2, cat(f32(1, v.lat), f32(2, v.lon), f32(3, v.bearing), f32(5, v.speed)));
  const vehicle =
    v.vehicleId == null && v.label == null
      ? EMPTY
      : msg(8, cat(str(1, v.vehicleId), str(2, v.label)));
  const body = cat(
    trip,
    position,
    vint(3, v.seq),
    vint(4, v.status),
    vint(5, v.ts),
    str(7, v.stopId),
    vehicle,
  );
  return cat(str(1, v.id), msg(4, body));
}

function encodeStopTimeEvent(e) {
  return cat(vint(1, e.delay), vint(2, e.time));
}

function encodeStopTimeUpdate(s) {
  return cat(
    vint(1, s.seq),
    s.arr ? msg(2, encodeStopTimeEvent(s.arr)) : EMPTY,
    s.dep ? msg(3, encodeStopTimeEvent(s.dep)) : EMPTY,
    str(4, s.stopId),
  );
}

function encodeTripUpdateEntity(u) {
  const trip = msg(1, cat(str(1, u.tripId), str(5, u.routeId), vint(6, u.dir)));
  const stops = (u.stops || []).map((s) => msg(2, encodeStopTimeUpdate(s)));
  const vehicle = u.vehicleId == null ? EMPTY : msg(3, str(1, u.vehicleId));
  return msg(3, cat(trip, ...stops, vehicle, vint(4, u.ts), vint(5, u.delay)));
}

function encodeFeed({ timestamp = null, vehicles = [], updates = [] } = {}) {
  const parts = [msg(1, cat(str(1, '2.0'), vint(3, timestamp)))];
  for (const v of vehicles) parts.push(msg(2, encodeVehicleEntity(v)));
  updates.forEach((u, i) => {
    parts.push(msg(2, cat(str(1, u.id ?? `tu-${i}`), encodeTripUpdateEntity(u))));
  });
  return cat(...parts);
}

module.exports = { decodeFeed, encodeFeed };
