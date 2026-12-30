// Versão 28 (iPhone emulado): o Layout 2 — Prático aparece em Ajustes → Aparência.
//  - no Layout 1, Ajustes mostra "Aparência" com o Layout 1 marcado (ninguém muda de layout sozinho);
//  - escolher o Layout 2 recarrega o app nele: as mesmas 7 abas, na mesma ordem, e os mesmos dados;
//  - voltar ao Layout 1 pelo mesmo caminho deixa tudo como estava (abas, dados, nada do Layout 2 na tela);
//  - nenhum aviso de mudança aparece em nada disso.
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/v28.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-v28-'));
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
  const toastShown = () => page.evaluate(() => !!document.querySelector('#toast.show'));
  const dataSnap = () => page.evaluate(async () => {
    const { state } = await import('./js/store.js');
    return JSON.stringify(Object.keys(state).filter((k) => k !== 'lastSweep').sort().map((k) => [k, state[k]]));
  });
  const l2Bits = () => page.evaluate(() => document.querySelectorAll('.l2-vh, .l2-tools, .l2-bact, .ag-daytitle .l2-warn-b').length);
  const STD = ['agenda', 'explore', 'commitments', 'history', 'summary', 'tasks', 'notes'];
  const openSettings = async () => {
    await page.locator('[data-view=agenda] [data-act=settings], [data-view=agenda] [data-act=l2-settings]').first().click(); await wait(700);
    return page.locator('#overlays .sheet-wrap.open').last();
  };
  const picks = (sheet) => sheet.locator('[data-layout-pick]').evaluateAll((bs) => bs.map((b) => [b.dataset.layoutPick, !!b.querySelector('.accent')]));

  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(500);
  await page.evaluate(async () => {
    const s = await import('./js/store.js');
    await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
    const p = await s.savePlace({ name: 'Bar Astor', category: 'bares', favorite: true, liked: true });
    await s.saveVisit({ placeId: p.id, start: Date.now() - 2 * 864e5, end: Date.now() - 2 * 864e5 + 3 * 36e5 });
    await s.saveItem({ title: 'Almoço com a Ana', start: Date.now() + 36e5, end: Date.now() + 2 * 36e5 });
    const c = await s.saveCat({ scope: 'task', name: 'Compras' });
    await s.saveTask({ title: 'Óculos de grau', catId: c.id });
  });
  await page.reload({ waitUntil: 'networkidle' }); await wait(600);
  const D0 = await dataSnap();

  console.log('Layout 1: Ajustes → Aparência');
  assert(await layout() === '1' && J(await tabs()) === J(STD), 'abre no Layout 1, com as 7 abas de sempre');
  let sheet = await openSettings();
  assert(/Aparência/i.test(await sheet.innerText()) && J(await picks(sheet)) === J([['1', true], ['2', false]]), 'Ajustes mostra "Aparência": Layout 1 (marcado) e Layout 2 — Prático');
  await page.screenshot({ path: path.join(SHOTS, '1-ajustes-l1.png') });

  console.log('Escolher o Layout 2');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), sheet.locator('[data-layout-pick="2"]').click()]);
  await wait(800);
  assert(await layout() === '2' && await ls('agentonator.layout') === '2', 'o app recarrega já no Layout 2 (e a escolha fica gravada neste aparelho)');
  assert(J(await tabs()) === J(STD), 'as mesmas 7 abas, na mesma ordem');
  assert(await l2Bits() > 0, 'as telas mostram as partes do Layout 2');
  assert(await dataSnap() === D0, 'nenhum dado mudou');
  assert(/Almoço com a Ana/.test(await page.locator('[data-view=agenda]').innerText()), 'a Agenda mostra o que já estava lá');
  assert(!(await toastShown()), 'nenhum aviso de mudança');
  await page.screenshot({ path: path.join(SHOTS, '2-agenda-l2.png') });
  sheet = await openSettings();
  assert(J(await picks(sheet)) === J([['1', false], ['2', true]]), 'nos Ajustes do Layout 2, o Layout 2 está marcado');

  console.log('Voltar ao Layout 1');
  await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), sheet.locator('[data-layout-pick="1"]').click()]);
  await wait(800);
  assert(await layout() === '1' && await ls('agentonator.layout') === '1', 'volta ao Layout 1 pelo mesmo caminho');
  assert(J(await tabs()) === J(STD) && await l2Bits() === 0, 'as 7 abas de sempre, sem nada do Layout 2 na tela');
  assert(await dataSnap() === D0, 'nenhum dado mudou com as duas trocas');
  assert(!(await toastShown()), 'nenhum aviso de mudança');
  await page.reload({ waitUntil: 'networkidle' }); await wait(500);
  assert(await layout() === '1', 'reabrindo o app, continua no Layout 1');

  await browser.close();
  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
