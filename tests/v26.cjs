// Versão 26 (iPhone emulado): Ajustes → Aparência com 3 layouts — 1 Clássico (padrão), 2 Moderno, 3 Repensado.
//  - trocar de layout recarrega o app no novo jeito de ver e NÃO mexe em nenhum dado (nem nos Ajustes do app);
//  - ?layout=N no endereço é só uma saída de emergência: fica gravado e sai do endereço (a troca seguinte vale);
//  - se um layout novo falhar ao abrir, o app volta sozinho para o Layout 1, com os dados, sem ficar recarregando;
//  - "Apagar tudo" também apaga as buscas recentes (Layout 3).
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/v26.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-v26-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  // (os erros do Layout 3 quebrado de propósito, mais abaixo, são esperados)
  page.on('console', (m) => { if (m.type() === 'error' && !/falhou ao abrir|teste: Layout 3 quebrado/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  let loads = 0;
  page.on('load', () => { loads++; });
  const wait = (ms) => page.waitForTimeout(ms);
  const top = () => page.locator('#overlays .sheet-wrap.open').last();
  const layout = () => page.evaluate(() => document.documentElement.dataset.layout);
  const urlHasLayout = () => page.evaluate(() => new URL(location.href).searchParams.has('layout'));
  const tabs = () => page.locator('.tabbar .tab').evaluateAll((ts) => ts.map((t) => t.dataset.tab || (t.hasAttribute('data-capture') ? '+' : '?')));
  // tudo o que o app guarda (o estado em memória é o espelho do banco): não pode mudar ao trocar de layout
  const dataSnap = () => page.evaluate(async () => {
    const { state } = await import('./js/store.js');
    // (lastSweep é só o carimbo de "última verificação" que o app grava a cada abertura, em qualquer layout)
    return JSON.stringify(Object.keys(state).filter((k) => k !== 'lastSweep').sort().map((k) => [k, state[k]]));
  });
  const diff = (a, b) => { const A = Object.fromEntries(JSON.parse(a)); const B = Object.fromEntries(JSON.parse(b)); return Object.keys({ ...A, ...B }).filter((k) => J(A[k]) !== J(B[k])).map((k) => `${k}: ${J(A[k]).slice(0, 400)} → ${J(B[k]).slice(0, 400)}`).join('\n'); };
  const dbCounts = () => page.evaluate(async () => {
    const { db } = await import('./js/store.js');
    const out = {};
    for (const s of ['places', 'events', 'visits', 'items', 'commitments', 'tasks', 'notes', 'regions', 'cats', 'photos']) {
      try { out[s] = (await db.getAll(s)).length; } catch { out[s] = -1; }
    }
    return out;
  });
  async function openSettings() {
    const lay = await layout();
    if (lay === '3') {
      await page.click('.tabbar .tab[data-tab=you]'); await wait(450);
      await page.locator('[data-view=you] [data-you=settings]').first().click();
    } else {
      await page.click('.tabbar .tab[data-tab=agenda]'); await wait(350);
      await page.locator('[data-view=agenda] [data-act=settings]').first().click();
    }
    await wait(700);
    assert(/Ajustes/.test(await top().locator('.sheet-title, h2, header').first().innerText().catch(() => '')) || await top().locator('[data-ref=layouts]').count() === 1, `Ajustes aberto (Layout ${lay})`);
  }
  async function pick(id) {
    const before = loads;
    await top().locator(`[data-layout-pick="${id}"]`).click();
    for (let i = 0; i < 60 && loads === before; i++) await wait(100); // recarrega
    await page.waitForLoadState('load'); await wait(1000);
    return loads > before;
  }

  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(500);
  await page.evaluate(async () => {
    localStorage.removeItem('agentonator.layout'); localStorage.removeItem('agentonator.layout.failed');
    const s = await import('./js/store.js'); const t = await import('./js/time.js');
    await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
    const T = t.startOfDay(Date.now()); const at = (d, h, m = 0) => t.addDays(T, d) + (h * 60 + m) * 60000;
    const zs = await s.saveRegion({ name: 'Zona Sul', kind: 'region' });
    const bar = await s.savePlace({ name: 'Bar Astor', category: 'bares', favorite: true, liked: true, regionId: zs.id });
    await s.savePlace({ name: 'Pedra da Gávea', category: 'aventura', isDate: true });
    await s.saveVisit({ placeId: bar.id, start: at(-2, 20), end: at(-2, 23) });
    await s.saveEvent({ name: 'Show no Circo Voador', placeId: bar.id, start: at(2, 21), end: at(2, 23) });
    await s.saveItem({ title: 'Almoço com a Ana', start: at(0, 12), end: at(0, 13) });
    await s.saveCommitment({ name: 'Terapia', kind: 'weekly', slots: [{ id: 't', days: [2], startMin: 19 * 60, endMin: 20 * 60 }], startDate: t.dateKey(T) });
    const c = await s.saveCat({ scope: 'task', name: 'Livros' });
    await s.saveTask({ title: 'Ler A Peste', catId: c.id });
    const n = await s.saveCat({ scope: 'note', name: 'Filosofia' });
    await s.saveNote({ title: 'Camus', body: 'É preciso imaginar Sísifo feliz.', catId: n.id });
  });
  await page.reload({ waitUntil: 'networkidle' });
  await wait(800);
  const D0 = await dataSnap();
  const C0 = await dbCounts();

  console.log('Padrão: Layout 1');
  assert(await layout() === '1', 'sem escolha, abre no Layout 1 (Clássico)');
  assert(J(await tabs()) === J(['agenda', 'explore', 'commitments', 'history', 'summary', 'tasks', 'notes']), 'as 7 abas de sempre');
  await openSettings();
  const opts = await top().locator('[data-layout-pick]').evaluateAll((bs) => bs.map((b) => ({ id: b.dataset.layoutPick, t: b.querySelector('.cell-title').textContent, on: !!b.querySelector('svg') })));
  assert(J(opts.map((o) => o.t)) === J(['Layout 1 — Clássico', 'Layout 2 — Moderno', 'Layout 3 — Repensado']), `Ajustes → Aparência com os 3 layouts`);
  assert(opts[0].on && !opts[1].on && !opts[2].on, 'o Layout 1 vem marcado');
  assert(/seus dados continuam os mesmos/.test(await top().innerText()), 'explica que só muda o jeito de ver');
  await page.screenshot({ path: path.join(SHOTS, '1-ajustes-aparencia.png') });

  console.log('1 → 2 → 3 → 1 pelos Ajustes');
  assert(await pick('2'), 'escolher o Layout 2 recarrega o app');
  assert(await layout() === '2' && J(await tabs()) === J(['agenda', 'explore', 'commitments', 'history', 'summary', 'tasks', 'notes']), 'Layout 2: as mesmas 7 abas');
  assert(await page.locator('[data-view=agenda] header .l2-nav, [data-view=agenda] .ag-tools [data-act=settings]').count() >= 1, 'com a pele moderna');
  { const d = await dataSnap(); assert(d === D0 && J(await dbCounts()) === J(C0), `nenhum dado mudou${d === D0 ? '' : '\n' + diff(D0, d)}`); }
  await openSettings();
  assert(await pick('3'), 'escolher o Layout 3 recarrega o app');
  assert(await layout() === '3' && J(await tabs()) === J(['today', 'agenda', '+', 'explore', 'you']), 'Layout 3: Hoje · Agenda · + · Explorar · Você');
  assert(await page.locator('[data-view=today]:not([hidden])').count() === 1, 'abre na tela Hoje');
  { const d = await dataSnap(); assert(d === D0 && J(await dbCounts()) === J(C0), `nenhum dado mudou${d === D0 ? '' : '\n' + diff(D0, d)}`); }
  await openSettings();
  assert(await pick('1'), 'voltar para o Layout 1 recarrega o app');
  assert(await layout() === '1' && J(await tabs()) === J(['agenda', 'explore', 'commitments', 'history', 'summary', 'tasks', 'notes']), 'de volta ao Layout 1, igual a antes');
  assert(await dataSnap() === D0 && J(await dbCounts()) === J(C0), 'nenhum dado mudou (nem os Ajustes do app)');
  assert(await page.evaluate(async () => { const { state } = await import('./js/store.js'); return !('layout' in state.settings); }), 'a escolha não vai para o banco (fica só neste aparelho)');

  console.log('?layout=N no endereço');
  const base = new URL(APP_URL);
  const withL = (n) => { const u = new URL(base); u.searchParams.set('layout', n); return u.toString(); };
  await page.goto(withL('3'), { waitUntil: 'networkidle' }); await wait(900);
  assert(await layout() === '3', '?layout=3 abre o Layout 3');
  assert(!(await urlHasLayout()), 'e o ?layout sai do endereço (já ficou gravado)');
  await openSettings();
  assert(await pick('1'), 'trocar nos Ajustes recarrega…');
  assert(await layout() === '1', '…e vale a escolha nova (não volta para o ?layout=3)');
  await page.goto(withL('9'), { waitUntil: 'networkidle' }); await wait(700);
  assert(await layout() === '1' && !(await urlHasLayout()), '?layout inválido: ignora e limpa o endereço');
  await page.goto(withL('2'), { waitUntil: 'networkidle' }); await wait(700);
  assert(await layout() === '2', '?layout=2 abre o Layout 2');
  await page.goto(withL('1'), { waitUntil: 'networkidle' }); await wait(700);
  assert(await layout() === '1', 'saída de emergência: ?layout=1 volta ao Clássico');
  await page.reload({ waitUntil: 'networkidle' }); await wait(600);
  assert(await layout() === '1', 'e continua no Layout 1 depois');

  console.log('Rede de segurança: layout novo que falha ao abrir');
  await page.route('**/js/layout3.js', (r) => r.fulfill({ contentType: 'text/javascript', body: "export function initLayout3() { throw new Error('teste: Layout 3 quebrado'); }" }));
  await page.evaluate(() => localStorage.setItem('agentonator.layout', '3'));
  const l0 = loads;
  await page.reload({ waitUntil: 'load' }); await wait(2500);
  assert(await layout() === '1', 'o Layout 3 quebrado volta sozinho para o Layout 1');
  assert(loads - l0 <= 2, `sem ficar recarregando (${loads - l0} carregamentos)`);
  assert(await page.evaluate(() => [localStorage.getItem('agentonator.layout'), localStorage.getItem('agentonator.layout.failed')]).then((a) => J(a) === J(['1', '3'])), 'anota que o 3 falhou e grava o 1');
  assert(await dataSnap() === D0 && J(await dbCounts()) === J(C0), 'com todos os dados');
  assert(await page.locator('.tabbar .tab[data-tab=agenda]').count() === 1 && /Almoço com a Ana/.test(await page.locator('[data-view=agenda]').innerText()), 'e o app funciona normalmente (a Agenda mostra o dia)');
  const notice = (await page.locator('#toast').innerText().catch(() => '')).replace(/\s+/g, ' ');
  assert(/O Layout 3 não conseguiu abrir neste iPhone/.test(notice) && /Seus dados estão intactos/.test(notice), `avisa uma vez o que houve (${J(notice)})`);
  await page.reload({ waitUntil: 'networkidle' }); await wait(800);
  assert(!/não conseguiu abrir/.test(await page.locator('#toast.show').innerText().catch(() => '')), 'o aviso não se repete');
  // aberto de novo à força (?layout=3) ainda quebrado: em vez de recarregar sem parar, diz que foi o layout (não os dados)
  await page.goto(withL('3'), { waitUntil: 'load' }); await wait(1500);
  const fat = (await page.locator('#app').innerText()).replace(/\s+/g, ' ');
  assert(/O Layout 3 não conseguiu abrir/.test(fat) && /Seus dados estão intactos/.test(fat) && !/Não foi possível abrir seus dados/.test(fat), `falhou de novo: diz que foi o layout, e que os dados estão bem (${J(fat.slice(0, 120))})`);
  const l1 = loads;
  await page.locator('#app [data-act=layout1]').click();
  for (let i = 0; i < 50 && loads === l1; i++) await wait(100);
  await page.waitForLoadState('load'); await wait(900);
  assert(await layout() === '1' && await dataSnap() === D0, '"Voltar ao Layout 1" volta, com os dados');
  await page.unroute('**/js/layout3.js');
  await page.reload({ waitUntil: 'networkidle' }); await wait(600);
  await openSettings();
  assert(await pick('3'), 'consertado, dá para escolher o Layout 3 de novo');
  assert(await layout() === '3' && await page.evaluate(() => localStorage.getItem('agentonator.layout.failed')) === null, 'e ele abre (a marca de falha sai)');
  await page.evaluate(() => localStorage.setItem('agentonator.layout.failed', '3')); // marca antiga (ex.: aberto por ?layout=3)
  await page.reload({ waitUntil: 'networkidle' }); await wait(700);
  assert(await layout() === '3' && await page.evaluate(() => localStorage.getItem('agentonator.layout.failed')) === null, 'abrindo bem, uma marca de falha antiga do 3 é esquecida');

  console.log('"Apagar tudo" também apaga as buscas recentes');
  await page.evaluate(() => localStorage.setItem('agentonator.search.recent', JSON.stringify(['bar astor'])));
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.wipeAll(); });
  assert(await page.evaluate(() => localStorage.getItem('agentonator.search.recent')) === null, 'buscas recentes apagadas junto');
  assert(await page.evaluate(() => localStorage.getItem('agentonator.layout')) === '3', 'o layout escolhido continua (é do aparelho, não dos dados)');

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
