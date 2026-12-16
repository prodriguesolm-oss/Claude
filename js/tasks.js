// Lógica pura do To do e das Notas: categorias (ordem escolhida pelo usuário), prazos e ordenação.
import { parseDateKey, startOfDay, MONTHS_SHORT } from './time.js';
import { collator } from './util.js';

/** categorias de um escopo ('task' = To do, 'note' = Notas), na ordem escolhida */
export const catsOf = (state, scope) => (state.cats || [])
  .filter((c) => c.scope === scope)
  .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || collator.compare(a.name || '', b.name || ''));

/** próximo número de ordem (a categoria nova entra no fim) */
export const nextOrder = (state, scope) => Math.max(-1, ...catsOf(state, scope).map((c) => c.order ?? 0)) + 1;

/** dias até o prazo (negativo = atrasada); null sem prazo */
export function daysToDue(t, now = Date.now()) {
  if (!t.due) return null;
  return Math.round((parseDateKey(t.due).getTime() - startOfDay(now)) / 86_400_000);
}

/** texto e tom do prazo: 'late' (atrasada), 'today', 'soon' (até 3 dias), 'later' */
export function dueInfo(t, now = Date.now()) {
  const n = daysToDue(t, now);
  if (n == null) return null;
  const d = parseDateKey(t.due);
  const date = `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}${d.getFullYear() !== new Date(now).getFullYear() ? ` ${d.getFullYear()}` : ''}`;
  if (t.done) return { label: `prazo ${date}`, tone: 'later', n };
  if (n < 0) return { label: `atrasada · ${-n} ${n === -1 ? 'dia' : 'dias'}`, tone: 'late', n };
  if (n === 0) return { label: 'vence hoje', tone: 'today', n };
  if (n === 1) return { label: 'vence amanhã', tone: 'soon', n };
  if (n <= 3) return { label: `vence em ${n} dias`, tone: 'soon', n };
  return { label: `até ${date}`, tone: 'later', n };
}

/** pendentes: com prazo primeiro (o mais próximo antes), depois sem prazo (ordem em que foram criadas) */
export function sortPending(list) {
  return [...list].sort((a, b) => (a.due ? 0 : 1) - (b.due ? 0 : 1) || (a.due && b.due ? a.due.localeCompare(b.due) : 0) || (a.createdAt || 0) - (b.createdAt || 0));
}

/** feitas: a mais recente primeiro */
export const sortDone = (list) => [...list].sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));

/** notas: 'edited' (editadas recentemente), 'created' (criadas recentemente), 'title' (A–Z) */
export function sortNotes(list, how = 'edited') {
  if (how === 'title') return [...list].sort((a, b) => collator.compare(noteTitle(a), noteTitle(b)));
  const k = how === 'created' ? 'createdAt' : 'updatedAt';
  return [...list].sort((a, b) => (b[k] || 0) - (a[k] || 0));
}

/** título mostrado de uma nota (o título, ou a primeira linha do texto) */
export function noteTitle(n) {
  const t = (n.title || '').trim();
  if (t) return t;
  const first = (n.body || '').trim().split('\n')[0].trim();
  return first ? (first.length > 60 ? `${first.slice(0, 59)}…` : first) : 'Nota sem título';
}

/** trecho do texto (sem a linha usada como título) */
export function noteExcerpt(n, max = 140) {
  let body = (n.body || '').trim();
  if (!(n.title || '').trim()) body = body.split('\n').slice(1).join(' ').trim();
  body = body.replace(/\s+/g, ' ');
  return body.length > max ? `${body.slice(0, max - 1)}…` : body;
}

// ---------- subtarefas e etapas (To do) ----------
// Uma tarefa pode ter subtarefas (parentId = id da tarefa). Por padrão elas ficam "soltas" (qualquer ordem);
// com "Em etapas" (steps na tarefa principal), cada uma só pode ser marcada depois da anterior.

/** a tarefa é de primeiro nível (não é subtarefa) */
export const isTopTask = (t) => !t.parentId;

/** subtarefas de uma tarefa, na ordem escolhida */
export const subtasksOf = (state, id) => (state.tasks || [])
  .filter((t) => t.parentId === id)
  .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt || 0) - (b.createdAt || 0));

/** { done, total } das subtarefas */
export const progressOf = (subs) => ({ done: subs.filter((s) => s.done).length, total: subs.length });

/** próxima etapa (a primeira ainda não feita) */
export const nextStep = (subs) => subs.find((s) => !s.done) || null;

/** em etapas: a etapa anterior que ainda falta (a que trava esta); null = pode marcar */
export function blockerOf(parent, subs, id) {
  if (!parent?.steps) return null;
  for (const s of subs) {
    if (s.id === id) return null;
    if (!s.done) return s;
  }
  return null;
}

/** prazo que vale para ordenar e filtrar: o da tarefa, ou o mais próximo entre as subtarefas pendentes */
export function effectiveDue(t, subs = []) {
  if (t.due) return t.due;
  return subs.filter((s) => !s.done && s.due).map((s) => s.due).sort()[0] || null;
}

/**
 * O que muda ao marcar (done = true) ou desmarcar uma tarefa, seguindo as regras:
 *  - subtarefa em etapas só pode ser marcada depois das anteriores → { blocked: etapa que falta };
 *  - feita a última subtarefa, a tarefa principal fica feita; desmarcar uma subtarefa reabre a principal;
 *  - em etapas, desmarcar uma etapa desmarca também as seguintes já feitas;
 *  - marcar a tarefa principal marca também as subtarefas que faltam.
 * Devolve { blocked, changes: [{ id, done }], extra: [tarefas afetadas além da tocada] }.
 */
export function doneChanges(state, id, done) {
  const t = (state.tasks || []).find((x) => x.id === id);
  if (!t) return { blocked: null, changes: [], extra: [] };
  const changes = [{ id, done }];
  const extra = [];
  if (t.parentId) {
    const parent = state.tasks.find((x) => x.id === t.parentId);
    const subs = subtasksOf(state, t.parentId);
    if (done) {
      const b = blockerOf(parent, subs, id);
      if (b) return { blocked: b, changes: [], extra: [] };
      if (parent && !parent.done && subs.every((s) => s.id === id || s.done)) { changes.push({ id: parent.id, done: true }); }
    } else {
      if (parent?.steps) {
        const after = subs.slice(subs.findIndex((s) => s.id === id) + 1).filter((s) => s.done);
        for (const s of after) { changes.push({ id: s.id, done: false }); extra.push(s); }
      }
      if (parent?.done) changes.push({ id: parent.id, done: false });
    }
  } else if (done) {
    for (const s of subtasksOf(state, id)) if (!s.done) { changes.push({ id: s.id, done: true }); extra.push(s); }
  }
  return { blocked: null, changes, extra };
}
