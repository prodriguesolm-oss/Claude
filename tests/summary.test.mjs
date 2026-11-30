// Testes do cálculo da aba Resumo. Rodar: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  easter, holidaysOf, isBusinessDay, periodRange, summarize, summaryGroups, measure, mergeAcc,
  splitByDay, buckets, fmtHours, nameKey, sameNameCommitments,
} from '../js/summary.js';
import { atMinutes, dateKey, HOUR } from '../js/time.js';

const T = (dk, hm) => { const [h, m] = hm.split(':').map(Number); return atMinutes(dk, h * 60 + m); };
const H = (ms) => ms / HOUR;
// segunda 23/11/2026 a domingo 29/11/2026; "agora" = domingo 29/11 20:00
const NOW = T('2026-11-29', '20:00');
const st = () => ({
  places: [
    { id: 'pT', name: 'Trilha', category: 'aventura' },
    { id: 'pM', name: 'Museu', category: 'cultura' },
    { id: 'pB', name: 'Bar', category: 'bares' },
  ],
  events: [], visits: [], items: [], commitments: [], history: [],
});

test('Páscoa e feriados (nacionais + Carnaval e Corpus Christi)', () => {
  assert.equal(dateKey(easter(2026).getTime()), '2026-04-05');
  assert.equal(dateKey(easter(2025).getTime()), '2025-04-20');
  assert.equal(dateKey(easter(2027).getTime()), '2027-03-28');
  const h = holidaysOf(2026);
  for (const k of ['2026-01-01', '2026-02-16', '2026-02-17', '2026-04-03', '2026-04-21', '2026-06-04', '2026-11-20', '2026-12-25']) assert.ok(h.has(k), k);
  assert.equal(isBusinessDay('2026-11-20'), false); // sexta, Consciência Negra
  assert.equal(isBusinessDay('2026-11-21'), false); // sábado
  assert.equal(isBusinessDay('2026-11-23'), true); // segunda
});

test('períodos: últimos 7 dias incluem hoje (até agora); o anterior tem o mesmo tamanho', () => {
  const p = periodRange('7d', NOW);
  assert.equal(p.days, 7);
  assert.equal(dateKey(p.from), '2026-11-23');
  assert.equal(p.to, NOW);
  assert.equal(p.bizDays, 5);
  assert.equal(dateKey(p.prevFrom), '2026-11-16');
  const p30 = periodRange('30d', NOW);
  assert.equal(p30.days, 30);
  assert.equal(p30.bizDays, 30 - 10 - 2); // 31/10–29/11: 10 dias de fim de semana e 2 feriados em dia de semana (02/11 e 20/11)
  const c = periodRange('custom', NOW, { from: '2026-11-16', to: '2026-12-31' }); // fim no futuro: corta em hoje
  assert.equal(c.days, 14);
  assert.equal(c.to, NOW);
});

test('item que atravessa a meia-noite conta em cada dia', () => {
  const parts = splitByDay(T('2026-11-27', '23:00'), T('2026-11-28', '07:30'));
  assert.deepEqual(parts.map(([k, ms]) => [k, H(ms)]), [['2026-11-27', 1], ['2026-11-28', 7.5]]);
});

test('horas por categoria: visitas e eventos feitos; "não aconteceu", futuro e Plano B sem escolha ficam de fora', () => {
  const s = st();
  s.visits.push({ id: 'v1', placeId: 'pT', start: T('2026-11-28', '08:00'), end: T('2026-11-28', '12:00'), status: 'done' });
  s.visits.push({ id: 'v2', placeId: 'pT', start: T('2026-11-24', '08:00'), end: T('2026-11-24', '10:00'), status: 'missed' });
  s.visits.push({ id: 'v3', placeId: 'pT', start: T('2026-11-30', '08:00'), end: T('2026-11-30', '10:00'), status: 'planned' });
  s.events.push({ id: 'e1', placeId: 'pB', name: 'Show de jazz', category: 'cultura', start: T('2026-11-26', '20:00'), end: T('2026-11-26', '22:30'), status: 'done' });
  // Plano B ainda sem escolha: as duas opções no mesmo horário, já passou
  s.visits.push({ id: 'o1', placeId: 'pM', start: T('2026-11-25', '14:00'), end: T('2026-11-25', '16:00'), status: 'planned', optGroup: 'g1', optRank: 0 });
  s.visits.push({ id: 'o2', placeId: 'pB', start: T('2026-11-25', '14:00'), end: T('2026-11-25', '16:00'), status: 'planned', optGroup: 'g1', optRank: 1 });
  const p = periodRange('7d', NOW);
  const r = summarize(s, p.from, p.to, NOW);
  assert.equal(H(r.get('cat:aventura').ms), 4);
  assert.equal(r.get('cat:aventura').count, 1);
  assert.equal(H(r.get('cat:cultura').ms), 2.5, 'evento usa a própria categoria (cultura), não a do local (bares)');
  assert.equal(r.get('cat:bares'), undefined);
  assert.equal(H(r.get('cat:aventura').bizMs), 0, 'sábado não é dia útil');
  assert.equal(H(r.get('cat:cultura').bizMs), 2.5, 'quinta é dia útil');
});

test('em andamento conta até agora', () => {
  const s = st();
  s.visits.push({ id: 'v1', placeId: 'pM', start: T('2026-11-29', '18:00'), end: T('2026-11-29', '22:00'), status: 'planned' });
  const p = periodRange('7d', NOW);
  assert.equal(H(summarize(s, p.from, p.to, NOW).get('cat:cultura').ms), 2);
});

test('compromissos: só os com "Incluir no resumo"; mesmo nome conta junto (semanal + único, maiúsculas/acentos)', () => {
  const s = st();
  s.commitments.push({ id: 'c1', name: 'Trabalho', kind: 'weekly', resumo: true, createdAt: 1, startDate: '2026-11-01', slots: [{ id: 'a', days: [1, 2, 3, 4, 5], startMin: 9 * 60, endMin: 17 * 60 }], overrides: {} });
  s.commitments.push({ id: 'c2', name: 'trabalho ', kind: 'once', createdAt: 2, start: T('2026-11-28', '10:00'), end: T('2026-11-28', '14:00'), status: null });
  s.commitments.push({ id: 'c3', name: 'Academia', kind: 'daily', createdAt: 3, startDate: '2026-11-01', slots: [{ id: 'a', startMin: 7 * 60, endMin: 8 * 60 }], overrides: {} });
  const groups = summaryGroups(s);
  assert.deepEqual(groups.map((g) => g.label), ['Trabalho']);
  assert.equal(groups[0].members.length, 2);
  const p = periodRange('7d', NOW);
  const r = summarize(s, p.from, p.to, NOW);
  const w = r.get('grp:trabalho');
  // seg–qui 8h (sexta 20/11 não está no período; sexta 27/11 conta) = 5 dias úteis × 8h + sábado 4h
  assert.equal(H(w.ms), 5 * 8 + 4);
  assert.equal(H(w.bizMs), 40);
  assert.equal(measure(w, p, 'day') / HOUR, 44 / 7);
  assert.equal(measure(w, p, 'biz') / HOUR, 8);
  assert.equal(r.get('grp:academia'), undefined, 'sem "Incluir no resumo" não entra');
  assert.equal(nameKey('  Terápia  da  Ana '), 'terapia da ana');
  assert.deepEqual(sameNameCommitments(s, 'TRABALHO', 'c1').map((c) => c.id), ['c2']);
});

test('compromisso encerrado (excluído depois de acontecer) continua contando no passado', () => {
  const s = st();
  const c = { id: 'c1', name: 'Terapia', kind: 'weekly', resumo: true, createdAt: 1, startDate: '2026-11-01', slots: [{ id: 'a', days: [2], startMin: 10 * 60, endMin: 11 * 60 }], overrides: {} };
  s.commitments.push({ ...c, past: [{ kind: 'weekly', slots: c.slots, startDate: c.startDate, untilDate: null, until: T('2026-11-26', '12:00') }], ended: true });
  const p = periodRange('7d', NOW);
  assert.equal(H(summarize(s, p.from, p.to, NOW).get('grp:terapia').ms), 1); // terça 24/11
});

test('soma, baldes para os mini-gráficos e formato das horas', () => {
  const a = { ms: HOUR, bizMs: HOUR, count: 1, byDay: new Map([['2026-11-23', HOUR]]), items: [1] };
  const b = { ms: 2 * HOUR, bizMs: 0, count: 2, byDay: new Map([['2026-11-28', 2 * HOUR]]), items: [2, 3] };
  const m = mergeAcc([a, b, undefined]);
  assert.equal(H(m.ms), 3); assert.equal(m.count, 3); assert.equal(m.items.length, 3);
  const p = periodRange('7d', NOW);
  const bs = buckets(p, m.byDay);
  assert.equal(bs.length, 7);
  assert.deepEqual(bs.map((x) => H(x.ms)), [1, 0, 0, 0, 0, 2, 0]);
  const long = periodRange('custom', NOW, { from: '2026-06-01', to: '2026-11-29' });
  assert.ok(buckets(long, m.byDay).length <= 27, 'períodos longos agrupam por semana');
  assert.equal(fmtHours(45 * 60_000), '45 min');
  assert.equal(fmtHours(12.5 * HOUR), '12h30');
  assert.equal(fmtHours(52 * HOUR), '52h');
  assert.equal(fmtHours(152.5 * HOUR), '152h');
  assert.equal(fmtHours(null), '—');
});
