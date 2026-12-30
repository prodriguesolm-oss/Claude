// Aba Agenda: junta eventos, visitas a locais e compromissos numa linha do tempo do dia.
// O alternador "Dia | Afazeres" troca a linha do tempo pela lista de Afazeres (tudo o que está na agenda,
// dia a dia — ver todos.js). Gestos nos blocos:
//  - toque: abre a ficha · toque triplo: cria um Plano B (outra opção para o mesmo horário)
//  - segurar e arrastar: move · borda de baixo (ou bolinhas do bloco selecionado): muda início/fim
//  - deslizar para a esquerda: tira da agenda (e, se já tinha acontecido, pergunta o que você fez)
// Cores pela classificação (aventura, cultura, bares...); botões ↶ ↷ desfazem/refazem.
import { state, updateSettings, undo, redo, canUndo, canRedo, onUndoChange, newUndoStep } from '../store.js';
import { html, ic, setHTML, $, toast } from '../ui.js';
import { fab } from '../widgets.js';
import { openOccurrenceSheet, openAddChooser, openSettings, doExport, l2SheetQuiet } from '../sheets.js';
import { moveWithConflicts } from '../conflicts.js';
import { expand, occByKey, layoutColumns, colorOf, FREQ_LABEL } from '../schedule.js';
import { offerPlanB, swipeRemove, findGap, openGapSheet, getGapHint, setGapHint, onGapHint, offerGapAfter } from '../reorg.js';
import { haptic, isIOS, isStandalone } from '../util.js';
import { createTodosView } from './todos.js';
import {
  MIN, DAY, startOfDay, addDays, startOfWeek, dateKey, parseDateKey, atMinutes, fmtDayLong, fmtRange, fmtHM, fmtDur,
  dayLabel, MONTHS, MONTHS_SHORT, WD_LETTER, WD_LONG, cap, roundUp, minutesOfDay, pad,
} from '../time.js';
// Layout 2 — Prático (só roda com isL2()): ações no bloco, "quanto falta" no título, avisos na faixa de dias
import { isL2 } from '../layout.js';
import { WD_CAP } from '../time.js';
import { finishNow, markDone, applyPull, pullActions } from '../reorg.js';
import { todosTick } from './todos.js';

/** "faltam 40 min" (nos últimos 5 minutos, "termina já") */
const leftText = (end, now) => { const m = Math.ceil((end - now) / MIN); return m <= 5 ? 'termina já' : `faltam ${fmtDur(m)}`; };
/** "em 40 min", "em 1h30" */
const inText = (start, now) => { const m = Math.ceil((start - now) / MIN); return m <= 0 ? 'agora' : `em ${fmtDur(m)}`; };
const reduceMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const WARN_DAYS = 22; // pontinho de aviso na faixa de dias: de hoje até 3 semanas à frente
// depois de "■ Terminei" / "✓ Fiz esta", a linha do tempo ignora toques por um instante: no toque duplo (ou
// triplo), o 2º toque cairia no que se redesenhou no lugar do botão (a pílula "Adiantar", o ✕, o bloco de baixo)
const L2_QUIET = 500; // ms

const PX = 1; // pixels por minuto (60px por hora)
// v23: a linha do tempo é contínua — rolando para cima ou para baixo você passa pelos outros dias.
// Só uma janela de dias fica montada na tela (o dia escolhido, 3 antes e 3 depois); quando você para de
// rolar perto da ponta, a janela anda junto (sem pulo na tela). Assim fica leve mesmo rolando semanas.
const WIN_B = 3; // dias montados antes do dia atual
const WIN_A = 3; // e depois
const REF = 24; // px abaixo do cabeçalho: o dia que passa nessa linha é o "dia atual" (faixa de dias e título)
const STRIP_W = 8; // semanas da faixa de dias para cada lado (anda junto quando você chega perto da ponta)
const SNAP = 15; // minutos
const TAP_WAIT = 300; // ms para distinguir toque simples de toque triplo

/** o alternador Dia | Afazeres (aparece no cabeçalho do dia e no da lista de Afazeres) */
const modeSeg = (mode, ref = '') => html`<div class="seg mini ag-mode" ${ref ? html`data-ref="${ref}"` : ''} role="tablist">${[['day', 'Dia'], ['todos', 'Afazeres']].map(([m, label]) => html`<button type="button" data-mode="${m}" class="${m === mode ? 'on' : ''}" role="tab" aria-selected="${m === mode ? 'true' : 'false'}">${label}</button>`)}</div>`;

export function createAgendaView() {
  let root;
  let selected = startOfDay(Date.now());
  let mode = 'day'; // 'day' (linha do tempo) | 'todos' (lista de Afazeres)
  let scrollPending = true;
  let suppressClick = false;
  let press = null;
  let renderDeferred = false;
  let selKey = null; // bloco selecionado (com as bolinhas de início/fim)
  let tap = null; // contagem de toques no mesmo bloco (toque triplo = Plano B)
  // janela de dias montada na linha do tempo [wStart, wEnd) e faixa de dias de cima [sStart, sEnd)
  let wStart = addDays(selected, -WIN_B);
  let wEnd = addDays(selected, WIN_A + 1);
  let sStart = 0;
  let sEnd = 0;
  let revealPending = true; // a faixa de cima ainda precisa mostrar a semana do dia escolhido
  let touching = false;
  let idleTimer = 0;
  let scrollRaf = 0;
  let stripTimer = 0;
  let stripRaf = 0;
  let l2QuietUntil = 0; // Layout 2: até quando (performance.now) a linha do tempo ignora toques (ver L2_QUIET)

  const els = {};

  // Afazeres: a mesma lista da antiga aba, agora dentro da Agenda (a linha de cima ganha o alternador)
  const todos = createTodosView({
    titleRow: (c, { sortBtn }) => html`<div class="vh-row ag-todos-row"><h1>Afazeres</h1><div class="vh-right">${sortBtn}${modeSeg('todos')}</div></div>`,
  });

  function mount(el) {
    root = el;
    root.classList.add('agenda');
    setHTML(root, html`
      <header class="ag-head" data-ref="head">
        <div class="ag-top">
          <label class="ag-month"><span data-ref="month"></span>${ic('chevDown', 'i sm accent')}<input type="date" data-ref="jump" aria-label="Ir para uma data"></label>
          <div class="ag-tools">
            <button type="button" class="pill" data-act="today">Hoje</button>
            ${isL2() ? html`<button type="button" class="l2-ic" data-act="l2-find" aria-label="Buscar nos afazeres">${ic('search', 'i')}</button><button type="button" class="l2-ic" data-act="l2-settings" aria-label="Ajustes">${ic('gear', 'i')}</button>` : html`<button type="button" class="icon-btn" data-act="settings" aria-label="Ajustes">${ic('sliders', 'i sm')}</button>`}
          </div>
        </div>
        <div class="ag-weekwrap"><div class="ag-week" data-ref="week" aria-label="Dias (deslize para os lados)"></div></div>
        <div class="ag-sub">
          <div class="ag-daytitle" data-ref="daytitle"></div>
          ${modeSeg('day', 'mode')}
        </div>
      </header>
      <div class="ag-hint" data-ref="hint"></div>
      <div class="ag-body" data-ref="body"></div>
      <div class="ag-todos" data-ref="todos" hidden></div>
      <div class="ag-undo" data-ref="undo">
        <button type="button" data-act="undo" aria-label="Desfazer">${ic('undo', 'i')}</button>
        <button type="button" data-act="redo" aria-label="Refazer">${ic('redo', 'i')}</button>
      </div>
      ${fab('Adicionar à agenda')}`);
    for (const k of ['head', 'month', 'jump', 'week', 'daytitle', 'mode', 'hint', 'body', 'todos', 'undo']) els[k] = $(root, k);
    todos.mount(els.todos);

    root.addEventListener('click', onClick);
    els.jump.addEventListener('change', () => { if (els.jump.value) select(startOfDay(parseDateKey(els.jump.value))); });
    // faixa de dias: rola para os lados com o dedo (para em cada dia); o mês acompanha
    els.week.addEventListener('scroll', onStripScroll, { passive: true });
    // linha do tempo contínua: o dia atual acompanha a rolagem; parada perto da ponta, a janela anda
    root.addEventListener('scroll', onScroll, { passive: true });
    root.addEventListener('touchstart', () => { touching = true; }, { passive: true });
    const lift = () => { touching = false; armIdle(); };
    root.addEventListener('touchend', lift, { passive: true });
    root.addEventListener('touchcancel', lift, { passive: true });
    // trocar de dia deslizando só fora dos blocos (deslizar um bloco para a esquerda tira ele da agenda)
    bindSwipe(els.body, (dir) => { if (mode === 'day') select(addDays(selected, dir)); }, (t) => !t.closest('.tl-b') && !(isL2() && t.closest('.l2-bact')));
    bindDrag(els.body);
    if (isL2()) bindPressL2();
    onUndoChange(syncUndo);
    syncUndo();
    onGapHint(() => { if (mode === 'day') renderDay(); });
  }

  function syncUndo() {
    const [u, r] = els.undo.querySelectorAll('button');
    u.disabled = !canUndo();
    r.disabled = !canRedo();
  }

  function select(day) {
    if (startOfDay(day) !== selected) setGapHint(null);
    selected = startOfDay(day);
    setWindow(selected);
    selKey = null;
    scrollPending = true;
    revealPending = true;
    update();
  }

  function setWindow(d) {
    wStart = addDays(d, -WIN_B);
    wEnd = addDays(d, WIN_A + 1);
  }

  const dayDiff = (a, b) => Math.round((b - a) / DAY);

  /** troca entre a linha do tempo do dia e a lista de Afazeres */
  function setMode(m, { render = true } = {}) {
    if (m !== 'day' && m !== 'todos') return;
    if (m === mode) return;
    mode = m;
    selKey = null;
    root.classList.toggle('m-todos', m === 'todos');
    els.todos.hidden = m !== 'todos';
    if (!render) return;
    if (m === 'todos') {
      todos.update();
      todos.onShow(); // abre em "Hoje" (o passado fica para cima)
    } else {
      scrollPending = true;
      update();
    }
  }

  function goToDate(t) { setMode('day', { render: false }); select(t); }

  async function onClick(e) {
    const t = e.target;
    const modeBtn = t.closest('[data-mode]');
    if (modeBtn) { setMode(modeBtn.dataset.mode); return; }
    if (t.closest('.ag-todos')) return; // a lista de Afazeres cuida dos próprios toques
    // Layout 2: logo depois de "Terminei" / "Fiz esta", o 2º toque não vira outra ação (pílula, ✕, bloco, horário vazio)
    // (e logo depois que um botão do topo da ficha a fechou: o toque repetido passaria pela ficha que sumiu)
    if (isL2() && performance.now() < Math.max(l2QuietUntil, l2SheetQuiet.until) && t.closest('.tl')) return;
    const day = t.closest('[data-day]');
    if (day) { select(Number(day.dataset.day)); return; }
    const block = t.closest('[data-key]');
    if (block) {
      if (suppressClick || t.closest('[data-handle]')) return;
      onBlockTap(block.dataset.key);
      return;
    }
    if (isL2()) { const l2b = t.closest('[data-act^="l2-"]'); if (l2b) { onL2Act(l2b); return; } }
    const act = t.closest('[data-act]')?.dataset.act;
    switch (act) {
      case 'undo': setGapHint(null); haptic(); await undo(); return;
      case 'redo': setGapHint(null); haptic(); await redo(); return;
      case 'gap': {
        const h = getGapHint();
        const g = h && findGap(h.from, { excludeKey: h.excludeKey });
        setGapHint(null);
        if (g) await openGapSheet(g);
        return;
      }
      case 'gap-close': setGapHint(null); return;
      case 'today': select(Date.now()); return;
      case 'more-before': moveWindow(-WIN_B); return;
      case 'more-after': moveWindow(WIN_A); return;
      case 'settings': openSettings(); return;
      case 'add': openAddChooser(defaultStartFor(selected)); return;
      case 'dismiss-hint': await updateSettings({ installHintDismissed: true }); return;
      case 'dismiss-restored': state.restoredFromMirror = false; renderHint(); return;
      case 'backup-now': await doExport(); return;
      case 'backup-later': await updateSettings({ backupSnoozeUntil: Date.now() + 7 * 24 * 3600e3 }); return;
      default: break;
    }
    // toque num horário vazio da linha do tempo -> adicionar naquele horário
    const tl = t.closest('.tl');
    if (tl && !t.closest('.tl-b') && !suppressClick) {
      if (deselect()) return; // tocar fora só tira a seleção
      const r = tl.getBoundingClientRect();
      const min = Math.floor((e.clientY - r.top) / PX / SNAP) * SNAP;
      const at = wStart + min * MIN;
      if (at < wStart || at >= wEnd) return;
      showGhost(tl, min, at);
      openAddChooser(at, { gap: gapAt(at) });
    }
  }

  // ---------- Layout 2: botões novos da Agenda ----------

  /** o ■ / ✓ do bloco afunda enquanto o dedo está nele (no lugar de :active — ver .l2-press no CSS) */
  function bindPressL2() {
    let pressed = null;
    const unpress = () => { pressed?.classList.remove('l2-press'); pressed = null; };
    root.addEventListener('pointerdown', (e) => {
      unpress();
      pressed = e.target.closest?.('.l2-bbtn') || null;
      pressed?.classList.add('l2-press');
    }, { passive: true });
    root.addEventListener('pointerup', unpress, { passive: true });
    root.addEventListener('pointercancel', unpress, { passive: true });
  }

  /** um toque num botão do Layout 2 (o 🔍 precisa abrir o teclado dentro deste mesmo toque: nada de await antes) */
  async function onL2Act(b) {
    const act = b.dataset.act;
    const key = b.dataset.l2Key;
    if (act === 'l2-find') { openTodosSearch(); return; }
    if (act === 'l2-next') { if (key) openOccurrenceSheet(key); return; }
    if (act === 'l2-warn') { goToWarning(b.dataset.warn); return; }
    if (act === 'l2-pull') {
      const h = getGapHint();
      const g = h && findGap(h.from, { excludeKey: h.excludeKey });
      setGapHint(null);
      if (!g) return;
      newUndoStep();
      haptic();
      await applyPull(g, b.dataset.all === '1');
      return;
    }
    if (act === 'l2-finish' || act === 'l2-keep') {
      if (suppressClick || b.disabled) return; // (o fim de um arraste não vira toque)
      const occ = key && occByKey(state, key);
      if (!occ) return;
      b.disabled = true;
      l2QuietUntil = performance.now() + L2_QUIET; // (o botão some ao redesenhar: o "disabled" não segura o 2º toque)
      newUndoStep();
      haptic();
      try {
        if (act === 'l2-finish') { if (occ.status === 'ongoing') await finishNow(occ); } // se abrir um espaço, aparece o "Adiantar"
        else if (occ.status === 'choose') await markDone(occ); // "Fiz esta": fica só esta opção, feita
      } finally {
        b.disabled = false;
        l2QuietUntil = performance.now() + L2_QUIET; // conta de novo a partir do redesenho (a gravação pode demorar)
      }
    }
  }

  /** 🔍 da Agenda: abre Afazeres já com a busca ativa (o teclado abre no mesmo toque) */
  function openTodosSearch() {
    setMode('todos');
    const box = els.todos;
    // o 🔍 da lista (cabeçalho do Layout 2), se houver; senão o campo de busca de sempre
    const btn = box.querySelector('[data-act="l2-search"], [data-l2-search]');
    if (btn) { btn.click(); return; }
    const input = box.querySelector('input[name=q]');
    if (input) input.focus();
  }

  /** ⚠ / "escolha" do título: rola até o primeiro bloco com o problema, que pisca uma vez */
  function goToWarning(kind) {
    const ds = selected;
    const de = addDays(ds, 1);
    const p = firstProblem(kind, ds, de);
    const el = p && [...els.body.querySelectorAll('.tl-b')].find((x) => x.dataset.key === p.key);
    const tl = tlEl();
    if (!el || !tl) return;
    const still = reduceMotion();
    // o horário p.t fica logo abaixo do cabeçalho (16 px): a linha de referência (REF) continua no dia escolhido
    const delta = tl.getBoundingClientRect().top + ((p.t - wStart) / MIN) * PX - (els.head.getBoundingClientRect().bottom + 16);
    root.scrollTo({ top: Math.max(0, root.scrollTop + delta), behavior: still ? 'auto' : 'smooth' });
    if (still) return; // "Reduzir movimento": sem piscar
    el.classList.remove('l2-blink');
    void el.offsetWidth;
    el.classList.add('l2-blink');
    el.addEventListener('animationend', () => el.classList.remove('l2-blink'), { once: true });
  }

  /**
   * Layout 2: o primeiro problema do dia [ds, de), com o mesmo critério do título (⚠ e "escolha") ->
   * { key: o bloco que pisca, t: até onde rolar } | null. Um bloco que começou na véspera (o Dormir das 23:30)
   * não leva a tela para o dia anterior: o horário nunca é antes do começo do dia (nem tão perto do fim que a
   * linha de referência passe para o dia seguinte). Num conflito, a sobreposição aparece: o começo do primeiro
   * bloco ou, se ele começou muito antes, 1h antes do começo da sobreposição (ex.: a Academia das 6:30 dentro do Dormir).
   */
  function firstProblem(kind, ds, de) {
    const occs = expand(state, ds, de).filter((o) => o.start < de && o.end > ds);
    const clip = (t) => Math.min(Math.max(t, ds), de - (REF - 16 + 1) * MIN / PX);
    if (kind === 'choose') {
      const o = occs.filter((x) => x.status === 'choose').sort((a, b) => a.start - b.start)[0];
      return o ? { key: o.key, t: clip(o.start) } : null;
    }
    const its = layoutColumns(occs.map((o) => ({ o, s: o.start, e: o.end }))).filter((i) => i.conflict);
    // dois desses brigam entre si? (a mesma regra da linha do tempo: as opções do mesmo Plano B não brigam)
    const clash = (a, b) => layoutColumns([{ o: a.o, s: a.s, e: a.e }, { o: b.o, s: b.s, e: b.e }]).some((i) => i.conflict);
    let best = null;
    for (const a of its) {
      for (const b of its) {
        if (a === b || a.s > b.s || !(b.s < a.e) || !clash(a, b)) continue; // a: o que começa primeiro
        const at = Math.max(b.s, ds); // começo da sobreposição, dentro do dia
        if (!best || at < best.at || (at === best.at && a.s < best.s)) best = { key: a.o.key, s: a.s, at };
      }
    }
    return best ? { key: best.key, t: clip(Math.max(best.s, best.at - 60 * MIN)) } : null;
  }

  /** toque simples abre a ficha; toque triplo (no mesmo bloco) oferece um Plano B */
  function onBlockTap(key) {
    const now = Date.now();
    if (tap && tap.key === key && now - tap.t < TAP_WAIT + 150) {
      tap.n++;
      tap.t = now;
      clearTimeout(tap.timer);
    } else {
      if (tap) clearTimeout(tap.timer);
      tap = { key, n: 1, t: now };
    }
    if (tap.n >= 3) {
      tap = null;
      deselect();
      haptic();
      const occ = occByKey(state, key);
      if (occ) offerPlanB(occ);
      return;
    }
    tap.timer = setTimeout(() => {
      const k = tap?.key;
      tap = null;
      if (!k) return;
      deselect();
      openOccurrenceSheet(k);
    }, TAP_WAIT);
  }

  /**
   * Horário vazio tocado: se houver um item mais tarde no mesmo dia, devolve o espaço livre
   * (do fim do item anterior — ou de agora — até ele) para oferecer "adiantar".
   */
  function gapAt(t) {
    const ds = startOfDay(t);
    const de = addDays(ds, 1);
    const occs = expand(state, ds, de);
    const live = occs.filter((o) => o.status !== 'done' && o.status !== 'missed' && o.status !== 'choose');
    if (live.some((o) => o.start <= t && o.end > t)) return null;
    const next = live.filter((o) => o.start >= t && o.start < de).sort((a, b) => a.start - b.start)[0];
    if (!next) return null;
    const ends = occs.filter((o) => o.end <= t && o.status !== 'missed').map((o) => o.end);
    let from = ends.length ? Math.max(...ends) : t;
    from = Math.max(from, roundUp(Date.now(), 5));
    const gap = next.start - from;
    if (gap < 5 * MIN || gap > 4 * 60 * MIN) return null;
    return { next, from, gap, occs };
  }

  function defaultStartFor(day) {
    const now = Date.now();
    if (startOfDay(now) === day) return roundUp(now + 15 * MIN, 30);
    return atMinutes(dateKey(day), 9 * 60);
  }

  function showGhost(tl, min, at) {
    const g = document.createElement('div');
    g.className = 'tl-ghost';
    g.style.top = `${min * PX}px`;
    g.style.height = `${60 * PX}px`;
    g.textContent = fmtHM(at);
    tl.appendChild(g);
    setTimeout(() => g.remove(), 900);
  }

  // ---------- renderização ----------

  function update() {
    if (!root) return;
    if (mode === 'todos') { todos.update(); return; }
    if (press?.active) { renderDeferred = true; return; }
    const keep = scrollPending ? null : timeAtRef(); // o que está na tela não pula quando algo muda acima
    renderTop();
    renderHint();
    renderDay();
    if (scrollPending) { scrollPending = false; requestAnimationFrame(scrollToRelevant); } else if (keep != null) keepAt(keep);
  }

  /** a cada minuto: a linha do "agora" anda (a lista de Afazeres só muda quando algo muda) */
  function tick() {
    if (mode === 'day') update();
    else if (isL2() && todosTick(els.todos)) todos.update(); // Layout 2: "faltam"/"em" de Afazeres (só redesenha quando algo começa ou termina)
  }

  /** ao voltar para a aba: em Afazeres, volta para "Hoje" (como a antiga aba fazia) */
  function onShow() {
    if (mode === 'todos') { todos.onShow(); return; }
    if (revealPending) revealSelected(false);
    if (scrollPending) { scrollPending = false; requestAnimationFrame(scrollToRelevant); }
  }

  // ---------- faixa de dias (rola para os lados) ----------

  function renderTop() {
    const ws = startOfWeek(selected, 0);
    if (!sStart || selected < addDays(sStart, 7) || selected >= addDays(sEnd, -7)) {
      sStart = addDays(ws, -7 * STRIP_W);
      sEnd = addDays(ws, 7 * (STRIP_W + 1));
      revealPending = true;
    }
    renderStrip();
    renderMonth();
    els.mode.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  }

  /** desenha os dias da faixa; anchor: o dia que deve continuar sendo o primeiro visível */
  function renderStrip(anchor = null) {
    const left = els.week.scrollLeft;
    const same = els.week.dataset.from === String(sStart) && els.week.dataset.to === String(sEnd);
    const occs = expand(state, sStart, sEnd).filter((o) => o.status !== 'missed');
    const dots = new Map(); // dia -> até 3 cores
    for (const o of occs) {
      for (let d = startOfDay(o.start); d < o.end && d < sEnd; d = addDays(d, 1)) {
        if (d < sStart) continue;
        const a = dots.get(d) || [];
        if (a.length < 3) { a.push(colorOf(o)); dots.set(d, a); }
      }
    }
    const today = startOfDay(Date.now());
    const warn = isL2() ? warnDays(today) : null; // Layout 2: dias com horários sobrepostos ou opção para escolher
    const cells = [];
    for (let d = sStart; d < sEnd; d = addDays(d, 1)) {
      const dd = new Date(d);
      const w = !!warn?.has(d);
      cells.push(html`<button type="button" class="wd ${d === selected ? 'sel' : ''} ${d === today ? 'today' : ''} ${dd.getDate() === 1 ? 'm1' : ''}" data-day="${d}" aria-label="${fmtDayLong(d)}${w ? ' · tem horários sobrepostos ou uma opção para escolher' : ''}">
        <span class="wd-l">${WD_LETTER[dd.getDay()]}</span>
        <span class="wd-n">${dd.getDate()}${w ? html`<i class="l2-wd-warn" aria-hidden="true"></i>` : ''}</span>
        <span class="wd-dots">${(dots.get(d) || []).map((c) => html`<i class="c-${c}"></i>`)}</span>
      </button>`);
    }
    setHTML(els.week, html`${cells}`);
    els.week.dataset.from = String(sStart);
    els.week.dataset.to = String(sEnd);
    const cw = els.week.firstElementChild?.offsetWidth || 0;
    if (anchor != null && cw) els.week.scrollLeft = dayDiff(sStart, anchor) * cw;
    else if (same && !revealPending) els.week.scrollLeft = left; // continua onde você deixou
    if (revealPending) revealSelected(false);
  }

  /**
   * Layout 2: dias (de hoje até 3 semanas à frente) que pedem atenção — horários sobrepostos (o mesmo ⚠ do
   * título do dia) ou um Plano B esperando escolha. -> Set de inícios de dia
   */
  function warnDays(today) {
    const out = new Set();
    const lo = Math.max(today, sStart);
    const hi = Math.min(addDays(today, WARN_DAYS), sEnd);
    if (lo >= hi) return out;
    const occs = expand(state, lo, hi);
    for (let d = lo; d < hi; d = addDays(d, 1)) {
      const de = addDays(d, 1);
      const day = occs.filter((o) => o.start < de && o.end > d);
      if (day.some((o) => o.status === 'choose')
        || layoutColumns(day.map((o) => ({ o, s: o.start, e: o.end }))).some((i) => i.conflict)) out.add(d);
    }
    return out;
  }

  /** a faixa mostra a semana do dia atual (se ele não estiver aparecendo) */
  function revealSelected(smooth) {
    const cell = els.week.querySelector(`[data-day="${selected}"]`);
    const cw = cell?.offsetWidth || 0;
    if (!cw) return; // aba escondida: faz isso ao aparecer
    revealPending = false;
    const x = dayDiff(sStart, selected) * cw;
    const l = els.week.scrollLeft;
    if (x >= l - 1 && x + cw <= l + els.week.clientWidth + 1) return;
    const to = dayDiff(sStart, startOfWeek(selected, 0)) * cw;
    if (smooth) els.week.scrollTo({ left: to, behavior: 'smooth' }); else els.week.scrollLeft = to;
  }

  /** primeiro dia visível na faixa */
  function stripFirst() {
    const cw = els.week.firstElementChild?.offsetWidth || 0;
    return cw ? addDays(sStart, Math.round(els.week.scrollLeft / cw)) : selected;
  }

  /** o mês do dia atual; se você deslizou a faixa para longe dele, o mês dos dias que aparecem */
  function renderMonth() {
    let d = selected;
    const first = stripFirst();
    if (selected < first || selected >= addDays(first, 7)) d = addDays(first, 3);
    const dd = new Date(d);
    els.month.textContent = `${MONTHS[dd.getMonth()]} ${dd.getFullYear()}`;
    if (isL2()) { // Layout 2: só o mês no ano atual ("Dezembro"), para caber o ⚙ e a 🔍 em 320 pt
      const thisYear = dd.getFullYear() === new Date().getFullYear();
      els.month.textContent = thisYear ? MONTHS[dd.getMonth()] : `${MONTHS[dd.getMonth()]} ${dd.getFullYear()}`;
      // outro ano que não cabe inteiro ("Setembro 2027"): o mês abreviado ("Set 2027"), sem cortar
      if (!thisYear && els.month.scrollWidth > els.month.clientWidth + 1) els.month.textContent = `${MONTHS_SHORT[dd.getMonth()]} ${dd.getFullYear()}`;
    }
    els.jump.value = dateKey(selected);
  }

  function onStripScroll() {
    if (!stripRaf) stripRaf = requestAnimationFrame(() => { stripRaf = 0; renderMonth(); });
    clearTimeout(stripTimer);
    stripTimer = setTimeout(() => { // parou perto da ponta: a faixa ganha mais semanas (sem mexer no que aparece)
      const cw = els.week.firstElementChild?.offsetWidth || 0;
      if (!cw) return;
      const first = stripFirst();
      if (dayDiff(sStart, first) >= 7 && dayDiff(first, sEnd) >= 14) return;
      const ws = startOfWeek(addDays(first, 3), 0);
      sStart = addDays(ws, -7 * STRIP_W);
      sEnd = addDays(ws, 7 * (STRIP_W + 1));
      renderStrip(first);
    }, 200);
  }

  /** o dia atual mudou pela rolagem: só a faixa e o título (a linha do tempo fica como está) */
  function paintSelected() {
    if (selected < addDays(sStart, 7) || selected >= addDays(sEnd, -7)) { renderTop(); } else {
      els.week.querySelectorAll('.wd.sel').forEach((b) => b.classList.remove('sel'));
      els.week.querySelector(`[data-day="${selected}"]`)?.classList.add('sel');
      revealSelected(true);
      renderMonth();
    }
    renderDayTitle();
  }

  // ---------- rolagem contínua ----------

  const refY = () => els.head.getBoundingClientRect().bottom + REF;
  const tlEl = () => els.body.querySelector('.tl');

  /** o horário que está passando na linha de referência (logo abaixo do cabeçalho) */
  function timeAtRef() {
    const tl = tlEl();
    if (!tl || !root.clientHeight) return null;
    return wStart + ((refY() - tl.getBoundingClientRect().top) / PX) * MIN;
  }

  /** rola para que o horário t fique de novo na linha de referência (só se mudou de lugar) */
  function keepAt(t) {
    const tl = tlEl();
    if (!tl || !root.clientHeight) return;
    const delta = tl.getBoundingClientRect().top + ((t - wStart) / MIN) * PX - refY();
    if (Math.abs(delta) >= 1) root.scrollTop += delta;
  }

  function onScroll() {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      if (mode !== 'day' || !root) return;
      const t = timeAtRef();
      if (t != null) {
        const d = startOfDay(Math.min(Math.max(t, wStart), wEnd - 1));
        if (d !== selected) { selected = d; paintSelected(); }
      }
      armIdle();
    });
  }

  function armIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(onIdle, 260);
  }

  /** parou de rolar: se o dia atual está perto da ponta da janela, a janela anda (o que aparece fica igual) */
  function onIdle() {
    if (mode !== 'day' || !root || touching || press) return; // ao soltar o dedo, confere de novo
    if (dayDiff(wStart, selected) >= 2 && dayDiff(selected, wEnd) > 2) return;
    const t = timeAtRef();
    setWindow(selected);
    renderDay();
    if (t != null) keepAt(t);
  }

  /** botões nas pontas ("dias anteriores" / "mais dias"), caso você chegue nelas rolando rápido */
  function moveWindow(days) {
    const t = timeAtRef();
    wStart = addDays(wStart, days);
    wEnd = addDays(wEnd, days);
    renderDay();
    if (t != null) keepAt(t);
  }

  function renderHint() {
    const parts = [];
    if (isIOS() && !isStandalone() && !state.settings.installHintDismissed) {
      parts.push(html`<div class="hint-card">
        <div class="hint-ic">${ic('share', 'i')}</div>
        <div class="hint-txt"><b>Instale no iPhone:</b> toque em <b>Compartilhar</b> ${ic('share', 'i xs')} e depois em <b>“Adicionar à Tela de Início”</b>. Use sempre pelo ícone — os dados do Safari e do app instalado ficam separados.</div>
        <button type="button" class="hint-x" data-act="dismiss-hint" aria-label="Fechar aviso">${ic('x', 'i sm')}</button>
      </div>`);
    }
    if (state.restoredFromMirror) {
      parts.push(html`<div class="hint-card ok"><div class="hint-ic">${ic('shield', 'i')}</div><div class="hint-txt">Seus dados foram recuperados da cópia de segurança local.</div><button type="button" class="hint-x" data-act="dismiss-restored" aria-label="Fechar aviso">${ic('x', 'i sm')}</button></div>`);
    }
    // lembrete de backup: só depois de já haver bastante coisa cadastrada
    const st = state.settings;
    const total = state.places.length + state.events.length + state.commitments.length + state.items.length;
    const now = Date.now();
    const stale = !st.lastBackupAt || now - st.lastBackupAt > 14 * 24 * 3600e3;
    if (!parts.length && total >= 8 && stale && now > (st.backupSnoozeUntil || 0)) {
      parts.push(html`<div class="hint-card">
        <div class="hint-ic">${ic('shield', 'i')}</div>
        <div class="hint-txt"><b>Hora de um backup.</b> ${st.lastBackupAt ? 'Faz mais de 2 semanas desde o último.' : 'Você ainda não fez nenhum.'} Seus dados ficam só neste iPhone — guarde uma cópia no app Arquivos / iCloud Drive.
          <div class="hint-actions"><button type="button" class="btn tinted sm" data-act="backup-now">Fazer backup</button><button type="button" class="btn plain sm" data-act="backup-later">Depois</button></div>
        </div>
      </div>`);
    }
    setHTML(els.hint, html`${parts}`);
  }

  /** título do dia atual: "Hoje, 24 dez · 5 itens" (+ conflitos / opções para escolher) */
  function renderDayTitle(now = Date.now()) {
    if (isL2()) { renderDayTitleL2(now); return; }
    const ds = selected;
    const de = addDays(ds, 1);
    const occs = expand(state, ds, de, now).filter((o) => o.start < de && o.end > ds);
    const conflicts = layoutColumns(occs.map((o) => ({ o, s: o.start, e: o.end }))).filter((i) => i.conflict).length;
    const active = occs.filter((o) => o.status !== 'missed').length;
    const toChoose = new Set(occs.filter((o) => o.status === 'choose').map((o) => o.opt?.g)).size;
    const dd = new Date(ds);
    const shortDay = `${cap(WD_LONG[dd.getDay()].split('-')[0])}, ${dd.getDate()} ${MONTHS_SHORT[dd.getMonth()]}`;
    const rel = dayLabel(ds, now);
    const title = rel === 'Hoje' || rel === 'Amanhã' || rel === 'Ontem' ? `${rel}, ${dd.getDate()} ${MONTHS_SHORT[dd.getMonth()]}` : shortDay;
    setHTML(els.daytitle, html`${title}${active && !toChoose ? html` <span class="muted">· ${active} ${active === 1 ? 'item' : 'itens'}</span>` : ''}${!active ? html` <span class="muted">· livre</span>` : ''}${conflicts ? html` <span class="warn-text">· ${ic('alert', 'i xxs')} ${conflicts}</span>` : ''}${toChoose ? html` <span class="choose-text">· escolha ${toChoose === 1 ? 'a opção' : `${toChoose} opções`}</span>` : ''}`);
  }

  /**
   * Layout 2: o título do dia responde "quanto falta?" sem conta (nenhuma linha nova):
   *  - hoje: "Hoje · Trabalho em 40 min ›" (toque abre a ficha), "Hoje · Almoço termina em 40 min",
   *    "Praia ou Museu em 1h" (Plano B), "Hoje · nada mais na agenda";
   *  - outros dias: "Sáb · em 4 dias · 3 itens", "Dom · há 2 dias · 4 feitos";
   *  - ⚠ (sobrepostos) e "escolha" (Plano B que passou) viram botõezinhos que levam ao bloco.
   */
  function renderDayTitleL2(now) {
    const ds = selected;
    const de = addDays(ds, 1);
    const occs = expand(state, ds, de, now).filter((o) => o.start < de && o.end > ds);
    const conflicts = layoutColumns(occs.map((o) => ({ o, s: o.start, e: o.end }))).filter((i) => i.conflict).length;
    const toChoose = new Set(occs.filter((o) => o.status === 'choose').map((o) => o.opt?.g)).size;
    const today = startOfDay(now);
    let main;
    if (ds === today) {
      const live = occs.filter((o) => o.status !== 'done' && o.status !== 'missed' && o.status !== 'choose');
      const next = live.filter((o) => o.start > now).sort((a, b) => a.start - b.start)[0];
      const cur = live.filter((o) => o.status === 'ongoing').sort((a, b) => a.end - b.end)[0];
      const go = (key, name, when, tone) => html`<button type="button" class="l2-dt-go" data-act="l2-next" data-l2-key="${key}"><span class="l2-dt-day">Hoje ·&nbsp;</span><span class="l2-dt-t">${name}</span><span class="l2-dt-when l2-num ${tone}">${when}</span>${ic('chevR', 'i xs l2-dt-chev')}</button>`;
      if (next) {
        // Plano B: as opções do mesmo horário ("Praia ou Museu em 1h")
        const opts = next.opt && next.opt.of > 1 ? live.filter((o) => o.opt?.g === next.opt.g && o.start > now) : [next];
        main = go(next.key, opts.map((o) => o.title).join(' ou '), inText(next.start, now), 'l2-soon');
      } else if (cur) {
        const left = leftText(cur.end, now);
        main = go(cur.key, cur.title, left === 'termina já' ? left : `termina ${left.replace('faltam', 'em')}`, 'l2-now');
      } else {
        main = html`<span class="l2-dt-txt"><span class="l2-dt-day">Hoje ·&nbsp;</span>nada mais na agenda</span>`;
      }
    } else {
      const diff = dayDiff(today, ds);
      const active = occs.filter((o) => o.status !== 'missed');
      const wd = diff === 1 ? 'Amanhã' : diff === -1 ? 'Ontem' : WD_CAP[new Date(ds).getDay()];
      const dist = Math.abs(diff) === 1 ? '' : diff > 0 ? `em ${diff} dias` : `há ${-diff} dias`;
      let count;
      if (!active.length) count = 'livre';
      else if (diff < 0) {
        const n = occs.filter((o) => o.status === 'done').length;
        count = n ? `${n} ${n === 1 ? 'feito' : 'feitos'}` : 'nada feito';
      } else count = `${active.length} ${active.length === 1 ? 'item' : 'itens'}`;
      main = html`<span class="l2-dt-txt">${[wd, dist, count].filter(Boolean).join(' · ')}</span>`;
    }
    const warns = html`${conflicts ? html`<button type="button" class="l2-warn-b" data-act="l2-warn" data-warn="conflict" aria-label="${conflicts} horários sobrepostos: ir ao primeiro">${ic('alert', 'i xxs')}<span class="l2-num">${conflicts}</span></button>` : ''}${toChoose ? html`<button type="button" class="l2-warn-b" data-act="l2-warn" data-warn="choose" aria-label="Plano B esperando escolha: ir à opção">${ic('split', 'i xxs l2-wi')}<span class="l2-wl">escolha</span>${toChoose > 1 ? html`<span class="l2-num">&nbsp;${toChoose}</span>` : ''}</button>` : ''}`;
    setHTML(els.daytitle, html`${main}${warns}`);
    fitDayTitle();
  }

  /**
   * Layout 2: a linha do título cabe sem cortar os avisos nem o "em 40 min" (sem linha nova). Se faltar lugar,
   * some o "Hoje ·", depois a setinha, depois o "escolha" vira só o ícone e, por último, o nome do item.
   */
  function fitDayTitle() {
    const el = els.daytitle;
    const LEVELS = ['l2-fit1', 'l2-fit2', 'l2-fit3', 'l2-fit4'];
    el.classList.remove(...LEVELS);
    if (!el.clientWidth) return; // escondido (Afazeres ou outra aba): ajusta quando aparecer
    const go = el.querySelector('.l2-dt-go');
    const name = el.querySelector('.l2-dt-t');
    const right = () => el.getBoundingClientRect().right;
    // (pela borda do último botão: a área de toque maior dos avisos não conta como falta de lugar)
    const tight = () => el.lastElementChild.getBoundingClientRect().right > right() + 0.5
      || (go && go.scrollWidth > go.clientWidth + 1)
      || (!!name && name.getClientRects().length > 0 && name.clientWidth < Math.min(name.scrollWidth, 44)); // o nome cabe ao menos em parte ("Trab…")
    for (const c of LEVELS) {
      if (!tight()) return;
      el.classList.add(c);
    }
  }

  /** a linha do tempo da janela de dias (contínua: um dia emenda no outro) */
  function renderDay() {
    const now = Date.now();
    const vs = wStart;
    const ve = wEnd;
    const shown = expand(state, vs, ve, now);
    const items = layoutColumns(shown.map((o) => ({ o, s: Math.max(o.start, vs), e: Math.min(o.end, ve) })));
    renderDayTitle(now);

    const y = (t) => ((t - vs) / MIN) * PX;
    const total = y(ve);
    const today = startOfDay(now);
    const hours = [];
    const marks = [];
    for (let d = vs; d < ve; d = addDays(d, 1)) {
      const dd = new Date(d);
      const k = dateKey(d);
      const rel = dayLabel(d, now);
      const wdName = cap(WD_LONG[dd.getDay()].split('-')[0]);
      const near = rel === 'Hoje' || rel === 'Amanhã' || rel === 'Ontem';
      // na meia-noite: um divisor com o dia (como nos apps de mensagem), e um aviso discreto se ele está livre
      hours.push(html`<div class="tl-hour midnight" style="top:${y(d)}px"><span>00:00</span></div>
        <div class="tl-dlab ${d === today ? 'today' : ''}" data-d="${d}" style="top:${y(d)}px">${near ? html`<b>${rel}</b> · ${wdName.slice(0, 3).toLowerCase()}` : html`<b>${wdName}</b>`}, ${dd.getDate()} ${MONTHS_SHORT[dd.getMonth()]}</div>`);
      for (let h = 1; h < 24; h++) hours.push(html`<div class="tl-hour" style="top:${y(atMinutes(k, h * 60))}px"><span>${pad(h)}:00</span></div>`);
      const de = addDays(d, 1);
      if (!shown.some((o) => o.status !== 'missed' && o.start < de && o.end > d)) {
        marks.push(html`<div class="tl-free" style="top:${y(atMinutes(k, 8 * 60))}px">${ic('sparkle', 'i xs')} ${cap(WD_LONG[dd.getDay()].split('-')[0])} livre — toque num horário para adicionar</div>`);
      }
    }

    const placeById = new Map(state.places.map((p) => [p.id, p]));
    const l2 = isL2();

    // depois de encurtar algo: botão "Adiantar" dentro do espaço que ficou livre (some ao usar ou fechar)
    let gapBtn = '';
    let gapTop = null; // (Layout 2: o ■ de um bloco baixinho não pode ficar por cima da pílula)
    const gh = getGapHint();
    if (gh && gh.from >= vs && gh.from < ve) {
      const g = findGap(gh.from, { excludeKey: gh.excludeKey });
      if (g && g.from === gh.from) {
        // logo abaixo do que foi encurtado (blocos curtos têm altura mínima de 24px), alinhado à direita
        const prev = g.occs.find((o) => o.key === gh.excludeKey);
        const prevBottom = prev ? y(Math.max(prev.start, vs)) + Math.max(24, y(prev.end) - y(Math.max(prev.start, vs)) - 2) : y(g.from);
        const room = y(g.next.start) - prevBottom;
        const top = prevBottom + Math.max(3, (room - 32) / 2);
        gapTop = top;
        gapBtn = l2 ? gapPillL2(g, top) : html`<div class="tl-gap" style="top:${top}px"><button type="button" class="tl-gap-go" data-act="gap">${ic('arrowUp', 'i xs')} Adiantar <small>· ${fmtDur(g.gap / MIN)} livres</small></button><button type="button" class="tl-gap-x" data-act="gap-close" aria-label="Deixar o espaço">${ic('x', 'i xs')}</button></div>`;
      }
    }

    const blocks = items.map((it) => {
      if (l2) return blockL2(it, { y, vs, ve, now, placeById, items, gapTop });
      const o = it.o;
      const top = y(it.s);
      const h = Math.max(24, y(it.e) - top - 2);
      const compact = h < 44;
      const left = `calc(var(--tl-l) + (100% - var(--tl-l) - 8px) * ${it.col / it.cols})`;
      const width = `calc((100% - var(--tl-l) - 8px) / ${it.cols} - 3px)`;
      const sub = o.status === 'choose' ? 'Qual você fez? Deslize ← a que não fez'
        : o.kind === 'event' ? o.subtitle : o.kind === 'visit' ? 'Visita' : o.kind === 'item' ? o.subtitle : o.recurring ? (FREQ_LABEL[o.freq] || '') : '';
      const isOpt = o.opt && o.opt.of > 1;
      // foto do local (visita) ou do local do evento: miniatura discreta no canto, se o bloco não for estreito
      const ph = (o.kind === 'visit' || o.kind === 'event') && o.placeId ? placeById.get(o.placeId)?.thumb : null;
      const showPh = !!ph && it.cols <= 2;
      return html`<div class="tl-b c-${colorOf(o)} k-${o.kind} st-${o.status} ${it.conflict ? 'conflict' : ''} ${compact ? 'compact' : ''} ${isOpt ? 'is-opt' : ''} ${showPh ? 'has-ph' : ''}" data-key="${o.key}" data-start="${o.start}" data-end="${o.end}" data-d0="${startOfDay(o.start)}" data-cs="${o.start < vs ? 1 : 0}" data-ce="${o.end > ve ? 1 : 0}" style="top:${top}px;height:${h}px;left:${left};width:${width}">
        <div class="tl-b-t">${isOpt ? html`<span class="opt-tag">${o.opt.letter}</span>` : ''}${it.conflict ? ic('alert', 'i xxs warn-ic') : ''}${o.status === 'done' ? ic('check', 'i xxs') : ''}${o.remind != null && (o.status === 'planned' || o.status === 'ongoing') ? ic('bell', 'i xxs bell-ic') : ''}${o.title}${compact ? html`<span class="tl-b-inline"> · ${fmtHM(o.start)}</span>` : ''}</div>
        ${compact ? '' : html`<div class="tl-b-s">${fmtRange(o.start, o.end)}${sub ? ` · ${sub}` : ''}</div>`}
        ${o.recurring ? html`<span class="tl-b-rep">${ic('repeat', 'i xxs')}</span>` : ''}
        ${showPh ? html`<img class="tl-ph" src="${ph}" alt="" loading="lazy" decoding="async">` : ''}
        ${compact || o.end > ve ? '' : html`<span class="tl-grip"></span>`}
      </div>`;
    });

    const nowLine = now >= vs && now < ve ? html`<div class="tl-now" style="top:${y(now)}px"><span>${fmtHM(now)}</span></div>` : '';

    const fmtShort = (t) => { const d = new Date(t); return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`; };
    setHTML(els.body, html`
      <button type="button" class="tl-more" data-act="more-before">${ic('arrowUp', 'i xs')} Dias antes de ${fmtShort(vs)}</button>
      <div class="tl" data-origin="${vs}" style="height:${total + 10}px">${hours}${marks}${blocks}${nowLine}${gapBtn}</div>
      <button type="button" class="tl-more down" data-act="more-after">${ic('arrowUp', 'i xs')} Dias depois de ${fmtShort(addDays(ve, -1))}</button>`);
    syncSelection();
  }

  /**
   * Layout 2: o bloco de sempre, com "faltam 40 min" no que está acontecendo e, por cima dele (fora do bloco,
   * para não virar toque no bloco nem arraste), o botão do momento: "■ Terminei" no que está acontecendo,
   * "✓ Fiz esta" na opção de Plano B que já passou e espera escolha. O botão some ao arrastar, redimensionar,
   * deslizar ou selecionar o bloco (CSS: .drag-mode / .sel). Redesenhado junto com a linha do tempo (a cada minuto).
   */
  function blockL2(it, { y, vs, ve, now, placeById, items, gapTop = null }) {
    const o = it.o;
    const top = y(it.s);
    const h = Math.max(24, y(it.e) - top - 2);
    const compact = h < 44;
    const left = `calc(var(--tl-l) + (100% - var(--tl-l) - 8px) * ${it.col / it.cols})`;
    const width = `calc((100% - var(--tl-l) - 8px) / ${it.cols} - 3px)`;
    const sub = o.status === 'choose' ? 'Qual você fez? Deslize ← a que não fez'
      : o.kind === 'event' ? o.subtitle : o.kind === 'visit' ? 'Visita' : o.kind === 'item' ? o.subtitle : o.recurring ? (FREQ_LABEL[o.freq] || '') : '';
    const isOpt = o.opt && o.opt.of > 1;
    const ongoing = o.status === 'ongoing';
    // bloco baixinho (desenhado com a altura mínima de 24 px): o botão vai só até onde começa o que vem logo embaixo,
    // na mesma faixa — outro bloco ou a pílula "Adiantar" —, sem cobrir nenhum dos dois; sem nada embaixo, usa a
    // altura toda do bloco. Se sobram menos de 15 px (bloco de 5–10 min colado no seguinte), o botão não aparece:
    // "Terminei agora" / "Fiz esta opção" continuam no topo da ficha (um ■ de fiapo só pegaria o toque do vizinho)
    let room = h;
    if (compact) {
      const a0 = it.col / it.cols;
      const a1 = (it.col + 1) / it.cols;
      for (const jt of items) {
        if (jt === it || jt.s <= it.s) continue;
        if ((jt.col + 1) / jt.cols <= a0 + 1e-6 || jt.col / jt.cols >= a1 - 1e-6) continue; // outra faixa
        room = Math.min(room, y(jt.s) - top);
      }
      if (gapTop != null && gapTop > top) room = Math.min(room, gapTop - top); // (a pílula fica à direita: vale para todas)
    }
    const act = compact && room < 15 ? null : ongoing ? 'finish' : o.status === 'choose' && isOpt ? 'keep' : null;
    // o botão fica embaixo à direita; em bloco baixo ele empurra o texto (e a foto sai, para nada ficar por cima)
    const actC = !!act && (compact || it.cols >= 3 || (it.cols >= 2 && h < 72)); // só o ■ / ✓ (32×28): bloco baixo ou estreito
    const padT = !!act && !compact && h < 56;
    const padS = !!act && !compact && h < 72;
    const ph = (o.kind === 'visit' || o.kind === 'event') && o.placeId ? placeById.get(o.placeId)?.thumb : null;
    const showPh = !!ph && it.cols <= 2 && !(act && h < 72);
    const leftTxt = ongoing ? leftText(o.end, now) : '';
    const cls = [
      `tl-b c-${colorOf(o)} k-${o.kind} st-${o.status}`, it.conflict ? 'conflict' : '', compact ? 'compact' : '', isOpt ? 'is-opt' : '',
      showPh ? 'has-ph' : '', act ? 'l2-act' : '', actC ? 'l2-act-c' : '', padT ? 'l2-pad-t' : '', padS ? 'l2-pad-s' : '',
    ].filter(Boolean).join(' ');
    const block = html`<div class="${cls}" data-key="${o.key}" data-start="${o.start}" data-end="${o.end}" data-d0="${startOfDay(o.start)}" data-cs="${o.start < vs ? 1 : 0}" data-ce="${o.end > ve ? 1 : 0}" style="top:${top}px;height:${h}px;left:${left};width:${width}">
        <div class="tl-b-t">${isOpt ? html`<span class="opt-tag">${o.opt.letter}</span>` : ''}${it.conflict ? ic('alert', 'i xxs warn-ic') : ''}${o.status === 'done' ? ic('check', 'i xxs') : ''}${o.remind != null && (o.status === 'planned' || ongoing) ? ic('bell', 'i xxs bell-ic') : ''}${o.title}${compact ? html`<span class="tl-b-inline"> · ${ongoing ? html`<span class="l2-left l2-num">${leftTxt}</span>` : fmtHM(o.start)}</span>` : ''}</div>
        ${compact ? '' : html`<div class="tl-b-s">${fmtRange(o.start, o.end)}${ongoing ? html` · <span class="l2-left l2-num">${leftTxt}</span>` : ''}${sub ? ` · ${sub}` : ''}</div>`}
        ${o.recurring ? html`<span class="tl-b-rep">${ic('repeat', 'i xxs')}</span>` : ''}
        ${showPh ? html`<img class="tl-ph" src="${ph}" alt="" loading="lazy" decoding="async">` : ''}
        ${compact || o.end > ve ? '' : html`<span class="tl-grip"></span>`}
      </div>`;
    if (!act) return block;
    const label = act === 'finish' ? 'Terminei' : 'Fiz esta';
    const aria = act === 'finish' ? `Terminei agora: ${o.title}` : `Fiz esta opção: ${o.title}`;
    const bh = compact ? Math.min(h, room) : h; // (ver `room` acima; CSS: .short)
    // um div com papel de botão (o toque é tratado no onClick, como o dos blocos): um <button> de verdade "puxa"
    // para si os toques que caem perto dele (ajuste de toque do iPhone e do Chrome) — no canto do bloco vizinho
    // ou num horário vazio logo abaixo, o toque terminaria este bloco em vez de abrir o vizinho
    return html`${block}<div class="l2-bact ${actC ? 'c' : ''} ${compact ? 'short' : ''}" style="top:${top}px;height:${bh}px;left:${left};width:${width}"><div class="l2-bbtn" role="button" data-act="l2-${act}" data-l2-key="${o.key}" aria-label="${aria}">${act === 'finish' ? ic('stop', 'i xxs', true) : ic('check', 'i xxs')}<span>${label}</span></div></div>`;
  }

  /** Layout 2: o "Adiantar" já com as escolhas, na mesma pílula: [↑ Adiantar “Trabalho”] [Tudo] [✕] */
  function gapPillL2(g, top) {
    const all = pullActions(g).some((a) => a.value === 'pull-all'); // mais de um item depois
    return html`<div class="tl-gap l2-gap" style="top:${top}px"><button type="button" class="tl-gap-go" data-act="l2-pull" data-all="0" aria-label="Adiantar “${g.next.title}” ${fmtDur(g.gap / MIN)}">${ic('arrowUp', 'i xs')}<span class="l2-gap-l">Adiantar “<span class="l2-gap-t">${g.next.title}</span>”</span></button>${all ? html`<button type="button" class="tl-gap-go l2-gap-all" data-act="l2-pull" data-all="1" aria-label="Adiantar tudo o que vem depois">Tudo</button>` : ''}<button type="button" class="tl-gap-x" data-act="gap-close" aria-label="Deixar o espaço">${ic('x', 'i xs')}</button></div>`;
  }

  /** ao escolher um dia: mostra a partir de agora (hoje) ou do primeiro item (outros dias) */
  function scrollToRelevant() {
    if (!root || mode !== 'day') return;
    const tl = tlEl();
    if (!tl) return;
    if (!root.clientHeight) { scrollPending = true; return; } // aba escondida: faz isso ao aparecer
    const now = Date.now();
    let targetMin;
    if (startOfDay(now) === selected) targetMin = minutesOfDay(now) - 90;
    else {
      const first = expand(state, selected, addDays(selected, 1)).find((o) => o.start >= selected);
      targetMin = first ? minutesOfDay(first.start) - 30 : 7 * 60 - 30;
    }
    targetMin = Math.max(0, Math.min(targetMin, 22 * 60));
    const t = atMinutes(dateKey(selected), targetMin);
    const delta = tl.getBoundingClientRect().top + ((t - wStart) / MIN) * PX - (els.head.getBoundingClientRect().bottom + 8);
    root.scrollTop += delta;
  }

  // ---------- gestos ----------

  function bindSwipe(el, onSwipe, allow = () => true) {
    let sw = null;
    el.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1 || !allow(e.target)) { sw = null; return; }
      sw = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
    }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (!sw || suppressClick || press?.active) { sw = null; return; }
      const t = e.changedTouches[0];
      const dx = t.clientX - sw.x;
      const dy = t.clientY - sw.y;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2 && Date.now() - sw.t < 700) onSwipe(dx < 0 ? 1 : -1);
      sw = null;
    });
  }

  // Arrastar na linha do tempo:
  //  - segurar o meio do bloco  -> seleciona e move (início e fim juntos)
  //  - segurar a borda de baixo -> muda só o fim (a duração)
  //  - bloco selecionado        -> bolinhas de início/fim e o corpo respondem na hora, sem segurar
  //  - deslizar para a esquerda   -> tira da agenda (passando do ponto, solta; antes disso, volta)
  // Tudo de 15 em 15 min; ao soltar, se bater com outro horário, o app pergunta o que fazer (padrão).
  function bindDrag(container) {
    const LONG = 350;
    const EDGE = 16; // px da borda de baixo que redimensiona direto
    const tlTop = () => container.querySelector('.tl').getBoundingClientRect().top;
    const snapAbs = (t) => wStart + Math.round((t - wStart) / MIN / SNAP) * SNAP * MIN;
    let raf = 0;

    // ----- deslizar para a esquerda (tirar da agenda) -----
    const startSwipe = () => {
      const p = press;
      clearTimeout(p.timer);
      p.kind = 'swipe';
      p.active = true;
      const bg = document.createElement('div');
      bg.className = 'tl-swipe-bg';
      bg.style.cssText = `top:${p.el.style.top};height:${p.el.style.height};left:${p.el.style.left};width:${p.el.style.width}`;
      bg.innerHTML = String(html`<span>${ic('trash', 'i sm')} ${p.el.classList.contains('is-opt') ? 'Tirar esta opção' : p.el.classList.contains('st-done') ? 'Não fiz' : 'Tirar da agenda'}</span>`);
      p.el.parentNode.insertBefore(bg, p.el);
      p.bg = bg;
      p.el.classList.add('swiping');
      container.classList.add('drag-mode');
    };
    const paintSwipe = () => {
      const p = press;
      const w = p.el.getBoundingClientRect().width;
      const dx = Math.min(0, p.lastX - p.x0);
      p.armed = -dx > Math.max(80, w * 0.38);
      p.el.style.transform = `translateX(${dx}px)`;
      if (p.armed !== p.wasArmed) { p.bg.classList.toggle('armed', p.armed); if (p.armed) haptic(); p.wasArmed = p.armed; }
    };

    const paint = () => {
      const p = press;
      if (!p) return;
      if (p.kind === 'swipe') { paintSwipe(); return; }
      const raw = (p.lastY - tlTop() - p.yTl0) / PX; // minutos desde o início do gesto (acompanha a rolagem)
      const ds = wStart; // dá para levar para qualquer dia da janela (a tela rola sozinha perto das bordas)
      const vs = wStart;
      const ve = wEnd;
      const step = SNAP * MIN;
      let ns = p.s0;
      let ne = p.e0;
      if (Math.abs(raw) >= SNAP / 2) {
        if (p.kind === 'move') {
          ns = Math.min(Math.max(snapAbs(p.s0 + raw * MIN), vs), ve - step);
          ne = ns + (p.e0 - p.s0);
        } else if (p.kind === 'end') {
          ne = Math.min(Math.max(snapAbs(p.e0 + raw * MIN), p.s0 + step), ve);
        } else {
          ns = Math.max(Math.min(snapAbs(p.s0 + raw * MIN), p.e0 - step), vs);
        }
      }
      p.ns = ns;
      p.ne = ne;
      if (p.kind === 'move') {
        p.el.style.transform = `translateY(${((ns - p.s0) / MIN) * PX}px)`;
      } else {
        const top = ((Math.max(ns, vs) - ds) / MIN) * PX;
        const h = Math.max(14, ((Math.min(ne, ve) - ds) / MIN) * PX - top - 2);
        p.el.style.top = `${top}px`;
        p.el.style.height = `${h}px`;
        p.el.classList.toggle('tiny', h < 40);
      }
      const sub = p.el.querySelector('.tl-b-s');
      if (sub) { // a linha do horário dentro do bloco acompanha ao vivo
        if (isL2() && p.subHtml0 == null) p.subHtml0 = sub.innerHTML; // (Layout 2: o "faltam" em vermelho volta igual)
        if (p.sub0 == null) p.sub0 = sub.textContent;
        sub.textContent = p.sub0.replace(/^\d\d:\d\d–\d\d:\d\d(?: \(\+\d+\))?/, fmtRange(ns, ne));
      }
      let tag = p.el.querySelector('.drag-time');
      if (!tag) { tag = document.createElement('span'); tag.className = 'drag-time'; p.el.appendChild(tag); }
      tag.textContent = p.kind === 'move' ? `${fmtHM(ns)}–${fmtHM(ne)}` : p.kind === 'end' ? `até ${fmtHM(ne)}` : `das ${fmtHM(ns)}`;
    };

    // perto do topo/rodapé da tela, a agenda rola sozinha enquanto você arrasta
    const autoScroll = () => {
      raf = 0;
      if (!press?.active) return;
      const topEdge = els.head.getBoundingClientRect().bottom + 36;
      const bar = document.querySelector('.tabbar');
      const bottomEdge = (bar ? bar.getBoundingClientRect().top : root.getBoundingClientRect().bottom) - 56;
      const travel = press.lastY - press.y0; // só rola se o dedo foi mesmo em direção à beira (segurar parado não rola)
      let dy = 0;
      // quanto mais perto da beira, mais rápido (de ~1,5 a 7 px por quadro)
      if (press.lastY < topEdge && travel < -20) dy = -Math.min(7, (topEdge - press.lastY) / 10 + 1.5);
      else if (press.lastY > bottomEdge && travel > 20) dy = Math.min(7, (press.lastY - bottomEdge) / 10 + 1.5);
      if (dy) {
        const before = root.scrollTop;
        root.scrollTop = before + dy;
        if (root.scrollTop !== before) paint();
      }
      raf = requestAnimationFrame(autoScroll);
    };

    const activate = () => {
      if (!press || press.active) return;
      press.active = true;
      if (selKey !== press.key) { selKey = press.key; syncSelection(); }
      press.el.classList.add('dragging', `drag-${press.kind}`);
      container.classList.add('drag-mode');
      haptic();
      paint();
      if (!raf) raf = requestAnimationFrame(autoScroll);
    };

    const begin = (el, x, y, target) => {
      newUndoStep(); // cada gesto vira um passo próprio no ↶
      const handle = target.closest?.('[data-handle]');
      const isSel = el.classList.contains('sel');
      const r = el.getBoundingClientRect();
      let kind = 'move';
      if (handle) kind = handle.dataset.handle;
      else if (r.height >= 40 && y > r.bottom - EDGE && el.dataset.ce !== '1') kind = 'end'; // borda de baixo: duração
      else if (isSel && r.height >= 40 && y < r.top + 10 && el.dataset.cs !== '1') kind = 'start'; // selecionado: borda de cima
      press = {
        el, key: el.dataset.key, kind, x0: x, y0: y, lastX: x, lastY: y, yTl0: y - tlTop(),
        s0: Number(el.dataset.start), e0: Number(el.dataset.end),
        top0: el.style.top, h0: el.style.height,
        active: false, immediate: isSel,
      };
      press.ns = press.s0;
      press.ne = press.e0;
      if (!isSel) press.timer = setTimeout(activate, LONG);
    };

    const move = (x, y, e) => {
      if (!press) return;
      press.lastX = x;
      press.lastY = y;
      if (!press.active) {
        const dx = Math.abs(x - press.x0);
        const dy = Math.abs(y - press.y0);
        const leftSwipe = x - press.x0 < -10 && dx > dy * 1.4 && !e.target?.closest?.('[data-handle]');
        if (press.immediate) {
          if (e.cancelable) e.preventDefault();
          if (leftSwipe) startSwipe();
          else if (dx > 4 || dy > 4) activate(); else return;
        } else if (leftSwipe) {
          startSwipe();
        } else {
          if (dx > 8 || dy > 8) { clearTimeout(press.timer); press = null; } // era rolagem
          return;
        }
      }
      if (e.cancelable) e.preventDefault();
      paint();
    };

    const restore = (p) => {
      if (p.bg) { p.bg.remove(); p.el.classList.remove('swiping'); }
      p.el.classList.remove('dragging', 'drag-move', 'drag-end', 'drag-start', 'tiny');
      p.el.style.transform = '';
      p.el.style.top = p.top0;
      p.el.style.height = p.h0;
      p.el.querySelector('.drag-time')?.remove();
      if (p.sub0 != null) { const sub = p.el.querySelector('.tl-b-s'); if (sub) sub.textContent = p.sub0; }
      if (p.subHtml0 != null) { const sub = p.el.querySelector('.tl-b-s'); if (sub) sub.innerHTML = p.subHtml0; }
      container.classList.remove('drag-mode');
      if (renderDeferred) { renderDeferred = false; update(); }
    };

    const end = async (e) => {
      if (!press) return;
      clearTimeout(press.timer);
      const p = press;
      press = null;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      if (!p.active) return; // foi só um toque: o clique abre a ficha
      if (e?.cancelable) e.preventDefault();
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 450);
      if (p.kind === 'swipe') {
        if (!p.armed) { p.el.style.transition = 'transform .2s'; restore(p); setTimeout(() => { p.el.style.transition = ''; }, 220); return; }
        p.el.style.transition = 'transform .18s ease-in, opacity .18s';
        p.el.style.transform = 'translateX(-115%)';
        p.el.style.opacity = '0';
        container.classList.remove('drag-mode');
        const occ = occByKey(state, p.key);
        setTimeout(async () => {
          try { if (occ) await swipeRemove(occ); } finally { renderDeferred = false; update(); }
        }, 170);
        return;
      }
      if (p.ns === p.s0 && p.ne === p.e0) { restore(p); coach(); return; }
      container.classList.remove('drag-mode');
      const occ = occByKey(state, p.key);
      if (!occ) { renderDeferred = false; update(); return; }
      let res = false;
      try {
        res = await moveWithConflicts(occ, p.ns, p.ne, { drag: true });
      } finally {
        renderDeferred = false;
        update();
      }
      if (res) announce(occ, res);
    };

    const cancel = () => {
      if (!press) return;
      clearTimeout(press.timer);
      const p = press;
      press = null;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      restore(p);
    };

    container.addEventListener('touchstart', (e) => {
      const el = e.target.closest('.tl-b');
      if (!el || e.touches.length > 1) { if (press && !press.active) cancel(); return; }
      begin(el, e.touches[0].clientX, e.touches[0].clientY, e.target);
    }, { passive: true });
    container.addEventListener('touchmove', (e) => {
      if (!press) return;
      move(e.touches[0].clientX, e.touches[0].clientY, e);
    }, { passive: false });
    container.addEventListener('touchend', end);
    container.addEventListener('touchcancel', cancel);
    container.addEventListener('contextmenu', (e) => { if (e.target.closest('.tl-b')) e.preventDefault(); });
    // mouse (para testar no computador)
    container.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || ('ontouchstart' in window && navigator.maxTouchPoints > 0)) return;
      const el = e.target.closest('.tl-b');
      if (!el) return;
      begin(el, e.clientX, e.clientY, e.target);
      const mm = (ev) => move(ev.clientX, ev.clientY, ev);
      const mu = (ev) => { window.removeEventListener('mousemove', mm); window.removeEventListener('mouseup', mu); end(ev); };
      window.addEventListener('mousemove', mm);
      window.addEventListener('mouseup', mu);
    });
  }

  /** depois de arrastar: sem aviso (há ↶ ↷); se o item ficou mais curto e abriu um espaço antes do próximo, mostra "Adiantar" nele */
  function announce(occ, res) {
    if (!(res.end < occ.end && res.start === occ.start && !res.leftover?.length)) { setGapHint(null); return; } // só quando terminou antes do previsto
    const g = findGap(res.end, { excludeKey: occ.key });
    const before = g && g.next.start - occ.end;
    if (g && g.from === res.end && g.gap > Math.max(0, before) + 4 * MIN) offerGapAfter(res.end, occ.key);
    else setGapHint(null);
  }

  /** nas primeiras vezes que um bloco é selecionado, explica o que dá para fazer */
  function coach() {
    try {
      const n = Number(localStorage.getItem('agentonator.dragTip') || 0);
      if (n >= 3) return;
      localStorage.setItem('agentonator.dragTip', String(n + 1));
    } catch { return; }
    toast('Arraste o bloco para mover · puxe as bolinhas para mudar início ou fim', { icon: 'grip', ms: 4200 });
  }

  /** aplica (ou remove) o destaque e as bolinhas do bloco selecionado */
  function syncSelection() {
    root.querySelectorAll('.tl-b.sel').forEach((b) => {
      if (b.dataset.key === selKey) return;
      b.classList.remove('sel');
      b.querySelectorAll('.tl-h').forEach((h) => h.remove());
    });
    if (!selKey) return;
    const el = [...root.querySelectorAll('.tl-b')].find((b) => b.dataset.key === selKey);
    if (!el) { selKey = null; return; }
    if (el.classList.contains('sel')) return;
    el.classList.add('sel');
    if (el.dataset.cs !== '1') el.insertAdjacentHTML('beforeend', '<span class="tl-h tl-h-s" data-handle="start" aria-label="Arrastar o início"></span>');
    if (el.dataset.ce !== '1') el.insertAdjacentHTML('beforeend', '<span class="tl-h tl-h-e" data-handle="end" aria-label="Arrastar o fim"></span>');
  }

  function deselect() {
    if (!selKey) return false;
    selKey = null;
    syncSelection();
    return true;
  }

  return {
    id: 'agenda',
    mount,
    update,
    tick,
    onShow,
    goToDate,
    get mode() { return mode; },
  };
}
