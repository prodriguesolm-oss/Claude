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
