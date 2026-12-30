// Layout 2 — Prático, frente B (iPhone emulado, toques simulados): listas, cabeçalhos e visual.
//  1) cabeçalho de 2 linhas (~96px, era 151–179) em Explorar, Compromissos, Histórico, To do, Notas e Afazeres:
//     título 26px + contagem; 🔍 e ⚙ sempre no mesmo canto; Categorias (etiqueta) à esquerda da 🔍 no To do e nas
//     Notas; a ordenação presa no começo da 2ª linha; em 320, 375 e 393 pt nada cortado (a contagem some antes);
//  2) 🔍: o campo toma o lugar do título com o foco no mesmo toque, filtra enquanto digita, fica à vista ao rolar e
//     ao fechar o teclado, ✕ limpa, Cancelar devolve o título; ⚙ abre os Ajustes de qualquer lista;
//  3) filtro de antes: 1 toque religa o último conjunto (por lista, só neste aparelho, fora dos dados); opção
//     apagada é ignorada; a lista abre sem filtro;
//  4) visual: pílula da aba, filtro ligado roxo, atalho lilás, cantos de 14px, bolinha de categoria, sem › em
//     Compromissos, nada anima com "Reduzir movimento";
//  5) ↶: as marcações das linhas continuam passando pelo store (o ↶ da Agenda desfaz); nada do cabeçalho grava dados.
// Uso: python3 -m http.server 8842  (na raiz do projeto)  e depois:  APP_URL=http://localhost:8842/ node tests/l2-lists.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-l2-lists-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }
const TAG_PATH = 'M3 12.6V4.5'; // começo do desenho do ícone "tag" (etiqueta)
const SLIDERS_PATH = 'M4 21v-7'; // começo do desenho do ícone "sliders" (controles deslizantes)

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const dev = devices['iPhone 15'];
  const ctx = await browser.newContext({ ...dev, deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `l2B-${n}.png`) });
  const sheet = () => page.locator('.sheet-wrap.open').last();
  const S = (fn, arg) => page.evaluate(async ([src, a]) => { const { state } = await import('./js/store.js'); return (0, eval)(src)(state, a); }, [fn.toString(), arg]);
  const W = () => page.evaluate(() => innerWidth);
  const setW = async (w) => { await page.setViewportSize({ width: w, height: dev.viewport.height }); await wait(250); };

  const url = new URL(APP_URL); url.searchParams.set('layout', '2');
  await page.goto(url.toString(), { waitUntil: 'networkidle' });
  await wait(500);
  // dados de exemplo (como nos outros testes): regiões, locais, eventos, rotina, histórico, tarefas e notas
  await page.evaluate(async () => {
    const s = await import('./js/store.js'); const t = await import('./js/time.js');
    await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
    const T = t.startOfDay(Date.now()); const at = (d, h, m = 0) => t.addDays(T, d) + (h * 60 + m) * 60000; const dk = (d) => t.dateKey(t.addDays(T, d));
    const zs = await s.saveRegion({ name: 'Zona Sul', kind: 'region' });
    const ft = await s.saveRegion({ name: 'Floresta da Tijuca', kind: 'region' });
    await s.saveRegion({ name: 'Leblon', kind: 'sub', regionIds: [zs.id] });
    const P = (o) => s.savePlace(o);
    const pq = await P({ name: 'Ilha de Paquetá', category: 'aventura', liked: true, isDate: true });
    const bar = await P({ name: 'Bar Astor', category: 'bares', favorite: true, liked: true, regionId: zs.id });
    const mus = await P({ name: 'Museu do Amanhã', category: 'cultura', disliked: true });
    await P({ name: 'Pedra da Gávea', category: 'aventura', isDate: true, regionId: ft.id });
    await P({ name: 'Theatro Municipal', category: 'cultura' });
    await P({ name: 'Arpoador', category: 'aventura', regionId: zs.id, isDate: true });
    await P({ name: 'Feira da Glória', category: 'outros' });
    await s.saveVisit({ placeId: pq.id, start: at(-34, 9), end: at(-34, 16) });
    await s.saveVisit({ placeId: bar.id, start: at(-2, 20), end: at(-2, 23) });
    await s.saveVisit({ placeId: mus.id, start: at(1, 14), end: at(1, 16) });
    await s.saveEvent({ name: 'Show no Circo Voador', placeId: bar.id, start: at(2, 21), end: at(2, 23, 30), favorite: true });
    await s.saveEvent({ name: 'Feira de vinil', placeId: bar.id, start: null, end: null });
    await s.saveEvent({ name: 'Peça: O Avarento', placeId: mus.id, start: at(-3, 20), end: at(-3, 22) });
    await s.saveCommitment({ name: 'Dormir', kind: 'daily', slots: [{ id: 'a', startMin: 23 * 60 + 30, endMin: 7 * 60 }], startDate: dk(-20) });
    await s.saveCommitment({ name: 'Trabalho', kind: 'weekly', resumo: true, slots: [{ id: 'w', days: [1, 2, 3, 4, 5], startMin: 13 * 60, endMin: 18 * 60 }], startDate: dk(-20) });
    await s.saveCommitment({ name: 'Terapia', kind: 'weekly', slots: [{ id: 't', days: [2], startMin: 19 * 60, endMin: 20 * 60 }], startDate: dk(-20) });
    await s.saveItem({ title: 'Almoço com a Ana', start: at(0, 12), end: at(0, 13) });
    const cl = await s.saveCat({ scope: 'task', name: 'Livros' });
    const cc = await s.saveCat({ scope: 'task', name: 'Compras' });
    await s.saveTask({ title: 'Ler O Mestre e Margarida', catId: cl.id, due: dk(5), favorite: true });
    await s.saveTask({ title: 'Óculos de grau', catId: cc.id, due: dk(1) });
    const cn = await s.saveCat({ scope: 'note', name: 'Filosofia' });
    await s.saveCat({ scope: 'note', name: 'Vida pessoal' });
    await s.saveNote({ title: 'Camus', body: 'O mito de Sísifo: é preciso imaginar Sísifo feliz.', catId: cn.id });
  });
  await page.reload({ waitUntil: 'networkidle' });
  await wait(700);
  assert(await page.evaluate(() => document.documentElement.dataset.layout) === '2', 'abre no Layout 2 (?layout=2)');

  const tab = async (id) => {
    await page.evaluate((id) => document.querySelector(`.tabbar .tab[data-tab=${id}]`)?.scrollIntoView({ inline: 'nearest' }), id);
    await page.click(`.tab[data-tab=${id}]`); await wait(450);
  };
  const toAfazeres = async () => {
    await tab('agenda');
    if (await page.locator('.ag-head [data-mode=todos]').isVisible()) { await page.locator('.ag-head [data-mode=todos]').click(); await wait(450); }
  };
  const toDia = async () => { if (await page.locator('.ag-todos [data-mode=day]').isVisible()) { await page.locator('.ag-todos [data-mode=day]').click(); await wait(350); } };
  const side = async (s) => { await tab('explore'); await page.click(`[data-act=side][data-side=${s}]:visible`); await wait(300); };
  // as telas feitas com createListView: [nome, como abrir, raiz da lista]
  const SCREENS = [
    ['afazeres', toAfazeres, '.ag-todos'],
    ['locais', () => side('places'), '[data-pane=places]'],
    ['eventos', () => side('events'), '[data-pane=events]'],
    ['compromissos', () => tab('commitments'), '[data-view=commitments]'],
    ['historico', () => tab('history'), '[data-view=history]'],
    ['todo', () => tab('tasks'), '[data-view=tasks]'],
    ['notas', () => tab('notes'), '[data-view=notes]'],
  ];
  /** medidas do cabeçalho de uma lista: o que está visível, onde e se algo foi cortado ou se sobrepõe */
  const headInfo = (sel) => page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const head = root.querySelector(':scope > header.vh');
    const r = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height }; };
    const box = head.querySelector('.l2-title');
    const tb = r(box);
    const inBox = (el) => { if (!el) return false; const b = r(el); return b.w > 0 && b.t >= tb.t - 0.5 && b.b <= tb.b + 0.5 && b.l >= tb.l - 0.5 && b.r <= tb.r + 0.5; };
    const h1 = box.querySelector('h1');
    const count = box.querySelector('.vh-count');
    const seg = box.querySelector('.seg, .seg2');
    const gear = head.querySelector('[data-act=l2-settings]');
    const search = head.querySelector('[data-act=l2-search]');
    const cats = head.querySelector('.l2-tools [data-act=cats]');
    const sort = head.querySelector('.l2-sort .sort-btn');
    const row2 = head.querySelector('.l2-row2');
    // o primeiro filtro À VISTA (o "Para já" do To do fica escondido quando não há nada vencendo)
    const firstFilter = [...head.querySelectorAll('.l2-row2 .fdrops > *, .l2-row2 .chips > *')].find((e) => e.getClientRects().length) || null;
    return {
      head: r(head).h, title: tb, row2: r(row2).h,
      h1: h1 ? { text: h1.textContent, visible: inBox(h1), whole: h1.scrollWidth <= h1.clientWidth + 1, font: parseFloat(getComputedStyle(h1).fontSize), right: r(h1).r } : null,
      count: count && count.textContent ? { text: count.textContent, visible: inBox(count) } : null,
      seg: seg ? { visible: inBox(seg), clipped: [...seg.querySelectorAll('button')].some((b) => b.scrollWidth > b.clientWidth + 1) } : null,
      gear: gear ? r(gear) : null, search: search ? r(search) : null, cats: cats ? r(cats) : null,
      catsIcon: cats ? cats.innerHTML : '', anySliders: head.innerHTML.includes('M4 21v-7'),
      sort: sort ? r(sort) : null, firstFilter: firstFilter ? r(firstFilter) : null,
    };
  }, sel);

  // ---------- 1) cabeçalho de 2 linhas, nas 3 larguras ----------
  console.log('Cabeçalho de 2 linhas (320, 375 e 393 pt)');
  for (const w of [393, 375, 320]) {
    await setW(w);
    for (const [name, open, sel] of SCREENS) {
      await open();
      const h = await headInfo(sel);
      const vw = await W();
      const where = `${name} @${w}`;
      assert(h.head >= 88 && h.head <= 100 && h.row2 === 34, `${where}: cabeçalho de ${Math.round(h.head)}px (2 linhas: 44 + 34)`);
      assert(h.gear && Math.abs(h.gear.r - (vw - 16)) <= 1 && h.gear.w === 34 && h.gear.h === 34, `${where}: ⚙ redondo de 34px no canto direito`);
      assert(h.search && Math.abs(h.search.r - (h.gear.l - 8)) <= 1 && h.search.w === 34, `${where}: 🔍 logo à esquerda do ⚙`);
      assert(h.title.r <= (h.cats || h.search).l - 7, `${where}: o título não encosta nos botões`);
      if (h.h1 && name !== 'afazeres') assert(h.h1.visible && h.h1.whole && h.h1.font >= 20, `${where}: título "${h.h1.text}" inteiro (${h.h1.font}px)`);
      if (name === 'afazeres') {
        assert(h.seg && h.seg.visible && !h.seg.clipped, `${where}: Dia | Afazeres inteiro`);
        assert(h.h1.visible ? h.h1.whole && h.h1.right <= h.title.r : w <= 360, `${where}: "Afazeres" ${h.h1.visible ? 'inteiro, ao lado do Dia | Afazeres' : 'some e o Dia | Afazeres faz o papel do título'}`);
      }
      if (name === 'locais' || name === 'eventos') assert(h.seg && h.seg.visible && !h.seg.clipped, `${where}: Locais | Eventos é o título, inteiro`);
      if (h.count) assert(h.count.visible || (h.h1 && h.h1.visible), `${where}: contagem "${h.count.text}" ${h.count.visible ? 'ao lado do título, sem encostar' : 'some antes do título'}`);
      if (name === 'todo') assert(h.count && h.count.visible, `${where}: To do mostra "${h.count && h.count.text}" ao lado do título`);
      if (name === 'todo' || name === 'notas') {
        assert(h.cats && Math.abs(h.cats.r - (h.search.l - 8)) <= 1 && h.catsIcon.includes(TAG_PATH), `${where}: Categorias (ícone de etiqueta) à esquerda da 🔍`);
        assert(!h.anySliders, `${where}: o ícone de controles deslizantes não aparece`);
      } else assert(!h.cats, `${where}: sem botão de Categorias`);
      if (name === 'compromissos') assert(!h.sort && h.firstFilter && Math.abs(h.firstFilter.l - 16) <= 1, `${where}: Todos / Diários… no começo da 2ª linha (sem ordenação)`);
      else assert(h.sort && Math.abs(h.sort.l - 16) <= 1 && h.firstFilter.l >= h.sort.r + 12, `${where}: ⇅ ordenação no começo da 2ª linha, com o tracinho antes dos filtros`);
      if (w !== 393 || ['locais', 'todo', 'afazeres'].includes(name)) await shot(`1-${name}-${w}`);
    }
  }
  await setW(393);
  // contagem pequena ao lado do título, e sem nada para contar ela não aparece
  await tab('tasks');
  const todoCount = await page.locator('[data-view=tasks] .l2-title .vh-count').innerText();
  const fs1 = await page.locator('[data-view=tasks] .l2-title h1').evaluate((e) => getComputedStyle(e).fontSize);
  assert(todoCount === '2 pendentes' && fs1 === '26px', `To do: título de 26px com "2 pendentes" ao lado`);
  // a ordenação fica presa enquanto os filtros deslizam
  const sortX0 = (await page.locator('[data-view=tasks] .l2-sort .sort-btn').boundingBox()).x;
  await page.locator('[data-view=tasks] .l2-row2 .fdrops').evaluate((e) => { e.scrollLeft = 200; });
  await wait(100);
  const sortX1 = (await page.locator('[data-view=tasks] .l2-sort .sort-btn').boundingBox()).x;
  const scrolled = await page.locator('[data-view=tasks] .l2-row2 .fdrops').evaluate((e) => e.scrollLeft);
  assert(sortX0 === sortX1 && scrolled > 0, 'os filtros deslizam para o lado e a ordenação fica presa no começo');
  await page.locator('[data-view=tasks] .l2-row2 .fdrops').evaluate((e) => { e.scrollLeft = 0; });
  const tdFacets = await page.locator('[data-view=tasks] .l2-row2 .fdrop').evaluateAll((bs) => bs.map((b) => b.dataset.fdrop));
  assert(['status', 'fav', 'due'].every((id, i, a) => tdFacets.includes(id) && (!i || tdFacets.indexOf(id) > tdFacets.indexOf(a[i - 1]))), `To do: os mesmos filtros de hoje, na mesma ordem (${tdFacets.join(', ')})`);
  const plFacets = await page.evaluate(() => [...document.querySelectorAll('[data-pane=places] .l2-row2 .fdrop')].map((b) => b.dataset.fdrop));
  assert(J(plFacets) === J(['visit', 'mark', 'cat', 'region', 'sub']), `Locais: Status, Avaliação, Categoria, Região, Sub-região (${plFacets.join(', ')})`);

  // ---------- 2) 🔍 Buscar e ⚙ Ajustes ----------
  console.log('🔍 Buscar');
  await side('places');
  const PL = page.locator('[data-pane=places]');
  const placeRows = () => PL.locator('.list .row .row-title').allInnerTexts();
  const allPlaces = (await placeRows()).length;
  assert(!(await PL.locator('input[name=q]').isVisible()), 'sem tocar na 🔍, o campo de busca não ocupa espaço');
  await PL.locator('[data-act=l2-search]').click();
  assert(await page.evaluate(() => document.activeElement?.name === 'q' && !!document.activeElement.closest('[data-pane=places]')), 'um toque na 🔍: o campo já fica com o foco (o teclado abre no mesmo toque)');
  const sr = await PL.locator('.l2-srow .search').boundingBox();
  const cancel = await PL.locator('[data-act=l2-cancel]').boundingBox();
  assert(Math.round(sr.height) === 38 && !(await PL.locator('.l2-title').isVisible()) && cancel.x > sr.x + sr.width && cancel.x + cancel.width <= 393 - 15, 'o campo (38px) toma o lugar da linha do título, com "Cancelar" à direita');
  assert(Math.round((await PL.locator('header.vh').boundingBox()).height) === Math.round((await headInfo('[data-pane=places]')).head), 'a altura do cabeçalho não muda com a busca aberta');
  await page.keyboard.type('pedra');
  await wait(250);
  assert(J(await placeRows()) === J(['Pedra da Gávea']), 'a lista filtra enquanto digita');
  await shot('2-busca');
  await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace');
  await page.keyboard.type('zona sul'); await wait(250);
  assert(J((await placeRows()).sort()) === J(['Arpoador', 'Bar Astor']), 'busca nos mesmos campos de hoje (a região também)');
  await page.keyboard.press('Enter'); // "Buscar" do teclado: o teclado fecha
  await wait(450);
  assert(await PL.locator('.l2-srow').isVisible() && (await PL.locator('input[name=q]').inputValue()) === 'zona sul', 'com algo digitado, fechar o teclado deixa o campo à vista');
  assert(await PL.locator('.search .clear').isVisible(), 'com algo digitado, aparece o ✕ para limpar');
  await PL.locator('.search .clear').click(); await wait(250);
  assert((await PL.locator('input[name=q]').inputValue()) === '' && (await placeRows()).length === allPlaces && await PL.locator('.l2-srow').isVisible(), '✕ limpa a busca (e o campo continua aberto para digitar de novo)');
  await page.keyboard.type('museu'); await wait(250);
  assert(J(await placeRows()) === J(['Museu do Amanhã']), 'digitando de novo depois do ✕');
  await page.evaluate(() => { const v = document.querySelector('[data-view=explore]'); v.scrollTop = v.scrollHeight; });
  await wait(250);
  const qBox = await PL.locator('input[name=q]').boundingBox();
  assert(qBox && qBox.y >= 0 && qBox.y + qBox.height <= 100, 'ao rolar, o campo com a busca continua à vista no topo');
  await PL.locator('[data-act=l2-cancel]').click(); await wait(300);
  assert((await PL.locator('input[name=q]').inputValue()) === '' && await PL.locator('.l2-title').isVisible() && !(await PL.locator('.l2-srow').isVisible()) && (await placeRows()).length === allPlaces, '"Cancelar" limpa e devolve o título');
  // sem nada digitado, fechar o teclado devolve o título
  await PL.locator('[data-act=l2-search]').click(); await wait(100);
  await page.evaluate(() => document.activeElement?.blur());
  await wait(450);
  assert(await PL.locator('.l2-title').isVisible() && !(await PL.locator('.l2-srow').isVisible()), 'sem nada digitado, fechar o teclado devolve o título');
  // 🔍 com um menu de filtro aberto: fecha o menu e abre a busca no mesmo toque
  await PL.locator('[data-fdrop=visit]').click(); await wait(200);
  await PL.locator('[data-act=l2-search]').click(); await wait(150);
  assert(await PL.locator('.fmenu').count() === 0 && await page.evaluate(() => document.activeElement?.name === 'q'), '🔍 com um menu de filtro aberto: o menu fecha e a busca abre');
  await PL.locator('[data-act=l2-cancel]').click(); await wait(300);
  // em outra lista: To do busca nas tarefas e nas observações, como hoje
  await tab('tasks');
  await page.locator('[data-view=tasks] [data-act=l2-search]').click();
  await page.keyboard.type('óculos'); await wait(250);
  assert(J(await page.locator('[data-view=tasks] .trow .row-title').allInnerTexts()) === J(['Óculos de grau']), 'To do: a 🔍 filtra as tarefas');
  await page.locator('[data-view=tasks] [data-act=l2-cancel]').click(); await wait(300);
  // a busca de Afazeres pode ser aberta por fora (a 🔍 da Agenda, frente A): openSearch() no objeto da lista
  const hook = await page.evaluate(async () => {
    const { createListView } = await import('./js/views/listview.js');
    const { html } = await import('./js/ui.js');
    const host = document.createElement('section'); host.className = 'view'; host.style.cssText = 'position:fixed;inset:0;z-index:999';
    document.getElementById('views').appendChild(host);
    const v = createListView({
      id: 'l2-test', title: 'Teste', placeholder: 'Buscar', filters: () => [['all', 'Todos', 1]], initialFilter: 'all',
      sorts: [['a', 'Ordem A', 'A'], ['b', 'Ordem B', 'B']],
      subtitle: () => '1 item', renderList: () => '<div class="group"></div>',
      titleRow: (c, { count, sortBtn }) => html`<div class="vh-row"><h1>Teste</h1><div class="vh-right"><span class="vh-count">${count}</span>${sortBtn}<button type="button" class="icon-btn" data-act="cats" aria-label="Categorias">x</button></div></div>`,
      l2Tools: () => html`<button type="button" class="l2-ic" data-act="cats" aria-label="Categorias">c</button>`,
    });
    v.mount(host); v.update();
    const out = { cats: host.querySelectorAll('[data-act=cats]').length, inTools: !!host.querySelector('.l2-xtools [data-act=cats]'), sortGiven: host.querySelector('.l2-title .sort-btn') != null, sortRow: host.querySelector('.l2-sort .sort-btn')?.textContent };
    v.openSearch();
    out.searching = host.querySelector('.l2-vh').classList.contains('l2-searching') && document.activeElement === host.querySelector('input[name=q]');
    host.remove();
    // sem nada para contar, a contagem não aparece (título padrão, sem titleRow)
    const host2 = document.createElement('section'); host2.className = 'view'; document.getElementById('views').appendChild(host2);
    const v2 = createListView({ id: 'l2-test2', title: 'Registros', placeholder: 'Buscar', filters: () => [['all', 'Todos', 0]], initialFilter: 'all', subtitle: () => '0 registros', renderList: () => '' });
    v2.mount(host2); v2.update();
    out.zeroCount = host2.querySelectorAll('.vh-count').length;
    out.zeroTitle = host2.querySelector('.l2-title h1')?.textContent;
    host2.remove();
    return out;
  });
  assert(hook.cats === 1 && hook.inTools, 'cfg.l2Tools: o botão vai para o lado da 🔍 e o igual do título some (sem duplicar)');
  assert(!hook.sortGiven && hook.sortRow === 'A', 'o titleRow recebe sortBtn vazio: a ordenação fica presa no começo da linha dos filtros');
  assert(hook.zeroCount === 0 && hook.zeroTitle === 'Registros', 'sem nada para contar ("0 registros"), a contagem não aparece');
  assert(hook.searching, 'openSearch(): abre a busca com o foco no campo (para a 🔍 da Agenda abrir os Afazeres buscando)');

  console.log('⚙ Ajustes em todas as listas');
  for (const [name, open, sel] of SCREENS) {
    await open();
    await page.locator(`${sel} > header [data-act=l2-settings]`).click(); await wait(600);
    const ok = await page.locator('.sheet-wrap.open .settings-sheet').count();
    const title = ok ? await sheet().locator('.sheet-head').innerText() : '';
    assert(ok === 1 && /Ajustes/.test(title), `${name}: o ⚙ abre os Ajustes de sempre`);
    if (name === 'todo') await shot('2-ajustes-do-todo');
    await sheet().locator('[data-sheet=left]').click(); await wait(500);
  }
  for (const [name, scope] of [['tasks', 'To do'], ['notes', 'Notas']]) {
    await tab(name);
    await page.locator(`[data-view=${name}] .l2-tools [data-act=cats]`).click(); await wait(600);
    assert(await page.locator('.sheet-wrap.open .cats-sheet').count() === 1, `${scope}: o botão de etiqueta abre as Categorias (como o de antes)`);
    await sheet().locator('[data-sheet=left]').click(); await wait(500);
  }
  await toAfazeres(); await toDia();

  // ---------- 3) filtro de antes ----------
  console.log('Filtro de antes');
  const pillMenu = async (scope, fdrop, chips) => {
    await scope.locator(`[data-fdrop=${fdrop}]`).click(); await wait(200);
    for (const c of chips) { await scope.locator(`.fmenu [data-chip="${c}"]`).click(); await wait(150); }
    await scope.locator('[data-fclose]').click(); await wait(200);
  };
  const recall = (scope) => scope.locator('.l2-row2 .l2-recall');
  const lastMem = () => page.evaluate(() => JSON.parse(localStorage.getItem('agentonator.l2.lastFilters') || '{}'));
  await side('places');
  assert(await recall(PL).count() === 0, 'nunca usou filtro nesta lista: o botão não aparece');
  const pillsBefore = await PL.locator('.l2-row2 .fdrop').allInnerTexts();
  await pillMenu(PL, 'visit', ['todo']);
  await pillMenu(PL, 'cat', ['aventura']);
  const onCount = await PL.locator('.fdrop.on').count();
  assert(onCount === 2 && await PL.locator('.l2-row2 .fdrops > :first-child').getAttribute('data-act') === 'clear-facets', 'com filtro ligado, o primeiro botão é o "Limpar" de sempre');
  const filteredNames = (await placeRows()).sort();
  await shot('3-filtrado');
  await PL.locator('[data-act=clear-facets]').click(); await wait(300);
  const rc = recall(PL);
  assert(await rc.count() === 1 && (await rc.innerText()).trim() === 'Não visitados · Aventura', `sem filtro ligado: "🕘 Não visitados · Aventura" no começo da linha (${J(await rc.innerText())})`);
  assert(await PL.locator('.l2-row2 .fdrops > :first-child').evaluate((e) => e.classList.contains('l2-recall')), 'logo depois da ordenação, antes dos menus');
  const rb = await rc.boundingBox(); const pb = await PL.locator('.l2-row2 .fdrop').first().boundingBox();
  assert(Math.round(rb.height) === 32 && Math.abs(rb.y - pb.y) <= 1 && (await headInfo('[data-pane=places]')).head <= 100, 'o botão tem 32px e fica na mesma fileira (nenhuma linha nova)');
  assert(await rc.locator('svg').count() === 1, 'com um reloginho');
  assert(J(await PL.locator('.l2-row2 .fdrop').allInnerTexts()) === J(pillsBefore), 'os menus de filtro continuam os mesmos');
  await shot('3-filtro-de-antes');
  const mem = await lastMem();
  assert(J(mem.places) === J({ visit: ['todo'], cat: ['aventura'] }), 'a lembrança fica no localStorage deste aparelho, por lista');
  const inData = await page.evaluate(async () => {
    const s = await import('./js/store.js');
    const dump = JSON.stringify(await s.exportData());
    return dump.includes('lastFilters') || (localStorage.getItem('agentonator.mirror.v1') || '').includes('lastFilters') || JSON.stringify(s.state.settings).includes('l2');
  });
  assert(!inData, 'fora dos seus dados: não vai para o backup, nem para a cópia de segurança, nem para os Ajustes');
  const canUndo0 = await page.evaluate(async () => (await import('./js/store.js')).canUndo());
  await rc.click(); await wait(300);
  assert(await PL.locator('.fdrop.on').count() === 2 && J((await placeRows()).sort()) === J(filteredNames), 'um toque liga tudo de novo de uma vez');
  assert(await page.evaluate(async () => (await import('./js/store.js')).canUndo()) === canUndo0, 'religar filtros não grava nada (não é um passo do ↶)');
  await PL.locator('[data-act=clear-facets]').click(); await wait(250);
  // ao reabrir o app: a lista abre sem filtro, com o botão pronto
  await page.reload({ waitUntil: 'networkidle' }); await wait(700);
  await side('places');
  assert(await PL.locator('.fdrop.on').count() === 0 && (await placeRows()).length === allPlaces, 'ao reabrir o app, a lista abre sem filtro (como hoje)');
  assert((await recall(PL).innerText()).trim() === 'Não visitados · Aventura', 'e o filtro de antes continua a um toque');
  // cada lista com a sua lembrança: Eventos ainda não tem
  await side('events');
  const EV = page.locator('[data-pane=events]');
  assert(await recall(EV).count() === 0, 'Eventos tem a sua própria lembrança (ainda nenhuma)');
  await pillMenu(EV, 'visit', ['visited']);
  await EV.locator('[data-act=clear-facets]').click(); await wait(250);
  assert((await recall(EV).innerText()).trim() === 'Visitados', 'Eventos: "🕘 Visitados"');
  await side('places');
  assert((await recall(PL).innerText()).trim() === 'Não visitados · Aventura', 'Locais continua com a dele');
  // 3 ou mais escolhas: "Date + 2" (na ordem dos menus)
  const zsId = await S((st) => st.regions.find((r) => r.name === 'Zona Sul').id);
  await pillMenu(PL, 'mark', ['date']);
  await pillMenu(PL, 'cat', ['aventura']);
  await pillMenu(PL, 'region', [zsId]);
  assert(J(await placeRows()) === J(['Arpoador']), 'três filtros ligados');
  await PL.locator('[data-act=clear-facets]').click(); await wait(250);
  assert((await recall(PL).innerText()).trim() === 'Date + 2', 'com 3 ou mais escolhas: "🕘 Date + 2"');
  // opção que não existe mais (região apagada) é ignorada; se não sobrar nada, o botão não aparece
  await page.evaluate(async (id) => { const s = await import('./js/store.js'); await s.deleteRegion(id); }, zsId);
  await wait(400);
  assert((await recall(PL).innerText()).trim() === 'Date · Aventura', 'região apagada: some do filtro de antes (fica "Date · Aventura")');
  const ftId = await S((st) => st.regions.find((r) => r.name === 'Floresta da Tijuca').id);
  await pillMenu(PL, 'region', [ftId]);
  await PL.locator('[data-act=clear-facets]').click(); await wait(250);
  assert((await recall(PL).innerText()).trim() === 'Floresta da Tijuca', 'só uma região: "🕘 Floresta da Tijuca"');
  await page.evaluate(async (id) => { const s = await import('./js/store.js'); await s.deleteRegion(id); }, ftId);
  await wait(400);
  assert(await recall(PL).count() === 0, 'região apagada e nada mais: o botão não aparece');
  // Histórico, To do, Notas e Afazeres também lembram (cada um o seu)
  await tab('history');
  const HI = page.locator('[data-view=history]');
  await pillMenu(HI, 'kind', ['event']);
  await HI.locator('[data-act=clear-facets]').click(); await wait(250);
  assert((await recall(HI).innerText()).trim() === 'Eventos', 'Histórico: "🕘 Eventos"');
  await recall(HI).click(); await wait(250);
  assert(J(await HI.locator('.hrow .row-title').allInnerTexts()) === J(['Peça: O Avarento']), 'Histórico: um toque religa');
  await HI.locator('[data-act=clear-facets]').click(); await wait(250);
  await tab('tasks');
  const TD = page.locator('[data-view=tasks]');
  await TD.locator('[data-fdrop=fav]').click(); await wait(250);
  await TD.locator('[data-act=clear-facets]').click(); await wait(250);
  assert((await recall(TD).innerText()).trim() === 'Favoritas', 'To do: "🕘 Favoritas"');
  await recall(TD).click(); await wait(250);
  assert(J(await TD.locator('.trow .row-title').allInnerTexts()) === J(['Ler O Mestre e Margarida']), 'To do: um toque religa');
  await TD.locator('[data-act=clear-facets]').click(); await wait(250);
  await shot('3-todo-filtro-de-antes');
  await tab('notes');
  const NO = page.locator('[data-view=notes]');
  const filoId = await S((st) => st.cats.find((c) => c.name === 'Filosofia').id);
  await pillMenu(NO, 'cat', [filoId]);
  await NO.locator('[data-act=clear-facets]').click(); await wait(250);
  assert((await recall(NO).innerText()).trim() === 'Filosofia', 'Notas: "🕘 Filosofia"');
  await toAfazeres();
  const AF = page.locator('.ag-todos');
  await pillMenu(AF, 'status', ['done']);
  await AF.locator('[data-act=clear-facets]').click(); await wait(250);
  assert((await recall(AF).innerText()).trim() === 'Feitos', 'Afazeres: "🕘 Feitos"');
  await shot('3-afazeres-filtro-de-antes');
  await toDia();
  await tab('commitments');
  await page.locator('[data-view=commitments] [data-chip=daily]').click(); await wait(200);
  await page.locator('[data-view=commitments] [data-chip=all]').click(); await wait(200);
  assert(await recall(page.locator('[data-view=commitments]')).count() === 0, 'Compromissos (Todos/Diários…, sem menus): continua como hoje');
  const memAll = Object.keys(await lastMem()).sort();
  assert(J(memAll) === J(['events', 'history', 'notes', 'places', 'tasks', 'todos']), `uma lembrança por lista (${memAll.join(', ')})`);

  // ---------- 4) visual que trabalha ----------
  console.log('Visual');
  const tabbar = await page.locator('.tabbar').boundingBox();
  assert(Math.round(tabbar.height) === 52 && Math.round(tabbar.y + tabbar.height) === dev.viewport.height, 'barra de abas: a mesma, presa embaixo, mesma altura baixa');
  assert(J(await page.locator('.tab span').allInnerTexts()) === J(['Agenda', 'Explorar', 'Compromissos', 'Histórico', 'Resumo', 'To do', 'Notas']), 'as 7 abas, na mesma ordem e com os mesmos nomes');
  const pill = () => page.evaluate(() => {
    const out = [];
    for (const t of document.querySelectorAll('.tab')) {
      const b = getComputedStyle(t, '::before');
      const ic = t.querySelector('.tab-ic').getBoundingClientRect(); const tr = t.getBoundingClientRect();
      out.push({ id: t.dataset.tab, on: t.classList.contains('on'), op: b.opacity, w: b.width, h: b.height, dy: Math.abs(tr.top + parseFloat(b.top) + 14 - (ic.top + ic.height / 2)), bg: b.backgroundColor });
    }
    return out;
  });
  let pl = await pill();
  const onP = pl.find((x) => x.on);
  assert(onP.id === 'commitments' && onP.op === '1' && onP.w === '46px' && onP.h === '28px' && onP.dy <= 1 && pl.filter((x) => !x.on).every((x) => x.op === '0'), `onde estou: pílula lilás de 46×28 atrás do ícone da aba atual (${onP.bg})`);
  await tab('notes');
  pl = await pill();
  assert(pl.find((x) => x.on).id === 'notes' && pl.find((x) => x.id === 'commitments').op === '0', 'a pílula acompanha a aba escolhida');
  await side('places');
  await pillMenu(PL, 'visit', ['todo']);
  const onStyle = await PL.locator('.fdrop.on').first().evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
  const offStyle = await PL.locator('.fdrop:not(.on):not(.clear)').first().evaluate((e) => getComputedStyle(e).backgroundColor);
  assert(onStyle[0] === 'rgb(94, 92, 230)' && onStyle[1] === 'rgb(255, 255, 255)', 'filtro ligado: roxo com texto branco');
  assert(offStyle === 'rgba(118, 118, 128, 0.2)', 'filtro desligado: cinza translúcido');
  await shot('4-filtro-roxo');
  await PL.locator('[data-act=clear-facets]').click(); await wait(250);
  const rcStyle = await recall(PL).evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).borderRadius, getComputedStyle(e).color]);
  assert(rcStyle[0] === 'rgba(142, 140, 255, 0.16)' && rcStyle[1] === '16px', 'o que o app lembrou para você: redondo, com ícone e fundo lilás claro');
  assert(await PL.locator('.list .group').first().evaluate((e) => getComputedStyle(e).borderRadius) === '14px', 'cartões com cantos de 14px (eram 12)');
  const dot = await PL.locator('.row-meta .badge.cat-cultura').first().evaluate((e) => ({ bg: getComputedStyle(e).backgroundColor, dot: getComputedStyle(e, '::before').width, dotBg: getComputedStyle(e, '::before').backgroundColor, text: e.textContent }));
  assert(dot.bg === 'rgba(0, 0, 0, 0)' && dot.dot === '8px' && dot.dotBg === 'rgb(255, 214, 10)' && dot.text === 'Cultura', 'Explorar: a categoria vira bolinha colorida + nome ("● Cultura")');
  const tgls = await PL.locator('.list .row').first().locator('.tgls .tgl').evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect()).map((r) => [Math.round(r.x), Math.round(r.y)]));
  assert(tgls.length === 4 && tgls.every((p) => p[0] === tgls[0][0]) && tgls.every((p, i) => !i || p[1] > tgls[i - 1][1]), 'a coluna ★ 👍 ♥ ✓ continua na vertical');
  await tab('history');
  const hdot = await page.locator('[data-view=history] .row-meta .badge[class*="cat-"]').first().evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e, '::before').width]);
  assert(hdot[0] === 'rgba(0, 0, 0, 0)' && hdot[1] === '8px', 'Histórico: a categoria também vira bolinha + nome');
  await shot('4-historico');
  await tab('commitments');
  const chev = await page.locator('[data-view=commitments] .crow').evaluateAll((rs) => rs.map((r) => { const i = r.querySelector(':scope > svg.i.muted'); return i ? getComputedStyle(i).display : 'none'; }));
  assert(chev.length === 3 && chev.every((d) => d === 'none'), 'Compromissos: sem a setinha › nas linhas');
  const cNext = await page.locator('[data-view=commitments] .crow .crow-next').first().boundingBox();
  assert(cNext.x + cNext.width <= 393 - 16 - 10, 'a coluna da direita não encosta na borda do cartão');
  const todosChip = await page.locator('[data-view=commitments] [data-chip=all]').evaluate((e) => getComputedStyle(e).backgroundColor);
  await page.locator('[data-view=commitments] [data-chip=weekly]').click(); await wait(450); // (a cor muda em 0,2s)
  const weeklyChip = await page.locator('[data-view=commitments] [data-chip=weekly]').evaluate((e) => getComputedStyle(e).backgroundColor);
  assert(todosChip !== 'rgb(94, 92, 230)' && weeklyChip === 'rgb(94, 92, 230)', `Compromissos: "Todos" não parece filtro (${todosChip}); "Semanais" escolhido fica roxo (${weeklyChip})`);
  await shot('4-compromissos-semanais');
  await page.locator('[data-view=commitments] [data-chip=all]').click(); await wait(200);
  await tab('tasks');
  const soon = await page.locator('[data-view=tasks] .tdue.soon').first().evaluate((e) => getComputedStyle(e).color);
  assert(soon === 'rgb(142, 140, 255)', 'tempo e urgência com cor fixa: "vence amanhã" (em breve) em roxo');
  assert(await page.locator('[data-view=tasks] .l2-title .vh-count').evaluate((e) => getComputedStyle(e).fontVariantNumeric) === 'tabular-nums', 'números de largura fixa');
  // "Reduzir movimento": nada anima
  const trOn = await page.evaluate(() => getComputedStyle(document.querySelector('.tab'), '::before').transitionDuration);
  await page.emulateMedia({ reducedMotion: 'reduce' }); await wait(100);
  const trOff = await page.evaluate(() => getComputedStyle(document.querySelector('.tab'), '::before').transitionDuration);
  assert(/^0\.2s/.test(trOn) && parseFloat(trOff) < 0.01, `transições curtas (${trOn}); com "Reduzir movimento", nada anima (${trOff})`);
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // ---------- 5) ↶: as marcações nas listas continuam desfazendo ----------
  console.log('↶ desfaz');
  await side('places');
  const mus = PL.locator('.list .row', { hasText: 'Museu do Amanhã' });
  await mus.locator('[data-act=fav]').click(); await wait(400);
  assert(await S((st) => st.places.find((p) => p.name === 'Museu do Amanhã').favorite) === true, '★ no Explorar marca o favorito');
  await tab('agenda');
  await page.locator('.ag-undo [data-act=undo]').click(); await wait(500);
  assert(await S((st) => st.places.find((p) => p.name === 'Museu do Amanhã').favorite) === false, 'o ↶ da Agenda desfaz o ★');
  await page.locator('.ag-undo [data-act=redo]').click(); await wait(500);
  assert(await S((st) => st.places.find((p) => p.name === 'Museu do Amanhã').favorite) === true, 'e o ↷ refaz');

  // ---------- telas estreitas com filtro ligado e busca aberta ----------
  console.log('Telas estreitas: filtrado e buscando');
  for (const w of [320, 375]) {
    await setW(w);
    await side('places');
    if (await PL.locator('[data-act=clear-facets]').count()) { await PL.locator('[data-act=clear-facets]').click(); await wait(200); }
    await pillMenu(PL, 'visit', ['todo']);
    const h = await headInfo('[data-pane=places]');
    assert(h.seg.visible && !h.seg.clipped && h.head <= 100, `Locais @${w}: "N de M" no alternador sem cortar`);
    const segFit = await PL.locator('.l2-title .seg2-btn.on').evaluate((b) => { // um número que não cabe ("120 de 1200")
      const sm = b.querySelector('small'); const old = sm.textContent; sm.textContent = '120 de 1200';
      const br = b.getBoundingClientRect(); const sr = sm.getBoundingClientRect();
      const rg = document.createRange(); rg.selectNodeContents(b.firstChild); const lr = rg.getBoundingClientRect();
      const out = { small: sr.top >= br.bottom - 0.5 || sr.right <= br.right + 0.5, label: lr.left >= br.left - 0.5 && lr.right <= br.right + 0.5 && lr.top >= br.top - 0.5 && lr.bottom <= br.bottom + 0.5 };
      sm.textContent = old; return out;
    });
    assert(segFit.small && segFit.label, `Locais @${w}: sem espaço, o número some e "Locais" continua inteiro`);
    await shot(`5-locais-filtrado-${w}`);
    await PL.locator('[data-act=clear-facets]').click(); await wait(250);
    const rcb = await recall(PL).boundingBox();
    assert(rcb && rcb.height === 32, `Locais @${w}: o filtro de antes cabe na fileira`);
    await PL.locator('[data-act=l2-search]').click(); await page.keyboard.type('a'); await wait(250);
    const sb = await PL.locator('.l2-srow .search').boundingBox(); const cb = await PL.locator('[data-act=l2-cancel]').boundingBox();
    assert(cb.x >= sb.x + sb.width && cb.x + cb.width <= w - 15, `Locais @${w}: busca + Cancelar cabem sem cortar`);
    await shot(`5-locais-busca-${w}`);
    await PL.locator('[data-act=l2-cancel]').click(); await wait(250);
  }
  await setW(393);

  assert(!errors.length, `sem erros no console${errors.length ? ': ' + errors.join(' | ') : ''}`);
  console.log(`\nOK — prints em ${SHOTS}`);
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
