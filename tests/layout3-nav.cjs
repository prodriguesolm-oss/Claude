// Layout 3 — Repensado: a moldura (iPhone emulado, toques simulados, microfone falso do Chromium):
//  1) barra flutuante Hoje · Agenda · + · Explorar · Você: solta das bordas, tudo à vista, o + redondo e um
//     pouco acima da barra; listas, botões + das telas, ↶ ↷ e avisos ficam acima dela
//  2) o + (Adicionar): as 9 opções, cada uma fecha a folha e abre o caminho certo (título da folha);
//     "Ir para…" cria o horário agora; Tarefa sem categorias pede uma antes; nota de áudio gravada em Notas
//  3) Você: os números batem com os dados (e com as próprias telas), cada cartão abre a tela certa com o
//     botão "‹ Você" (que volta, assim como a aba Você); Ajustes e backup por ali; nada de erro no console
// Uso: python3 -m http.server 8765 (na raiz do projeto) e depois: node tests/layout3-nav.cjs
//      (APP_URL='http://localhost:8765/' — o ?layout=3 é posto sozinho)
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-l3nav-'));
const BASE = new URL(process.env.APP_URL || 'http://localhost:8765/');
BASE.searchParams.set('layout', '3');
const APP_URL = BASE.toString();
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', permissions: ['microphone'], serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `l3nav-${n}.png`) });
  const top = () => page.locator('.sheet-wrap.open').last();
  const S = (fn, arg) => page.evaluate(async ([src, a]) => { const { state } = await import('./js/store.js'); return (0, eval)(src)(state, a); }, [fn.toString(), arg]);
  // título da folha aberta por cima (espera a animação)
  async function titleIs(want, ms = 3000) {
    const t0 = Date.now();
    let got = null;
    while (Date.now() - t0 < ms) {
      got = await page.evaluate(() => { const w = [...document.querySelectorAll('#overlays .sheet-wrap.open')].pop(); return w ? w.querySelector('.sheet-title').textContent : null; });
      if (got === want) return true;
      await wait(80);
    }
    console.log('    (título:', J(got), ')');
    return false;
  }
  async function closeTop() {
    await top().locator('[data-sheet=left]').click();
    await wait(450);
    if (await page.locator('.alert-wrap.open').count()) { await page.locator('.alert-wrap.open .alert-btn').first().click(); await wait(300); }
  }
  const openSheets = () => page.locator('#overlays .sheet-wrap.open').count();
  async function capture(id) {
    await page.click('.tabbar .tab-capture');
    await wait(550);
    await top().locator(`[data-cap=${id}]`).click();
    await wait(150);
  }
  const shown = () => page.evaluate(() => [...document.querySelectorAll('#views > .view')].filter((v) => !v.hidden).map((v) => v.dataset.view));
  const backState = () => page.evaluate(() => {
    const b = document.querySelector('.l3-back');
    return { exists: !!b, hidden: !b || b.hidden || getComputedStyle(b).display === 'none', hubChild: document.body.classList.contains('hub-child'), youOn: !!document.querySelector('.tabbar .tab[data-tab=you].on') };
  });
  const rect = (sel) => page.evaluate((s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; }, sel);
  const overlap = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

  // relógio que anda, começando numa terça às 10h (os números esperados abaixo dependem disto)
  await page.clock.setSystemTime(new Date('2026-12-29T10:00:00-03:00'));
  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(600);

  // ---------- 1) barra de abas ----------
  console.log('Barra de abas');
  assert(await page.evaluate(() => document.documentElement.dataset.layout) === '3', 'Layout 3 ligado (<html data-layout="3">)');
  const bar = await page.evaluate(() => {
    const b = document.querySelector('.tabbar');
    const r = b.getBoundingClientRect();
    const items = [...b.children].filter((x) => getComputedStyle(x).display !== 'none').map((x) => {
      const q = x.getBoundingClientRect();
      return { tab: x.dataset.tab || (x.dataset.capture ? '+' : '?'), label: x.querySelector('span')?.textContent || '', aria: x.getAttribute('aria-label'), on: x.classList.contains('on'), l: q.left, r: q.right, t: q.top, b: q.bottom, w: q.width, h: q.height };
    });
    const cs = getComputedStyle(b);
    return { l: r.left, r: r.right, t: r.top, b: r.bottom, vw: innerWidth, vh: innerHeight, radius: parseFloat(cs.borderTopLeftRadius), pos: cs.position, items, fades: [...document.querySelectorAll('.tabbar-fade')].every((f) => getComputedStyle(f).display === 'none') };
  });
  assert(J(bar.items.map((i) => i.tab)) === J(['today', 'agenda', '+', 'explore', 'you']), 'barra: Hoje · Agenda · + · Explorar · Você');
  assert(J(bar.items.filter((i) => i.tab !== '+').map((i) => i.label)) === J(['Hoje', 'Agenda', 'Explorar', 'Você']), 'nomes curtos embaixo dos ícones');
  assert(bar.pos === 'fixed' && bar.l >= 8 && bar.vw - bar.r >= 8 && bar.vh - bar.b >= 8 && bar.radius >= 20, `flutuante: solta das bordas (${Math.round(bar.l)} / ${Math.round(bar.vw - bar.r)} / ${Math.round(bar.vh - bar.b)} px) e redonda`);
  assert(bar.items.every((i) => i.l >= bar.l - 0.5 && i.r <= bar.r + 0.5 && i.w >= 44 && i.h >= 44 && i.b <= bar.vh), 'as 5 dentro da barra, à vista, com toque de 44px ou mais');
  const cap = bar.items.find((i) => i.tab === '+');
  assert(cap.aria === 'Adicionar' && Math.abs(cap.w - cap.h) < 1 && cap.w >= 52 && cap.w <= 64 && cap.t < bar.t - 4 && cap.b < bar.b, `o + é redondo (${Math.round(cap.w)}px) e sai ${Math.round(bar.t - cap.t)}px acima da barra`);
  assert(bar.items.find((i) => i.tab === 'today').on && bar.items.filter((i) => i.on).length === 1, 'abre em Hoje (aba acesa)');
  assert(bar.fades, 'sem o esmaecido de "tem mais abas" (tudo cabe)');
  assert((await backState()).hidden, '"‹ Você" escondido fora das telas de Você');
  await page.click('.tabbar .tab[data-tab=agenda]'); await wait(600);
  const fabs = await page.evaluate(() => [...document.querySelectorAll('#views .fab')].map((f) => getComputedStyle(f).display));
  assert(fabs.length >= 1 && fabs.every((d) => d === 'none'), `um + só (o do meio): os + das telas ficam escondidos no Layout 3 (${fabs.length})`);
  const undo = await rect('[data-view=agenda] .ag-undo');
  assert(!undo || !undo.h || undo.b <= bar.t - 8, 'Agenda: ↶ ↷ acima da barra');
  await shot('1-agenda');
  // o + da Agenda (escondido) vira a 1ª opção da folha, "nesta tela": é o mesmo botão (o dia que está na tela)
  await page.click('.tabbar .tab-capture'); await wait(550);
  const here = top().locator('.cap-here');
  assert(await here.count() === 1 && /Adicionar à agenda/.test(await here.innerText()) && /nesta tela/.test(await here.innerText()), '+ na Agenda: 1ª opção "Adicionar à agenda · nesta tela"');
  await here.click(); await wait(600);
  assert(await page.locator('.as-wrap.open').count() === 1 && /Adicionar à agenda/.test(await page.locator('.as-wrap.open').innerText()), '…que abre o mesmo "Adicionar à agenda" do + da Agenda');
  await page.locator('.as-wrap.open .as-cancel').click(); await wait(450);
  // toque duplo no +: o 2º toque não escolhe a opção que surge embaixo do dedo
  const capBox = await page.locator('.tabbar .tab-capture').boundingBox();
  await page.mouse.click(capBox.x + capBox.width / 2, capBox.y + capBox.height / 2);
  await wait(200);
  await page.mouse.click(capBox.x + capBox.width / 2, capBox.y + capBox.height / 2);
  await wait(700);
  assert(await openSheets() === 1 && await titleIs('Adicionar'), 'toque duplo no +: só a folha Adicionar (nada escolhido sem querer)');
  await closeTop();
  await page.click('.tabbar .tab[data-tab=today]'); await wait(450);
  await page.click('.tabbar .tab-capture'); await wait(550);
  assert(await top().locator('.cap-here').count() === 0, 'no Hoje (sem + próprio), a folha só tem as 9 opções');
  await closeTop();
  await page.click('.tabbar .tab[data-tab=agenda]'); await wait(450);

  // ---------- 2) o + sem dados: Tarefa pede uma categoria antes ----------
  console.log('+ sem categorias');
  await capture('task');
  assert(await titleIs('Categorias'), 'Tarefa sem categorias: abre "Categorias" primeiro (como o + do To do)');
  await top().locator('[data-ref=newcat]').fill('Livros');
  await top().locator('[data-act=add]').click(); await wait(400);
  await closeTop(); await wait(300);
  assert(await titleIs('Nova tarefa'), 'criada a categoria, segue sozinho para "Nova tarefa"');
  await top().locator('input[name=title]').fill('Ler Duna');
  await top().locator('[data-sheet=right]').click(); await wait(700);
  const t1 = await S((st) => st.tasks.map((t) => ({ title: t.title, cat: st.cats.find((c) => c.id === t.catId)?.name })));
  assert(J(t1) === J([{ title: 'Ler Duna', cat: 'Livros' }]), 'tarefa salva na categoria criada');
  await capture('task');
  assert(await titleIs('Nova tarefa'), 'com categoria: Tarefa abre direto "Nova tarefa"');
  await closeTop();

  // ---------- dados realistas ----------
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.wipeAll(); });
  await page.clock.setSystemTime(new Date('2026-12-28T21:40:00-03:00')); // as notas ficam de ontem
  await page.evaluate(async () => {
    const s = await import('./js/store.js');
    const cn = await s.saveCat({ scope: 'note', name: 'Filosofia' });
    const cd = await s.saveCat({ scope: 'note', name: 'Diário' });
    await s.saveNote({ title: 'Camus', body: 'O mito de Sísifo: é preciso imaginar Sísifo feliz.', catId: cn.id });
    await s.saveNote({ title: 'Ideias para 2027', body: 'Aprender a velejar. Ir a Paraty.', catId: cd.id });
  });
  await page.clock.setSystemTime(new Date('2026-12-29T10:00:00-03:00'));
  await page.evaluate(async () => {
    const s = await import('./js/store.js'); const t = await import('./js/time.js');
    await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() - 3 * 86400e3 });
    const T = t.startOfDay(Date.now()); const at = (d, h, m = 0) => t.addDays(T, d) + (h * 60 + m) * 60000; const dk = (d) => t.dateKey(t.addDays(T, d));
    const zs = await s.saveRegion({ name: 'Zona Sul', kind: 'region' });
    const ft = await s.saveRegion({ name: 'Floresta da Tijuca', kind: 'region' });
    const lb = await s.saveRegion({ name: 'Leblon', kind: 'sub', regionIds: [zs.id] });
    const P = (o) => s.savePlace(o);
    const pq = await P({ name: 'Ilha de Paquetá', category: 'aventura', liked: true, isDate: true });
    const bar = await P({ name: 'Bar Astor', category: 'bares', favorite: true, liked: true, regionId: zs.id, subRegionId: lb.id });
    const mus = await P({ name: 'Museu do Amanhã', category: 'cultura', disliked: true });
    const pg = await P({ name: 'Pedra da Gávea', category: 'aventura', regionId: ft.id });
    const tm = await P({ name: 'Theatro Municipal', category: 'cultura' });
    const pl = await P({ name: 'Parque Lage', category: 'aventura', regionId: zs.id });
    await P({ name: 'Confeitaria Colombo', category: 'bares' });
    await P({ name: 'CCBB Rio', category: 'cultura' });
    await s.saveVisit({ placeId: pq.id, start: at(-34, 9), end: at(-34, 16) });
    await s.saveVisit({ placeId: bar.id, start: at(-2, 20), end: at(-2, 23) }); // domingo: fora desta semana
    await s.saveVisit({ placeId: bar.id, start: at(-1, 19), end: at(-1, 21, 30) }); // segunda: 2h30
    await s.saveVisit({ placeId: pl.id, start: at(0, 7), end: at(0, 9) }); // hoje: 2h
    await s.saveVisit({ placeId: pg.id, start: at(-9, 6), end: at(-9, 12) });
    await s.saveVisit({ placeId: mus.id, start: at(1, 14), end: at(1, 16) }); // amanhã: ainda não conta
    await s.saveEvent({ name: 'Show no Circo Voador', placeId: bar.id, start: at(2, 21), end: at(2, 23, 30) });
    await s.saveEvent({ name: 'Concerto de Natal', placeId: tm.id, start: at(-5, 20), end: at(-5, 22), category: 'cultura' });
    await s.saveEvent({ name: 'Feira de vinil', placeId: bar.id, start: null, end: null });
    await s.saveCommitment({ name: 'Dormir', kind: 'daily', slots: [{ id: 'a', startMin: 23 * 60 + 30, endMin: 7 * 60 }], startDate: dk(-20) });
    await s.saveCommitment({ name: 'Trabalho', kind: 'weekly', resumo: true, slots: [{ id: 'w', days: [1, 2, 3, 4, 5], startMin: 13 * 60, endMin: 18 * 60 }], startDate: dk(-20) });
    await s.saveCommitment({ name: 'Terapia', kind: 'weekly', slots: [{ id: 't', days: [2], startMin: 19 * 60, endMin: 20 * 60 }], startDate: dk(-20) });
    await s.saveItem({ title: 'Almoço com a Ana', start: at(0, 12), end: at(0, 13) });
    const cl = await s.saveCat({ scope: 'task', name: 'Livros' });
    const cc = await s.saveCat({ scope: 'task', name: 'Compras' });
    await s.saveTask({ title: 'Ler O Mestre e Margarida', catId: cl.id, due: dk(5) });
    await s.saveTask({ title: 'Óculos de grau', catId: cc.id, due: dk(1) });
    await s.saveTask({ title: 'Presente da mãe', catId: cc.id, due: dk(0) });
    await s.saveTask({ title: 'Ler Duna', catId: cl.id });
  });
  await page.reload({ waitUntil: 'networkidle' });
  await wait(800);

  // ---------- 3) Você: os números ----------
  console.log('Você');
  await page.click('.tabbar .tab[data-tab=you]'); await wait(500);
  const hub = page.locator('[data-view=you]');
  assert(J(await shown()) === J(['you']) && await page.locator('.tabbar .tab[data-tab=you].on').count() === 1, 'aba Você abre a tela Você (aba acesa)');
  const padB = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-view=you]')).paddingBottom));
  assert(padB >= bar.vh - bar.t + 60, `o fim da tela sobe acima da barra (${Math.round(padB)}px de folga)`);
  const search = hub.locator('header.vh button.icon-btn[data-act=search]');
  assert(await search.count() === 1 && await search.getAttribute('aria-label') === 'Buscar', 'busca no topo (lupa, "Buscar")');
  const txt = async (sel) => (await hub.locator(sel).innerText()).replace(/\s+/g, ' ').trim();
  let heroTxt = '';
  assert(await txt('.yh-glance') === '8 locais 6 visitas 2 notas', `em números: ${await txt('.yh-glance')}`);
  // o cartão usa o mesmo período com que a tela Resumo abre (últimos 7 dias): qua 23 → ter 29
  heroTxt = await txt('[data-you=summary] .yh-hero-v');
  assert(/^\S+ em \d+ programas? últimos 7 dias$/.test(heroTxt), `Resumo: ${heroTxt}`);
  const bars = await hub.locator('[data-you=summary] .yh-bar').evaluateAll((bs) => bs.map((b) => ({ d: b.querySelector('small').textContent, h: b.querySelector('i').style.height, today: b.classList.contains('today'), future: b.classList.contains('future') })));
  assert(J(bars.map((b) => b.d)) === J(['Q', 'Q', 'S', 'S', 'D', 'S', 'T']) && bars[6].today && bars.every((b) => !b.future) && bars.some((b) => b.h === '100%') && bars[4].h !== '0%' && bars[5].h !== '0%' && bars[6].h !== '0%',
    `barrinhas dos últimos 7 dias, hoje por último (${bars.map((b) => b.d + ':' + b.h).join(' ')})`);
  assert(await txt('[data-you=tasks] .yh-stats') === '4 pendentes' && await txt('[data-you=tasks] .yh-detail') === '1 vence hoje', 'To do: 4 pendentes · 1 vence hoje');
  assert(await txt('[data-you=notes] .yh-stats') === '2 notas' && await txt('[data-you=notes] .yh-detail') === 'última ontem', 'Notas: 2 notas · última ontem');
  assert(await txt('[data-you=history] .yh-stats') === '5 locais 1 evento' && await txt('[data-you=history] .yh-detail') === 'último: Parque Lage, hoje', 'Histórico: 5 locais · 1 evento · último: Parque Lage, hoje');
  assert(await txt('[data-you=commitments] .yh-stats') === '3 ativos' && await txt('[data-you=commitments] .yh-detail') === 'Trabalho hoje 13:00', 'Compromissos: 3 ativos · Trabalho hoje 13:00');
  assert(await txt('.yh-backup .yh-row-t') === 'Backup: há 3 dias' && await txt('[data-you=settings]') === 'Ajustes Layout, backup e notificações', 'Ajustes e "Backup: há 3 dias"');
  await shot('2-voce');
  // muda um dado: a tela acompanha
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.setTaskDone(s.state.tasks.find((t) => t.title === 'Presente da mãe').id, true); });
  await wait(300);
  assert(await txt('[data-you=tasks] .yh-stats') === '3 pendentes' && await txt('[data-you=tasks] .yh-detail') === '1 vence amanhã', 'feita uma tarefa: 3 pendentes · 1 vence amanhã (atualiza sozinho)');

  // ---------- cada cartão abre a tela certa, com "‹ Você" ----------
  console.log('Cartões de Você');
  // o número do cartão bate com a tela aberta (pelo texto dela; se o visual novo mudar o texto, pelos dados)
  const viewText = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? null, sel);
  const crossCheck = {
    tasks: async () => { const t = await viewText('[data-view=tasks] .vh-count'); return t != null ? t === '3 pendentes' : (await S((st) => st.tasks.filter((x) => !x.parentId && !x.done).length)) === 3; },
    commitments: async () => { const t = await viewText('[data-view=commitments] .vh-count'); return t != null ? t === '3 compromissos' : (await S((st) => st.commitments.filter((c) => !c.ended).length)) === 3; },
    history: async () => { const t = await page.evaluate(() => [...document.querySelectorAll('[data-view=history] .stats .stat b')].map((b) => b.textContent)); return t.length ? J(t) === J(['5', '1', '6']) : (await S((st) => [st.places.filter((p) => p.visited).length, st.history.filter((h) => h.kind === 'event').length])).join() === '5,1'; },
    notes: async () => { const n = await page.locator('[data-view=notes] .ncard').count(); return n ? n === 2 : (await S((st) => st.notes.length)) === 2; },
    summary: async () => {
      const k = (await viewText('[data-view=summary] .sm-total[data-kpi=programas]') || '').replace(/\s+/g, ' ').trim(); // "7h30 · 3 programas"
      return /Resumo/.test(await viewText('[data-view=summary] h1') || '') && !!k && heroTxt === `${k.replace(' · ', ' em ')} últimos 7 dias`;
    },
  };
  for (const id of ['summary', 'tasks', 'notes', 'history', 'commitments']) {
    await hub.locator(`[data-you=${id}]`).click(); await wait(550);
    const b = await backState();
    assert(J(await shown()) === J([id]) && !b.hidden && b.hubChild && b.youOn, `${id}: abre a tela, "‹ Você" à vista e a aba Você acesa`);
    assert(await crossCheck[id](), `${id}: o número do cartão bate com a tela`);
    if (id === 'tasks') {
      const back = await rect('.l3-back');
      const nav = await rect('[data-view=tasks] header.vh .l2-nav');
      const gear = await rect('[data-view=tasks] header.vh .l2-gear');
      const h1 = await rect('[data-view=tasks] header.vh h1');
      assert(back.l >= 0 && back.h >= 44 && nav && Math.abs(back.t - nav.t) <= 1 && back.b <= nav.b + 1 && !overlap(back, gear) && !overlap(back, h1),
        '"‹ Você" em cima à esquerda, na linha do ⚙ (como o voltar do iPhone), sem cobrir o título nem a lista');
      await shot('3-todo-voltar');
    }
    if (id === 'notes') await page.click('.tabbar .tab[data-tab=you]'); // volta pela aba
    else await page.click('.l3-back'); // volta pelo botão
    await wait(450);
    const a = await backState();
    assert(J(await shown()) === J(['you']) && a.hidden && !a.hubChild && a.youOn, `${id}: ${id === 'notes' ? 'a aba Você' : '"‹ Você"'} volta para Você (botão some)`);
  }
  await hub.locator('[data-you=settings]').click();
  assert(await titleIs('Ajustes'), 'Ajustes abre pela tela Você');
  await closeTop();
  // backup pela tela Você (no Chromium sai como download)
  const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
  await hub.locator('[data-you=backup]').click();
  const file = await dl;
  await wait(500);
  assert(file && /agentonator-backup-2026-12-29\.json/.test(file.suggestedFilename()), `"Fazer backup" exporta o arquivo (${file && file.suggestedFilename()})`);
  assert(await txt('.yh-backup .yh-row-t') === 'Backup: hoje', 'e a linha passa para "Backup: hoje"');

  // ---------- 4) o + (Adicionar) ----------
  console.log('+ (Adicionar)');
  await page.click('.tabbar .tab-capture'); await wait(600);
  assert(await titleIs('Adicionar') && await top().locator('.sheet.capture-sheet').count() === 1, 'o + abre "Adicionar"');
  const opts = await top().locator('.cap-tile .cap-l').allInnerTexts();
  assert(J(opts) === J(['Ir para…', 'Horário', 'Visita', 'Evento', 'Compromisso', 'Novo local', 'Tarefa', 'Nota', 'Áudio']), `as 9 opções: ${opts.join(', ')}`);
  const grid = await top().locator('.cap-tile').evaluateAll((ts) => ts.map((t) => { const r = t.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: r.width, h: r.height }; }));
  assert(new Set(grid.map((g) => g.x)).size === 3 && new Set(grid.map((g) => g.y)).size === 3 && grid.every((g) => g.w >= 90 && g.h >= 90), 'em grade de 3 colunas, blocos grandes');
  const sheetBox = await rect('#overlays .sheet-wrap.open .sheet');
  assert(sheetBox.t > 100, 'a folha tem só a altura das opções (não cobre a tela toda)');
  await shot('4-adicionar');
  await closeTop();
  assert(await openSheets() === 0, '"Fechar" fecha sem abrir nada');
  const expected = [
    ['goto', 'Ir para…'], ['item', 'Horário avulso'], ['visit', 'Escolher local'], ['event', 'Escolher evento'],
    ['commitment', 'Novo compromisso'], ['place', 'Novo local'], ['task', 'Nova tarefa'], ['note', 'Nova nota'], ['audio', 'Nota de áudio'],
  ];
  for (const [id, title] of expected) {
    await capture(id);
    assert(await titleIs(title), `${id} → "${title}"`);
    assert(await page.locator('#overlays .sheet-wrap.open .capture-sheet').count() === 0 && await openSheets() === 1, `${id}: a folha Adicionar fechou antes`);
    if (id === 'goto') assert(/^Hoje, 10:0\d/.test(await top().locator('.goto-when').innerText()), '"Ir para…" começa agora (hoje, 10h)');
    await closeTop();
    assert(await openSheets() === 0, `${id}: fechado, nada fica aberto`);
  }
  // "Ir para…" até o fim: tocar na região cria o horário avulso a partir de agora
  await capture('goto');
  await titleIs('Ir para…');
  await top().locator('[data-goto]', { hasText: 'Zona Sul' }).first().click(); await wait(700);
  const go = await S((st) => st.items.filter((i) => i.goto).map((i) => ({ title: i.title, start: new Date(i.start).toTimeString().slice(0, 5), min: Math.round((i.end - i.start) / 60000) })));
  assert(J(go) === J([{ title: 'Ir para Zona Sul', start: '10:00', min: 30 }]), `"Ir para Zona Sul" salvo às ${go[0]?.start} (30 min)`);
  assert(await openSheets() === 0, 'e a folha fecha');
  // nota de áudio
  await capture('audio');
  assert(await titleIs('Nota de áudio'), 'Áudio abre o gravador');
  await top().locator('.rec-btn').click(); await wait(1600);
  assert(/Gravando/.test(await top().locator('.rec-hint').innerText()), 'gravando');
  await top().locator('.rec-btn').click(); await wait(1000);
  await top().locator('[data-sheet=right]').click(); await wait(900);
  const an = await S((st) => st.notes.filter((n) => (n.audioIds || []).length).map((n) => ({ title: n.title, body: n.body, cat: n.catId, n: n.audioIds.length, dur: n.audioDurs[n.audioIds[0]] })));
  assert(an.length === 1 && an[0].n === 1 && an[0].dur > 1000 && an[0].title === '' && an[0].body === '' && an[0].cat === null, `nota de áudio salva em Notas (1 áudio de ${(an[0]?.dur / 1000).toFixed(1)} s, sem título)`);
  assert(!(await page.locator('#toast.show').count()), 'sem aviso de mudança (a pessoa pediu para não ter)');
  assert(await titleIs('Nota') && await top().locator('.aud').count() === 1, 'a nota nova abre na hora, com o áudio (dá para dar título ou só fechar)');
  await shot('5-audio-salvo');
  await closeTop();
  assert(await openSheets() === 0, 'fechar a nota não deixa nada aberto');
  assert(await txt('[data-you=notes] .yh-stats') === '3 notas' && await txt('.yh-glance') === '8 locais 6 visitas 3 notas', 'Você já conta a nota nova');
  // o + continua ali em qualquer aba
  for (const tab of ['today', 'agenda', 'explore']) {
    await page.click(`.tabbar .tab[data-tab=${tab}]`); await wait(400);
    await page.click('.tabbar .tab-capture'); await wait(500);
    assert(await titleIs('Adicionar'), `o + funciona em ${tab}`);
    await closeTop();
  }

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
