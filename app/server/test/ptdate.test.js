'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert');
const { extractEvent, localToUtc, brazilParts, extractTitle } = require('../lib/ptdate.js');

// Todas as expectativas usam offset explícito (-03:00): independem de TZ.
const at = (iso) => new Date(iso);
const WED_POST = at('2026-12-03T15:00:00-03:00'); // quinta-feira no calendário; data 03/12/2026

function ev(caption, postedAt = WED_POST) {
  return extractEvent(caption, postedAt, postedAt);
}

function assertEvent(res, { start, end = null, hasTime, title }) {
  assert.notStrictEqual(res, null, 'esperava um evento');
  assert.strictEqual(res.start.getTime(), at(start).getTime(), `start: ${res.start.toISOString()}`);
  if (end === null) {
    assert.strictEqual(res.end, null, 'end deveria ser null');
  } else {
    assert.ok(res.end, 'esperava end');
    assert.strictEqual(res.end.getTime(), at(end).getTime(), `end: ${res.end.toISOString()}`);
  }
  assert.strictEqual(res.hasTime, hasTime, 'hasTime');
  if (title !== undefined) assert.strictEqual(res.title, title, 'title');
}

describe('helpers de fuso', () => {
  test('localToUtc aplica offset UTC-3 explicitamente', () => {
    assert.strictEqual(localToUtc(2026, 12, 6, 23, 0).toISOString(), '2026-12-07T02:00:00.000Z');
    assert.strictEqual(localToUtc(2026, 12, 6, 0, 0).toISOString(), '2026-12-06T03:00:00.000Z');
  });

  test('brazilParts usa o dia local de Brasília', () => {
    const p = brazilParts(at('2026-12-04T02:30:00Z')); // 03/12 23:30 em Brasília
    assert.deepStrictEqual(
      { y: p.y, mo: p.mo, d: p.d, h: p.h, mi: p.mi },
      { y: 2026, mo: 12, d: 3, h: 23, mi: 30 });
  });

  test('postedAt inválido lança TypeError; caption não-string retorna null', () => {
    assert.throws(() => extractEvent('x', new Date('nope'), new Date()), TypeError);
    assert.strictEqual(extractEvent(undefined, WED_POST, WED_POST), null);
    assert.strictEqual(ev(''), null);
  });
});

describe('exemplos da especificação', () => {
  test('baile com "Sábado 06/12 a partir das 23h" e "até 00h30"', () => {
    const r = ev('🔥 BAILE DO GOLD 🔥\nSábado 06/12 a partir das 23h\nLista free até 00h30 #cassino');
    assertEvent(r, {
      start: '2026-12-06T23:00:00-03:00',
      end: '2026-12-07T00:30:00-03:00',
      hasTime: true,
      title: 'BAILE DO GOLD',
    });
  });

  test('"HOJE TEM! Pagode no Salento às 20h"', () => {
    assertEvent(ev('HOJE TEM! Pagode no Salento às 20h'), {
      start: '2026-12-03T20:00:00-03:00', hasTime: true,
      title: 'HOJE TEM! Pagode no Salento às 20h',
    });
  });

  test('"Dia 13 de dezembro — Lambe convida" (sem horário: 22h)', () => {
    assertEvent(ev('Dia 13 de dezembro — Lambe convida'), {
      start: '2026-12-13T22:00:00-03:00', hasTime: false,
      title: 'Dia 13 de dezembro — Lambe convida',
    });
  });

  test('"SEX 05.12 | 23H | GOLD LOUNGE": data dd.mm vence o dia da semana', () => {
    assertEvent(ev('SEX 05.12 | 23H | GOLD LOUNGE'), {
      start: '2026-12-05T23:00:00-03:00', hasTime: true,
      title: 'SEX 05.12 | 23H | GOLD LOUNGE',
    });
  });

  test('"amanhã 22hrs open bar até 2h" cruza a meia-noite', () => {
    assertEvent(ev('amanhã 22hrs open bar até 2h'), {
      start: '2026-12-04T22:00:00-03:00',
      end: '2026-12-05T02:00:00-03:00',
      hasTime: true,
      title: 'amanhã 22hrs open bar até 2h',
    });
  });

  test('"Neste sábado tem Sunset Sessions" (post na quinta: próximo sábado)', () => {
    assertEvent(ev('Neste sábado tem Sunset Sessions'), {
      start: '2026-12-05T22:00:00-03:00', hasTime: false,
      title: 'Neste sábado tem Sunset Sessions',
    });
  });

  test('"Próxima sexta-feira tem festa"', () => {
    assertEvent(ev('Próxima sexta-feira tem festa'), {
      start: '2026-12-04T22:00:00-03:00', hasTime: false,
      title: 'Próxima sexta-feira tem festa',
    });
  });

  test('"Réveillon 31/12 até 5h" termina no dia 1 de janeiro', () => {
    assertEvent(ev('Réveillon 31/12 até 5h', at('2026-12-20T12:00:00-03:00')), {
      start: '2026-12-31T22:00:00-03:00',
      end: '2027-01-01T05:00:00-03:00',
      hasTime: false,
      title: 'Réveillon 31/12 até 5h',
    });
  });
});

describe('formatos de data', () => {
  test('dd/mm/yyyy com ano explícito', () => {
    assertEvent(ev('Sábado 06/12/2026 23h'), { start: '2026-12-06T23:00:00-03:00', hasTime: true });
  });

  test('dd/mm/yy com ano de dois dígitos', () => {
    assertEvent(ev('Dia 06/12/26 23h'), { start: '2026-12-06T23:00:00-03:00', hasTime: true });
  });

  test('d/m sem zero à esquerda com horário 22h30', () => {
    assertEvent(ev('6/12 festa 22h30'), { start: '2026-12-06T22:30:00-03:00', hasTime: true });
  });

  test('dd.mm com texto depois', () => {
    assertEvent(ev('06.12 Baile'), { start: '2026-12-06T22:00:00-03:00', hasTime: false });
  });

  test('data entre parênteses "sábado (06/12)"', () => {
    assertEvent(ev('sábado (06/12)'), { start: '2026-12-06T22:00:00-03:00', hasTime: false });
  });

  test('"6 de dezembro" por extenso', () => {
    assertEvent(ev('Festa 6 de dezembro'), { start: '2026-12-06T22:00:00-03:00', hasTime: false });
  });

  test('"06 DEZ" com mês abreviado em maiúsculas', () => {
    assertEvent(ev('SÁB 06 DEZ • 23H'), { start: '2026-12-06T23:00:00-03:00', hasTime: true });
  });

  test('"dia 6" sem mês usa o mês do post', () => {
    assertEvent(ev('Dia 6 tem pagode'), { start: '2026-12-06T22:00:00-03:00', hasTime: false });
  });

  test('"dia 6" posted 28/12 vai para janeiro do ano seguinte', () => {
    assertEvent(ev('Dia 6 tem pagode', at('2026-12-28T10:00:00-03:00')), {
      start: '2027-01-06T22:00:00-03:00', hasTime: false,
    });
  });

  test('horário 22:00 no formato hh:mm', () => {
    assertEvent(ev('Sábado 06/12 às 23:00'), { start: '2026-12-06T23:00:00-03:00', hasTime: true });
  });
});

describe('dia da semana relativo', () => {
  test('"sábado" no próprio sábado antes das 18h é hoje', () => {
    assertEvent(ev('Sábado tem festa', at('2026-12-05T17:00:00-03:00')), {
      start: '2026-12-05T22:00:00-03:00', hasTime: false,
    });
  });

  test('"sábado" no sábado depois das 18h vai para a semana seguinte', () => {
    assertEvent(ev('Sábado tem festa', at('2026-12-05T19:00:00-03:00')), {
      start: '2026-12-12T22:00:00-03:00', hasTime: false,
    });
  });

  test('"hoje à noite" = hoje, 22h', () => {
    assertEvent(ev('Hoje à noite tem open bar'), { start: '2026-12-03T22:00:00-03:00', hasTime: false });
  });

  test('"hoje" usa o dia de Brasília, não o dia UTC', () => {
    // 04/12 02:30 UTC = 03/12 23:30 em Brasília
    const r = ev('HOJE tem baile 23h', at('2026-12-04T02:30:00Z'));
    assertEvent(r, { start: '2026-12-03T23:00:00-03:00', hasTime: true });
  });

  test('"sexta" sem data no post de quinta cai na sexta seguinte', () => {
    assertEvent(ev('Sexta tem Gold'), { start: '2026-12-04T22:00:00-03:00', hasTime: false });
  });

  test('"Quinta do Gold" (nome de casa) não é dia da semana', () => {
    assert.strictEqual(ev('Quinta do Gold, ingressos na bio'), null);
  });
});

describe('múltiplas datas', () => {
  test('primeira data >= início do dia do post', () => {
    assertEvent(ev('Dias 01/11 e 06/12 no Gold'), { start: '2026-12-06T22:00:00-03:00', hasTime: false });
  });

  test('entre duas datas futuras, a primeira', () => {
    assertEvent(ev('Sáb 05/12 e dom 06/12 23h'), { start: '2026-12-05T23:00:00-03:00', hasTime: true });
  });

  test('data de hoje (post no mesmo dia) é aceita', () => {
    assertEvent(ev('Sábado 06/12 23h', at('2026-12-06T10:00:00-03:00')), {
      start: '2026-12-06T23:00:00-03:00', hasTime: true,
    });
  });
});

describe('virada de ano e limites', () => {
  test('post em 28/12 sobre "03/01" => 03/01 do ano seguinte', () => {
    assertEvent(ev('Virada 03/01 23h', at('2026-12-28T10:00:00-03:00')), {
      start: '2027-01-03T23:00:00-03:00', hasTime: true,
    });
  });

  test('post em janeiro sobre "05/02" fica no mesmo ano', () => {
    assertEvent(ev('Sábado 05/02 23h', at('2026-01-10T10:00:00-03:00')), {
      start: '2026-02-05T23:00:00-03:00', hasTime: true,
    });
  });

  test('data sem ano mais de 60 dias antes do post vira o ano seguinte, e fica longe demais => null', () => {
    assert.strictEqual(ev('Festa 10/06 23h'), null);
  });

  test('data mais de 120 dias depois do post => null', () => {
    assert.strictEqual(ev('Réveillon 31/12/2027'), null);
  });

  test('exatamente dentro da janela de 120 dias é aceito', () => {
    // 03/12/2026 + 120 dias = 01/04/2027
    assertEvent(ev('Festa 01/04/2027 23h'), { start: '2027-04-01T23:00:00-03:00', hasTime: true });
  });

  test('data inválida (31/02) => null', () => {
    assert.strictEqual(ev('Festa 31/02 23h'), null);
  });
});

describe('ruídos que não são datas', () => {
  test('telefone "(53) 99999-1234" não gera data', () => {
    assert.strictEqual(ev('Reservas (53) 99999-1234 e direct'), null);
  });

  test('telefone junto de data real: só a data conta', () => {
    assertEvent(ev('Reservas (53) 99999-1234 — Sábado 06/12'), {
      start: '2026-12-06T22:00:00-03:00', hasTime: false, title: 'Reservas (53) 99999-1234 — Sábado 06/12',
    });
  });

  test('preço "R$ 30,00" não gera data', () => {
    assert.strictEqual(ev('Chopp R$ 30,00 e caipi R$ 25,00'), null);
  });

  test('preço "R$ 5.10" não vira 5 de outubro', () => {
    assert.strictEqual(ev('Caipi R$ 5.10 e open bar até 2h'), null);
  });

  test('"1/2 entrada" não vira 1 de fevereiro', () => {
    assert.strictEqual(ev('Lista 1/2 entrada R$ 30,00 até 00h30'), null);
  });

  test('"1/2 entrada" com data real ao lado usa só a data', () => {
    assertEvent(ev('1/2 entrada até 00h30 — Sexta 04/12 23h'), {
      start: '2026-12-04T23:00:00-03:00',
      end: '2026-12-05T00:30:00-03:00',
      hasTime: true,
      title: '1/2 entrada até 00h30 — Sexta 04/12 23h',
    });
  });

  test('"1 hora de open bar" não vira horário 01h', () => {
    assertEvent(ev('1 hora de open bar, sábado 06/12 23h'), {
      start: '2026-12-06T23:00:00-03:00', hasTime: true,
    });
  });

  test('legenda sem data nem horário => null', () => {
    assert.strictEqual(ev('Bora dançar!!! Vem com a gente 🎉'), null);
  });
});

describe('horário de início e fim', () => {
  test('"Sábado 23h até às 05h" => fim no domingo às 5h', () => {
    assertEvent(ev('Sábado 23h até às 05h'), {
      start: '2026-12-05T23:00:00-03:00',
      end: '2026-12-06T05:00:00-03:00',
      hasTime: true,
    });
  });

  test('"Sábado das 23h às 5h" (intervalo) => fim no domingo às 5h', () => {
    assertEvent(ev('Sábado das 23h às 5h'), {
      start: '2026-12-05T23:00:00-03:00',
      end: '2026-12-06T05:00:00-03:00',
      hasTime: true,
    });
  });

  test('horário sem "até" => end null', () => {
    assertEvent(ev('Sábado 06/12 às 22h30'), { start: '2026-12-06T22:30:00-03:00', end: null, hasTime: true });
  });

  test('"até 2h" sem horário de início => começa 22h e termina no dia seguinte', () => {
    assertEvent(ev('Sábado 06/12 open bar até 2h'), {
      start: '2026-12-06T22:00:00-03:00',
      end: '2026-12-07T02:00:00-03:00',
      hasTime: false,
    });
  });
});

describe('título', () => {
  test('remove emojis e hashtags, mantém pontuação do texto', () => {
    assert.strictEqual(extractTitle('🔥 BAILE DO GOLD 🔥\nSábado 06/12 #cassino'), 'BAILE DO GOLD');
  });

  test('pula a primeira linha se ficar vazia após limpeza', () => {
    assertEvent(ev('🎉🎉\n#gold #lista\nSábado 06/12 23h Baile'), {
      start: '2026-12-06T23:00:00-03:00', hasTime: true, title: 'Sábado 06/12 23h Baile',
    });
  });

  test('máximo de 80 caracteres', () => {
    const t = extractTitle('🔥🔥 ' + 'A'.repeat(100) + '\nSábado 06/12');
    assert.strictEqual(t.length, 80);
    assert.strictEqual(t, 'A'.repeat(80));
  });

  test('título preserva dígitos e acentos', () => {
    assert.strictEqual(extractTitle('Édição 2 · Pagode da Vovó 🎶'), 'Édição 2 · Pagode da Vovó');
  });
});
