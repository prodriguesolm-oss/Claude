// Testes da lógica de locais (regiões, histórico de visitas) e do To do / Notas. Rodar: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { regionsOf, subsOf, defaultRegionFor, placeArea, placeSearchFields, placeVisits, allPlaceVisitStats } from '../js/places.js';
import { catsOf, nextOrder, daysToDue, dueInfo, sortPending, sortDone, sortNotes, noteTitle, noteExcerpt } from '../js/tasks.js';
import { atMinutes, HOUR } from '../js/time.js';

const T = (dk, hm) => { const [h, m] = hm.split(':').map(Number); return atMinutes(dk, h * 60 + m); };
const NOW = T('2026-12-12', '18:00');
const base = () => ({
  places: [{ id: 'p1', name: 'Ilha de Paquetá', category: 'aventura', regionId: 'rC', subRegionId: 'sP', notes: 'barca na Praça XV' }],
  events: [], visits: [], commitments: [], items: [], history: [],
  regions: [
    { id: 'rZ', name: 'Zona Sul', kind: 'region' },
    { id: 'rC', name: 'Centro', kind: 'region' },
    { id: 'rN', name: 'Zona Norte', kind: 'region' },
    { id: 'sP', name: 'Paquetá', kind: 'sub', regionIds: ['rC'] },
    { id: 'sF', name: 'Floresta da Tijuca', kind: 'sub', regionIds: ['rZ', 'rN'] },
    { id: 'sB', name: 'Botafogo', kind: 'sub', regionIds: ['rZ'] },
  ],
  cats: [],
});

test('regiões em ordem alfabética; sub-regiões filtradas pela região escolhida', () => {
  const s = base();
  assert.deepEqual(regionsOf(s).map((r) => r.name), ['Centro', 'Zona Norte', 'Zona Sul']);
  assert.deepEqual(subsOf(s).map((r) => r.name), ['Botafogo', 'Floresta da Tijuca', 'Paquetá']);
  assert.deepEqual(subsOf(s, 'rZ').map((r) => r.name), ['Botafogo', 'Floresta da Tijuca']);
  assert.deepEqual(subsOf(s, 'rN').map((r) => r.name), ['Floresta da Tijuca']);
});

test('escolher a sub-região sem região preenche a região (a primeira em ordem alfabética)', () => {
  const s = base();
  assert.equal(defaultRegionFor(s, s.regions.find((r) => r.id === 'sF')).name, 'Zona Norte'); // Zona Norte < Zona Sul
  assert.equal(defaultRegionFor(s, s.regions.find((r) => r.id === 'sP')).name, 'Centro');
  assert.equal(defaultRegionFor(s, { kind: 'sub', regionIds: ['apagada'] }), null);
});

test('texto da região do local e campos de busca (nome, região, sub-região, observações)', () => {
  const s = base();
  assert.equal(placeArea(s, s.places[0]), 'Centro · Paquetá');
  assert.deepEqual(placeSearchFields(s, s.places[0]).slice(0, 4), ['Ilha de Paquetá', 'Centro', 'Paquetá', 'barca na Praça XV']);
});

test('histórico de visitas: agenda + "visitado" no mesmo dia conta uma vez só', () => {
  const s = base();
  s.visits.push({ id: 'v1', placeId: 'p1', start: T('2026-11-22', '12:30'), end: T('2026-11-22', '16:00'), status: 'done' });
  s.places[0].visited = true; s.places[0].visitedAt = T('2026-11-22', '15:26'); s.places[0].visitedVia = 'manual';
  const r = placeVisits(s, 'p1', NOW);
  assert.equal(r.list.length, 1);
  assert.equal(r.stats.totalMs / HOUR, 3.5);
});

test('histórico de visitas: "visitado" em outro dia conta 1h; eventos no local também; "não aconteceu" e futuro não', () => {
  const s = base();
  s.visits.push({ id: 'v1', placeId: 'p1', start: T('2026-11-22', '12:30'), end: T('2026-11-22', '16:00'), status: 'done' });
  s.visits.push({ id: 'v2', placeId: 'p1', start: T('2026-12-01', '10:00'), end: T('2026-12-01', '12:00'), status: 'missed' });
  s.visits.push({ id: 'v3', placeId: 'p1', start: T('2026-12-20', '10:00'), end: T('2026-12-20', '12:00'), status: 'planned' });
  s.events.push({ id: 'e1', placeId: 'p1', name: 'Festa de São Pedro', start: T('2026-06-29', '18:00'), end: T('2026-06-29', '22:00'), status: 'done' });
  s.places[0].visited = true; s.places[0].visitedAt = T('2026-03-10', '12:00');
  const r = placeVisits(s, 'p1', NOW);
  assert.deepEqual(r.list.map((x) => x.kind), ['visit', 'event', 'mark']);
  assert.equal(r.stats.count, 3);
  assert.equal(r.stats.totalMs / HOUR, 3.5 + 4 + 1);
  assert.equal(r.stats.last, T('2026-11-22', '12:30'));
  assert.equal(r.stats.first, T('2026-03-10', '12:00'));
  assert.equal(r.stats.daysSince, 20);
  assert.equal(r.stats.longestMs / HOUR, 4);
});

test('"última ida" conta dias do calendário (anteontem 20h = há 2 dias, mesmo à 1h da manhã)', () => {
  const s = base();
  s.visits.push({ id: 'v1', placeId: 'p1', start: T('2026-12-10', '20:00'), end: T('2026-12-10', '23:00'), status: 'done' });
  assert.equal(placeVisits(s, 'p1', T('2026-12-12', '01:00')).stats.daysSince, 2);
  assert.equal(placeVisits(s, 'p1', T('2026-12-10', '23:30')).stats.daysSince, 0);
  const all = allPlaceVisitStats(s, T('2026-12-12', '01:00'));
  assert.equal(all.get('p1').count, 1);
  assert.equal(all.get('p1').daysSince, 2);
  assert.equal(all.get('p1').estimated, false);
  assert.equal(all.has('p2'), false);
});

test('histórico de visitas: visitado sem data (importado) conta 1h "antes do Agentonator"', () => {
  const s = base();
  s.places[0].visited = true; s.places[0].visitedAt = null; s.places[0].visitedVia = 'import';
  const r = placeVisits(s, 'p1', NOW);
  assert.equal(r.list.length, 1);
  assert.equal(r.list[0].start, null);
  assert.equal(r.stats.totalMs, HOUR);
  assert.equal(r.stats.last, null);
});

test('To do: categorias na ordem escolhida e prazos', () => {
  const s = base();
  s.cats.push({ id: 'c2', scope: 'task', name: 'Cursos', order: 1 }, { id: 'c1', scope: 'task', name: 'Livros', order: 0 }, { id: 'n1', scope: 'note', name: 'Filosofia', order: 0 });
  assert.deepEqual(catsOf(s, 'task').map((c) => c.name), ['Livros', 'Cursos']);
  assert.equal(nextOrder(s, 'task'), 2);
  assert.equal(nextOrder(s, 'other'), 0);
  assert.equal(daysToDue({ due: '2026-12-15' }, NOW), 3);
  assert.equal(dueInfo({ due: '2026-12-10' }, NOW).label, 'atrasada · 2 dias');
  assert.equal(dueInfo({ due: '2026-12-12' }, NOW).tone, 'today');
  assert.equal(dueInfo({ due: '2026-12-13' }, NOW).label, 'vence amanhã');
  assert.equal(dueInfo({ due: '2027-01-20' }, NOW).label, 'até 20 jan 2027');
  assert.equal(dueInfo({}, NOW), null);
  const pend = sortPending([{ id: 'a', createdAt: 1 }, { id: 'b', due: '2026-12-20', createdAt: 2 }, { id: 'c', due: '2026-12-14', createdAt: 3 }, { id: 'd', createdAt: 0 }]);
  assert.deepEqual(pend.map((x) => x.id), ['c', 'b', 'd', 'a']);
  assert.deepEqual(sortDone([{ id: 'x', doneAt: 1 }, { id: 'y', doneAt: 5 }]).map((x) => x.id), ['y', 'x']);
});

test('Notas: título (ou 1ª linha), trecho e ordenação', () => {
  const a = { id: 'a', title: '', body: 'Sobre Sêneca\nA brevidade da vida…', createdAt: 1, updatedAt: 9 };
  const b = { id: 'b', title: 'Aurélio', body: 'Meditações', createdAt: 5, updatedAt: 6 };
  assert.equal(noteTitle(a), 'Sobre Sêneca');
  assert.equal(noteExcerpt(a), 'A brevidade da vida…');
  assert.equal(noteExcerpt(b), 'Meditações');
  assert.deepEqual(sortNotes([a, b]).map((x) => x.id), ['a', 'b']);
  assert.deepEqual(sortNotes([a, b], 'created').map((x) => x.id), ['b', 'a']);
  assert.deepEqual(sortNotes([a, b], 'title').map((x) => x.id), ['b', 'a']);
  assert.equal(noteTitle({ title: '', body: '' }), 'Nota sem título');
});

test('subtarefas: soltas, em etapas, travas e tarefa principal', async () => {
  const { subtasksOf, progressOf, nextStep, blockerOf, effectiveDue, doneChanges, isTopTask } = await import('../js/tasks.js');
  const st = { tasks: [
    { id: 'o', title: 'Óculos de grau', steps: true },
    { id: 'c', title: 'Compra dos óculos', parentId: 'o', order: 1, due: '2027-02-01' },
    { id: 'e', title: 'Exame de grau', parentId: 'o', order: 0, due: '2027-01-10' },
    { id: 'l', title: 'Lista solta' },
    { id: 'l1', title: 'a', parentId: 'l', order: 0 },
    { id: 'l2', title: 'b', parentId: 'l', order: 1 },
  ] };
  assert.deepEqual(subtasksOf(st, 'o').map((s) => s.id), ['e', 'c']);
  assert.equal(isTopTask(st.tasks[0]), true);
  assert.equal(isTopTask(st.tasks[1]), false);
  assert.equal(nextStep(subtasksOf(st, 'o')).id, 'e');
  assert.equal(blockerOf(st.tasks[0], subtasksOf(st, 'o'), 'c').id, 'e'); // compra depende do exame
  assert.equal(blockerOf(st.tasks[3], subtasksOf(st, 'l'), 'l2'), null); // soltas: sem trava
  assert.equal(effectiveDue(st.tasks[0], subtasksOf(st, 'o')), '2027-01-10');
  // marcar a compra antes do exame: travado
  assert.equal(doneChanges(st, 'c', true).blocked.id, 'e');
  // exame feito: a compra destrava; feita a compra, a principal fica feita
  st.tasks.find((t) => t.id === 'e').done = true;
  assert.equal(doneChanges(st, 'c', true).blocked, null);
  assert.deepEqual(doneChanges(st, 'c', true).changes, [{ id: 'c', done: true }, { id: 'o', done: true }]);
  assert.deepEqual(progressOf(subtasksOf(st, 'o')), { done: 1, total: 2 });
  // em etapas: desmarcar o exame com a compra feita desmarca a compra e reabre a principal
  st.tasks.find((t) => t.id === 'c').done = true;
  st.tasks.find((t) => t.id === 'o').done = true;
  const un = doneChanges(st, 'e', false);
  assert.deepEqual(un.changes, [{ id: 'e', done: false }, { id: 'c', done: false }, { id: 'o', done: false }]);
  assert.deepEqual(un.extra.map((s) => s.id), ['c']);
  // marcar a principal marca as subtarefas que faltam
  const all = doneChanges(st, 'l', true);
  assert.deepEqual(all.changes, [{ id: 'l', done: true }, { id: 'l1', done: true }, { id: 'l2', done: true }]);
});
