// Versão 24 (iPhone emulado): na lista de Locais (Explorar), cada local mostra as idas —
// vezes, horas no total e a última — com os mesmos números da aba Visitas da ficha; ordenar por "Mais visitados".
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/v24.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-v24-'));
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
  const top = () => page.locator('.sheet-wrap.open').last();
  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  await page.evaluate(async () => {
    const s = await import('./js/store.js'); const t = await import('./js/time.js');
    await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
    const T = t.startOfDay(Date.now()); const at = (d, h, m = 0) => t.addDays(T, d) + (h * 60 + m) * 60000;
    const pq = await s.savePlace({ name: 'Ilha de Paquetá', category: 'aventura' });
    const bar = await s.savePlace({ name: 'Bar Astor', category: 'bares', favorite: true, liked: true });
    const mus = await s.savePlace({ name: 'Museu do Amanhã', category: 'cultura' });
    const th = await s.savePlace({ name: 'Theatro Municipal', category: 'cultura' });
    await s.saveVisit({ placeId: pq.id, start: at(-34, 9), end: at(-34, 16) });
    await s.saveVisit({ placeId: pq.id, start: at(-3, 12, 30), end: at(-3, 16) });
    for (const d of [-40, -21, -9, -2]) await s.saveVisit({ placeId: bar.id, start: at(d, 20), end: at(d, 23) });
    await s.saveVisit({ placeId: mus.id, start: at(2, 14), end: at(2, 16) }); // só agendado
    await s.setPlaceVisited(th.id, true); // marcado agora, sem horário na agenda = 1 hora
  });
  await page.reload({ waitUntil: 'networkidle' });
  await wait(600);

  console.log('Locais: idas na lista');
  await page.click('.tab[data-tab=explore]'); await wait(500);
  const pane = page.locator('[data-pane=places]');
  const statsOf = async (name) => (await pane.locator('.row', { hasText: name }).locator('.row-stats').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  assert(await statsOf('Ilha de Paquetá') === '2 visitas 10h30 última há 3 dias', `Paquetá: 2 visitas · 10h30 · última há 3 dias (${await statsOf('Ilha de Paquetá')})`);
  assert(await statsOf('Bar Astor') === '4 visitas 12h última há 2 dias', 'Bar: 4 visitas · 12h · última há 2 dias (anteontem conta como 2 dias)');
  assert(await statsOf('Theatro Municipal') === '1 visita ~1h última hoje', 'marcado como visitado sem horário: 1 visita · ~1h (estimada) · hoje');
  assert(await pane.locator('.row', { hasText: 'Museu do Amanhã' }).locator('.row-stats').count() === 0, 'só agendado (ainda não foi): sem números');
  assert(await pane.locator('.row', { hasText: 'Ilha de Paquetá' }).locator('.badge.ok').count() === 0, 'o selo "Visitado" dá lugar aos números (o ✓ da direita continua)');
  await page.screenshot({ path: path.join(SHOTS, 'v24-1-lista.png') });

  // os mesmos números da ficha
  for (const [name, n] of [['Ilha de Paquetá', '2 visitas'], ['Bar Astor', '4 visitas']]) {
    await pane.locator('.row', { hasText: name }).locator('.row-title').click(); await wait(700);
    const strip = (await top().locator('.pd-strip').innerText()).replace(/\s+/g, ' ');
    const list = await statsOf(name);
    const [cnt, hrs] = list.split(' ').reduce((a, w, i, arr) => (i === 0 ? [`${w} ${arr[1]}`, arr[2]] : a), []);
    assert(strip.startsWith(n) && strip.includes(`${hrs} no total`) && strip.includes(list.split('última ')[1]), `${name}: lista e ficha batem (${cnt} · ${hrs})`);
    await top().locator('[data-act=close]').click(); await wait(600);
  }

  // ordenar por mais visitados
  await pane.locator('.sort-btn').click(); await wait(400);
  await page.locator('.as-wrap.open .as-btn', { hasText: 'Mais visitados' }).click(); await wait(400);
  assert(J(await pane.locator('.row .row-title').allInnerTexts()) === J(['Bar Astor', 'Ilha de Paquetá', 'Theatro Municipal', 'Museu do Amanhã']), 'ordenar por "Mais visitados": vezes, depois horas');
  await page.screenshot({ path: path.join(SHOTS, 'v24-2-mais-idas.png') });

  // nova visita concluída: a lista atualiza
  await page.evaluate(async () => {
    const s = await import('./js/store.js'); const t = await import('./js/time.js');
    const p = s.state.places.find((x) => x.name === 'Museu do Amanhã');
    const T = t.startOfDay(Date.now());
    await s.saveVisit({ placeId: p.id, start: t.addDays(T, -1) + 10 * 3600e3, end: t.addDays(T, -1) + 12 * 3600e3 });
  }); await wait(500);
  assert(await statsOf('Museu do Amanhã') === '1 visita 2h última ontem', 'uma visita de ontem entra na hora: 1 visita · 2h · ontem');

  // filtrando os favoritos (Avaliação → ★ Favorito), a linha continua com as idas
  await pane.locator('[data-fdrop=mark]').click(); await wait(250);
  await pane.locator('.fmenu [data-chip=fav]').click(); await wait(250);
  await pane.locator('[data-fclose]').click(); await wait(200);
  assert(J(await pane.locator('.row .row-title').allInnerTexts()) === J(['Bar Astor']) && (await statsOf('Bar Astor')).startsWith('4 visitas'), 'filtrando ★ Favorito, a linha do local também mostra as idas');

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
