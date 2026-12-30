// Layout 2 — Prático, frente C: To do e Notas (iPhone emulado, toques simulados; abre ?layout=2 sozinho).
//  1) To do: barra de nova tarefa presa embaixo (categoria ▾, prazo em botões, confirmar e continuar, rascunho que
//     volta, "Mais opções" com o que foi digitado, + de categoria, sem categorias = cadastro delas)
//  2) To do: "+ Etapa" pela mesma barra (sem prazos; confirmar adiciona e continua)
//  3) To do: o prazo vira botão → menuzinho (Hoje · Amanhã · Próxima semana · Escolher data… · Sem prazo), abre para
//     cima quando não cabe; prazo que vem de uma etapa continua abrindo a tarefa
//  4) To do: "Para já" (vermelho / laranja, todas as categorias, também as fechadas), etiqueta nas categorias,
//     "em 5 dias · 3 jan"
//  5) Notas: 🎙 ao lado do + (nota de voz em 2 toques, categoria filtrada, Cancelar, sem permissão, sem gravador)
//  6) Notas: 📷 🎙 no editor (presos no topo, gravador já gravando, "Usar" anexa, foto embaixo do texto)
//  7) ↶ desfaz cada ação nova (também pelo ↶ da Agenda); sem avisos de mudança; 320 e 375 pt; Layout 1 sem nada disso
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/l2-tasks-notes.cjs
//      (APP_URL muda o endereço; SHOTS_DIR guarda os prints)
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-l2C-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }
// 1×1 px PNG (foto de teste)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SLIDERS = 'M4 21v-7';
const TAG = 'M3 12.6V4.5';

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];

  /** contexto novo (banco vazio) no tamanho pedido, já no layout pedido */
  async function open(width = 393, height = 852, { layout = '2', init = null } = {}) {
    const ctx = await browser.newContext({ ...devices['iPhone 15'], viewport: { width, height }, screen: { width, height }, deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block', permissions: ['microphone'] });
    if (init) await ctx.addInitScript(init);
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${width}] ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`[${width}] pageerror: ${e.message}`));
    await page.goto(`${APP_URL}?layout=${layout}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    return { ctx, page };
  }
  const W = (page) => page.viewportSize().width;
  const wait = (page, ms) => page.waitForTimeout(ms);
  const shot = (page, n) => page.screenshot({ path: path.join(SHOTS, `l2C-${n}.png`) });
  const S = (page, fn, arg) => page.evaluate(async ([src, a]) => { const { state } = await import('./js/store.js'); return (0, eval)(src)(state, a); }, [fn.toString(), arg]);
  const undo = (page) => page.evaluate(async () => (await import('./js/store.js')).undo());
  const toastShown = (page) => page.evaluate(() => !!document.querySelector('#toast.show'));
  const focused = (page) => page.evaluate(() => !!document.activeElement?.matches('.l2-tb-in'));
  const box = (page, sel) => page.locator(sel).first().boundingBox();
  const tab = async (page, id) => {
    await page.evaluate((i) => document.querySelector(`.tabbar .tab[data-tab=${i}]`)?.scrollIntoView(), id);
    await page.click(`.tab[data-tab=${id}]`); await wait(page, 500);
  };
  const top = (page) => page.locator('.sheet-wrap.open').last();
  /** datas esperadas, calculadas aqui (sem as funções do app): hoje, amanhã, sábado, próxima segunda… */
  const dates = (page) => page.evaluate(() => {
    const k = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const M = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const add = (n) => { const d = new Date(t0); d.setDate(d.getDate() + n); return d; };
    const wd = t0.getDay();
    const satN = (6 - wd + 7) % 7;
    const monN = ((1 - wd + 7) % 7) || 7;
    return { today: k(t0), tomorrow: k(add(1)), sat: satN >= 2 ? k(add(satN)) : null, mon: monN >= 2 ? k(add(monN)) : null, monday: k(add(monN)), plus5: k(add(5)), plus20: k(add(20)), far5: `em 5 dias · ${add(5).getDate()} ${M[add(5).getMonth()]}` };
  });

  async function seedTasks(page) {
    await page.evaluate(async () => {
      const s = await import('./js/store.js'); const t = await import('./js/time.js');
      const pause = () => new Promise((r) => setTimeout(r, 8));
      await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
      const T = t.startOfDay(Date.now()); const dk = (d) => t.dateKey(t.addDays(T, d));
      const livros = await s.saveCat({ scope: 'task', name: 'Livros' });
      const compras = await s.saveCat({ scope: 'task', name: 'Compras' });
      const docs = await s.saveCat({ scope: 'task', name: 'Documentos' });
      const cursos = await s.saveCat({ scope: 'task', name: 'Cursos' });
      await s.saveTask({ title: 'Ler O Mestre e Margarida', catId: livros.id, due: dk(5) }); await pause();
      // sem prazo próprio: o prazo vem da etapa 1 (atrasada)
      const c = await s.saveTaskTree({ title: 'Curso de fotografia', catId: cursos.id }, [{ title: 'Módulo 1' }, { title: 'Módulo 2' }], true); await pause();
      const m1 = s.state.tasks.find((x) => x.parentId === c.id && x.title === 'Módulo 1');
      await s.saveTask({ id: m1.id, due: dk(-2) }); await pause();
      await s.saveTask({ title: 'Declaração do IR', catId: docs.id, due: dk(0) }); await pause();
      await s.setCatCollapsed(docs.id, true);
      await s.saveTask({ title: 'Pagar a luz', catId: compras.id, due: dk(-1) }); await pause();
      await s.saveTask({ title: 'Óculos de grau', catId: compras.id, due: dk(1) }); // a última criada: Compras
    });
    await page.reload({ waitUntil: 'networkidle' }); await wait(page, 500);
  }
  const catId = (page, name) => S(page, (st, n) => st.cats.find((c) => c.name === n)?.id, name);
  const task = (page, title) => S(page, (st, x) => { const t = st.tasks.find((k) => k.title === x); return t && { id: t.id, catId: t.catId, due: t.due, parentId: t.parentId || null, order: t.order ?? null, done: !!t.done }; }, title);
  const rowTitles = (page) => page.locator('[data-view=tasks] .trow:not(.tsub) .row-title').allInnerTexts();

  // ======================= funções puras =======================
  {
    console.log('Funções puras (prazos rápidos, "Para já", distância do prazo)');
    const { ctx, page } = await open();
    const r = await page.evaluate(async () => {
      const m = await import('./js/tasks.js');
      const out = [];
      for (let i = 0; i < 7; i++) { // seg 4 jan 2027 … dom 10 jan 2027
        const now = new Date(2027, 0, 4 + i, 10).getTime();
        const q = m.quickDueDates(now);
        out.push([new Date(now).getDay(), q.today, q.tomorrow, q.sat, q.mon, q.monday]);
      }
      const now = new Date(2027, 0, 6, 10).getTime(); // qua 6 jan 2027
      return {
        out,
        near5: m.dueInfoNear({ due: '2027-01-11' }, now).label,
        near400: m.dueInfoNear({ due: '2028-02-10' }, now).label,
        late: m.dueInfoNear({ due: '2027-01-05' }, now).label,
        soon: m.dueInfoNear({ due: '2027-01-07' }, now).label,
        doneLbl: m.dueInfoNear({ due: '2027-01-20', done: true }, now).label,
        u1: m.urgencyOf({ due: '2027-01-05' }, [], now),
        u2: m.urgencyOf({ due: '2027-01-06' }, [], now),
        u3: m.urgencyOf({ due: null }, [{ due: '2027-01-02', done: false }], now),
        u4: m.urgencyOf({ due: '2027-01-05', done: true }, [], now),
        u5: m.urgencyOf({ due: '2027-01-30' }, [{ due: '2027-01-02', done: false }], now),
        short: [m.dueShort('2027-01-06', now), m.dueShort('2027-01-07', now), m.dueShort('2027-01-09', now), m.dueShort(null, now)],
      };
    });
    const [mon, tue, wed, thu, fri, sat, sun] = r.out;
    assert(mon[3] === '2027-01-09' && mon[4] === '2027-01-11' && wed[3] === '2027-01-09', 'Sáb = o próximo sábado; Próx. seg = a próxima segunda');
    assert(fri[3] === null && sat[3] === null && thu[3] === '2027-01-09', 'Sáb some quando é hoje ou amanhã (já há botão)');
    assert(sun[4] === null && sun[5] === '2027-01-11' && mon[5] === '2027-01-11' && sat[4] === '2027-01-11' && tue[4] === '2027-01-11', 'Próx. seg some quando é amanhã; na segunda é a da semana seguinte');
    assert(r.near5 === 'em 5 dias · 11 jan' && r.near400 === 'em 400 dias · 10 fev 2028', `prazo a mais de 3 dias mostra a distância ("${r.near5}"; o ano só a um ano ou mais)`);
    assert(r.late === 'atrasada · 1 dia' && r.soon === 'vence amanhã' && r.doneLbl === 'prazo 20 jan', 'os outros textos de prazo continuam os de sempre');
    assert(J([r.u1, r.u2, r.u3, r.u4, r.u5]) === J(['late', 'today', 'late', null, null]), '"Para já": atrasada / hoje / pela etapa (sem prazo próprio); feita não conta');
    assert(J(r.short) === J(['Hoje', 'Amanhã', 'Sáb, 9 jan', 'Sem prazo']), 'rótulo curto do prazo escolhido');
    await ctx.close();
  }

  // ======================= To do (393 pt) =======================
  {
    console.log('To do: num olhar (Para já, etiquetas, distância)');
    const { ctx, page } = await open(393, 852);
    await seedTasks(page);
    const D = await dates(page);
    await tab(page, 'tasks');
    const v = page.locator('[data-view=tasks]');
    const cats = await v.locator('[data-act=cats]').first().innerHTML();
    assert(cats.includes(TAG) && !cats.includes(SLIDERS), 'Categorias com o ícone de etiqueta (os "controles" não aparecem)');
    // cabeçalho de 2 linhas (frente B) com o botão vindo de cfg.l2Tools num nó próprio: o da linha do título sai
    await page.evaluate(() => { const h = document.querySelector('[data-view=tasks] header.vh'); const d = document.createElement('div'); d.className = 'test-tools'; d.innerHTML = '<button type="button" class="l2-ic" data-act="cats">x</button>'; h.appendChild(d); });
    assert(await v.locator('[data-ref=title] [data-act=cats]').isHidden() && await v.locator('.test-tools [data-act=cats]').isVisible(), 'com o botão no nó do cabeçalho, nunca aparecem dois');
    await page.evaluate(() => document.querySelector('[data-view=tasks] .test-tools').remove());
    assert(await v.locator('[data-ref=title] [data-act=cats]').isVisible(), 'sem ele, o da linha do título continua');
    await v.locator('[data-ref=title] [data-act=cats]').click(); await wait(page, 500);
    assert(/Categorias/.test(await top(page).locator('.sheet-title').innerText()), 'e abre as Categorias (ordem, nomes)');
    await top(page).locator('[data-sheet=left]').click(); await wait(page, 450);
    const now = v.locator('[data-fdrop=now]');
    const nowTxt = (await now.innerText()).replace(/\s+/g, ' ').trim();
    assert(await now.isVisible() && nowTxt === 'Para já 3', `"Para já 3" (2 atrasadas, contando a etapa, + 1 que vence hoje): "${nowTxt}"`);
    assert(await now.evaluate((b) => b.classList.contains('late') && !b.classList.contains('today')), 'vermelho (há atrasada)');
    const order = await v.locator('.fdrop').evaluateAll((bs) => bs.map((b) => b.dataset.fdrop || b.dataset.act));
    assert(order.indexOf('now') >= 0 && order.indexOf('now') < order.indexOf('status'), `fica antes de Status: ${J(order)}`);
    const tags = await v.locator('.tcat').evaluateAll((ss) => ss.map((s) => [s.querySelector('.tcat-name').textContent, s.querySelector('.l2-ctag')?.textContent || '', s.querySelector('.l2-ctag')?.className || '', s.classList.contains('collapsed')]));
    const tg = Object.fromEntries(tags.map((x) => [x[0], x]));
    assert(tg.Compras[1] === '1 atrasada' && /late/.test(tg.Compras[2]), 'Compras: "1 atrasada" (vermelha)');
    assert(tg.Documentos[1] === '1 vence hoje' && /today/.test(tg.Documentos[2]) && tg.Documentos[3], 'Documentos (fechada): "1 vence hoje" (laranja) — à vista mesmo fechada');
    assert(tg.Cursos[1] === '1 atrasada' && tg.Livros[1] === '', 'Cursos: atrasada pela etapa; Livros: nada');
    const ler = v.locator('.trow', { hasText: 'Ler O Mestre' });
    assert((await ler.locator('.tdue').innerText()).trim() === D.far5, `prazo a mais de 3 dias com a distância: "${D.far5}"`);
    const curso = v.locator('.trow:not(.tsub)', { hasText: 'Curso de fotografia' });
    assert(await curso.locator('.row-main > .row-sub .l2-due').count() === 0 && await curso.locator('.row-main > .row-sub .tdue').count() === 1, 'prazo que vem de uma etapa: continua texto (o toque abre a tarefa)');
    assert(await v.locator('.trow', { hasText: 'Pagar a luz' }).locator('button.l2-due').count() === 1, 'prazo da própria tarefa: botão');
    const dueBox = await v.locator('.trow', { hasText: 'Pagar a luz' }).locator('.l2-due').evaluate((b) => { const r = b.getBoundingClientRect(); const a = getComputedStyle(b, '::after'); return { h: r.height + Math.abs(parseFloat(a.top)) + Math.abs(parseFloat(a.bottom)) }; });
    assert(dueBox.h >= 44, `o prazo tem toque de 44 px (${dueBox.h})`);
    // o toque de 44 px não rouba o do título: no título (meio e parte de baixo) abre a tarefa; no prazo e logo abaixo, o menu
    const hits = await v.locator('.trow', { hasText: 'Pagar a luz' }).evaluate((row) => {
      const t = row.querySelector('.row-title').getBoundingClientRect(); const d = row.querySelector('.l2-due').getBoundingClientRect();
      const at = (x, y) => document.elementFromPoint(x, y)?.closest('[data-act]')?.dataset.act;
      return [at(d.left + 10, t.top + t.height / 2), at(d.left + 10, t.bottom - 4), at(d.left + 10, d.top + d.height / 2), at(d.left + 10, d.bottom + 12)];
    });
    assert(J(hits) === J(['open-task', 'open-task', 'due-menu', 'due-menu']), `toque no título abre a tarefa; no prazo (e logo abaixo dele) abre o menu: ${J(hits)}`);
    const L1H = 64;
    assert(await v.locator('.trow', { hasText: 'Pagar a luz' }).evaluate((r) => Math.round(r.getBoundingClientRect().height)) === L1H, 'a linha tem a mesma altura do Layout 1 (64 px)');
    await shot(page, 'todo-393');

    console.log('To do: "Para já" filtra');
    await now.click(); await wait(page, 300);
    assert(J((await rowTitles(page)).sort()) === J(['Curso de fotografia', 'Declaração do IR', 'Pagar a luz']), 'um toque: só as atrasadas e as que vencem hoje, de todas as categorias');
    assert(await v.locator('.tcat', { hasText: 'Documentos' }).evaluate((s) => !s.classList.contains('collapsed')), 'inclusive a da categoria fechada');
    await shot(page, 'todo-para-ja-393');
    await v.locator('[data-fdrop=now]').click(); await wait(page, 300);
    assert((await rowTitles(page)).length === 4 && await v.locator('.tcat', { hasText: 'Documentos' }).evaluate((s) => s.classList.contains('collapsed')), 'tocar de novo volta (Documentos fechada de novo)');
    await v.locator('[data-fdrop=now]').click(); await wait(page, 200);
    await v.locator('[data-act=clear-facets]').click(); await wait(page, 300);
    assert((await rowTitles(page)).length === 4, '"Limpar" também volta');
    // só "vence hoje" → laranja; nada → some (a não ser ligado)
    await page.evaluate(async () => { const s = await import('./js/store.js'); s.newUndoStep(); for (const x of s.state.tasks.filter((t) => ['Pagar a luz', 'Módulo 1'].includes(t.title))) await s.saveTask({ id: x.id, due: null }); });
    await wait(page, 300);
    assert(/^Para já\s*1$/.test((await v.locator('[data-fdrop=now]').innerText()).trim()) && await v.locator('[data-fdrop=now]').evaluate((b) => b.classList.contains('today') && !b.classList.contains('late')), 'só vence hoje: "Para já 1" laranja');
    await v.locator('[data-fdrop=now]').click(); await wait(page, 300);
    await page.evaluate(async () => { const s = await import('./js/store.js'); const x = s.state.tasks.find((t) => t.title === 'Declaração do IR'); await s.saveTask({ id: x.id, due: null }); });
    await wait(page, 300);
    assert(await v.locator('[data-fdrop=now]').isVisible(), 'ligado continua à vista, mesmo sem nada para já');
    await v.locator('[data-fdrop=now]').click(); await wait(page, 300);
    assert(!(await v.locator('[data-fdrop=now]').isVisible()), 'desligado e sem nada para já: some');
    await undo(page); await undo(page); await wait(page, 300);
    assert(await v.locator('[data-fdrop=now]').isVisible() && /3$/.test((await v.locator('[data-fdrop=now]').innerText()).trim()), '↶ (duas vezes) devolve os prazos: "Para já 3" de novo');

    console.log('To do: barra de nova tarefa');
    const fabBox = await box(page, '[data-view=tasks] .fab');
    await v.locator('.fab').click(); await wait(page, 350);
    assert(await page.locator('.l2-tb-wrap').count() === 1 && await focused(page), 'o + abre a barra, com o campo já com o foco (teclado aberto no mesmo toque)');
    const bb = await box(page, '.l2-tb');
    assert(bb.height >= 86 && bb.height <= 106 && bb.x >= 0 && bb.x + bb.width <= W(page), `barra de ~96 px, inteira na tela (${Math.round(bb.height)} px)`);
    assert((await page.locator('.l2-tb-cat').innerText()).trim() === 'Compras', 'pelo + da tela: a categoria é a última usada (Compras)');
    assert(await page.locator('.l2-tb-due.on').innerText() === 'Sem prazo', 'prazo começa em "Sem prazo"');
    const dueTexts = await page.locator('.l2-tb-r2 > *').allInnerTexts();
    const expDues = ['Sem prazo', 'Hoje', 'Amanhã', ...(D.sat ? ['Sáb'] : []), ...(D.mon ? ['Próx. seg'] : []), 'Data…', 'Mais opções'];
    assert(J(dueTexts.map((x) => x.trim())) === J(expDues), `prazos em botões: ${J(dueTexts.map((x) => x.trim()))}`);
    assert(await page.evaluate(() => getComputedStyle(document.querySelector('[data-view=tasks] > .fab')).opacity) === '0', 'o + sai da frente enquanto a barra está aberta');
    void fabBox;
    await page.keyboard.type('Comprar pilhas');
    await page.locator('.l2-tb [data-due="' + D.tomorrow + '"]').click(); await wait(page, 120);
    assert(await focused(page), 'tocar num prazo não tira o foco do campo (o teclado continua)');
    await shot(page, 'barra-393');
    await page.keyboard.press('Enter'); await wait(page, 200);
    let t1 = await task(page, 'Comprar pilhas');
    assert(t1 && t1.catId === await catId(page, 'Compras') && t1.due === D.tomorrow, 'Enter grava: Compras, vence amanhã');
    assert(await page.locator('.l2-tb-wrap').count() === 1 && await page.locator('.l2-tb-in').inputValue() === '' && await focused(page), 'a barra continua aberta e vazia, com o foco');
    assert((await page.locator('.l2-tb-cat').innerText()).trim() === 'Compras' && await page.locator('.l2-tb-due.on').innerText() === 'Amanhã', 'mantém a categoria e o prazo');
    assert(await v.locator(`.trow[data-id="${t1.id}"].l2-flash`).count() === 1, 'a tarefa aparece na lista com um leve destaque');
    assert(!(await toastShown(page)), 'sem aviso');
    await shot(page, 'barra-salvou-393');
    await page.keyboard.type('Leite');
    assert(await page.locator('.l2-tb-go.ready').count() === 1, '↑ acende quando há texto');
    await page.locator('.l2-tb-go').click(); await wait(page, 200);
    const t2 = await task(page, 'Leite');
    assert(t2 && t2.catId === t1.catId && t2.due === D.tomorrow && await focused(page), '↑ também grava (mesma categoria e prazo) e continua');
    // categoria ▾
    await page.locator('.l2-tb-cat').click(); await wait(page, 200);
    const menuOpts = await page.locator('.l2-tb-menu .l2-tb-mopt').allInnerTexts();
    assert(J(menuOpts.map((x) => x.trim())) === J(['Livros', 'Compras', 'Documentos', 'Cursos']) && await page.locator('.l2-tb-mopt.on').innerText() === 'Compras', 'categoria ▾: menu com todas, a atual marcada');
    const mb = await box(page, '.l2-tb-menu');
    assert(mb.y + mb.height <= bb.y + 2 && mb.y >= 0, 'o menu abre para cima, sem sair da tela');
    await shot(page, 'barra-categoria-393');
    await page.locator('.l2-tb-mopt', { hasText: 'Livros' }).click(); await wait(page, 150);
    assert((await page.locator('.l2-tb-cat').innerText()).trim() === 'Livros' && await page.locator('.l2-tb-menu').isHidden() && await focused(page), 'um toque troca (e o foco fica no campo)');
    await page.locator(`.l2-tb [data-due="${D.today}"]`).click();
    await page.keyboard.type('Duna'); await page.keyboard.press('Enter'); await wait(page, 200);
    const t3 = await task(page, 'Duna');
    assert(t3 && t3.catId === await catId(page, 'Livros') && t3.due === D.today, 'Livros, vence hoje');
    if (D.sat) {
      await page.locator(`.l2-tb [data-due="${D.sat}"]`).click(); await page.keyboard.type('Feira'); await page.keyboard.press('Enter'); await wait(page, 200);
      assert((await task(page, 'Feira'))?.due === D.sat, `Sáb = ${D.sat}`);
    }
    if (D.mon) {
      await page.locator(`.l2-tb [data-due="${D.mon}"]`).click(); await page.keyboard.type('Banco'); await page.keyboard.press('Enter'); await wait(page, 200);
      assert((await task(page, 'Banco'))?.due === D.mon, `Próx. seg = ${D.mon}`);
    }
    await page.locator('.l2-tb [data-tb=date]').fill(D.plus20); await wait(page, 150);
    assert(await page.locator('.l2-tb-date.on').count() === 1 && !/Data…/.test(await page.locator('.l2-tb-date').innerText()), `📅 Data…: a data escolhida fica no botão ("${(await page.locator('.l2-tb-date').innerText()).trim()}")`);
    await page.locator('.l2-tb-in').focus();
    await page.keyboard.type('Médico'); await page.keyboard.press('Enter'); await wait(page, 200);
    assert((await task(page, 'Médico'))?.due === D.plus20, 'tarefa com a data escolhida');
    // ↶ desfaz uma tarefa de cada vez
    await page.keyboard.press('Escape'); await wait(page, 300);
    await undo(page); await wait(page, 200);
    assert(!(await task(page, 'Médico')) && !!(await task(page, 'Duna')), '↶ tira a última tarefa (só ela)');
    // rascunho
    await v.locator('.fab').click(); await wait(page, 300);
    await page.keyboard.type('Rascunho X');
    await page.locator(`.l2-tb [data-due="${D.today}"]`).click();
    await page.locator('.l2-tb-scrim').click({ position: { x: 40, y: 140 } }); await wait(page, 350);
    assert(await page.locator('.l2-tb-wrap').count() === 0 && !(await task(page, 'Rascunho X')), 'tocar fora fecha (e não grava)');
    await v.locator('.fab').click(); await wait(page, 300);
    assert(await page.locator('.l2-tb-in').inputValue() === 'Rascunho X' && (await page.locator('.l2-tb-cat').innerText()).trim() === 'Livros' && await page.locator('.l2-tb-due.on').innerText() === 'Hoje', 'ao abrir de novo, o texto que não foi gravado volta (com a categoria e o prazo)');
    await page.locator('.l2-tb-in').fill(''); await page.keyboard.press('Enter'); await wait(page, 350);
    assert(await page.locator('.l2-tb-wrap').count() === 0, 'Enter com o campo vazio fecha a barra');
    // + de uma categoria
    const docsId = await catId(page, 'Documentos');
    await v.locator(`.tcat-add[data-id="${docsId}"]`).click(); await wait(page, 300);
    assert((await page.locator('.l2-tb-cat').innerText()).trim() === 'Documentos' && await page.locator('.l2-tb-in').inputValue() === '', 'pelo + de uma categoria: é ela');
    // Mais opções
    await page.keyboard.type('Passaporte');
    await page.locator(`.l2-tb [data-due="${D.today}"]`).click();
    await page.locator('.l2-tb [data-tb=more]').click(); await wait(page, 700);
    assert(await page.locator('.l2-tb-wrap').count() === 0 && /Nova tarefa/.test(await top(page).locator('.sheet-title').innerText()), '"Mais opções" abre o formulário completo');
    const form = await top(page).evaluate((s) => { const f = s.querySelector('form'); return { title: f.elements.title.value, cat: f.elements.catId.value, hasDue: f.elements.hasDue.checked, due: f.elements.due.value, subs: !!s.querySelector('[data-ref=subs]'), fav: !!f.elements.favorite }; });
    assert(form.title === 'Passaporte' && form.cat === docsId && form.hasDue && form.due === D.today && form.subs && form.fav, `com o que já foi digitado (título, categoria, prazo) e o resto do formulário: ${J(form)}`);
    await shot(page, 'mais-opcoes-393');
    await top(page).locator('[data-sheet=left]').click(); await wait(page, 500);
    await v.locator('.fab').click(); await wait(page, 300);
    assert(await page.locator('.l2-tb-in').inputValue() === 'Passaporte', 'formulário cancelado: o texto volta para a barra');
    await page.locator('.l2-tb [data-tb=more]').click(); await wait(page, 700);
    await top(page).locator('[data-sheet=right]').click(); await wait(page, 600);
    const tp = await task(page, 'Passaporte');
    assert(tp && tp.catId === docsId && tp.due === D.today, 'salvo pelo formulário');
    await v.locator('.fab').click(); await wait(page, 300);
    assert(await page.locator('.l2-tb-in').inputValue() === '', 'e o rascunho some');
    await page.keyboard.press('Escape'); await wait(page, 300);

    console.log('To do: "+ Etapa" pela barra');
    const cursoId = (await task(page, 'Curso de fotografia')).id;
    await v.locator(`[data-act=sub-add][data-id="${cursoId}"]`).click(); await wait(page, 300);
    assert(await page.locator('.l2-tb.sub').count() === 1 && await page.locator('.l2-tb [data-ref=dues]').count() === 0 && await focused(page), 'mesma barra, sem os botões de prazo, com o foco no campo');
    assert(await page.locator('.l2-tb-in').getAttribute('placeholder') === 'Etapa 3…' && /Curso de fotografia/.test(await page.locator('.l2-tb-ctx').innerText()), 'mostra de qual tarefa é e o número da etapa ("Etapa 3…")');
    await page.keyboard.type('Módulo 3'); await page.keyboard.press('Enter'); await wait(page, 200);
    assert(await page.locator('.l2-tb-in').getAttribute('placeholder') === 'Etapa 4…' && await focused(page), 'confirmar adiciona e continua ("Etapa 4…")');
    await page.keyboard.type('Módulo 4'); await page.keyboard.press('Enter'); await wait(page, 200);
    const m3 = await task(page, 'Módulo 3'); const m4 = await task(page, 'Módulo 4');
    assert(m3?.parentId === cursoId && m4?.parentId === cursoId && m3.order === 2 && m4.order === 3 && m3.catId === await catId(page, 'Cursos'), 'etapas 3 e 4 na ordem, na categoria da tarefa');
    assert(await v.locator(`.trow.tsub[data-id="${m4.id}"]`).count() === 1 && /0\/4 etapas/.test(await v.locator('.trow:not(.tsub)', { hasText: 'Curso de fotografia' }).innerText()), 'aparecem na lista (0/4 etapas)');
    await shot(page, 'etapa-393');
    await page.locator('.l2-tb-scrim').click({ position: { x: 40, y: 120 } }); await wait(page, 300);
    await undo(page); await wait(page, 200);
    assert(!(await task(page, 'Módulo 4')) && !!(await task(page, 'Módulo 3')), '↶ tira a última etapa (só ela)');

    console.log('To do: prazo como botão (menuzinho)');
    const lerRow = v.locator('.trow', { hasText: 'Ler O Mestre' });
    await lerRow.locator('.l2-due').click(); await wait(page, 300);
    const dm = page.locator('.l2-dm');
    const opts = (await dm.locator('.l2-dm-opt .grow').allInnerTexts()).map((x) => x.trim());
    assert(J(opts) === J(['Hoje', 'Amanhã', 'Próxima semana', 'Escolher data…', 'Sem prazo']), `menu: ${opts.join(' · ')}`);
    const expOn = D.plus5 === D.monday ? 'Próxima semana' : 'Escolher data…';
    assert((await dm.locator('.l2-dm-opt.on .grow').innerText()).trim() === expOn, `o prazo atual marcado (${expOn})`);
    const db = await dm.boundingBox(); const ab = await lerRow.locator('.l2-due').boundingBox();
    assert(Math.round(db.width) === 220 && db.y >= ab.y + ab.height - 1 && db.x >= 0 && db.x + db.width <= W(page), 'menu de 220 px preso ao prazo, embaixo dele');
    await shot(page, 'menu-prazo-393');
    await dm.locator('.l2-dm-opt', { hasText: 'Amanhã' }).click(); await wait(page, 300);
    const lid = (await task(page, 'Ler O Mestre e Margarida')).id;
    assert((await task(page, 'Ler O Mestre e Margarida')).due === D.tomorrow && /vence amanhã/.test(await v.locator(`.trow[data-id="${lid}"] .l2-due`).innerText()), 'um toque muda o prazo e o texto atualiza');
    assert(await page.locator('.l2-dm-wrap').count() === 0 || await page.locator('.l2-dm-wrap.closing').count() === 1, 'o menu fecha');
    assert(!(await toastShown(page)), 'sem aviso');
    // ↶ pelo botão da Agenda
    await tab(page, 'agenda');
    await page.locator('.ag-undo [data-act=undo]').click(); await wait(page, 400);
    await tab(page, 'tasks');
    assert((await task(page, 'Ler O Mestre e Margarida')).due === D.plus5, '↶ da Agenda volta o prazo de antes');
    // escolher data / sem prazo
    await v.locator(`.trow[data-id="${lid}"] .l2-due`).click(); await wait(page, 250);
    await page.locator('.l2-dm [data-dm=date]').fill(D.plus20); await wait(page, 300);
    assert((await task(page, 'Ler O Mestre e Margarida')).due === D.plus20, 'Escolher data… muda para a data escolhida');
    await v.locator(`.trow[data-id="${lid}"] .l2-due`).click(); await wait(page, 250);
    await page.locator('.l2-dm .l2-dm-opt', { hasText: 'Sem prazo' }).click(); await wait(page, 300);
    assert((await task(page, 'Ler O Mestre e Margarida')).due === null && await v.locator(`.trow[data-id="${lid}"] .tdue`).count() === 0, 'Sem prazo tira o prazo (e a linha fica sem prazo)');
    // etapa com prazo próprio: botão também
    const m1 = await task(page, 'Módulo 1');
    await v.locator(`.trow.tsub[data-id="${m1.id}"] .l2-due`).click(); await wait(page, 250);
    await page.locator('.l2-dm .l2-dm-opt', { hasText: 'Hoje' }).click(); await wait(page, 300);
    assert((await task(page, 'Módulo 1')).due === D.today, 'na etapa, o prazo dela também é botão');
    // tocar fora fecha
    await v.locator(`.trow.tsub[data-id="${m1.id}"] .l2-due`).click(); await wait(page, 250);
    await page.locator('.l2-dm-scrim').click({ position: { x: 10, y: 10 } }); await wait(page, 300);
    assert(await page.locator('.l2-dm-wrap:not(.closing)').count() === 0 && (await task(page, 'Módulo 1')).due === D.today, 'tocar fora fecha sem mudar nada');
    // prazo que vem de uma etapa: o toque abre a tarefa
    await v.locator('.trow:not(.tsub)', { hasText: 'Curso de fotografia' }).locator('.row-main > .row-sub .tdue').click(); await wait(page, 600);
    assert(/Editar tarefa/.test(await top(page).locator('.sheet-title').innerText()), 'prazo que vem de uma etapa: o toque abre a tarefa');
    await top(page).locator('[data-sheet=left]').click(); await wait(page, 500);
    // tocar na tarefa continua abrindo o formulário; ✓ e ★ iguais
    await v.locator('.trow', { hasText: 'Óculos de grau' }).locator('.row-title').click(); await wait(page, 600);
    assert(/Editar tarefa/.test(await top(page).locator('.sheet-title').innerText()), 'tocar na tarefa abre o formulário completo');
    await top(page).locator('[data-sheet=left]').click(); await wait(page, 500);
    await v.locator('.trow', { hasText: 'Óculos de grau' }).locator('.tchk').click(); await wait(page, 300);
    assert((await task(page, 'Óculos de grau')).done, '✓ marca como feita, como sempre');
    await ctx.close();
  }

  // ======================= To do sem categorias =======================
  {
    console.log('To do: sem categorias');
    const { ctx, page } = await open(393, 852);
    await page.evaluate(async () => { const s = await import('./js/store.js'); await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() }); });
    await tab(page, 'tasks');
    await page.locator('[data-view=tasks] .fab').click(); await wait(page, 600);
    assert(await page.locator('.l2-tb-wrap').count() === 0 && /Categorias/.test(await top(page).locator('.sheet-title').innerText()), 'o + abre o cadastro de categorias, como hoje');
    await ctx.close();
  }

  // ======================= Notas (393 pt) =======================
  async function seedNotes(page) {
    await page.evaluate(async () => {
      const s = await import('./js/store.js');
      await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
      const f = await s.saveCat({ scope: 'note', name: 'Filosofia' });
      await s.saveCat({ scope: 'note', name: 'Trabalho' });
      await s.saveNote({ title: 'Camus', body: 'O mito de Sísifo: é preciso imaginar Sísifo feliz.', catId: f.id });
    });
    await page.reload({ waitUntil: 'networkidle' }); await wait(page, 500);
  }
  const noteCount = (page) => S(page, (st) => st.notes.length);
  {
    console.log('Notas: 🎙 ao lado do +');
    const { ctx, page } = await open(393, 852);
    await seedNotes(page);
    await tab(page, 'notes');
    const v = page.locator('[data-view=notes]');
    const cats = await v.locator('[data-act=cats]').first().innerHTML();
    assert(cats.includes(TAG) && !cats.includes(SLIDERS), 'Categorias com o ícone de etiqueta');
    const mic = await box(page, '[data-view=notes] .l2-mic');
    const fab = await box(page, '[data-view=notes] .fab');
    assert(Math.round(mic.width) === 48 && Math.round(mic.height) === 48, '🎙 redondo de 48 px');
    assert(Math.abs(fab.x - (mic.x + mic.width) - 22) <= 1 && Math.abs((fab.y + fab.height / 2) - (mic.y + mic.height / 2)) <= 1, 'à esquerda do +, a 22 px dele, na mesma altura');
    assert(await v.locator('.l2-mic').evaluate((b) => getComputedStyle(b).color) === 'rgb(255, 69, 58)', 'microfone vermelho');
    await shot(page, 'notas-393');
    const n0 = await noteCount(page);
    await v.locator('.l2-mic').click(); await wait(page, 1400);
    const rec = top(page);
    assert(await rec.locator('[data-sheet=right]').innerText() === 'Salvar' && /Gravando… “Salvar” para e guarda a nota/.test(await rec.locator('.rec-hint').innerText()), 'um toque: o gravador abre já gravando ("Gravando… Salvar para e guarda a nota")');
    assert((await rec.locator('.rec-time').innerText()) !== '0:00' && await rec.locator('.rec-btn.on').count() === 1, 'o relógio corre');
    await shot(page, 'gravando-393');
    await rec.locator('[data-sheet=right]').click(); await wait(page, 900);
    const vn = await S(page, (st) => { const n = st.notes.find((x) => x.title === 'Nota de voz'); return n && { id: n.id, cat: n.catId, body: n.body, au: (n.audioIds || []).length, dur: n.audioDurs?.[n.audioIds[0]] }; });
    assert(vn && vn.cat === null && vn.body === '' && vn.au === 1 && vn.dur > 800 && await noteCount(page) === n0 + 1, `"Salvar" para e cria a nota só com o áudio, em "Sem categoria" (${J(vn)})`);
    const group = v.locator('section.tcat', { hasText: 'Sem categoria' });
    assert((await group.locator('.ncard').first().getAttribute('data-id')) === vn.id, 'no topo do grupo');
    assert(/\d:\d\d/.test(await group.locator('.ncard').first().locator('.l2-ndur').innerText()) && await group.locator('.ncard').first().locator('.l2-ndur svg').count() === 1, `com 🎙 e a duração ("${(await group.locator('.l2-ndur').first().innerText()).trim()}")`);
    assert(!(await toastShown(page)) && await page.locator('.sheet-wrap.open').count() === 0, 'sem aviso, e nada mais aberto (2 toques no total)');
    await shot(page, 'nota-de-voz-393');
    await group.locator('.ncard').first().click(); await wait(page, 600);
    assert(await top(page).locator('.note-audios .aud').count() === 1 && await top(page).locator('input[name=title]').inputValue() === 'Nota de voz', 'tocar nela abre o editor (com o áudio) para pôr título, texto ou categoria');
    await top(page).locator('[data-sheet=left]').click(); await wait(page, 500);
    // categoria filtrada
    await v.locator('[data-fdrop=cat]').click(); await wait(page, 200);
    await v.locator('.fmenu .fopt', { hasText: 'Filosofia' }).click(); await v.locator('[data-fclose]').click(); await wait(page, 250);
    await v.locator('.l2-mic').click(); await wait(page, 1100);
    await top(page).locator('[data-sheet=right]').click(); await wait(page, 900);
    const fil = await S(page, (st) => { const f = st.cats.find((c) => c.name === 'Filosofia'); const ns = st.notes.filter((x) => x.title === 'Nota de voz'); return { f: f.id, last: ns.sort((a, b) => b.createdAt - a.createdAt)[0].catId }; });
    assert(fil.last === fil.f && (await v.locator('section.tcat', { hasText: 'Filosofia' }).locator('.ncard').first().innerText()).includes('Nota de voz'), 'com uma categoria filtrada, vai para ela (no topo)');
    await v.locator('[data-act=clear-facets]').click(); await wait(page, 250);
    // duas categorias filtradas: Sem categoria
    await v.locator('[data-fdrop=cat]').click(); await wait(page, 200);
    await v.locator('.fmenu .fopt', { hasText: 'Filosofia' }).click(); await v.locator('.fmenu .fopt', { hasText: 'Trabalho' }).click(); await v.locator('[data-fclose]').click(); await wait(page, 250);
    await v.locator('.l2-mic').click(); await wait(page, 1100);
    await top(page).locator('[data-sheet=right]').click(); await wait(page, 900);
    assert(await S(page, (st) => st.notes.filter((x) => x.title === 'Nota de voz').sort((a, b) => b.createdAt - a.createdAt)[0].catId) === null, 'com mais de uma categoria filtrada: "Sem categoria"');
    await v.locator('[data-act=clear-facets]').click(); await wait(page, 250);
    // ↶
    const before = await noteCount(page);
    await undo(page); await wait(page, 300);
    assert(await noteCount(page) === before - 1, '↶ desfaz a nota de voz');
    // Cancelar descarta
    const n1 = await noteCount(page);
    await v.locator('.l2-mic').click(); await wait(page, 1000);
    await top(page).locator('[data-sheet=left]').click(); await wait(page, 600);
    assert(await noteCount(page) === n1 && await page.locator('.sheet-wrap.open').count() === 0, '"Cancelar" descarta: nada é criado');
    // acompanha o +
    await page.evaluate(() => { document.querySelector('[data-view=notes] > .fab').hidden = true; }); await wait(page, 300);
    assert(await v.locator('.l2-mic').evaluate((b) => b.classList.contains('l2-off') && getComputedStyle(b).pointerEvents === 'none'), 'o 🎙 some junto com o +');
    await page.evaluate(() => { document.querySelector('[data-view=notes] > .fab').hidden = false; }); await wait(page, 300);
    assert(await v.locator('.l2-mic').evaluate((b) => !b.classList.contains('l2-off')), '… e volta junto com ele');

    console.log('Notas: editor (📷 🎙 no topo)');
    await v.locator('.fab').click(); await wait(page, 700);
    const ed = top(page);
    const media = await ed.locator('.l2-nrow > .l2-nmedia > .l2-nmb').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [b.dataset.act, Math.round(r.width), Math.round(r.height)]; }));
    assert(J(media) === J([['add-photo', 36, 32], ['add-audio', 36, 32]]), `📷 e 🎙 de 36×32 no começo da fileira de categorias: ${J(media)}`);
    const tb = await ed.locator('input[name=title]').boundingBox(); const rb = await ed.locator('.l2-nrow').boundingBox();
    assert(rb.y >= tb.y + tb.height - 1 && rb.y - (tb.y + tb.height) < 20, 'logo abaixo do título');
    assert(await ed.locator('.note-ph-add').count() === 0, 'os botões grandes Foto/Áudio do fim saíram (viraram os ícones de cima)');
    await ed.locator('textarea[name=body]').fill(Array.from({ length: 40 }, (_, i) => `Linha ${i + 1} do texto da nota`).join('\n'));
    await ed.locator('.sheet-body').evaluate((b) => { b.scrollTop = b.scrollHeight; }); await wait(page, 200);
    const sb = await ed.locator('.sheet-body').boundingBox(); const rb2 = await ed.locator('.l2-nrow').boundingBox();
    assert(rb2.y >= sb.y - 1 && rb2.y <= sb.y + 6, 'com o texto rolado (teclado aberto), 📷 🎙 continuam à vista, presos no topo');
    await shot(page, 'editor-rolado-393');
    await ed.locator('.l2-nmb[data-act=add-audio]').click(); await wait(page, 1300);
    assert(await top(page).locator('[data-sheet=right]').innerText() === 'Usar' && /Gravando… “Usar” para e põe na nota/.test(await top(page).locator('.rec-hint').innerText()), 'o 🎙 do editor também abre já gravando');
    await top(page).locator('[data-sheet=right]').click(); await wait(page, 900);
    assert(await ed.locator('.note-audios .aud').count() === 1, '"Usar" anexa o áudio à nota (embaixo do texto)');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), ed.locator('.l2-nmb[data-act=add-photo]').click()]);
    await chooser.setFiles({ name: 'foto.png', mimeType: 'image/png', buffer: PNG }); await wait(page, 800);
    const phb = await ed.locator('.note-photos .note-ph').boundingBox(); const tab2 = await ed.locator('textarea[name=body]').boundingBox();
    assert(phb && phb.y > tab2.y, '📷 abre as fotos; a foto aparece embaixo do texto');
    await ed.locator('.sheet-body').evaluate((b) => { b.scrollTop = 0; }); await wait(page, 150);
    await shot(page, 'editor-393');
    await ed.locator('[data-sheet=right]').click(); await wait(page, 800);
    assert(await S(page, (st) => { const n = st.notes.find((x) => /Linha 1 do texto/.test(x.body)); return !!n && n.audioIds.length === 1 && n.photoIds.length === 1; }), 'nota salva com o texto, o áudio e a foto');
    await ctx.close();
  }

  // ======================= Notas: sem permissão / sem gravador =======================
  {
    console.log('Notas: o iPhone não deixa gravar');
    const { ctx, page } = await open(393, 852, { init: () => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('negado', 'NotAllowedError')); } });
    await seedNotes(page);
    await tab(page, 'notes');
    const n0 = await noteCount(page);
    await page.locator('[data-view=notes] .l2-mic').click(); await wait(page, 700);
    assert(/Sem acesso ao microfone/.test(await page.locator('.alert-wrap.open .alert-title').innerText()), 'aparece a mesma explicação de hoje');
    await page.locator('.alert-wrap.open .alert-btn').click(); await wait(page, 300);
    assert(/Toque para gravar/.test(await top(page).locator('.rec-hint').innerText()), 'o gravador fica no "Toque para gravar" de hoje');
    await top(page).locator('[data-sheet=left]').click(); await wait(page, 500);
    assert(await noteCount(page) === n0, 'nada é criado');
    await ctx.close();
  }
  {
    console.log('Notas: aparelho sem gravador');
    const { ctx, page } = await open(393, 852, { init: () => { window.MediaRecorder = undefined; } });
    await seedNotes(page);
    await tab(page, 'notes');
    const n0 = await noteCount(page);
    await page.locator('[data-view=notes] .l2-mic').click(); await wait(page, 500);
    assert(/Gravação não disponível/.test(await page.locator('.alert-wrap.open .alert-title').innerText()) && await page.locator('.sheet-wrap.open').count() === 0, 'explicação de hoje, sem abrir o gravador');
    await page.locator('.alert-wrap.open .alert-btn').click(); await wait(page, 300);
    assert(await noteCount(page) === n0, 'nada é criado');
    await ctx.close();
  }

  // ======================= 320 e 375 pt =======================
  for (const [w, h] of [[320, 568], [375, 667]]) {
    console.log(`Tela de ${w} pt`);
    const { ctx, page } = await open(w, h);
    await seedTasks(page);
    const D = await dates(page);
    await tab(page, 'tasks');
    const v = page.locator('[data-view=tasks]');
    const fits = await v.locator('.tcat-h').evaluateAll((hs) => hs.every((x) => { const tag = x.querySelector('.l2-ctag'); const add = x.querySelector('.tcat-add'); return !tag || tag.getBoundingClientRect().right <= add.getBoundingClientRect().left + 0.5; }));
    assert(fits, 'etiquetas das categorias inteiras (não passam do +)');
    const dueFit = await v.locator('.l2-due').evaluateAll((bs) => bs.map((b) => {
      const r = b.getBoundingClientRect(); const row = b.closest('.trow');
      const limit = Math.min(row.getBoundingClientRect().right, ...[...row.querySelectorAll(':scope > .tsub-tg, :scope > .tgl')].map((e) => e.getBoundingClientRect().left));
      return [b.textContent.trim(), r.right <= limit + 0.5];
    }));
    assert(dueFit.every((x) => x[1]), `prazos inteiros, antes dos botões da direita: ${J(dueFit.map((x) => x[0]))}`);
    await shot(page, `todo-${w}`);
    await v.locator('.fab').click(); await wait(page, 350);
    const bb = await box(page, '.l2-tb'); const go = await box(page, '.l2-tb-go'); const inp = await box(page, '.l2-tb-in'); const cat = await box(page, '.l2-tb-cat');
    assert(bb.x >= 0 && bb.x + bb.width <= w && go.x + go.width <= bb.x + bb.width - 4 && inp.width >= 90 && cat.x >= bb.x, `barra inteira: categoria, campo (${Math.round(inp.width)} px) e ↑ à vista`);
    await shot(page, `barra-${w}`);
    if (w === 375) {
      // "Reduzir movimento": nada anima (a barra só aparece; o destaque fica parado 1 s)
      await page.keyboard.press('Escape'); await wait(page, 300);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await v.locator('.fab').click(); await wait(page, 120);
      const tr = await page.locator('.l2-tb').evaluate((b) => parseFloat(getComputedStyle(b).transitionDuration) || 0);
      await page.keyboard.type('Sem movimento'); await page.keyboard.press('Enter'); await wait(page, 150);
      const fl = await v.locator('.trow.l2-flash').evaluate((r) => ({ anim: getComputedStyle(r).animationName, shadow: getComputedStyle(r).boxShadow }));
      assert(tr < 0.01 && fl.anim === 'none' && /inset/.test(fl.shadow), `com "Reduzir movimento": sem animação (barra ${tr}s; destaque parado: ${fl.anim})`);
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      // trocar de aba fecha a barra (o texto fica guardado)
      await page.keyboard.type('Guardado');
      await page.evaluate(() => document.dispatchEvent(new CustomEvent('ag:show', { detail: { id: 'agenda' } }))); await wait(page, 100);
      assert(await page.locator('.l2-tb-wrap:not(.closing)').count() === 0, 'trocar de aba fecha a barra');
      await wait(page, 300);
      await v.locator('.fab').click(); await wait(page, 300);
      assert(await page.locator('.l2-tb-in').inputValue() === 'Guardado', '… e o texto volta ao abrir de novo');
      await page.locator('.l2-tb-in').fill('');
    }
    await page.locator('.l2-tb-cat').click(); await wait(page, 200);
    const mb = await box(page, '.l2-tb-menu');
    assert(mb.x >= 0 && mb.x + mb.width <= w && mb.y >= 0, 'menu de categoria inteiro na tela');
    await page.keyboard.press('Escape'); await wait(page, 300);
    // menu do prazo perto do fim da tela: abre para cima
    await page.evaluate(() => { const b = [...document.querySelectorAll('[data-view=tasks] .l2-due')].pop(); const vw = b.closest('.view'); vw.scrollTop += b.getBoundingClientRect().top - (innerHeight - 120); });
    await wait(page, 200);
    const last = v.locator('.l2-due').last();
    const ab = await last.boundingBox();
    await last.click(); await wait(page, 300);
    const db = await box(page, '.l2-dm'); const tabTop = (await box(page, '.tabbar')).y;
    assert(db.y + db.height <= ab.y + 1 && db.y >= 0 && db.x >= 0 && db.x + db.width <= w && db.y + db.height <= tabTop, `sem espaço embaixo, o menu abre para cima, inteiro na tela (${Math.round(db.y)}–${Math.round(db.y + db.height)}, abas em ${Math.round(tabTop)})`);
    await shot(page, `menu-prazo-${w}`);
    await page.locator('.l2-dm-scrim').click({ position: { x: 5, y: 5 } }); await wait(page, 300);
    void D;
    await seedNotes(page);
    await tab(page, 'notes');
    const mic = await box(page, '[data-view=notes] .l2-mic'); const fab = await box(page, '[data-view=notes] .fab');
    assert(mic.x >= 0 && fab.x + fab.width <= w && Math.abs(fab.x - (mic.x + mic.width) - 22) <= 1, '🎙 e + inteiros, lado a lado');
    await shot(page, `notas-${w}`);
    await page.locator('[data-view=notes] .fab').click(); await wait(page, 700);
    const media = await top(page).locator('.l2-nmb').evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().right));
    const chip0 = await top(page).locator('.note-cats .chip').first().boundingBox();
    assert(media.every((r) => r <= w) && chip0.x >= media[1], '📷 🎙 e a primeira categoria à vista no editor');
    await shot(page, `editor-${w}`);
    await top(page).locator('[data-sheet=left]').click(); await wait(page, 500);
    await ctx.close();
  }

  // ======================= Layout 1: nada disso =======================
  {
    console.log('Layout 1: como sempre');
    const { ctx, page } = await open(393, 852, { layout: '1' });
    await seedTasks(page);
    await tab(page, 'tasks');
    const v = page.locator('[data-view=tasks]');
    const cats = await v.locator('[data-act=cats]').first().innerHTML();
    assert(cats.includes(SLIDERS) && !cats.includes(TAG), 'Categorias com o ícone de sempre');
    assert(await v.locator('[data-fdrop=now]').count() === 0 && await v.locator('.l2-ctag').count() === 0 && await v.locator('.l2-due').count() === 0, 'sem "Para já", sem etiquetas, prazo como texto');
    assert(/^até /.test((await v.locator('.trow', { hasText: 'Ler O Mestre' }).locator('.tdue').innerText()).trim()), 'prazo longe: "até …", como sempre');
    await v.locator('.fab').click(); await wait(page, 600);
    assert(await page.locator('.l2-tb-wrap').count() === 0 && /Nova tarefa/.test(await top(page).locator('.sheet-title').innerText()), 'o + abre o formulário de sempre');
    await top(page).locator('[data-sheet=left]').click(); await wait(page, 500);
    const cursoId = (await task(page, 'Curso de fotografia')).id;
    await v.locator(`[data-act=sub-add][data-id="${cursoId}"]`).click(); await wait(page, 600);
    assert(await page.locator('.l2-tb-wrap').count() === 0 && /Nova etapa/.test(await top(page).locator('.sheet-title').innerText()), '"+ Etapa" abre o formulário de sempre');
    await top(page).locator('[data-sheet=left]').click(); await wait(page, 500);
    await seedNotes(page);
    await tab(page, 'notes');
    assert(await page.locator('.l2-mic').count() === 0, 'Notas sem o 🎙 ao lado do +');
    await page.locator('[data-view=notes] .fab').click(); await wait(page, 700);
    assert(await top(page).locator('.note-ph-add').count() === 2 && await top(page).locator('.l2-nrow').count() === 0, 'editor com Foto e Áudio embaixo, como sempre');
    await top(page).locator('[data-act=add-audio]').click(); await wait(page, 600);
    assert(/Toque para gravar/.test(await top(page).locator('.rec-hint').innerText()) && await top(page).locator('[data-sheet=right]').innerText() === 'Usar', 'o gravador espera o toque, com "Usar"');
    await ctx.close();
  }

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
