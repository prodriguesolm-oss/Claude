// Layout 3 — tela "Hoje" (iPhone emulado, relógio controlado):
//  1) cada seção com os dados certos: Agora (barra, "termina em"), A seguir (contagem), Ir para (mais usadas,
//     sem região apagada), Hoje na agenda (feitos / agora / dobra dos de mais cedo), Tarefas (prazo até 3 dias,
//     etapa travada), Ideias para sair (ordem ★ > 👍 > ♥), Sua semana (horas da semana) e Última nota;
//  2) o relógio anda (page.clock): a contagem e a barra se atualizam a cada minuto, e a saudação muda;
//  3) "Terminei agora" encurta o que está acontecendo e oferece adiantar o próximo;
//  4) "Ir para" com um toque cria o horário avulso (perguntando sobre o conflito) e explica num aviso;
//     "Outra região…" abre a escolha de região;
//  5) ✓ das tarefas (com confirmação quando há subtarefas) e o aviso da etapa que vem antes;
//  6) toques que levam a outras telas (agenda, To do, resumo) e que abrem as fichas;
//  7) sem dados: "Livre agora", "nada nos próximos 7 dias" e o convite para cadastrar regiões; sem erros no console.
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/layout3-today.cjs
//      (APP_URL=http://localhost:PORTA/ para outra porta; o teste abre sempre com ?layout=3)
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-today-'));
const BASE = new URL(process.env.APP_URL || 'http://localhost:8765/');
BASE.searchParams.set('layout', '3');
const APP_URL = BASE.toString();
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }
const MIN = 60e3;
const T0 = new Date('2026-12-29T00:00:00-03:00').getTime(); // terça-feira
const NOW = T0 + (14 * 60 + 20) * MIN; // 14:20

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 15'], viewport: { width: 393, height: 852 }, deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `today-${n}.png`) });
  const S = (fn, arg) => page.evaluate(async ([src, a]) => { const { state } = await import('./js/store.js'); return (0, eval)(src)(state, a); }, [fn.toString(), arg]);
  const top = () => page.locator('.sheet-wrap.open').last();
  const closeSheet = async () => { await top().locator('[data-sheet=left]').click(); await wait(450); };
  const view = page.locator('[data-view=today]');
  const sec = (k) => view.locator(`[data-sec=${k}]`);
  const text = async (loc) => (await loc.innerText()).replace(/\s+/g, ' ').trim();
  const toastText = async () => { await wait(150); return (await page.locator('#toast.show').count()) ? text(page.locator('#toast')) : ''; };
  const tab = (id) => page.click(`.tabbar .tab[data-tab=${id}]`);
  const shown = () => page.evaluate(() => document.querySelector('#views > .view:not([hidden])')?.dataset.view);
  const pageNow = () => page.evaluate(() => Date.now());
  const hm = (t) => page.evaluate((t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }, t);
  const roundUp5 = (t) => page.evaluate(async (t) => (await import('./js/time.js')).roundUp(t, 5), t);

  await page.clock.install({ time: new Date(NOW) });
  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(500);
  console.log('Abertura');
  assert(await page.evaluate(() => document.documentElement.dataset.layout) === '3', 'Layout 3 ativo');
  assert(await shown() === 'today', 'abre na tela Hoje');
  assert(await view.locator('header.vh .vh-row h1').innerText() === 'Hoje', 'título "Hoje" no cabeçalho padrão (header.vh > .vh-row > h1)');
  assert(await view.locator('header.vh .vh-right [data-act=search][aria-label=Buscar]').count() === 1, 'botão de busca no canto do título');

  // ---------- dados de teste (relativos a "agora" = 14:20 de uma terça) ----------
  const ids = await page.evaluate(async (T0) => {
    const s = await import('./js/store.js');
    const at = (d, h, m = 0) => T0 + d * 864e5 + (h * 60 + m) * 6e4;
    const dk = (d) => { const x = new Date(T0 + d * 864e5); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
    const zs = await s.saveRegion({ name: 'Zona Sul', kind: 'region' });
    const ce = await s.saveRegion({ name: 'Centro', kind: 'region' });
    const lb = await s.saveRegion({ name: 'Leblon', kind: 'sub', regionIds: [zs.id] });
    const lp = await s.saveRegion({ name: 'Lapa', kind: 'sub', regionIds: [ce.id] });
    const nt = await s.saveRegion({ name: 'Niterói', kind: 'region' });
    // "Ir para" já usados: Leblon 3x, Centro 2x, Lapa 1x, Niterói 4x (região apagada depois: não aparece)
    for (let i = 1; i <= 3; i++) await s.saveItem({ title: 'Ir para Leblon', note: 'Deslocamento', start: at(-i * 2, 18), end: at(-i * 2, 18, 30), goto: lb.id });
    for (let i = 1; i <= 2; i++) await s.saveItem({ title: 'Ir para Centro', note: 'Deslocamento', start: at(-i * 3, 9), end: at(-i * 3, 9, 30), goto: ce.id });
    await s.saveItem({ title: 'Ir para Lapa', note: 'Deslocamento', start: at(-8, 9), end: at(-8, 9, 30), goto: lp.id });
    for (let i = 1; i <= 4; i++) await s.saveItem({ title: 'Ir para Niterói', note: 'Deslocamento', start: at(-10 - i, 9), end: at(-10 - i, 9, 30), goto: nt.id });
    await s.deleteRegion(nt.id);
    // locais
    const mir = await s.savePlace({ name: 'Mirante', category: 'aventura' });
    const bar = await s.savePlace({ name: 'Bar Astor', category: 'bares', favorite: true });
    const ccbb = await s.savePlace({ name: 'CCBB', category: 'cultura', liked: true });
    await s.savePlace({ name: 'Museu do Amanhã', category: 'cultura', disliked: true });
    await s.savePlace({ name: 'Theatro Municipal', category: 'cultura' });
    await s.savePlace({ name: 'Pedra da Gávea', category: 'aventura', isDate: true });
    await s.savePlace({ name: 'Ilha de Paquetá', category: 'aventura', liked: true, isDate: true });
    await s.savePlace({ name: 'Parque Lage', category: 'aventura', favorite: true });
    // agenda: ontem (segunda) no bar, hoje cedo no mirante, agora no CCBB, depois dentista e terapia, amanhã feira
    await s.saveVisit({ placeId: bar.id, start: at(-1, 20), end: at(-1, 22) });
    await s.saveVisit({ placeId: mir.id, start: at(0, 9), end: at(0, 10, 30) });
    const ev = await s.saveEvent({ name: 'Exposição Tarsila', placeId: ccbb.id, start: at(0, 14), end: at(0, 15), category: 'cultura' });
    const den = await s.saveItem({ title: 'Dentista', note: 'Dr. Paulo', start: at(0, 16), end: at(0, 17) });
    await s.saveCommitment({ name: 'Terapia', kind: 'weekly', slots: [{ id: 't', days: [new Date(T0).getDay()], startMin: 19 * 60, endMin: 20 * 60 }], startDate: dk(-14) });
    await s.saveItem({ title: 'Feira', start: at(1, 10), end: at(1, 11) });
    // tarefas
    const ca = await s.saveCat({ scope: 'task', name: 'Casa' });
    const cd = await s.saveCat({ scope: 'task', name: 'Documentos' });
    await s.saveTask({ title: 'Devolver o livro', catId: ca.id, due: dk(-2) });
    const ipva = await s.saveTask({ title: 'Pagar o IPVA', catId: cd.id, due: dk(0) });
    await s.saveTask({ title: 'Óculos de grau', catId: ca.id, due: dk(1), favorite: true });
    await s.saveTask({ title: 'Ler O Mestre e Margarida', catId: ca.id, due: dk(5) });
    await s.saveTask({ title: 'Já feita', catId: ca.id, due: dk(0), done: true });
    const pass = await s.saveTaskTree({ title: 'Passaporte', catId: cd.id }, [{ title: 'Agendar' }, { title: 'Pagar GRU' }, { title: 'Ir à PF' }], true);
    const gru = s.state.tasks.find((t) => t.parentId === pass.id && t.title === 'Pagar GRU');
    await s.saveTask({ id: gru.id, due: dk(0) });
    const mud = await s.saveTaskTree({ title: 'Mudança', catId: ca.id, due: dk(3) }, [{ title: 'Caixas' }, { title: 'Frete' }], false);
    // nota
    await s.saveNote({ title: 'Camus', body: 'O mito de Sísifo: é preciso imaginar Sísifo feliz.', catId: null });
    return { lb: lb.id, ce: ce.id, lp: lp.id, ev: ev.id, den: den.id, ipva: ipva.id, gru: gru.id, mud: mud.id, ccbb: ccbb.id };
  }, T0);
  await page.reload({ waitUntil: 'networkidle' });
  await wait(800);
  await shot('1-inicio');

  // ---------- 1) seções ----------
  console.log('Saudação e Agora');
  assert(await text(sec('greet')) === 'Boa tarde · terça-feira, 29 de dezembro', `saudação + data longa: ${J(await text(sec('greet')))}`);
  const hero = sec('now').locator('.td-hero');
  assert(await hero.count() === 1, 'um cartão "Agora"');
  assert(/Exposição Tarsila/.test(await text(hero)) && /CCBB/.test(await text(hero)), 'título e local do que está acontecendo');
  assert(await hero.locator('.td-range').innerText() === '14:00–15:00', 'horário 14:00–15:00');
  const leftTxt = async () => hero.locator('.td-left').innerText();
  const left0 = await leftTxt();
  assert(left0 === 'termina em 40 min', `"termina em 40 min": ${J(left0)}`);
  const pct = async () => parseFloat(await hero.locator('.td-prog i').evaluate((el) => el.style.width));
  const p0 = await pct();
  assert(Math.abs(p0 - 33.3) < 2, `barra do tempo decorrido ≈ 33%: ${p0}`);
  assert(await sec('now').locator('.td-live').count() === 1, 'ponto "ao vivo" ao lado de "Agora"');
  assert(await hero.locator('[data-act=finish]').innerText() === 'Terminei agora', 'botão "Terminei agora"');

  console.log('A seguir');
  const tiles = sec('next').locator('.td-tile');
  assert(await tiles.count() === 2, 'os próximos 2 de hoje');
  const tileWhen = async (i) => tiles.nth(i).locator('.td-tile-when').innerText();
  assert(/Dentista/.test(await text(tiles.nth(0))) && (await tileWhen(0)).toLowerCase() === 'em 1h40', `Dentista "em 1h40": ${J(await tileWhen(0))}`);
  assert(/Terapia/.test(await text(tiles.nth(1))) && (await tileWhen(1)).toLowerCase() === 'em 4h40', `Terapia "em 4h40": ${J(await tileWhen(1))}`);
  assert(!/Feira/.test(await text(sec('next'))), 'amanhã não entra enquanto houver algo hoje');

  console.log('Ir para…');
  const chips = await sec('goto').locator('.td-chip[data-goto] span').allInnerTexts();
  assert(J(chips) === J(['Leblon', 'Centro', 'Lapa']), `as mais usadas primeiro, sem a região apagada: ${J(chips)}`);
  assert(await sec('goto').locator('.td-chip.more[data-act=goto-other]').innerText() === 'Outra região…', 'chip "Outra região…"');
  assert(/14:20 · 30 min/.test(await text(sec('goto').locator('.td-h'))), 'o cabeçalho diz o que um toque cria (14:20 · 30 min)');

  console.log('Hoje na agenda');
  const dayRows = sec('day').locator('.td-row[data-key]');
  assert(J(await dayRows.locator('.td-row-title').allInnerTexts()) === J(['Mirante', 'Exposição Tarsila', 'Dentista', 'Terapia']), 'itens de hoje em ordem de horário');
  assert(await sec('day').locator('.td-row.st-done').count() === 1 && /Mirante/.test(await text(sec('day').locator('.td-row.st-done'))), 'o que já foi feito aparece como feito');
  assert(/Agora/.test(await text(sec('day').locator('.td-row.st-ongoing'))), 'o que está acontecendo fica destacado ("Agora")');

  console.log('Tarefas');
  const taskTitles = async () => sec('tasks').locator('.td-task .td-task-title').allInnerTexts();
  assert(J(await taskTitles()) === J(['Devolver o livro', 'Pagar o IPVA', 'Pagar GRU', 'Óculos de grau', 'Mudança']), `prazo em até 3 dias ou atrasadas, a mais urgente primeiro: ${J(await taskTitles())}`);
  const dues = await sec('tasks').locator('.td-due').allInnerTexts();
  assert(J(dues) === J(['atrasada · 2 dias', 'vence hoje', 'vence hoje', 'vence amanhã', 'vence em 3 dias']), `prazos: ${J(dues)}`);
  const tones = await sec('tasks').locator('.td-due').evaluateAll((els) => els.map((e) => e.classList[1]));
  assert(J(tones) === J(['late', 'today', 'today', 'soon', 'soon']), 'tons: atrasada, hoje, em breve');
  const gruRow = sec('tasks').locator('.td-task').nth(2);
  assert(/depois de “Agendar” · Passaporte/.test(await text(gruRow)), `etapa com prazo, ainda travada: diz o que vem antes e de qual tarefa é (${J(await text(gruRow))})`);
  assert(await gruRow.locator('.td-lock').count() === 1 && await gruRow.locator('[data-act=task-done]').count() === 0, 'etapa travada: cadeado no lugar do ✓ (como no To do), nada para tocar que não funcione');

  console.log('Ideias para sair');
  const ideas = await sec('ideas').locator('.td-idea .td-idea-name').allInnerTexts();
  assert(J(ideas) === J(['Parque Lage', 'Ilha de Paquetá', 'Pedra da Gávea', 'Theatro Municipal']), `não visitados (sem 👎 e sem os já marcados na agenda), ★ > 👍 > ♥ > recentes: ${J(ideas)}`);
  assert(await sec('ideas').locator('.td-idea').first().locator('.td-mark.star').count() === 1, '★ no cartão do favorito');
  assert(await sec('ideas').locator('.td-idea').nth(1).locator('.td-mark.heart').count() === 1, '♥ no cartão do Date');
  assert(await sec('ideas').locator('.td-idea .td-idea-init').count() === 4, 'sem foto: iniciais no lugar');

  console.log('Últimos 7 dias e Última nota');
  assert(/Últimos 7 dias/.test(await text(sec('week').locator('.td-h'))), 'o cartão diz o período: últimos 7 dias (o mesmo do Resumo)');
  // últimos 7 dias: bar 2h (ontem) + mirante 1h30 (hoje) + exposição 20 min (até agora) = 3h50
  assert(await sec('week').locator('.td-week-total').innerText() === '3h50', `horas em programas na semana: ${await sec('week').locator('.td-week-total').innerText()}`);
  const cats = await sec('week').locator('.td-cat-n').allInnerTexts();
  assert(J(cats.map((c) => c.trim())) === J(['Bares e restaurantes', 'Aventura', 'Cultura']), `categorias com barra, a maior primeiro: ${J(cats)}`);
  assert(await sec('week').locator('.td-spark-d').count() === 7 && await sec('week').locator('.td-spark-d').last().evaluate((d) => d.classList.contains('today')), 'um tracinho por dia, hoje por último');
  assert(/Camus/.test(await text(sec('note'))) && /Sísifo/.test(await text(sec('note'))), 'última nota: título e trecho');
  await shot('2-secoes');

  // ---------- 2) o relógio anda ----------
  console.log('A cada minuto');
  await page.clock.fastForward('05:00');
  await wait(400);
  const left1 = await leftTxt();
  assert(left1 === 'termina em 35 min', `"termina em" atualiza sozinho: ${J(left1)}`);
  assert((await tileWhen(0)).toLowerCase() === 'em 1h35', `contagem do próximo atualiza: ${J(await tileWhen(0))}`);
  assert(await pct() > p0 + 5, 'a barra anda');
  assert(/14:25 · 30 min/.test(await text(sec('goto').locator('.td-h'))), 'o horário do "Ir para" acompanha');

  // ---------- 3) Terminei agora ----------
  console.log('Terminei agora');
  const t0 = await pageNow();
  await hero.locator('[data-act=finish]').click();
  await wait(600);
  const ev = await S((s, id) => s.events.find((e) => e.id === id), ids.ev);
  const expEnd = Math.floor(t0 / (5 * MIN)) * 5 * MIN;
  assert(ev.end === expEnd && ev.start === NOW - 20 * MIN, `encurtado até agora (${await hm(ev.end)})`);
  assert(ev.status === 'done', 'e fica como feito');
  assert(await sec('now').locator('.td-free').count() === 1 && /Livre agora/.test(await text(sec('now'))), '"Livre agora" no lugar');
  assert(/Até 16:00 · Dentista/.test(await text(sec('now'))), 'livre até o próximo');
  const gapBtn = sec('next').locator('[data-act=gap]');
  assert(await gapBtn.count() === 1 && /Adiantar “Dentista”/.test(await text(gapBtn)), 'oferece adiantar o que vem depois');
  await shot('3-terminei');
  await gapBtn.click(); await wait(500);
  await page.locator('.as-wrap.open .as-btn', { hasText: 'Adiantar só' }).click(); await wait(600);
  const den = await S((s, id) => s.items.find((i) => i.id === id), ids.den);
  assert(den.start === expEnd && den.end === expEnd + 60 * MIN, `Dentista adiantado para ${await hm(den.start)}`);
  assert(await sec('next').locator('[data-act=gap]').count() === 0, 'a oferta some depois de usar');
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.undo(); }); // volta o dentista para as 16:00
  await wait(400);
  assert((await S((s, id) => s.items.find((i) => i.id === id), ids.den)).start === T0 + 16 * 60 * MIN, '(desfeito: dentista às 16:00 de novo)');

  // ---------- 4) Ir para ----------
  console.log('Ir para com um toque');
  const before = await S((s) => s.items.length);
  const tTap = await pageNow();
  await sec('goto').locator('.td-chip[data-goto]', { hasText: 'Leblon' }).click();
  await wait(500);
  // 14:2x–14:5x bate com o dentista? não (16h); com nada mais: cria direto
  let msg = await toastText();
  let it = await S((s, a) => s.items.filter((i) => i.goto === a.lb).sort((x, y) => y.createdAt - x.createdAt)[0], { lb: ids.lb });
  const st = await roundUp5(tTap);
  assert(await S((s) => s.items.length) === before + 1, 'um item novo');
  assert(it.title === 'Ir para Leblon' && it.note === 'Deslocamento' && it.start === st && it.end === it.start + 30 * MIN, `"Ir para Leblon" a partir de agora (arredondado em 5 min), 30 min: ${await hm(it.start)}`);
  assert(msg === '', `sem aviso de mudança (a pessoa pediu para não ter): ${J(msg)}`);
  const flashed = await page.evaluate((k) => [...document.querySelectorAll('[data-view=today] [data-key]')].filter((x) => x.dataset.key === k).map((x) => x.classList.contains('td-flash')), `item:${it.id}`);
  assert(flashed.length >= 1 && flashed.every(Boolean), `o item novo pisca onde aparece (${flashed.length} lugar${flashed.length === 1 ? '' : 'es'})`);
  assert(/Ir para Leblon/.test(await text(sec('day'))), 'aparece em "Hoje na agenda"');
  // de novo no mesmo horário: agora bate com o "Ir para Leblon" -> pergunta; Cancelar não cria nada
  await sec('goto').locator('.td-chip[data-goto]', { hasText: 'Centro' }).click();
  await wait(500);
  const conflictSheet = page.locator('.as-wrap.open');
  assert(await conflictSheet.count() === 1 && /bater com outro horário/.test(await text(conflictSheet)), 'se bater com outro horário, pergunta antes');
  await shot('4-conflito');
  await conflictSheet.locator('.as-cancel').click(); await wait(400);
  assert(await S((s) => s.items.length) === before + 1, 'cancelar não cria nada');
  await sec('goto').locator('.td-chip[data-goto]', { hasText: 'Centro' }).click(); await wait(500);
  await page.locator('.as-wrap.open .as-btn', { hasText: 'Manter sobreposto' }).click(); await wait(500);
  it = await S((s, a) => s.items.filter((i) => i.goto === a.ce).sort((x, y) => y.createdAt - x.createdAt)[0], { ce: ids.ce });
  assert(it.start >= T0 + 14 * 60 * MIN && it.title === 'Ir para Centro', '"Manter sobreposto" cria o "Ir para Centro"');
  msg = await toastText();
  assert(msg === '', `o segundo também sem aviso de mudança: ${J(msg)}`);
  console.log('Outra região…');
  await sec('goto').locator('[data-act=goto-other]').click(); await wait(600);
  assert(await page.locator('.sheet-wrap.open .goto-sheet').count() === 1, 'abre a escolha de região ("Ir para…")');
  assert(/Zona Sul/.test(await text(top())) && /Leblon/.test(await text(top())), 'com as regiões cadastradas');
  await shot('5-outra-regiao');
  await closeSheet();

  // ---------- 5) tarefas ----------
  console.log('✓ das tarefas');
  const taskRow = (title) => sec('tasks').locator('.td-task', { has: page.locator('.td-task-title', { hasText: title }) });
  await taskRow('Pagar o IPVA').locator('[data-act=task-done]').click();
  await wait(700);
  assert((await S((s, id) => s.tasks.find((t) => t.id === id), ids.ipva)).done === true, 'marca como feita');
  assert(!(await taskTitles()).includes('Pagar o IPVA'), 'e sai da lista');
  assert(await taskRow('Pagar GRU').locator('[data-act=task-done]').count() === 0 && (await S((s, id) => s.tasks.find((t) => t.id === id), ids.gru)).done === false, 'etapa travada: sem ✓ (e continua por fazer)');
  // duas seguidas, rápido: as duas ficam feitas
  await taskRow('Óculos de grau').locator('[data-act=task-done]').click();
  await taskRow('Devolver o livro').locator('[data-act=task-done]').click();
  await wait(900);
  assert(await S((s) => ['Óculos de grau', 'Devolver o livro'].map((n) => s.tasks.find((t) => t.title === n).done)).then((a) => a.every(Boolean)), 'duas marcadas em seguida: as duas ficam feitas');
  await taskRow('Mudança').locator('[data-act=task-done]').click();
  await wait(500);
  const alertBox = page.locator('.alert-wrap.open');
  assert(await alertBox.count() === 1 && /Marcar tudo como feito/.test(await text(alertBox)), 'tarefa com subtarefas pendentes: pergunta antes (como no To do)');
  await alertBox.locator('.alert-btn', { hasText: 'Marcar tudo' }).click(); await wait(800);
  assert(await S((s, id) => [s.tasks.find((t) => t.id === id).done, ...s.tasks.filter((t) => t.parentId === id).map((t) => t.done)], ids.mud).then((a) => a.every(Boolean)), 'marca a tarefa e as subtarefas');
  await taskRow('Pagar GRU').locator('.td-task-main').click(); await wait(600);
  assert(/Etapa 2/.test(await top().locator('.sheet-title').innerText()) && await top().locator('input[name=title]').inputValue() === 'Pagar GRU', `tocar na linha abre o cadastro (aqui, da etapa): ${J(await top().locator('.sheet-title').innerText())}`);
  await closeSheet();

  // ---------- 6) navegação e fichas ----------
  console.log('Toques que levam a outras telas');
  // a Agenda deixada noutro dia e em Afazeres: "Ver agenda" volta para hoje, no modo Dia
  await tab('agenda'); await wait(500);
  await page.evaluate(async () => { const { show } = await import('./js/app.js'); show('agenda', { date: Date.now() + 2 * 864e5 }); });
  await wait(400);
  await page.locator('.ag-head [data-mode=todos]').click(); await wait(400);
  await tab('today'); await wait(400);
  await sec('day').locator('[data-act=agenda]').click(); await wait(700);
  const agState = await page.evaluate(() => ({ mode: document.querySelector('[data-view=agenda] .ag-todos:not([hidden])') ? 'todos' : 'day', title: document.querySelector('[data-view=agenda] [data-ref=daytitle]')?.textContent || '' }));
  assert(await shown() === 'agenda' && agState.mode === 'day' && /^Hoje/.test(agState.title.trim()), `"Ver agenda" abre a Agenda em hoje, no modo Dia (${J(agState)})`);
  await tab('today'); await wait(400);
  assert(await shown() === 'today', 'volta para Hoje pela aba');
  await sec('tasks').locator('[data-act=tasks]').click(); await wait(500);
  const back = await page.evaluate(() => { const b = document.querySelector('.l3-back'); return { hidden: b.hidden, label: b.textContent.trim(), lit: document.querySelector('.tabbar .tab.on')?.dataset.tab }; });
  assert(await shown() === 'tasks' && !back.hidden && back.label === 'Hoje' && back.lit === 'today', `"Ver To do" abre o To do, com "‹ Hoje" e a aba Hoje acesa (${J(back)})`);
  await page.locator('.l3-back').click(); await wait(500);
  assert(await shown() === 'today', '"‹ Hoje" volta para Hoje');
  await sec('week').locator('.td-week').click(); await wait(500);
  assert(await shown() === 'summary', 'tocar em "Últimos 7 dias" abre o Resumo');
  await tab('today'); await wait(400);
  // Explorar deixado em Eventos: "Ver locais" abre em Locais
  await tab('explore'); await wait(500);
  await page.click('[data-view=explore] [data-act=side][data-side=events]:visible'); await wait(400);
  await tab('today'); await wait(400);
  await sec('ideas').locator('[data-act=explore]').click(); await wait(600);
  assert(await shown() === 'explore' && await page.locator('[data-view=explore] [data-pane=places]:not([hidden])').count() === 1, '"Ver locais" abre o Explorar em Locais');
  await tab('today'); await wait(400);
  await sec('day').locator('.td-row[data-key]', { hasText: 'Terapia' }).click(); await wait(600);
  assert(await page.locator('.sheet-wrap.open .occ-sheet').count() === 1 && /Terapia/.test(await text(top())), 'tocar num item do dia abre a ficha dele');
  await closeSheet();
  await sec('next').locator('.td-tile').first().click(); await wait(600);
  assert(await page.locator('.sheet-wrap.open .occ-sheet').count() === 1, 'tocar em "A seguir" abre a ficha');
  await closeSheet();
  await sec('ideas').locator('.td-idea', { hasText: 'Ilha de Paquetá' }).click(); await wait(800);
  assert(await page.locator('.sheet-wrap.open .place-sheet').count() === 1 && /Ilha de Paquetá/.test(await text(top())), 'tocar numa ideia abre a ficha do local');
  await top().locator('[data-act=close]').click(); await wait(600);
  await sec('note').locator('.td-note').click(); await wait(600);
  assert(await page.locator('.sheet-wrap.open .note-sheet').count() === 1 && await top().locator('input[name=title]').inputValue() === 'Camus', 'tocar na nota abre a nota');
  await closeSheet();
  assert(await page.locator('.sheet-wrap.open').count() === 0, 'nenhuma folha aberta');

  // ---------- dobra de "Hoje na agenda" + agora de verdade ----------
  console.log('Dia cheio e "Agora" com foto');
  await page.evaluate(async (T0) => {
    const s = await import('./js/store.js');
    const at = (h, m = 0) => T0 + (h * 60 + m) * 6e4;
    for (const [h, n] of [[7, 'Café'], [8, 'Academia'], [11, 'Banco'], [12, 'Almoço']]) await s.saveItem({ title: n, start: at(h), end: at(h, 40) });
    // algo acontecendo agora num local com foto (miniatura gerada aqui mesmo)
    const c = document.createElement('canvas'); c.width = 192; c.height = 192; const g = c.getContext('2d'); g.fillStyle = '#3a6'; g.fillRect(0, 0, 192, 192);
    const thumb = c.toDataURL('image/jpeg', 0.7);
    const p = await s.savePlace({ name: 'Jardim Botânico', category: 'outros' }, { full: thumb, thumb });
    const t = Date.now(); await s.saveVisit({ placeId: p.id, start: t, end: t + 60 * 6e4 });
  }, T0);
  await wait(500);
  const fold = sec('day').locator('[data-act=more-done]');
  assert(await fold.count() === 1 && /itens mais cedo/.test(await text(fold)), 'muitos itens: os de mais cedo ficam recolhidos');
  const nRows = await sec('day').locator('.td-row[data-key]').count();
  await fold.click(); await wait(300);
  assert(await sec('day').locator('.td-row[data-key]').count() > nRows && /Esconder/.test(await text(sec('day').locator('[data-act=more-done]'))), 'tocar mostra todos (e dá para esconder de novo)');
  await sec('day').locator('[data-act=more-done]').click(); await wait(300);
  assert(await sec('day').locator('.td-row[data-key]').count() === nRows, 'esconde de novo');
  const hero2 = sec('now').locator('.td-hero');
  assert(/Jardim Botânico/.test(await text(hero2)) && await hero2.locator('img.td-hero-ph').count() === 1 && await hero2.locator('img.td-amb').count() === 1, 'visita em andamento: foto do local no cartão (e de fundo, desfocada)');
  await hero2.click(); await wait(600);
  assert(await page.locator('.sheet-wrap.open .occ-sheet').count() === 1 && /Jardim Botânico/.test(await text(top())), 'tocar no "Agora" abre a ficha');
  await closeSheet();
  await shot('6-dia-cheio');

  // a rolagem não volta para o topo quando os dados mudam
  await view.evaluate((el) => { el.scrollTop = 600; });
  await wait(200);
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.saveNote({ title: 'Nova', body: 'texto', catId: null }); });
  await wait(300);
  assert(Math.abs(await view.evaluate((el) => el.scrollTop) - 600) < 2, 'mudança nos dados não mexe na rolagem');
  assert(/Nova/.test(await text(sec('note'))), '"Última nota" acompanha');
  await view.evaluate((el) => { el.scrollTop = 0; });

  // ---------- 7) sem dados ----------
  console.log('Sem dados');
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.wipeAll(); });
  await wait(500);
  assert(/Livre agora/.test(await text(sec('now'))) && /Nada mais na agenda hoje/.test(await text(sec('now'))), '"Livre agora · Nada mais na agenda hoje"');
  assert(/Nada na agenda nos próximos 7 dias/.test(await text(sec('next'))), 'A seguir: nada nos próximos 7 dias');
  const hint = sec('goto').locator('[data-act=regions]');
  assert(await hint.count() === 1 && /Ajustes → Regiões/.test(await text(hint)), 'Ir para: convite para cadastrar regiões');
  for (const k of ['day', 'tasks', 'ideas', 'week', 'note']) assert(await sec(k).isHidden(), `seção "${k}" escondida sem dados`);
  await shot('7-vazio');
  await hint.click(); await wait(600);
  assert(await page.locator('.sheet-wrap.open .regions-sheet').count() === 1, 'o convite abre a tela de Regiões');
  await closeSheet();

  // ---------- saudação pela hora (aparelho novo, sem dados, em cada horário) ----------
  console.log('Saudação pela hora');
  for (const [h, m, want, night] of [[4, 59, 'Boa noite', true], [5, 0, 'Bom dia', false], [11, 59, 'Bom dia', false], [12, 0, 'Boa tarde', false], [17, 59, 'Boa tarde', false], [18, 0, 'Boa noite', true]]) {
    const c2 = await browser.newContext({ ...devices['iPhone 15'], viewport: { width: 393, height: 852 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block' });
    const p2 = await c2.newPage();
    p2.on('console', (x) => { if (x.type() === 'error') errors.push(x.text()); });
    p2.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await p2.clock.install({ time: new Date(T0 + (h * 60 + m) * MIN) });
    await p2.goto(APP_URL, { waitUntil: 'networkidle' }); await p2.waitForTimeout(400);
    const g = (await p2.locator('[data-view=today] [data-sec=greet]').innerText()).trim();
    const isNight = await p2.locator('[data-view=today] .td-free.night').count() === 1;
    assert(g.startsWith(`${want} · `) && isNight === night, `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} → "${want}"${night ? ' (lua)' : ' (sol)'}`);
    await c2.close();
  }

  // ---------- avisos do começo, ↶ ↷ no topo e a oferta de adiantar com o tempo passando ----------
  console.log('Backup, desfazer e "Adiantar" que vence');
  {
    const c3 = await browser.newContext({ ...devices['iPhone 15'], viewport: { width: 393, height: 852 }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block' });
    const p3 = await c3.newPage();
    p3.on('console', (x) => { if (x.type() === 'error') errors.push(x.text()); });
    p3.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await p3.clock.install({ time: new Date(NOW) });
    await p3.goto(APP_URL, { waitUntil: 'networkidle' }); await p3.waitForTimeout(400);
    const ids3 = await p3.evaluate(async (T0) => {
      const s = await import('./js/store.js');
      const at = (h, m = 0) => T0 + (h * 60 + m) * 6e4;
      await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() - 30 * 864e5 }); // backup velho
      for (let i = 0; i < 8; i++) await s.savePlace({ name: `Local ${i + 1}`, category: 'cultura' });
      await s.saveRegion({ name: 'Zona Sul', kind: 'region' });
      const ev = await s.saveEvent({ name: 'Exposição', start: at(14), end: at(15), category: 'cultura' });
      const den = await s.saveItem({ title: 'Dentista', start: at(16), end: at(17) });
      return { ev: ev.id, den: den.id };
    }, T0);
    await p3.reload({ waitUntil: 'networkidle' }); await p3.waitForTimeout(600);
    const v3 = p3.locator('[data-view=today]');
    const s3 = (k) => v3.locator(`[data-sec=${k}]`);
    const hintTxt = (await s3('hint').innerText()).replace(/\s+/g, ' ');
    assert(/Hora de um backup/.test(hintTxt) && await s3('hint').locator('[data-act=backup-now]').count() === 1, 'backup velho: o lembrete aparece no Hoje (o app abre aqui no Layout 3), com "Fazer backup"');
    const order = await v3.evaluate((el) => [...el.querySelectorAll('.td-sec:not([hidden])')].map((x) => x.dataset.sec).slice(0, 3));
    assert(J(order) === J(['greet', 'hint', 'now']), `logo no começo, antes do "Agora" (${J(order)})`);
    await s3('hint').locator('[data-act=backup-later]').click(); await p3.waitForTimeout(400);
    assert(await s3('hint').isHidden() && await p3.evaluate(async () => (await import('./js/store.js')).state.settings.backupSnoozeUntil > Date.now()), '"Depois" esconde por uma semana (o mesmo ajuste da Agenda)');
    // ↶ ↷: escondidos sem nada a desfazer; aparecem depois de um toque que muda algo, e desfazem
    const undoBox = v3.locator('header.vh > [data-ref=undo]');
    assert(await undoBox.isHidden(), '↶ ↷ escondidos enquanto não há o que desfazer');
    const n0 = await p3.evaluate(async () => (await import('./js/store.js')).state.items.length);
    await s3('goto').locator('.td-chip[data-goto]', { hasText: 'Zona Sul' }).click(); await p3.waitForTimeout(600);
    if (await p3.locator('.as-wrap.open').count()) { await p3.locator('.as-wrap.open .as-btn', { hasText: 'Manter sobreposto' }).click(); await p3.waitForTimeout(500); }
    assert(await p3.evaluate(async () => (await import('./js/store.js')).state.items.length) === n0 + 1 && await undoBox.isVisible(), '"Ir para" com um toque: ↶ aparece no topo');
    await undoBox.locator('[data-act=undo]').click(); await p3.waitForTimeout(600);
    assert(await p3.evaluate(async () => (await import('./js/store.js')).state.items.length) === n0, '↶ desfaz ali mesmo (sem ir até a Agenda)');
    await undoBox.locator('[data-act=redo]').click(); await p3.waitForTimeout(600);
    assert(await p3.evaluate(async () => (await import('./js/store.js')).state.items.length) === n0 + 1, '↷ refaz');
    await undoBox.locator('[data-act=undo]').click(); await p3.waitForTimeout(500);
    // Terminei agora -> oferta de adiantar o Dentista; quando o Dentista começa, a oferta sai
    await s3('now').locator('[data-act=finish]').click(); await p3.waitForTimeout(600);
    assert(await s3('next').locator('[data-act=gap]').count() === 1, 'Terminei agora: oferece adiantar o Dentista');
    await p3.clock.fastForward('01:45:00'); await p3.waitForTimeout(400); // 16:05: o Dentista já começou
    await p3.evaluate(async () => { const { show } = await import('./js/app.js'); show('today'); });
    await p3.waitForTimeout(400);
    assert(await s3('next').locator('[data-act=gap]').count() === 0, 'o Dentista já começou: a oferta de adiantar sai (não move o que está acontecendo)');
    assert(await p3.evaluate(async (id) => (await import('./js/store.js')).state.items.find((i) => i.id === id).start, ids3.den) === T0 + 16 * 60 * MIN, 'e o Dentista continua às 16:00');
    await c3.close();
  }

  assert(!errors.length, 'sem erros no console' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log('OK — prints em', SHOTS);
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
