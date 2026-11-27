'use strict';
const zlib = require('zlib');

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

function fail(msg) {
  throw new Error(`readZip: ${msg}`);
}

// Retorna um Map nome -> Buffer com o conteúdo de cada arquivo (diretórios ignorados).
function readZip(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) fail('não é um arquivo zip');

  // End of central directory: fica no fim, seguido de até 65535 bytes de comentário.
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
    if (buffer.readUInt32LE(i) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) fail('não é um arquivo zip (end of central directory não encontrado)');

  const count = buffer.readUInt16LE(eocd + 10);
  let p = buffer.readUInt32LE(eocd + 16);
  if (count === 0xffff || p === 0xffffffff) fail('zip64 não é suportado');

  const out = new Map();
  for (let n = 0; n < count; n++) {
    if (p + 46 > buffer.length || buffer.readUInt32LE(p) !== CEN_SIG) fail('central directory corrompido');
    const method = buffer.readUInt16LE(p + 10);
    const csize = buffer.readUInt32LE(p + 20);
    const nameLen = buffer.readUInt16LE(p + 28);
    const extraLen = buffer.readUInt16LE(p + 30);
    const commentLen = buffer.readUInt16LE(p + 32);
    const localOffset = buffer.readUInt32LE(p + 42);
    const name = buffer.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;

    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== LOC_SIG) {
      fail(`cabeçalho local inválido (${name})`);
    }
    const start =
      localOffset + 30 + buffer.readUInt16LE(localOffset + 26) + buffer.readUInt16LE(localOffset + 28);
    const raw = buffer.subarray(start, start + csize);
    if (raw.length !== csize) fail(`dados truncados (${name})`);

    if (method === 0) out.set(name, Buffer.from(raw));
    else if (method === 8) out.set(name, zlib.inflateRawSync(raw));
    else fail(`método de compressão ${method} não suportado (${name})`);
  }
  return out;
}

module.exports = { readZip };
