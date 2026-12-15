// Aba "To do": tarefas separadas em categorias que você cria (Livros, Cursos, Filmes…).
// Cada tarefa tem prazo (opcional), observações (opcional), ★ favorita e ✓ feita. As feitas ficam
// guardadas dentro da categoria ("Feitas", fechado por padrão) — é o histórico. Cada categoria abre e
// fecha tocando no nome e tem um + para adicionar; a ordem das categorias muda em ⚙ (Categorias).
import { state, setTaskDone, setCatCollapsed, saveTask, deleteTask } from '../store.js';
import { html, ic, openSheet, toast, shake, confirmDialog } from '../ui.js';
import { createListView } from './listview.js';
import { viewHeader, starBtn, switchCell, textCell, segHTML, bindFormWidgets } from '../widgets.js';
import { catsOf, dueInfo, sortPending, sortDone, daysToDue } from '../tasks.js';
import { openCatManager, createCat } from '../cats.js';
import { matchScore, haptic, collator } from '../util.js';
import { DAY, dateKey, dayLabel, fmtDateShort, fmtDayLong, fmtHM } from '../time.js';

const isLate = (t) => !t.done && !!t.due && daysToDue(t) < 0;

const FACETS = [
  { id: 'status', label: 'Status', mode: 'any', options: [['pending', 'Pendentes', (t) => !t.done], ['done', 'Feitas', (t) => !!t.done]] },
  { id: 'fav', label: 'Favoritas', mode: 'all', options: [['fav', '★ Favoritas', (t) => !!t.favorite]] },
  { id: 'due', label: 'Prazo', mode: 'any', options: [['due', 'Com prazo', (t) => !!t.due], ['late', 'Atrasadas', isLate]] },
];

const SORTS = [
  ['due', 'Prazo: o mais próximo primeiro (sem prazo no fim)', 'Prazo'],
  ['recent', 'Adicionadas recentemente', 'Recentes'],
  ['name', 'Nome (A–Z)', 'A–Z'],
];

const SUGGESTED = ['Livros', 'Cursos', 'Filmes', 'Séries'];

function sortTasks(list, how) {
  if (how === 'recent') return [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (how === 'name') return [...list].sort((a, b) => collator.compare(a.title || '', b.title || ''));
  return sortPending(list);
}

function doneLabel(t, now) {
  if (!t.doneAt) return 'feita';
  const d = dayLabel(t.doneAt, now);
  return d === 'Hoje' || d === 'Ontem' ? `feita ${d.toLowerCase()}` : `feita em ${fmtDateShort(t.doneAt, now)}`;
}

export function taskRow(t, now = Date.now()) {
  const di = t.done ? null : dueInfo(t, now);
  const notes = (t.notes || '').trim().replace(/\s+/g, ' ');
  const meta = t.done
    ? html`<span class="tdue done">${ic('check', 'i xxs')} ${doneLabel(t, now)}</span>`
    : di ? html`<span class="tdue ${di.tone}">${ic('clock', 'i xxs')} ${di.label}</span>` : '';
  return html`<div class="row trow ${t.done ? 'done' : ''}" data-act="open-task" data-id="${t.id}" role="button" tabindex="0">
    <button type="button" class="tchk ${t.done ? 'on' : ''}" data-act="task-done" data-id="${t.id}" aria-label="${t.done ? 'Desmarcar feita' : 'Marcar como feita'}" aria-pressed="${t.done ? 'true' : 'false'}">${ic(t.done ? 'checkCircleFill' : 'checkCircle', 'i')}</button>
    <div class="row-main"><div class="row-title">${t.title}</div>${meta || notes ? html`<div class="row-sub">${meta}${notes ? html`<span class="tnotes">${notes}</span>` : ''}</div>` : ''}</div>
    ${starBtn('task', t)}
  </div>`;
}

export function createTasksView() {
  const openDone = new Set(); // categorias com "Feitas" aberto (só nesta sessão)
  let view;

  const emptyNoCats = () => html`<div class="empty">
      <div class="empty-ic">${ic('checklist', 'i xl')}</div>
      <div class="empty-title">Crie sua primeira categoria</div>
      <div class="empty-text">Separe suas tarefas por tipo — livros para ler, cursos, filmes… Cada categoria vira uma seção aqui, com um <b>+</b> para adicionar tarefas.</div>
      <div class="quick-cats">${SUGGESTED.map((n) => html`<button type="button" class="chip" data-act="quick-cat" data-name="${n}">${ic('plus', 'i xs')} ${n}</button>`)}</div>
      <button type="button" class="btn tinted sm" data-act="cats">Outra categoria…</button>
    </div>`;

  view = createListView({
    id: 'tasks',
    title: 'To do',
    placeholder: 'Buscar tarefas',
    facets: FACETS,
    facetItems: () => state.tasks,
    sorts: SORTS,
    addLabel: 'Nova tarefa',
    onAdd: () => addTask(),
    subtitle: (c) => {
      const n = state.tasks.filter((t) => !t.done).length;
      if (c && c.filtered && c.shown != null) return `${c.shown} ${c.shown === 1 ? 'tarefa' : 'tarefas'}`;
      return n ? `${n} ${n === 1 ? 'pendente' : 'pendentes'}` : '';
    },
    titleRow: (c, { count, sortBtn }) => viewHeader('To do', {
      right: html`<span class="vh-count">${count}</span>${sortBtn}<button type="button" class="icon-btn" data-act="cats" aria-label="Categorias (ordem, nomes)">${ic('sliders', 'i sm')}</button>`,
    }),
    renderList: (c) => {
      const now = Date.now();
      const cats = catsOf(state, 'task');
      c.shown = null;
      if (!cats.length) return emptyNoCats();
      const st = c.sel.status || [];
      const onlyDone = st.length === 1 && st[0] === 'done';
      const onlyPending = st.length === 1 && st[0] === 'pending';
      const list = state.tasks.filter(c.pass).filter((t) => matchScore(c.q, t.title, t.notes) > 0);
      c.shown = list.length;
      const sections = cats.map((cat) => {
        const mine = list.filter((t) => t.catId === cat.id);
        if (c.filtered && !mine.length) return ''; // filtrando: só as categorias com resultado
        const pend = onlyDone ? [] : sortTasks(mine.filter((t) => !t.done), c.sort);
        const done = onlyPending ? [] : sortDone(mine.filter((t) => t.done));
        const pendAll = state.tasks.filter((t) => t.catId === cat.id && !t.done).length;
        const collapsed = !!cat.collapsed && !c.filtered;
        const showDone = onlyDone || !!c.q || openDone.has(cat.id);
        return html`<section class="tcat ${collapsed ? 'collapsed' : ''}" data-cat="${cat.id}">
          <div class="tcat-h">
            <button type="button" class="tcat-toggle" data-act="cat-toggle" data-id="${cat.id}" aria-expanded="${collapsed ? 'false' : 'true'}">${ic('chevDown', 'i sm tcat-chev')}<span class="tcat-name">${cat.name}</span><small>${pendAll || ''}</small></button>
            <button type="button" class="tcat-add" data-act="task-add" data-id="${cat.id}" aria-label="Nova tarefa em ${cat.name}">${ic('plus', 'i sm')}</button>
          </div>
          ${collapsed ? '' : html`<div class="group tcat-list">
            ${pend.map((t) => taskRow(t, now))}
            ${!pend.length && !done.length ? html`<button type="button" class="tcat-empty" data-act="task-add" data-id="${cat.id}">${ic('plus', 'i xs')} Adicionar a primeira tarefa</button>` : ''}
            ${!pend.length && done.length && !onlyDone ? html`<div class="tcat-allset">${ic('sparkle', 'i xs')} Tudo feito por aqui.</div>` : ''}
            ${done.length ? html`<button type="button" class="tdone-h ${showDone ? 'open' : ''}" data-act="done-toggle" data-id="${cat.id}" aria-expanded="${showDone ? 'true' : 'false'}">${ic('checkCircleFill', 'i xs ok')}<span class="grow">Feitas</span><small>${done.length}</small>${ic('chevDown', 'i xs tdone-chev')}</button>
              ${showDone ? done.map((t) => taskRow(t, now)) : ''}` : ''}
          </div>`}
        </section>`;
      });
      const any = sections.some(Boolean);
      return any ? html`${sections}` : html`<div class="note center">Nenhuma tarefa${c.q ? html` com “${c.q}”` : ''} com esses filtros.</div>`;
    },
    onClick: (t) => {
      const { act, id } = t.dataset || {};
      switch (act) {
        case 'task-done': {
          const x = state.tasks.find((k) => k.id === id);
          if (x) { setTaskDone(id, !x.done); haptic(); }
          return true;
        }
        case 'open-task': openTaskForm({ id }); return true;
        case 'task-add': addTask(id); return true;
        case 'cat-toggle': {
          const cat = state.cats.find((k) => k.id === id);
          if (cat) setCatCollapsed(id, !cat.collapsed);
          return true;
        }
        case 'done-toggle':
          if (openDone.has(id)) openDone.delete(id); else openDone.add(id);
          view.update();
          return true;
        case 'cats': openCatManager('task'); return true;
        case 'quick-cat': createCat('task', t.dataset.name); haptic(); return true;
        default: return false;
      }
    },
  });
  return view;
}

/** + (do topo ou de uma categoria): sem categorias ainda, abre o cadastro delas */
function addTask(catId = null) {
  if (!catsOf(state, 'task').length) { openCatManager('task'); return; }
  openTaskForm({ catId });
}

// ---------- cadastro de tarefa ----------

export function openTaskForm({ id = null, catId = null } = {}) {
  const prev = id ? state.tasks.find((t) => t.id === id) : null;
  const cats = catsOf(state, 'task');
  const cat0 = (prev?.catId && cats.some((c) => c.id === prev.catId) ? prev.catId : null) || catId || cats[0]?.id || '';
  const now = Date.now();
  const ctl = openSheet({
    title: prev ? 'Editar tarefa' : 'Nova tarefa',
    right: 'Salvar',
    body: html`<form class="form" novalidate autocomplete="off">
      <div class="form-group">${textCell('title', 'Título', prev?.title || '', { placeholder: 'Ex.: Ler “Crime e Castigo”', required: true })}</div>
      <div class="group-label">Categoria</div>
      <div class="form-group pad">${segHTML('catId', cats.map((c) => [c.id, c.name]), cat0, 'wrap')}</div>
      <div class="form-group">
        ${switchCell('hasDue', 'Prazo', !!prev?.due, 'calendar')}
        <div data-show-when="hasDue"><label class="cell"><span class="cell-ic">${ic('clock', 'i sm')}</span><span class="lbl grow">Terminar até</span><input type="date" name="due" value="${prev?.due || dateKey(now + 7 * DAY)}"></label></div>
      </div>
      <div class="form-group">${textCell('notes', 'Obs.', prev?.notes || '', { placeholder: 'Opcional (autor, link, onde assistir…)', multiline: true })}</div>
      <div class="form-group">${switchCell('favorite', 'Favorita', !!prev?.favorite, 'star')}${prev ? switchCell('done', 'Feita', !!prev.done, 'checkCircle') : ''}</div>
      ${prev?.done && prev.doneAt ? html`<div class="group-foot">Feita em ${fmtDayLong(prev.doneAt).toLowerCase()} às ${fmtHM(prev.doneAt)}.</div>` : ''}
      ${prev ? html`<div class="group-foot">Criada em ${fmtDateShort(prev.createdAt, now)}.</div>` : ''}
      ${prev ? html`<div class="form-group"><button type="button" class="cell danger center" data-act="delete">Excluir tarefa</button></div>` : ''}
    </form>`,
    onRight: async (c) => {
      const f = c.body.querySelector('form');
      const title = f.elements.title.value.trim();
      if (!title) { shake(f.elements.title.closest('.cell')); toast('Dê um título à tarefa', { icon: 'alert' }); return false; }
      const hasDue = f.elements.hasDue.checked;
      const due = hasDue ? f.elements.due.value || null : null;
      if (hasDue && !due) { toast('Escolha a data do prazo', { icon: 'alert' }); return false; }
      const data = {
        id: prev?.id, title,
        catId: f.elements.catId.value || cat0,
        due,
        notes: f.elements.notes.value.trim(),
        favorite: f.elements.favorite.checked,
      };
      if (prev) {
        const done = f.elements.done.checked;
        if (done !== !!prev.done) Object.assign(data, { done, doneAt: done ? Date.now() : null });
      }
      return saveTask(data);
    },
  });
  bindFormWidgets(ctl.body);
  ctl.body.addEventListener('click', async (e) => {
    if (e.target.closest('[data-act]')?.dataset.act !== 'delete' || !prev) return;
    const ok = await confirmDialog({ title: `Excluir “${prev.title}”?`, message: prev.done ? 'Ela sai do histórico de feitas.' : 'Esta ação não pode ser desfeita.', ok: 'Excluir', destructive: true });
    if (!ok) return;
    await deleteTask(prev.id);
    ctl.close();
  });
  return ctl.result;
}
