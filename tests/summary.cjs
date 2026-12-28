// Teste de ponta a ponta da versão 16 (iPhone emulado): barra de abas mais baixa e deslizável, aba Resumo
// (números, médias, detalhes ao tocar, barra "Seu tempo"), "Incluir no resumo" com o mesmo nome, e as fotos
// dos locais na Agenda e em Afazeres.
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/summary.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-v16-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `v16-${n}.png`) });
  const J = (x) => JSON.stringify(x);
  const tab = async (id) => { await page.click(`.tab[data-tab="${id}"]`); await wait(350); };
  const view = (id) => page.locator(`[data-view=${id}]`);
  const sheet = () => page.locator('.sheet-wrap.open').last();
  const S = (fn) => page.evaluate(async (src) => { const { state } = await import('./js/store.js'); return (0, eval)(src)(state); }, fn.toString());
  // o que o painel deveria mostrar, calculado direto pela lógica (testada à parte em tests/summary.test.mjs)
  const expected = (id, kind, mode) => page.evaluate(async ({ id, kind, mode }) => {
    const { state } = await import('./js/store.js'); const m = await import('./js/summary.js');
    const p = m.periodRange(kind, Date.now());
    const r = m.summarize(state, p.from, p.to, Date.now());
    const acc = id === 'programas' ? m.mergeAcc(m.CAT_IDS.concat('none').map((c) => r.get(`cat:${c}`))) : r.get(id);
    return m.fmtHours(m.measure(acc, p, mode));
  }, { id, kind, mode });

  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  await page.evaluate(async ({ png }) => {
    const s = await import('./js/store.js'); const t = await import('./js/time.js');
    await s.updateSettings({ installHintDismissed: true, backupSnoozeUntil: Date.now() + 7 * 864e5 });
    const today = t.startOfDay(Date.now());
    const k = (n) => t.dateKey(t.addDays(today, n));
    const at = (n, h, m = 0) => t.atMinutes(k(n), h * 60 + m);
    const ph = { thumb: png, full: png };
    const trilha = await s.savePlace({ name: 'Trilha Pedra Bonita', category: 'aventura' }, ph);
    const paq = await s.savePlace({ name: 'Ilha de Paquetá', category: 'aventura' }, ph);
    const theatro = await s.savePlace({ name: 'Theatro Municipal', category: 'cultura' }, ph);
    const museu = await s.savePlace({ name: 'Museu do Amanhã', category: 'cultura' }); // sem foto
    await s.saveVisit({ placeId: trilha.id, start: at(-1, 7), end: at(-1, 10) }); // 3h
    await s.saveVisit({ placeId: paq.id, start: at(-2, 12, 30), end: at(-2, 16) }); // 3h30
    await s.saveVisit({ placeId: trilha.id, start: at(-12, 8), end: at(-12, 11) }); // fora dos 7 dias, dentro dos 30
    await s.saveEvent({ placeId: theatro.id, name: 'Orquestra Sinfônica', start: at(-3, 19), end: at(-3, 21) }); // 2h
    await s.saveVisit({ placeId: museu.id, start: at(-4, 14), end: at(-4, 15), status: 'missed' }); // não conta
    await s.saveVisit({ placeId: theatro.id, start: at(2, 19), end: at(2, 21) }); // futuro: não conta
    await s.saveCommitment({ name: 'Trabalho', kind: 'weekly', slots: [{ id: 'a', days: [1, 2, 3, 4, 5], startMin: 9 * 60, endMin: 17 * 60 }], startDate: k(-40) });
    await s.saveCommitment({ name: 'trabalho', kind: 'once', start: at(-6, 10), end: at(-6, 13) });
    await s.saveCommitment({ name: 'Academia', kind: 'daily', slots: [{ id: 'd', startMin: 6 * 60, endMin: 7 * 60 }], startDate: k(-40) });
    await s.saveCommitment({ name: 'Dormir', kind: 'daily', resumo: true, slots: [{ id: 'n', startMin: 22 * 60, endMin: 6 * 60 + 30 }], startDate: k(-40) });
  }, { png: PNG });
  await page.reload({ waitUntil: 'networkidle' });
  await wait(600);

  // ---------- 1) barra de abas ----------
  console.log('Barra de abas');
  const tabs = await page.locator('.tab span').allInnerTexts();
  assert(J(tabs) === J(['Agenda', 'Explorar', 'Compromissos', 'Histórico', 'Resumo', 'To do', 'Notas']), `7 abas (sem Favoritos): Resumo, To do e Notas no fim (${tabs.join(' | ')})`);
  const barH = await page.locator('.tabbar').evaluate((el) => Math.round(el.getBoundingClientRect().height));
  assert(barH <= 52, `barra mais baixa (${barH}px aqui; no iPhone a margem de baixo também diminuiu 12px)`);
  // num celular mais estreito as abas não cabem: a barra desliza e mostra que tem mais
  await page.setViewportSize({ width: 340, height: 700 }); await wait(400);
  const sc = await page.locator('.tabbar').evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  assert(sc.sw > sc.cw + 20 && await page.locator('.tabbar-fade.r.show').count() === 1, `tela estreita: a barra desliza (${sc.sw} > ${sc.cw}) e esmaece a borda direita`);
  await page.locator('.tabbar').evaluate((el) => { el.scrollLeft = el.scrollWidth; }); await wait(300);
  assert(await page.locator('.tabbar-fade.l.show').count() === 1 && await page.locator('.tabbar-fade.r.show').count() === 0, 'deslizando até o fim: o esmaecido passa para a esquerda');
  await page.locator('.tabbar').evaluate((el) => { el.scrollLeft = 0; }); await wait(200);
  await tab('summary');
  const vis = await page.locator('.tab[data-tab="summary"]').evaluate((el) => { const r = el.getBoundingClientRect(); const b = el.parentElement.getBoundingClientRect(); return r.left >= b.left - 1 && r.right <= b.right + 1; });
  assert(vis, 'tocar numa aba meio escondida rola a barra até ela');
  await page.setViewportSize({ width: 393, height: 659 }); await wait(400);

  // ---------- 2) "Incluir no resumo" vale para o mesmo nome ----------
  console.log('Incluir no resumo (mesmo nome)');
  await tab('commitments');
  await view('commitments').locator('.row', { hasText: 'Trabalho' }).first().click(); await wait(500);
  const foot = await sheet().locator('[data-ref="resumo-foot"]').innerText();
  assert(/Também se chama/.test(foot) && /único/.test(foot), `o cadastro avisa que há outro com o mesmo nome (${foot.slice(0, 70)}…)`);
  assert(!(await sheet().locator('input[name=resumo]').isChecked()), '"Incluir no resumo" começa desligado');
  const swW = await sheet().locator('.sw').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  assert(swW.length >= 2 && swW.every((w) => w === 51), `os switches aparecem inteiros (${swW.join(', ')}px)`);
  await sheet().locator('input[name=resumo]').evaluate((el) => el.closest('label').click()); await wait(150);
  await sheet().locator('[data-sheet=right]').click(); await wait(500);
  const dlg = await page.locator('.alert').last().innerText();
  console.log('     aviso:', JSON.stringify(dlg.replace(/\n/g, ' / ')));
  assert(/também vão entrar no resumo/.test(dlg) && /Existe outro compromisso/.test(dlg) && /único/.test(dlg), 'ao salvar, avisa que o outro "Trabalho" também entra');
  await shot('01-aviso-mesmo-nome');
  await page.locator('.alert-btn', { hasText: 'Incluir os dois' }).click(); await wait(800);
  if (await page.locator('.as-wrap.open').count()) await page.locator('.as-wrap.open .as-btn').first().click();
  await wait(300);
  assert(J(await S((s) => s.commitments.filter((c) => c.name.trim().toLowerCase() === 'trabalho').map((c) => !!c.resumo))) === J([true, true]), 'os dois "Trabalho" ficaram no resumo');
  // um novo com o mesmo nome já nasce incluído
  await view('commitments').locator('.fab').click(); await wait(500);
  await sheet().locator('input[name=name]').fill('TRABALHO'); await wait(200);
  assert(await sheet().locator('input[name=resumo]').isChecked() && /Também se chama/.test(await sheet().locator('[data-ref="resumo-foot"]').innerText()), 'novo compromisso com o mesmo nome: "Incluir no resumo" já vem ligado, com o aviso');
  await sheet().locator('[data-sheet=left]').click(); await wait(400);

  // ---------- 3) Resumo ----------
  console.log('Resumo');
  await tab('summary');
  for (const [id, label] of [['programas', 'Programas'], ['cat:aventura', 'Aventura'], ['cat:cultura', 'Cultura'], ['grp:trabalho', 'Trabalho']]) {
    const raw = id === 'programas' ? (await view('summary').locator('.sm-total').innerText()).split('·')[0] : await view('summary').locator(`[data-kpi="${id}"] .mrow-v`).innerText();
    const ui = raw.replace(/\s+/g, '');
    const ex = (await expected(id, '7d', 'total')).replace(/\s+/g, '');
    assert(ui === ex, `${label}: ${ui} (esperado ${ex})`);
  }
  assert((await view('summary').locator('[data-kpi="cat:aventura"] .mrow-v').innerText()).trim() === '6h30', 'Aventura nos últimos 7 dias = 3h + 3h30 (o "não aconteceu" e o futuro ficam de fora)');
  assert((await view('summary').locator('[data-kpi="cat:cultura"] .mrow-v').innerText()).trim() === '2h', 'Cultura = o evento de 2h (a visita "não aconteceu" ao museu não conta)');
  assert(await view('summary').locator('[data-kpi="grp:academia"]').count() === 0, 'compromisso sem "Incluir no resumo" não aparece');
  await shot('02-resumo');
  await view('summary').locator('[data-mode=day]').click(); await wait(250);
  const nz = (x) => x.replace(/\s+/g, '');
  assert(nz(await view('summary').locator('[data-kpi="cat:aventura"] .mrow-v').innerText()) === nz(`${await expected('cat:aventura', '7d', 'day')}/dia`), 'Por dia: média por dia corrido');
  await view('summary').locator('[data-mode=biz]').click(); await wait(250);
  const bizUi = (await view('summary').locator('[data-kpi="grp:trabalho"] .mrow-v').innerText()).replace(/\s+/g, '');
  assert(bizUi === nz(`${await expected('grp:trabalho', '7d', 'biz')}/dia útil`), `Por dia útil (Trabalho): ${bizUi}`);
  assert(/7 dias · \d+ dias? út/.test(await view('summary').locator('[data-ref=cap]').innerText()), 'a linha de cima diz quantos dias e dias úteis tem o período');
  await view('summary').locator('[data-act=info]').click(); await wait(500);
  assert(/dias úteis/.test(await sheet().innerText()) && /Carnaval/.test(await sheet().innerText()), 'o ⓘ explica a conta (dias úteis, feriados)');
  await sheet().locator('[data-sheet=left]').click(); await wait(400);
  await view('summary').locator('[data-mode=total]').click(); await wait(250);
  // barra "Seu tempo"
  const legend = (await view('summary').locator('.legend .lg-i').allInnerTexts()).map((x) => x.replace(/\s+\d+%$/, '').trim());
  assert(legend[0] === 'Programas' && legend.includes('Trabalho') && legend.includes('Dormir') && legend[legend.length - 1] === 'Sem registro', `"Seu tempo": programas, compromissos e o que ficou sem registro (${legend.join(', ')})`);
  assert(await view('summary').locator('.kpi, .spark, .hero-v').count() === 0 && await view('summary').locator('.mrow').count() >= 6, 'tela principal enxuta: uma linha com barra por item');
  await view('summary').locator('.tseg').first().click(); await wait(200);
  assert(/Programas/.test(await view('summary').locator('[data-ref=tip]').innerText()), 'tocar numa parte da barra mostra o valor');
  // detalhes ao tocar
  await view('summary').locator('[data-kpi="cat:aventura"]').click(); await wait(700);
  assert(/Aventura · últimos 7 dias/.test(await sheet().locator('.sheet-title').innerText()), 'tocar no número abre os detalhes');
  const rows = await sheet().locator('.dt-row .row-title').allInnerTexts();
  assert(J(rows) === J(['Trilha Pedra Bonita', 'Ilha de Paquetá']), `lista do que foi contado, do mais recente (${rows})`);
  assert(await sheet().locator('.dt-row img.thumb').count() === 2 && /07:00–10:00/.test(await sheet().locator('.dt-row').first().innerText()), 'com a foto do local e o horário');
  assert(await sheet().locator('.colchart path').count() === 2, 'gráfico com uma coluna por dia (2 dias com aventura)');
  await sheet().locator('.col-hit').nth(4).click(); await wait(200); // anteontem (7 colunas, a última é hoje)
  assert(/: 3h30$/.test(await sheet().locator('[data-ref=dtip]').innerText()), 'tocar numa coluna mostra o valor do dia (anteontem: 3h30)');
  await shot('03-detalhe');
  await sheet().locator('[data-sheet=left]').click(); await wait(400);
  await view('summary').locator('[data-kpi="grp:dormir"]').click(); await wait(700);
  const heads = await sheet().locator('.sec-h span').allTextContents();
  const counts = await sheet().locator('.group').evaluateAll((gs) => gs.map((g) => g.querySelectorAll('.dt-row').length));
  const smalls = await sheet().locator('.sec-h small').allTextContents();
  console.log('     dormir:', JSON.stringify(heads), JSON.stringify(counts));
  assert(new Set(heads).size === heads.length && counts.every((n) => n === 1), 'Dormir: cada noite aparece uma vez, no dia em que começou (sem "duplicado")');
  assert(smalls[smalls.length - 1] === 'começou antes do período' && /no período/.test(await sheet().locator('.dt-row').last().innerText()), 'a noite que começou antes do período fica no dia dela, marcada (só as horas depois da meia-noite contam)');
  await shot('03b-dormir');
  await sheet().locator('[data-sheet=left]').click(); await wait(400);
  await view('summary').locator('[data-kpi="grp:trabalho"]').click(); await wait(700);
  const subs = await sheet().locator('.dt-row .row-sub').allInnerTexts();
  assert(subs.some((x) => /semanal/.test(x)) && subs.some((x) => /único/.test(x)), 'Trabalho junta o semanal e o único (mesmo nome)');
  await sheet().locator('[data-sheet=left]').click(); await wait(400);
  // períodos
  await view('summary').locator('[data-period="30d"]').click(); await wait(300);
  assert((await view('summary').locator('[data-kpi="cat:aventura"] .mrow-v').innerText()).trim() === '9h30', '30 dias inclui a trilha de 12 dias atrás (9h30)');
  await view('summary').locator('[data-period="custom"]').click(); await wait(300);
  assert(await view('summary').locator('.sm-custom input[name=from]').isVisible(), '"Período" mostra as datas de início e fim');
  const k2 = await page.evaluate(async () => { const t = await import('./js/time.js'); return t.dateKey(t.addDays(Date.now(), -2)); });
  await view('summary').locator('.sm-custom input[name=from]').fill(k2);
  await view('summary').locator('.sm-custom input[name=to]').fill(k2); await wait(300);
  assert((await view('summary').locator('[data-kpi="cat:aventura"] .mrow-v').innerText()).trim() === '3h30', 'período escolhido (só anteontem): 3h30 em Paquetá');

  // ---------- 4) fotos na Agenda e em Afazeres ----------
  console.log('Fotos');
  await tab('agenda');
  const k1 = await page.evaluate(async () => { const t = await import('./js/time.js'); return t.dateKey(t.addDays(Date.now(), -1)); });
  await page.locator('[data-ref=jump]').fill(k1); await wait(500);
  assert(await view('agenda').locator('.tl-b', { hasText: 'Trilha Pedra Bonita' }).locator('img.tl-ph').count() === 1, 'bloco da visita mostra a foto do local');
  assert(await view('agenda').locator('.tl-b', { hasText: 'Trabalho' }).locator('img.tl-ph').count() === 0, 'compromisso não tem foto');
  await page.click('.ag-head [data-mode=todos]'); await wait(450); // Afazeres agora fica dentro da Agenda
  const todosV = view('agenda').locator('.ag-todos');
  assert(await todosV.locator('.occ-row', { hasText: 'Theatro Municipal' }).first().locator('img.occ-ph').count() === 1, 'Afazeres mostra a foto do local');
  assert(await todosV.locator('.occ-row', { hasText: 'Museu do Amanhã' }).locator('img.occ-ph').count() === 0, 'local sem foto: sem miniatura');

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
