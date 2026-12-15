// "Afazeres" (dentro da aba Agenda, no alternador Dia | Afazeres): tudo o que está marcado na agenda, dia a
// dia, numa lista fácil de ler — visitas, eventos, compromissos e horários avulsos. Compromissos e avulsos
// marcados com "Não incluir em Afazeres" ficam de fora. Abre em Hoje — rolando para baixo, o que vem; para
// cima, o que já passou.
import { state, subscribe } from '../store.js';
import { html, ic } from '../ui.js';
import { createListView } from './listview.js';
import { occRow } from '../rows.js';
import { openOccurrenceSheet } from '../sheets.js';
import { expand } from '../schedule.js';
import { matchScore } from '../util.js';
import { DAY, startOfDay, dayLabel, fmtDateShort } from '../time.js';

const PAST_DAYS = 60; // compromissos repetidos: de 2 meses para trás…
const NEXT_DAYS = 90; // …até 3 meses para frente (visitas, eventos e avulsos aparecem todos)

let memo = null; // o mesmo cálculo serve para a lista, os filtros e o contador
subscribe(() => { memo = null; });

/** tudo o que entra em Afazeres (ocorrências da agenda) */
export function todoOccs(now = Date.now()) {
  if (memo && Math.abs(now - memo.at) < 30_000) return memo.val;
  const sub = {
    ...state,
    commitments: state.commitments.filter((c) => !c.noTodo),
    items: (state.items || []).filter((i) => !i.noTodo),
  };
  const winFrom = startOfDay(now) - PAST_DAYS * DAY;
  const winTo = startOfDay(now) + NEXT_DAYS * DAY;
  const out = new Map();
  for (const o of expand(sub, winFrom, winTo, now)) out.set(o.key, o);
  // visitas, eventos e avulsos fora da janela também (são poucos); compromissos repetidos, só na janela
  let from = winFrom;
  let to = winTo;
  for (const x of [...state.events, ...state.visits, ...sub.items]) {
    if (x.start == null) continue;
    from = Math.min(from, x.start);
    to = Math.max(to, x.end + 1);
  }
  const rest = { ...sub, commitments: [] };
  if (from < winFrom) for (const o of expand(rest, from, winFrom, now)) if (!out.has(o.key)) out.set(o.key, o);
  if (to > winTo) for (const o of expand(rest, winTo, to, now)) if (!out.has(o.key)) out.set(o.key, o);
  const val = [...out.values()];
  memo = { at: now, val };
  return val;
}

const KIND_FACETS = [
  { id: 'status', label: 'Status', mode: 'any', options: [['pending', 'Pendentes', (o) => o.status !== 'done' && o.status !== 'missed'], ['done', 'Feitos', (o) => o.status === 'done']] },
  { id: 'kind', label: 'Tipo', mode: 'any', options: [['visit', 'Locais', (o) => o.kind === 'visit'], ['event', 'Eventos', (o) => o.kind === 'event'], ['commitment', 'Compromissos', (o) => o.kind === 'commitment'], ['item', 'Avulsos', (o) => o.kind === 'item']] },
];

const TODO_SORTS = [
  ['asc', 'Data: do mais próximo ao mais distante', '↓'],
  ['desc', 'Data: do mais distante ao mais próximo', '↑'],
];

/** pendentes de hoje (aparece ao lado de "Hoje") */
function todayPending(now = Date.now()) {
  const t0 = startOfDay(now);
  return todoOccs(now).filter((o) => o.start < t0 + DAY && o.end > t0 && o.status !== 'done' && o.status !== 'missed').length;
}

let firstShow = true;

/** opts.titleRow: a linha de cima (na Agenda, com o alternador Dia | Afazeres) */
export const createTodosView = (opts = {}) => createListView(Object.assign({
  id: 'todos',
  title: 'Afazeres',
  placeholder: 'Buscar nos afazeres',
  facets: KIND_FACETS,
  facetItems: () => todoOccs(),
  sorts: TODO_SORTS,
  subtitle: (c) => {
    const n = todayPending();
    if (c && c.filtered && c.shown != null) return `${c.shown} ${c.shown === 1 ? 'item' : 'itens'}`;
    return n ? `${n} para hoje` : 'nada para hoje';
  },
  renderList: (c) => {
    const now = Date.now();
    const today = startOfDay(now);
    const all = todoOccs(now);
    const list = all.filter(c.pass).filter((o) => matchScore(c.q, o.title, o.subtitle) > 0)
      .sort((a, b) => (c.sort === 'desc' ? b.start - a.start : a.start - b.start));
    c.shown = list.length;
    if (!all.length) {
      return html`<div class="empty"><div class="empty-ic">${ic('checklist', 'i xl')}</div><div class="empty-title">Nada em Afazeres ainda</div><div class="empty-text">Aparece aqui tudo o que está na agenda: visitas, eventos, compromissos e horários avulsos. Para deixar algo de fora (ex.: dormir, trabalho), ligue “Não incluir em Afazeres” no cadastro dele.</div></div>`;
    }
    const days = new Map();
    for (const o of list) {
      const k = startOfDay(o.start);
      if (!days.has(k)) days.set(k, []);
      days.get(k).push(o);
    }
    if (!c.q && !days.has(today)) days.set(today, []); // "Hoje" sempre aparece (é onde a aba abre)
    const keys = [...days.keys()].sort((a, b) => (c.sort === 'desc' ? b - a : a - b));
    const found = c.filtered ? html`<div class="list-meta">${list.length ? `${list.length} ${list.length === 1 ? 'item' : 'itens'}` : 'Nada encontrado'}</div>` : '';
    return html`${found}${keys.map((k) => {
      const os = days.get(k);
      const rel = dayLabel(k, now);
      const isToday = k === today;
      const title = isToday ? 'Hoje' : rel;
      const pend = isToday ? todayPending(now) : 0;
      return html`<div class="sec-h ${k < today ? 'past' : ''} ${isToday ? 'today' : ''}" ${isToday ? html`data-today="1"` : ''}><span>${title}</span><small>${fmtDateShort(k, now)}${k < today ? ' · passado' : ''}${isToday ? ` · ${pend ? `${pend} para hoje` : 'nada pendente'}` : ''}</small></div>
        <div class="group">${os.length ? os.map((o) => occRow(o)) : html`<div class="note todo-empty">Nada marcado para hoje.</div>`}</div>`;
    })}<div class="todo-tail" aria-hidden="true"></div>`; // espaço no fim: "Hoje" sempre consegue ficar no topo
  },
  onClick: (t) => {
    const row = t.closest?.('[data-key]');
    if (!row) return false;
    openOccurrenceSheet(row.dataset.key);
    return true;
  },
  // ao entrar na aba: começa em "Hoje" (o passado fica para cima)
  onShow: (root) => {
    const scroller = root.closest('.view') || root;
    const go = () => {
      const h = root.querySelector('[data-today]');
      const head = root.querySelector('.vh');
      if (!h) return;
      const delta = h.getBoundingClientRect().top - scroller.getBoundingClientRect().top - (head ? head.offsetHeight : 0) - 4;
      scroller.scrollTop = Math.max(0, scroller.scrollTop + delta);
    };
    if (firstShow) { firstShow = false; requestAnimationFrame(go); } else go();
  },
}, opts));
