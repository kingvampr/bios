'use strict';
const { parseCSV } = require('./csv');

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']; // índice = getUTCDay()
const TOL_M = 8;

const r1 = (x) => Math.round(x * 10) / 10 + 0; // +0 evita -0
const r5 = (x) => Math.round(x * 1e5) / 1e5 + 0;
const hex = (v) => (v && v.trim() ? '#' + v.trim().replace(/^#/, '') : null);
const addDays = (iso, n) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// "HH:MM:SS" (HH pode passar de 23) -> segundos desde a meia-noite; vazio/inválido -> null
function hms(s) {
  const m = /^\s*(\d+):(\d{1,2}):(\d{1,2})\s*$/.exec(s || '');
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : null;
}

// Interpola linearmente (pela ordem) os horários vazios; antes/depois dos conhecidos, repete o extremo.
function fillTimes(t) {
  const known = t.flatMap((v, i) => (v == null ? [] : [i]));
  if (!known.length) return null;
  const out = t.slice();
  for (let k = 0; k + 1 < known.length; k++) {
    const a = known[k];
    const b = known[k + 1];
    for (let i = a + 1; i < b; i++) out[i] = out[a] + ((out[b] - out[a]) * (i - a)) / (b - a);
  }
  const first = known[0];
  const last = known[known.length - 1];
  for (let i = 0; i < first; i++) out[i] = out[first];
  for (let i = last + 1; i < out.length; i++) out[i] = out[last];
  return out;
}

// Douglas-Peucker com distância em metros (projeção equirretangular local).
function simplify(pts, tolM) {
  if (pts.length < 3) return pts;
  const meanLat = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const kx = 111320 * Math.cos((meanLat * Math.PI) / 180);
  const xy = pts.map(([la, lo]) => [lo * kx, la * 110540]);

  const segDist = ([px, py], [ax, ay], [bx, by]) => {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  };

  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let max = 0;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(xy[i], xy[a], xy[b]);
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (max > tolM) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

function buildShape(shapes, shapeId, stopIds, stops) {
  const pts = shapes.get(shapeId);
  const line =
    pts && pts.length >= 2
      ? simplify(pts, TOL_M)
      : stopIds.map((id) => stops.get(id)?.pos).filter(Boolean);
  return line.map(([la, lo]) => [r5(la), r5(lo)]);
}

function compileGTFS(files, { today, days = 14 } = {}) {
  today = today || new Date().toISOString().slice(0, 10);
  const T = (name) => {
    const buf = files.get(name);
    return buf ? parseCSV(Buffer.isBuffer(buf) ? buf.toString('utf8') : String(buf)) : [];
  };

  const stops = new Map();
  for (const s of T('stops.txt')) stops.set(s.stop_id, { name: s.stop_name || '', pos: [+s.stop_lat, +s.stop_lon] });

  const routes = T('routes.txt');
  const routeMap = new Map(routes.map((r) => [r.route_id, r]));

  const stopTimes = new Map();
  for (const st of T('stop_times.txt')) {
    if (!stopTimes.has(st.trip_id)) stopTimes.set(st.trip_id, []);
    stopTimes.get(st.trip_id).push(st);
  }
  for (const list of stopTimes.values()) list.sort((a, b) => +a.stop_sequence - +b.stop_sequence);

  const shapeGroups = new Map();
  for (const p of T('shapes.txt')) {
    if (!shapeGroups.has(p.shape_id)) shapeGroups.set(p.shape_id, []);
    shapeGroups.get(p.shape_id).push({ seq: +p.shape_pt_sequence, pt: [+p.shape_pt_lat, +p.shape_pt_lon] });
  }
  const shapes = new Map();
  for (const [id, list] of shapeGroups) {
    shapes.set(id, list.sort((a, b) => a.seq - b.seq).map((x) => x.pt));
  }

  const calendar = new Map();
  for (const c of T('calendar.txt')) {
    calendar.set(c.service_id, {
      start: (c.start_date || '').trim(),
      end: (c.end_date || '').trim(),
      on: DAYS.map((d) => (c[d] || '').trim() === '1'),
    });
  }
  const exceptions = new Map(); // service_id -> Map(YYYYMMDD -> exception_type)
  for (const e of T('calendar_dates.txt')) {
    if (!exceptions.has(e.service_id)) exceptions.set(e.service_id, new Map());
    exceptions.get(e.service_id).set(e.date.trim(), e.exception_type.trim());
  }
  // date: 'YYYY-MM-DD'
  const isActive = (sid, date) => {
    const d = date.replace(/-/g, '');
    const ex = exceptions.get(sid)?.get(d);
    if (ex === '1') return true;
    if (ex === '2') return false;
    const c = calendar.get(sid);
    return !!c && d >= c.start && d <= c.end && c.on[new Date(date + 'T00:00:00Z').getUTCDay()];
  };

  // Padrões e viagens (uma entrada por viagem, sem data ainda).
  const lineState = new Map(); // route_id -> { pats, index }
  const served = [];
  const usedStops = new Set();
  for (const t of T('trips.txt')) {
    const route = routeMap.get(t.route_id);
    const sts = stopTimes.get(t.trip_id);
    if (!route || !sts?.length) continue;

    const times = fillTimes(sts.map((s) => hms(s.arrival_time) ?? hms(s.departure_time)));
    if (!times) continue;
    const dep = hms(sts[0].departure_time) ?? times[0];
    const ids = sts.map((s) => s.stop_id);
    const dir = Number(t.direction_id) || 0;

    if (!lineState.has(t.route_id)) lineState.set(t.route_id, { pats: [], index: new Map() });
    const ls = lineState.get(t.route_id);
    const key = JSON.stringify([dir, ids]);
    let pi = ls.index.get(key);
    if (pi === undefined) {
      pi = ls.pats.length;
      ls.index.set(key, pi);
      ls.pats.push({
        dir,
        headsign: t.trip_headsign || '',
        stops: ids,
        shape: buildShape(shapes, t.shape_id, ids, stops),
      });
    }
    ids.forEach((id) => usedStops.add(id));
    served.push({
      route: t.route_id,
      service: t.service_id,
      entry: [pi, Math.floor(dep / 60), times.map((x) => r1((x - dep) / 60)), t.trip_id],
    });
  }

  // Viagens por data de serviço.
  const tripsByLine = new Map(routes.map((r) => [r.route_id, {}]));
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    for (const s of served) {
      if (!isActive(s.service, date)) continue;
      const byDate = tripsByLine.get(s.route);
      (byDate[date] ||= []).push(s.entry);
    }
  }
  for (const byDate of tripsByLine.values()) {
    for (const list of Object.values(byDate)) list.sort((a, b) => a[1] - b[1]);
  }

  const lines = routes.map((r) => ({
    id: r.route_id,
    code: r.route_short_name || r.route_id,
    name: r.route_long_name || '',
    color: hex(r.route_color),
    text: hex(r.route_text_color),
    pats: lineState.get(r.route_id)?.pats || [],
    trips: tripsByLine.get(r.route_id),
  }));

  const stopsOut = {};
  for (const id of usedStops) stopsOut[id] = stops.get(id) || { name: '', pos: null };

  const fi = T('feed_info.txt')[0] || {};
  return {
    generatedAt: new Date().toISOString(),
    feed: {
      publisher: fi.feed_publisher_name || null,
      version: fi.feed_version || null,
      agency: T('agency.txt').map((a) => a.agency_name).filter(Boolean),
    },
    stops: stopsOut,
    lines,
  };
}

module.exports = { compileGTFS };
