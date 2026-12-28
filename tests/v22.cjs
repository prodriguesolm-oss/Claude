// Teste de ponta a ponta da versão 22 (iPhone emulado):
//  - 👍 Gostei / 👎 Não gostei em locais e eventos (listas, ficha do local, cadastros, filtros, Favoritos)
//  - ★ Favorito marca 👍 junto; 👎 tira ★ e 👍
//  - atualização: os favoritos de antes viram 👍 Gostei e saem de Favoritos (uma vez só)
//  - correção: "Só encurtar o vizinho" também vale ao corrigir o que já passou
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/v22.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-v22-'));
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
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `v22-${n}.png`) });
  const top = () => page.locator('.sheet-wrap.open').last();
  const flags = (name) => page.evaluate(async (n) => { const { state } = await import('./js/store.js'); const x = [...state.places, ...state.events].find((p) => p.name === n); return x && { fav: !!x.favorite, liked: !!x.liked, disliked: !!x.disliked }; }, name);

  // ---------- 1) atualização: favoritos de antes viram 👍 Gostei ----------
  console.log('Atualização: favoritos → Gostei');
  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  await page.evaluate(async () => {
    const db = await import('./js/db.js');
    const now = Date.now();
    const P = (id, name, extra = {}) => ({ type: 'put', store: 'places', value: { id, name, category: 'cultura', visited: false, createdAt: now, updatedAt: now, ...extra } });
    await db.tx([
      P('p1', 'Theatro Municipal', { favorite: true }),
      P('p2', 'Museu do Amanhã', { favorite: true, isDate: true }),
      P('p3', 'Bar Bukowski'),
      { type: 'put', store: 'events', value: { id: 'e1', name: 'Quebra-Nozes', placeId: 'p1', favorite: true, start: null, end: null, status: 'planned', createdAt: now, updatedAt: now } },
      { type: 'put', store: 'meta', value: { key: 'settings', value: { installHintDismissed: true, backupSnoozeUntil: now + 7 * 864e5, conflictPolicy: 'ask' } } }, // como estava na versão 21
    ]);
    localStorage.clear();
  });
  await page.reload({ waitUntil: 'networkidle' }); await wait(600);
  assert(J(await flags('Theatro Municipal')) === J({ fav: false, liked: true, disliked: false }) && J(await flags('Quebra-Nozes')) === J({ fav: false, liked: true, disliked: false }), 'favoritos (locais e eventos) viraram 👍 Gostei e saíram de Favoritos');
  assert(J(await flags('Museu do Amanhã')) === J({ fav: false, liked: true, disliked: false }) && J(await flags('Bar Bukowski')) === J({ fav: false, liked: false, disliked: false }), 'o resto não mudou');
  // ★ agora é algo além de "gostei" — a conversão não roda de novo
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.toggleFavorite('place', 'p2'); });
  await page.reload({ waitUntil: 'networkidle' }); await wait(500);
  assert(J(await flags('Museu do Amanhã')) === J({ fav: true, liked: true, disliked: false }), 'favorito novo continua favorito depois de reabrir (a conversão é uma vez só)');

  // ---------- 2) Gostei (filtro Avaliação do Explorar; a aba Favoritos saiu na v25) ----------
  console.log('Gostei no Explorar');
  await page.click('.tab[data-tab=explore]'); await wait(400);
  for (const [side, want] of [['places', ['Museu do Amanhã', 'Theatro Municipal']], ['events', ['Quebra-Nozes']]]) {
    await page.click(`[data-act=side][data-side=${side}]:visible`); await wait(300);
    const pn = page.locator(`[data-pane=${side}]`);
    await pn.locator('[data-fdrop=mark]').click(); await wait(250);
    await pn.locator('.fmenu [data-chip=like]').click(); await wait(250);
    await pn.locator('[data-fclose]').click(); await wait(200);
    assert(J((await pn.locator('.row .row-title').allInnerTexts()).sort()) === J(want), `👍 Gostei em ${side === 'places' ? 'Locais' : 'Eventos'} (favorito conta como gostei): ${want.join(', ')}`);
    if (side === 'places') await shot('1-gostei');
    await pn.locator('[data-act=clear-facets]').click(); await wait(250);
  }
  await page.click('[data-act=side][data-side=places]:visible'); await wait(300);

  // ---------- 3) botão 👍 das listas ----------
  console.log('Listas');
  await page.click('.tab[data-tab=explore]'); await wait(400);
  const bar = page.locator('[data-pane=places] .row', { hasText: 'Bar Bukowski' });
  await bar.locator('[data-act=opinion]').click(); await wait(300);
  assert(J(await flags('Bar Bukowski')) === J({ fav: false, liked: true, disliked: false }), '1º toque no 👍: Gostei');
  await bar.locator('[data-act=opinion]').click(); await wait(300);
  assert(J(await flags('Bar Bukowski')) === J({ fav: false, liked: false, disliked: true }), '2º toque: vira 👎 Não gostei');
  await shot('2-lista');
  await bar.locator('[data-act=opinion]').click(); await wait(300);
  assert(J(await flags('Bar Bukowski')) === J({ fav: false, liked: false, disliked: false }), '3º toque: sem avaliação');
  await bar.locator('[data-act=fav]').click(); await wait(300);
  assert(J(await flags('Bar Bukowski')) === J({ fav: true, liked: true, disliked: false }), '★ Favorito marca o 👍 junto');
  await bar.locator('[data-act=opinion]').click(); await wait(300);
  assert(J(await flags('Bar Bukowski')) === J({ fav: false, liked: false, disliked: true }), '👎 tira o ★ (não dá para ser favorito e não gostar)');
  // filtro Avaliação
  await page.locator('[data-pane=places] [data-fdrop=mark]').click(); await wait(250);
  assert(J(await page.locator('[data-pane=places] .fmenu .fopt .grow').allInnerTexts()) === J(['★ Favorito', '👍 Gostei', '👎 Não gostei', '♥ Date']), 'filtro "Avaliação" (um menu só): Favorito, Gostei, Não gostei, Date');
  await page.locator('[data-pane=places] .fmenu [data-chip=dislike]').click(); await wait(250);
  await page.locator('[data-pane=places] [data-fclose]').click(); await wait(200);
  assert(J(await page.locator('[data-pane=places] .row .row-title').allInnerTexts()) === J(['Bar Bukowski']), 'filtro 👎 Não gostei');
  await page.locator('[data-pane=places] [data-act=clear-facets]').click(); await wait(250);

  // ---------- 4) ficha do local ----------
  console.log('Ficha do local');
  await page.locator('[data-pane=places] .row', { hasText: 'Theatro Municipal' }).locator('.row-main').click(); await wait(800);
  assert(J(await top().locator('.pd-act span:last-child').allInnerTexts()) === J(['Gostei', 'Não gostei', 'Favorito', 'Date', 'Já fui', 'Agendar', 'Mapas']), 'ações: Gostei, Não gostei, Favorito, Date, Já fui, Agendar, Mapas');
  assert((await top().locator('[data-act=like]').getAttribute('class')).includes('on') && await top().locator('.pd-chip.like').count() === 1, 'Gostei aceso (e o selo "Gostei" sobre a foto)');
  await shot('3-ficha');
  await top().locator('[data-act=dislike]').click(); await wait(300);
  assert(J(await flags('Theatro Municipal')) === J({ fav: false, liked: false, disliked: true }) && await top().locator('.pd-chip.dislike').count() === 1, 'Não gostei troca o Gostei');
  await top().locator('[data-act=dislike]').click(); await wait(300);
  assert(J(await flags('Theatro Municipal')) === J({ fav: false, liked: false, disliked: false }), 'tocar de novo tira a avaliação');

  // ---------- 5) cadastro ----------
  console.log('Cadastro');
  await top().locator('.pd-round[data-act=edit]').click(); await wait(700);
  const f = top();
  assert(await f.locator('.opseg button.on').count() === 0, 'campo "Avaliação" no cadastro (sem avaliação)');
  await f.locator('label.cell:has(input[name=favorite])').click(); await wait(150);
  assert((await f.locator('.opseg input[type=hidden]').inputValue()) === 'like', 'ligar Favorito marca 👍 Gostei');
  await f.locator('.opseg button[data-v=dislike]').click(); await wait(150);
  assert((await f.locator('.opseg input[type=hidden]').inputValue()) === 'dislike' && !(await f.locator('input[name=favorite]').isChecked()), '👎 desliga o Favorito');
  await shot('4-cadastro');
  await f.locator('[data-sheet=right]').click(); await wait(600);
  assert(J(await flags('Theatro Municipal')) === J({ fav: false, liked: false, disliked: true }), 'salvou Não gostei');
  await top().locator('[data-act=close]').click(); await wait(400);

  // ---------- 6) "Só encurtar o vizinho" corrigindo o passado ----------
  console.log('Só encurtar o vizinho no passado');
  const r = await page.evaluate(async () => {
    const s = await import('./js/store.js'); const t = await import('./js/time.js'); const sch = await import('./js/schedule.js'); const cf = await import('./js/conflicts.js');
    await s.updateSettings({ conflictPolicy: 'trim' });
    const y = t.dateKey(t.addDays(Date.now(), -1)); // ontem: tudo já passou
    const wd = t.parseDateKey(y).getDay();
    const from = t.dateKey(t.addDays(Date.now(), -5));
    await s.saveCommitment({ name: 'Dormir', kind: 'daily', slots: [{ id: 'd', startMin: 0, endMin: 8 * 60 + 30 }], startDate: from });
    await s.saveCommitment({ name: 'Terapia', kind: 'weekly', slots: [{ id: 'w', days: [wd], startMin: 9 * 60, endMin: 10 * 60 }], startDate: from });
    await s.runSweep();
    const ds = t.parseDateKey(y).getTime();
    const get = (n) => sch.expand(s.state, ds, ds + 864e5).find((o) => o.title === n);
    const d = get('Dormir');
    const before = get('Terapia').status;
    await cf.moveWithConflicts(d, d.start, t.atMinutes(y, 9 * 60 + 30), { drag: true });
    const tp = get('Terapia');
    return { before, terapia: t.fmtRange(tp.start, tp.end) };
  });
  assert(r.before === 'done' && r.terapia === '09:30–10:00', `ontem: "dormi até 9:30" deixa a terapia (já feita) 09:30–10:00 (${r.terapia})`);

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
