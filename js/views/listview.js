// Fábrica de abas no formato "título + busca + filtros + lista + botão +".
// Layout 2 (Prático): o mesmo conteúdo num cabeçalho de 2 linhas, mais baixo — título (com a contagem ao lado) e,
// à direita, sempre no mesmo lugar, 🔍 Buscar e ⚙ Ajustes; embaixo, a ordenação presa no começo e os filtros
// deslizando ao lado, com o "filtro de antes" (o último conjunto usado nesta lista) a um toque.
import { html, setHTML, $, ic } from '../ui.js';
import { viewHeader, searchBar, chipBar, setActiveChip, fab, facetBar, facetPass, facetTap, setFacetHTML, facetActive, sortButton, recallChip } from '../widgets.js';
import { handleRowAction } from '../rows.js';
import { sortOf, chooseSort, rememberFacets, lastFacets, facetsLabel } from '../facets.js';
import { isL2 } from '../layout.js';

/**
 * cfg: { id, title, placeholder, filters: () => [[v,label,count?]], initialFilter,
 *        addLabel?, onAdd?(), renderList(ctx) -> html, subtitle?(ctx) -> string,
 *        onClick?(target, event) -> bool, headerExtra?() -> html }
 * Filtros em menus (no lugar de `filters`): facets: [{ id, label, mode, options }], facetItems: () => itens
 * Ordenação: sorts: [[valor, rótulo, curto]] (a escolha fica guardada por aba)
 * ctx = { q, filter, sel, pass, sort, shown } — renderList pode preencher ctx.shown (quantos mostrou)
 * titleRow?(ctx, { count, sortBtn }) -> html: troca a linha do título (ex.: alternador "Locais | Eventos")
 * onShow?(el): chamado quando a aba aparece
 * Só no Layout 2 (opcional): l2Tools — html, ou (ctx) => html — com botões extras do cabeçalho, que ficam à
 *   esquerda da 🔍 (ex.: Categorias no To do e nas Notas); um botão do titleRow com o mesmo data-act some do título.
 *   Sem ele, os botões redondos (.icon-btn ou .l2-ic com data-act) que o titleRow desenhar vão para esse mesmo lugar
 *   (Categorias ganha o ícone de etiqueta). Os toques neles seguem para o onClick da tela, como hoje.
 *   No Layout 2 o titleRow recebe sortBtn vazio: a ordenação fica no começo da linha dos filtros.
 * O objeto devolvido tem openSearch(): no Layout 2, troca o título pelo campo de busca e abre o teclado (chame
 *   dentro do próprio toque, como a 🔍 da Agenda que abre os Afazeres já buscando).
 * Só no Layout 2 (opcional): l2Reveal(root, ctx) — onde a lista para depois de buscar, filtrar ou limpar (sem ele,
 *   o começo da lista fica logo abaixo do cabeçalho, se tinha subido além dele).
 */
export function createListView(cfg) {
  let root;
  let q = '';
  let filter = cfg.initialFilter;
  let sel = {};
  let fopen = null; // menu de filtro aberto
  const els = {};
  let l2 = false; // Layout 2 (decidido ao montar)
  let head = null;
  let input = null;
  const memKey = cfg.sortKey || cfg.id; // a lembrança do "filtro de antes" é por lista

  function mount(el) {
    root = el;
    l2 = isL2();
    setHTML(root, l2 ? markupL2() : html`
      <header class="vh">
        <div data-ref="title"></div>
        ${searchBar(cfg.placeholder)}
        <div class="fwrap" data-ref="chips"></div>
      </header>
      <div data-ref="extra"></div>
      <div class="list" data-ref="list"></div>
      ${cfg.onAdd ? fab(cfg.addLabel || 'Adicionar') : ''}`);
    for (const k of ['title', 'chips', 'list', 'extra']) els[k] = $(root, k);
    input = root.querySelector('input[name=q]');
    input.addEventListener('input', () => {
      q = input.value;
      input.closest('.search').classList.toggle('has', !!q);
      renderList();
      if (l2) revealL2();
    });
    root.addEventListener('click', async (e) => {
      if (l2 && clickL2(e)) return;
      if (cfg.facets) {
        const r = facetTap(e.target, cfg.facets, sel, fopen);
        if (r.handled) {
          sel = r.sel;
          fopen = r.open;
          if (l2 && r.changed) rememberFacets(memKey, sel, cfg.facets);
          renderChips();
          if (r.changed) { renderList(); if (l2) revealL2(); }
          return;
        }
      }
      const chip = e.target.closest('[data-chip]');
      if (chip) { filter = chip.dataset.chip; setActiveChip(root, filter); renderList(); chip.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }); return; }
      const t = e.target.closest('[data-act]');
      if (!t) { if (cfg.onClick) cfg.onClick(e.target, e); return; }
      if (t.dataset.act === 'clear-q') { input.value = ''; q = ''; input.closest('.search').classList.remove('has'); renderList(); return; }
      if (t.dataset.act === 'sort' && cfg.sorts) { if (await chooseSort(cfg.sortKey || cfg.id, cfg.sorts)) renderList(); return; }
      if (t.dataset.act === 'add' && cfg.onAdd) { cfg.onAdd(); return; }
      if (cfg.onClick && cfg.onClick(t, e)) return;
      await handleRowAction(t);
    });
    // menu de filtro aberto: tocar em qualquer lugar fora da aba (barra de abas, espaço vazio) também fecha
    document.addEventListener('click', (e) => {
      if (!fopen || root.contains(e.target)) return;
      fopen = null;
      renderChips();
    }, true);
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('input[name=q]')) e.target.blur();
    });
    if (l2) mountL2();
  }

  function ctx() {
    return {
      q, filter, sel,
      pass: cfg.facets ? facetPass(cfg.facets, sel) : () => true,
      sort: cfg.sorts ? sortOf(cfg.sortKey || cfg.id, cfg.sorts) : null,
      filtered: !!q || facetActive(sel),
      shown: null,
    };
  }

  function renderChips() {
    if (l2) { renderChipsL2(); return; }
    setFacetHTML(els.chips, cfg.facets ? facetBar(cfg.facets, sel, cfg.facetItems(), fopen) : chipBar(cfg.filters(), filter));
  }

  function renderList() {
    const c = ctx();
    setHTML(els.list, cfg.renderList(c));
    const count = cfg.subtitle ? cfg.subtitle(c) : '';
    if (l2) { renderTitleL2(c, count); return; }
    const sortBtn = cfg.sorts ? sortButton(cfg.sorts, c.sort) : '';
    setHTML(els.title, cfg.titleRow ? cfg.titleRow(c, { count, sortBtn })
      : viewHeader(cfg.title, { right: html`<span class="vh-count" data-ref="count">${count}</span>${sortBtn}` }));
  }

  function update() {
    if (!root) return;
    renderChips();
    if (cfg.headerExtra) setHTML(els.extra, cfg.headerExtra());
    renderList();
  }

  // ---------- Layout 2 ----------

  // Linha 1 (44px): título + contagem | [extras] 🔍 ⚙ — os botões ficam num nó fixo (o título é redesenhado a cada
  // tecla). Com a busca aberta, o campo (com "Cancelar") toma o lugar da linha 1. Linha 2 (34px): ⇅ ordem | filtros.
  function markupL2() {
    return html`
      <header class="vh l2-vh">
        <div class="l2-title" data-ref="title"></div>
        <div class="l2-tools"><span class="l2-xtools" data-ref="l2x"></span><button type="button" class="l2-ic" data-act="l2-search" aria-label="Buscar">${ic('search', 'i')}</button><button type="button" class="l2-ic" data-act="l2-settings" aria-label="Ajustes">${ic('gear', 'i')}</button></div>
        <div class="l2-srow">${searchBar(cfg.placeholder)}<button type="button" class="l2-cancel" data-act="l2-cancel">Cancelar</button></div>
        <div class="l2-row2 ${cfg.sorts ? 'has-sort' : ''}">${cfg.sorts ? html`<div class="l2-sort" data-ref="l2sort"></div>` : ''}<div class="fwrap" data-ref="chips"></div></div>
      </header>
      <div data-ref="extra"></div>
      <div class="list" data-ref="list"></div>
      ${cfg.onAdd ? fab(cfg.addLabel || 'Adicionar') : ''}`;
  }

  function mountL2() {
    head = root.querySelector('.l2-vh');
    els.sort = $(root, 'l2sort');
    els.xtools = $(root, 'l2x');
    // sem nada digitado, fechar o teclado devolve o título (com algo digitado, o campo continua à vista)
    input.addEventListener('blur', () => setTimeout(() => {
      if (document.activeElement !== input && !input.value) head.classList.remove('l2-searching');
    }, 250));
    // o título nunca é cortado: se não couber (tela estreita), a letra diminui só o necessário
    const RO = window.ResizeObserver;
    if (RO) new RO(() => fitTitle()).observe(els.title);
  }

  /** toques só do Layout 2; devolve true se tratou */
  function clickL2(e) {
    const act = e.target.closest('[data-act]')?.dataset.act;
    switch (act) {
      case 'l2-search': openSearch(); return true;
      case 'l2-cancel': closeSearch(); return true;
      case 'clear-q': clearQuery(); input.focus({ preventScroll: true }); return true; // ✕: limpa e continua buscando
      case 'l2-recall': {
        const back = cfg.facets ? lastFacets(memKey, cfg.facets) : null;
        fopen = null;
        if (back) sel = back;
        renderChips();
        if (back) { renderList(); revealL2(); }
        return true;
      }
      default: return false;
    }
  }

  function clearQuery() {
    if (!input.value && !q) return;
    input.value = '';
    q = '';
    input.closest('.search').classList.remove('has');
    renderList();
    revealL2();
  }

  /**
   * Depois de buscar, filtrar ou limpar (Cancelar, ✕, Limpar): o resultado aparece logo abaixo do cabeçalho. A lista
   * podia ter ficado rolada lá embaixo, onde não sobrou nada, e a tela parecia vazia. A tela pode fazer do jeito
   * dela com cfg.l2Reveal(root, ctx) (Afazeres: perto de agora).
   */
  function revealL2() {
    if (!l2 || !root) return;
    if (cfg.l2Reveal) { cfg.l2Reveal(root, ctx()); return; }
    const scroller = root.closest('.view') || root;
    const d = els.list.getBoundingClientRect().top - head.getBoundingClientRect().bottom;
    if (d < 0) scroller.scrollTop = Math.max(0, scroller.scrollTop + d);
  }

  /** 🔍: o campo de busca toma o lugar do título e o teclado abre no mesmo toque */
  function openSearch() {
    if (!root) return;
    if (!l2) { input.focus(); return; }
    if (fopen) { fopen = null; renderChips(); }
    head.classList.add('l2-searching');
    input.focus({ preventScroll: true });
  }

  /** "Cancelar": limpa a busca e devolve o título */
  function closeSearch() {
    if (fopen) { fopen = null; renderChips(); }
    clearQuery();
    head.classList.remove('l2-searching');
    input.blur();
  }

  function renderChipsL2() {
    const sections = cfg.facets;
    if (!sections) { setFacetHTML(els.chips, chipBar(cfg.filters(), filter)); return; }
    const back = facetActive(sel) ? null : lastFacets(memKey, sections);
    const lead = back ? recallChip(facetsLabel(sections, back)) : '';
    setFacetHTML(els.chips, facetBar(sections, sel, cfg.facetItems(), fopen, { lead }));
  }

  function renderTitleL2(c, count) {
    // sem nada para contar, a contagem não aparece ("0 registros")
    const n = !c.filtered && /^0(\s|$)/.test(String(count)) ? '' : count;
    setHTML(els.title, cfg.titleRow ? cfg.titleRow(c, { count: n, sortBtn: '' })
      : html`<div class="vh-row"><h1>${cfg.title}</h1>${n ? html`<span class="vh-count" data-ref="count">${n}</span>` : ''}</div>`);
    if (els.sort) setHTML(els.sort, sortButton(cfg.sorts, c.sort));
    syncTools(c);
    fitTitle();
  }

  /** botões extras do cabeçalho (ex.: Categorias): à esquerda da 🔍, no nó fixo da linha 1 */
  function syncTools(c) {
    const box = els.xtools;
    if (cfg.l2Tools) {
      setHTML(box, typeof cfg.l2Tools === 'function' ? cfg.l2Tools(c) : cfg.l2Tools);
      // o mesmo botão desenhado também pelo titleRow (o do Layout 1) não aparece duas vezes
      const acts = new Set([...box.querySelectorAll('[data-act]')].map((b) => b.dataset.act));
      for (const b of els.title.querySelectorAll('[data-act]')) if (acts.has(b.dataset.act)) b.remove();
      return;
    }
    const lifted = [...els.title.querySelectorAll(':is(.icon-btn, .l2-ic)[data-act]')];
    for (const b of lifted) {
      b.classList.remove('icon-btn');
      b.classList.add('l2-ic');
      if (b.dataset.act === 'cats') setHTML(b, ic('tag', 'i')); // etiqueta: não se confunde com ⚙ Ajustes
    }
    box.replaceChildren(...lifted);
  }

  /** se o título não couber inteiro (320 pt com 3 botões), diminui a letra só o necessário — nunca corta */
  function fitTitle() {
    const h1 = els.title.querySelector('h1');
    const w = els.title.clientWidth;
    if (!h1 || !w) return;
    h1.style.fontSize = '';
    const need = h1.scrollWidth;
    if (need <= w) return;
    const size = parseFloat(getComputedStyle(h1).fontSize) || 26;
    h1.style.fontSize = `${Math.max(16, Math.floor(size * (w / need) * 10) / 10)}px`;
  }

  return {
    id: cfg.id, mount, update,
    onShow() { if (cfg.onShow && root) cfg.onShow(root); },
    setFilter(f) { filter = f; if (root) update(); },
    openSearch,
  };
}
