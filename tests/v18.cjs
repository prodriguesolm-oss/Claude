// Teste de ponta a ponta da versão 18 (iPhone emulado, toques simulados):
//  1) Agenda: alternador Dia | Afazeres; Afazeres com tudo (menos "Não incluir em Afazeres")
//  2) Locais: Região e Sub-região (lista com busca, cadastro na hora, regras entre os dois) e a tela Regiões
//  3) Ficha do local: Visitas (com totais), Fotos (galeria e principal) e Notas de visita
//  4) Abas To do e Diário e Notas
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/v18.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-v18-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

async function scenario(browser, title, prefix, fn) {
  console.log(title);
  const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const h = {
    page, ctx,
    wait: (ms) => page.waitForTimeout(ms),
    shot: (n) => page.screenshot({ path: path.join(SHOTS, `v18-${prefix}-${n}.png`) }),
    S: (f) => page.evaluate(async (src) => { const { state } = await import('./js/store.js'); return (0, eval)(src)(state); }, f.toString()),
    top: () => page.locator('.sheet-wrap.open').last(),
  };
  await fn(h);
  await ctx.close();
  return errors;
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  errors.push(...await scenario(browser, '1) Agenda: Dia | Afazeres', 'agenda', async ({ page, ctx, wait, shot, S, top }) => {
  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  await page.evaluate(async () => {
    const s = await import('./js/store.js'); const t = await import('./js/time.js');
    await s.updateSettings({ installHintDismissed: true, backupSnoozeUntil: Date.now() + 7 * 864e5 });
    const k = t.dateKey(Date.now());
    const p = await s.savePlace({ name: 'Theatro Municipal', category: 'cultura' });
    await s.saveVisit({ placeId: p.id, start: t.atMinutes(k, 20 * 60), end: t.atMinutes(k, 22 * 60) });
    await s.saveCommitment({ name: 'Dormir', kind: 'daily', slots: [{ id: 'd', startMin: 0, endMin: 8 * 60 }], startDate: k, noTodo: true });
    await s.saveCommitment({ name: 'Terapia', kind: 'daily', slots: [{ id: 'tp', startMin: 23 * 60, endMin: 23 * 60 + 30 }], startDate: k });
    await s.saveItem({ title: 'Comprar presente', start: t.atMinutes(k, 15 * 60), end: t.atMinutes(k, 16 * 60) });
  });
  await wait(500);
  const tabs = await page.$$eval('.tab', (b) => b.map((x) => x.dataset.tab));
  assert(tabs.join(',') === 'agenda,explore,commitments,history,summary,tasks,notes', 'barra de abas sem Afazeres (nem Favoritos, desde a v25), com To do e Notas no fim: ' + tabs.join(', '));
  assert(await page.locator('.ag-head [data-mode]').allTextContents().then((x) => x.join('|')) === 'Dia|Afazeres', 'alternador da Agenda: Dia | Afazeres');
  await shot('1-dia');
  await page.click('.ag-head [data-mode=todos]'); await wait(500);
  assert(await page.locator('.ag-todos').isVisible() && await page.locator('.ag-head').isHidden(), 'Afazeres ocupa a aba (o topo do dia some)');
  const titles = await page.locator('.ag-todos .occ-row .row-title').allTextContents();
  assert(titles.includes('Comprar presente') && titles.includes('Theatro Municipal') && titles.includes('Terapia'), 'entra tudo: avulso, visita e compromisso');
  assert(!titles.includes('Dormir'), 'compromisso com "Não incluir em Afazeres" fica de fora');
  assert(/para hoje|nada pendente/.test(await page.locator('.ag-todos [data-today] small').textContent()), 'contagem de hoje ao lado de "Hoje"');
  await shot('2-afazeres');
  await page.click('.ag-todos .occ-row:has-text("Comprar presente")'); await wait(700);
  assert(await page.locator('.sheet-wrap.open').count() === 1, 'tocar num afazer abre a ficha uma vez só');
  await top().locator('[data-sheet=left]').click(); await wait(500);
  // a opção no cadastro: "Não incluir em Afazeres" (desligada por padrão)
  await page.evaluate(async () => { const f = await import('./js/forms.js'); f.openItemForm({}); }); await wait(500);
  assert(await top().locator('input[name=noTodo]').count() === 1 && !(await top().locator('input[name=noTodo]').isChecked()), 'horário avulso: "Não incluir em Afazeres", desligado por padrão');
  await top().locator('[data-sheet=left]').click(); await wait(400);
  await page.click('.ag-todos [data-mode=day]'); await wait(600);
  assert(await page.isVisible('.ag-body .tl') && await page.locator('.ag-todos').isHidden(), 'volta para o Dia');
  }));
  errors.push(...await scenario(browser, '2) Locais: região e sub-região', 'regioes', async ({ page, ctx, wait, shot, S, top }) => {
  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  await page.evaluate(async () => {
    const s = await import('./js/store.js');
    await s.updateSettings({ installHintDismissed: true, backupSnoozeUntil: Date.now() + 7 * 864e5 });
    const fl = await s.saveRegion({ name: 'Floresta da Tijuca', kind: 'region' });
    const zs = await s.saveRegion({ name: 'Zona Sul', kind: 'region' });
    const ce = await s.saveRegion({ name: 'Centro', kind: 'region' });
    await s.saveRegion({ name: 'Vista Chinesa', kind: 'sub', regionIds: [fl.id] });
    await s.saveRegion({ name: 'Copacabana', kind: 'sub', regionIds: [zs.id] });
    await s.saveRegion({ name: 'Lapa', kind: 'sub', regionIds: [ce.id, zs.id] });
  });
  await page.click('.tab[data-tab=explore]'); await wait(400);
  await page.click('[data-view=explore] [data-pane=places] .fab'); await wait(500);
  const sheet = page.locator('.sheet-wrap.open').last();
  await sheet.locator('input[name=name]').fill('Mirante Dona Marta');
  // região: digitar "floresta" filtra
  await sheet.locator('[data-combo=region] .combo-in').click(); await wait(250);
  await shot('1-region-open');
  await sheet.locator('[data-combo=region] .combo-in').fill('floresta'); await wait(250);
  const opts = await sheet.locator('[data-combo=region] [data-combo-pick]').allTextContents();
  assert(opts.length === 1 && /Floresta da Tijuca/.test(opts[0]), 'digitar "floresta" mostra só Floresta da Tijuca: ' + JSON.stringify(opts));
  await shot('2-region-typed');
  await sheet.locator('[data-combo=region] [data-combo-pick]').first().click(); await wait(250);
  assert(await sheet.locator('[data-combo=region] .combo-in').inputValue() === 'Floresta da Tijuca', 'região escolhida');
  assert(await sheet.locator('[data-combo=region] .combo-list').isHidden(), 'lista fecha ao escolher');
  // sub-região: setinha abre a lista filtrada pela região
  await sheet.locator('[data-combo=sub] [data-combo-act=toggle]').click(); await wait(250);
  const subs1 = await sheet.locator('[data-combo=sub] [data-combo-pick]').allTextContents();
  assert(subs1.length === 1 && /Vista Chinesa/.test(subs1[0]), 'com região, só as sub-regiões dela: ' + JSON.stringify(subs1.map((x) => x.trim())));
  await shot('3-sub-filtered');
  // tirar a região: lista de sub-regiões mostra todas (com a região de cada uma)
  await sheet.locator('[data-combo=region] [data-combo-act=clear]').click(); await wait(250);
  await sheet.locator('[data-combo=sub] [data-combo-act=toggle]').click(); await wait(250);
  const subs2 = await sheet.locator('[data-combo=sub] [data-combo-pick]').allTextContents();
  assert(subs2.length === 3, 'sem região, todas as sub-regiões: ' + subs2.length);
  await shot('4-sub-all');
  await sheet.locator('[data-combo=sub] [data-combo-pick]:has-text("Lapa")').click(); await wait(250);
  assert(await sheet.locator('[data-combo=region] .combo-in').inputValue() === 'Centro', 'Lapa (Centro e Zona Sul) preenche Centro, a primeira em ordem alfabética');
  // trocar a região para uma que não tem a sub-região: a sub-região sai
  await sheet.locator('[data-combo=region] .combo-in').click(); await wait(200);
  await sheet.locator('[data-combo=region] .combo-in').fill('flor'); await wait(200);
  await page.keyboard.press('Enter'); await wait(250);
  assert(await sheet.locator('[data-combo=region] .combo-in').inputValue() === 'Floresta da Tijuca', 'Enter escolhe a primeira');
  assert(await sheet.locator('[data-combo=sub] .combo-in').inputValue() === '', 'Lapa saiu (não é da Floresta)');
  // nova sub-região digitando: pede as regiões (com a atual marcada)
  await sheet.locator('[data-combo=sub] .combo-in').click(); await wait(200);
  await sheet.locator('[data-combo=sub] .combo-in').fill('Mesa do Imperador'); await wait(250);
  await shot('5-sub-create');
  await sheet.locator('[data-combo=sub] [data-combo-act=create]').click(); await wait(500);
  const ed = page.locator('.sheet-wrap.open').last();
  assert(await ed.locator('.sheet-title').textContent() === 'Nova sub-região', 'abre o cadastro da sub-região');
  const checkedNames = await ed.locator('.check-cell:has(input:checked)').allTextContents();
  assert(checkedNames.length === 1 && /Floresta/.test(checkedNames[0]), 'a região do local já vem marcada');
  await shot('6-sub-editor');
  await ed.locator('[data-sheet=right]').click(); await wait(500);
  assert(await sheet.locator('[data-combo=sub] .combo-in').inputValue() === 'Mesa do Imperador', 'sub-região nova escolhida');
  // "Usar também" quando o nome já existe em outra região
  await sheet.locator('[data-combo=sub] .combo-in').click(); await wait(200);
  await sheet.locator('[data-combo=sub] .combo-in').fill('copacabana'); await wait(250);
  assert(await sheet.locator('[data-combo=sub] [data-combo-act=link]').count() === 1, 'nome que já existe em outra região: oferece usar também nesta');
  await page.keyboard.press('Escape');
  await sheet.locator('textarea[name=notes]').click(); await wait(250);
  assert(await sheet.locator('[data-combo=sub] .combo-in').inputValue() === 'Mesa do Imperador', 'tocar fora volta ao que estava');
  await sheet.locator('textarea[name=notes]').fill('Subida pela Rua Jupira. Ir cedo.');
  await shot('7-form');
  await sheet.locator('[data-sheet=right]').click(); await wait(600);
  const saved = await S((st) => { const p = st.places.find((x) => x.name === 'Mirante Dona Marta'); const n = (id) => st.regions.find((r) => r.id === id)?.name; return { r: n(p.regionId), s: n(p.subRegionId), notes: p.notes }; });
  assert(saved.r === 'Floresta da Tijuca' && saved.s === 'Mesa do Imperador' && /Jupira/.test(saved.notes), 'local salvo: ' + JSON.stringify(saved));
  // lista mostra a área; busca por região e por observação
  await wait(300);
  await shot('8-list');
  const sub = await page.locator('[data-pane=places] .row:has-text("Mirante Dona Marta") .row-sub').textContent();
  assert(/Floresta da Tijuca · Mesa do Imperador/.test(sub), 'linha mostra região · sub-região');
  await page.fill('[data-pane=places] input[name=q]', 'imperador'); await wait(300);
  assert(await page.locator('[data-pane=places] .row:has-text("Mirante Dona Marta")').count() === 1, 'busca pela sub-região');
  await page.fill('[data-pane=places] input[name=q]', 'jupira'); await wait(300);
  assert(await page.locator('[data-pane=places] .row:has-text("Mirante Dona Marta")').count() === 1, 'busca pelas observações');
  await page.fill('[data-pane=places] input[name=q]', ''); await wait(200);
  // Ajustes -> Regiões
  await page.click('.tab[data-tab=agenda]'); await wait(300);
  await page.click('[data-act=settings]'); await wait(500);
  await page.locator('.sheet-wrap.open [data-act=regions]').click(); await wait(500);
  await shot('9-manager');
  const mgr = page.locator('.sheet-wrap.open').last();
  await mgr.locator(".rg-cell", { has: page.locator(".cell-title", { hasText: /^Floresta da Tijuca$/ }) }).click(); await wait(500);
  const ed2 = page.locator('.sheet-wrap.open').last();
  await ed2.locator('input[name=name]').fill('Zona Sul');
  await ed2.locator('[data-sheet=right]').click(); await wait(300);
  assert(await page.locator('.sheet-wrap.open').last().locator('.sheet-title').textContent() === 'Editar região', 'nome repetido não salva');
  await ed2.locator('input[name=name]').fill('Floresta e Tijuca');
  await ed2.locator('[data-sheet=right]').click(); await wait(500);
  assert(await S((st) => st.regions.some((r) => r.name === 'Floresta e Tijuca')), 'região renomeada');
  // excluir a região: some dos locais, o resto fica
  await mgr.locator(".rg-cell", { has: page.locator(".cell-title", { hasText: /^Floresta e Tijuca$/ }) }).click(); await wait(500);
  await page.locator('.sheet-wrap.open').last().locator('[data-act=delete]').click(); await wait(400);
  await shot('10-delete-confirm');
  const msg = await page.locator('.as-wrap.open, .dialog-wrap.open, .alert-wrap.open').last().textContent().catch(() => '');
  assert(/sem região/.test(msg), 'aviso explica que as sub-regiões ficam sem região');
  await page.locator('.as-wrap.open .as-btn, .dialog-wrap.open button, .alert-wrap.open button', { hasText: 'Excluir' }).last().click(); await wait(600);
  const after = await S((st) => { const p = st.places.find((x) => x.name === 'Mirante Dona Marta'); const sub = st.regions.find((r) => r.name === 'Mesa do Imperador'); return { regionId: p.regionId, sub: !!p.subRegionId, notes: p.notes, subRegs: sub.regionIds.length }; });
  assert(after.regionId === null && after.sub && /Jupira/.test(after.notes), 'local perdeu só a região: ' + JSON.stringify(after));
  await shot('11-manager-after');
  }));
  errors.push(...await scenario(browser, '3) Ficha do local: Visitas, Fotos e Notas', 'local', async ({ page, ctx, wait, shot, S, top }) => {
  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  const pid = await page.evaluate(async () => {
    const s = await import('./js/store.js'); const t = await import('./js/time.js');
    await s.updateSettings({ installHintDismissed: true, backupSnoozeUntil: Date.now() + 7 * 864e5 });
    const zs = await s.saveRegion({ name: 'Baía de Guanabara', kind: 'region' });
    const p = await s.savePlace({ name: 'Ilha de Paquetá', category: 'aventura', regionId: zs.id, notes: 'Barca na Praça XV, de hora em hora.', isDate: true });
    const day = (n) => t.dateKey(Date.now() - n * 864e5);
    await s.saveVisit({ placeId: p.id, start: t.atMinutes(day(20), 12 * 60 + 30), end: t.atMinutes(day(20), 16 * 60) });
    await s.saveVisit({ placeId: p.id, start: t.atMinutes(day(5), 10 * 60), end: t.atMinutes(day(5), 13 * 60) });
    await s.saveEvent({ name: 'Festa junina da ilha', placeId: p.id, start: t.atMinutes(day(40), 18 * 60), end: t.atMinutes(day(40), 22 * 60) });
    await s.runSweep();
    // "visitado" marcado no mesmo dia da visita de 5 dias atrás: não conta de novo
    await s.setPlaceVisited(p.id, true);
    await s.setPlaceVisitedDate(p.id, t.atMinutes(day(5), 14 * 60));
    return p.id;
  });
  await page.evaluate(async (id) => { const m = await import('./js/sheets.js'); m.openPlaceDetail(id); }, pid);
  await wait(600);
  await shot('1-top');
  await page.locator('.sheet-wrap.open .pd-tabs [data-tab=visits]').click(); await wait(400); // v19: abre em "Sobre"
  const stats = await page.locator('.sheet-wrap.open .pd-kpi b').allTextContents();
  assert(stats[0] === '3' && stats[1] === '10h30', 'Visitas: 3 idas, 10h30 no total (a marcação do mesmo dia não conta): ' + JSON.stringify(stats));
  await page.locator('.sheet-wrap.open .pd-tabs').scrollIntoViewIfNeeded();
  await wait(200);
  await shot('2-visits');
  // marcação em outro dia: conta 1h a mais
  await page.evaluate(async (id) => { const s = await import('./js/store.js'); const t = await import('./js/time.js'); await s.setPlaceVisitedDate(id, t.atMinutes(t.dateKey(Date.now() - 2 * 864e5), 11 * 60)); }, pid);
  await wait(400);
  const stats2 = await page.locator('.sheet-wrap.open .pd-kpi b').allTextContents();
  assert(stats2[0] === '4' && stats2[1] === '11h30', 'marcação em outro dia conta 1h: ' + JSON.stringify(stats2));
  // Fotos
  await page.locator('.sheet-wrap.open [data-tab=photos]').click(); await wait(300);
  const imgs = await page.evaluate(() => ['#2f7', '#e44', '#48f'].map((c, i) => { const cv = document.createElement('canvas'); cv.width = 640; cv.height = 420; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 640, 420); g.fillStyle = '#fff'; g.font = 'bold 120px sans-serif'; g.fillText(String(i + 1), 280, 260); return cv.toDataURL('image/jpeg', 0.8); }));
  const files = imgs.map((d, i) => ({ name: `foto${i + 1}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(d.split(',')[1], 'base64') }));
  await page.locator('.sheet-wrap.open [data-ref=addfiles]').setInputFiles(files);
  await wait(1500);
  const nPh = await page.locator('.sheet-wrap.open .pv-ph').count();
  assert(nPh === 3, '3 fotos na galeria');
  const main0 = await S((st) => { const p = st.places.find((x) => x.name === 'Ilha de Paquetá'); return { main: p.mainPhotoId, ids: p.photoIds, thumb: !!p.thumb }; });
  assert(main0.main === main0.ids[0] && main0.thumb, 'a primeira virou a principal (e a miniatura do local)');
  await shot('3-photos');
  // abrir a 3ª e definir como principal
  await page.locator('.sheet-wrap.open .pv-ph').nth(2).click(); await wait(600);
  await shot('4-viewer');
  await page.locator('.sheet-wrap.open').last().locator('[data-act=main]').click(); await wait(500);
  const main1 = await S((st) => { const p = st.places.find((x) => x.name === 'Ilha de Paquetá'); return p.mainPhotoId === p.photoIds[2]; });
  assert(main1, 'a 3ª virou a principal');
  // excluir a principal: a próxima assume
  await page.locator('.sheet-wrap.open').last().locator('[data-act=delete]').click(); await wait(400);
  await page.locator('.as-wrap.open .as-btn', { hasText: 'Excluir' }).last().click().catch(async () => { await page.locator('button', { hasText: 'Excluir' }).last().click(); });
  await wait(600);
  const main2 = await S((st) => { const p = st.places.find((x) => x.name === 'Ilha de Paquetá'); return { n: p.photoIds.length, main: p.mainPhotoId === p.photoIds[0], has: p.hasPhoto }; });
  assert(main2.n === 2 && main2.main && main2.has, 'excluiu a principal; a primeira da galeria assumiu: ' + JSON.stringify(main2));
  await page.locator('.sheet-wrap.open').last().locator('[data-sheet=left]').click(); await wait(500);
  // Notas
  await page.locator('.sheet-wrap.open [data-tab=notes]').click(); await wait(300);
  await page.locator('.sheet-wrap.open [data-ref=newnote]').fill('Pastel do quiosque perto da barca é ótimo.\nAlugar bicicleta logo cedo.');
  await page.locator('.sheet-wrap.open [data-act=add-note]').click(); await wait(500);
  await page.locator('.sheet-wrap.open [data-ref=newnote]').fill('Voltar no pôr do sol.');
  await page.locator('.sheet-wrap.open [data-act=add-note]').click(); await wait(500);
  const notes = await page.locator('.sheet-wrap.open .pv-note').count();
  assert(notes === 2, '2 notas, a mais nova primeiro');
  const firstText = await page.locator('.sheet-wrap.open .pv-note .pv-note-text').first().textContent();
  assert(/pôr do sol/.test(firstText), 'mais nova no topo');
  const dateTxt = await page.locator('.sheet-wrap.open .pv-note .pv-note-date').first().textContent();
  assert(/Hoje · \d\d:\d\d/.test(dateTxt), 'mostra a data de criação: ' + dateTxt.trim());
  await page.locator('.sheet-wrap.open .pd-tabs').scrollIntoViewIfNeeded();
  await shot('5-notes');
  // editar
  await page.locator('.sheet-wrap.open .pv-note').nth(1).click(); await wait(500);
  await page.locator('.sheet-wrap.open').last().locator('textarea').fill('Pastel do quiosque perto da barca é ótimo. Alugar bicicleta cedo.');
  await page.locator('.sheet-wrap.open').last().locator('[data-sheet=right]').click(); await wait(500);
  const edited = await S((st) => st.places.find((x) => x.name === 'Ilha de Paquetá').visitNotes.map((n) => n.text));
  assert(edited[1] === 'Pastel do quiosque perto da barca é ótimo. Alugar bicicleta cedo.', 'nota editada');
  // texto em rascunho sobrevive a uma atualização da tela
  await page.locator('.sheet-wrap.open [data-ref=newnote]').fill('rascunho');
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.updateSettings({ x: Date.now() }); });
  await wait(300);
  assert(await page.locator('.sheet-wrap.open [data-ref=newnote]').inputValue() === 'rascunho', 'rascunho da nota não some quando a tela atualiza');
  // lista de locais e agenda usam a foto principal
  await page.locator('.sheet-wrap.open [data-act=close]').click(); await wait(500);
  await page.click('.tab[data-tab=explore]'); await wait(400);
  await shot('6-list');
  }));
  errors.push(...await scenario(browser, '4) To do e Diário e Notas', 'todo', async ({ page, ctx, wait, shot, S, top }) => {
  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.updateSettings({ installHintDismissed: true, backupSnoozeUntil: Date.now() + 7 * 864e5 }); });
  const tabs = await page.$$eval('.tab', (b) => b.map((x) => x.textContent.trim()));
  assert(tabs.join(',') === 'Agenda,Explorar,Compromissos,Histórico,Resumo,To do,Notas', 'abas: ' + tabs.join(', '));
  // ---------- To do ----------
  await page.click('.tab[data-tab=tasks]'); await wait(400);
  await shot('1-todo-empty');
  await page.click('[data-view=tasks] [data-act=quick-cat][data-name=Livros]'); await wait(300);
  await shot('1b-todo-livros');
  await page.locator('[data-view=tasks] [data-act=cats]').click(); await wait(500);
  await top().locator('[data-ref=newcat]').fill('Cursos');
  await top().locator('[data-act=add]').click(); await wait(400);
  await top().locator('[data-sheet=left]').click(); await wait(400);
  assert(await S((st) => st.cats.filter((c) => c.scope === 'task').map((c) => c.name).join(',')) === 'Livros,Cursos', 'categorias Livros e Cursos criadas');
  // + de Cursos
  await page.locator('[data-view=tasks] .tcat-add').nth(1).click(); await wait(500);
  await top().locator('input[name=title]').fill('Curso de grego antigo');
  await top().locator('[data-sheet=right]').click(); await wait(500);
  // + de Livros, com prazo e observação
  await page.locator('[data-view=tasks] .tcat-add').nth(0).click(); await wait(500);
  await top().locator('input[name=title]').fill('O Mestre e Margarida');
  await top().locator('label.cell:has(input[name=hasDue])').click(); await wait(150);
  await top().locator('input[name=due]').fill(await page.evaluate(async () => { const t = await import('./js/time.js'); return t.dateKey(t.addDays(Date.now(), 2)); }));
  await top().locator('textarea[name=notes]').fill('Bulgákov, tradução da 34');
  await top().locator('[data-sheet=right]').click(); await wait(500);
  await page.locator('[data-view=tasks] .tcat-add').nth(0).click(); await wait(500);
  await top().locator('input[name=title]').fill('Sapiens');
  await top().locator('label.cell:has(input[name=hasDue])').click(); await wait(150);
  await top().locator('input[name=due]').fill(await page.evaluate(async () => { const t = await import('./js/time.js'); return t.dateKey(t.addDays(Date.now(), -3)); }));
  await top().locator('[data-sheet=right]').click(); await wait(500);
  const t1 = await S((st) => st.tasks.map((t) => [t.title, st.cats.find((c) => c.id === t.catId).name, t.due ? 'prazo' : '-']));
  assert(t1.length === 3 && t1.find((x) => x[0] === 'Curso de grego antigo')[1] === 'Cursos', 'tarefas nas categorias certas: ' + JSON.stringify(t1));
  const livros = await page.locator('[data-view=tasks] .tcat').first().locator('.trow .row-title').allTextContents();
  assert(livros[0] === 'Sapiens' && livros[1] === 'O Mestre e Margarida', 'prazo mais próximo (atrasada) primeiro: ' + livros.join(' / '));
  const dueTxt = await page.locator('[data-view=tasks] .trow:has-text("Sapiens") .tdue').textContent();
  assert(/atrasada · 3 dias/.test(dueTxt), 'prazo atrasado em destaque: ' + dueTxt.trim());
  await shot('2-todo');
  // ✓ feita e ★
  await page.locator('[data-view=tasks] .trow:has-text("Sapiens") .tchk').click(); await wait(400);
  await page.locator('[data-view=tasks] .trow:has-text("O Mestre") .tgl.star').click(); await wait(400);
  const st2 = await S((st) => st.tasks.map((t) => [t.title, !!t.done, !!t.favorite, !!t.doneAt]));
  assert(st2.find((x) => x[0] === 'Sapiens')[1] && st2.find((x) => x[0] === 'Sapiens')[3], 'Sapiens feita (com data)');
  assert(st2.find((x) => x[0] === 'O Mestre e Margarida')[2], 'favoritou');
  assert(await page.locator('[data-view=tasks] .tdone-h').count() === 1, 'aparece "Feitas 1" (histórico, fechado)');
  await page.locator('[data-view=tasks] .tdone-h').click(); await wait(300);
  assert(await page.locator('[data-view=tasks] .trow.done').count() === 1, 'abrir "Feitas" mostra a feita');
  await shot('3-todo-done');
  // filtro Feitas e ★
  await page.locator('[data-view=tasks] [data-fdrop=fav]').click(); await wait(300); // botão de uma opção só: liga direto
  assert(await page.locator('[data-view=tasks] .trow').count() === 1, '★ Favoritas: 1');
  await page.locator('[data-view=tasks] [data-act=clear-facets]').click(); await wait(300);
  // recolher Cursos
  await page.locator('[data-view=tasks] .tcat-toggle:has-text("Cursos")').click(); await wait(400);
  assert(await page.locator('[data-view=tasks] .tcat.collapsed').count() === 1, 'Cursos recolhida');
  // ordem das categorias
  await page.locator('[data-view=tasks] [data-act=cats]').click(); await wait(500);
  await top().locator('[data-act=up]').nth(1).click(); await wait(400);
  await shot('4-cat-manager');
  await top().locator('[data-sheet=left]').click(); await wait(400);
  const order = await page.locator('[data-view=tasks] .tcat-name').allTextContents();
  assert(order[0] === 'Cursos' && order[1] === 'Livros', 'Cursos passou para cima: ' + order.join(', '));
  // ---------- Notas ----------
  await page.click('.tab[data-tab=notes]'); await wait(400);
  await shot('5-notes-empty');
  await page.click('[data-view=notes] [data-act=quick-cat][data-name=Filosofia]'); await wait(300);

  await page.locator('[data-view=notes] .tcat-add').first().click(); await wait(600);
  await top().locator('input[name=title]').fill('Sêneca sobre o tempo');
  await top().locator('textarea[name=body]').fill('“Não é que tenhamos pouco tempo, é que perdemos muito.”\nDe brevitate vitae, cap. 1.');
  const img = await page.evaluate(() => { const cv = document.createElement('canvas'); cv.width = 500; cv.height = 360; const g = cv.getContext('2d'); g.fillStyle = '#c96'; g.fillRect(0, 0, 500, 360); return cv.toDataURL('image/jpeg', 0.8); });
  await top().locator('[data-ref=files]').setInputFiles([{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(img.split(',')[1], 'base64') }]);
  await wait(800);
  await shot('6-note-editor');
  await top().locator('[data-sheet=right]').click(); await wait(600);
  const n1 = await S((st) => st.notes.map((n) => ({ t: n.title, cat: st.cats.find((c) => c.id === n.catId)?.name, ph: n.photoIds.length, thumb: !!n.thumb, c: n.createdAt, u: n.updatedAt })));
  assert(n1.length === 1 && n1[0].cat === 'Filosofia' && n1[0].ph === 1 && n1[0].thumb, 'nota salva com categoria e foto: ' + JSON.stringify(n1.map(({ t, cat, ph }) => ({ t, cat, ph }))));
  // nota nova pelo + do topo: Cancelar com texto pergunta antes de descartar
  await page.locator('[data-view=notes] .fab').click(); await wait(600);
  await top().locator('textarea[name=body]').fill('Ideia: caderno de leituras do ano');
  await top().locator('[data-sheet=left]').click(); await wait(300);
  assert(await page.locator('.alert-wrap.open').count() === 1, 'Cancelar com texto pergunta antes de descartar');
  await shot('7-discard');
  await page.locator('.alert-wrap.open .alert-btn', { hasText: 'Descartar' }).last().click(); await wait(500);
  assert(await S((st) => st.notes.length) === 1, 'descartou');
  // fechar deslizando (sem Salvar) grava o que foi escrito
  await page.locator('[data-view=notes] .fab').click(); await wait(600);
  await top().locator('textarea[name=body]').fill('Rascunho que não pode sumir');
  const cdp = await ctx.newCDPSession(page);
  const g = await top().locator('.sheet-grab').boundingBox();
  const tp = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: g.x + g.width / 2, y }] });
  await tp('touchStart', g.y + 5);
  for (let i = 1; i <= 8; i++) { await tp('touchMove', g.y + 5 + i * 30); await wait(16); }
  await tp('touchEnd'); await wait(700);
  assert(await page.locator('.sheet-wrap.open').count() === 0, 'folha fechou deslizando');
  assert(await S((st) => st.notes.some((n) => n.body === 'Rascunho que não pode sumir')), 'fechar deslizando grava a nota (não perde o texto)');
  // editar: muda texto -> "editada"
  await page.locator('[data-view=notes] .ncard').first().click(); await wait(600);
  await page.evaluate(async () => { const s = await import('./js/store.js'); const n = s.state.notes[0]; await s.saveNote({ ...n }, {}); });
  await top().locator('textarea[name=body]').fill('“Não é que tenhamos pouco tempo, é que perdemos muito.” — Sêneca');
  await top().locator('[data-sheet=right]').click(); await wait(500);
  const n2 = await S((st) => st.notes[0]);
  assert(n2.body.includes('— Sêneca') && n2.updatedAt >= n2.createdAt, 'nota editada');
  // Diário (por mês)
  await page.locator('[data-view=notes] [data-act=sort]').click(); await wait(400);
  await page.locator('.as-wrap.open .as-btn', { hasText: 'Diário' }).click(); await wait(400);
  const sec = await page.locator('[data-view=notes] .sec-h span').first().textContent();
  const mes = await page.evaluate(async () => { const t = await import('./js/time.js'); const d = new Date(); return `${t.MONTHS[d.getMonth()]} ${d.getFullYear()}`; });
  assert(sec.toLowerCase() === mes.toLowerCase(), 'Diário agrupa por mês: ' + sec);
  await shot('8-notes-diary');
  }));

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
