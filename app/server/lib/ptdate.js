'use strict';
// Extrai data/horário de eventos de legendas de Instagram em português do Brasil.
// Todas as datas são horário de Brasília (UTC-3, sem horário de verão), calculadas
// com aritmética explícita de offset: independe do fuso da máquina (TZ).

const DAY_MS = 86400000;
const BR_OFFSET_H = 3; // horário local = UTC - 3
const MAX_AHEAD_DAYS = 120;
const MAX_BACK_DAYS = 60;
const DEFAULT_START_H = 22;
const TITLE_MAX = 80;

const MONTHS = {
  janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6,
  julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
  jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6,
  jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
};
const MONTH_ALT = Object.keys(MONTHS).join('|');

const WEEKDAYS = {
  domingo: 0, dom: 0,
  segunda: 1, seg: 1,
  terca: 2,
  quarta: 3, qua: 3,
  quinta: 4, qui: 4,
  sexta: 5, sex: 5,
  sabado: 6, sab: 6,
};

// dd/mm ou dd.mm, com ano opcional (dd/mm/yyyy ou dd/mm/yy).
// Exclui: telefone, fração ("1/2 entrada"), preço ("R$ 5.10") e horário ("22.30h").
const NUMERIC_RE = new RegExp(
  '(?<![\\w\\/.,:])(\\d{1,2})([\\/.])(\\d{1,2})(?:\\2(\\d{4}|\\d{2}))?' +
  '(?!\\d)(?![\\/.:,]\\d)' +
  '(?!\\s*(?:h|hs|hrs|horas)\\b)' +
  '(?!\\s*(?:de\\s+)?(?:entrada|ingresso|meia|inteira|price|horas|reais|real|garrafa|copo|lata|dose)\\b)',
  'g');

// "6 de dezembro", "dia 13 de dezembro de 2026", "06 DEZ".
const WRITTEN_RE = new RegExp(
  '(?<!\\w)(?:dia\\s+)?(\\d{1,2})[º°]?\\s*(?:de\\s+)?(' + MONTH_ALT + ')(?!\\w)' +
  '(?:\\s*(?:de\\s+)?(\\d{4})(?!\\d))?',
  'g');

// "dia 6" (sem mês).
const DIA_RE = new RegExp(
  '(?<!\\w)dia\\s+(\\d{1,2})(?![\\d\\/.:])(?!\\s*(?:h|hs|hrs|horas)\\b)' +
  '(?!\\s*(?:de\\s+)?(?:' + MONTH_ALT + ')(?!\\w))',
  'g');

const HOJE_RE = /(?<!\w)hoje(?!\w)/g;
const AMANHA_RE = /(?<!\w)amanha(?!\w)/g;
// "sábado", "sexta-feira", "nesse sábado", "próxima sexta". Nomes de dia da semana
// "segunda/terça/quarta/quinta" exigem "feira" (evita "Quinta do ..." e similares).
const WEEKDAY_RE = new RegExp(
  '(?<!\\w)(?:(?:nesse|neste|nessa|nesta|esse|este|essa|esta|proxima|proximo|prox)\\s+)?' +
  '(?:(sabado|domingo|sexta)(?:\\s*-?\\s*feira)?|(segunda|terca|quarta|quinta)\\s*-?\\s*feira|(sab|dom|sex|seg|qua|qui))' +
  '(?!\\w)',
  'g');

// Horário: 23h, 22h30, 22:00, 22hrs, 23 horas, 00h30 (valida hora <= 23).
const TIME_RE = /(?<![\w\/.:,])(\d{1,2})(?:[:h](\d{2})(?!\d)|\s*(?:hrs?|hs|h|horas))(?!\w)/g;
const ATE_RE = /(?<!\w)ate\s*(?:as?\s*)?$/;
// "das 23h às 5h": o segundo horário é o fim quando vem logo após "às/as" e um horário.
const RANGE_END_RE = /(?:\d:\d{2}|\d\s*h(?:rs?|s|oras?)?\d{0,2})\s+as\s*$/;

const EMOJI_RE = /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200D\uFE0F\u20E3]/gu;
const HASHTAG_RE = /#[\p{L}\p{N}_]+/gu;
const EDGE_RE = /^[\s|•·\-–—*_~.,;:]+|[\s|•·\-–—*_~.,;:]+$/g;

/** Partes do instante em horário de Brasília (via UTC deslocado). */
function brazilParts(date) {
  const s = new Date(date.getTime() - BR_OFFSET_H * 3600000);
  return {
    y: s.getUTCFullYear(), mo: s.getUTCMonth() + 1, d: s.getUTCDate(),
    wd: s.getUTCDay(), h: s.getUTCHours(), mi: s.getUTCMinutes(),
  };
}

/** Data/hora local de Brasília -> instante (Date). */
function localToUtc(y, mo, d, h = 0, mi = 0) {
  return new Date(Date.UTC(y, mo - 1, d, h + BR_OFFSET_H, mi));
}

function dayKey(y, mo, d) {
  return Math.round(Date.UTC(y, mo - 1, d) / DAY_MS);
}

function ymdFromKey(k) {
  const t = new Date(k * DAY_MS);
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

function validYMD(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1) return false;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCDate() === d && t.getUTCMonth() === mo - 1;
}

/** Minúsculas, sem acentos (apenas para casar padrões; o título usa o original). */
function normalize(s) {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * Resolve dia/mês/ano informados. Sem ano: ano do post; se ficar mais de 60 dias
 * antes do post, usa o ano seguinte. Retorna chave de dia ou null se inválida.
 */
function resolveDate(day, month, yearStr, post, postDay) {
  if (yearStr !== undefined) {
    const year = yearStr.length === 2 ? 2000 + Number(yearStr) : Number(yearStr);
    return validYMD(year, month, day) ? dayKey(year, month, day) : null;
  }
  let year = post.y;
  if (!validYMD(year, month, day)) return null;
  let k = dayKey(year, month, day);
  if (postDay - k > MAX_BACK_DAYS) {
    year += 1;
    if (!validYMD(year, month, day)) return null;
    k = dayKey(year, month, day);
  }
  return k;
}

/** "dia N" sem mês: primeira ocorrência >= dia do post nos próximos 3 meses. */
function nextOccurrence(post, postDay, day) {
  for (let i = 0; i < 3; i++) {
    const total = post.mo - 1 + i;
    const y = post.y + Math.floor(total / 12);
    const mo = (total % 12) + 1;
    if (!validYMD(y, mo, day)) continue;
    const k = dayKey(y, mo, day);
    if (k >= postDay) return k;
  }
  return null;
}

/** Remove sobreposições (fica o casamento que começa antes, e o mais longo). */
function resolveOverlaps(raw) {
  raw.sort((a, b) => a.idx - b.idx || b.len - a.len);
  const out = [];
  let end = -1;
  for (const c of raw) {
    if (c.idx >= end) {
      out.push(c);
      end = c.idx + c.len;
    }
  }
  return out;
}

function collectExplicit(norm, post, postDay) {
  const raw = [];
  for (const m of norm.matchAll(NUMERIC_RE)) {
    if (/r\$\s*$/.test(norm.slice(Math.max(0, m.index - 6), m.index))) continue; // preço
    const k = resolveDate(Number(m[1]), Number(m[3]), m[4], post, postDay);
    if (k !== null) raw.push({ idx: m.index, len: m[0].length, dk: k });
  }
  for (const m of norm.matchAll(WRITTEN_RE)) {
    const k = resolveDate(Number(m[1]), MONTHS[m[2]], m[3], post, postDay);
    if (k !== null) raw.push({ idx: m.index, len: m[0].length, dk: k });
  }
  for (const m of norm.matchAll(DIA_RE)) {
    const k = nextOccurrence(post, postDay, Number(m[1]));
    if (k !== null) raw.push({ idx: m.index, len: m[0].length, dk: k });
  }
  return resolveOverlaps(raw);
}

function collectRelative(norm, post, postDay) {
  const raw = [];
  for (const m of norm.matchAll(HOJE_RE)) {
    raw.push({ idx: m.index, len: m[0].length, dk: postDay });
  }
  for (const m of norm.matchAll(AMANHA_RE)) {
    raw.push({ idx: m.index, len: m[0].length, dk: postDay + 1 });
  }
  for (const m of norm.matchAll(WEEKDAY_RE)) {
    const dow = WEEKDAYS[m[1] || m[2] || m[3]];
    let ahead = (dow - post.wd + 7) % 7;
    // mesmo dia só se o post for antes das 18h; depois, o próximo.
    if (ahead === 0 && post.h >= 18) ahead = 7;
    raw.push({ idx: m.index, len: m[0].length, dk: postDay + ahead });
  }
  return resolveOverlaps(raw);
}

function findTimes(norm) {
  const out = [];
  for (const m of norm.matchAll(TIME_RE)) {
    const h = Number(m[1]);
    const mi = m[2] !== undefined ? Number(m[2]) : 0;
    if (h > 23 || mi > 59) continue;
    const before = norm.slice(Math.max(0, m.index - 25), m.index);
    const isEnd = ATE_RE.test(before) || RANGE_END_RE.test(before);
    out.push({ h, mi, isEnd });
  }
  return out;
}

/** Título: primeira linha não vazia, sem emojis, hashtags e separadores; máx. 80 caracteres. */
function extractTitle(caption) {
  for (const raw of caption.split(/\r\n|\r|\n/)) {
    const s = raw
      .replace(EMOJI_RE, ' ')
      .replace(HASHTAG_RE, ' ')
      .replace(/\s+/g, ' ')
      .replace(EDGE_RE, '')
      .trim();
    if (s) return Array.from(s).slice(0, TITLE_MAX).join('');
  }
  return '';
}

/**
 * @param {string} caption legenda do post
 * @param {Date} postedAt instante da publicação
 * @param {Date} now reservado (não usado: datas relativas são ancoradas em postedAt)
 * @returns {null | { start: Date, end: Date|null, hasTime: boolean, title: string }}
 */
function extractEvent(caption, postedAt, now) { // eslint-disable-line no-unused-vars
  if (!(postedAt instanceof Date) || Number.isNaN(postedAt.getTime())) {
    throw new TypeError('postedAt deve ser uma Date válida');
  }
  if (typeof caption !== 'string' || !caption.trim()) return null;

  const post = brazilParts(postedAt);
  const postDay = dayKey(post.y, post.mo, post.d);
  const norm = normalize(caption);

  // Datas explícitas têm prioridade sobre relativas ("hoje", "sábado").
  const pick =
    collectExplicit(norm, post, postDay).find((c) => c.dk >= postDay) ||
    collectRelative(norm, post, postDay).find((c) => c.dk >= postDay);
  if (!pick || pick.dk - postDay > MAX_AHEAD_DAYS) return null;

  const times = findTimes(norm);
  const st = times.find((t) => !t.isEnd) || null;
  const en = times.find((t) => t.isEnd) || null;

  const ymd = ymdFromKey(pick.dk);
  const sh = st ? st.h : DEFAULT_START_H;
  const sm = st ? st.mi : 0;
  const start = localToUtc(ymd.y, ymd.mo, ymd.d, sh, sm);

  let end = null;
  if (en) {
    const endDay = en.h * 60 + en.mi < sh * 60 + sm ? pick.dk + 1 : pick.dk;
    const e = ymdFromKey(endDay);
    end = localToUtc(e.y, e.mo, e.d, en.h, en.mi);
  }

  return { start, end, hasTime: st !== null, title: extractTitle(caption) };
}

module.exports = { extractEvent, localToUtc, brazilParts, extractTitle };
