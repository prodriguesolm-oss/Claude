// Layout 2 (e a pele moderna, que o Layout 3 também usa), no iPhone emulado — o que a revisão independente achou:
//  1) cabeçalho encolhido: um toque nas frestas do vidro (entre a busca e os filtros, na margem de baixo) não aciona
//     nada da lista escondida atrás dele; logo abaixo do vidro, o toque continua chegando na lista;
//  2) a "espiada" da dica de deslizar mostra a bandeja sem deixar tocar nela: um toque na linha abre o local;
//  3) iPhone de 320pt: o ⚙ da Agenda cabe na tela; iPhone de 375pt: os nomes das 7 abas não ficam cortados;
//  4) contagens, datas e avisos com o contraste do texto secundário (--text2), não o do enfeite (--text3).
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/layout2-toques.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-l2toques-'));
const BASE = new URL(process.env.APP_URL || 'http://localhost:8765/');
BASE.searchParams.set('layout', '2');
const APP_URL = BASE.toString();
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  const open = async (viewport) => {
    const ctx = await browser.newContext({ ...devices['iPhone 15'], ...(viewport ? { viewport } : {}), deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await page.goto(APP_URL, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    return { ctx, page };
  };
  const S = (page, fn, arg) => page.evaluate(async ([src, a]) => { const { state } = await import('./js/store.js'); return (0, eval)(src)(state, a); }, [fn.toString(), arg]);

  // ---------- 1) cabeçalho encolhido: o vidro segura o toque ----------
  console.log('Cabeçalho encolhido');
  {
    const { ctx, page } = await open();
    await page.evaluate(async () => {
      localStorage.setItem('agentonator.l2.swipeHint', '3');
      const s = await import('./js/store.js');
      await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
      const c = await s.saveCat({ scope: 'task', name: 'Casa' });
      for (let i = 1; i <= 26; i++) await s.saveTask({ title: `Tarefa ${i}`, catId: c.id });
      for (let i = 1; i <= 24; i++) await s.savePlace({ name: `Mirante ${i}`, category: 'aventura' });
    });
    await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(500);
    for (const [tab, view] of [['tasks', 'tasks'], ['explore', 'explore']]) {
      await page.click(`.tabbar .tab[data-tab=${tab}]`); await page.waitForTimeout(500);
      await page.evaluate((v) => { document.querySelector(`#views > [data-view=${v}]`).scrollTop = 320; }, view);
      await page.waitForTimeout(500);
      const geo = await page.evaluate((v) => {
        const sec = document.querySelector(`#views > [data-view=${v}]`);
        const h = [...sec.querySelectorAll('header.vh')].find((x) => x.offsetParent);
        const hr = h.getBoundingClientRect();
        const glassBottom = hr.bottom - (parseFloat(getComputedStyle(h).getPropertyValue('--l2-t')) || 0);
        const search = h.querySelector('.search, input[type=search]')?.getBoundingClientRect();
        const pills = h.querySelector('.fbar, .chips, .pills, [data-fdrop]')?.closest('div')?.getBoundingClientRect();
        // pontos dentro do vidro que não são controle, longe da borda de baixo (perto dela o toque do dedo é "puxado"
        // para o que está à vista logo abaixo, como no iPhone): a fresta entre a busca e os filtros e a margem do lado
        const pts = [];
        if (search && pills && pills.top > search.bottom + 2) pts.push([60, (search.bottom + pills.top) / 2]);
        if (search) pts.push([6, (search.top + search.bottom) / 2]);
        const edge = [60, glassBottom - 4]; // a margem de baixo do vidro: clique exato (sem o "puxão" do toque)
        const hits = [...pts, edge].map(([x, y]) => { const el = document.elementFromPoint(x, y); return { y: Math.round(y), inHeader: !!el?.closest('header.vh'), row: !!el?.closest('.row, .trow, .td-task') }; });
        const below = document.elementFromPoint(60, glassBottom + 6);
        return { scrolled: sec.classList.contains('l2-scrolled'), pts, edge, hits, belowInHeader: !!below?.closest('header.vh') };
      }, view);
      assert(geo.scrolled, `${view}: rolou e o cabeçalho encolheu`);
      assert(geo.hits.every((h) => h.inHeader && !h.row), `${view}: toque nas frestas do vidro fica no cabeçalho (${J(geo.hits)})`);
      assert(!geo.belowInHeader, `${view}: logo abaixo do vidro o toque chega na lista`);
      const before = await S(page, (s) => [s.tasks.filter((t) => t.done).length, s.places.filter((p) => p.visited || p.isDate || p.favorite).length]);
      assert(geo.pts.length >= 2, `${view}: achou as frestas do vidro para tocar`);
      for (const [x, y] of geo.pts) { await page.touchscreen.tap(x, y); await page.waitForTimeout(450); }
      await page.mouse.click(geo.edge[0], geo.edge[1]); await page.waitForTimeout(450);
      const after = await S(page, (s) => [s.tasks.filter((t) => t.done).length, s.places.filter((p) => p.visited || p.isDate || p.favorite).length]);
      const sheets = await page.locator('#overlays .sheet-wrap.open').count();
      assert(J(before) === J(after) && sheets === 0, `${view}: tocar ali não marca nada nem abre nada escondido`);
      await page.screenshot({ path: path.join(SHOTS, `1-${view}-encolhido.png`) });
    }
    await ctx.close();
  }

  // ---------- 2) a espiada da dica não aceita toques na bandeja ----------
  console.log('Espiada da dica de deslizar');
  {
    const { ctx, page } = await open();
    await page.evaluate(async () => {
      localStorage.removeItem('agentonator.l2.swipeHint');
      const s = await import('./js/store.js');
      await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
      for (const n of ['Museu do Amanhã', 'Parque Lage', 'Pedra da Gávea', 'Arpoador']) await s.savePlace({ name: n, category: 'cultura' });
    });
    await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(400);
    await page.click('.tabbar .tab[data-tab=explore]');
    let peek = null;
    for (let i = 0; i < 40 && !peek; i++) {
      await page.waitForTimeout(50);
      peek = await page.evaluate(() => {
        const r = document.querySelector('[data-view=explore] .row.l2-open.l2-peek');
        if (!r) return null;
        const b = r.getBoundingClientRect();
        const x = b.right - 30; const y = b.top + b.height / 2;
        const el = document.elementFromPoint(x, y);
        return { name: r.querySelector('.row-title')?.textContent.trim(), x, y, onTray: !!el?.closest('.tgls'), trayPE: getComputedStyle(r.querySelector('.tgls.v')).pointerEvents };
      });
    }
    assert(peek, 'nas primeiras visitas ao Explorar, a 1ª linha dá uma espiada na bandeja');
    assert(!peek.onTray && peek.trayPE === 'none', `durante a espiada a bandeja não recebe toques (${J(peek)})`);
    await page.touchscreen.tap(peek.x, peek.y); await page.waitForTimeout(800);
    const p = await S(page, (s, n) => { const x = s.places.find((q) => q.name === n); return [!!x.visited, !!x.isDate, !!x.favorite, !!x.liked]; }, peek.name);
    assert(J(p) === J([false, false, false, false]), `um toque ali durante a espiada não marca nada em "${peek.name}"`);
    assert(await page.locator('#overlays .sheet-wrap.open .place-sheet').count() === 1, '…e abre o local, como um toque normal');
    await ctx.close();
  }

  // ---------- 3) telas estreitas ----------
  console.log('Telas estreitas');
  {
    const { ctx, page } = await open({ width: 320, height: 568 });
    const g = await page.evaluate(() => { const b = document.querySelector('[data-view=agenda] [data-act=settings]').getBoundingClientRect(); return { l: b.left, r: b.right, w: innerWidth }; });
    assert(g.r <= g.w && g.l >= 0, `320pt: o ⚙ da Agenda inteiro na tela (${Math.round(g.l)}–${Math.round(g.r)} de ${g.w})`);
    await page.screenshot({ path: path.join(SHOTS, '3-agenda-320.png') });
    await ctx.close();
  }
  for (const w of [375, 390, 393]) {
    const { ctx, page } = await open({ width: w, height: 760 });
    const cut = await page.evaluate(() => [...document.querySelectorAll('.tabbar .tab span')].filter((s) => s.scrollWidth > s.clientWidth + 0.5).map((s) => s.textContent));
    assert(cut.length === 0, `${w}pt: os nomes das 7 abas inteiros${cut.length ? ` (cortados: ${cut.join(', ')})` : ''}`);
    if (w === 375) await page.screenshot({ path: path.join(SHOTS, '3-abas-375.png') });
    await ctx.close();
  }

  // ---------- 4) contraste ----------
  console.log('Contraste dos textos informativos');
  {
    const { ctx, page } = await open();
    await page.evaluate(async () => { const s = await import('./js/store.js'); await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() }); await s.saveCommitment({ name: 'Terapia', kind: 'weekly', slots: [{ id: 't', days: [2], startMin: 19 * 60, endMin: 20 * 60 }] }); });
    await page.click('.tabbar .tab[data-tab=commitments]'); await page.waitForTimeout(500);
    const c = await page.evaluate(() => {
      const probe = document.createElement('span'); probe.style.color = 'var(--text2)'; document.body.append(probe);
      const t2 = getComputedStyle(probe).color; probe.remove();
      const el = document.querySelector('[data-view=commitments] .vh-count');
      return { t2, count: el ? getComputedStyle(el).color : null };
    });
    assert(c.count === c.t2, `contagem do cabeçalho em --text2 (${c.count})`);
    await ctx.close();
  }

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
