// Teste de ponta a ponta da versão 21 (iPhone emulado): subtarefas no To do.
//  - criar uma tarefa com subtarefas no cadastro (soltas por padrão), ligar "Em etapas" e reordenar (↑ ↓)
//  - em etapas: a 2ª só pode ser marcada depois da 1ª (cadeado + aviso); feita a última, a tarefa fica feita
//  - desmarcar uma etapa com as seguintes feitas pergunta e desmarca as seguintes
//  - soltas: qualquer ordem; marcar a tarefa principal marca as que faltam (pergunta antes)
//  - + Subtarefa na lista, abrir/fechar as subtarefas, busca e filtro de prazo pelas subtarefas
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/v21.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-v21-'));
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
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `v21-${n}.png`) });
  const top = () => page.locator('.sheet-wrap.open').last();
  const S = (f) => page.evaluate(async (src) => { const { state } = await import('./js/store.js'); return (0, eval)(src)(state); }, f.toString());
  const tasksV = page.locator('[data-view=tasks]');
  const row = (title) => tasksV.locator('.trow', { has: page.locator('.row-title', { hasText: new RegExp(`^${title}$`) }) });
  const done = (title) => page.evaluate(async (x) => { const { state } = await import('./js/store.js'); return !!state.tasks.find((t) => t.title === x)?.done; }, title);

  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  await page.evaluate(async () => {
    const s = await import('./js/store.js');
    await s.updateSettings({ installHintDismissed: true, backupSnoozeUntil: Date.now() + 7 * 864e5 });
    await s.saveCat({ scope: 'task', name: 'Compras' });
  });
  await page.click('.tab[data-tab=tasks]'); await wait(400);

  // ---------- 1) criar com subtarefas, em etapas, reordenar ----------
  console.log('Criar tarefa com etapas');
  await tasksV.locator('.tcat-add').first().click(); await wait(500);
  await top().locator('input[name=title]').fill('Óculos de grau');
  assert(/Divida a tarefa/.test(await top().locator('[data-ref=subsfoot]').innerText()), 'cadastro tem "Subtarefas" (opcional)');
  // na ordem "errada" de propósito, para reordenar depois
  await top().locator('[data-ref=newsub]').fill('Comprar os óculos');
  await top().locator('[data-act=sub-new]').click(); await wait(150);
  await top().locator('[data-ref=newsub]').fill('Exame de grau');
  await page.keyboard.press('Enter'); await wait(150);
  assert(await top().locator('.tsf-row').count() === 2 && !(await top().locator('input[name=steps]').isChecked()), 'duas subtarefas; "Em etapas" desligado (soltas é o padrão)');
  await top().locator('label.cell:has(input[name=steps])').click(); await wait(200);
  assert(await top().locator('.tsf-row .tstep').count() === 2 && /Em etapas/.test(await top().locator('[data-ref=subsfoot]').innerText()), 'ligado "Em etapas": as subtarefas ganham número');
  await top().locator('.tsf-row').nth(1).locator('[data-act=sub-up]').click(); await wait(150);
  assert(J(await top().locator('.tsf-in').evaluateAll((xs) => xs.map((x) => x.value))) === J(['Exame de grau', 'Comprar os óculos']), '↑ ↓ reordena: exame primeiro, compra depois');
  await shot('1-cadastro');
  await top().locator('[data-sheet=right]').click(); await wait(600);
  const tree = await S((st) => { const p = st.tasks.find((t) => t.title === 'Óculos de grau'); return { steps: p.steps, subs: st.tasks.filter((t) => t.parentId === p.id).sort((a, b) => a.order - b.order).map((t) => [t.title, t.catId === p.catId]) }; });
  assert(tree.steps && J(tree.subs) === J([['Exame de grau', true], ['Comprar os óculos', true]]), 'salvou a tarefa em etapas, na ordem, na mesma categoria');

  // ---------- 2) na lista: trava das etapas ----------
  console.log('Etapas na lista');
  assert(/0\/2 etapas/.test(await row('Óculos de grau').innerText()), 'a tarefa mostra "0/2 etapas"');
  assert(await row('Comprar os óculos').locator('.i').first().evaluate((el) => !!el.closest('.tchk')) && /depois de “Exame de grau”/.test(await row('Comprar os óculos').innerText()), 'a compra aparece travada: "depois de “Exame de grau”"');
  assert(await row('Exame de grau').locator('.tstep').innerText() === '1', 'o exame mostra o número 1');
  await shot('2-lista');
  await row('Comprar os óculos').locator('.tchk').click(); await wait(400);
  assert(!(await done('Comprar os óculos')) && /Primeiro: “Exame de grau”/.test(await page.locator('#toast').innerText().catch(() => '')), 'tentar marcar a compra antes do exame: não marca e avisa "Primeiro: Exame de grau"');
  await row('Exame de grau').locator('.tchk').click(); await wait(400);
  assert(await done('Exame de grau') && /1\/2/.test(await row('Óculos de grau').innerText()), 'exame feito: 1/2');
  assert(!/depois de/.test(await row('Comprar os óculos').innerText()), 'a compra destravou');
  await row('Comprar os óculos').locator('.tchk').click(); await wait(500);
  assert(await done('Comprar os óculos') && await done('Óculos de grau'), 'feita a última etapa, "Óculos de grau" fica feita');
  // desmarcar o exame com a compra feita: pergunta e desmarca a compra e reabre a tarefa
  await tasksV.locator('.tdone-h').first().click(); await wait(300);
  await row('Óculos de grau').locator('.tchk').click(); await wait(400); // reabre a principal (desmarcar a principal não pergunta)
  assert(!(await done('Óculos de grau')) && await done('Exame de grau') && await done('Comprar os óculos'), 'desmarcar a principal só reabre ela');
  await row('Exame de grau').locator('.tchk').click(); await wait(400);
  assert(await page.locator('.alert-wrap.open').count() === 1 && /desmarca também “Comprar os óculos”/.test(await page.locator('.alert-wrap.open').innerText()), 'desmarcar uma etapa com as seguintes feitas pergunta antes');
  await page.locator('.alert-wrap.open .alert-btn', { hasText: 'Desmarcar' }).click(); await wait(400);
  assert(!(await done('Exame de grau')) && !(await done('Comprar os óculos')), 'desmarcou o exame e a compra');

  // ---------- 3) soltas ----------
  console.log('Subtarefas soltas');
  await tasksV.locator('.tcat-add').first().click(); await wait(500);
  await top().locator('input[name=title]').fill('Mudança');
  for (const t of ['Caixas', 'Transportadora', 'Trocar endereço']) { await top().locator('[data-ref=newsub]').fill(t); await page.keyboard.press('Enter'); await wait(120); }
  await top().locator('[data-sheet=right]').click(); await wait(600);
  assert(await row('Trocar endereço').locator('.tstep').count() === 0 && !/depois de/.test(await row('Trocar endereço').innerText()), 'soltas: sem número e sem cadeado');
  await row('Trocar endereço').locator('.tchk').click(); await wait(400);
  assert(await done('Trocar endereço') && /1\/3/.test(await row('Mudança').innerText()), 'soltas: dá para marcar qualquer uma (1/3)');
  await row('Mudança').locator('.tchk').first().click(); await wait(400);
  assert(await page.locator('.alert-wrap.open').count() === 1 && /Faltam 2 subtarefas/.test(await page.locator('.alert-wrap.open').innerText()), 'marcar a principal com subtarefas pendentes pergunta');
  await page.locator('.alert-wrap.open .alert-btn', { hasText: 'Marcar tudo' }).click(); await wait(400);
  assert(await done('Mudança') && await done('Caixas') && await done('Transportadora'), '"Marcar tudo" marca a principal e as que faltavam');

  // ---------- 4) + Subtarefa, abrir/fechar, busca e prazo ----------
  console.log('Na lista');
  await row('Óculos de grau').locator('[data-act=sub-toggle]').click(); await wait(400);
  assert(await row('Exame de grau').count() === 0 && /próxima: Exame de grau/.test(await row('Óculos de grau').innerText()), 'fechar esconde as etapas e mostra "próxima: Exame de grau"');
  await row('Óculos de grau').locator('[data-act=sub-toggle]').click(); await wait(400);
  await tasksV.locator('[data-act=sub-add]').first().click(); await wait(500);
  const partTxt = (await top().locator('.tsf-parent').innerText()).replace(/\s+/g, ' ');
  assert(/Parte de Óculos de grau · vira a etapa 3/.test(partTxt), '"+ Etapa" abre o cadastro dizendo de qual tarefa é parte: ' + partTxt);
  await top().locator('input[name=title]').fill('Buscar os óculos na ótica');
  await top().locator('label.cell:has(input[name=hasDue])').click(); await wait(150);
  const lateDay = await page.evaluate(async () => { const t = await import('./js/time.js'); return t.dateKey(t.addDays(Date.now(), -1)); });
  await top().locator('input[name=due]').fill(lateDay);
  await top().locator('[data-sheet=right]').click(); await wait(600);
  assert(/0\/3 etapas/.test(await row('Óculos de grau').innerText()) && await row('Buscar os óculos na ótica').locator('.tlock').count() === 1, 'a etapa 3 entrou travada');
  assert(/atrasada/.test(await row('Óculos de grau').innerText()), 'o prazo da etapa aparece na tarefa (atrasada)');
  await tasksV.locator('[data-fdrop=due]').click(); await wait(250);
  await tasksV.locator('.fmenu [data-chip=late]').click(); await wait(250);
  await tasksV.locator('[data-fclose]').click(); await wait(250);
  assert(J(await tasksV.locator('.trow:not(.tsub) .row-title').allInnerTexts()) === J(['Óculos de grau']), 'filtro "Atrasadas" acha a tarefa pela etapa atrasada');
  await tasksV.locator('[data-act=clear-facets]').click(); await wait(250);
  await tasksV.locator('input[name=q]').fill('ótica'); await wait(300);
  assert(J(await tasksV.locator('.trow:not(.tsub) .row-title').allInnerTexts()) === J(['Óculos de grau']), 'a busca acha a tarefa pelo nome de uma etapa');
  await tasksV.locator('[data-act=clear-q]').click(); await wait(250);
  assert(/^1 pendente/.test(await tasksV.locator('.vh-count').innerText()), 'contagem do topo conta só as tarefas (não as subtarefas)');
  await shot('3-lista-final');
  // excluir a principal leva as subtarefas
  await row('Óculos de grau').locator('.row-main').click(); await wait(500);
  await top().locator('[data-act=delete]').click(); await wait(300);
  assert(/3 subtarefas dela também saem/.test(await page.locator('.alert-wrap.open').innerText()), 'excluir avisa que as subtarefas saem junto');
  await page.locator('.alert-wrap.open .alert-btn', { hasText: 'Excluir' }).click(); await wait(500);
  assert(await S((st) => !st.tasks.some((t) => /óculos|Exame/i.test(t.title))), 'excluiu a tarefa e as subtarefas');

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
