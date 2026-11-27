'use strict';

// CSV RFC 4180: aspas, aspas escapadas (""), vírgulas e quebras de linha dentro de aspas,
// CRLF/LF, BOM UTF-8. Primeira linha = cabeçalho (nomes com trim). Linhas vazias são ignoradas.
function parseCSV(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i++;
        }
      } else {
        field += c;
        i++;
      }
    } else if (c === '"') {
      inQuotes = true;
      i++;
    } else if (c === ',') {
      row.push(field);
      field = '';
      i++;
    } else if (c === '\r' || c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += c === '\r' && text[i + 1] === '\n' ? 2 : 1;
    } else {
      field += c;
      i++;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }

  const lines = rows.filter((r) => r.some((v) => v.trim() !== ''));
  if (!lines.length) return [];

  const header = lines[0].map((h) => h.trim());
  return lines.slice(1).map((r) => {
    const obj = {};
    header.forEach((h, j) => {
      obj[h] = r[j] ?? '';
    });
    return obj;
  });
}

module.exports = { parseCSV };
