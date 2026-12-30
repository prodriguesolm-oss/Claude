// Versão 27 (iPhone emulado): os Layouts 2 e 3 da versão 26 saíram — fica o Layout 1, igual.
//  - nos Ajustes, o Layout 1 continua o escolhido (desde a 28, o grupo "Aparência" tem o Layout 2 novo, o Prático);
//  - quem estava no 2 ou no 3 abre no 1, e a escolha antiga é apagada (um layout novo nunca abre sem ser escolhido);
//  - ?layout=3 no endereço não abre mais nada diferente (e sai do endereço);
//  - as chaves que só esses layouts usavam (buscas recentes, dica de deslizar) são apagadas;
//  - nenhum dado muda em nada disso.
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/v27.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-v27-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const wait = (ms) => page.waitForTimeout(ms);
  const layout = () => page.evaluate(() => document.documentElement.dataset.layout);
  const tabs = () => page.locator('.tabbar .tab').evaluateAll((ts) => ts.map((t) => t.dataset.tab || '?'));
  const ls = (k) => page.evaluate((k) => localStorage.getItem(k), k);
  const dataSnap = () => page.evaluate(async () => {
    const { state } = await import('./js/store.js');
    return JSON.stringify(Object.keys(state).filter((k) => k !== 'lastSweep').sort().map((k) => [k, state[k]]));
  });
  const leftovers = () => page.evaluate(() => ({ nav: document.querySelectorAll('.l2-nav').length, back: document.querySelectorAll('.l3-back').length, plus: document.querySelectorAll('.tab-capture').length, today: document.querySelectorAll('[data-view=today], [data-view=you]').length }));
  const STD = ['agenda', 'explore', 'commitments', 'history', 'summary', 'tasks', 'notes'];

  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(500);
  await page.evaluate(async () => {
    const s = await import('./js/store.js');
    await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
    const p = await s.savePlace({ name: 'Bar Astor', category: 'bares', favorite: true, liked: true });
    await s.saveVisit({ placeId: p.id, start: Date.now() - 2 * 864e5, end: Date.now() - 2 * 864e5 + 3 * 36e5 });
    await s.saveItem({ title: 'Almoço com a Ana', start: Date.now() + 36e5, end: Date.now() + 2 * 36e5 });
    const c = await s.saveCat({ scope: 'note', name: 'Filosofia' });
    await s.saveNote({ title: 'Camus', body: 'Sísifo feliz.', catId: c.id });
  });

  console.log('Quem estava no Layout 3 (versão 26)');
  await page.evaluate(() => {
    localStorage.setItem('agentonator.layout', '3');
    localStorage.removeItem('agentonator.layout.gen'); // como estava na 26 (sem a "geração")
    localStorage.setItem('agentonator.search.recent', JSON.stringify(['bar astor', 'camus']));
    localStorage.setItem('agentonator.l2.swipeHint', '2');
  });
  await page.reload({ waitUntil: 'networkidle' }); await wait(700);
  const D0 = await dataSnap();
  assert(await layout() === '1' && J(await tabs()) === J(STD), 'abre no Layout 1, com as 7 abas de sempre');
  assert(J(await leftovers()) === J({ nav: 0, back: 0, plus: 0, today: 0 }), 'nada dos Layouts 2 e 3 (sem Hoje, Você, + do meio, voltar, linha nova no topo)');
  assert(await ls('agentonator.layout') === '1' && await ls('agentonator.layout.gen') === '27', 'a escolha antiga foi trocada pelo 1 (e não volta sozinha)');
  assert(await ls('agentonator.search.recent') === null && await ls('agentonator.l2.swipeHint') === null, 'as buscas recentes e a dica de deslizar (só daqueles layouts) foram apagadas');

  console.log('Ajustes');
  await page.locator('[data-view=agenda] [data-act=settings]').first().click(); await wait(700);
  const sheet = page.locator('#overlays .sheet-wrap.open').last();
  // (desde a 28, o grupo "Aparência" volta com o Layout 2 novo, o Prático — e o Layout 1 continua o escolhido)
  const picks = await sheet.locator('[data-layout-pick]').evaluateAll((bs) => bs.map((b) => [b.dataset.layoutPick, !!b.querySelector('svg.accent, .accent')]));
  assert(/Aparência/i.test(await sheet.innerText()) && J(picks) === J([['1', true], ['2', false]]), `"Aparência": Layout 1 (marcado) e o Layout 2 novo ${J(picks)}`);
  const ver = await page.evaluate(async () => (await import('./js/version.js')).APP_VERSION);
  assert(Number(ver) >= 27 && new RegExp(`[Vv]ersão ${ver}`).test(await sheet.innerText()), `Ajustes mostra a versão ${ver}`);
  await page.screenshot({ path: path.join(SHOTS, '1-ajustes.png') });
  await sheet.locator('[data-sheet=left]').click(); await wait(500);

  console.log('?layout no endereço');
  for (const n of ['3', '9']) { // (o "2" agora é o Layout 2 novo, o Prático: ele só abre se escolhido)
    const u = new URL(APP_URL); u.searchParams.set('layout', n);
    await page.goto(u.toString(), { waitUntil: 'networkidle' }); await wait(600);
    assert(await layout() === '1' && J(await tabs()) === J(STD) && !(await page.evaluate(() => location.search.includes('layout'))), `?layout=${n}: continua o Layout 1 (e o endereço fica limpo)`);
    assert(await ls('agentonator.layout') === '1', `?layout=${n}: a escolha gravada continua 1`);
  }

  console.log('Dados');
  assert(await dataSnap() === D0, 'nenhum dado mudou com tudo isso');
  assert(/Almoço com a Ana/.test(await page.locator('[data-view=agenda]').innerText()), 'a Agenda mostra o que já estava lá');

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
