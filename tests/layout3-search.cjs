// Layout 3 — "Buscar em tudo" (js/search.js), iPhone emulado:
//  - abre pela importação (os botões de Hoje e Você são de outra parte): campo em foco, 16px+, enterkeyhint=search
//  - acha sem acento e sem maiúscula ("museu" → Museu do Amanhã, "sisifo" → nota com "Sísifo"),
//    nos mesmos campos das listas do app (contagens = matchScore com os mesmos campos), e o nome de uma
//    região traz os locais dela
//  - grupos com contagem, até 5 por grupo e "Ver mais (N)" / "Ver menos"
//  - o trecho marcado é escapado (nome com <b>&amp;, observação com <img onerror>)
//  - cada tipo abre a ficha certa (local, evento, agenda, compromisso, tarefa, nota) e a busca não grava nada
//  - recentes: guardadas ao abrir um resultado (e no "buscar" do teclado), sem repetir, tocar reusa, "Limpar" apaga
//  - os dados mudam com a busca aberta: a lista acompanha
//  - rápida com ~100 locais, ~400 horários e ~100 notas; nenhum erro no console
// Uso: python3 -m http.server 8765 (na raiz do projeto) e depois:  node tests/layout3-search.cjs
//      (ou APP_URL='http://localhost:PORTA/?layout=3' node tests/layout3-search.cjs)
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-l3search-'));
const BASE = new URL(process.env.APP_URL || 'http://localhost:8765/');
BASE.searchParams.set('layout', '3');
const APP_URL = BASE.toString();
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

// dados realistas de todos os tipos (roda dentro da página)
async function seed() {
  const s = await import('./js/store.js');
  const t = await import('./js/time.js');
  await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
  const T = t.startOfDay(Date.now());
  const at = (d, h, m = 0) => t.addDays(T, d) + (h * 60 + m) * 60000;
  const dk = (d) => t.dateKey(t.addDays(T, d));
  const R = (name, kind, regionIds) => s.saveRegion(kind === 'sub' ? { name, kind, regionIds } : { name, kind });
  const zs = await R('Zona Sul', 'region');
  const ce = await R('Centro', 'region');
  const ft = await R('Floresta da Tijuca', 'region');
  const lb = await R('Leblon', 'sub', [zs.id]);
  const cp = await R('Copacabana', 'sub', [zs.id]);
  const bf = await R('Botafogo', 'sub', [zs.id]);
  const lp = await R('Lapa', 'sub', [ce.id]);
  const pm = await R('Praça Mauá', 'sub', [ce.id]);
  const P = (o) => s.savePlace(o);
  const mus = await P({ name: 'Museu do Amanhã', category: 'cultura', regionId: ce.id, subRegionId: pm.id, notes: 'Exposição sobre o clima no segundo andar' });
  const mar = await P({ name: 'Museu de Arte do Rio', category: 'cultura', regionId: ce.id, subRegionId: pm.id, favorite: true });
  const astor = await P({ name: 'Bar Astor', category: 'bares', favorite: true, regionId: zs.id, subRegionId: lb.id });
  const mineiro = await P({ name: 'Bar do Mineiro', category: 'bares', regionId: ce.id, notes: 'Feijoada no sábado; roda de samba às vezes' });
  await P({ name: 'Mirante Dona Marta', category: 'aventura', regionId: zs.id, subRegionId: bf.id });
  await P({ name: 'Praia Vermelha', category: 'aventura', regionId: zs.id, subRegionId: bf.id });
  await P({ name: 'Livraria da Travessa', category: 'outros', regionId: zs.id, subRegionId: lb.id });
  await P({ name: 'Copacabana Palace', category: 'outros', subRegionId: cp.id }); // só a sub-região
  await P({ name: 'Bar <b>Zé</b> &amp; Cia', category: 'bares', regionId: zs.id, subRegionId: cp.id, notes: '<img src=x onerror=alert(1)> petiscos' });
  await P({ name: 'Pedra da Gávea', category: 'aventura', regionId: ft.id });
  await P({ name: 'Theatro Municipal', category: 'cultura', regionId: ce.id });
  const paq = await P({ name: 'Ilha de Paquetá', category: 'aventura', notes: 'Barca na Praça XV' });
  const circo = await P({ name: 'Circo Voador', category: 'cultura', regionId: ce.id, subRegionId: lp.id });
  await s.saveVisit({ placeId: paq.id, start: at(-34, 9), end: at(-34, 16) });
  await s.saveVisit({ placeId: astor.id, start: at(-2, 20), end: at(-2, 23) });
  await s.saveVisit({ placeId: mus.id, start: at(1, 14), end: at(1, 16) });
  await s.saveEvent({ name: 'Show no Circo Voador', placeId: circo.id, start: at(2, 21), end: at(2, 23, 30) });
  await s.saveEvent({ name: 'Exposição de Frida Kahlo', placeId: mar.id, start: at(4, 15), end: at(4, 17) });
  await s.saveEvent({ name: 'Roda de samba', placeId: mineiro.id, start: at(-5, 18), end: at(-5, 22) });
  await s.saveEvent({ name: 'Feira de vinil', placeId: astor.id, start: null, end: null });
  await s.saveCommitment({ name: 'Dormir', kind: 'daily', slots: [{ id: 'a', startMin: 23 * 60 + 30, endMin: 7 * 60 }], startDate: dk(-20) });
  await s.saveCommitment({ name: 'Terapia', kind: 'weekly', slots: [{ id: 't', days: [2], startMin: 19 * 60, endMin: 20 * 60 }], startDate: dk(-20) });
  await s.saveCommitment({ name: 'Aluguel', kind: 'monthly', slots: [{ id: 'm', monthDays: [5], startMin: 9 * 60, endMin: 9 * 60 + 30 }], startDate: dk(-20) });
  await s.saveCommitment({ name: 'Dentista', kind: 'once', start: at(3, 10), end: at(3, 11) });
  await s.saveItem({ title: 'Almoço com a Ana', start: at(0, 12), end: at(0, 13) });
  await s.saveItem({ title: 'Ir para Floresta da Tijuca', note: 'Deslocamento', start: at(0, 8, 30), end: at(0, 9), goto: ft.id });
  await s.saveItem({ title: 'Comprar presente da mãe', note: 'Shopping Leblon', start: at(-3, 16), end: at(-3, 17) });
  const cl = await s.saveCat({ scope: 'task', name: 'Livros' });
  const cc = await s.saveCat({ scope: 'task', name: 'Compras' });
  await s.saveTask({ title: 'Ler O mito de Sísifo', catId: cl.id, notes: 'Camus — edição da Record' });
  await s.saveTask({ title: 'Óculos de grau', catId: cc.id, due: dk(1) });
  await s.saveTaskTree({ title: 'Presente da mãe', catId: cc.id, due: dk(-1) }, [{ title: 'Escolher perfume' }, { title: 'Embrulhar' }], false);
  const cn = await s.saveCat({ scope: 'note', name: 'Filosofia' });
  await s.saveNote({ title: 'Camus', body: 'O mito de Sísifo: é preciso imaginar Sísifo feliz.', catId: cn.id });
  await s.saveNote({ title: 'Livros para 2027', body: 'Dostoiévski, Clarice, e terminar o Sísifo do Camus.', catId: cn.id });
  await s.saveNote({ title: '', body: 'Ideias para o fim de semana\nMuseu do Amanhã de manhã e Bar Astor à noite.', catId: null });
}

// muitos dados (para medir): ~100 locais, ~400 horários avulsos, ~100 notas, +eventos, visitas e tarefas
async function bigData() {
  const s = await import('./js/store.js');
  const now = Date.now();
  const H = 3600e3;
  const words = ['Museu', 'Bar', 'Praia', 'Parque', 'Teatro', 'Café', 'Mirante', 'Feira', 'Livraria', 'Cinema', 'Trilha', 'Restaurante'];
  const bairros = ['Centro', 'Lapa', 'Botafogo', 'Leblon', 'Ipanema', 'Tijuca', 'Urca', 'Glória', 'Flamengo', 'Gávea'];
  const lorem = 'Hoje foi um dia comprido; pensei em Camus, em Sísifo e na pedra que sobe e desce. A cidade estava quente e o mar calmo. Anotei ideias para o trabalho, para a família e para a viagem de janeiro. ';
  const regions = bairros.map((n, i) => ({ id: `r${i}`, name: n, kind: i < 3 ? 'region' : 'sub', ...(i < 3 ? {} : { regionIds: [`r${i % 3}`] }), createdAt: now, updatedAt: now }));
  const places = Array.from({ length: 100 }, (_, i) => ({
    id: `p${i}`, name: `${words[i % words.length]} ${bairros[i % bairros.length]} ${i}`, category: ['cultura', 'aventura', 'bares', 'outros'][i % 4],
    regionId: `r${i % 3}`, subRegionId: `r${3 + (i % 7)}`, notes: i % 3 ? `Observação do local ${i}: ir com calma, chegar cedo.` : '',
    favorite: i % 9 === 0, liked: false, disliked: false, isDate: i % 11 === 0, visited: i % 5 === 0, visitedAt: null, thumb: null, hasPhoto: false, createdAt: now, updatedAt: now,
  }));
  const items = Array.from({ length: 400 }, (_, i) => {
    const start = now + (i - 200) * 7 * H;
    return { id: `i${i}`, title: `${['Reunião', 'Almoço', 'Ligar para', 'Comprar', 'Pagar'][i % 5]} ${['Ana', 'Pedro', 'banco', 'mercado', 'condomínio'][i % 5]} ${i}`, note: i % 4 ? '' : 'Levar documentos', start, end: start + H, status: 'planned', createdAt: now, updatedAt: now };
  });
  const events = Array.from({ length: 40 }, (_, i) => ({ id: `e${i}`, name: `Show ${i} no ${places[i].name}`, placeId: places[i].id, start: i % 4 ? now + (i - 20) * 30 * H : null, end: i % 4 ? now + (i - 20) * 30 * H + 2 * H : null, status: 'planned', favorite: false, category: null, createdAt: now, updatedAt: now }));
  const visits = Array.from({ length: 60 }, (_, i) => ({ id: `v${i}`, placeId: places[i % 100].id, start: now + (i - 30) * 20 * H, end: now + (i - 30) * 20 * H + 2 * H, status: 'planned', note: '', createdAt: now, updatedAt: now }));
  const cats = [{ id: 'ct', scope: 'task', name: 'Geral', order: 0, createdAt: now, updatedAt: now }, { id: 'cn', scope: 'note', name: 'Diário', order: 0, createdAt: now, updatedAt: now }];
  const tasks = Array.from({ length: 60 }, (_, i) => ({ id: `t${i}`, title: `Tarefa ${i} ${words[i % words.length]}`, catId: 'ct', notes: i % 2 ? 'ver com a Ana' : '', due: null, done: i % 7 === 0, doneAt: null, favorite: false, createdAt: now - i, updatedAt: now }));
  const notes = Array.from({ length: 100 }, (_, i) => ({ id: `n${i}`, title: i % 5 ? `Dia ${i}` : '', body: lorem.repeat(1 + (i % 6)) + `Fim da nota ${i}.`, catId: 'cn', photoIds: [], audioIds: [], audioDurs: {}, thumb: null, createdAt: now - i * 86400e3, updatedAt: now - i * 86400e3 }));
  await s.importData({ app: 'agentonator', format: 1, places, events, visits, items, commitments: [], history: [], regions, cats, tasks, notes, settings: { installHintDismissed: true, lastBackupAt: now }, photos: [] });
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  const dialogs = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
  await page.clock.setFixedTime(new Date('2026-12-29T10:00:00-03:00'));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `l3search-${n}.png`) });
  const sheet = page.locator('.sheet-wrap.open .search-sheet');
  const input = sheet.locator('.sr-input');
  const top = () => page.locator('.sheet-wrap.open').last();
  const open = async () => {
    await page.evaluate(async () => { (await import('./js/search.js')).openSearch({ show: () => {} }); });
    await sheet.waitFor({ state: 'visible' });
    await wait(300);
  };
  const type = async (q) => { await input.fill(q); await wait(220); };
  const sec = (g) => sheet.locator(`[data-sec=${g}]`);
  const count = async (g) => ((await sec(g).count()) ? Number((await sec(g).locator('.sr-sec-n').innerText()).replace(/\D/g, '')) : 0);
  const titles = (g) => sec(g).locator('.sr-row .sr-title').allInnerTexts();
  const searchClosed = async () => { await wait(450); return (await page.locator('.sheet-wrap:not(.closing) .search-sheet').count()) === 0; };
  const digest = () => page.evaluate(async () => { const { state } = await import('./js/store.js'); return JSON.stringify(['places', 'events', 'visits', 'items', 'commitments', 'tasks', 'notes', 'regions', 'cats'].map((k) => state[k])); });

  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  await page.evaluate(() => localStorage.removeItem('agentonator.search.recent'));
  await page.evaluate(seed);
  await page.reload({ waitUntil: 'networkidle' });
  await wait(600);
  assert(await page.evaluate(() => document.documentElement.dataset.layout) === '3', 'app aberto no Layout 3');

  // ---------- abrir ----------
  console.log('Abrir a busca');
  await open();
  assert(await sheet.locator('.sheet-title').innerText() === 'Buscar', 'título "Buscar"');
  assert((await sheet.locator('[data-sheet=left]').innerText()).trim() === 'Fechar', 'botão da esquerda "Fechar"');
  const f = await page.evaluate(() => { const i = document.querySelector('.search-sheet .sr-input'); return { focused: document.activeElement === i, size: parseFloat(getComputedStyle(i).fontSize), hint: i.getAttribute('enterkeyhint'), type: i.type, clearHidden: document.querySelector('.search-sheet .sr-clear').hidden }; });
  assert(f.focused, 'campo já em foco (teclado aberto)');
  assert(f.size >= 16, `fonte do campo ${f.size}px (≥ 16, o iPhone não dá zoom)`);
  assert(f.hint === 'search' && f.type === 'search', 'enterkeyhint="search" e type="search"');
  assert(f.clearHidden, 'sem texto, sem o botão de limpar');
  assert(await sheet.locator('.sr-recents').count() === 0, 'sem recentes ainda');
  assert(await sheet.locator('.sr-tips .sr-tip').count() === 6, 'vazio: mostra o que dá para buscar (6 tipos)');
  const sticky = await page.evaluate(() => getComputedStyle(document.querySelector('.search-sheet .sr-bar')).position);
  assert(sticky === 'sticky', 'campo fixo no topo (sticky)');
  await shot('1-vazio');

  // ---------- achar ----------
  console.log('Achar sem acento e sem maiúscula');
  await type('museu');
  assert(!(await sheet.locator('.sr-clear').isHidden()), 'com texto, aparece o botão de limpar');
  assert((await titles('places')).includes('Museu do Amanhã'), '"museu" acha "Museu do Amanhã" em Locais');
  const mark = await sec('places').locator('.sr-row', { hasText: 'Museu do Amanhã' }).locator('mark.sr-hl').first().innerText();
  assert(mark === 'Museu', `trecho marcado: "${mark}"`);
  assert((await titles('agenda')).includes('Museu do Amanhã'), 'a visita marcada aparece em "Na agenda"');
  assert(await sec('agenda').locator('.sr-row', { hasText: 'Museu do Amanhã' }).locator('.sr-when').innerText() === 'Amanhã · 14:00–16:00', 'linha da agenda mostra o dia e o horário');
  await shot('2-museu');

  await type('sisifo');
  assert((await titles('notes')).includes('Camus'), '"sisifo" acha a nota com "Sísifo" no texto');
  const noteMarks = await sec('notes').locator('.sr-row', { hasText: 'Camus' }).first().locator('.sr-snip mark').allInnerTexts();
  assert(noteMarks.length >= 1 && noteMarks.every((m) => m === 'Sísifo'), `trecho da nota marcado: ${J(noteMarks)}`);
  assert((await titles('tasks')).includes('Ler O mito de Sísifo'), 'e a tarefa "Ler O mito de Sísifo"');
  await shot('3-sisifo');

  console.log('Região → locais dela');
  await type('zona sul');
  const zsExpected = await page.evaluate(async () => {
    const { state } = await import('./js/store.js');
    const zs = state.regions.find((r) => r.name === 'Zona Sul');
    const sub = (p) => state.regions.find((r) => r.id === p.subRegionId);
    return state.places.filter((p) => p.regionId === zs.id || (!p.regionId && (sub(p)?.regionIds || []).includes(zs.id))).map((p) => p.name).sort();
  });
  assert(await count('places') === zsExpected.length && zsExpected.length === 6, `"zona sul": ${zsExpected.length} locais da região (contagem no título do grupo)`);
  assert(await sec('places').locator('.sr-row').count() === 5, 'mostra 5 de cara');
  assert((await sec('places').locator('.sr-more').innerText()).trim() === 'Ver mais (1)', '"Ver mais (1)"');
  await sec('places').locator('[data-more]').click(); await wait(200);
  const zsShown = (await titles('places')).sort();
  assert(J(zsShown) === J(zsExpected), `depois de "Ver mais": os 6 (${zsShown.join(', ')})`);
  assert((await sec('places').locator('.sr-more').innerText()).trim() === 'Ver menos', 'e "Ver menos"');
  assert(await page.evaluate(() => document.activeElement !== document.querySelector('.search-sheet .sr-input')), '"Ver mais" esconde o teclado');
  await shot('4-zona-sul');
  await sec('places').locator('[data-less]').click(); await wait(200);
  assert(await sec('places').locator('.sr-row').count() === 5, '"Ver menos" volta para 5');
  const vis = await page.evaluate(() => { const h = document.querySelector('.search-sheet [data-sec=places] .sr-sec-h').getBoundingClientRect(); const b = document.querySelector('.search-sheet .sr-bar').getBoundingClientRect(); return h.top >= b.bottom - 1; });
  assert(vis, 'o título do grupo continua à vista');
  assert((await sec('places').locator('.sr-sub', { hasText: 'Copacabana' }).allInnerTexts()).some((t) => t.startsWith('Zona Sul')), 'local só com sub-região mostra a região que bateu');

  console.log('Contagens = matchScore com os mesmos campos das listas');
  const QS = ['a', 'mu', 'sisifo', 'zona sul', 'ir para', 'bar', 'ana', 'e', 'museu do', 'ção', 'copa', 'camus', 'x'];
  for (const q of QS) {
    await type(q);
    const exp = await page.evaluate(async (q) => {
      const { state } = await import('./js/store.js');
      const { matchScore } = await import('./js/util.js');
      const { placeSearchFields, regionById } = await import('./js/places.js');
      const { occByKey } = await import('./js/schedule.js');
      const n = (arr, fields) => arr.filter((x) => matchScore(q, ...fields(x)) > 0).length;
      const parents = (p) => (p.regionId ? [] : (regionById(state, p.subRegionId)?.regionIds || []).map((id) => regionById(state, id)?.name));
      const dated = (x) => x.start != null && x.end != null;
      const occ = [...state.events.filter(dated).map((e) => `event:${e.id}`), ...state.visits.filter(dated).map((v) => `visit:${v.id}`), ...state.items.filter(dated).map((i) => `item:${i.id}`)].map((k) => occByKey(state, k));
      return {
        places: n(state.places, (p) => [...placeSearchFields(state, p), ...parents(p)]),
        events: n(state.events, (e) => [e.name, state.places.find((p) => p.id === e.placeId)?.name || '']),
        agenda: n(occ, (o) => [o.title, o.subtitle]),
        commitments: n(state.commitments.filter((c) => !c.ended), (c) => [c.name]),
        tasks: n(state.tasks.filter((t) => !t.parentId), (t) => [t.title, t.notes, ...state.tasks.filter((x) => x.parentId === t.id).map((x) => x.title)]),
        notes: n(state.notes, (x) => [x.title, x.body]),
      };
    }, q);
    const got = {};
    for (const g of Object.keys(exp)) got[g] = await count(g);
    assert(J(got) === J(exp), `"${q}": ${J(got)}`);
  }
  const order = async () => sheet.locator('.sr-sec').evaluateAll((els) => els.map((e) => e.dataset.sec));
  await type('ana');
  assert((await order())[0] === 'agenda', '"ana": o grupo com o melhor resultado vem primeiro (Almoço com a Ana)');

  console.log('Marcação sempre escapada');
  await type('ze');
  const esc = await page.evaluate(() => {
    const row = [...document.querySelectorAll('.search-sheet [data-sec=places] .sr-row')].find((r) => r.textContent.includes('Cia'));
    const t = row.querySelector('.sr-title');
    return { text: t.textContent, tags: [...t.querySelectorAll('*')].map((e) => e.tagName), html: t.innerHTML, mark: t.querySelector('mark')?.textContent };
  });
  assert(esc.text === 'Bar <b>Zé</b> &amp; Cia', `nome aparece como texto: ${esc.text}`);
  assert(J(esc.tags) === J(['MARK']), 'nenhuma tag do nome vira HTML (só o <mark>)');
  assert(esc.html.includes('&lt;b&gt;') && esc.html.includes('&amp;amp;') && esc.mark === 'Zé', 'HTML escapado, com "Zé" marcado');
  await type('petiscos');
  const inj = await page.evaluate(() => ({ imgs: document.querySelectorAll('.search-sheet .sr-results img:not(.sr-media)').length, snip: document.querySelector('.search-sheet [data-sec=places] .sr-snip')?.textContent || '' }));
  assert(inj.imgs === 0 && inj.snip.includes('<img src=x onerror=alert(1)>'), 'observação com <img onerror> aparece como texto, sem virar imagem');
  await shot('5-escapado');
  await type('xyzw');
  assert(await sheet.locator('.sr-none').isVisible() && (await sheet.locator('.sr-none').innerText()).includes('“xyzw”'), 'sem resultado: mensagem amigável');
  await shot('6-nada');
  await sheet.locator('.sr-clear').click(); await wait(150);
  assert(await input.inputValue() === '' && await sheet.locator('.sr-tips').isVisible(), 'limpar (x): volta ao começo');
  assert(await page.evaluate(() => document.activeElement === document.querySelector('.search-sheet .sr-input')), '…e o campo continua em foco');

  // ---------- abrir cada tipo ----------
  console.log('Cada tipo abre a ficha certa (e a busca fecha)');
  const before = await digest();
  const closeTop = async () => {
    const t = top();
    if (await t.locator('.place-sheet').count()) await t.locator('[data-act=close]').click();
    else await t.locator('[data-sheet=left]').click();
    await wait(450);
    if (await page.locator('.alert-wrap.open').count()) { await page.locator('.alert-wrap.open .alert-btn').first().click(); await wait(300); }
  };
  const cases = [
    ['museu do amanha', 'place', 'Museu do Amanhã', async () => (await top().locator('.place-sheet').count()) === 1, 'local → ficha do local'],
    ['frida', 'event', 'Exposição de Frida Kahlo', async () => (await top().locator('.sheet-title').innerText()) === 'Editar evento', 'evento → "Editar evento"'],
    ['almoco', 'agenda', 'Almoço com a Ana', async () => (await top().locator('.occ-sheet').count()) === 1 && (await top().locator('.occ-title').innerText()) === 'Almoço com a Ana', 'agenda → ficha do horário (occ-sheet)'],
    ['terapia', 'commitment', 'Terapia', async () => (await top().locator('.sheet-title').innerText()) === 'Editar compromisso', 'compromisso → "Editar compromisso"'],
    ['oculos', 'task', 'Óculos de grau', async () => (await top().locator('.sheet-title').innerText()) === 'Editar tarefa', 'tarefa → "Editar tarefa"'],
    ['camus', 'note', 'Camus', async () => (await top().locator('.note-sheet').count()) === 1 && (await top().locator('input[name=title]').inputValue()) === 'Camus', 'nota → editor da nota'],
  ];
  for (const [q, kind, name, ok, label] of cases) {
    await open();
    await type(q);
    await sheet.locator(`.sr-row[data-kind=${kind}]`, { hasText: name }).first().click();
    assert(await searchClosed(), `"${q}": a busca fecha`);
    assert(await ok(), label);
    if (kind === 'agenda') await shot('7-abriu-agenda');
    await closeTop();
  }
  assert(await digest() === before, 'abrir resultados não muda nenhum dado');

  // ---------- recentes ----------
  console.log('Recentes');
  await open();
  const rec = await sheet.locator('.sr-rec .sr-rec-t').allInnerTexts();
  assert(J(rec) === J(['camus', 'oculos', 'terapia', 'almoco', 'frida', 'museu do amanha']), `as 6 últimas, a mais nova primeiro: ${J(rec)}`);
  await shot('8-recentes');
  await type('Óculos');
  await sheet.locator('.sr-row[data-kind=task]').first().click();
  await searchClosed(); await closeTop();
  await open();
  const rec2 = await sheet.locator('.sr-rec .sr-rec-t').allInnerTexts();
  assert(rec2[0] === 'Óculos' && !rec2.includes('oculos') && rec2.length === 6, `sem repetir (acento/maiúscula): ${J(rec2)}`);
  await type('bar');
  await input.press('Enter'); await wait(150);
  assert(await page.evaluate(() => document.activeElement !== document.querySelector('.search-sheet .sr-input')), '"buscar" do teclado esconde o teclado');
  assert(await sheet.locator('.sr-row').count() > 0, '…e os resultados continuam na tela');
  await sheet.locator('.sr-clear').click(); await wait(150);
  const rec3 = await sheet.locator('.sr-rec .sr-rec-t').allInnerTexts();
  assert(rec3[0] === 'bar' && rec3.length === 6 && !rec3.includes('museu do amanha'), `"buscar" do teclado também guarda (a mais antiga sai): ${J(rec3)}`);
  await sheet.locator('.sr-rec', { hasText: 'Óculos' }).click(); await wait(150);
  assert(await input.inputValue() === 'Óculos' && (await titles('tasks')).includes('Óculos de grau'), 'tocar numa recente: busca de novo');
  await sheet.locator('.sr-clear').click(); await wait(150);
  const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => /search/i.test(k)));
  assert(J(keys) === J(['agentonator.search.recent']), `recentes numa chave só do localStorage (nada no banco de dados): ${J(keys)}`);
  await sheet.locator('[data-act=clear-recents]').click(); await wait(150);
  assert(await sheet.locator('.sr-recents').count() === 0 && await page.evaluate(() => localStorage.getItem('agentonator.search.recent')) === null, '"Limpar" apaga as recentes');

  // ---------- dados mudam com a busca aberta ----------
  console.log('A lista acompanha os dados');
  await type('livros para');
  assert(await count('notes') === 1, 'nota "Livros para 2027" na lista');
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.deleteNote(s.state.notes.find((n) => n.title === 'Livros para 2027').id); });
  await wait(450);
  assert(await count('notes') === 0, 'apagada com a busca aberta: some da lista');
  await input.press('Escape'); await wait(100);
  assert(await input.inputValue() === '', 'Esc limpa o campo');
  await input.press('Escape');
  assert(await searchClosed(), 'Esc com o campo vazio fecha a busca');

  // ---------- desempenho ----------
  console.log('Desempenho com muitos dados');
  await page.evaluate(bigData);
  await wait(500);
  const sizes = await page.evaluate(async () => { const { state } = await import('./js/store.js'); return [state.places.length, state.items.length, state.notes.length]; });
  assert(sizes[0] === 100 && sizes[1] === 400 && sizes[2] === 100, `dados: ${sizes[0]} locais, ${sizes[1]} horários, ${sizes[2]} notas`);
  const cold = await page.evaluate(async () => {
    const { openSearch } = await import('./js/search.js');
    const t0 = performance.now();
    openSearch({ show: () => {} });
    const t1 = performance.now();
    const i = document.querySelector('.sheet-wrap:not(.closing) .search-sheet .sr-input');
    i.value = 'mu';
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    return { open: t1 - t0, first: performance.now() - t1 };
  });
  assert(cold.open < 60, `abrir: ${cold.open.toFixed(1)} ms`);
  assert(cold.first < 250, `primeira busca (montando o índice): ${cold.first.toFixed(1)} ms`);
  await wait(400);
  const times = await page.evaluate(() => {
    const i = document.querySelector('.sheet-wrap:not(.closing) .search-sheet .sr-input');
    const out = {};
    for (const q of ['a', 'ca', 'cam', 'camus', 'rua', 'museu centro', 'reuniao', 'xyz', 'ana', 'e']) {
      const t0 = performance.now();
      i.value = q;
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      out[q] = Math.round((performance.now() - t0) * 10) / 10;
    }
    return out;
  });
  const worst = Math.max(...Object.values(times));
  assert(worst < 60, `cada busca (pontuar + desenhar): pior ${worst} ms ${J(times)}`);
  await type('a');
  const a = await count('places');
  assert(a > 60 && await sec('places').locator('.sr-row').count() === 5, `"a": ${a} locais, 5 na tela`);
  await sec('places').locator('[data-more]').click(); await wait(150);
  assert(await sec('places').locator('.sr-row').count() === 45 && (await sec('places').locator('.sr-more').innerText()).trim() === `Ver mais (${a - 45})`, `grupo enorme: "Ver mais" mostra de 40 em 40 (45, depois "Ver mais (${a - 45})")`);
  await shot('9-muitos');

  assert(dialogs.length === 0, `nenhum alerta aberto${dialogs.length ? `: ${J(dialogs)}` : ''}`);
  assert(errors.length === 0, `nenhum erro no console${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  console.log(`\nOK — busca em tudo (Layout 3). Prints em ${SHOTS}`);
  await browser.close();
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
