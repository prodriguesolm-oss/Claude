// Atualização do app com o service worker de verdade (iPhone emulado). Serve uma CÓPIA do site numa porta própria
// e "publica" versões novas mexendo nessa cópia:
//  1) instalado, abre sem internet;
//  2) versão nova publicada: o app passa sozinho para ela, inteira, e sem internet continua nela;
//  3) versão nova com a instalação interrompida (um arquivo falha): o app continua INTEIRO na versão que tinha —
//     nada de arquivos de versões diferentes misturados — e abre sem internet; consertado, a versão nova entra;
//  4) se mesmo assim faltar um arquivo ao abrir (ex.: sem internet no meio de uma atualização vinda de uma versão
//     antiga), aparece um aviso claro com "Tentar de novo", em vez de ficar parado na tela "Agentonator".
// Uso: node tests/sw-update.cjs   (não precisa de servidor: o teste sobe o seu, na porta SW_PORT ou 8890)
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { spawn } = require('child_process');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.SW_PORT || 8890);
const BASE = `http://localhost:${PORT}/`;
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-site-'));
for (const f of ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'icons']) fs.cpSync(path.join(ROOT, f), path.join(SITE, f), { recursive: true });
const edit = (f, fn) => fs.writeFileSync(path.join(SITE, f), fn(fs.readFileSync(path.join(SITE, f), 'utf8')));
const publish = (ver) => {
  edit('js/version.js', (s) => s.replace(/APP_VERSION = '[^']*'/, `APP_VERSION = '${ver}'`));
  edit('sw.js', (s) => s.replace(/const VERSION = '[^']*'/, `const VERSION = 'agentonator-v${ver}'`));
};
const up = () => new Promise((res) => { const t = () => http.get(BASE, () => res()).on('error', () => setTimeout(t, 150)); t(); });

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', SITE], { stdio: 'ignore' });
  let browser;
  try {
    await up();
    const orig = fs.readFileSync(path.join(ROOT, 'js/version.js'), 'utf8').match(/APP_VERSION = '([^']*)'/)[1];
    browser = await chromium.launch();
    const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    let loads = 0;
    page.on('load', () => { loads++; });
    const wait = (ms) => page.waitForTimeout(ms);
    const ver = () => page.evaluate(async () => (await import('./js/version.js')).APP_VERSION);
    const tabs = () => page.locator('.tabbar .tab').count();
    const cacheNames = () => page.evaluate(() => caches.keys());
    const checkUpdate = () => page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update().catch(() => {}); });
    async function waitReload(before, ms = 15000) {
      for (let t = 0; t < ms && loads === before; t += 200) await wait(200);
      await page.waitForLoadState('load'); await wait(900);
      return loads > before;
    }
    async function offlineOpen() {
      await ctx.setOffline(true);
      await page.reload({ waitUntil: 'load' }); await wait(1200);
      const r = { v: await ver(), tabs: await tabs() };
      await ctx.setOffline(false);
      return r;
    }

    console.log('1) instalar e abrir sem internet');
    await page.goto(BASE, { waitUntil: 'load' });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload({ waitUntil: 'load' }); await wait(800);
    assert(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker instalado e no controle');
    assert(J(await cacheNames()) === J([`agentonator-v${orig}`]), `um cache só, o da versão ${orig}`);
    let r = await offlineOpen();
    assert(r.v === orig && r.tabs >= 5, `sem internet abre a versão ${orig}, com as abas`);

    console.log('2) versão nova publicada');
    publish('teste-a');
    let l0 = loads;
    await checkUpdate();
    assert(await waitReload(l0), 'o app recarrega sozinho quando a versão nova assume');
    assert(await ver() === 'teste-a', 'e já está na versão nova');
    assert(J(await cacheNames()) === J(['agentonator-vteste-a']), 'o cache da versão anterior foi apagado');
    r = await offlineOpen();
    assert(r.v === 'teste-a' && r.tabs >= 5, 'sem internet continua na versão nova, inteira');

    console.log('3) versão nova com a instalação interrompida');
    publish('teste-b');
    const gone = path.join(SITE, 'css/layout3-gallery.css');
    fs.renameSync(gone, gone + '.x'); // um arquivo da lista falha (404): a instalação não termina
    l0 = loads;
    await checkUpdate(); await wait(2500);
    assert(loads === l0, 'a versão quebrada não assume (o app não recarrega)');
    await page.reload({ waitUntil: 'load' }); await wait(900);
    await page.reload({ waitUntil: 'load' }); await wait(900);
    assert(await ver() === 'teste-a', 'abrindo de novo com internet: continua inteiro na versão que tinha (nada misturado)');
    const cs = await page.evaluate(async () => Promise.all((await caches.keys()).map(async (k) => [k, (await (await caches.open(k)).keys()).length])));
    assert(cs.some(([k, n]) => k === 'agentonator-vteste-a' && n > 40) && cs.every(([k, n]) => k === 'agentonator-vteste-a' || n === 0),
      `cache da versão em uso intacto; a instalação interrompida não deixou nada pela metade (${cs.map(([k, n]) => `${k}: ${n}`).join(', ')})`);
    r = await offlineOpen();
    assert(r.v === 'teste-a' && r.tabs >= 5, 'e sem internet também abre normalmente');
    fs.renameSync(gone + '.x', gone); // consertado
    l0 = loads;
    await checkUpdate();
    assert(await waitReload(l0), 'consertado, a versão nova assume e o app recarrega');
    assert(await ver() === 'teste-b' && J(await cacheNames()) === J(['agentonator-vteste-b']), 'versão nova inteira, um cache só');

    console.log('4) arquivo faltando ao abrir: aviso em vez de tela parada');
    const ctx2 = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR', serviceWorkers: 'block' });
    const p2 = await ctx2.newPage();
    await p2.route('**/js/layout.js', (rt) => rt.fulfill({ status: 503, contentType: 'text/plain', body: 'Offline' }));
    await p2.goto(BASE, { waitUntil: 'load' }); await p2.waitForTimeout(1200);
    const msg = await p2.locator('#app').innerText();
    assert(/Falta terminar uma atualização/.test(msg) && /Seus dados continuam guardados/.test(msg), 'explica o que houve e que os dados estão guardados');
    assert(await p2.locator('#app button', { hasText: 'Tentar de novo' }).count() === 1, 'com "Tentar de novo"');
    await p2.unroute('**/js/layout.js');
    await p2.locator('#app button', { hasText: 'Tentar de novo' }).click();
    await p2.waitForLoadState('load'); await p2.waitForTimeout(1200);
    assert(await p2.locator('.tabbar .tab').count() >= 5, '"Tentar de novo" com o arquivo de volta: o app abre');
    await ctx2.close();

    console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
    if (errors.length) process.exitCode = 1;
  } catch (e) {
    console.error('FALHOU:', e.message);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    server.kill();
    fs.rmSync(SITE, { recursive: true, force: true });
  }
})();
