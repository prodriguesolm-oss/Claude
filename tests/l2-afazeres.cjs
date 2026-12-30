// Layout 2 — Prático: Afazeres e a lista que volta para perto de agora (correções da revisão independente).
// iPhone emulado, relógio fixo em ter 29/12/2026 12:20:
//  - dois toques rápidos no ○ valem um, mesmo quando a linha tocada some (filtro "Pendentes") ou as linhas sobem
//    (a outra opção do Plano B sai); o toque que cai na linha que subiu também não abre a ficha;
//  - tocar de novo no ✓ desfaz tudo o que o ○ fez (o local volta a "não visitado", a outra opção do Plano B volta);
//    se outra coisa mudou no meio, só volta a "planejado", como antes; depois do horário, não desfaz;
//  - a cada minuto: o que acabou de começar ganha "Agora · faltam" mesmo logo depois de uma mudança nos dados;
//  - buscar, filtrar, o "filtro de antes", Cancelar, ✕ e Limpar: o resultado aparece perto de hoje (nas duas
//    ordens), a contagem ("5 itens") fica à vista, e sem busca nem filtro a lista volta para "Hoje"; nas outras
//    listas, o começo do resultado fica logo abaixo do cabeçalho;
//  - 320 pt: o "filtro de antes" termina em "…" dentro da linha;
//  - nada disso no Layout 1; nenhum aviso (toast) de mudança.
// Uso: python3 -m http.server 8882 (na raiz do projeto) e depois: APP_URL=http://localhost:8882/ node tests/l2-afazeres.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');

const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-l2-afazeres-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
const NOW = '2026-12-29T12:20:00-03:00'; // terça-feira
const SIZES = { 393: 852, 375: 667, 320: 568 };
const SOFT = !!process.env.SOFT; // SOFT=1: mostra todas as falhas em vez de parar na primeira
const fails = [];
function assert(c, m) {
  if (c) { console.log('  ✓', m); return true; }
  if (!SOFT) throw new Error('ASSERT: ' + m);
  fails.push(m); console.log('  ✗', m); return false;
}

// ---------- dados ----------
async function seedPendentes() { // três horários hoje
  const s = await import('./js/store.js'); const t = await import('./js/time.js');
  const T = t.startOfDay(Date.now()); const at = (h, m = 0) => T + (h * 60 + m) * 60000;
  await s.saveItem({ title: 'Dentista', start: at(16), end: at(17) });
  await s.saveItem({ title: 'Jantar', start: at(20), end: at(21) });
  await s.saveItem({ title: 'Cinema', start: at(21, 30), end: at(23) });
}
async function seedPlanoB() { // Plano B (Praia ou Museu) e, depois, o jantar
  const s = await import('./js/store.js'); const t = await import('./js/time.js'); const sch = await import('./js/schedule.js');
  const T = t.startOfDay(Date.now()); const at = (h, m = 0) => T + (h * 60 + m) * 60000;
  const a = await s.saveItem({ title: 'Praia', start: at(15), end: at(17) });
  const b = await s.saveItem({ title: 'Museu', start: at(15), end: at(17) });
  await s.linkOption(sch.occByKey(s.state, `item:${a.id}`), `item:${b.id}`);
  await s.saveItem({ title: 'Jantar com os pais', start: at(20), end: at(22) });
}
async function seedDesfaz() { // visita a um local nunca visitado, Plano B e um lanche que acaba às 12:50
  const s = await import('./js/store.js'); const t = await import('./js/time.js'); const sch = await import('./js/schedule.js');
  const T = t.startOfDay(Date.now()); const at = (h, m = 0) => T + (h * 60 + m) * 60000;
  const pl = await s.savePlace({ name: 'Pedra da Gávea', category: 'aventura' });
  await s.saveVisit({ placeId: pl.id, start: at(15), end: at(18) });
  const a = await s.saveItem({ title: 'Praia', start: at(19), end: at(20) });
  const b = await s.saveItem({ title: 'Museu', start: at(19), end: at(20) });
  await s.linkOption(sch.occByKey(s.state, `item:${a.id}`), `item:${b.id}`);
  await s.saveItem({ title: 'Lanche', start: at(12, 30), end: at(12, 50) });
}
async function seedMinuto() { // Café começa às 12:30, no meio do almoço
  const s = await import('./js/store.js'); const t = await import('./js/time.js');
  const T = t.startOfDay(Date.now()); const at = (h, m = 0) => T + (h * 60 + m) * 60000;
  await s.saveItem({ title: 'Almoço', start: at(12), end: at(12, 40) });
  await s.saveItem({ title: 'Café', start: at(12, 30), end: at(13) });
  await s.saveItem({ title: 'Reunião', start: at(13), end: at(14) });
  await s.saveItem({ title: 'Academia', start: at(18), end: at(19) });
}
// o dia a dia: compromissos diários desde outubro (a lista de Afazeres abre bem longe do começo), visitas, eventos
async function seedLista() {
  const s = await import('./js/store.js');
  const D = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
  const zs = await s.saveRegion({ name: 'Zona Sul', kind: 'region' });
  const A = await s.savePlace({ name: 'Pedra da Gávea', category: 'aventura', isDate: true });
  const C = await s.savePlace({ name: 'Museu do Amanhã', category: 'cultura' });
  const B = await s.savePlace({ name: 'Bar Astor', category: 'bares', favorite: true, liked: true, regionId: zs.id });
  const O = await s.savePlace({ name: 'Feira da Glória', category: 'outros' });
  await s.savePlace({ name: 'Arpoador', category: 'aventura', liked: true, regionId: zs.id });
  await s.savePlace({ name: 'Confeitaria Colombo', category: 'bares', liked: true });
  const V = (placeId, a, b) => s.saveVisit({ placeId, start: a, end: b });
  await V(A.id, D(2026, 12, 23, 7), D(2026, 12, 23, 12));
  await V(B.id, D(2026, 12, 27, 20), D(2026, 12, 27, 23));
  await V(B.id, D(2026, 12, 29, 10), D(2026, 12, 29, 12)); // hoje, já foi
  await V(O.id, D(2026, 12, 28, 22), D(2026, 12, 29, 1));
  await V(A.id, D(2026, 12, 29, 15), D(2026, 12, 29, 18)); // hoje, ainda vai
  await V(A.id, D(2026, 12, 17, 8), D(2026, 12, 17, 10, 30));
  await V(B.id, D(2026, 12, 20, 21), D(2026, 12, 20, 23, 30));
  await V(B.id, D(2026, 12, 22, 11), D(2026, 12, 22, 13));
  await V(B.id, D(2026, 12, 15, 23), D(2026, 12, 16, 1));
  await V(C.id, D(2026, 12, 18, 14), D(2026, 12, 18, 16));
  await V(C.id, D(2026, 11, 25, 9), D(2026, 11, 25, 16));
  await V(C.id, D(2026, 12, 3, 14), D(2026, 12, 3, 17));
  await s.saveEvent({ name: 'Peça: O Avarento', placeId: C.id, start: D(2027, 1, 2, 20), end: D(2027, 1, 2, 22) });
  await s.saveCommitment({ name: 'Dormir', kind: 'daily', slots: [{ id: 'a', startMin: 23 * 60 + 30, endMin: 7 * 60 }], startDate: '2026-10-01' });
  await s.saveCommitment({ name: 'Trabalho', kind: 'weekly', slots: [{ id: 'w', days: [1, 2, 3, 4, 5], startMin: 13 * 60, endMin: 14 * 60 + 30 }], startDate: '2026-10-01' });
  await s.saveCommitment({ name: 'Academia', kind: 'weekly', slots: [{ id: 'g', days: [1, 3, 5], startMin: 7 * 60, endMin: 8 * 60 }], startDate: '2026-10-01' });
  await s.saveItem({ title: 'Almoço com a Ana', start: D(2026, 12, 29, 12), end: D(2026, 12, 29, 13) });
  await s.saveItem({ title: 'Mercado', start: D(2026, 12, 26, 18), end: D(2026, 12, 26, 18, 45) });
}
async function seedMuitosLocais() { // Explorar com 30 locais: a lista filtrada ainda é maior que a tela
  const s = await import('./js/store.js');
  for (let i = 1; i <= 30; i++) await s.savePlace({ name: `Local ${String(i).padStart(2, '0')}`, category: i % 2 ? 'aventura' : 'cultura' });
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  let shotN = 0;
  const opened = new Set();
  // cada parte é independente: com SOFT=1, um erro nela vira uma falha e as outras partes continuam
  async function part(fn) {
    try { await fn(); } catch (e) {
      if (!SOFT) throw e;
      const m = String(e.message).split('\n')[0];
      fails.push(m); console.log('  ✗', m);
    } finally {
      for (const c of [...opened]) await c.close().catch(() => {});
      opened.clear();
    }
  }

  async function open(width, { layout = '2', data = null, time = NOW } = {}) {
    const ctx = await browser.newContext({
      ...devices['iPhone 15'], viewport: { width, height: SIZES[width] }, deviceScaleFactor: 1,
      locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block',
    });
    opened.add(ctx);
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${width}/L${layout}] ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`[${width}/L${layout}] pageerror: ${e.message}`));
    await page.clock.install({ time: new Date(time) });
    const u = new URL(APP_URL);
    u.searchParams.set('layout', layout);
    await page.goto(u.toString(), { waitUntil: 'networkidle' });
    // o relógio falso anda em passos pequenos, deixando o banco (IndexedDB) terminar cada gravação no tempo real
    const wait = async (ms) => {
      for (let left = ms; left > 0; left -= 50) {
        await page.waitForTimeout(12);
        await page.clock.runFor(Math.min(50, left)).catch(() => {});
      }
      await page.waitForTimeout(60);
    };
    await wait(500);
    await page.evaluate(async () => { const s = await import('./js/store.js'); await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() }); });
    if (data) await page.evaluate(data);
    await page.reload({ waitUntil: 'networkidle' });
    await wait(900);
    const api = {
      ctx, page, wait,
      shot: async (name) => { await wait(300); const f = path.join(SHOTS, `${String(++shotN).padStart(2, '0')}-${width}-${name}.png`); await page.screenshot({ path: f }); return f; },
      sheet: () => page.locator('#overlays .sheet-wrap.open'),
      S: (fn, arg) => page.evaluate(async ([src, a]) => { const st = await import('./js/store.js'); const sch = await import('./js/schedule.js'); const tm = await import('./js/time.js'); return (0, eval)(src)(st, sch, tm, a); }, [fn.toString(), arg]),
      toastShown: () => page.evaluate(() => !!document.querySelector('#toast.show')),
    };
    // ocorrências de hoje: título -> status
    api.today = () => api.S((st, sch, tm) => {
      const d0 = tm.startOfDay(Date.now()); const out = {};
      for (const o of sch.expand(st.state, d0, tm.addDays(d0, 1))) out[o.title + (o.opt && o.opt.of > 1 ? ` [${o.opt.letter}]` : '')] = o.status;
      return out;
    });
    api.toTodos = async () => { await page.locator('.ag-head [data-mode=todos]').click(); await wait(800); };
    api.row = (title) => page.locator('.ag-todos .occ-row', { has: page.locator('.row-title', { hasText: new RegExp(`^[AB]?${title}$`) }) }).first();
    api.center = (loc) => loc.evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    // menu de um filtro de Afazeres: abre, marca a opção e fecha no "Pronto"
    api.facet = async (scope, id, label) => {
      await page.locator(`${scope} [data-fdrop=${id}]`).click(); await wait(250);
      await page.locator(`${scope} .fmenu .fopt`, { hasText: label }).first().click(); await wait(350);
      await page.locator(`${scope} .fmenu [data-fclose]`).click(); await wait(300);
    };
    return api;
  }

  // ---------- 1) dois toques rápidos no ○ valem um ----------
  console.log('Dois toques rápidos no ○ (a linha some ou as linhas sobem)');
  for (const W of [393, 320]) {
    await part(async () => {
      // a) filtro "Pendentes": a linha tocada some e o ○ do Jantar fica embaixo do dedo
      let A = await open(W, { data: seedPendentes });
      await A.toTodos();
      await A.facet('.ag-todos', 'status', 'Pendentes');
      let c = await A.center(A.row('Dentista').locator('[data-l2-ck]'));
      await A.page.touchscreen.tap(c.x, c.y);
      await A.page.waitForTimeout(220);
      const under = await A.page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.occ-row')?.querySelector('.row-title')?.textContent.trim(), [c.x, c.y]);
      await A.page.touchscreen.tap(c.x, c.y);
      await A.wait(1200);
      let o = await A.today();
      assert(under === 'Jantar' && o.Dentista === 'done' && o.Jantar === 'planned' && o.Cinema === 'planned', `${W} pt, "Pendentes": o 2º toque (que caiu no ○ do Jantar) não vale — só o Dentista fica feito`);
      // o toque que cai na linha que subiu (o Cinema, no lugar do Jantar) também não abre a ficha
      await A.wait(400);
      const jt = await A.center(A.row('Jantar').locator('.row-title'));
      c = await A.center(A.row('Jantar').locator('[data-l2-ck]'));
      await A.page.touchscreen.tap(c.x, c.y); // ○ do Jantar: some da lista
      await A.page.waitForTimeout(200);
      const under2 = await A.page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.occ-row')?.querySelector('.row-title')?.textContent.trim(), [jt.x, jt.y]);
      await A.page.touchscreen.tap(jt.x, jt.y); // logo depois, no título da linha que subiu
      await A.wait(900);
      o = await A.today();
      assert(under2 === 'Cinema' && o.Jantar === 'done' && o.Cinema === 'planned' && await A.sheet().count() === 0, `${W} pt: logo depois de um ○, o toque na linha que subiu não abre a ficha dela`);
      await A.row('Cinema').locator('.row-title').click(); await A.wait(800);
      assert(await A.sheet().count() === 1 && /Cinema/.test(await A.sheet().innerText()), `${W} pt: passado o instante, tocar na linha abre a ficha, como sempre`);
      assert(!(await A.toastShown()), '(nenhum aviso de mudança)');
      await A.ctx.close();
      // b) Plano B: "Fiz esta opção" no Museu tira a Praia e as linhas sobem
      A = await open(W, { data: seedPlanoB });
      await A.toTodos();
      c = await A.center(A.row('Museu').locator('[data-l2-ck]'));
      await A.page.touchscreen.tap(c.x, c.y);
      await A.page.waitForTimeout(220);
      await A.page.touchscreen.tap(c.x, c.y);
      await A.wait(1200);
      o = await A.today();
      assert(o.Museu === 'done' && !o['Praia [A]'] && !o.Praia && o['Jantar com os pais'] === 'planned', `${W} pt, Plano B: só o Museu fica feito (o Jantar com os pais, que subiu para o lugar, não)`);
      await A.ctx.close();
      // b2) outras linhas, de propósito e rápido: cada ○ vale (marcar várias seguidas), e abrir outra linha também
      A = await open(W, { data: seedPendentes });
      await A.toTodos();
      const cks = [];
      for (const n of ['Dentista', 'Jantar', 'Cinema']) cks.push(await A.center(A.row(n).locator('[data-l2-ck]')));
      for (let i = 0; i < cks.length; i++) { await A.page.touchscreen.tap(cks[i].x, cks[i].y); if (i < cks.length - 1) await A.page.waitForTimeout(380); }
      await A.wait(1000);
      o = await A.today();
      assert(o.Dentista === 'done' && o.Jantar === 'done' && o.Cinema === 'done', `${W} pt: ○ em três linhas, uma a cada 380 ms: as três ficam feitas ${JSON.stringify(o)}`);
      await A.ctx.close();
      A = await open(W, { data: seedPendentes });
      await A.toTodos();
      c = await A.center(A.row('Dentista').locator('[data-l2-ck]'));
      const ct = await A.center(A.row('Cinema').locator('.row-title'));
      await A.page.touchscreen.tap(c.x, c.y);
      await A.page.waitForTimeout(250);
      await A.page.touchscreen.tap(ct.x, ct.y);
      await A.wait(900);
      assert(await A.sheet().count() === 1 && /Cinema/.test(await A.sheet().innerText()) && (await A.today()).Dentista === 'done', `${W} pt: logo depois de um ○, tocar noutra linha abre a ficha dela`);
      await A.ctx.close();
      // c) rajada: o dedo bate 4 vezes (200 ms) ou 3 vezes devagar (350 ms) — cada toque ignorado estica a espera
      for (const [n, gap] of [[4, 200], [5, 150], [3, 350]]) {
        A = await open(W, { data: seedPendentes });
        await A.toTodos();
        await A.facet('.ag-todos', 'status', 'Pendentes');
        c = await A.center(A.row('Dentista').locator('[data-l2-ck]'));
        for (let i = 0; i < n; i++) { await A.page.touchscreen.tap(c.x, c.y); if (i < n - 1) await A.page.waitForTimeout(gap); }
        await A.wait(1200);
        o = await A.today();
        assert(o.Dentista === 'done' && o.Jantar === 'planned' && o.Cinema === 'planned' && await A.sheet().count() === 0, `${W} pt, ${n} toques a cada ${gap} ms: só o Dentista fica feito ${JSON.stringify(o)}`);
        // passada a espera, outro ○ vale normalmente
        c = await A.center(A.row('Jantar').locator('[data-l2-ck]'));
        await A.page.touchscreen.tap(c.x, c.y); await A.wait(900);
        o = await A.today();
        assert(o.Jantar === 'done' && o.Cinema === 'planned', '… e, passada a espera, o ○ do Jantar vale');
        await A.ctx.close();
      }
    });
  }

  // ---------- 2) tocar de novo no ✓ desfaz o passo inteiro ----------
  console.log('Tocar de novo no ✓ desfaz tudo o que o ○ fez');
  await part(async () => {
    const A = await open(393, { data: seedDesfaz });
    const place = () => A.S((st) => { const p = st.state.places.find((x) => x.name === 'Pedra da Gávea'); return { visited: !!p.visited, via: p.visitedVia || null, hist: st.state.history.length }; });
    await A.toTodos();
    await A.row('Pedra da Gávea').locator('[data-l2-ck]').click(); await A.wait(900);
    let p = await place();
    assert((await A.today())['Pedra da Gávea'] === 'done' && p.visited && p.hist === 1, '○ na visita: feita, o local fica "visitado" e entra no Histórico');
    await A.row('Pedra da Gávea').locator('[data-l2-ck]').click(); await A.wait(900);
    p = await place();
    assert((await A.today())['Pedra da Gávea'] === 'planned' && !p.visited && p.via === null && p.hist === 0, '✓ de novo: a visita volta a planejada e o local volta a "não visitado" (sai do Histórico)');
    await A.row('Praia').locator('[data-l2-ck]').click(); await A.wait(900);
    let o = await A.today();
    assert(o.Praia === 'done' && !o['Museu [B]'] && !o.Museu, '○ na Praia (Plano B): fica só ela, feita');
    await A.row('Praia').locator('[data-l2-ck]').click(); await A.wait(900);
    o = await A.today();
    assert(o['Praia [A]'] === 'planned' && o['Museu [B]'] === 'planned', '✓ de novo: a Praia volta a planejada e o Museu volta como opção B');
    assert(await A.page.locator('.ag-todos .occ-row .opt-tag').count() === 2, '… e a lista mostra as duas opções de novo');
    // outra mudança no meio: o ✓ só volta a "planejado" (como antes) e não desfaz a outra mudança
    await A.row('Pedra da Gávea').locator('[data-l2-ck]').click(); await A.wait(900);
    await A.S(async (st, sch, tm) => { st.newUndoStep(); const T = tm.startOfDay(Date.now()); await st.saveItem({ title: 'Outro', start: T + 21 * 3600000, end: T + 22 * 3600000 }); });
    await A.wait(600);
    await A.row('Pedra da Gávea').locator('[data-l2-ck]').click(); await A.wait(900);
    o = await A.today();
    p = await place();
    assert(o['Pedra da Gávea'] === 'planned' && o.Outro === 'planned' && p.hist === 0, 'com outra mudança no meio: o ✓ só volta a planejada e não desfaz a outra mudança');
    // depois do horário, o ✓ não desfaz
    await A.row('Lanche').locator('[data-l2-ck]').click(); await A.wait(900);
    assert((await A.today()).Lanche === 'done', '○ no Lanche (12:30–12:50): feito antes da hora');
    // o horário passa sem a lista ser redesenhada (o ✓ ainda está na tela) e o ✓ é tocado
    const tapped = await A.page.evaluate(() => {
      const b = [...document.querySelectorAll('.ag-todos .occ-row')].find((r) => r.querySelector('.row-title')?.textContent.trim() === 'Lanche')?.querySelector('[data-l2-ck]');
      if (!b) return false;
      const t0 = Date.now(); const real = Date.now; Date.now = () => t0 + 35 * 60000; // 12:55 (o Lanche acabou às 12:50)
      try { b.click(); } finally { Date.now = real; } // (a decisão de desfazer ou não é tomada já no toque)
      return true;
    });
    await A.wait(400);
    assert(tapped && (await A.today()).Lanche === 'done', 'depois que o horário passou, tocar no ✓ não desfaz');
    assert(!(await A.toastShown()), '(nenhum aviso de mudança)');
    await A.ctx.close();
  });

  // ---------- 3) o minuto: o que começou ganha "Agora · faltam" ----------
  console.log('A cada minuto, logo depois de uma mudança');
  await part(async () => {
    const A = await open(393, { data: seedMinuto, time: '2026-12-29T12:29:05-03:00' });
    const { page, wait } = A;
    const until = async (hms) => { // o relógio da página até hh:mm:ss
      const target = new Date(`2026-12-29T${hms}-03:00`).getTime();
      const cur = await page.evaluate(() => Date.now());
      if (target > cur) await wait(Math.round((target - cur) / 1.24));
    };
    const line = (name) => A.row(name).locator('.row-sub').innerText().then((x) => x.replace(/\s+/g, ' ').trim());
    await A.toTodos();
    assert(/^em 1 min/.test(await line('Café')), '12:29: o Café mostra "em 1 min"');
    await until('12:29:50');
    await A.row('Academia').locator('[data-l2-ck]').click(); // uma mudança nos dados (a lista recalcula agora)
    await wait(300);
    await until('12:30:45');
    assert(/^Agora · faltam (30|29) min$/.test(await line('Café')), `12:30: o Café, que acabou de começar, mostra "${await line('Café')}"`);
    await until('12:31:45');
    assert(/^Agora · faltam (29|28) min$/.test(await line('Café')), `12:31: e o número anda ("${await line('Café')}")`);
    await A.ctx.close();
  });

  // ---------- 4) buscar, filtrar e limpar: o resultado aparece perto de hoje ----------
  const probe = (page) => page.evaluate(() => {
    const head = document.querySelector('.ag-todos > header.vh');
    const hb = head.getBoundingClientRect().bottom;
    const tb = document.querySelector('.tabbar').getBoundingClientRect().top;
    const meta = document.querySelector('.ag-todos .list > .list-meta');
    const mb = meta ? Math.max(hb, meta.getBoundingClientRect().bottom) : hb; // embaixo da contagem presa
    const rows = [...document.querySelectorAll('.ag-todos .list [data-key]')];
    const seen = (el) => { const b = el.getBoundingClientRect(); return b.bottom > mb + 4 && b.top < tb - 4; };
    const whole = (el) => { const b = el.getBoundingClientRect(); return b.top >= mb - 1 && b.bottom <= tb + 1; };
    const today = document.querySelector('.ag-todos .sec-h[data-today]');
    const todayGroup = today?.nextElementSibling;
    const secs = [...document.querySelectorAll('.ag-todos .list .sec-h')];
    const first = secs.find((s) => s.getBoundingClientRect().top >= mb - 1);
    const mr = meta?.getBoundingClientRect();
    return {
      rows: rows.length, onScreen: rows.filter(seen).length,
      meta: meta ? meta.textContent.trim() : null,
      metaShown: !!mr && mr.top >= hb - 1 && mr.bottom <= tb && mr.height > 10,
      todayTop: today ? Math.round(today.getBoundingClientRect().top - mb) : null,
      todayWhole: !!today && whole(today) && (!todayGroup || whole(todayGroup)),
      first: first ? first.querySelector('span').textContent.trim() : null,
      firstTop: first ? Math.round(first.getBoundingClientRect().top - mb) : null,
    };
  });
  const tab = async (A, id) => {
    await A.page.evaluate((x) => document.querySelector(`.tabbar .tab[data-tab=${x}]`)?.scrollIntoView({ inline: 'nearest' }), id);
    await A.page.locator(`.tabbar .tab[data-tab=${id}]`).click(); await A.wait(450);
  };
  const atHoje = (p) => p.first === 'Hoje' && p.firstTop >= 0 && p.firstTop <= 12;

  for (const W of [375, 320, 393]) {
    await part(async () => {
      console.log(`Buscar, filtrar e limpar em Afazeres (${W} pt)`);
      const A = await open(W, { data: seedLista });
      const { page, wait } = A;
      const AF = '.ag-todos';
      // a 🔍 da Agenda abre Afazeres buscando
      await page.locator('.ag-head [data-act=l2-find]').click(); await wait(600);
      await page.keyboard.type('bar'); await wait(500);
      let p = await probe(page);
      assert(p.rows === 5 && p.onScreen >= 1 && p.meta === '5 itens' && p.metaShown && p.todayWhole, `"bar": os resultados aparecem (${p.onScreen} de ${p.rows} na tela), "5 itens" à vista e Hoje inteiro`);
      if (W === 375) await A.shot('busca-bar');
      await page.locator(`${AF} [data-act=l2-cancel]`).click(); await wait(500);
      p = await probe(page);
      assert(atHoje(p), `Cancelar: a lista volta para Hoje (no topo: "${p.first}")`);
      // ✕ limpa e continua buscando: volta para Hoje
      await page.locator(`${AF} [data-act=l2-search]`).click(); await wait(300);
      await page.keyboard.type('bar'); await wait(400);
      await page.locator(`${AF} .search .clear`).click(); await wait(500);
      p = await probe(page);
      assert(atHoje(p), `✕: a lista volta para Hoje (no topo: "${p.first}")`);
      // só no futuro: o dia mais perto à frente; só no passado: o mais recente
      await page.keyboard.type('avarento'); await wait(500);
      p = await probe(page);
      assert(p.rows === 1 && p.onScreen === 1 && p.metaShown, '"avarento" (só daqui a 4 dias): o resultado aparece, com a contagem');
      await page.locator(`${AF} .search .clear`).click(); await wait(300);
      await page.keyboard.type('mercado'); await wait(500);
      p = await probe(page);
      assert(p.rows === 1 && p.onScreen === 1 && p.metaShown, '"mercado" (só no passado): o resultado aparece, com a contagem');
      // hoje sem resultado, com muitos para trás e para frente: o próximo dia com resultado fica no topo
      await page.locator(`${AF} .search .clear`).click(); await wait(300);
      await page.keyboard.type('academia'); await wait(500);
      p = await probe(page);
      assert(p.first === 'Amanhã' && p.firstTop >= 0 && p.firstTop <= 12 && p.metaShown, `"academia" (hoje não tem): o próximo dia ("${p.first}") fica no topo, embaixo da contagem ("${p.meta}")`);
      if (W === 375) await A.shot('busca-academia');
      await page.locator(`${AF} [data-act=l2-cancel]`).click(); await wait(500);
      // filtro: Tipo → Locais (12 visitas: as de hoje por último, as de antes acima)
      await A.facet(AF, 'kind', 'Locais');
      p = await probe(page);
      assert(p.meta === '12 itens' && p.onScreen >= 3 && p.metaShown && p.todayWhole, `Tipo → Locais: ${p.onScreen} na tela, "${p.meta}" à vista e Hoje inteiro`);
      if (W === 375) await A.shot('filtro-locais');
      await page.locator(`${AF} [data-act=clear-facets]`).click(); await wait(500);
      p = await probe(page);
      assert(atHoje(p), `✕ Limpar: a lista volta para Hoje (no topo: "${p.first}")`);
      // o "filtro de antes" (um toque) — a partir de Hoje
      await page.locator(`${AF} [data-mode=day]`).click(); await wait(400);
      await page.locator('.ag-head [data-mode=todos]').click(); await wait(600);
      await page.locator(`${AF} [data-act=l2-recall]`).click(); await wait(500);
      p = await probe(page);
      assert(p.meta === '12 itens' && p.onScreen >= 3 && p.metaShown && p.todayWhole, `"filtro de antes" (Locais): ${p.onScreen} na tela, "${p.meta}" à vista e Hoje inteiro`);
      // filtrado, voltar de Dia para Afazeres: Hoje fica embaixo da contagem (não escondido por ela)
      await page.locator(`${AF} [data-mode=day]`).click(); await wait(400);
      await page.locator('.ag-head [data-mode=todos]').click(); await wait(600);
      p = await probe(page);
      assert(p.first === 'Hoje' && p.firstTop >= 0 && p.firstTop <= 12 && p.metaShown, 'filtrado, Dia → Afazeres: Hoje logo embaixo da contagem');
      await page.locator(`${AF} [data-act=clear-facets]`).click(); await wait(400);
      // Status → Pendentes: Hoje é o primeiro dia — fica no topo
      await A.facet(AF, 'status', 'Pendentes');
      p = await probe(page);
      assert(p.first === 'Hoje' && p.firstTop >= 0 && p.firstTop <= 12 && p.metaShown && p.onScreen >= 3, `Status → Pendentes: Hoje no topo, embaixo da contagem ("${p.meta}")`);
      await page.locator(`${AF} [data-act=clear-facets]`).click(); await wait(400);
      // na outra ordem (do mais distante ao mais próximo)
      await page.locator(`${AF} .l2-sort [data-act=sort]`).click(); await wait(500);
      await page.locator('#overlays .as-wrap.open button', { hasText: 'do mais distante ao mais próximo' }).first().click(); await wait(600);
      await page.locator(`${AF} [data-act=l2-search]`).click(); await wait(300);
      await page.keyboard.type('bar'); await wait(500);
      p = await probe(page);
      assert(p.first === 'Hoje' && p.todayWhole && p.metaShown && p.onScreen >= 1, 'na outra ordem, "bar": Hoje é o primeiro dia na tela, inteiro, com a contagem');
      await page.locator(`${AF} .search .clear`).click(); await wait(300);
      await page.keyboard.type('academia'); await wait(500);
      p = await probe(page);
      assert(p.first === 'Amanhã' && p.firstTop >= 0 && p.firstTop <= 12, `na outra ordem, "academia": o próximo dia ("${p.first}") no topo`);
      await page.locator(`${AF} [data-act=l2-cancel]`).click(); await wait(500);
      p = await probe(page);
      assert(atHoje(p), 'na outra ordem, Cancelar: Hoje');
      // a contagem presa não cobre o cabeçalho e cabe inteira
      await A.facet(AF, 'kind', 'Compromissos');
      const m = await page.evaluate(() => {
        const meta = document.querySelector('.ag-todos .list > .list-meta'); const head = document.querySelector('.ag-todos > header.vh');
        const r = meta.getBoundingClientRect(); const h = head.getBoundingClientRect();
        return { gap: r.top - h.bottom, fits: meta.scrollWidth <= meta.clientWidth + 1, l: r.left, r: r.right, w: innerWidth };
      });
      assert(Math.abs(m.gap) <= 1 && m.fits && m.l <= 0.5 && m.r >= m.w - 0.5, `a contagem fica logo abaixo do cabeçalho, de ponta a ponta, sem cortar (${m.gap.toFixed(1)} px)`);
      await page.locator(`${AF} [data-act=clear-facets]`).click(); await wait(400);
      await A.ctx.close();
    });
  }

  // ---------- 5) outras listas: o começo do resultado logo abaixo do cabeçalho ----------
  console.log('Outras listas (Explorar): filtrar com a lista rolada');
  await part(async () => {
    const A = await open(375, { data: seedMuitosLocais });
    const { page, wait } = A;
    await tab(A, 'explore');
    await page.locator('[data-act=side][data-side=places]:visible').click(); await wait(300);
    const PL = '[data-pane=places]';
    await page.evaluate(() => { const v = document.querySelector('[data-view=explore]'); v.scrollTop = v.scrollHeight; }); await wait(300);
    await page.locator(`${PL} [data-fdrop=cat]`).click(); await wait(250);
    await page.locator(`${PL} .fmenu .fopt`, { hasText: 'Aventura' }).first().click(); await wait(350);
    await page.locator(`${PL} .fmenu [data-fclose]`).click(); await wait(300);
    const gap = () => page.evaluate((s) => document.querySelector(`${s} .list`).getBoundingClientRect().top - document.querySelector(`${s} > header.vh`).getBoundingClientRect().bottom, PL);
    let g = await gap();
    assert(g >= -1 && g <= 16, `Categoria → Aventura com a lista rolada: o começo do resultado fica logo abaixo do cabeçalho (${Math.round(g)} px)`);
    await page.locator(`${PL} [data-act=clear-facets]`).click(); await wait(300);
    await page.evaluate(() => { const v = document.querySelector('[data-view=explore]'); v.scrollTop = v.scrollHeight; }); await wait(300);
    await page.locator(`${PL} [data-act=l2-search]`).click(); await wait(200);
    await page.keyboard.type('local 1'); await wait(400);
    const n = await page.locator(`${PL} .list .row`).count();
    g = await gap();
    assert(n >= 8 && g >= -1 && g <= 16, `buscando com a lista rolada (${n} resultados): o começo do resultado fica logo abaixo do cabeçalho (${Math.round(g)} px)`);
    await A.ctx.close();
  });

  // ---------- 6) 320 pt: o "filtro de antes" termina em "…" dentro da linha ----------
  console.log('O "filtro de antes" cabe na linha');
  for (const W of [320, 375, 393]) {
    await part(async () => {
      const A = await open(W, { data: async () => {
        const s = await import('./js/store.js');
        await s.savePlace({ name: 'Bar Astor', category: 'bares' }); await s.savePlace({ name: 'Arpoador', category: 'aventura' });
      } });
      const { page, wait } = A;
      await tab(A, 'explore');
      await page.locator('[data-act=side][data-side=places]:visible').click(); await wait(300);
      const PL = '[data-pane=places]';
      for (const [id, label] of [['visit', 'Não visitados'], ['cat', 'Bares']]) {
        await page.locator(`${PL} [data-fdrop=${id}]`).click(); await wait(250);
        await page.locator(`${PL} .fmenu .fopt`, { hasText: label }).first().click(); await wait(250);
        await page.locator(`${PL} .fmenu [data-fclose]`).click(); await wait(300);
      }
      await page.locator(`${PL} [data-act=clear-facets]`).click(); await wait(300);
      const r = await page.evaluate((s) => {
        const chip = document.querySelector(`${s} .l2-recall`); const wrap = document.querySelector(`${s} .l2-row2 > .fwrap`);
        const c = chip.getBoundingClientRect(); const w = wrap.getBoundingClientRect(); const span = chip.querySelector('span');
        return { w: c.width, r: c.right, wr: w.right, cut: span.scrollWidth > span.clientWidth, text: span.textContent };
      }, PL);
      if (W === 320) assert(r.r <= r.wr + 0.5 && r.r <= W - 15 && r.cut, `320 pt: "🕘 ${r.text}" termina em "…" dentro da linha (${Math.round(r.w)} px, até ${Math.round(r.r)})`);
      else assert(Math.round(r.w) === 236 && r.r <= r.wr + 0.5, `${W} pt: o "filtro de antes" continua com até 236 px`);
      if (W === 320) await A.shot('filtro-de-antes-320');
      await page.locator(`${PL} [data-act=l2-recall]`).click(); await wait(300);
      const on = await page.evaluate((s) => [...document.querySelectorAll(`${s} .fdrop.on`)].map((x) => x.textContent.trim()), PL);
      assert(on.length === 2, `${W} pt: um toque nele liga os dois filtros de novo`);
      await A.ctx.close();
    });
  }

  // ---------- 7) Layout 1: nada disso ----------
  console.log('Layout 1 continua como antes');
  await part(async () => {
    const A = await open(375, { layout: '1', data: seedLista });
    const { page, wait } = A;
    await A.toTodos();
    assert(await page.locator('.ag-todos [data-l2-day]').count() === 0 && await page.locator('.ag-todos .l2-ck').count() === 0, 'sem marcas do Layout 2 nas linhas e nos dias');
    await page.locator('.ag-todos input[name=q]').click(); await wait(200);
    const before = await page.evaluate(() => document.querySelector('[data-view=agenda]').scrollTop);
    await page.keyboard.type('bar'); await wait(500);
    const st = await page.evaluate(() => { const v = document.querySelector('[data-view=agenda]'); const m = document.querySelector('.ag-todos .list-meta'); return { top: v.scrollTop, max: v.scrollHeight - v.clientHeight, pos: getComputedStyle(m).position }; });
    assert(before > 2000 && st.top === Math.min(before, st.max) && st.pos === 'static', 'buscar não mexe na rolagem nem prende a contagem (como sempre foi)');
    await A.ctx.close();
  });

  console.log('\nCapturas em:', SHOTS);
  if (fails.length) console.log(`FALHAS (${fails.length}):\n - ${fails.join('\n - ')}`);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length || fails.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
