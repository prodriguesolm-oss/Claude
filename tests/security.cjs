// Segurança (iPhone emulado): um backup adulterado não consegue rodar código dentro do app.
//  - uma "foto" com um valor que tenta sair do atributo src (onerror=…) é mostrada como texto inofensivo, na ficha do
//    local (galeria) e no editor de nota, nos dois layouts;
//  - o app só fala com o próprio endereço: nenhuma requisição a outro servidor ao abrir as telas principais.
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/security.cjs
const { chromium, devices } = require('playwright');
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  for (const layout of ['1', '2']) {
    console.log(`Layout ${layout}`);
    const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const origin = new URL(APP_URL).origin;
    const outside = [];
    page.on('request', (r) => { const u = r.url(); if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) outside.push(u); });
    page.on('pageerror', (e) => errors.push(`[L${layout}] ${e.message}`));
    page.on('dialog', (d) => d.dismiss());
    await page.goto(`${APP_URL}?layout=${layout}`, { waitUntil: 'networkidle' });
    const EVIL = 'x" onerror="window.__pwned=(window.__pwned||0)+1" data-x="';
    await page.evaluate(async (EVIL) => {
      const s = await import('./js/store.js'); const db = await import('./js/db.js');
      await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
      const c = await s.saveCat({ scope: 'note', name: 'Teste' });
      const n = await s.saveNote({ title: 'Nota com foto', body: 'x', catId: c.id });
      const p = await s.savePlace({ name: 'Local com foto', category: 'cultura' });
      // (como viria de um arquivo de backup adulterado: grava direto no banco)
      await db.tx([{ type: 'put', store: 'photos', value: { id: 'ph-evil-n', full: EVIL, thumb: EVIL } }, { type: 'put', store: 'photos', value: { id: 'ph-evil-p', full: EVIL, thumb: EVIL } }]);
      await s.saveNote({ ...s.state.notes.find((x) => x.id === n.id), photoIds: ['ph-evil-n'] });
      await s.savePlace({ ...s.state.places.find((x) => x.id === p.id), photoIds: ['ph-evil-p'] });
    }, EVIL);
    await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(500);
    await page.evaluate(async () => { const pv = await import('./js/placeview.js'); const { state } = await import('./js/store.js'); pv.openPlaceDetail(state.places.find((x) => x.name === 'Local com foto').id); });
    await page.waitForTimeout(1200);
    const ptab = page.locator('#overlays .sheet-wrap.open [data-tab="photos"], #overlays .sheet-wrap.open [data-pvtab="photos"]');
    if (await ptab.count()) { await ptab.first().click(); await page.waitForTimeout(1000); }
    const placeImgs = await page.locator('#overlays img').count();
    await page.goto(`${APP_URL}?layout=${layout}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(500);
    await page.evaluate(() => document.querySelector('.tabbar .tab[data-tab=notes]')?.scrollIntoView());
    await page.click('.tab[data-tab=notes]'); await page.waitForTimeout(600);
    await page.locator('[data-view=notes] .ncard', { hasText: 'Nota com foto' }).first().click(); await page.waitForTimeout(1500);
    const noteImgs = await page.locator('#overlays img').count();
    assert(placeImgs > 0 && noteImgs > 0, `as telas com a foto adulterada abriram (ficha: ${placeImgs} img, nota: ${noteImgs} img)`);
    assert(!(await page.evaluate(() => window.__pwned)), 'o código escondido na "foto" não rodou');
    const injected = await page.evaluate(() => [...document.querySelectorAll('img[onerror]')].length);
    assert(injected === 0, 'nenhuma imagem ganhou atributo onerror');
    // as telas principais, sem nenhuma requisição para fora
    for (const t of ['agenda', 'explore', 'commitments', 'history', 'summary', 'tasks', 'notes']) {
      await page.evaluate((i) => document.querySelector(`.tabbar .tab[data-tab=${i}]`)?.scrollIntoView(), t);
      await page.keyboard.press('Escape').catch(() => {});
      await page.goto(`${APP_URL}?layout=${layout}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(300);
      await page.evaluate((i) => document.querySelector(`.tabbar .tab[data-tab=${i}]`)?.scrollIntoView(), t);
      await page.click(`.tab[data-tab=${t}]`); await page.waitForTimeout(400);
    }
    assert(outside.length === 0, `nenhuma requisição a outro servidor ${JSON.stringify(outside.slice(0, 3))}`);
    await ctx.close();
  }
  await browser.close();
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
