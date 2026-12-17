// Teste de ponta a ponta da versão 20 (iPhone emulado): filtros como menus, com Região e Sub-região.
//  - um botão por tipo de filtro; tocar abre a lista por cima (não empurra a lista); dá para marcar vários
//  - o botão mostra o que está ligado; "Limpar" do menu e da linha; tocar fora fecha
//  - Região e Sub-região em Locais, Eventos (pelo local), Histórico e na escolha de local da agenda
//  - escolhida uma região, o menu de sub-regiões só mostra as dela
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/v20.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-v20-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }
const J = (x) => JSON.stringify(x);

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `v20-${n}.png`) });
  const top = () => page.locator('.sheet-wrap.open').last();
  const pane = (id) => page.locator(`[data-pane=${id}]`);
  const names = (scope, sel = '.row .row-title') => scope.locator(sel).allInnerTexts();
  const opt = (scope, text) => scope.locator('.fmenu .fopt').filter({ has: page.locator('.grow', { hasText: new RegExp(`^${text}$`) }) });

  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  await page.evaluate(async () => {
    const s = await import('./js/store.js'); const t = await import('./js/time.js');
    await s.updateSettings({ installHintDismissed: true, backupSnoozeUntil: Date.now() + 7 * 864e5 });
    const R = (name) => s.saveRegion({ name, kind: 'region' });
    const zs = await R('Zona Sul'); const ce = await R('Centro'); const fl = await R('Floresta da Tijuca');
    const Sb = (name, rs) => s.saveRegion({ name, kind: 'sub', regionIds: rs.map((r) => r.id) });
    const copa = await Sb('Copacabana', [zs]); const bota = await Sb('Botafogo', [zs]); const lapa = await Sb('Lapa', [ce]);
    const P = (name, category, r, sub, extra = {}) => s.savePlace({ name, category, regionId: r?.id || null, subRegionId: sub?.id || null, ...extra });
    const teatro = await P('Theatro Municipal', 'cultura', ce, null, { favorite: true });
    await P('Arcos da Lapa', 'cultura', ce, lapa);
    const bar = await P('Bar Bukowski', 'bares', zs, bota, { isDate: true });
    const praia = await P('Praia de Copacabana', 'aventura', zs, copa, { favorite: true, isDate: true });
    await P('Vista Chinesa', 'aventura', fl, null);
    await P('Sem região ainda', 'outros', null, null);
    const k = (n) => t.dateKey(t.addDays(Date.now(), n));
    await s.saveEvent({ placeId: teatro.id, name: 'Quebra-Nozes', start: t.atMinutes(k(5), 20 * 60), end: t.atMinutes(k(5), 22 * 60) });
    await s.saveEvent({ placeId: bar.id, name: 'Show de jazz', start: t.atMinutes(k(-3), 21 * 60), end: t.atMinutes(k(-3), 23 * 60) });
    await s.saveVisit({ placeId: praia.id, start: t.atMinutes(k(-2), 9 * 60), end: t.atMinutes(k(-2), 12 * 60) });
    await s.runSweep();
  });

  // ---------- 1) Locais ----------
  console.log('Locais');
  await page.click('.tab[data-tab=explore]'); await wait(500);
  const places = pane('places');
  assert(J(await places.locator('.fdrop').allInnerTexts()) === J(['Status', 'Favorito/Date', 'Avaliação', 'Categoria', 'Região', 'Sub-região']), 'um botão por tipo: Status, Favorito/Date, Avaliação, Categoria, Região, Sub-região');
  const firstRowY = (await places.locator('.row').first().boundingBox()).y;
  await places.locator('[data-fdrop=cat]').click(); await wait(300);
  assert(await places.locator('.fmenu').count() === 1 && J(await places.locator('.fmenu .fopt .grow').allInnerTexts()) === J(['Cultura', 'Aventura', 'Bares e restaurantes', 'Outros']), 'o menu de Categoria abre com as 4 opções');
  assert(Math.abs((await places.locator('.row').first().boundingBox()).y - firstRowY) < 1, 'o menu abre por cima: a lista não se mexe');
  const menuBox = await places.locator('.fmenu').boundingBox();
  assert(menuBox.y + menuBox.height <= page.viewportSize().height - 50, 'o menu cabe inteiro acima da barra de abas');
  await opt(places, 'Cultura').click(); await wait(200);
  await opt(places, 'Aventura').click(); await wait(200);
  assert(await places.locator('.fmenu').count() === 1, 'o menu continua aberto para marcar mais de uma');
  assert((await places.locator('[data-fdrop=cat]').innerText()).trim() === 'Categoria · 2', 'o botão mostra "Categoria · 2"');
  await shot('1-categoria');
  assert(J((await names(places)).sort()) === J(['Arcos da Lapa', 'Praia de Copacabana', 'Theatro Municipal', 'Vista Chinesa']), 'Cultura OU Aventura');
  await places.locator('[data-fclose]').click(); await wait(200);
  assert(await places.locator('.fmenu').count() === 0, '"Pronto" fecha o menu');
  // Região
  await places.locator('[data-fdrop=region]').click(); await wait(300);
  assert(J(await places.locator('.fmenu .fopt .grow').allInnerTexts()) === J(['Centro', 'Floresta da Tijuca', 'Zona Sul', 'Sem região']), 'Região: as cadastradas + "Sem região"');
  await opt(places, 'Zona Sul').click(); await wait(200);
  await page.mouse.click(200, 520); await wait(250); // toque fora do menu (no espaço vazio da tela)
  assert(await places.locator('.fmenu').count() === 0, 'tocar fora do menu fecha');
  assert(J(await names(places)) === J(['Praia de Copacabana']) && (await places.locator('[data-fdrop=region]').innerText()).trim() === 'Zona Sul', 'Zona Sul + (Cultura ou Aventura): só a praia; o botão mostra "Zona Sul"');
  // Sub-região: só as da Zona Sul (que teriam algum local)
  await places.locator('[data-act=clear-facets]').click(); await wait(250);
  await places.locator('[data-fdrop=region]').click(); await wait(250);
  await opt(places, 'Zona Sul').click(); await wait(200);
  await places.locator('[data-fdrop=sub]').click(); await wait(250);
  assert(J(await places.locator('.fmenu .fopt .grow').allInnerTexts()) === J(['Botafogo', 'Copacabana']), 'com a Zona Sul escolhida, o menu de sub-regiões só mostra as dela');
  await shot('2-subregiao');
  await opt(places, 'Botafogo').click(); await wait(200);
  assert(J(await names(places)) === J(['Bar Bukowski']), 'Botafogo: o bar');
  await places.locator('[data-fclear=sub]').click(); await wait(200);
  assert((await places.locator('[data-fdrop=sub]').innerText()).trim() === 'Sub-região' && (await names(places)).length === 2, '"Limpar" do menu tira só aquele filtro');
  await places.locator('[data-fclose]').click(); await wait(200);
  await places.locator('[data-act=clear-facets]').click(); await wait(250);
  await places.locator('[data-fdrop=region]').click(); await wait(250);
  await opt(places, 'Sem região').click(); await wait(200);
  await places.locator('[data-fclose]').click(); await wait(200);
  assert(J(await names(places)) === J(['Sem região ainda']), '"Sem região" acha os locais que faltam preencher');
  await places.locator('[data-act=clear-facets]').click(); await wait(250);
  assert((await names(places)).length === 6 && await places.locator('.fdrop.on').count() === 0, '"Limpar" (na linha) tira todos');
  // Favorito/Date: os dois juntos = só o que é os dois
  await places.locator('[data-fdrop=mark]').click(); await wait(250);
  await opt(places, '★ Favoritos').click(); await wait(150);
  await opt(places, '♥ Date').click(); await wait(150);
  assert(/mostra só o que tem todos/.test(await places.locator('.fmenu-hint').innerText()) && J(await names(places)) === J(['Praia de Copacabana']), 'Favorito E Date: só a praia (o menu explica)');
  await places.locator('[data-fclose]').click(); await wait(150);
  await places.locator('[data-act=clear-facets]').click(); await wait(250);

  // ---------- 2) Eventos: região do local do evento ----------
  console.log('Eventos');
  await page.click('[data-act=side][data-side=events]:visible'); await wait(400);
  const events = pane('events');
  assert(J(await events.locator('.fdrop').allInnerTexts()) === J(['Status', 'Favorito/Date', 'Avaliação', 'Categoria', 'Região', 'Sub-região']), 'Eventos têm os mesmos menus');
  await events.locator('[data-fdrop=region]').click(); await wait(250);
  await opt(events, 'Centro').click(); await wait(200);
  await events.locator('[data-fclose]').click(); await wait(200);
  assert(J(await names(events)) === J(['Quebra-Nozes']), 'Região Centro: o evento do Theatro');
  await events.locator('[data-act=clear-facets]').click(); await wait(200);

  // ---------- 3) Histórico ----------
  console.log('Histórico');
  await page.click('.tab[data-tab=history]'); await wait(400);
  const hist = page.locator('[data-view=history]');
  assert(J(await hist.locator('.fdrop').allInnerTexts()) === J(['Tipo', 'Favorito/Date', 'Avaliação', 'Categoria', 'Região', 'Sub-região']), 'Histórico: Tipo, Favorito/Date, Avaliação, Categoria, Região, Sub-região');
  await hist.locator('[data-fdrop=sub]').click(); await wait(250);
  await opt(hist, 'Copacabana').click(); await wait(200);
  await hist.locator('[data-fclose]').click(); await wait(200);
  assert(J(await names(hist, '.hrow .row-title')) === J(['Praia de Copacabana']), 'Sub-região Copacabana: a visita à praia');
  await hist.locator('[data-act=clear-facets]').click(); await wait(200);

  // ---------- 4) escolha de local pela agenda ----------
  console.log('Escolher local pela agenda');
  await page.click('.tab[data-tab=agenda]'); await wait(400);
  await page.locator('[data-view=agenda] .fab').click(); await wait(400);
  await page.locator('.as-wrap.open .as-btn', { hasText: 'Local (visita)' }).click(); await wait(500);
  assert(J(await top().locator('.fdrop').allInnerTexts()) === J(['Status', 'Favorito/Date', 'Avaliação', 'Categoria', 'Região', 'Sub-região']), 'a escolha de local tem os mesmos menus');
  await top().locator('[data-fdrop=region]').click(); await wait(250);
  await opt(top(), 'Floresta da Tijuca').click(); await wait(200);
  await shot('3-escolha');
  await top().locator('.sheet-title').click(); await wait(200); // toque fora do menu (no título da folha)
  const picks = await top().locator('[data-pick] .row-title').allInnerTexts();
  assert(J(picks) === J(['Vista Chinesa']), 'Floresta da Tijuca: a Vista Chinesa');
  await top().locator('[data-sheet=left]').click(); await wait(400);

  // ---------- 5) To do e Notas: botões de uma opção ligam direto ----------
  console.log('To do e Notas');
  await page.evaluate(async () => { const s = await import('./js/store.js'); const c = await s.saveCat({ scope: 'task', name: 'Livros' }); await s.saveTask({ catId: c.id, title: 'Sapiens', favorite: true }); await s.saveTask({ catId: c.id, title: 'Duna' }); });
  await page.click('.tab[data-tab=tasks]'); await wait(400);
  const tasks = page.locator('[data-view=tasks]');
  assert(J((await tasks.locator('.fdrop').allInnerTexts()).map((x) => x.replace(/\s+/g, ''))) === J(['Status', '★Favoritas1', 'Prazo']), 'To do: Status, ★ Favoritas (liga direto) e Prazo');
  await tasks.locator('[data-fdrop=fav]').click(); await wait(250);
  assert(J(await tasks.locator('.trow .row-title').allInnerTexts()) === J(['Sapiens']) && await tasks.locator('.fmenu').count() === 0, '★ Favoritas liga direto, sem menu');
  await tasks.locator('[data-act=clear-facets]').click(); await wait(200);

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
