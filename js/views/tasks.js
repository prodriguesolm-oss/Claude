// Aba "To do": tarefas separadas em categorias que você cria (Livros, Cursos, Filmes…).
// Cada tarefa tem prazo (opcional), observações (opcional), ★ favorita e ✓ feita. As feitas ficam
// guardadas dentro da categoria ("Feitas", fechado por padrão) — é o histórico. Cada categoria abre e
// fecha tocando no nome e tem um + para adicionar; a ordem das categorias muda em ⚙ (Categorias).
// Subtarefas (v21): uma tarefa pode ter subtarefas — soltas (padrão, qualquer ordem) ou "Em etapas"
// (cada uma só pode ser marcada depois da anterior; a ordem muda no cadastro com ↑ ↓). Feita a última,
// a tarefa principal fica feita.
import { state, setCatCollapsed, saveTask, deleteTask, saveTaskTree, applyTaskChanges, setTaskCollapsed } from '../store.js';
import { html, ic, openSheet, toast, shake, confirmDialog, setHTML } from '../ui.js';
import { createListView } from './listview.js';
import { viewHeader, starBtn, switchCell, textCell, segHTML, bindFormWidgets } from '../widgets.js';
import { catsOf, dueInfo, sortPending, sortDone, daysToDue, isTopTask, subtasksOf, progressOf, nextStep, blockerOf, effectiveDue, doneChanges, urgencyOf, urgencyCounts, dueInfoNear } from '../tasks.js';
import { openCatManager, createCat } from '../cats.js';
import { matchScore, haptic, collator } from '../util.js';
import { DAY, dateKey, dayLabel, fmtDateShort, fmtDayLong, fmtHM, MONTHS_SHORT, parseDateKey } from '../time.js';
import { isL2 } from '../layout.js';
import { openTaskBar, openDueMenu } from '../l2-taskbar.js';

// prazo de uma tarefa com subtarefas: o dela, ou o mais próximo das subtarefas que faltam
const dueOf = (t) => effectiveDue(t, subtasksOf(state, t.id));
const isLate = (t) => !t.done && !!dueOf(t) && daysToDue({ due: dueOf(t) }) < 0;

const FACETS = [
  { id: 'status', label: 'Status', mode: 'any', options: [['pending', 'Pendentes', (t) => !t.done], ['done', 'Feitas', (t) => !!t.done]] },
  { id: 'fav', label: 'Favoritas', mode: 'all', options: [['fav', '★ Favoritas', (t) => !!t.favorite]] },
  { id: 'due', label: 'Prazo', mode: 'any', options: [['due', 'Com prazo', (t) => !!dueOf(t)], ['late', 'Atrasadas', isLate]] },
];

// ---------- Layout 2 (Prático) ----------
// "Para já": um botão na fileira de filtros (antes de Status) com as atrasadas + as que vencem hoje, contando o
// prazo das etapas. Vermelho se há atrasada, laranja se só vencem hoje; some quando não há nada (a não ser ligado).
const isNow = (t) => !!urgencyOf(t, subtasksOf(state, t.id));
const NOW_FACET = { id: 'now', label: 'Para já', mode: 'all', recall: false, options: [['now', 'Para já', isNow]] }; // já é um toque: não vira "filtro de antes"
const pendingTop = (catId = null) => state.tasks.filter((t) => isTopTask(t) && !t.done && (catId == null || t.catId === catId));

/** Categorias (ordem, nomes): no Layout 2 com o ícone de etiqueta (o de "controles" é dos Ajustes ⚙) */
const catsBtnL2 = () => html`<button type="button" class="icon-btn l2-ic l2-cats" data-act="cats" aria-label="Categorias (ordem, nomes)">${ic('tag', 'i sm')}</button>`;

/** o prazo vira um botão (abre o menuzinho do prazo); só quando é o prazo da própria tarefa.
 *  `label`: o texto à vista (mais curto numa tarefa com subtarefas); o completo fica no aria-label */
const dueBtnL2 = (id, di, label = di.label) => {
  // "em 200 dias · 26 set": a data num pedaço à parte — em telas estreitas (≤ 360 pt), a 10 dias ou mais, ela sai
  // (CSS: .far) e fica "em 200 dias", em vez de o texto terminar cortado no meio da data ("em 200 dias · 26 …")
  const cut = label === di.label ? label.indexOf(' · ') : -1;
  const text = cut > 0 ? html`${label.slice(0, cut)}<span class="l2-due-d">${label.slice(cut)}</span>` : label;
  return html`<button type="button" class="tdue ${di.tone} l2-due ${cut > 0 && di.n >= 10 ? 'far' : ''}" data-act="due-menu" data-id="${id}" aria-haspopup="menu" aria-label="Prazo: ${di.label} (tocar para mudar)">${ic('clock', 'i xxs')} <span class="l2-num">${text}</span></button>`;
};

/**
 * Numa tarefa com subtarefas o prazo divide a linha com o progresso ("0/3"), e o botão do prazo tem 14 px de fundo a
 * mais que o texto do Layout 1. À vista fica só o essencial, sempre mais curto que o texto do Layout 1 na mesma
 * situação — assim a linha nunca passa para baixo quando no Layout 1 ela cabe (e nunca fica mais alta):
 * "atrasada" (× "atrasada · 2 dias"), "hoje" / "amanhã" / "em 3 dias" (× "vence …"), e, a mais de 3 dias, só a data
 * "18 jun" (× "até 18 jun"; o ano a um ano ou mais de distância, como no resto do Layout 2). O texto completo
 * continua no aria-label e no menuzinho do prazo.
 */
function dueShortL2(di, due) {
  if (di.n < 0) return 'atrasada';
  if (di.n === 0) return 'hoje';
  if (di.n === 1) return 'amanhã';
  if (di.n <= 3) return `em ${di.n} dias`;
  const d = parseDateKey(due);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}${di.n >= 365 ? ` ${d.getFullYear()}` : ''}`;
}

/**
 * etiqueta da categoria: "1 atrasada" (vermelha) ou "1 vence hoje" (laranja) — aparece também com ela fechada.
 * Em telas estreitas (≤ 360 pt) o CSS deixa à vista só o número, na cor da etiqueta (as palavras continuam lá para o
 * leitor de tela), para o nome da categoria caber.
 */
function catUrgencyTag(catId, now) {
  const u = urgencyCounts(state, pendingTop(catId), now);
  const tag = (tone, n, words) => html`<span class="l2-ctag ${tone}"><span>${n}<span class="l2-ctag-w"> ${words}</span></span></span>`;
  if (u.late) return tag('late', u.late, u.late === 1 ? 'atrasada' : 'atrasadas');
  if (u.today) return tag('today', u.today, u.today === 1 ? 'vence hoje' : 'vencem hoje');
  return '';
}

/** pinta o "Para já" (vermelho / laranja) e o esconde quando não há nada para já (a não ser que esteja ligado) */
function decorateNow(root) {
  const b = root.querySelector('[data-fdrop="now"]');
  if (!b) return;
  const on = b.getAttribute('aria-pressed') === 'true' || b.classList.contains('on');
  const u = urgencyCounts(state, pendingTop());
  b.classList.add('l2-urgent');
  b.classList.toggle('late', u.late > 0);
  b.classList.toggle('today', !u.late && u.today > 0);
  b.hidden = !on && !(u.late + u.today);
}

const SORTS = [
  ['due', 'Prazo: o mais próximo primeiro (sem prazo no fim)', 'Prazo'],
  ['recent', 'Adicionadas recentemente', 'Recentes'],
  ['name', 'Nome (A–Z)', 'A–Z'],
];

const SUGGESTED = ['Livros', 'Cursos', 'Filmes', 'Séries'];

function sortTasks(list, how) {
  if (how === 'recent') return [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (how === 'name') return [...list].sort((a, b) => collator.compare(a.title || '', b.title || ''));
  // por prazo: vale o prazo da tarefa ou o das subtarefas que faltam
  const withDue = list.map((t) => ({ t, k: { ...t, due: dueOf(t) } }));
  const order = sortPending(withDue.map((x) => x.k));
  return order.map((k) => withDue.find((x) => x.k === k).t);
}

function doneLabel(t, now) {
  if (!t.doneAt) return 'feita';
  const d = dayLabel(t.doneAt, now);
  return d === 'Hoje' || d === 'Ontem' ? `feita ${d.toLowerCase()}` : `feita em ${fmtDateShort(t.doneAt, now)}`;
}

export function taskRow(t, now = Date.now()) {
  const subs = subtasksOf(state, t.id);
  const l2 = isL2();
  const di = t.done ? null : (l2 ? dueInfoNear : dueInfo)({ ...t, due: dueOf(t) }, now);
  const notes = (t.notes || '').trim().replace(/\s+/g, ' ');
  const pr = progressOf(subs);
  const nx = t.steps && !t.done ? nextStep(subs) : null;
  // Layout 2: o prazo da própria tarefa vira botão (o que vem de uma etapa continua texto: o toque abre a tarefa)
  const meta = t.done
    ? html`<span class="tdue done">${ic('check', 'i xxs')} ${doneLabel(t, now)}</span>`
    : di ? (l2 && t.due ? dueBtnL2(t.id, di, subs.length ? dueShortL2(di, dueOf(t)) : di.label)
      // (o prazo que vem de uma subtarefa continua texto — o toque abre a tarefa —, mas também curto no Layout 2)
      : html`<span class="tdue ${di.tone}">${ic('clock', 'i xxs')} ${l2 && subs.length ? dueShortL2(di, dueOf(t)) : di.label}</span>`) : '';
  const prog = subs.length ? html`<span class="tprog ${pr.done === pr.total ? 'full' : ''}">${ic(t.steps ? 'steps' : 'checklist', 'i xxs')} ${pr.done}/${pr.total}${t.steps ? ' etapas' : ''}</span>` : '';
  const open = subs.length && !t.subCollapsed && !t.done;
  return html`<div class="row trow ${t.done ? 'done' : ''} ${subs.length ? 'has-subs' : ''}" data-act="open-task" data-id="${t.id}" role="button" tabindex="0">
    <button type="button" class="tchk ${t.done ? 'on' : ''}" data-act="task-done" data-id="${t.id}" aria-label="${t.done ? 'Desmarcar feita' : 'Marcar como feita'}" aria-pressed="${t.done ? 'true' : 'false'}">${ic(t.done ? 'checkCircleFill' : 'checkCircle', 'i')}</button>
    <div class="row-main"><div class="row-title">${t.title}</div>${meta || notes || prog ? html`<div class="row-sub">${prog}${meta}${nx && !open ? html`<span class="tnext">próxima: ${nx.title}</span>` : ''}${notes ? html`<span class="tnotes">${notes}</span>` : ''}</div>` : ''}</div>
    ${subs.length && !t.done ? html`<button type="button" class="tsub-tg ${open ? 'open' : ''}" data-act="sub-toggle" data-id="${t.id}" aria-label="${open ? 'Esconder' : 'Mostrar'} subtarefas" aria-expanded="${open ? 'true' : 'false'}">${ic('chevDown', 'i sm')}</button>` : ''}
    ${starBtn('task', t)}
  </div>
  ${open ? html`<div class="tsubs ${t.steps ? 'steps' : ''}">${subs.map((st, i) => subRow(t, subs, st, i, now))}
    <button type="button" class="tsub-add" data-act="sub-add" data-id="${t.id}">${ic('plus', 'i xs')} ${t.steps ? 'Etapa' : 'Subtarefa'}</button></div>` : ''}`;
}

/** uma subtarefa: soltas têm o círculo normal; em etapas, o número — e o cadeado se depende de uma anterior */
function subRow(parent, subs, st, i, now) {
  const blocker = st.done ? null : blockerOf(parent, subs, st.id);
  const l2 = isL2();
  const di = st.done ? null : (l2 ? dueInfoNear : dueInfo)(st, now);
  const mark = st.done ? ic('checkCircleFill', 'i')
    : blocker ? ic('lock', 'i sm')
      : parent.steps ? html`<span class="tstep">${i + 1}</span>` : ic('checkCircle', 'i');
  return html`<div class="row trow tsub ${st.done ? 'done' : ''} ${blocker ? 'locked' : ''}" data-act="open-task" data-id="${st.id}" role="button" tabindex="0">
    <button type="button" class="tchk ${st.done ? 'on' : ''}" data-act="task-done" data-id="${st.id}" aria-label="${st.done ? 'Desmarcar' : blocker ? `Depois de ${blocker.title}` : 'Marcar como feita'}" aria-pressed="${st.done ? 'true' : 'false'}">${mark}</button>
    <div class="row-main"><div class="row-title">${st.title}</div>${blocker || di || st.done ? html`<div class="row-sub">${blocker ? html`<span class="tlock">depois de “${blocker.title}”</span>` : ''}${st.done ? html`<span class="tdue done">${ic('check', 'i xxs')} ${doneLabel(st, now)}</span>` : di ? (l2 ? dueBtnL2(st.id, di, blocker ? dueShortL2(di, st.due) : di.label) : html`<span class="tdue ${di.tone}">${ic('clock', 'i xxs')} ${di.label}</span>`) : ''}</div>` : ''}</div>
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

  const l2 = isL2();
  view = createListView({
    id: 'tasks',
    title: 'To do',
    placeholder: 'Buscar tarefas',
    facets: l2 ? [NOW_FACET, ...FACETS] : FACETS,
    facetItems: () => state.tasks.filter(isTopTask), // subtarefas aparecem dentro da tarefa delas
    sorts: SORTS,
    addLabel: 'Nova tarefa',
    onAdd: () => addTask(),
    subtitle: (c) => {
      const n = state.tasks.filter((t) => isTopTask(t) && !t.done).length;
      if (c && c.filtered && c.shown != null) return `${c.shown} ${c.shown === 1 ? 'tarefa' : 'tarefas'}`;
      return n ? `${n} ${n === 1 ? 'pendente' : 'pendentes'}` : '';
    },
    titleRow: (c, { count, sortBtn }) => viewHeader('To do', {
      right: html`<span class="vh-count">${count}</span>${sortBtn}${isL2() ? catsBtnL2() : html`<button type="button" class="icon-btn" data-act="cats" aria-label="Categorias (ordem, nomes)">${ic('sliders', 'i sm')}</button>`}`,
    }),
    // Layout 2: botões extras do cabeçalho de 2 linhas (o de Categorias, à esquerda da 🔍), se o cabeçalho os pedir
    ...(l2 ? { l2Tools: () => catsBtnL2() } : {}),
    renderList: (c) => {
      const now = Date.now();
      const cats = catsOf(state, 'task');
      c.shown = null;
      if (!cats.length) return emptyNoCats();
      const st = c.sel.status || [];
      const onlyDone = st.length === 1 && st[0] === 'done';
      const onlyPending = st.length === 1 && st[0] === 'pending';
      // busca: no título e nas observações da tarefa e nos títulos das subtarefas
      const list = state.tasks.filter(isTopTask).filter(c.pass)
        .filter((t) => matchScore(c.q, t.title, t.notes, ...subtasksOf(state, t.id).map((x) => x.title)) > 0);
      c.shown = list.length;
      const sections = cats.map((cat) => {
        const mine = list.filter((t) => t.catId === cat.id);
        if (c.filtered && !mine.length) return ''; // filtrando: só as categorias com resultado
        const pend = onlyDone ? [] : sortTasks(mine.filter((t) => !t.done), c.sort);
        const done = onlyPending ? [] : sortDone(mine.filter((t) => t.done));
        const pendAll = state.tasks.filter((t) => isTopTask(t) && t.catId === cat.id && !t.done).length;
        const collapsed = !!cat.collapsed && !c.filtered;
        const showDone = onlyDone || !!c.q || openDone.has(cat.id);
        // Layout 2: com a etiqueta à vista, o número de pendentes ganha uma classe (em telas estreitas ele sai, para o
        // nome caber); sem etiqueta (e no Layout 1) fica o de sempre
        const ctag = l2 ? catUrgencyTag(cat.id, now) : '';
        return html`<section class="tcat ${collapsed ? 'collapsed' : ''}" data-cat="${cat.id}">
          <div class="tcat-h">
            <button type="button" class="tcat-toggle" data-act="cat-toggle" data-id="${cat.id}" aria-expanded="${collapsed ? 'false' : 'true'}">${ic('chevDown', 'i sm tcat-chev')}<span class="tcat-name">${cat.name}</span>${ctag ? html`<small class="l2-cnum">${pendAll || ''}</small>${ctag}` : html`<small>${pendAll || ''}</small>`}</button>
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
        case 'task-done': toggleDone(id, t); return true;
        case 'sub-toggle': {
          const x = state.tasks.find((k) => k.id === id);
          if (x) setTaskCollapsed(id, !x.subCollapsed);
          return true;
        }
        // Layout 2: "+ Etapa" / "+ Subtarefa" usam a barra (confirmar adiciona e continua)
        case 'sub-add': if (!(isL2() && openTaskBar({ parentId: id }))) openTaskForm({ parentId: id }); return true;
        case 'due-menu': { // Layout 2: o prazo da tarefa abre o menuzinho do prazo
          const x = state.tasks.find((k) => k.id === id);
          if (x) openDueMenu(t, x);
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
  if (l2) {
    // depois de desenhar os filtros, pinta o "Para já" (vermelho / laranja) e o esconde quando não há nada
    const mount = view.mount;
    view.mount = (el) => {
      mount(el);
      new MutationObserver(() => decorateNow(el)).observe(el, { childList: true, subtree: true });
    };
  }
  return view;
}

/**
 * Marcar / desmarcar com as regras das subtarefas: etapa travada não marca (explica qual falta);
 * marcar a tarefa principal com subtarefas pendentes, ou desmarcar uma etapa com seguintes feitas, pergunta antes.
 */
async function toggleDone(id, btn) {
  const x = state.tasks.find((k) => k.id === id);
  if (!x) return;
  const r = doneChanges(state, id, !x.done);
  if (r.blocked) {
    shake(btn.closest('.row') || btn);
    toast(`Primeiro: “${r.blocked.title}”`, { icon: 'lock' });
    return;
  }
  if (r.extra.length) {
    const names = r.extra.map((s) => `“${s.title}”`).join(', ');
    const ok = await confirmDialog(!x.done
      ? { title: 'Marcar tudo como feito?', message: `${r.extra.length === 1 ? 'Falta a subtarefa' : `Faltam ${r.extra.length} subtarefas`}: ${names}. ${r.extra.length === 1 ? 'Ela também fica feita' : 'Elas também ficam feitas'}.`, ok: 'Marcar tudo' }
      : { title: 'Desmarcar as etapas seguintes?', message: `Em etapas, cada uma depende da anterior. Desmarcar “${x.title}” desmarca também ${names}.`, ok: 'Desmarcar' });
    if (!ok) return;
  }
  await applyTaskChanges(r.changes);
  haptic();
}

/** + (do topo ou de uma categoria): sem categorias ainda, abre o cadastro delas */
function addTask(catId = null) {
  if (!catsOf(state, 'task').length) { openCatManager('task'); return; }
  // Layout 2: a barra de nova tarefa (presa acima do teclado), no lugar do formulário
  if (isL2() && openTaskBar({ catId, onMore: (d) => openTaskForm({ catId: d.catId, prefill: { title: d.text, due: d.due } }) })) return;
  openTaskForm({ catId });
}

// ---------- cadastro de tarefa (e de subtarefa) ----------

/**
 * Tarefa: título, categoria, prazo, observações, favorita e as subtarefas (soltas ou em etapas, com ↑ ↓).
 * Subtarefa (parentId): título, prazo e observações; a categoria é a da tarefa principal.
 * prefill (Layout 2, "Mais opções" da barra): { title, due } já escolhidos na barra.
 */
export function openTaskForm({ id = null, catId = null, parentId = null, prefill = null } = {}) {
  const prev = id ? state.tasks.find((t) => t.id === id) : null;
  const parent = state.tasks.find((t) => t.id === (prev?.parentId || parentId)) || null;
  if (parent) return openSubtaskForm(prev, parent);
  const cats = catsOf(state, 'task');
  const cat0 = (prev?.catId && cats.some((c) => c.id === prev.catId) ? prev.catId : null) || catId || cats[0]?.id || '';
  const now = Date.now();
  let subs = prev ? subtasksOf(state, prev.id).map((x) => ({ id: x.id, title: x.title, done: !!x.done })) : [];
  let steps = !!prev?.steps;
  const ctl = openSheet({
    title: prev ? 'Editar tarefa' : 'Nova tarefa',
    right: 'Salvar',
    body: html`<form class="form" novalidate autocomplete="off">
      <div class="form-group">${textCell('title', 'Título', prev?.title || prefill?.title || '', { placeholder: 'Ex.: Óculos de grau', required: true })}</div>
      <div class="group-label">Categoria</div>
      <div class="form-group pad">${segHTML('catId', cats.map((c) => [c.id, c.name]), cat0, 'wrap')}</div>
      <div class="group-label">Subtarefas <span class="req">opcional</span></div>
      <div class="form-group" data-ref="subs"></div>
      <div class="group-foot" data-ref="subsfoot"></div>
      <div class="form-group">
        ${switchCell('hasDue', 'Prazo', !!(prev?.due || prefill?.due), 'calendar')}
        <div data-show-when="hasDue"><label class="cell"><span class="cell-ic">${ic('clock', 'i sm')}</span><span class="lbl grow">Terminar até</span><input type="date" name="due" value="${prev?.due || prefill?.due || dateKey(now + 7 * DAY)}"></label></div>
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
      addTyped(); // o que ficou digitado em "Adicionar subtarefa" entra também
      const list = subs.filter((x) => x.title.trim());
      const data = {
        id: prev?.id, title,
        catId: f.elements.catId.value || cat0,
        due,
        notes: f.elements.notes.value.trim(),
        favorite: f.elements.favorite.checked,
      };
      const saved = await saveTaskTree(data, list, steps);
      // "Feita" mudou: segue as regras (marcar a tarefa marca as subtarefas que faltam)
      if (prev && f.elements.done.checked !== !!prev.done) await applyTaskChanges(doneChanges(state, saved.id, f.elements.done.checked).changes);
      // subtarefa nova numa tarefa já feita: a tarefa volta a ficar pendente
      else if (prev?.done && list.some((x) => !x.id)) await applyTaskChanges([{ id: saved.id, done: false }]);
      return saved;
    },
  });
  const subsEl = ctl.body.querySelector('[data-ref="subs"]');
  const footEl = ctl.body.querySelector('[data-ref="subsfoot"]');
  const renderSubs = (focusNew = false) => {
    setHTML(subsEl, html`${subs.length ? switchCell('steps', 'Em etapas (uma depois da outra)', steps, 'steps') : ''}
      ${subs.map((x, i) => html`<div class="cell tsf-row ${x.done ? 'done' : ''}">
        <span class="tsf-mark">${x.done ? ic('checkCircleFill', 'i sm ok') : steps ? html`<span class="tstep sm">${i + 1}</span>` : ic('checkCircle', 'i sm muted')}</span>
        <input type="text" class="tsf-in" data-sub="${i}" value="${x.title}" placeholder="Subtarefa" autocapitalize="sentences" enterkeyhint="done">
        ${subs.length > 1 ? html`<button type="button" class="cm-mv" data-act="sub-up" data-i="${i}" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>${ic('chevDown', 'i sm up')}</button><button type="button" class="cm-mv" data-act="sub-down" data-i="${i}" aria-label="Descer" ${i === subs.length - 1 ? 'disabled' : ''}>${ic('chevDown', 'i sm')}</button>` : ''}
        <button type="button" class="tsf-x" data-act="sub-rm" data-i="${i}" aria-label="Tirar subtarefa">${ic('xCircle', 'i sm')}</button>
      </div>`)}
      <div class="cell newreg-cell"><input type="text" class="newreg-in" data-ref="newsub" placeholder="${subs.length ? 'Outra subtarefa' : 'Adicionar subtarefa (ex.: Exame de grau)'}" autocapitalize="sentences" enterkeyhint="done"><button type="button" class="btn tinted sm" data-act="sub-new">Adicionar</button></div>`);
    footEl.textContent = !subs.length ? 'Divida a tarefa em partes menores, se quiser.'
      : steps ? 'Em etapas: cada uma só pode ser marcada depois da anterior. Use ↑ ↓ para mudar a ordem. Feita a última, a tarefa fica feita.'
        : 'Soltas: faça em qualquer ordem. Ligue “Em etapas” se uma depende da outra. Feitas todas, a tarefa fica feita.';
    if (focusNew) subsEl.querySelector('[data-ref="newsub"]')?.focus();
  };
  function addTyped() {
    const inp = subsEl.querySelector('[data-ref="newsub"]');
    const t = inp?.value.trim();
    if (!t) return false;
    subs.push({ title: t, done: false });
    inp.value = '';
    return true;
  }
  renderSubs();
  bindFormWidgets(ctl.body);
  subsEl.addEventListener('input', (e) => {
    const i = e.target.dataset.sub;
    if (i != null) subs[Number(i)].title = e.target.value;
  });
  subsEl.addEventListener('change', (e) => {
    if (e.target.name === 'steps') { steps = e.target.checked; renderSubs(); }
  });
  subsEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (e.target.matches('[data-ref="newsub"]')) { if (addTyped()) renderSubs(true); } else e.target.blur();
  });
  ctl.body.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    const act = b?.dataset.act;
    const i = Number(b?.dataset.i);
    if (act === 'sub-new') { if (addTyped()) renderSubs(true); else shake(subsEl.querySelector('.newreg-cell')); return; }
    if (act === 'sub-rm') { subs.splice(i, 1); renderSubs(); return; }
    if (act === 'sub-up' && i > 0) { [subs[i - 1], subs[i]] = [subs[i], subs[i - 1]]; renderSubs(); return; }
    if (act === 'sub-down' && i < subs.length - 1) { [subs[i + 1], subs[i]] = [subs[i], subs[i + 1]]; renderSubs(); return; }
    if (act !== 'delete' || !prev) return;
    const n = subtasksOf(state, prev.id).length;
    const ok = await confirmDialog({ title: `Excluir “${prev.title}”?`, message: `${n ? `As ${n === 1 ? 'subtarefa dela também sai' : `${n} subtarefas dela também saem`}. ` : ''}${prev.done ? 'Ela sai do histórico de feitas.' : 'Esta ação não pode ser desfeita.'}`, ok: 'Excluir', destructive: true });
    if (!ok) return;
    await deleteTask(prev.id);
    ctl.close();
  });
  return ctl.result;
}

/** subtarefa: título, prazo, observações e feita (respeitando as etapas) */
function openSubtaskForm(prev, parent) {
  const now = Date.now();
  const subs = subtasksOf(state, parent.id);
  const idx = prev ? subs.findIndex((x) => x.id === prev.id) : subs.length;
  const label = parent.steps ? 'Etapa' : 'Subtarefa';
  const ctl = openSheet({
    title: prev ? `${label} ${parent.steps ? idx + 1 : ''}`.trim() : `Nova ${label.toLowerCase()}`,
    right: 'Salvar',
    body: html`<form class="form" novalidate autocomplete="off">
      <div class="tsf-parent">${ic(parent.steps ? 'steps' : 'checklist', 'i xs')} Parte de <b>${parent.title}</b>${parent.steps ? ` · ${prev ? `etapa ${idx + 1} de ${subs.length}` : `vira a etapa ${subs.length + 1}`}` : ''}</div>
      <div class="form-group">${textCell('title', 'Título', prev?.title || '', { placeholder: 'Ex.: Exame de grau', required: true })}</div>
      <div class="form-group">
        ${switchCell('hasDue', 'Prazo', !!prev?.due, 'calendar')}
        <div data-show-when="hasDue"><label class="cell"><span class="cell-ic">${ic('clock', 'i sm')}</span><span class="lbl grow">Terminar até</span><input type="date" name="due" value="${prev?.due || dateKey(now + 7 * DAY)}"></label></div>
      </div>
      <div class="form-group">${textCell('notes', 'Obs.', prev?.notes || '', { placeholder: 'Opcional', multiline: true })}</div>
      ${prev ? html`<div class="form-group">${switchCell('done', 'Feita', !!prev.done, 'checkCircle')}</div>` : ''}
      <div class="group-foot">${parent.steps ? 'A ordem das etapas muda no cadastro da tarefa principal (↑ ↓).' : 'Para mudar a ordem, abra a tarefa principal.'}</div>
      ${prev ? html`<div class="form-group"><button type="button" class="cell danger center" data-act="delete">Excluir ${label.toLowerCase()}</button></div>` : ''}
    </form>`,
    onRight: async (c) => {
      const f = c.body.querySelector('form');
      const title = f.elements.title.value.trim();
      if (!title) { shake(f.elements.title.closest('.cell')); toast('Dê um título', { icon: 'alert' }); return false; }
      const hasDue = f.elements.hasDue.checked;
      const due = hasDue ? f.elements.due.value || null : null;
      if (hasDue && !due) { toast('Escolha a data do prazo', { icon: 'alert' }); return false; }
      if (prev && f.elements.done.checked !== !!prev.done) {
        const r = doneChanges(state, prev.id, f.elements.done.checked);
        if (r.blocked) { toast(`Primeiro: “${r.blocked.title}”`, { icon: 'lock' }); return false; }
        const saved = await saveTask({ id: prev.id, title, due, notes: f.elements.notes.value.trim() });
        await applyTaskChanges(r.changes);
        return saved;
      }
      const order = prev ? prev.order : Math.max(-1, ...subs.map((x) => x.order ?? 0)) + 1;
      const saved = await saveTask({ id: prev?.id, parentId: parent.id, catId: parent.catId, order, title, due, notes: f.elements.notes.value.trim() });
      if (!prev && parent.done) await applyTaskChanges([{ id: parent.id, done: false }]); // tarefa feita ganhou mais uma parte
      return saved;
    },
  });
  bindFormWidgets(ctl.body);
  ctl.body.addEventListener('click', async (e) => {
    if (e.target.closest('[data-act]')?.dataset.act !== 'delete' || !prev) return;
    const ok = await confirmDialog({ title: `Excluir “${prev.title}”?`, message: 'Esta ação não pode ser desfeita.', ok: 'Excluir', destructive: true });
    if (!ok) return;
    await deleteTask(prev.id);
    ctl.close();
  });
  return ctl.result;
}
