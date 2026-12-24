// Versão 23 (iPhone emulado, toques simulados):
//  1) filtro "Avaliação" num menu só: ★ Favorito, 👍 Gostei, 👎 Não gostei e ♥ Date
//     (Favorito/Gostei/Não gostei = qualquer um; Date soma com eles)
//  2) "Ir para…" no + da agenda: escolhe a região (ou sub-região) e a duração → horário avulso
//  3) agenda: faixa de dias que rola para os lados e linha do tempo contínua (passa de um dia para o outro)
//  4) áudios no Diário e Notas e nas Notas de visita (microfone falso do Chromium)
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/v23.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-v23-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR', permissions: ['microphone'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const cdp = await ctx.newCDPSession(page);
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `v23-${n}.png`) });
  const top = () => page.locator('.sheet-wrap.open').last();
  const asBtn = (text) => page.locator('.as-wrap.open .as-btn', { hasText: text });
  const S = (fn, arg) => page.evaluate(async ([src, a]) => { const { state } = await import('./js/store.js'); return (0, eval)(src)(state, a); }, [fn.toString(), arg]);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  async function drag(x0, y0, x1, y1, { hold = 480, steps = 8 } = {}) {
    await touch('touchStart', x0, y0);
    if (hold) await wait(hold);
    for (let i = 1; i <= steps; i++) { await touch('touchMove', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps); await wait(22); }
    await touch('touchEnd');
    await wait(700);
  }
  const DAY = 86400e3;
  const today = () => new Date().setHours(0, 0, 0, 0);
  const agenda = page.locator('[data-view=agenda]');
  // agenda contínua: rolar até um horário / posição de um horário na tela / horário na linha de referência
  const scrollToT = (t) => agenda.evaluate((el, t) => { const tl = el.querySelector('.tl'); const head = el.querySelector('.ag-head').getBoundingClientRect().bottom; el.scrollTop += tl.getBoundingClientRect().top + (t - Number(tl.dataset.origin)) / 60000 - head - 8; }, t);
  const yOf = (t) => page.evaluate((t) => { const tl = document.querySelector('[data-view=agenda] .tl'); return tl.getBoundingClientRect().top + (t - Number(tl.dataset.origin)) / 60000; }, t);
  const refT = () => page.evaluate(() => { const el = document.querySelector('[data-view=agenda]'); const tl = el.querySelector('.tl'); const ref = el.querySelector('.ag-head').getBoundingClientRect().bottom + 24; return Math.round(Number(tl.dataset.origin) + (ref - tl.getBoundingClientRect().top) * 60000); });
  const origin = async () => Number(await agenda.locator('.tl').getAttribute('data-origin'));
  const selDay = async () => Number(await page.locator('.wd.sel').getAttribute('data-day'));

  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  await page.evaluate(async () => {
    const s = await import('./js/store.js');
    await s.updateSettings({ installHintDismissed: true });
    const ft = await s.saveRegion({ name: 'Floresta da Tijuca', kind: 'region' });
    await s.saveRegion({ name: 'Leblon', kind: 'region' });
    await s.saveRegion({ name: 'Vista Chinesa', kind: 'sub', regionIds: [ft.id] });
    await s.savePlace({ name: 'Mirante A', category: 'aventura', favorite: true, liked: true, isDate: true });
    await s.savePlace({ name: 'Bar B', category: 'bares', liked: true });
    await s.savePlace({ name: 'Museu C', category: 'cultura', disliked: true, isDate: true });
    await s.savePlace({ name: 'Praia D', category: 'aventura', liked: true, isDate: true });
    await s.savePlace({ name: 'Teatro E', category: 'cultura' });
  });
  await page.reload({ waitUntil: 'networkidle' });
  await wait(600);

  // ---------- 1) filtro Avaliação ----------
  console.log('Filtro Avaliação');
  await page.click('.tab[data-tab=explore]'); await wait(400);
  const places = page.locator('[data-pane=places]');
  const names = async () => (await places.locator('.row .row-title').allInnerTexts()).sort();
  const pills = await places.locator('.fdrop').allInnerTexts();
  assert(pills.includes('Avaliação') && !pills.some((p) => /Favorito/.test(p)), `um menu "Avaliação" só (sem "Favorito/Date" separado): ${J(pills)}`);
  await places.locator('[data-fdrop=mark]').click(); await wait(250);
  const opts = await places.locator('.fmenu .fopt .grow').allInnerTexts();
  assert(J(opts) === J(['★ Favorito', '👍 Gostei', '👎 Não gostei', '♥ Date']), 'opções: Favorito, Gostei, Não gostei, Date');
  const cnt = async (v) => Number(await places.locator(`.fmenu [data-chip=${v}] small`).innerText());
  assert(J([await cnt('fav'), await cnt('like'), await cnt('dislike'), await cnt('date')]) === J([1, 3, 1, 3]), 'contagens: 1 favorito, 3 gostei (favorito conta), 1 não gostei, 3 date');
  await shot('1-avaliacao');
  await places.locator('.fmenu [data-chip=like]').click(); await wait(200);
  assert(J(await names()) === J(['Bar B', 'Mirante A', 'Praia D']), 'Gostei: os 3 (o favorito entra junto)');
  await places.locator('.fmenu [data-chip=dislike]').click(); await wait(200);
  assert(J(await names()) === J(['Bar B', 'Mirante A', 'Museu C', 'Praia D']), 'Gostei + Não gostei = qualquer um dos dois');
  await places.locator('.fmenu [data-chip=date]').click(); await wait(200);
  assert(J(await names()) === J(['Mirante A', 'Museu C', 'Praia D']), '+ Date soma: só os avaliados que também são date');
  await places.locator('.fmenu [data-chip=like]').click(); await places.locator('.fmenu [data-chip=dislike]').click(); await wait(200);
  assert(J(await names()) === J(['Mirante A', 'Museu C', 'Praia D']), 'só Date: os 3 dates');
  await places.locator('.fmenu [data-chip=fav]').click(); await wait(200);
  assert(J(await names()) === J(['Mirante A']), 'Favorito + Date: só o que é os dois');
  assert(/Date soma/.test(await places.locator('.fmenu-hint').innerText()), 'o menu explica a regra');
  await places.locator('[data-fclose]').click(); await wait(150);
  assert((await places.locator('.fdrop[data-fdrop=mark]').innerText()).includes('2') || await places.locator('.fdrop.on').count() === 1, 'o botão fica aceso com o que está marcado');
  await places.locator('[data-act=clear-facets]').click(); await wait(250);
  assert((await names()).length === 5, '"Limpar" volta a mostrar todos');

  // ---------- 2) agenda: faixa de dias ----------
  console.log('Faixa de dias');
  await page.click('.tab[data-tab=agenda]'); await wait(500);
  assert(await page.locator('.wk-nav').count() === 0, 'sem as setinhas de semana');
  const strip = page.locator('[data-ref=week]');
  const st = await strip.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, n: el.children.length, snap: getComputedStyle(el).scrollSnapType }));
  assert(st.n === 119 && st.sw > st.cw * 10 && /x/.test(st.snap), `a faixa tem ~4 meses de dias e rola para os lados, parando em cada dia (${J(st)})`);
  const selBox = await page.locator('.wd.sel').boundingBox();
  assert(selBox.x >= 0 && selBox.x + selBox.width <= 393 && await selDay() === today(), 'abre mostrando hoje');
  // deslizar com o dedo (rolagem nativa) — o dia escolhido não muda, o mês acompanha o que aparece
  const sb = await strip.boundingBox();
  await page.mouse.move(sb.x + 300, sb.y + 30);
  await strip.evaluate((el) => { el.scrollBy({ left: el.clientWidth * 5 }); }); await wait(600);
  assert(await selDay() === today(), 'deslizar a faixa não troca o dia sozinho');
  const month = await page.locator('[data-ref=month]').innerText();
  const firstVis = await page.evaluate(() => { const el = document.querySelector('[data-ref=week]'); const cw = el.firstElementChild.offsetWidth; return Number(el.children[Math.round(el.scrollLeft / cw) + 3].dataset.day); });
  const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  assert(month.startsWith(MESES[new Date(firstVis).getMonth()]), `o mês segue os dias que aparecem (${month})`);
  // tocar num dia que só aparece depois de deslizar
  const target = await page.evaluate(() => { const el = document.querySelector('[data-ref=week]'); const cw = el.firstElementChild.offsetWidth; return el.children[Math.round(el.scrollLeft / cw) + 2].dataset.day; });
  await page.locator(`.wd[data-day="${target}"]`).click(); await wait(500);
  assert(await selDay() === Number(target) && await origin() === Number(target) - 3 * DAY, 'tocar no dia: abre ele (com 3 dias antes e 3 depois montados)');
  await shot('2-faixa');
  await page.locator('[data-act=today]').click(); await wait(500);
  assert(await selDay() === today() && /^Hoje/.test(await page.locator('[data-ref=daytitle]').innerText()), '"Hoje" volta para hoje (faixa e título)');

  // ---------- 3) linha do tempo contínua ----------
  console.log('Rolagem contínua');
  const T = today();
  await page.evaluate(async ([T, DAY]) => {
    const s = await import('./js/store.js');
    await s.saveItem({ title: 'Festa', start: T + DAY + 30 * 60e3, end: T + DAY + 150 * 60e3 }); // amanhã 00:30–02:30
    await s.saveItem({ title: 'Jantar', start: T - DAY + 20 * 3600e3, end: T - DAY + 21 * 3600e3 }); // ontem 20:00
  }, [T, DAY]); await wait(400);
  assert(await agenda.locator('.tl-dlab').count() === 7 && /Hoje/.test(await agenda.locator(`.tl-dlab[data-d="${T}"]`).innerText()), 'divisores de dia na meia-noite ("Hoje · …")');
  await scrollToT(T - DAY + 19 * 3600e3); await wait(400); // ontem 19:00
  assert(await selDay() === T - DAY && /^Ontem/.test(await page.locator('[data-ref=daytitle]').innerText()), 'subindo até ontem, a faixa e o título passam para ontem');
  assert(await agenda.locator('.tl-b', { hasText: 'Jantar' }).isVisible(), 'o que é de ontem aparece sem trocar de dia');
  await shot('3-ontem');
  // tocar num horário vazio de ontem → adicionar naquele dia
  const y10 = await yOf(T - DAY + 22 * 3600e3);
  await page.touchscreen.tap(200, y10 + 5); await wait(500);
  assert(/Ontem, 22:00/.test(await page.locator('.as-wrap.open .as-msg').first().innerText()), 'tocar num horário de ontem: "Adicionar" já em ontem 22:00');
  await page.locator('.as-wrap.open .as-cancel').click(); await wait(400);
  // parar perto da ponta: a janela anda sem mexer no que aparece
  const o0 = await origin();
  await scrollToT(T - 2 * DAY + 12 * 3600e3); await wait(150);
  const before = await refT();
  await wait(600);
  const o1 = await origin();
  const after = await refT();
  assert(o1 === o0 - 2 * DAY && Math.abs(after - before) < 2 * 60e3, `parou 2 dias antes: a janela andou 2 dias e a tela ficou no mesmo horário (${(o0 - o1) / DAY} dias, ${Math.round((after - before) / 1000)}s)`);
  // botão da ponta (caso chegue nela rolando rápido)
  await agenda.evaluate((el) => { el.scrollTop = 0; }); await wait(100);
  const b0 = await refT();
  await agenda.locator('[data-act=more-before]').click(); await wait(300);
  assert(await origin() === o1 - 3 * DAY && Math.abs(await refT() - b0) < 2 * 60e3, '"Dias antes de…" no topo carrega mais 3 dias, sem pular');
  // arrastar de um dia para o outro: a festa (amanhã 00:30) para hoje 23:00
  await page.locator('[data-act=today]').click(); await wait(500);
  await scrollToT(T + 21 * 3600e3); await wait(400);
  let fb = await agenda.locator('.tl-b', { hasText: 'Festa' }).boundingBox();
  await drag(fb.x + fb.width / 2, fb.y + 30, fb.x + fb.width / 2, fb.y + 30 - 90);
  if (await page.locator('.as-wrap.open').count()) await page.locator('.as-wrap.open .as-cancel').click();
  const festa = await S((st) => { const i = st.items.find((x) => x.title === 'Festa'); const d = new Date(i.start); const e = new Date(i.end); return [d.getDate(), d.getHours(), d.getMinutes(), e.getHours(), e.getMinutes()]; });
  assert(J(festa) === J([new Date(T).getDate(), 23, 0, 1, 0]), `arrastar a festa de amanhã 00:30 para cima: hoje 23:00–01:00 (${J(festa)})`);
  await shot('4-festa');

  // ---------- 4) Ir para… ----------
  console.log('Ir para…');
  await scrollToT(T + DAY + 13 * 3600e3); await wait(400);
  if (await agenda.locator('.tl-b.sel').count()) { await page.touchscreen.tap(200, (await yOf(T + DAY + 14 * 3600e3)) + 5); await wait(400); } // o 1º toque só tira a seleção (a festa ficou selecionada)
  await page.touchscreen.tap(200, (await yOf(T + DAY + 15 * 3600e3)) + 5); await wait(500);
  const acts = await page.locator('.as-wrap.open .as-btn').allInnerTexts();
  assert(/^Ir para/.test(acts[0]), `primeira opção: "Ir para…" (${J(acts.slice(0, 2))})`);
  await asBtn('Ir para').click(); await wait(500);
  assert(await top().locator('.sheet-title').innerText() === 'Ir para…', 'abre a lista das regiões');
  const rows = await top().locator('.goto-row .row-title').allInnerTexts();
  assert(J(rows) === J(['Floresta da Tijuca', 'Vista Chinesa', 'Leblon']), `regiões com as sub-regiões embaixo: ${J(rows)}`);
  assert(/Amanhã, 15:00 · até 15:30/.test(await top().locator('.goto-when').innerText()), 'mostra o horário tocado e até quando (30 min)');
  await shot('5-ir-para');
  await top().locator('input[name=q]').fill('leb'); await wait(200);
  assert(J(await top().locator('.goto-row .row-title').allInnerTexts()) === J(['Leblon']), 'busca: "leb" acha o Leblon');
  await top().locator('input[name=q]').fill(''); await wait(200);
  await top().locator('[data-dur="45"]').click(); await wait(150);
  assert(/até 15:45/.test(await top().locator('.goto-when').innerText()), 'trocar a duração (45 min)');
  await top().locator('.goto-row', { hasText: 'Floresta da Tijuca' }).click(); await wait(700);
  const ir = await S((st) => { const i = st.items.find((x) => x.title === 'Ir para Floresta da Tijuca'); return i && { note: i.note, h: new Date(i.start).getHours(), m: (i.end - i.start) / 60e3, goto: !!i.goto }; });
  assert(ir && ir.note === 'Deslocamento' && ir.h === 15 && ir.m === 45 && ir.goto, `horário avulso "Ir para Floresta da Tijuca" 15:00–15:45 (${J(ir)})`);
  assert(await page.locator('.sheet-wrap.open').count() === 0 && await agenda.locator('.tl-b', { hasText: 'Ir para Floresta da Tijuca' }).count() === 1, 'aparece na agenda (sem formulário para preencher)');
  // pelo + (sem horário tocado) e escolhendo a sub-região; bate com o anterior → pergunta
  await page.evaluate(async ([T, DAY]) => { const s = await import('./js/store.js'); await s.saveItem({ title: 'Reunião', start: T + DAY + 16 * 3600e3, end: T + DAY + 17 * 3600e3 }); }, [T, DAY]); await wait(300);
  await page.touchscreen.tap(200, (await yOf(T + DAY + 15 * 3600e3 + 50 * 60e3)) + 3); await wait(500);
  await asBtn('Ir para').click(); await wait(500);
  await top().locator('.goto-row', { hasText: 'Vista Chinesa' }).click(); await wait(600);
  assert(await page.locator('.as-wrap.open').count() === 1, 'se bate com outro horário, pergunta o que fazer (como no resto da agenda)');
  await asBtn('Manter sobreposto').click(); await wait(600);
  assert(await S((st) => !!st.items.find((x) => x.title === 'Ir para Vista Chinesa')), 'sub-região também vira "Ir para Vista Chinesa"');
  await shot('6-ir-para-agenda');

  // ---------- 5) áudios ----------
  console.log('Áudios');
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.saveCat({ scope: 'note', name: 'Diário' }); });
  await page.evaluate(() => document.querySelector('.tabbar .tab[data-tab=notes]').scrollIntoView()); await page.click('.tab[data-tab=notes]'); await wait(400);
  await page.locator('[data-view=notes] .fab').click(); await wait(600);
  await top().locator('textarea[name=body]').fill('Ideias do dia');
  await top().locator('[data-act=add-audio]').click(); await wait(500);
  assert(await top().locator('.rec-btn').isVisible() && /Toque para gravar/.test(await top().locator('.rec-hint').innerText()), 'gravador: toque para gravar');
  await top().locator('.rec-btn').click(); await wait(1800);
  assert(/Gravando/.test(await top().locator('.rec-hint').innerText()) && (await top().locator('.rec-time').innerText()) !== '0:00', 'gravando (o tempo anda)');
  await shot('7-gravando');
  await top().locator('.rec-btn').click(); await wait(1000);
  assert(await top().locator('.rec-prev .aud').count() === 1, 'parou: dá para ouvir antes de usar');
  await top().locator('[data-sheet=right]').click(); await wait(500);
  assert(await top().locator('.note-audios .aud').count() === 1, 'o áudio entra na nota');
  await top().locator('[data-sheet=right]').click(); await wait(700);
  const note = await S((st) => { const n = st.notes.find((x) => /Ideias/.test(x.body)); return { ids: n.audioIds, dur: n.audioDurs[n.audioIds[0]] }; });
  assert(note.ids.length === 1 && note.dur > 1000, `nota salva com 1 áudio de ${(note.dur / 1000).toFixed(1)} s`);
  assert(/\b1\b/.test(await page.locator('[data-view=notes] .ncard-meta').first().innerText()), 'o cartão mostra o ícone do áudio');
  const audId = note.ids[0];
  const stored = await page.evaluate(async (id) => { const s = await import('./js/store.js'); const a = await s.getAudio(id); return a && a.slice(0, 11); }, audId);
  assert(stored === 'data:audio/', 'o áudio fica guardado no aparelho');
  // tocar
  await page.locator('[data-view=notes] .ncard').first().click(); await wait(700);
  await top().locator('[data-act=aud-play]').click(); await wait(700);
  assert(await top().locator('.aud.playing').count() === 1, '▶ toca o áudio (o botão vira ⏸)');
  await top().locator('[data-act=aud-play]').click(); await wait(300);
  assert(await top().locator('.aud.playing').count() === 0, '⏸ pausa');
  // backup
  const back = await page.evaluate(async () => { const s = await import('./js/store.js'); const d = await s.exportData(); return d.photos.filter((p) => p.kind === 'audio').length; });
  assert(back === 1, 'o backup leva o áudio junto');
  // tirar o áudio da nota → sai do aparelho também
  await top().locator('[data-act=aud-rm]').click(); await wait(200);
  await top().locator('[data-sheet=right]').click(); await wait(700);
  const gone = await page.evaluate(async (id) => { const s = await import('./js/store.js'); return !(await s.getAudio(id)) && !s.state.notes[0].audioIds.length; }, audId);
  assert(gone, 'tirar o áudio da nota apaga o arquivo');
  // nota de visita em áudio
  const pid = await page.evaluate(async () => { const s = await import('./js/store.js'); return (await s.savePlace({ name: 'Ilha de Paquetá' })).id; });
  await page.evaluate(async (id) => { (await import('./js/sheets.js')).openPlaceDetail(id, { tab: 'notes' }); }, pid); await wait(800);
  await top().locator('textarea[data-ref=newnote]').fill('Barca das 10h');
  await top().locator('[data-act=add-audio-note]').click(); await wait(500);
  await top().locator('.rec-btn').click(); await wait(1300);
  await top().locator('.rec-btn').click(); await wait(900);
  await top().locator('[data-sheet=right]').click(); await wait(700);
  assert(await top().locator('.pv-note .aud').count() === 1 && /Barca das 10h/.test(await top().locator('.pv-note').first().innerText()), 'nota de visita com áudio (o texto escrito vai junto)');
  await shot('8-nota-visita');
  const vAud = await S((st, id) => st.places.find((p) => p.id === id).visitNotes[0].audioIds[0], pid);
  await top().locator('.pv-note .pv-note-text').first().click(); await wait(600);
  await top().locator('[data-act=delete]').click(); await wait(300);
  await page.locator('.alert-btn.destructive').click(); await wait(600);
  const vGone = await page.evaluate(async (id) => { const s = await import('./js/store.js'); return !(await s.getAudio(id)); }, vAud);
  assert(vGone, 'excluir a nota de visita apaga o áudio dela');

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
