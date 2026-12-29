// Layout 2 — Moderno (iPhone emulado, toques simulados):
//  1) barra de abas flutuante: solta do fundo, cantos redondos, as 7 abas cabem sem deslizar
//  2) ⚙ em todas as telas (também nos dois lados do Explorar e em Afazeres) abre os Ajustes, com "Aparência"
//     e o Layout 2 marcado; a linha de navegação é sempre a 1ª do cabeçalho e nunca se repete
//  3) título grande que encolhe ao rolar (o compacto aparece) sem a rolagem pular
//  4) Explorar: ícones do que está marcado no lugar dos botões; deslizar a linha para a esquerda mostra
//     ★ 👍 ♥ ✓; tocar na ★ da bandeja favorita sem abrir a ficha; toque simples abre a ficha; deslizar não abre;
//     tocar fora / rolar fecha a linha aberta; dica nas primeiras vezes
//  5) voltar para o Layout 1 pelos Ajustes: recarrega no visual clássico
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:
//      APP_URL='http://localhost:8765/?layout=2' node tests/layout2.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-layout2-'));
const BASE = process.env.APP_URL || 'http://localhost:8765/?layout=2';
const APP_URL = /[?&]layout=/.test(BASE) ? BASE : `${BASE}${BASE.includes('?') ? '&' : '?'}layout=2`;
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const cdp = await ctx.newCDPSession(page);
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `layout2-${n}.png`) });
  const S = (fn, arg) => page.evaluate(async ([src, a]) => { const { state } = await import('./js/store.js'); return (0, eval)(src)(state, a); }, [fn.toString(), arg]);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  async function swipe(x0, y0, dx, { steps = 10, dy = 0 } = {}) {
    await touch('touchStart', x0, y0);
    for (let i = 1; i <= steps; i++) { await touch('touchMove', x0 + (dx * i) / steps, y0 + (dy * i) / steps); await wait(18); }
    await touch('touchEnd');
    await wait(650);
  }
  const sheetOpen = () => page.locator('.sheet-wrap.open').count();
  const closeSheet = async () => { await page.locator('.sheet-wrap.open').last().locator('[data-sheet=left]:visible, [data-act=close]:visible').first().click(); await wait(500); };
  const explore = page.locator('#views > [data-view=explore]');
  const places = page.locator('[data-pane=places]');
  const row = (name) => places.locator('.row', { hasText: name });
  const center = async (loc) => { const b = await loc.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const toView = (loc) => loc.evaluate((el) => el.scrollIntoView({ block: 'center' }));

  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  assert(await page.evaluate(() => document.documentElement.dataset.layout) === '2', 'abre no Layout 2 (?layout=2)');
  await page.evaluate(async () => {
    localStorage.removeItem('agentonator.l2.swipeHint');
    const s = await import('./js/store.js');
    await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
    const a = await s.savePlace({ name: 'Bar Astor', category: 'bares', favorite: true, liked: true });
    await s.savePlace({ name: 'Museu do Amanhã', category: 'cultura', disliked: true });
    await s.savePlace({ name: 'Pedra da Gávea', category: 'aventura', isDate: true });
    await s.savePlace({ name: 'Theatro Municipal', category: 'cultura' });
    await s.savePlace({ name: 'Parque Lage', category: 'cultura' });
    await s.savePlace({ name: 'Jardim Botânico', category: 'outros', visited: true });
    for (let i = 1; i <= 8; i++) await s.savePlace({ name: `Mirante ${i}`, category: 'aventura' });
    await s.saveEvent({ name: 'Show no Circo Voador', placeId: a.id, favorite: true, start: null, end: null });
    await s.saveEvent({ name: 'Feira de vinil', placeId: a.id, start: null, end: null });
    await s.saveCommitment({ name: 'Trabalho', kind: 'weekly', slots: [{ id: 'w', days: [1, 2, 3, 4, 5], startMin: 13 * 60, endMin: 18 * 60 }] });
  });
  await page.reload({ waitUntil: 'networkidle' });
  await wait(700);

  // ---------- 1) barra flutuante ----------
  console.log('Barra de abas flutuante');
  const bar = await page.locator('.tabbar').evaluate((el) => {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    const tabs = [...el.querySelectorAll('.tab')].map((t) => { const b = t.getBoundingClientRect(); return { l: b.left, r: b.right, label: t.textContent.trim(), clipped: (t.querySelector('span')?.scrollWidth || 0) > (t.querySelector('span')?.clientWidth || 0) + 1 }; });
    return { gap: innerHeight - r.bottom, left: r.left, right: innerWidth - r.right, radius: parseFloat(cs.borderTopLeftRadius), sw: el.scrollWidth, cw: el.clientWidth, l: r.left, r: r.right, tabs, fade: getComputedStyle(document.querySelector('.tabbar-fade.r')).display };
  });
  assert(bar.gap > 0 && bar.left > 0 && bar.right > 0, `solta das bordas (embaixo ${Math.round(bar.gap)}px, lados ${Math.round(bar.left)}/${Math.round(bar.right)}px)`);
  assert(bar.radius >= 24, `cantos redondos (${bar.radius}px)`);
  assert(bar.tabs.length === 7 && bar.sw <= bar.cw + 1, `as 7 abas cabem sem deslizar (${bar.sw} ≤ ${bar.cw})`);
  assert(bar.tabs.every((t) => t.l >= bar.l - 0.5 && t.r <= bar.r + 0.5 && !t.clipped), `todas inteiras à vista: ${bar.tabs.map((t) => t.label).join(' · ')}`);
  assert(bar.fade === 'none', 'sem o esmaecido de "tem mais abas"');
  const fabGap = await page.evaluate(() => document.querySelector('.tabbar').getBoundingClientRect().top - document.querySelector('[data-view=agenda] .fab').getBoundingClientRect().bottom);
  assert(fabGap >= 8, `o + fica acima da barra (${Math.round(fabGap)}px de folga)`);
  await shot('1-agenda');

  // ---------- 2) ⚙ em todas as telas ----------
  console.log('Ajustes (⚙) em todas as telas');
  const openAjustes = async (label, gear) => {
    await gear.click(); await wait(600);
    const s = page.locator('.sheet-wrap.open .settings-sheet');
    assert(await s.count() === 1, `${label}: ⚙ abre os Ajustes`);
    const ap = await s.locator('.group-label', { hasText: 'Aparência' }).count();
    const checked = await s.locator('[data-layout-pick="2"] .i').count();
    const others = await s.locator('[data-layout-pick="1"] .i, [data-layout-pick="3"] .i').count();
    assert(ap === 1 && checked === 1 && others === 0, `${label}: "Aparência" com o Layout 2 marcado`);
    await closeSheet();
  };
  const navOk = () => page.evaluate(() => [...document.querySelectorAll('#views header.vh')].every((h) => h.firstElementChild?.classList.contains('l2-nav') && h.querySelectorAll(':scope > .l2-nav').length === 1));
  const ag = page.locator('[data-view=agenda] .ag-tools [data-act=settings]');
  assert(await ag.count() === 1 && await ag.getAttribute('data-l2-gear') === '1' && (await page.locator('[data-view=agenda] .ag-tools button').count()) === 2, 'Agenda: o botão de Ajustes de sempre, agora com ⚙ (nenhum botão a mais)');
  await openAjustes('Agenda', ag);
  await page.locator('.ag-head [data-mode=todos]').click(); await wait(500);
  await openAjustes('Afazeres', page.locator('[data-view=agenda] .ag-todos header.vh .l2-gear'));
  await page.locator('.ag-todos [data-mode=day]').click(); await wait(400);
  const tabsIds = ['explore', 'commitments', 'history', 'summary', 'tasks', 'notes'];
  for (const id of tabsIds) {
    await page.click(`.tab[data-tab=${id}]`); await wait(450);
    await openAjustes(id === 'explore' ? 'Explorar (Locais)' : id, page.locator(`#views > [data-view=${id}] header.vh:visible .l2-gear`));
    if (id === 'explore') {
      await page.click('[data-act=side][data-side=events]:visible'); await wait(400);
      await openAjustes('Explorar (Eventos)', page.locator('[data-pane=events] header.vh .l2-gear'));
      await page.click('[data-act=side][data-side=places]:visible'); await wait(400);
    }
  }
  assert(await navOk(), 'em cada cabeçalho a linha de navegação é a 1ª e aparece uma vez só');
  // redesenhos (busca, filtros, mudanças nos dados) não duplicam nem tiram a linha de navegação
  await page.click('.tab[data-tab=tasks]'); await wait(300);
  await page.locator('[data-view=tasks] input[name=q]').fill('x'); await wait(200);
  await page.locator('[data-view=tasks] input[name=q]').fill(''); await wait(200);
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.saveCat({ scope: 'task', name: 'Livros' }); });
  await wait(300);
  assert(await navOk(), 'depois de buscar e de mudar os dados: continua uma só, no lugar');
  await page.evaluate(async () => { const m = await import('./js/layout2.js'); m.initLayout2({ layout: '2', current: () => 'tasks' }); });
  await wait(300);
  assert(await navOk() && await page.locator('[data-view=tasks] .l2-gear').count() === 1, 'chamar initLayout2 de novo não duplica nada');
  const compact = await page.evaluate(() => [...document.querySelectorAll('#views header.vh .l2-nav-t')].map((x) => x.textContent));
  assert(['Explorar', 'Compromissos', 'Histórico', 'Resumo', 'To do', 'Diário e Notas', 'Afazeres'].every((t) => compact.includes(t)), `títulos compactos: ${compact.join(', ')}`);

  // ---------- 3) título que encolhe ----------
  console.log('Título grande que encolhe ao rolar');
  await page.click('.tab[data-tab=explore]'); await wait(450);
  const st0 = await explore.evaluate((el) => ({ on: el.classList.contains('l2-scrolled'), t: getComputedStyle(el.querySelector('[data-pane=places] .l2-nav-t')).opacity }));
  assert(!st0.on && st0.t === '0', 'no topo: título grande, sem o compacto');
  await explore.evaluate((el) => { el.scrollTop = 160; }); await wait(500);
  const st1 = await explore.evaluate((el) => {
    const h = el.querySelector('[data-pane=places] header.vh');
    const nav = h.querySelector('.l2-nav').getBoundingClientRect();
    const search = h.querySelector('.search').getBoundingClientRect();
    return { on: el.classList.contains('l2-scrolled'), t: getComputedStyle(h.querySelector('.l2-nav-t')).opacity, big: getComputedStyle(h.querySelector('.l2-big')).opacity, top: el.scrollTop, gap: search.top - nav.bottom, navTop: nav.top };
  });
  assert(st1.on && st1.t === '1' && st1.big === '0', 'rolando: .l2-scrolled, título compacto à vista e o grande some');
  assert(st1.top === 160 && st1.gap >= 0 && st1.gap < 12 && Math.abs(st1.navTop) < 1, `a rolagem não pula (${st1.top}px) e a busca para logo abaixo da linha de navegação (${Math.round(st1.gap)}px)`);
  await shot('2-explorar-rolado');
  await places.locator('input[name=q]').click(); await wait(200);
  assert(await page.evaluate(() => document.activeElement?.name === 'q' && document.activeElement.closest('[data-pane=places]') !== null), 'encolhido: a busca continua à mão (o toque chega no campo)');
  await page.evaluate(() => document.activeElement?.blur()); await wait(200);
  await explore.evaluate((el) => { el.scrollTop = 0; }); await wait(450);
  assert(!(await explore.evaluate((el) => el.classList.contains('l2-scrolled'))), 'de volta ao topo: o título grande volta');

  // ---------- 4) Explorar: ícones de estado e deslizar ----------
  console.log('Explorar: ícones de estado e ações por deslizar');
  const glyphs = async (name) => row(name).locator('.l2-glyphs .l2-g').evaluateAll((els) => els.map((e) => [...e.classList].find((c) => c.startsWith('l2-g-')).slice(5)));
  assert(J(await glyphs('Bar Astor')) === J(['star', 'like']), 'Bar Astor (favorito + gostei): ★ 👍');
  assert(J(await glyphs('Museu do Amanhã')) === J(['dislike']), 'Museu do Amanhã (não gostei): 👎');
  assert(J(await glyphs('Pedra da Gávea')) === J(['heart']), 'Pedra da Gávea (date): ♥');
  assert(J(await glyphs('Jardim Botânico')) === J(['check']), 'Jardim Botânico (visitado): ✓');
  assert((await row('Theatro Municipal').locator('.l2-glyphs').count()) === 0, 'Theatro Municipal (nada marcado): sem ícones');
  const rest = await row('Theatro Municipal').evaluate((el) => ({ op: getComputedStyle(el.querySelector('.tgls')).opacity, w: el.querySelector('.thumb').getBoundingClientRect().width }));
  assert(rest.op === '0' && rest.w >= 60, `parada: os botões ficam escondidos e a foto é maior (${rest.w}px)`);
  const hint = await page.evaluate(() => [document.getElementById('toast')?.textContent || '', localStorage.getItem('agentonator.l2.swipeHint')]);
  assert(/deslize um local para a esquerda e marque/i.test(hint[0]) && hint[1] === '1', `1ª visita: dica de deslizar ("${hint[0]}")`);

  // deslizar Theatro Municipal para a esquerda
  const tm = row('Theatro Municipal');
  await toView(tm); await wait(300);
  let [x, y] = await center(tm);
  await swipe(x + 120, y, -200);
  const op = await tm.evaluate((el) => ({ open: el.classList.contains('l2-open'), dx: parseFloat(el.style.getPropertyValue('--l2-dx')), op: getComputedStyle(el.querySelector('.tgls')).opacity, labels: [...el.querySelectorAll('.tgls .tgl')].map((b) => getComputedStyle(b, '::after').content.replace(/"/g, '')) }));
  assert(op.open && op.dx < -150 && op.op === '1', `deslizou: bandeja aberta (${op.dx}px)`);
  assert(J(op.labels) === J(['Favorito', 'Gostei', 'Date', 'Visitado']), `bandeja: ${op.labels.join(' · ')}`);
  assert(await sheetOpen() === 0, 'deslizar não abre a ficha do local');
  const star = tm.locator('.tgls [data-act=fav]');
  const hit = await star.evaluate((b) => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!e && b.contains(e); });
  assert(hit, 'a ★ da bandeja está à vista e recebe o toque');
  assert(await page.evaluate(() => localStorage.getItem('agentonator.l2.swipeHint')) === '3', 'depois de usar o deslizar, a dica não aparece mais');
  await shot('3-bandeja');
  [x, y] = await center(star);
  await page.touchscreen.tap(x, y); await wait(900);
  const fav = await S((s) => { const p = s.places.find((q) => q.name === 'Theatro Municipal'); return [p.favorite, p.liked]; });
  assert(J(fav) === J([true, true]), '★ na bandeja: favoritou (e o 👍 junto, como sempre)');
  assert(await sheetOpen() === 0, 'tocar na ★ não abre a ficha');
  assert(J(await glyphs('Theatro Municipal')) === J(['star', 'like']) && !(await tm.evaluate((el) => el.classList.contains('l2-open'))), 'a linha volta fechada, já com ★ 👍');

  // toque simples abre a ficha
  await toView(row('Parque Lage')); await wait(300);
  [x, y] = await center(row('Parque Lage').locator('.row-title'));
  await page.touchscreen.tap(x, y); await wait(800);
  assert(await page.locator('.sheet-wrap.open .place-sheet').count() === 1, 'toque simples na linha abre a ficha do local');
  await closeSheet();

  // tocar em outra linha só fecha a aberta
  const pl = row('Parque Lage');
  [x, y] = await center(pl);
  await swipe(x + 120, y, -200);
  assert(await pl.evaluate((el) => el.classList.contains('l2-open')), 'Parque Lage aberta');
  const ma = row('Museu do Amanhã');
  await toView(pl); await wait(200);
  [x, y] = await center(ma.locator('.row-title'));
  await page.touchscreen.tap(x, y); await wait(700);
  assert(!(await pl.evaluate((el) => el.classList.contains('l2-open'))) && await sheetOpen() === 0, 'tocar em outra linha só fecha a aberta (não abre nada)');
  // tocar na própria linha aberta só fecha
  [x, y] = await center(pl);
  await swipe(x + 120, y, -200);
  [x, y] = await center(pl.locator('.row-main'));
  await page.touchscreen.tap(x - 150 > 10 ? x - 150 : 12, y); await wait(700);
  assert(!(await pl.evaluate((el) => el.classList.contains('l2-open'))) && await sheetOpen() === 0, 'tocar na parte da linha que ficou à vista só fecha');
  // deslizar só um pouco volta (mola) e deslizar para a direita fecha
  [x, y] = await center(pl);
  await swipe(x + 120, y, -40);
  assert(!(await pl.evaluate((el) => el.classList.contains('l2-open'))), 'deslizar só um pouco: volta para o lugar');
  await swipe(x + 120, y, -200);
  await swipe(x - 60, y, 190);
  assert(!(await pl.evaluate((el) => el.classList.contains('l2-open'))), 'deslizar para a direita fecha');
  // rolar a lista fecha
  await swipe(x + 120, y, -200);
  assert(await pl.evaluate((el) => el.classList.contains('l2-open')), 'aberta de novo');
  await explore.evaluate((el) => { el.scrollTop += 40; }); await wait(600);
  assert(!(await pl.evaluate((el) => el.classList.contains('l2-open'))), 'rolar a lista fecha a linha aberta');
  // só uma aberta por vez
  [x, y] = await center(pl);
  await swipe(x + 120, y, -200);
  const pg = row('Pedra da Gávea');
  await toView(pg); await wait(300);
  const [x2, y2] = await center(pg);
  await swipe(x2 + 120, y2, -200);
  const openCount = await places.locator('.row.l2-open').count();
  assert(openCount === 1 && await pg.evaluate((el) => el.classList.contains('l2-open')), 'abrir outra linha fecha a anterior (só uma aberta)');
  // ♥ e ✓ pela bandeja
  [x, y] = await center(pg.locator('.tgls [data-act=date]'));
  await page.touchscreen.tap(x, y); await wait(900);
  assert(J(await S((s) => s.places.find((q) => q.name === 'Pedra da Gávea').isDate)) === 'false' && J(await glyphs('Pedra da Gávea')) === '[]', '♥ na bandeja: tira o Date (e o ícone some)');
  // eventos também
  await explore.evaluate((el) => { el.scrollTop = 0; }); await wait(300);
  await page.click('[data-act=side][data-side=events]:visible'); await wait(450);
  const ev = page.locator('[data-pane=events] .row', { hasText: 'Feira de vinil' });
  [x, y] = await center(ev);
  await swipe(x + 120, y, -200);
  const evLabels = await ev.evaluate((el) => [el.classList.contains('l2-open'), [...el.querySelectorAll('.tgls .tgl')].map((b) => getComputedStyle(b, '::after').content.replace(/"/g, ''))]);
  assert(evLabels[0] && J(evLabels[1]) === J(['Favorito', 'Gostei', 'Date', 'Feito']), `Eventos: a mesma bandeja (${evLabels[1].join(' · ')})`);
  [x, y] = await center(ev.locator('.tgls [data-act=opinion]'));
  await page.touchscreen.tap(x, y); await wait(900);
  assert(J(await S((s) => s.events.find((q) => q.name === 'Feira de vinil').liked)) === 'true' && await sheetOpen() === 0, '👍 na bandeja de um evento: gostei (sem abrir o evento)');
  await page.click('[data-act=side][data-side=places]:visible'); await wait(400);

  // ---------- 5) volta para o Layout 1 ----------
  console.log('Voltar para o Layout 1 pelos Ajustes');
  await page.click('.tab[data-tab=history]'); await wait(400);
  await page.locator('#views > [data-view=history] .l2-gear').click(); await wait(600);
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), page.locator('.sheet-wrap.open [data-layout-pick="1"]').click()]);
  await wait(700);
  const classic = await page.evaluate(() => {
    const b = document.querySelector('.tabbar').getBoundingClientRect();
    return { layout: document.documentElement.dataset.layout, navs: document.querySelectorAll('.l2-nav').length, bottom: innerHeight - b.bottom, left: b.left, radius: parseFloat(getComputedStyle(document.querySelector('.tabbar')).borderTopLeftRadius), gear: document.querySelector('[data-view=agenda] [data-act=settings]')?.dataset.l2Gear || null };
  });
  assert(classic.layout === '1' && classic.navs === 0 && classic.gear === null, 'recarregou no Layout 1 (sem a linha de navegação e sem ⚙ novo)');
  assert(Math.abs(classic.bottom) < 1 && Math.abs(classic.left) < 1 && classic.radius === 0, 'barra de abas clássica (presa embaixo, de ponta a ponta)');
  const data = await S((s) => [s.places.length, s.events.length, s.places.find((p) => p.name === 'Theatro Municipal').favorite]);
  assert(J(data) === J([14, 2, true]), 'os dados continuam os mesmos depois de trocar de layout');
  await shot('4-layout1');

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
