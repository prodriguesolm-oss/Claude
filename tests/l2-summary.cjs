// Layout 2 — Prático, frente D (Resumo), no iPhone emulado:
//  - cabeçalho de 2 linhas (~94 px no lugar de ~179): "Resumo" ⓘ … ⚙ | [7 dias] [30 dias] [Período] … "Total ⇅";
//  - "Total ⇅" passa por Total → Por dia → Por dia útil → Total;
//  - o intervalo ("23 – 29 dez · 4 dias úteis · vs 16 – 22 dez") desce para o corpo, acima de "Seu tempo", e rola junto;
//  - De/até só no "Período", abaixo da linha 2;
//  - comparação na própria linha ('▲ 7h', '▼ 30 min', '= igual'; some quando os dois períodos são zero), seguindo o modo;
//    total de Programas '8h30 · 3 programas › ▼ 1h30';
//  - tocar na linha continua abrindo os detalhes; ⓘ e ⚙ abrem o de sempre;
//  - 393, 375 e 320 pt sem nada cortado ou sobreposto; o ↶ desfaz uma mudança nos dados e o Resumo acompanha;
//  - o Layout 1 continua com o Resumo de sempre.
// Uso: python3 -m http.server 8765 (na raiz) e depois: node tests/l2-summary.cjs   (APP_URL e SHOTS_DIR opcionais)
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');

const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-l2-summary-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
const withLayout = (id) => { const u = new URL(APP_URL); u.searchParams.set('layout', id); return u.toString(); };
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }
const NOW = new Date('2026-12-29T10:00:00-03:00'); // terça; 7 dias = 23–29 dez (4 dias úteis: 25/12 é Natal), anterior = 16–22 dez
const WIDTHS = [[393, 659], [375, 647], [320, 548]];

// mesmos dados para os dois layouts (horas fáceis de conferir de cabeça)
async function seed() {
  const s = await import('./js/store.js'); const t = await import('./js/time.js');
  await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
  const T = t.startOfDay(Date.now());
  const at = (d, h, m = 0) => t.addDays(T, d) + (h * 60 + m) * 60000;
  const dk = (d) => t.dateKey(t.addDays(T, d));
  const trilha = await s.savePlace({ name: 'Trilha Pedra Bonita', category: 'aventura' });
  const paq = await s.savePlace({ name: 'Ilha de Paquetá', category: 'aventura' });
  const theatro = await s.savePlace({ name: 'Theatro Municipal', category: 'cultura' });
  const bar = await s.savePlace({ name: 'Bar Astor', category: 'bares' });
  const feira = await s.savePlace({ name: 'Feira da Glória' }); // sem classificação
  const museu = await s.savePlace({ name: 'Museu do Amanhã', category: 'cultura' });
  // período atual (23–29 dez)
  const v1 = await s.saveVisit({ placeId: trilha.id, start: at(-1, 7), end: at(-1, 10) }); // 3h (seg 28)
  await s.saveVisit({ placeId: paq.id, start: at(-2, 12, 30), end: at(-2, 16) }); // 3h30 (dom 27)
  await s.saveEvent({ placeId: theatro.id, name: 'Orquestra Sinfônica', start: at(-3, 19), end: at(-3, 21) }); // 2h (sáb 26)
  await s.saveVisit({ placeId: museu.id, start: at(-4, 14), end: at(-4, 15), status: 'missed' }); // não conta
  await s.saveVisit({ placeId: theatro.id, start: at(2, 19), end: at(2, 21) }); // futuro: não conta
  // período anterior (16–22 dez)
  await s.saveVisit({ placeId: trilha.id, start: at(-9, 7), end: at(-9, 10) }); // 3h (dom 20)
  await s.saveVisit({ placeId: bar.id, start: at(-8, 20), end: at(-8, 23) }); // 3h (seg 21)
  await s.saveEvent({ placeId: theatro.id, name: 'Balé', start: at(-11, 19), end: at(-11, 21) }); // 2h (sex 18)
  await s.saveVisit({ placeId: feira.id, start: at(-10, 9), end: at(-10, 11) }); // 2h, sem classificação (sáb 19)
  // compromissos: Trabalho e Dormir no resumo; Academia não
  await s.saveCommitment({ name: 'Trabalho', kind: 'weekly', resumo: true, slots: [{ id: 'w', days: [1, 2, 3, 4, 5], startMin: 13 * 60, endMin: 18 * 60 }], startDate: dk(-40) });
  await s.saveCommitment({ name: 'Dormir', kind: 'daily', resumo: true, slots: [{ id: 'n', startMin: 23 * 60, endMin: 6 * 60 + 30 }], startDate: dk(-40) });
  await s.saveCommitment({ name: 'Academia', kind: 'daily', slots: [{ id: 'd', startMin: 6 * 60 + 40, endMin: 7 * 60 + 40 }], startDate: dk(-40) });
  return v1.id;
}

async function openApp(browser, layout) {
  const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.clock.setFixedTime(NOW);
  await page.goto(withLayout(layout), { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const visitId = await page.evaluate(seed);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  return { ctx, page, errors, visitId };
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const { ctx, page, errors, visitId } = await openApp(browser, '2');
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = async (n) => { await wait(250); await page.screenshot({ path: path.join(SHOTS, `l2D-${n}.png`) }); };
  const V = '[data-view=summary]';
  const view = page.locator(V);
  const sheet = () => page.locator('.sheet-wrap.open').last();
  const closeSheet = async () => { await sheet().locator('[data-sheet=left]').click(); await wait(450); };
  const box = (sel) => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; });
  const txt = async (sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();
  const delta = async (id) => ((await view.locator(`[data-kpi="${id}"] .l2s-dl`).textContent()) || '').replace(/\s+/g, ' ').trim();
  const value = async (id) => (await view.locator(`[data-kpi="${id}"] .mrow-v`).innerText()).replace(/\s+/g, '');
  const mode = async () => (await page.locator(`${V} .l2s-mode`).innerText()).replace(/\s+/g, ' ').trim();
  // o que a linha deveria mostrar, calculado direto pela lógica (js/summary.js, testada à parte)
  const expected = (id, kind, md) => page.evaluate(async ({ id, kind, md }) => {
    const { state } = await import('./js/store.js'); const m = await import('./js/summary.js'); const t = await import('./js/time.js');
    const now = Date.now();
    const p = m.periodRange(kind, now);
    const prevTo = Math.min(p.prevTo, t.addDays(p.to, -Math.max(p.days, 1))); // o anterior vai até o mesmo dia e hora
    const keys = m.daysIn(p.prevFrom, prevTo);
    const prevP = { days: keys.length, bizDays: keys.filter(m.isBusinessDay).length };
    const cur = m.summarize(state, p.from, p.to, now); const prev = m.summarize(state, p.prevFrom, prevTo, now);
    const cats = m.CAT_IDS.concat('none').map((c) => `cat:${c}`);
    const pick = (r) => (id === 'programas' ? m.mergeAcc(cats.map((c) => r.get(c))) : r.get(id));
    const a = m.measure(pick(cur), p, md); const b = m.measure(pick(prev), prevP, md);
    let d = '';
    if (a != null && b != null && (a || b)) d = Math.abs(a - b) < 60000 ? '= igual' : `${a > b ? '▲' : '▼'} ${m.fmtHours(Math.abs(a - b))}`;
    return { v: m.fmtHours(a), d };
  }, { id, kind, md });
  const canUndo = () => page.evaluate(async () => (await import('./js/store.js')).canUndo());

  await page.setViewportSize({ width: 393, height: 659 }); await wait(200);
  await page.click('.tab[data-tab=summary]'); await wait(500);
  const undoBefore = await canUndo();

  // ---------- 1) cabeçalho de 2 linhas ----------
  console.log('Cabeçalho de 2 linhas (393 pt)');
  const head = await box(`${V} header.vh`);
  assert(head.h <= 100, `cabeçalho com ${Math.round(head.h)} px (no Layout 1 são ~179)`);
  assert(await txt(`${V} .l2s-top h1`) === 'Resumo', 'linha 1: título "Resumo"');
  const h1 = await box(`${V} .l2s-top h1`); const info = await box(`${V} .l2s-top [data-act=info]`); const gear = await box(`${V} .l2s-top [data-act=l2-settings]`);
  assert(info.l >= h1.r && info.l - h1.r < 12, 'ⓘ logo depois do título');
  assert(await page.locator(`${V} .l2s-top .l2-ic[data-act=l2-settings]`).count() === 1 && Math.abs(393 - gear.r - 16) <= 1, '⚙ (.l2-ic) no canto direito, a 16 px da borda — o mesmo canto das outras telas');
  assert(Math.round(gear.w) === 34 && Math.round(gear.h) === 34, '⚙ redondo de 34 px');
  const top = await box(`${V} .l2s-top`); const bar = await box(`${V} .l2s-bar`);
  assert(Math.round(top.h) === 44 && Math.round(bar.h) === 34, `linha 1 com 44 px e linha 2 com 34 px (${Math.round(top.h)} / ${Math.round(bar.h)})`);
  const chips = await page.locator(`${V} .l2s-bar [data-period]`).allInnerTexts();
  assert(JSON.stringify(chips) === JSON.stringify(['7 dias', '30 dias', 'Período']), 'linha 2: [7 dias] [30 dias] [Período]');
  assert(await mode() === 'Total', 'e, à direita, "Total ⇅"');
  const modeBox = await box(`${V} .l2s-mode`);
  assert(Math.abs(393 - modeBox.r - 16) <= 1 && await page.locator(`${V} .l2s-mode svg`).count() === 1, '"Total ⇅" encostado à direita, com o ícone ⇅');
  // toque de 44 px: o dedo acerta o botão um pouco fora do desenho, sem um invadir o outro
  const hit = await page.evaluate(() => {
    const at = (x, y) => document.elementFromPoint(x, y);
    const r = (s) => document.querySelector(`[data-view=summary] ${s}`).getBoundingClientRect();
    const g = r('[data-act=l2-settings]'); const m = r('[data-act=mode-next]'); const i = r('[data-act=info]');
    return {
      gear: !!at(g.left + g.width / 2, g.bottom + 4)?.closest('[data-act=l2-settings]') && !!at(g.left - 4, g.top + g.height / 2)?.closest('[data-act=l2-settings]'),
      mode: !!at(m.left + m.width / 2, m.bottom + 10)?.closest('[data-act=mode-next]') && !!at(m.right + 3, m.top + m.height / 2)?.closest('[data-act=mode-next]'),
      info: !!at(i.left + i.width / 2, i.top - 4)?.closest('[data-act=info]') && !!at(i.right + 4, i.top + i.height / 2)?.closest('[data-act=info]'),
      apart: !at(m.left + m.width / 2, m.top - 3)?.closest('[data-act=mode-next]'),
    };
  });
  assert(hit.gear && hit.mode && hit.info && hit.apart, `⚙, ⓘ e "Total ⇅" com área de toque de 44 px, sem se invadirem (${JSON.stringify(hit)})`);
  assert(await page.locator(`${V} header .sm-custom`).isHidden(), 'sem "Período", as datas De/até não aparecem');
  assert(await page.locator(`${V} header .seg, ${V} header .sm-cap, ${V} header .l2s-cap`).count() === 0, 'o seletor Total/Por dia/Por dia útil e o intervalo saíram do cabeçalho');
  // o intervalo, logo acima de "Seu tempo"
  const cap = await txt(`${V} .l2s-cap`);
  assert(cap === '23 – 29 dez · 4 dias úteis · vs 16 – 22 dez', `intervalo em letra pequena: "${cap}"`);
  const capB = await box(`${V} .l2s-cap`); const card = await box(`${V} .tbar-card`);
  assert(capB.t >= head.b && card.t - capB.b >= 0 && card.t - capB.b <= 10, 'o intervalo fica no corpo, logo acima de "Seu tempo"');
  assert(await page.locator(`${V} .l2s-cap`).evaluate((el) => parseFloat(getComputedStyle(el).fontSize)) <= 12, 'em letra pequena (12 px)');
  await shot('01-resumo-393');
  await page.evaluate((v) => document.querySelector(v).scrollTo(0, 200), V); await wait(250);
  const capS = await box(`${V} .l2s-cap`); const headS = await box(`${V} header.vh`);
  assert(capS.t < capB.t - 150 && Math.round(headS.t) === 0, 'rolando, o intervalo vai junto e o cabeçalho fica preso no topo');
  await shot('02-rolado-393');
  await page.evaluate((v) => document.querySelector(v).scrollTo(0, 0), V); await wait(200);

  // ---------- 2) comparação na própria linha ----------
  console.log('Comparação na própria linha (Total)');
  const exp7 = {
    'cat:aventura': ['6h30', '▲ 3h30'], 'cat:cultura': ['2h', '= igual'], 'cat:bares': ['0min', '▼ 3h'], 'cat:outros': ['0min', ''],
    'cat:none': ['0min', '▼ 2h'], 'grp:trabalho': ['20h', '= igual'], 'grp:dormir': ['51h30', '= igual'],
  };
  for (const [id, [v, d]] of Object.entries(exp7)) {
    assert(await value(id) === v && await delta(id) === d, `${id.replace(/^\w+:/, '')}: ${v}${d ? ` e "${d}"` : ', sem diferença (os dois períodos zerados)'}`);
  }
  assert(await view.locator('[data-kpi="grp:academia"]').count() === 0, 'compromisso sem "Incluir no resumo" continua fora');
  // o anterior vai até o mesmo dia e hora: às 10:00 de terça, o Trabalho de hoje (13–18h) ainda não aconteceu — e o da
  // terça anterior também não entra; assim a mesma rotina dá "= igual" (e não "▼ 5h" toda manhã)
  assert(await delta('grp:trabalho') === '= igual' && await delta('grp:dormir') === '= igual', 'a mesma rotina dá "= igual": o período anterior vai até o mesmo dia e hora (hoje ainda não acabou)');
  assert(await view.locator('[data-kpi="cat:none"] .mrow-l').innerText() === 'Sem classificação', '"Sem classificação" aparece porque o período anterior teve (e mostra a queda)');
  const prog = (await view.locator('.l2s-total').innerText()).replace(/\s+/g, ' ').trim();
  assert(prog === '8h30 · 3 programas ▼ 1h30' && await view.locator('.l2s-total > svg').count() === 1, `total de Programas: "8h30 · 3 programas › ▼ 1h30" (${prog})`);
  // a diferença: cinza, logo abaixo do valor, sem mudar a altura da linha, e as barras continuam comparáveis
  const dlColor = await view.locator('[data-kpi="cat:aventura"] .l2s-dl').evaluate((el) => getComputedStyle(el).color);
  const text2 = await page.evaluate(() => { const s = document.createElement('span'); s.style.color = 'var(--text2)'; document.body.append(s); const c = getComputedStyle(s).color; s.remove(); return c; });
  assert(dlColor === text2, `em cinza (${dlColor})`);
  const vB = await box(`${V} [data-kpi="cat:aventura"] .mrow-v`); const dB = await page.locator(`${V} [data-kpi="cat:aventura"] .l2s-dl`).evaluate((el) => { const rg = document.createRange(); rg.selectNodeContents(el); const r = rg.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
  assert(Math.abs(dB.r - vB.r) <= 1.5 && dB.t >= vB.b - 3, 'logo abaixo do valor, alinhada à direita com ele');
  const rowHs = await view.locator('.l2s-list .mrow').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  assert(rowHs.every((h) => h <= 60), `a linha não fica mais alta (${[...new Set(rowHs)].join(', ')} px)`);
  const barWs = await view.locator('.l2s-list').first().locator('.mbar').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  assert(new Set(barWs).size === 1, `as barras têm a mesma largura de referência em toda linha (${barWs[0]} px), então continuam comparáveis`);
  const aria = await view.locator('[data-kpi="cat:aventura"]').getAttribute('aria-label');
  assert(/3h30 a mais que no período anterior/.test(aria), `o leitor de tela também ouve a diferença ("${aria}")`);

  // ---------- 3) "Total ⇅" e a comparação seguindo o modo ----------
  console.log('"Total ⇅" e o modo');
  for (const [md, label] of [['day', 'Por dia'], ['biz', 'Por dia útil'], ['total', 'Total']]) {
    await view.locator('[data-act=mode-next]').tap(); await wait(250);
    assert(await mode() === label, `um toque: "${label} ⇅"`);
    for (const id of ['cat:aventura', 'cat:bares', 'cat:none', 'grp:trabalho', 'grp:dormir', 'programas']) {
      const e = await expected(id, '7d', md);
      const ui = id === 'programas' ? (await view.locator('.l2s-total .l2s-tv').innerText()).replace(/\s+/g, '').replace(/\/.*/, '') : (await value(id)).replace(/\/.*/, '');
      const uiD = id === 'programas' ? ((await view.locator('.l2s-total .l2s-tdl').textContent()) || '').trim() : await delta(id);
      assert(ui === e.v.replace(/\s+/g, '') && uiD === e.d, `  ${label}, ${id.replace(/^\w+:/, '')}: ${e.v}${e.d ? ` · ${e.d}` : ''}`);
    }
    if (md !== 'total') assert(await view.locator('.l2s-total .l2s-cnt').count() === 0, '  nos modos por dia, o total de Programas fica sem a contagem do período');
    await shot(`03-modo-${md}-393`);
  }
  assert(await page.evaluate(() => document.querySelector('[data-view=summary] .l2s-total .l2s-cnt') !== null), 'de volta ao Total, com a contagem');

  // ---------- 4) tocar na linha abre os detalhes; ⓘ; ⚙ ----------
  console.log('Detalhes, ⓘ e ⚙');
  await view.locator('[data-kpi="cat:aventura"]').click(); await wait(700);
  assert(/Aventura · últimos 7 dias/.test(await sheet().locator('.sheet-title').innerText()), 'tocar na linha continua abrindo os detalhes');
  assert(/▲ 3h30 vs 7 dias antes/.test(await sheet().locator('.dt-delta').innerText()) && await sheet().locator('.colchart').count() === 1, 'com a mesma comparação da linha, o gráfico e a lista');
  await shot('04-detalhe');
  await closeSheet();
  await view.locator('.l2s-total').click(); await wait(700);
  assert(/Programas/.test(await sheet().locator('.sheet-title').innerText()) && /▼ 1h30 vs 7 dias antes/.test(await sheet().locator('.dt-delta').innerText()), 'o total de Programas abre os detalhes (▼ 1h30, como na linha)');
  await closeSheet();
  await view.locator('[data-act=info]').click(); await wait(600);
  const help = await sheet().innerText();
  assert(/Como é calculado/.test(help) && /▲ ▼ em cada linha/.test(help) && /Total ⇅/.test(help) && /dias úteis/.test(help) && /até o mesmo dia e hora/.test(help), 'ⓘ explica a conta, o "Total ⇅" e o ▲ ▼ (até o mesmo dia e hora)');
  const tt = await sheet().locator('.sheet-title').evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  assert(tt, 'o título da explicação cabe inteiro');
  await shot('05-info');
  await closeSheet();
  await view.locator('[data-act=l2-settings]').click(); await wait(700);
  assert(/Ajustes/.test(await sheet().locator('.sheet-title').innerText()), '⚙ abre os Ajustes de sempre');
  await shot('06-ajustes');
  await closeSheet();

  // ---------- 5) Período: De/até abaixo da linha 2 ----------
  console.log('Período');
  await view.locator('[data-period=custom]').click(); await wait(300);
  const custom = await box(`${V} header .sm-custom`); const bar2 = await box(`${V} .l2s-bar`);
  assert(await page.locator(`${V} header .sm-custom`).isVisible() && custom.t >= bar2.b - 1, '"Período": as datas De/até aparecem logo abaixo da linha 2');
  const k2 = await page.evaluate(async () => { const t = await import('./js/time.js'); return t.dateKey(t.addDays(Date.now(), -2)); });
  await view.locator('.sm-custom input[name=from]').fill(k2);
  await view.locator('.sm-custom input[name=to]').fill(k2); await wait(300);
  assert(await value('cat:aventura') === '3h30' && await delta('cat:aventura') === '▲ 3h30', 'só anteontem: Aventura 3h30, comparada ao dia anterior (zero)');
  assert(await txt(`${V} .l2s-cap`) === '27 dez · 1 dia · 0 dias úteis · vs 26 dez', `no "Período", o intervalo diz também quantos dias (${await txt(`${V} .l2s-cap`)})`);
  await shot('07-periodo-393');
  await view.locator('[data-period="7d"]').click(); await wait(300);
  assert(await page.locator(`${V} header .sm-custom`).isHidden(), 'de volta a 7 dias, as datas somem');

  // ---------- 6) 375 e 320 pt: nada cortado nem sobreposto ----------
  for (const [w, h] of WIDTHS) {
    console.log(`Tela de ${w} pt`);
    await page.setViewportSize({ width: w, height: h }); await wait(300);
    for (const pr of ['7d', '30d', 'custom']) {
      await view.locator(`[data-period="${pr}"]`).tap(); await wait(200);
      for (const md of ['total', 'day', 'biz']) {
        while ((await view.locator('.l2s-mode').getAttribute('aria-label')).indexOf(`Valores: ${{ total: 'Total', day: 'Por dia', biz: 'Por dia útil' }[md]}.`) !== 0) { await view.locator('[data-act=mode-next]').tap(); await wait(120); }
        const bad = await page.evaluate(({ W }) => {
          const out = [];
          const q = (s) => [...document.querySelectorAll(`[data-view=summary] ${s}`)].filter((e) => e.getClientRects().length);
          const R = (e) => e.getBoundingClientRect();
          const cut = (e) => e.scrollWidth > e.clientWidth + 1;
          for (const e of q('header .l2s-top > *, header .l2s-bar [data-period], header .l2s-mode, header .sm-custom label')) { const r = R(e); if (r.left < -0.5 || r.right > W + 0.5) out.push(`fora da tela: ${e.className || e.tagName} (${Math.round(r.left)}–${Math.round(r.right)})`); }
          for (const e of q('header h1, header [data-period], .mrow-l, .sec-h > span, .card-h b, .card-h span')) if (cut(e)) out.push(`cortado: "${e.textContent.trim()}"`);
          // "Total ⇅" (o ::after de 44 px de toque passa da borda de propósito): o rótulo visível e o ⇅ cabem no botão
          for (const b of q('header .l2s-mode')) for (const k of b.querySelectorAll('span, svg')) { if (!k.getClientRects().length) continue; const r = R(k); const o = R(b); if (r.left < o.left - 0.5 || r.right > o.right + 0.5) out.push(`cortado no botão: "${k.textContent}"`); }
          const ch = q('header [data-period]'); const m = q('header .l2s-mode')[0];
          for (let i = 1; i < ch.length; i++) if (R(ch[i]).left < R(ch[i - 1]).right) out.push('chips sobrepostos');
          if (ch.length && m && R(ch[ch.length - 1]).right > R(m).left - 4) out.push(`"Período" encosta em "${m.textContent.trim()}"`);
          const info = q('header [data-act=info]')[0]; const gear = q('header [data-act=l2-settings]')[0]; const h1 = q('header h1')[0];
          if (R(info).left < R(h1).right || R(gear).left < R(info).right) out.push('linha 1 sobreposta');
          for (const sec of q('.l2s-sec')) { const a = sec.firstElementChild; const b = sec.querySelector('.l2s-total'); if (R(a).right > R(b).left - 4) out.push('"PROGRAMAS" encosta no total'); if (R(b).right > R(sec).right + 0.5) out.push('total de Programas sai da linha'); }
          for (const row of q('.l2s-list .mrow')) {
            const l = row.querySelector('.mrow-l'); const v = row.querySelector('.mrow-v'); const go = row.querySelector('.mrow-go'); const dl = row.querySelector('.l2s-dl'); const bar = row.querySelector('.mbar');
            if (R(l).right > R(v).left - 2 || R(v).right > R(go).left + 0.5) out.push(`linha sobreposta: ${l.textContent}`);
            if (dl.textContent.trim()) { const rg = document.createRange(); rg.selectNodeContents(dl); const t = rg.getBoundingClientRect(); if (t.left < R(bar).right || t.right > R(row).right) out.push(`diferença fora do lugar: ${l.textContent}`); }
          }
          for (const s of q('.l2s-cap > span')) if (s.getClientRects().length > 1) out.push(`o intervalo quebrou no meio de "${s.textContent}"`);
          return out;
        }, { W: w });
        assert(!bad.length, `  ${pr} · ${md}: nada cortado nem sobreposto${bad.length ? ` — ${bad.join('; ')}` : ''}`);
        if (pr === '7d' || (pr === 'custom' && md === 'total')) await shot(`08-${w}-${pr}-${md}`);
      }
    }
    const head2 = await box(`${V} header.vh`);
    if (w < 390) assert(await mode() !== 'Por dia útil', `  "Por dia útil ⇅" vira "${await mode()} ⇅" para caber`);
    await view.locator('[data-period="7d"]').click(); await wait(200);
    while (await mode() !== 'Total') { await view.locator('[data-act=mode-next]').tap(); await wait(120); }
    assert((await box(`${V} header.vh`)).h <= 100 && head2.h > 100, `  cabeçalho com ${Math.round((await box(`${V} header.vh`)).h)} px (com De/até: ${Math.round(head2.h)} px)`);
    for (const id of ['cat:bares', 'cat:none']) {
      const full = await view.locator(`[data-kpi="${id}"] .mrow-l`).evaluate((el) => el.scrollWidth <= el.clientWidth);
      assert(full, `  "${await view.locator(`[data-kpi="${id}"] .mrow-l`).innerText()}" inteiro`);
    }
  }
  await page.setViewportSize({ width: 393, height: 659 }); await wait(300);

  // ---------- 7) o Resumo não grava nada; o ↶ desfaz uma mudança e o Resumo acompanha ----------
  console.log('↶ (desfazer)');
  assert(await canUndo() === undoBefore, 'usar o Resumo (períodos, modos, detalhes, ⓘ, ⚙) não muda nenhum dado — nada a desfazer');
  await page.evaluate(async (id) => {
    const s = await import('./js/store.js'); const sc = await import('./js/schedule.js');
    s.newUndoStep();
    await s.setOccStatus(sc.occByKey(s.state, `visit:${id}`, Date.now()), 'missed'); // a trilha de ontem "não aconteceu"
  }, visitId); await wait(400);
  assert(await value('cat:aventura') === '3h30' && await delta('cat:aventura') === '▲ 30 min', 'a trilha de ontem vira "não aconteceu": Aventura 3h30, ▲ 30 min (na hora, sem aviso)');
  assert(await page.locator('#toast.show, .toast.show').count() === 0, 'sem aviso de mudança');
  await page.click('.tab[data-tab=agenda]'); await wait(500);
  await page.locator('[data-view=agenda] .ag-undo [data-act=undo]').click(); await wait(500);
  await page.click('.tab[data-tab=summary]'); await wait(500);
  assert(await value('cat:aventura') === '6h30' && await delta('cat:aventura') === '▲ 3h30', 'o ↶ da Agenda desfaz: de volta a 6h30, ▲ 3h30');

  // ---------- 8) Reduzir movimento: nada novo anima ----------
  await page.emulateMedia({ reducedMotion: 'reduce' }); await wait(100);
  const anim = await page.evaluate(() => [...document.querySelectorAll('[data-view=summary] .l2s-mode, [data-view=summary] .l2s-dl, [data-view=summary] .l2s-cap, [data-view=summary] .l2s-tdl')]
    .filter((e) => { const s = getComputedStyle(e); return (s.animationName !== 'none' && parseFloat(s.animationDuration) > 0.001) || parseFloat(s.transitionDuration) > 0.001; }).length);
  assert(anim === 0, 'com "Reduzir movimento", as peças novas não animam');

  console.log('ERROS DE CONSOLE (Layout 2):', errors.length ? errors.join('\n') : 'nenhum');
  await ctx.close();
  if (errors.length) throw new Error('erros de console no Layout 2');

  // ---------- 9) Layout 1: o Resumo de sempre ----------
  console.log('Layout 1');
  const l1 = await openApp(browser, '1');
  await l1.page.click('.tab[data-tab=summary]'); await l1.page.waitForTimeout(500);
  const s1 = await l1.page.evaluate(() => {
    const v = document.querySelector('[data-view=summary]');
    return { layout: document.documentElement.dataset.layout, l2: v.querySelectorAll('[class*="l2s-"], [data-act=l2-settings], [data-act=mode-next]').length, seg: !!v.querySelector('header .seg.sm-mode'), cap: !!v.querySelector('header .sm-cap'), dl: v.querySelectorAll('.l2s-dl').length, h: Math.round(v.querySelector('header.vh').getBoundingClientRect().height) };
  });
  assert(s1.layout === '1' && !s1.l2 && s1.seg && s1.cap && !s1.dl && s1.h > 150, `Layout 1: o Resumo de sempre (Total | Por dia | Por dia útil e o intervalo no cabeçalho de ${s1.h} px; sem ⚙ nem ▲ ▼)`);
  await l1.page.screenshot({ path: path.join(SHOTS, 'l2D-09-layout1.png') });
  console.log('ERROS DE CONSOLE (Layout 1):', l1.errors.length ? l1.errors.join('\n') : 'nenhum');
  await l1.ctx.close();
  await browser.close();
  console.log('\nCapturas em:', SHOTS);
  if (l1.errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
