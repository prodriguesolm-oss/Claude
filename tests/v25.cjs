// Versão 25 (iPhone emulado): a aba Favoritos saiu — os favoritos ficam no filtro Avaliação do Explorar
// (★ Favorito, 👍 Gostei, 👎 Não gostei, ♥ Date), em Locais e em Eventos.
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/v25.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-v25-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const wait = (ms) => page.waitForTimeout(ms);
  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  await page.evaluate(async () => {
    const s = await import('./js/store.js');
    await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
    const a = await s.savePlace({ name: 'Bar Astor', category: 'bares', favorite: true, liked: true });
    await s.savePlace({ name: 'Museu do Amanhã', category: 'cultura', liked: true });
    await s.savePlace({ name: 'Pedra da Gávea', category: 'aventura', isDate: true });
    await s.saveEvent({ name: 'Show no Circo Voador', placeId: a.id, favorite: true, liked: true, start: null, end: null });
    await s.saveEvent({ name: 'Feira de vinil', placeId: a.id, start: null, end: null });
  });
  await page.reload({ waitUntil: 'networkidle' });
  await wait(600);

  console.log('Barra de abas sem Favoritos');
  const tabs = await page.locator('.tab span').allInnerTexts();
  assert(J(tabs) === J(['Agenda', 'Explorar', 'Compromissos', 'Histórico', 'Resumo', 'To do', 'Notas']), `7 abas, sem Favoritos: ${tabs.join(' | ')}`);
  assert(await page.locator('[data-view=favorites]').count() === 0, 'a tela de Favoritos não existe mais (nada carregando por trás)');
  const bar = await page.locator('.tabbar').evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  console.log(`    barra: ${bar.sw}px de conteúdo em ${bar.cw}px de tela${bar.sw > bar.cw + 1 ? ' (desliza para os lados)' : ' (cabe inteira)'}`);
  await page.screenshot({ path: path.join(SHOTS, 'v25-1-abas.png') });

  console.log('Favoritos pelo Explorar');
  await page.click('.tab[data-tab=explore]'); await wait(400);
  for (const [side, want] of [['places', ['Bar Astor']], ['events', ['Show no Circo Voador']]]) {
    await page.click(`[data-act=side][data-side=${side}]:visible`); await wait(300);
    const pn = page.locator(`[data-pane=${side}]`);
    await pn.locator('[data-fdrop=mark]').click(); await wait(250);
    await pn.locator('.fmenu [data-chip=fav]').click(); await wait(250);
    await pn.locator('[data-fclose]').click(); await wait(200);
    assert(J(await pn.locator('.row .row-title').allInnerTexts()) === J(want), `${side === 'places' ? 'Locais' : 'Eventos'} → Avaliação → ★ Favorito: ${want.join(', ')}`);
    assert(/Favorito/.test(await pn.locator('.fdrop[data-fdrop=mark]').innerText()) && await pn.locator('.fdrop.on').count() === 1, 'o botão do filtro fica aceso, mostrando "★ Favorito"');
    if (side === 'places') await page.screenshot({ path: path.join(SHOTS, 'v25-2-favoritos.png') });
    await pn.locator('[data-act=clear-facets]').click(); await wait(250);
  }
  // marcar ★ numa linha do Explorar continua funcionando
  await page.click('[data-act=side][data-side=places]:visible'); await wait(300);
  await page.locator('[data-pane=places] .row', { hasText: 'Pedra da Gávea' }).locator('[data-act=fav]').click(); await wait(300);
  const fav = await page.evaluate(async () => { const { state } = await import('./js/store.js'); const p = state.places.find((x) => x.name === 'Pedra da Gávea'); return [p.favorite, p.liked]; });
  assert(J(fav) === J([true, true]), '★ na linha do Explorar marca o favorito (e o 👍 junto)');
  // os dados não mudam com a saída da aba
  const counts = await page.evaluate(async () => { const { state } = await import('./js/store.js'); return [state.places.filter((p) => p.favorite).length, state.events.filter((e) => e.favorite).length]; });
  assert(J(counts) === J([2, 1]), 'favoritos continuam guardados (2 locais, 1 evento)');

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
