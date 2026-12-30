// Layout 2 — Prático, frente da Agenda (iPhone emulado, relógio fixo em ter 29/12/2026 12:20):
//  - cabeçalho: ⚙ (Ajustes) e 🔍 (Afazeres já buscando) no lugar do botão de ajustes, mês sem o ano atual,
//    cabeçalho da mesma altura do Layout 1 (393, 375 e 320 pt);
//  - ações do bloco: "■ Terminei" no que está acontecendo, "✓ Fiz esta" na opção de Plano B que passou;
//    ficha com 1 a 3 botões grandes no topo conforme o momento (e sem a dica fixa);
//  - quanto falta: título do dia ("Hoje · Trabalho em 40 min"), ⚠ e "escolha" que levam ao bloco (que pisca),
//    "faltam 40 min" no bloco, "Adiantar" com as escolhas direto;
//  - faixa de dias com pontinho nos dias com sobreposição ou opção para escolher (de hoje a 3 semanas);
//  - atalhos nos três menus de adicionar (horário vazio, +, "O que você fez nesse horário?");
//  - Afazeres: ✓ de um toque, "Agora · faltam 40 min", "em 40 min" nos 2 próximos, números que andam sem redesenhar;
//  - tudo desfeito pelo ↶; nenhum aviso (toast) de mudança; nada disso no Layout 1;
//  - correções da revisão: toque duplo/triplo no ■ / ✓ e nos botões da ficha não vira outra ação; o ⚠ de um dia
//    cujo bloco sobreposto começou na véspera não volta para o dia anterior; o ■ não pega o toque do bloco
//    vizinho nem o de um horário vazio logo abaixo (nem em bloco curto); o atalho de avulso repetido traz
//    "Não incluir em Afazeres" e a notificação da última vez.
// Uso: python3 -m http.server 8841 (na raiz do projeto) e depois: APP_URL=http://localhost:8841/ node tests/l2-agenda.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');

const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-l2-agenda-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
const NOW = new Date('2026-12-29T12:20:00-03:00'); // terça-feira
const SIZES = { 393: 852, 375: 667, 320: 568 };
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

// dados de exemplo (como no tour dos layouts), com fotos geradas na hora
async function seed() {
  const s = await import('./js/store.js'); const t = await import('./js/time.js');
  const { processPhoto } = await import('./js/photo.js');
  await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
  const T = t.startOfDay(Date.now()); const at = (d, h, m = 0) => t.addDays(T, d) + (h * 60 + m) * 60000; const dk = (d) => t.dateKey(t.addDays(T, d));
  const scene = (hue) => new Promise((res) => {
    const c = document.createElement('canvas'); c.width = 480; c.height = 360; const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, 360); sky.addColorStop(0, `hsl(${hue} 65% 62%)`); sky.addColorStop(1, `hsl(${hue + 35} 60% 40%)`);
    g.fillStyle = sky; g.fillRect(0, 0, 480, 360);
    c.toBlob((b) => res(new File([b], 'foto.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.85);
  });
  const zs = await s.saveRegion({ name: 'Zona Sul', kind: 'region' });
  const ft = await s.saveRegion({ name: 'Floresta da Tijuca', kind: 'region' });
  const ce = await s.saveRegion({ name: 'Centro', kind: 'region' });
  const old = await s.saveRegion({ name: 'Região apagada', kind: 'region' });
  const lb = await s.saveRegion({ name: 'Leblon', kind: 'sub', regionIds: [zs.id] });
  const P = async (o, hue) => s.savePlace(o, hue == null ? undefined : await processPhoto(await scene(hue)));
  const pq = await P({ name: 'Ilha de Paquetá', category: 'aventura', liked: true, isDate: true }, 190);
  const bar = await P({ name: 'Bar Astor', category: 'bares', favorite: true, liked: true, regionId: zs.id, subRegionId: lb.id }, 25);
  const mus = await P({ name: 'Museu do Amanhã', category: 'cultura', regionId: ce.id }, 200);
  const pg = await P({ name: 'Pedra da Gávea', category: 'aventura', regionId: ft.id }, 120);
  await s.saveVisit({ placeId: pq.id, start: at(-34, 9), end: at(-34, 16) });
  await s.saveVisit({ placeId: bar.id, start: at(-2, 20), end: at(-2, 22, 45) });
  await s.saveVisit({ placeId: bar.id, start: at(-9, 21), end: at(-9, 23, 45) });
  await s.saveVisit({ placeId: pg.id, start: at(-6, 7), end: at(-6, 12) });
  await s.saveVisit({ placeId: mus.id, start: at(1, 14), end: at(1, 16) });
  await s.saveVisit({ placeId: pg.id, start: at(0, 15), end: at(0, 18) });
  await s.saveEvent({ name: 'Show no Circo Voador', placeId: bar.id, start: at(2, 21), end: at(2, 23, 30), favorite: true });
  await s.saveCommitment({ name: 'Dormir', kind: 'daily', slots: [{ id: 'a', startMin: 23 * 60 + 30, endMin: 7 * 60 }], startDate: dk(-40) });
  await s.saveCommitment({ name: 'Trabalho', kind: 'weekly', resumo: true, slots: [{ id: 'w', days: [1, 2, 3, 4, 5], startMin: 13 * 60, endMin: 14 * 60 + 30 }], startDate: dk(-40) });
  await s.saveCommitment({ name: 'Terapia', kind: 'weekly', slots: [{ id: 't', days: [2], startMin: 19 * 60, endMin: 20 * 60 }], startDate: dk(-40) });
  await s.saveItem({ title: 'Café', start: at(0, 8), end: at(0, 8, 30) });
  await s.saveItem({ title: 'Almoço com a Ana', start: at(0, 12), end: at(0, 13) });
  await s.saveItem({ title: 'Ir para Floresta da Tijuca', note: 'Deslocamento', start: at(0, 14, 30), end: at(0, 15), goto: ft.id });
  await s.saveItem({ title: 'Reunião', start: at(0, 16), end: at(0, 17) }); // bate com a Pedra da Gávea (⚠)
  await s.saveItem({ title: 'Mercado', start: at(-10, 18), end: at(-10, 19) });
  await s.saveItem({ title: 'mercado', start: at(-3, 18), end: at(-3, 19) }); // o mesmo título (maiúsc./minúsc.)
  await s.saveItem({ title: 'Dentista', start: at(1, 15), end: at(1, 16) }); // bate com o Museu amanhã
  await s.saveItem({ title: 'Ir para Região apagada', note: 'Deslocamento', start: at(-1, 9), end: at(-1, 9, 30), goto: old.id });
  await s.saveItem({ title: 'Ir para Floresta da Tijuca', note: 'Deslocamento', start: at(-5, 7), end: at(-5, 7, 30), goto: ft.id });
  await s.saveItem({ title: 'Ir para Zona Sul', note: 'Deslocamento', start: at(-2, 19, 15), end: at(-2, 20), goto: zs.id }); // o último "Ir para": 45 min
  await s.deleteRegion(old.id);
  // daqui a 10 dias (com aviso) e daqui a 25 dias (fora das 3 semanas: sem aviso)
  await s.saveItem({ title: 'Consulta', start: at(10, 10), end: at(10, 11) });
  await s.saveItem({ title: 'Exame', start: at(10, 10, 30), end: at(10, 11, 30) });
  await s.saveItem({ title: 'Viagem', start: at(25, 10), end: at(25, 11) });
  await s.saveItem({ title: 'Mala', start: at(25, 10, 30), end: at(25, 11, 30) });
  // Plano B hoje cedo, já passou: esperando escolha
  // (criado antes da hora, como na vida real: depois de virar opção, o horário passou sem escolha)
  const a = await s.saveItem({ title: 'Praia', start: at(3, 9), end: at(3, 10) });
  const b = await s.saveItem({ title: 'Cinema', start: at(3, 9), end: at(3, 10) });
  const sch = await import('./js/schedule.js');
  await s.linkOption(sch.occByKey(s.state, `item:${a.id}`), `item:${b.id}`);
  await s.applyMoves([`item:${a.id}`, `item:${b.id}`].map((k) => ({ occ: sch.occByKey(s.state, k), start: at(0, 9), end: at(0, 10) })));
}

// um dia simples, sem avisos (para ver o título inteiro: "Hoje · Trabalho em 40 min ›")
async function seedSimple() {
  const s = await import('./js/store.js'); const t = await import('./js/time.js');
  await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
  const T = t.startOfDay(Date.now()); const at = (d, h, m = 0) => t.addDays(T, d) + (h * 60 + m) * 60000;
  await s.saveItem({ title: 'Almoço com a Ana', start: at(0, 12), end: at(0, 13) });
  await s.saveItem({ title: 'Trabalho', start: at(0, 13), end: at(0, 17) });
  await s.saveItem({ title: 'Ônibus', start: at(0, 17), end: at(0, 17, 30) }); // bloco baixinho (30 min)
  const a = await s.saveItem({ title: 'Praia', start: at(0, 19), end: at(0, 20) }); // Plano B: Praia ou Museu
  const b = await s.saveItem({ title: 'Museu', start: at(0, 19), end: at(0, 20) });
  const sch = await import('./js/schedule.js');
  await s.linkOption(sch.occByKey(s.state, `item:${a.id}`), `item:${b.id}`);
  await s.saveItem({ title: 'Jantar', start: at(0, 20, 30), end: at(0, 22) });
  await s.saveItem({ title: 'Cinema', start: at(2, 9), end: at(2, 11) });
  await s.saveItem({ title: 'Mercado', start: at(-3, 18), end: at(-3, 19) });
}

// --- correções da revisão ---
// itens colados (o "Adiantar" aparece bem onde estava o ■), coisas para os botões da ficha e um Plano B que passou
async function seedTaps() {
  const s = await import('./js/store.js'); const t = await import('./js/time.js'); const sch = await import('./js/schedule.js');
  await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
  const T = t.startOfDay(Date.now()); const at = (d, h, m = 0) => t.addDays(T, d) + (h * 60 + m) * 60000;
  await s.saveItem({ title: 'Café', start: at(0, 8), end: at(0, 8, 30) });
  await s.saveItem({ title: 'Almoço com a Ana', start: at(0, 12), end: at(0, 13) });
  await s.saveItem({ title: 'Trabalho', start: at(0, 13), end: at(0, 17) });
  await s.saveItem({ title: 'Reunião', start: at(0, 17), end: at(0, 18) });
  await s.saveItem({ title: 'Jantar', start: at(0, 20), end: at(0, 21) });
  const a = await s.saveItem({ title: 'Praia', start: at(3, 9), end: at(3, 10) });
  const b = await s.saveItem({ title: 'Cinema', start: at(3, 9), end: at(3, 10) });
  await s.linkOption(sch.occByKey(s.state, `item:${a.id}`), `item:${b.id}`);
  await s.applyMoves([`item:${a.id}`, `item:${b.id}`].map((k) => ({ occ: sch.occByKey(s.state, k), start: at(0, 9), end: at(0, 10) })));
}

// Dormir todo dia 23:30–07:00 e, amanhã, Academia 6:30 (sobreposta ao Dormir que começou hoje à noite)
async function seedNight() {
  const s = await import('./js/store.js'); const t = await import('./js/time.js');
  await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
  const T = t.startOfDay(Date.now()); const at = (d, h, m = 0) => t.addDays(T, d) + (h * 60 + m) * 60000; const dk = (d) => t.dateKey(t.addDays(T, d));
  await s.saveCommitment({ name: 'Dormir', kind: 'daily', slots: [{ id: 'a', startMin: 23 * 60 + 30, endMin: 7 * 60 }], startDate: dk(-20) });
  await s.saveItem({ title: 'Academia', start: at(1, 6, 30), end: at(1, 7, 30) });
  await s.saveItem({ title: 'Almoço', start: at(0, 12), end: at(0, 13) });
}

// um bloco acontecendo agora (Café 12:15, de `dur` min), colado no Banho (antes) e na Reunião (`gap` min depois)
async function seedShort([dur, gap = 0]) {
  const s = await import('./js/store.js'); const t = await import('./js/time.js');
  await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
  const T = t.startOfDay(Date.now()); const at = (h, m = 0) => T + (h * 60 + m) * 60000;
  await s.saveItem({ title: 'Banho', start: at(11, 45), end: at(12, 15) });
  await s.saveItem({ title: 'Café', start: at(12, 15), end: at(12, 15 + dur) });
  await s.saveItem({ title: 'Reunião', start: at(12, 15 + dur + gap), end: at(13, 30 + dur + gap) });
}

// dois blocos acontecendo ao mesmo tempo: Almoço (encurtado para 12:30, como ao arrastar o fim) e Lanche 12:15–12:30;
// a pílula "Adiantar" aparece no espaço que o Almoço deixou, logo abaixo do Lanche
async function seedPill() {
  const s = await import('./js/store.js'); const t = await import('./js/time.js');
  await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
  const T = t.startOfDay(Date.now()); const at = (h, m = 0) => T + (h * 60 + m) * 60000;
  await s.saveItem({ title: 'Almoço', start: at(12), end: at(13) });
  await s.saveItem({ title: 'Lanche', start: at(12, 15), end: at(12, 30) });
  await s.saveItem({ title: 'Trabalho', start: at(13), end: at(17) });
}
// (depois de abrir) o mesmo que arrastar o fim do Almoço até 12:30: a pílula aparece no espaço que ficou
const shortenAlmoco = (page) => page.evaluate(async () => {
  const s = await import('./js/store.js'); const sch = await import('./js/schedule.js'); const r = await import('./js/reorg.js'); const t = await import('./js/time.js');
  const T = t.startOfDay(Date.now());
  const occ = sch.expand(s.state, T, T + 86400000).find((o) => o.title === 'Almoço');
  s.newUndoStep();
  await s.applyMoves([{ occ, start: occ.start, end: T + 12.5 * 3600000 }]);
  r.offerGapAfter(T + 12.5 * 3600000, occ.key);
});

// Plano B de 10 min (Praia ou Museu, 11:00–11:10, já passou e espera escolha) colado no Mercado 11:10
async function seedPlanB10() {
  const s = await import('./js/store.js'); const t = await import('./js/time.js'); const sch = await import('./js/schedule.js');
  await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
  const T = t.startOfDay(Date.now()); const at = (h, m = 0) => T + (h * 60 + m) * 60000;
  const a = await s.saveItem({ title: 'Praia', start: at(15), end: at(15, 10) });
  const b = await s.saveItem({ title: 'Museu', start: at(15), end: at(15, 10) });
  await s.linkOption(sch.occByKey(s.state, `item:${a.id}`), `item:${b.id}`);
  await s.applyMoves([`item:${a.id}`, `item:${b.id}`].map((k) => ({ occ: sch.occByKey(s.state, k), start: at(11), end: at(11, 10) })));
  await s.saveItem({ title: 'Mercado', start: at(11, 10), end: at(11, 50) });
}

// um avulso repetido: o mais recente fica fora de Afazeres e tem notificação 1h antes (o mais antigo, não)
async function seedPlantao() {
  const s = await import('./js/store.js'); const t = await import('./js/time.js');
  await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
  const T = t.startOfDay(Date.now()); const at = (d, h, m = 0) => t.addDays(T, d) + (h * 60 + m) * 60000;
  await s.saveItem({ title: 'plantão', note: 'Pronto-socorro', start: at(-7, 19), end: at(-7, 23), remind: 30 });
  await s.saveItem({ title: 'Plantão', note: 'Hospital Copa', start: at(-3, 19), end: at(-3, 23), noTodo: true, remind: 60 });
  await s.saveItem({ title: 'Almoço', start: at(0, 12), end: at(0, 13) }); // (hoje tem uma seção em Afazeres)
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  let shotN = 0;

  async function open(width, { layout = '2', data = true, reduced = false, arg } = {}) {
    const ctx = await browser.newContext({
      ...devices['iPhone 15'], viewport: { width, height: SIZES[width] }, deviceScaleFactor: 1,
      locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', serviceWorkers: 'block', reducedMotion: reduced ? 'reduce' : 'no-preference',
    });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${width}/L${layout}] ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`[${width}/L${layout}] pageerror: ${e.message}`));
    await page.clock.install({ time: NOW });
    const u = new URL(APP_URL);
    if (layout === '2') u.searchParams.set('layout', '2'); else u.searchParams.set('layout', '1');
    await page.goto(u.toString(), { waitUntil: 'networkidle' });
    // o relógio falso anda em passos pequenos, deixando o banco (IndexedDB) terminar cada gravação no tempo real:
    // um salto grande no meio de uma gravação separaria a conclusão automática do passo do ↶ (que agrupa por tempo)
    const wait = async (ms) => {
      for (let left = ms; left > 0; left -= 50) {
        await page.waitForTimeout(12);
        await page.clock.runFor(Math.min(50, left)).catch(() => {});
      }
      await page.waitForTimeout(60);
    };
    await wait(500);
    if (data) await page.evaluate(typeof data === 'function' ? data : seed, arg);
    else await page.evaluate(async () => { const s = await import('./js/store.js'); await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() }); });
    await page.reload({ waitUntil: 'networkidle' });
    await wait(900);
    const api = {
      ctx, page, wait,
      shot: async (name) => { await wait(400); const f = path.join(SHOTS, `${String(++shotN).padStart(2, '0')}-${width}-${name}.png`); await page.screenshot({ path: f }); return f; },
      sheet: () => page.locator('#overlays .sheet-wrap.open').last(),
      menu: () => page.locator('#overlays .as-wrap.open').last(),
      block: (title) => page.locator(`[data-view=agenda] .tl-b[data-d0="${new Date('2026-12-29T00:00:00-03:00').getTime()}"]`, { hasText: title }).first(),
      S: (fn, arg) => page.evaluate(async ([src, a]) => { const st = await import('./js/store.js'); const sch = await import('./js/schedule.js'); const tm = await import('./js/time.js'); return (0, eval)(src)(st, sch, tm, a); }, [fn.toString(), arg]),
      toastShown: () => page.evaluate(() => !!document.querySelector('#toast.show')),
    };
    // ocorrências de hoje: título -> "HH:MM–HH:MM status"
    api.today = () => api.S((st, sch, tm) => {
      const d0 = tm.startOfDay(Date.now()); const out = {};
      for (const o of sch.expand(st.state, d0, tm.addDays(d0, 1))) out[o.title + (o.opt && o.opt.of > 1 ? ` [${o.opt.letter}]` : '')] = `${tm.fmtRange(o.start, o.end)} ${o.status}`;
      return out;
    });
    // rola a linha do tempo para que o minuto m de hoje fique logo abaixo do cabeçalho
    api.scrollMin = async (m) => {
      await page.locator('[data-view=agenda]').evaluate((el, t) => { const tl = el.querySelector('.tl'); const head = el.querySelector('.ag-head').getBoundingClientRect().bottom; el.scrollTop += tl.getBoundingClientRect().top + (t - Number(tl.dataset.origin)) / 60000 - head - 8; }, new Date('2026-12-29T00:00:00-03:00').getTime() + m * 60000);
      await wait(300);
    };
    // ↶: espera o passo terminar de gravar (o banco é assíncrono; dois toques seguidos não podem se atropelar)
    api.undo = async () => {
      const before = await api.today();
      await page.locator('[data-view=agenda] .ag-undo [data-act=undo]').click();
      let changed = false;
      for (let i = 0; i < 30 && !changed; i++) {
        await wait(100);
        changed = JSON.stringify(await api.today()) !== JSON.stringify(before);
      }
      if (!changed) console.log('    (↶ sem mudança visível hoje)', JSON.stringify(before), await page.evaluate(async () => { const s = await import('./js/store.js'); return [s.canUndo(), s.canRedo()]; }));
      await wait(300);
    };
    // espera até a condição valer (o app grava no IndexedDB antes de mostrar)
    api.until = async (fn, tries = 30) => { for (let i = 0; i < tries; i++) { const v = await fn(); if (v) return v; await wait(100); } return fn(); };
    return api;
  }

  const rect = (loc) => loc.evaluate((el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; });
  const center = (loc) => loc.evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const inside = (a, b, tol = 0.5) => a.l >= b.l - tol && a.r <= b.r + tol && a.t >= b.t - tol && a.b <= b.b + tol;
  const apart = (a, b) => a.r <= b.l + 0.5 || b.r <= a.l + 0.5 || a.b <= b.t + 0.5 || b.b <= a.t + 0.5;

  // ---------------------------------------------------------------- 393 pt: tudo
  console.log('Layout 2 em 393 pt');
  let A = await open(393);
  let { page, wait, shot, sheet, menu, block, today, S } = A;
  assert(await page.evaluate(() => document.documentElement.dataset.layout) === '2', 'abriu no Layout 2');

  console.log('Cabeçalho da Agenda');
  assert(await page.locator('.ag-tools [data-act=settings]').count() === 0, 'o botão de controles deslizantes saiu');
  const gear = page.locator('.ag-tools .l2-ic[data-act=l2-settings]');
  const find = page.locator('.ag-tools .l2-ic[data-act=l2-find]');
  assert(await gear.count() === 1 && await find.count() === 1, '⚙ e 🔍 no canto do cabeçalho (estilo .l2-ic)');
  const gr = await rect(gear); const fr = await rect(find);
  assert(gr.w === 34 && gr.h === 34 && fr.r <= gr.l && gr.r <= 393 - 15, '⚙ na ponta (mesmo lugar do antigo), 🔍 ao lado; 34 pt');
  assert((await page.locator('.ag-month [data-ref=month]').innerText()).trim() === 'Dezembro', 'o mês mostra só "Dezembro" (ano atual)');
  await gear.click(); await wait(700);
  assert(await page.locator('#overlays .settings-sheet').count() === 1, '⚙ abre os Ajustes');
  await sheet().locator('[data-sheet=left]').click(); await wait(500);
  await find.click(); await wait(600);
  assert(await page.locator('[data-view=agenda].m-todos').count() === 1, '🔍 abre Afazeres');
  assert(await page.evaluate(() => { const a = document.activeElement; return !!a && a.matches('input[name=q], input[type=search]') && !!a.closest('.ag-todos'); }), '… já com a busca ativa (o campo de busca tem o foco, no mesmo toque)');
  await page.keyboard.type('almo'); await wait(400);
  const found = await page.locator('.ag-todos .occ-row').allInnerTexts();
  assert(found.length >= 1 && found.every((x) => /Almoço com a Ana/.test(x)), 'digitar filtra Afazeres ("almo" → Almoço com a Ana)');
  await page.evaluate(() => { const i = document.querySelector('.ag-todos input[name=q]'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); });
  await page.locator('.ag-todos [data-mode=day]').click(); await wait(600);

  console.log('Título do dia: quanto falta');
  const dt = page.locator('.ag-daytitle');
  const go = dt.locator('.l2-dt-go');
  assert(await go.count() === 1, 'hoje: o título vira um botão discreto');
  assert((await go.locator('.l2-dt-when').innerText()).trim() === 'em 40 min' && await go.locator('.l2-dt-t').evaluate((e) => e.textContent === 'Trabalho' && e.getClientRects().length > 0), '"Trabalho em 40 min" (o próximo de hoje)');
  assert(await go.locator('.l2-dt-when.l2-soon').count() === 1, 'o tempo em roxo (em breve)');
  assert(Math.round((await rect(go)).h) === 30, 'botão de 30 pt');
  const warnC = dt.locator('[data-warn=conflict]');
  const warnB = dt.locator('[data-warn=choose]');
  assert(await warnC.count() === 1 && (await warnC.innerText()).trim() === '2', '⚠ 2 (Reunião × Pedra da Gávea) vira botãozinho');
  assert(await warnB.count() === 1 && /escolha/.test(await warnB.getAttribute('aria-label') + await warnB.textContent()), '"escolha" (Plano B que passou) vira botãozinho');
  const segr = await rect(page.locator('.ag-head .ag-mode'));
  const whenR = await rect(go.locator('.l2-dt-when'));
  assert((await rect(warnB)).r <= segr.l && apart(await rect(warnC), await rect(go)) && whenR.r <= (await rect(go)).r && await go.evaluate((g) => g.scrollWidth <= g.clientWidth + 1), 'com os dois avisos: tudo cabe, nada se sobrepõe (o "Hoje ·" e a setinha saem, o "escolha" vira o ícone do Plano B)');
  await shot('agenda');
  await go.click(); await wait(800);
  assert(/Trabalho/.test(await sheet().locator('.occ-title').innerText()), 'tocar no título abre a ficha do próximo (Trabalho)');
  await sheet().locator('[data-sheet=left]').click(); await wait(500);
  const headH = Math.round((await rect(page.locator('.ag-head'))).h);

  console.log('⚠ e "escolha" levam ao bloco');
  await A.scrollMin(5 * 60);
  await warnC.click(); await wait(150);
  assert(await page.locator('.tl-b.l2-blink').count() === 1 && /Pedra da Gávea/.test(await page.locator('.tl-b.l2-blink').innerText()), 'o primeiro bloco sobreposto (Pedra da Gávea, 15:00) pisca');
  await wait(900);
  const pedra = await rect(block('Pedra da Gávea'));
  const headB = (await rect(page.locator('.ag-head'))).b;
  assert(pedra.t >= headB && pedra.t <= headB + 60, 'a linha do tempo rolou até ele (logo abaixo do cabeçalho)');
  await warnB.click(); await wait(1100);
  const praia = await rect(block('Praia'));
  assert(praia.t >= headB && praia.t <= headB + 60, '"escolha" rola até a opção que espera escolha (Praia, 9:00)');

  console.log('Faixa de dias');
  const badges = await page.evaluate(() => [...document.querySelectorAll('.ag-week .wd')].filter((b) => b.querySelector('.l2-wd-warn')).map((b) => Number(b.dataset.day)));
  const day = (n) => new Date('2026-12-29T00:00:00-03:00').getTime() + n * 864e5; // (São Paulo não tem horário de verão)
  assert(badges.includes(day(0)) && badges.includes(day(1)) && badges.includes(day(10)), 'pontinho em hoje, amanhã (Dentista × Museu) e daqui a 10 dias');
  assert(!badges.includes(day(25)) && !badges.includes(day(-1)) && !badges.includes(day(2)), 'nada em dias sem problema, nem antes de hoje, nem depois de 3 semanas');
  const bd = await rect(page.locator(`.wd[data-day="${day(1)}"] .l2-wd-warn`));
  const nb = await rect(page.locator(`.wd[data-day="${day(1)}"] .wd-n`));
  assert(bd.w === 9 && bd.h === 9 && bd.r <= nb.r + 0.5 && bd.t >= nb.t - 0.5, 'pontinho de 9 pt no canto do número');
  assert(await page.locator(`.wd[data-day="${day(1)}"] .wd-dots i`).count() >= 1, 'as bolinhas coloridas de baixo continuam');

  console.log('Bloco que está acontecendo: faltam + ■ Terminei');
  await A.scrollMin(11 * 60);
  const alm = block('Almoço com a Ana');
  assert((await alm.locator('.tl-b-s .l2-left').innerText()).trim() === 'faltam 40 min', '"12:00–13:00 · faltam 40 min" no bloco');
  const fin = page.locator('.l2-bact [data-act=l2-finish]');
  assert(await fin.count() === 1 && /Terminei/.test(await fin.innerText()), '"■ Terminei" no bloco que cruza a linha vermelha (só nele)');
  const finR = await rect(fin); const almR = await rect(alm);
  assert(Math.round(finR.h) === 28 && inside(finR, almR) && Math.abs(finR.r - (almR.r - 6)) < 1.5, 'botão de 28 pt no canto de baixo à direita do bloco');
  assert(await fin.evaluate((b) => { const s = getComputedStyle(b, '::after'); return parseFloat(s.top) <= -8 && parseFloat(s.bottom) <= -8; }), 'área de toque de 44 pt');
  const sub = await rect(alm.locator('.tl-b-s'));
  assert(await alm.locator('.tl-b-s').evaluate((el) => el.scrollWidth <= el.clientWidth + 1) && sub.r - 98 <= finR.l, 'o texto do bloco não passa por baixo do botão');
  await shot('terminei');
  await fin.click(); await wait(700);
  let o = await today();
  assert(o['Almoço com a Ana'].startsWith('12:00–12:20'), 'um toque: terminou às 12:20 (arredondado a 5 min)');
  assert(!(await A.toastShown()), 'sem aviso de mudança');
  const pill = page.locator('.tl-gap.l2-gap');
  assert(await pill.count() === 1, 'abriu um espaço: o "Adiantar" aparece nele');
  assert(/Adiantar “Trabalho”/.test(await pill.locator('[data-all="0"]').innerText()) && await pill.locator('[data-all="1"]').count() === 1 && await pill.locator('[data-act=gap-close]').count() === 1, '[↑ Adiantar “Trabalho”] [Tudo] [✕] na mesma pílula');
  assert(Math.round((await rect(pill)).h) === 34, 'pílula de 34 pt');
  await shot('adiantar');
  await pill.locator('[data-all="0"]').click(); await wait(700);
  o = await today();
  assert(o.Trabalho.startsWith('12:20–13:50') && o['Ir para Floresta da Tijuca'].startsWith('14:30'), 'um toque já adianta só o Trabalho (sem abrir menu)');
  assert(await page.locator('.tl-gap').count() === 0, 'a pílula some');
  await A.undo();
  o = await today();
  assert(o.Trabalho.startsWith('13:00–14:30'), '↶ desfaz o Adiantar');
  await A.undo();
  o = await today();
  assert(o['Almoço com a Ana'].startsWith('12:00–13:00'), '↶ desfaz o Terminei');

  console.log('"Tudo" adianta o resto do dia');
  await page.locator('.l2-bact [data-act=l2-finish]').click(); await wait(700);
  await page.locator('.tl-gap.l2-gap [data-all="1"]').click(); await wait(700);
  o = await today();
  assert(o.Trabalho.startsWith('12:20') && o['Ir para Floresta da Tijuca'].startsWith('13:50'), 'Tudo: o Trabalho e o que vem depois, 40 min mais cedo');
  await A.undo(); await A.undo();
  o = await today();
  assert(o.Trabalho.startsWith('13:00') && o['Almoço com a Ana'].startsWith('12:00–13:00'), '↶ ↶ volta tudo como estava');

  console.log('✓ Fiz esta (opção de Plano B que passou)');
  await A.scrollMin(8 * 60);
  const keepBtns = page.locator('.l2-bact [data-act=l2-keep]');
  assert(await keepBtns.count() === 2, '"✓ Fiz esta" nas duas opções que esperam escolha');
  const cin = await rect(block('Cinema'));
  const keepCin = page.locator(`.l2-bact [data-act=l2-keep][data-l2-key^="item:"]`).nth(1);
  assert(inside(await rect(keepCin), cin, 1), 'no mesmo lugar (canto de baixo à direita da opção)');
  await shot('fiz-esta');
  await keepCin.click(); await wait(800);
  o = await today();
  assert(o.Cinema && o.Cinema.endsWith('done') && !o['Praia [A]'] && !o.Praia, 'um toque: fica só o Cinema, feito');
  assert(await page.locator('.l2-bact [data-act=l2-keep]').count() === 0 && await page.locator('.ag-daytitle [data-warn=choose]').count() === 0, 'o botão e o "escolha" somem');
  await A.undo();
  o = await today();
  assert(o['Praia [A]'] && o['Cinema [B]'] && /choose/.test(o['Praia [A]']), `↶ devolve as duas opções ${JSON.stringify(o)}`);

  console.log('Ficha: botões do momento no topo');
  // acontecendo agora
  await A.scrollMin(11 * 60);
  await block('Almoço com a Ana').click(); await wait(800);
  let hero = sheet().locator('.occ-hero .l2-hero-acts .l2-ha');
  assert(JSON.stringify((await hero.allInnerTexts()).map((x) => x.trim())) === JSON.stringify(['Terminei agora', '+15 min no fim']), 'acontecendo: [■ Terminei agora] [+15 min no fim]');
  assert((await hero.evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height)))).every((h) => h === 40), 'botões grandes de 40 pt, dentro do cartão colorido');
  assert(await sheet().locator('.qa-foot').count() === 0 && !/Dica: na agenda/.test(await sheet().innerText()), 'saiu só a dica fixa (o resto da ficha continua)');
  assert(await sheet().locator('[data-shift="15"]').count() === 1 && await sheet().locator('[data-act=finish]').count() === 1 && await sheet().locator('[data-act=remind]').count() === 1, 'notificação, Adiar, Antecipar e Reorganizar continuam na ficha');
  await shot('ficha-agora');
  await hero.nth(1).click(); await wait(700);
  assert(await menu().count() === 1 && /bater com outro horário/.test(await menu().innerText()), '+15 min no fim: a mesma pergunta de conflito (bate com o Trabalho)');
  await menu().locator('.as-cancel').click(); await wait(500);
  o = await today();
  assert(o['Almoço com a Ana'].startsWith('12:00–13:00') && await sheet().count() === 1, 'cancelar: nada muda e a ficha continua aberta');
  await hero.nth(1).click(); await wait(700);
  await menu().locator('.as-btn', { hasText: 'Manter sobreposto' }).click(); await wait(800);
  o = await today();
  assert(o['Almoço com a Ana'].startsWith('12:00–13:15') && /12:00–13:15/.test(await sheet().locator('.occ-time').innerText()), 'estica só o fim; a ficha fica aberta e o horário do topo atualiza');
  await sheet().locator('.l2-ha[data-hero=finish]').click(); await wait(800);
  o = await today();
  assert(o['Almoço com a Ana'].startsWith('12:00–12:20') && await sheet().count() === 0, '■ Terminei agora: encerra e fecha a ficha sozinha');
  await A.undo(); await A.undo();
  o = await today();
  assert(o['Almoço com a Ana'].startsWith('12:00–13:00'), '↶ ↶ desfaz os dois');

  // ainda vai acontecer (não recorrente)
  await A.scrollMin(13 * 60);
  await block('Ir para Floresta').click(); await wait(800);
  hero = sheet().locator('.occ-hero .l2-hero-acts .l2-ha');
  assert(JSON.stringify((await hero.allInnerTexts()).map((x) => x.trim())) === JSON.stringify(['Feito', '+15 min', '+1 dia']), 'ainda vai acontecer: [✓ Feito] [+15 min] [+1 dia]');
  await shot('ficha-futuro');
  await sheet().locator('.l2-ha[data-hero=shift15]').click(); await wait(800);
  assert(await menu().count() === 1 && /bater com outro horário/.test(await menu().innerText()), '+15 min: a mesma pergunta de conflito (passaria a bater com a Pedra da Gávea)');
  await menu().locator('.as-btn', { hasText: 'Manter sobreposto' }).click(); await wait(800);
  o = await today();
  assert(o['Ir para Floresta da Tijuca'].startsWith('14:45–15:15') && await sheet().count() === 1 && /14:45–15:15/.test(await sheet().locator('.occ-time').innerText()), '+15 min: a ficha continua aberta, com o horário novo no topo');
  await sheet().locator('.l2-ha[data-hero=done]').click(); await wait(800);
  o = await today();
  assert(/done$/.test(o['Ir para Floresta da Tijuca']) && await sheet().count() === 0, '✓ Feito: marca como feito e fecha a ficha');
  assert(await block('Ir para Floresta').evaluate((b) => b.classList.contains('st-done')), 'o bloco muda na agenda');
  // marcado como feito antes da hora
  await block('Ir para Floresta').click(); await wait(800);
  hero = sheet().locator('.occ-hero .l2-hero-acts .l2-ha');
  assert(JSON.stringify((await hero.allInnerTexts()).map((x) => x.trim())) === JSON.stringify(['Desfazer conclusão']), 'feito antes da hora: [Desfazer conclusão]');
  await hero.first().click(); await wait(800);
  o = await today();
  assert(/planned$/.test(o['Ir para Floresta da Tijuca']) && await sheet().count() === 0, 'Desfazer conclusão volta a agendado e fecha');
  await A.undo(); await A.undo(); await A.undo();
  o = await today();
  assert(o['Ir para Floresta da Tijuca'] === '14:30–15:00 planned', '↶ ↶ ↶ volta ao horário de antes');

  // recorrente, ainda vai acontecer: a explicação de "só nesta semana" continua
  await A.scrollMin(18 * 60);
  await block('Terapia').click(); await wait(800);
  assert(await sheet().locator('.l2-ha[data-hero=shift1d]').count() === 1 && /valem só nesta semana/.test(await sheet().locator('.qa-foot').innerText()), 'recorrente: os botões e a explicação de "só nesta semana" (não é a dica fixa)');
  await sheet().locator('.l2-ha[data-hero=shift1d]').click(); await wait(800);
  const ter = await S((st, sch, tm) => { const d1 = tm.addDays(tm.startOfDay(Date.now()), 1); return sch.expand(st.state, d1, tm.addDays(d1, 1)).filter((x) => x.title === 'Terapia').map((x) => tm.fmtRange(x.start, x.end)); });
  assert(JSON.stringify(ter) === JSON.stringify(['19:00–20:00']) && await sheet().count() === 1, '+1 dia: a Terapia desta semana vai para amanhã (ficha aberta)');
  await sheet().locator('[data-sheet=left]').click(); await wait(500);
  await A.undo();

  // já passou e contou como feito
  await A.scrollMin(7 * 60);
  await block('Café').click(); await wait(800);
  hero = sheet().locator('.occ-hero .l2-hero-acts .l2-ha');
  assert(JSON.stringify((await hero.allInnerTexts()).map((x) => x.trim())) === JSON.stringify(['Não aconteceu', 'Trocar pelo que fiz…']), 'já passou (feito): [Não aconteceu] [Trocar pelo que fiz…]');
  await shot('ficha-passou');
  await hero.first().click(); await wait(800);
  o = await today();
  assert(/missed$/.test(o['Café']) && await sheet().count() === 0, 'Não aconteceu: marca e fecha');
  await block('Café').click(); await wait(800);
  hero = sheet().locator('.occ-hero .l2-hero-acts .l2-ha');
  assert(JSON.stringify((await hero.allInnerTexts()).map((x) => x.trim())) === JSON.stringify(['Marcar como feito']), '"não aconteceu": [Marcar como feito]');
  await hero.first().click(); await wait(800);
  o = await today();
  assert(/done$/.test(o['Café']) && await sheet().count() === 0, 'Marcar como feito: marca e fecha');
  await A.undo(); await A.undo();
  o = await today();
  assert(/done$/.test(o['Café']), '↶ ↶ desfaz as duas');
  // Plano B esperando escolha
  await block('Praia').locator('.tl-b-t').click(); await wait(800);
  hero = sheet().locator('.occ-hero .l2-hero-acts .l2-ha');
  assert(JSON.stringify((await hero.allInnerTexts()).map((x) => x.trim())) === JSON.stringify(['Fiz esta opção']), 'Plano B esperando escolha: [✓ Fiz esta opção]');
  await hero.first().click(); await wait(900);
  o = await today();
  assert(/done$/.test(o.Praia || '') && !o.Cinema && !o['Cinema [B]'] && await sheet().count() === 0, 'Fiz esta opção: só a Praia fica, feita; a ficha fecha');
  await A.undo();
  o = await today();
  assert(o['Praia [A]'] && o['Cinema [B]'], '↶ devolve o Plano B');

  console.log('Atalhos no horário vazio');
  await A.scrollMin(19 * 60);
  const tl = await rect(page.locator('[data-view=agenda] .tl'));
  const y2030 = await page.evaluate((t) => { const tl = document.querySelector('[data-view=agenda] .tl'); return tl.getBoundingClientRect().top + (t - Number(tl.dataset.origin)) / 60000 + 5; }, new Date('2026-12-29T20:30:00-03:00').getTime());
  await page.mouse.click(tl.l + 200, y2030); await wait(800);
  assert(await menu().count() === 1 && await menu().evaluate((m) => m.classList.contains('l2-add')), 'tocar num horário vazio abre o menu novo');
  assert(/Este horário está livre/.test(await menu().locator('.as-title').innerText()) && /Hoje, 20:30 · 3h30 livres até “Dormir”/.test(await menu().locator('.as-msg').first().innerText()), 'o topo fica como hoje ("Este horário está livre · Hoje, 20:30 · 3h30 livres até “Dormir”")');
  const chips = await menu().locator('.l2-sc-b').evaluateAll((bs) => bs.map((b) => [b.dataset.sc, b.textContent.replace(/\s+/g, ' ').trim()]));
  assert(JSON.stringify(chips) === JSON.stringify([['region', 'Floresta da Tijuca'], ['region', 'Zona Sul'], ['place', 'Bar Astor · 2h45'], ['place', 'Pedra da Gávea · 5h'], ['place', 'Ilha de Paquetá · 7h'], ['title', 'mercado · 1h']]), // (o título como você escreveu da última vez)
    `Atalhos: regiões mais usadas (a apagada não), locais mais visitados com o tempo médio, títulos repetidos ${JSON.stringify(chips)}`);
  const chipH = await menu().locator('.l2-sc-b').evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().height)));
  assert(chipH.every((h) => h === 38), 'botões de 38 pt');
  const kinds = await menu().locator('.as-btn.l2-kind').evaluateAll((bs) => bs.map((b) => ({ t: b.innerText.trim(), top: Math.round(b.getBoundingClientRect().top), h: Math.round(b.getBoundingClientRect().height), l: b.getBoundingClientRect().left, r: b.getBoundingClientRect().right, sw: b.querySelector('.as-lbl').scrollWidth, cw: b.querySelector('.as-lbl').clientWidth })));
  assert(JSON.stringify(kinds.map((k) => k.t)) === JSON.stringify(['Ir para…', 'Avulso', 'Local', 'Evento', 'Compromisso']), 'as 5 opções de sempre, na mesma ordem');
  assert(new Set(kinds.map((k) => k.top)).size === 1 && kinds.every((k) => k.h >= 60 && k.h <= 70) && kinds.every((k) => k.sw <= k.cw + 1), 'numa fileira só, de uns 64 pt, sem texto cortado');
  assert(await menu().locator('.as-btn.l2-row', { hasText: 'Adiantar só “Dormir”' }).count() === 1, '"Adiantar…" continua quando há espaço livre depois');
  await shot('menu-horario');
  await menu().locator('.l2-sc-b', { hasText: 'Zona Sul' }).click(); await wait(900);
  o = await today();
  assert(o['Ir para Zona Sul'] === '20:30–21:15 planned', 'um toque em "Zona Sul": "Ir para Zona Sul" às 20:30, com a última duração do "Ir para" (45 min)');
  assert(await menu().count() === 0 && !(await A.toastShown()), 'o menu fecha, sem aviso');
  assert(await block('Ir para Zona Sul').count() === 1, 'o bloco aparece na agenda');
  await A.undo();
  o = await today();
  assert(!o['Ir para Zona Sul'], '↶ desfaz o atalho');
  await page.mouse.click(tl.l + 200, y2030); await wait(800);
  await menu().locator('.l2-sc-b', { hasText: 'mercado' }).click(); await wait(900);
  o = await today();
  assert(o.mercado === '20:30–21:30 planned', 'título repetido: avulso "Mercado" com a duração da última vez (1h)');
  const merc = await S((st) => st.state.items.filter((i) => i.title === 'mercado').sort((a, b) => b.createdAt - a.createdAt)[0]);
  assert(!merc.noTodo && merc.remind == null && merc.note === '', '… sem "Não incluir em Afazeres" nem notificação, como o da última vez');
  await A.undo();
  await page.mouse.click(tl.l + 200, y2030); await wait(800);
  await menu().locator('.as-btn.l2-kind', { hasText: 'Avulso' }).click(); await wait(800);
  assert(await sheet().count() === 1 && /Horário avulso/.test(await sheet().locator('.sheet-title').innerText()), 'cada uma das 5 opções abre o fluxo de sempre (Avulso → formulário)');
  await sheet().locator('[data-sheet=left]').click(); await wait(500);

  console.log('Atalhos no +');
  await page.locator('[data-view=agenda] .fab').click(); await wait(800);
  assert(/Adicionar à agenda/.test(await menu().locator('.as-title').innerText()) && await menu().locator('.l2-sc-b').count() === 6, 'o + mostra os mesmos atalhos');
  const l2MenuH = (await rect(menu().locator('.as'))).h;
  await menu().locator('.l2-sc-b', { hasText: 'Bar Astor' }).click(); await wait(900);
  assert(await menu().count() === 1 && /bater com outro horário/.test(await menu().innerText()), 'bateu com outro item: a mesma pergunta de conflito dos formulários');
  await menu().locator('.as-btn', { hasText: 'Manter sobreposto' }).click(); await wait(900);
  o = await today();
  assert(o['Bar Astor'] === '13:00–15:45 planned', 'visita ao Bar Astor às 13:00 com a média de tempo lá (2h45)');
  await A.undo();
  assert(!(await today())['Bar Astor'], '↶ desfaz');

  console.log('"O que você fez nesse horário?" com atalhos');
  await A.scrollMin(7 * 60);
  const cafe = await rect(block('Café'));
  const cdp = await A.ctx.newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const x0 = cafe.l + cafe.w * 0.8; const yy = cafe.t + cafe.h / 2;
  await touch('touchStart', x0, yy);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', x0 - (cafe.w * 0.6 * i) / 8, yy); await wait(20); }
  await touch('touchEnd'); await wait(1200);
  assert(await menu().count() === 1 && /O que você fez nesse horário\?/.test(await menu().locator('.as-title').innerText()), 'deslizar um bloco que já passou: "O que você fez nesse horário?"');
  assert(await menu().evaluate((m) => m.classList.contains('l2-add')) && await menu().locator('.l2-sc-b').count() === 6 && /Nada — deixar vazio/.test(await menu().locator('.as-cancel').innerText()), '… com a fileira de atalhos e o "Nada — deixar vazio"');
  await shot('o-que-fez');
  await menu().locator('.l2-sc-b', { hasText: 'mercado' }).click(); await wait(900);
  o = await today();
  assert(o.mercado === '08:00–08:30 done' && !o['Café'], 'deslizar + 1 toque: o horário passa a ser "Mercado" (o mesmo horário que ficou vazio)');
  await A.undo();
  assert(!(await today()).mercado, '↶ desfaz o atalho');
  await A.undo();
  assert(/done$/.test((await today())['Café'] || ''), '↶ devolve o Café');

  console.log('Afazeres');
  await page.locator('.ag-head [data-mode=todos]').click(); await wait(800);
  const rowOf = (title) => page.locator('.ag-todos .sec-h[data-today] + .group .occ-row', { hasText: title }).first(); // (as linhas de hoje)
  const mins = (t) => page.evaluate((x) => Math.ceil((x - Date.now()) / 60000), new Date(t).getTime());
  const fd = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`);
  assert(new RegExp(`Agora · faltam ${fd(await mins('2026-12-29T13:00:00-03:00'))}$`).test((await rowOf('Almoço com a Ana').locator('.row-sub').innerText()).trim()), 'acontecendo: "● Agora · faltam 40 min" na linha de baixo');
  assert(await rowOf('Almoço com a Ana').locator('.badge.live').count() === 0, '(o selo "Agora" saiu da direita)');
  assert((await rowOf('Trabalho').locator('.l2-soon').innerText()).trim() === `em ${fd(await mins('2026-12-29T13:00:00-03:00'))}` && (await rowOf('Ir para Floresta').locator('.l2-soon').innerText()).trim() === `em ${fd(await mins('2026-12-29T14:30:00-03:00'))}`, 'os 2 próximos: "em 40 min" e "em 2h10", em roxo');
  assert(await rowOf('Pedra da Gávea').locator('.l2-soon').count() === 0, 'o 3º não');
  assert(await rowOf('Terapia').locator('.l2-ck').count() === 1 && await rowOf('Almoço com a Ana').locator('.l2-ck').count() === 1, 'pendentes de hoje em diante: círculo ○');
  const ck = await rect(rowOf('Terapia').locator('.l2-ck'));
  const rowR = await rect(rowOf('Terapia'));
  assert(ck.w === 44 && ck.h === 44 && Math.abs(ck.r - rowR.r) <= 4, 'círculo de 44×44 pt na ponta direita');
  const ph = await rect(rowOf('Pedra da Gávea').locator('.occ-ph'));
  assert(ph.r <= (await rect(rowOf('Pedra da Gávea').locator('.l2-ck'))).l, 'a foto do local fica à esquerda do círculo');
  assert(await rowOf('Café').locator('.l2-ck').count() === 0 && await rowOf('Café').locator('.i.ok').count() === 1, 'o que já passou continua com o ícone de hoje, sem círculo');
  await shot('afazeres');
  // ✓ de um toque
  await rowOf('Terapia').locator('.l2-ck').click(); await wait(700);
  assert(await rowOf('Terapia').locator('.l2-ck.on').count() === 1 && await rowOf('Terapia').evaluate((r) => r.classList.contains('st-done')), 'um toque: ✓ verde e a linha esmaece');
  assert(await sheet().count() === 0 && !(await A.toastShown()), '(não abre a ficha, sem aviso)');
  await rowOf('Terapia').locator('.l2-ck').click(); await wait(700);
  assert(await rowOf('Terapia').locator('.l2-ck.on').count() === 0 && await rowOf('Terapia').evaluate((r) => r.classList.contains('st-planned')), 'de novo: desfaz (o horário ainda não passou)');
  await rowOf('Terapia').locator('.l2-ck').click(); await wait(700);
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.undo(); }); await wait(500);
  assert(await rowOf('Terapia').evaluate((r) => r.classList.contains('st-planned')), '↶ também desfaz o ✓');
  // Plano B: o ✓ vale como "Fiz esta opção"
  await rowOf('Cinema').locator('.l2-ck').click(); await wait(800);
  o = await today();
  assert(/done$/.test(o.Cinema || '') && !o.Praia && !o['Praia [A]'], 'numa opção de Plano B, o ✓ vale como "Fiz esta opção"');
  await page.evaluate(async () => { const s = await import('./js/store.js'); await s.undo(); }); await wait(500);
  // tocar no resto da linha abre a ficha
  await rowOf('Terapia').locator('.row-title').click(); await wait(800);
  assert(await sheet().count() === 1 && /Terapia/.test(await sheet().locator('.occ-title').innerText()), 'tocar no resto da linha abre a ficha, como hoje');
  await sheet().locator('[data-sheet=left]').click(); await wait(500);
  // os números andam sozinhos, sem redesenhar a lista
  await page.evaluate(() => { window.__row = document.querySelector('.ag-todos [data-l2-left]'); });
  const leftBefore = await page.evaluate(() => window.__row.textContent);
  await page.clock.runFor(61_000); await page.waitForTimeout(300);
  const same = await page.evaluate(() => window.__row === document.querySelector('.ag-todos [data-l2-left]') && document.body.contains(window.__row));
  const leftNow = await page.evaluate(() => document.querySelector('.ag-todos [data-l2-left]').textContent);
  assert(same && leftNow === `faltam ${fd(await mins('2026-12-29T13:00:00-03:00'))}` && leftNow !== leftBefore, `um minuto depois: "${leftBefore}" → "${leftNow}" (o texto muda sem redesenhar a lista)`);
  await page.clock.runFor(40 * 60_000); await page.waitForTimeout(500);
  assert(/Agora · faltam/.test(await rowOf('Trabalho').locator('.row-sub').innerText()) && await rowOf('Almoço com a Ana').locator('.l2-ck').count() === 0, 'quando algo começa ou termina, a lista se redesenha (13:0x: Trabalho agora; Almoço feito)');
  await shot('afazeres-13h');
  await A.ctx.close();

  // ---------------------------------------------------------------- um dia sem avisos: o título inteiro
  console.log('Título inteiro (sem avisos)');
  for (const W of [393, 375, 320]) {
    const C = await open(W, { data: seedSimple });
    const g = C.page.locator('.ag-daytitle .l2-dt-go');
    const txt = (await g.innerText()).replace(/\s+/g, ' ').trim();
    const chev = await g.locator('.l2-dt-chev').evaluate((e) => getComputedStyle(e).display !== 'none');
    if (W === 393) assert(txt === 'Hoje · Trabalho em 40 min' && chev, `393 pt: "Hoje · Trabalho em 40 min ›"`);
    else assert(txt === 'Trabalho em 40 min' && await g.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `${W} pt: "Trabalho em 40 min" (o "Hoje ·" some; nada cortado)`);
    if (W === 393) {
      await C.page.locator('.ag-week .wd[data-day]').nth(0).evaluate(() => {}); // (a faixa já está na semana de hoje)
      await C.page.locator(`.wd[data-day="${new Date('2026-12-31T00:00:00-03:00').getTime()}"]`).click(); await C.wait(700);
      assert((await C.page.locator('.ag-daytitle').innerText()).replace(/\s+/g, ' ').trim() === 'Qui · em 2 dias · 1 item', 'outro dia: "Qui · em 2 dias · 1 item"');
      await C.page.locator(`.wd[data-day="${new Date('2026-12-26T00:00:00-03:00').getTime()}"]`).click(); await C.wait(700);
      assert((await C.page.locator('.ag-daytitle').innerText()).replace(/\s+/g, ' ').trim() === 'Sáb · há 3 dias · 1 feito', 'dia que passou: "Sáb · há 3 dias · 1 feito"');
      await C.page.locator(`.wd[data-day="${new Date('2026-12-30T00:00:00-03:00').getTime()}"]`).click(); await C.wait(700);
      assert((await C.page.locator('.ag-daytitle').innerText()).replace(/\s+/g, ' ').trim() === 'Amanhã · livre', 'amanhã sem nada: "Amanhã · livre"');
      await C.page.locator('.ag-tools [data-act=today]').click(); await C.wait(700);
      // o relógio anda: o título e os blocos se atualizam sozinhos (a cada minuto)
      const goTo = async (hm) => {
        const ms = await C.page.evaluate((t) => new Date(t).getTime() - Date.now(), `2026-12-29T${hm}:00-03:00`);
        await C.page.clock.fastForward(ms); await C.wait(1200);
      };
      const title = async () => (await C.page.locator('.ag-daytitle').innerText()).replace(/\s+/g, ' ').trim();
      await goTo('16:56');
      assert((await C.block('Trabalho').locator('.l2-left').innerText()).trim() === 'termina já', 'nos últimos 5 minutos: "termina já" no bloco');
      assert(/^(Hoje · )?Ônibus em 4 min$/.test(await title()), `16:56: "${await title()}"`);
      await goTo('17:05');
      const oni = C.block('Ônibus');
      assert(await oni.evaluate((b) => b.classList.contains('compact')) && (await oni.locator('.tl-b-inline .l2-left').innerText()).trim() === 'faltam 25 min' && !/17:00/.test(await oni.innerText()), 'bloco baixinho: o "faltam 25 min" toma o lugar do horário');
      const sb = C.page.locator('.l2-bact.short [data-act=l2-finish]');
      assert(await sb.count() === 1 && Math.round((await rect(sb)).w) === 32 && inside(await rect(sb), await rect(oni), 2.5), 'e o ■ (32×28) no bloco baixinho, sem passar dele');
      assert(/^(Hoje · )?Praia ou Museu em 1h55$/.test(await title()), `com Plano B: "${await title()}"`);
      await C.shot('titulo-planob');
      await goTo('20:31');
      assert(/^(Hoje · )?Jantar termina em 1h29$/.test(await title()) && await C.page.locator('.ag-daytitle .l2-dt-when.l2-now').count() === 1, `acontecendo e nada mais hoje: "${await title()}", em vermelho`);
      await C.shot('titulo-termina');
      await goTo('22:05');
      assert(/^(Hoje · )?nada mais na agenda/.test(await title()) && await C.page.locator('.ag-daytitle .l2-dt-go').count() === 0, `sem mais nada: "${await title()}" (sem toque)`);
    }
    await C.ctx.close();
  }

  // ---------------------------------------------------------------- Layout 1 (comparação e nada do Layout 2)
  console.log('Layout 1 (o mesmo cabeçalho, menu mais alto, nada do Layout 2)');
  const L1 = await open(393, { layout: '1' });
  assert(await L1.page.evaluate(() => document.documentElement.dataset.layout) === '1', 'abriu no Layout 1');
  const l1HeadH = Math.round((await rect(L1.page.locator('.ag-head'))).h);
  assert(headH === l1HeadH, `cabeçalho da Agenda do mesmo tamanho do Layout 1 (${headH} pt)`);
  assert(await L1.page.locator('.l2-ic, .l2-bact, .l2-dt-go, .l2-warn-b, .l2-wd-warn').count() === 0 && await L1.page.locator('.ag-tools [data-act=settings]').count() === 1, 'Layout 1: nada do Layout 2 na Agenda');
  assert((await L1.page.locator('.ag-month [data-ref=month]').innerText()).trim() === 'Dezembro 2026', 'Layout 1: "Dezembro 2026"');
  await L1.page.locator('[data-view=agenda] .fab').click(); await L1.wait(800);
  const l1MenuH = (await rect(L1.menu().locator('.as'))).h;
  assert(await L1.menu().evaluate((m) => !m.classList.contains('l2-add')) && await L1.menu().locator('.l2-sc').count() === 0, 'Layout 1: menu de sempre');
  assert(l1MenuH - l2MenuH >= 110, `o menu do Layout 2 é ${Math.round(l1MenuH - l2MenuH)} pt mais baixo, mesmo com os atalhos (${Math.round(l2MenuH)} × ${Math.round(l1MenuH)})`);
  await L1.ctx.close();

  // ---------------------------------------------------------------- sem histórico: menu só com as 5 opções
  console.log('Sem histórico');
  const E = await open(393, { data: false });
  await E.page.locator('[data-view=agenda] .fab').click(); await E.wait(800);
  assert(await E.menu().locator('.l2-sc').count() === 0 && await E.menu().locator('.as-btn.l2-kind').count() === 5, 'sem histórico: nada de Atalhos, só as 5 opções');
  assert((await E.page.locator('.ag-daytitle').innerText()).includes('nada mais na agenda'), 'título: "Hoje · nada mais na agenda" (sem toque)');
  assert(await E.page.locator('.ag-daytitle .l2-dt-go').count() === 0, '(sem botão)');
  await E.menu().locator('.as-cancel').click(); await E.wait(400);
  await E.ctx.close();

  // ---------------------------------------------------------------- 375 e 320 pt: nada cortado nem sobreposto
  for (const W of [375, 320]) {
    console.log(`Layout 2 em ${W} pt`);
    const B = await open(W);
    const p = B.page;
    const vw = W;
    const month = await rect(p.locator('.ag-month'));
    const tools = await rect(p.locator('.ag-tools'));
    assert(month.r <= tools.l && tools.r <= vw - 15 && (await p.locator('.ag-month [data-ref=month]').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)), 'cabeçalho: "Dezembro", Hoje, 🔍 e ⚙ cabem, sem cortar');
    await p.locator('[data-ref=jump]').fill('2027-09-15'); await B.wait(800); // outro ano: o mês leva o ano
    const m2 = p.locator('.ag-month [data-ref=month]');
    const m2t = (await m2.innerText()).trim();
    assert(/^(Setembro|Set) 2027$/.test(m2t) && await m2.evaluate((el) => el.scrollWidth <= el.clientWidth + 1) && (await rect(p.locator('.ag-month'))).r <= (await rect(p.locator('.ag-tools'))).l, `outro ano: "${m2t}" inteiro (abreviado se não couber), sem empurrar o ⚙ e a 🔍`);
    await p.locator('[data-ref=jump]').fill('2027-01-05'); await B.wait(800);
    assert(/^(Janeiro|Jan) 2027$/.test((await m2.innerText()).trim()) && await m2.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `semana que vem (outro ano): "${(await m2.innerText()).trim()}"`);
    await p.locator('.ag-tools [data-act=today]').click(); await B.wait(800);
    const L1b = await open(W, { layout: '1' });
    const h1 = Math.round((await rect(L1b.page.locator('.ag-head'))).h);
    await L1b.ctx.close();
    assert(Math.round((await rect(p.locator('.ag-head'))).h) === h1, `cabeçalho do mesmo tamanho do Layout 1 (${h1} pt)`);
    const dtt = p.locator('.ag-daytitle');
    const seg = await rect(p.locator('.ag-head .ag-mode'));
    const parts = await dtt.locator(':scope > *').evaluateAll((es) => es.map((e) => { const r = e.getBoundingClientRect(); return { r: r.right, l: r.left, cls: e.className }; }));
    assert(parts.every((x) => x.r <= seg.l + 0.5), 'título do dia e avisos não invadem o Dia | Afazeres');
    assert((await dtt.locator('.l2-dt-when').innerText()).trim() === 'em 40 min' && await dtt.locator('.l2-dt-day').evaluate((e) => getComputedStyle(e).display === 'none'), 'o tempo nunca é cortado; o "Hoje ·" some');
    const wb = dtt.locator('.l2-warn-b');
    // (o que se vê de cada aviso fica dentro dele; a área de toque maior, ::after, não conta)
    assert(await wb.count() === 2 && (await wb.evaluateAll((bs) => bs.every((b) => { const R = b.getBoundingClientRect(); return [...b.children].every((c) => { if (!c.getClientRects().length) return true; const r = c.getBoundingClientRect(); return r.left >= R.left - 0.5 && r.right <= R.right + 0.5; }); }))), 'os avisos aparecem inteiros');
    await B.scrollMin(11 * 60);
    const f = p.locator('.l2-bact [data-act=l2-finish]');
    const fR = await rect(f);
    if (W <= 360) assert(Math.round(fR.w) === 32 && Math.round(fR.h) === 28 && await f.locator('span').evaluate((s) => getComputedStyle(s).display === 'none'), 'até 360 pt o botão mostra só o ■ (32×28)');
    else assert(/Terminei/.test(await f.innerText()), 'em 375 pt: "■ Terminei"');
    assert(inside(fR, await rect(B.block('Almoço com a Ana'))), 'o botão fica dentro do bloco');
    await B.shot('agenda');
    await B.block('Almoço com a Ana').click(); await B.wait(800);
    const heroBox = await rect(B.sheet().locator('.occ-hero'));
    const hb = await B.sheet().locator('.l2-ha').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, sw: b.scrollWidth, cw: b.clientWidth }; }));
    assert(hb.every((x) => x.l >= heroBox.l && x.r <= heroBox.r && x.sw <= x.cw + 1), 'os botões da ficha cabem no cartão, sem texto cortado');
    assert(new Set(hb.map((x) => Math.round(x.t))).size === 1, '"■ Terminei" e "+15 min no fim" numa linha só');
    await B.shot('ficha');
    await B.sheet().locator('[data-sheet=left]').click(); await B.wait(500);
    await B.scrollMin(7 * 60);
    await B.block('Café').click(); await B.wait(800);
    const hb2 = await B.sheet().locator('.l2-ha').evaluateAll((bs) => bs.map((b) => ({ sw: b.scrollWidth, cw: b.clientWidth, r: b.getBoundingClientRect().right })));
    const hero2 = await rect(B.sheet().locator('.occ-hero'));
    assert(hb2.length === 2 && hb2.every((x) => x.sw <= x.cw + 1 && x.r <= hero2.r), '[Não aconteceu] [Trocar pelo que fiz…] inteiros');
    await B.shot('ficha-passou');
    await B.sheet().locator('[data-sheet=left]').click(); await B.wait(500);
    await p.locator('[data-view=agenda] .fab').click(); await B.wait(800);
    const as = await rect(B.menu().locator('.as'));
    const kk = await B.menu().locator('.as-btn.l2-kind').evaluateAll((bs) => bs.map((b) => ({ top: Math.round(b.getBoundingClientRect().top), l: b.getBoundingClientRect().left, r: b.getBoundingClientRect().right, sw: b.querySelector('.as-lbl').scrollWidth, cw: b.querySelector('.as-lbl').clientWidth })));
    assert(new Set(kk.map((k) => k.top)).size === 1 && kk.every((k) => k.l >= as.l - 0.5 && k.r <= as.r + 0.5 && k.sw <= k.cw + 1), 'menu: as 5 opções numa fileira, inteiras (até "Compromisso")');
    const titleR = await rect(B.menu().locator('.as-title'));
    assert(titleR.w <= as.w && titleR.l >= as.l, 'o título do menu não é empurrado pelos atalhos');
    await B.shot('menu');
    await B.menu().locator('.as-cancel').click(); await B.wait(400);
    await p.locator('.ag-head [data-mode=todos]').click(); await B.wait(800);
    const r1 = p.locator('.ag-todos .sec-h[data-today] + .group .occ-row', { hasText: 'Pedra da Gávea' }).first();
    const t1 = r1.locator('.row-title');
    if (W <= 360) assert(await r1.locator('.occ-ph').evaluate((e) => getComputedStyle(e).display === 'none'), 'Afazeres até 360 pt: a foto some nas linhas com círculo');
    assert(await t1.evaluate((e) => e.scrollWidth <= e.clientWidth + 1) && inside(await rect(r1.locator('.l2-ck')), await rect(r1), 1), 'o título cabe e o círculo fica na linha');
    const ag = p.locator('.ag-todos .sec-h[data-today] + .group .occ-row', { hasText: 'Almoço com a Ana' }).first().locator('.row-sub');
    assert(/Agora · faltam \d+ min$/.test((await ag.innerText()).trim()) && await ag.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), '"Agora · faltam 40 min" inteiro');
    await B.shot('afazeres');
    await B.ctx.close();
  }

  // ---------------------------------------------------------------- Reduzir movimento: sem piscar
  console.log('Reduzir movimento');
  const R = await open(393, { reduced: true });
  await R.page.locator('.ag-daytitle [data-warn=conflict]').click(); await R.wait(300);
  assert(await R.page.locator('.tl-b.l2-blink').count() === 0, 'com "Reduzir movimento", o bloco não pisca (só rola)');
  const pr = await rect(R.block('Pedra da Gávea'));
  const hb2 = (await rect(R.page.locator('.ag-head'))).b;
  assert(pr.t >= hb2 && pr.t <= hb2 + 60, '… e a linha do tempo vai direto até ele');
  await R.ctx.close();

  // ---------------------------------------------------------------- correções da revisão independente
  const anyOpen = (X) => X.page.locator('#overlays .sheet-wrap.open, #overlays .as-wrap.open').count();
  const under = (X, p) => X.page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y)?.closest('[data-act], .tl-b'); return e ? (e.dataset.act ? `${e.dataset.act}${e.dataset.all ? `:${e.dataset.all}` : ''}` : `bloco ${e.querySelector('.tl-b-t')?.textContent.trim()}`) : '-'; }, [p.x, p.y]);

  console.log('Toque duplo no "■ Terminei" e triplo no "✓ Fiz esta": os toques a mais não viram outra ação');
  for (const W of [393, 320]) {
    const D = await open(W, { data: seedTaps });
    await D.scrollMin(11 * 60);
    const fc = await center(D.page.locator('.l2-bact [data-act=l2-finish]'));
    await D.page.touchscreen.tap(fc.x, fc.y);
    await D.page.waitForTimeout(180); // (o 2º toque de um toque duplo: a pílula já se desenhou sob o dedo)
    const u2 = await under(D, fc);
    await D.page.touchscreen.tap(fc.x, fc.y);
    await D.wait(1200);
    let d = await D.today();
    assert(d['Almoço com a Ana'] === '12:00–12:20 done' && d.Trabalho === '13:00–17:00 planned' && d['Reunião'] === '17:00–18:00 planned',
      `${W} pt: toque duplo no ■ só termina o Almoço — o 2º toque (sobre "${u2}") não adianta nada ${JSON.stringify(d)}`);
    assert(await D.page.locator('.tl-gap.l2-gap').count() === 1 && await anyOpen(D) === 0, '… o "Adiantar" continua lá (não foi fechado) e nada se abriu');
    await D.page.locator('.tl-gap.l2-gap [data-all="1"]').click(); await D.wait(800);
    d = await D.today();
    assert(d.Trabalho === '12:20–16:20 ongoing' && d['Reunião'] === '16:20–17:20 planned', 'passado o instante, a pílula responde ao toque (Tudo)');
    await D.undo(); await D.undo();
    d = await D.today();
    assert(d['Almoço com a Ana'] === '12:00–13:00 ongoing' && d.Trabalho === '13:00–17:00 planned' && d['Reunião'] === '17:00–18:00 planned', '↶ ↶ volta tudo como estava');
    await D.scrollMin(8 * 60);
    const kc = await center(D.page.locator('.l2-bact [data-act=l2-keep]').first());
    for (let i = 0; i < 3; i++) { await D.page.touchscreen.tap(kc.x, kc.y); await D.page.waitForTimeout(120); }
    await D.wait(1200);
    d = await D.today();
    assert(d.Praia === '09:00–10:00 done' && !d.Cinema && !d['Cinema [B]'], `${W} pt: toque triplo no ✓ Fiz esta: fica só a Praia, feita`);
    assert(await anyOpen(D) === 0, '… e os toques a mais não abrem a ficha (nem o Plano B) do bloco que ficou no lugar');
    await D.undo();
    d = await D.today();
    assert(d['Praia [A]'] && d['Cinema [B]'], '↶ devolve as duas opções');
    await D.ctx.close();
  }

  console.log('Ficha: toque duplo nos botões grandes do topo (a ficha se redesenha antes de fechar)');
  {
    const H = await open(393, { data: seedTaps });
    // pior caso: a ficha demora a sair do lugar ao fechar (aparelho ocupado) — o 2º toque chega com ela parada
    await H.page.addStyleTag({ content: '.sheet-wrap.closing > .sheet { transition-delay: .45s !important; }' });
    const cases = [
      ['Jantar', 19 * 60, 'done', 'Jantar', '20:00–21:00 done'], // redesenha com "Desfazer conclusão" no lugar
      ['Café', 7 * 60, 'missed', 'Café', '08:00–08:30 missed'], // … com "Marcar como feito"
      ['Almoço com a Ana', 11 * 60, 'finish', 'Almoço com a Ana', '12:00–12:20 done'], // … com "Não aconteceu" / "Trocar pelo que fiz…"
      ['Praia', 8 * 60, 'keep', 'Praia', '09:00–10:00 done'],
    ];
    for (const [title, m, hero, key, want] of cases) {
      await H.scrollMin(m);
      await H.block(title).locator('.tl-b-t').click(); await H.wait(800);
      const hc = await center(H.sheet().locator(`.l2-ha[data-hero=${hero}]`));
      await H.page.touchscreen.tap(hc.x, hc.y);
      await H.page.waitForTimeout(150);
      const u2 = await H.page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e?.closest('[data-hero]')?.textContent.trim() || e?.className || '-'; }, [hc.x, hc.y]);
      await H.page.touchscreen.tap(hc.x, hc.y);
      await H.wait(1500);
      const d = await H.today();
      assert(d[key] === want && await anyOpen(H) === 0, `"${hero}" com toque duplo: uma ação só (${key}: ${d[key]}; o 2º toque caiu em "${u2}")`);
    }
    await H.ctx.close();
  }

  console.log('⚠ de um dia cujo bloco sobreposto começou na véspera (Dormir 23:30 × Academia 6:30)');
  for (const W of [393, 320]) {
    const V = await open(W, { data: seedNight });
    const wed = new Date('2026-12-30T00:00:00-03:00').getTime();
    await V.page.locator(`.ag-week .wd[data-day="${wed}"]`).click(); await V.wait(900);
    const wb = V.page.locator('.ag-daytitle [data-warn=conflict]');
    assert(await wb.count() === 1 && /^Amanhã/.test(await V.page.locator('.ag-daytitle').innerText()), `${W} pt: amanhã tem ⚠`);
    await wb.click(); await V.wait(150);
    const blink = await V.page.locator('.tl-b.l2-blink').allInnerTexts();
    await V.wait(1400);
    const sel = Number(await V.page.locator('.ag-week .wd.sel').getAttribute('data-day'));
    assert(sel === wed && /^Amanhã/.test(await V.page.locator('.ag-daytitle').innerText()) && await wb.count() === 1, 'depois do ⚠, o dia escolhido continua amanhã, com o ⚠ (a tela não volta para hoje)');
    const headB = (await rect(V.page.locator('.ag-head'))).b;
    const tabT = (await rect(V.page.locator('.tabbar'))).t;
    const ac = await rect(V.page.locator(`[data-view=agenda] .tl-b[data-d0="${wed}"]`, { hasText: 'Academia' }));
    const dor = await rect(V.block('Dormir')); // (o Dormir que começou hoje às 23:30 e vai até amanhã 7:00)
    assert(ac.t >= headB && ac.b <= tabT && dor.b > ac.t + 20 && dor.b <= tabT, 'a sobreposição aparece: a Academia inteira e o fim do Dormir ao lado dela');
    assert(blink.length === 1 && /Dormir/.test(blink[0]), 'o bloco que pisca continua o primeiro sobreposto (Dormir)');
    await V.shot('aviso-vespera');
    await V.ctx.close();
  }

  console.log('■: só a área do próprio botão termina o bloco (o canto do bloco vizinho abre o vizinho)');
  const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  for (const W of [393, 320]) {
    for (const dur of [15, 30, 60]) {
      const Q = await open(W, { data: seedShort, arg: [dur] });
      await Q.scrollMin(11 * 60);
      const cafeT = `12:15–${hm(12 * 60 + 15 + dur)}`;
      const fin = Q.page.locator('.l2-bact [data-act=l2-finish]');
      const fb = await rect(fin);
      const ban = await rect(Q.block('Banho'));
      const cafe = await rect(Q.block('Café'));
      const reu = await rect(Q.block('Reunião'));
      assert(fb.b <= reu.t + 0.5 && fb.t >= ban.b - 0.5 && inside(fb, cafe, 0.5), `${W} pt, Café de ${dur} min: o ■ fica no horário do Café, sem cobrir a Reunião nem o Banho`);
      if (dur < 45) assert(await fin.evaluate((b) => { const s = getComputedStyle(b, '::after'); return parseFloat(s.top) === 0 && parseFloat(s.bottom) === 0 && parseFloat(s.left) < 0; }), '… e, no bloco baixo, o toque maior do ■ é só para os lados');
      for (const dy of [4, 8]) {
        await Q.page.touchscreen.tap(reu.r - 14, reu.t + dy); await Q.wait(800);
        const st = await Q.sheet().locator('.occ-title').allInnerTexts();
        assert(st.length === 1 && /Reunião/.test(st[0]) && (await Q.today())['Café'] === `${cafeT} ongoing`, `toque ${dy} pt abaixo do topo da Reunião, no canto direito: abre a ficha da Reunião (o Café continua)`);
        await Q.sheet().locator('[data-sheet=left]').click(); await Q.wait(600);
      }
      await Q.page.touchscreen.tap(ban.r - 14, ban.b - 4); await Q.wait(800);
      const sb = await Q.sheet().locator('.occ-title').allInnerTexts();
      assert(sb.length === 1 && /Banho/.test(sb[0]) && (await Q.today())['Café'] === `${cafeT} ongoing`, 'toque no canto de baixo do Banho: abre a ficha do Banho');
      await Q.sheet().locator('[data-sheet=left]').click(); await Q.wait(600);
      if (dur === 15) await Q.shot('terminei-15min');
      const fc = await center(fin);
      await Q.page.touchscreen.tap(fc.x, fc.y); await Q.wait(800);
      assert((await Q.today())['Café'] === '12:15–12:20 done', 'o ■ continua terminando o Café');
      await Q.ctx.close();
    }
    // um horário vazio logo abaixo do bloco que está acontecendo (Café 12:15–13:15, livre até 14:15)
    const F = await open(W, { data: seedShort, arg: [60, 60] });
    await F.scrollMin(11 * 60);
    const ffb = await rect(F.page.locator('.l2-bact [data-act=l2-finish]'));
    const fcafe = await rect(F.block('Café'));
    await F.page.touchscreen.tap((ffb.l + ffb.r) / 2, fcafe.b + 6); await F.wait(900);
    assert(/Este horário está livre/.test((await F.menu().locator('.as-title').allInnerTexts()).join()) && (await F.today())['Café'] === '12:15–13:15 ongoing',
      `${W} pt: toque num horário vazio logo abaixo do bloco, sob o ■: abre o menu de adicionar (não termina o Café)`);
    await F.ctx.close();
  }

  console.log('■ de bloco curto: sem nada logo depois, o botão usa a altura toda do bloco; colado no seguinte, nunca vira um fiapo');
  for (const W of [393, 320]) {
    // Café 12:15–12:30, livre até 13:30
    const L = await open(W, { data: seedShort, arg: [15, 60] });
    await L.scrollMin(11 * 60);
    const lf = L.page.locator('.l2-bact [data-act=l2-finish]');
    const lb = await rect(lf);
    const lc = await rect(L.block('Café'));
    assert(lb.h >= 23.5 && Math.abs(lb.t - lc.t) < 0.6 && Math.abs(lb.b - lc.b) < 0.6, `${W} pt: Café de 15 min sem vizinho: o ■ tem a altura do bloco (${lb.h.toFixed(1)} px)`);
    for (const dy of [3, lb.h - 3]) {
      await L.page.touchscreen.tap((lb.l + lb.r) / 2, lb.t + dy); await L.wait(800);
      assert((await L.today())['Café'] === '12:15–12:20 done' && await anyOpen(L) === 0, `toque ${dy.toFixed(0)} px abaixo do topo do ■: termina o Café`);
      await L.undo(); await L.wait(500);
    }
    await L.ctx.close();
    // Café 12:15–12:25 colado na Reunião 12:25: não sobra lugar para o ■ (ele pegaria o toque da Reunião)
    const M = await open(W, { data: seedShort, arg: [10, 0] });
    await M.scrollMin(11 * 60);
    assert(await M.page.locator('.l2-bact [data-act=l2-finish]').count() === 0, `${W} pt: Café de 10 min colado na Reunião: sem ■ (não cabe sem cobrir a Reunião)`);
    const mr = await rect(M.block('Reunião'));
    await M.page.touchscreen.tap(mr.r - 14, mr.t + 3); await M.wait(800);
    const ms = await M.sheet().locator('.occ-title').allInnerTexts();
    assert(ms.length === 1 && /Reunião/.test(ms[0]) && (await M.today())['Café'] === '12:15–12:25 ongoing', '… o toque logo abaixo do topo da Reunião abre a Reunião (o Café continua)');
    await M.sheet().locator('[data-sheet=left]').click(); await M.wait(500);
    const mc = await rect(M.block('Café')); // (a Reunião cobre a parte de baixo do Café: toque no alto dele)
    await M.page.touchscreen.tap(mc.l + 24, mc.t + 4); await M.wait(800);
    assert(await M.sheet().locator('.l2-ha[data-hero=finish]').count() === 1, '… e o "Terminei agora" continua no topo da ficha do Café');
    await M.ctx.close();
    // Café 12:15–12:35 colado na Reunião: o ■ vai até onde a Reunião começa (20 px)
    const N = await open(W, { data: seedShort, arg: [20, 0] });
    await N.scrollMin(11 * 60);
    const nb = await rect(N.page.locator('.l2-bact [data-act=l2-finish]'));
    const nr = await rect(N.block('Reunião'));
    assert(Math.abs(nb.h - 20) < 0.6 && nb.b <= nr.t + 0.5, `${W} pt: Café de 20 min colado na Reunião: o ■ tem 20 px e termina onde a Reunião começa`);
    await N.ctx.close();
  }

  console.log('■ de bloco curto e a pílula "Adiantar" logo embaixo: o ■ não cobre a pílula');
  for (const W of [393, 320]) {
    const P = await open(W, { data: seedPill });
    await P.scrollMin(11 * 60);
    await shortenAlmoco(P.page); await P.wait(600);
    const pill = P.page.locator('.tl-gap.l2-gap');
    assert(await pill.count() === 1, `${W} pt: a pílula aparece no espaço que o Almoço deixou`);
    const pb = await rect(pill);
    const lb = await rect(P.page.locator('.l2-bact [data-act=l2-finish][aria-label*="Lanche"]'));
    assert(lb.b <= pb.t + 0.5, `${W} pt: o ■ do Lanche termina antes da pílula (■ ${lb.t.toFixed(0)}–${lb.b.toFixed(0)}, pílula ${pb.t.toFixed(0)})`);
    const xb = await rect(pill.locator('.tl-gap-x'));
    await P.page.touchscreen.tap((xb.l + xb.r) / 2, xb.t + 4); await P.wait(800);
    assert(await pill.count() === 0 && (await P.today()).Lanche === '12:15–12:30 ongoing', '… o toque no alto do ✕ fecha a pílula (e o Lanche continua)');
    await P.ctx.close();
  }

  console.log('Plano B de 10 min colado no seguinte: sem ✓ (não cabe), o toque no seguinte abre o seguinte');
  {
    const B = await open(393, { data: seedPlanB10 });
    await B.scrollMin(10 * 60);
    assert(await B.page.locator('.l2-bact [data-act=l2-keep]').count() === 0, 'sem ✓ Fiz esta nas opções de 10 min');
    const mk = await rect(B.block('Mercado'));
    await B.page.touchscreen.tap(mk.r - 14, mk.t + 3); await B.wait(800);
    const t = await B.sheet().locator('.occ-title').allInnerTexts();
    const d = await B.today();
    assert(t.length === 1 && /Mercado/.test(t[0]) && d['Praia [A]'] && d['Museu [B]'], `o toque no alto do Mercado abre o Mercado (as duas opções continuam) ${JSON.stringify(d)}`);
    await B.ctx.close();
  }

  console.log('Ficha: "■ Terminei" do topo e um 2º toque depois que a ficha sumiu (cai na pílula "Adiantar")');
  for (const W of [393, 320]) {
    for (const gap of [450, 550]) {
      const G = await open(W, { data: seedTaps });
      // (sem rolar: a posição em que a Agenda abre hoje — o "Adiantar" se desenha bem sob o botão da ficha)
      await G.block('Almoço com a Ana').locator('.tl-b-t').click(); await G.wait(800);
      const hc = await center(G.sheet().locator('.l2-ha[data-hero=finish]'));
      await G.page.touchscreen.tap(hc.x, hc.y);
      await G.page.waitForTimeout(gap);
      const u2 = await under(G, hc);
      await G.page.touchscreen.tap(hc.x, hc.y);
      await G.wait(1200);
      const d = await G.today();
      assert(d['Almoço com a Ana'] === '12:00–12:20 done' && d.Trabalho === '13:00–17:00 planned' && d['Reunião'] === '17:00–18:00 planned' && await anyOpen(G) === 0,
        `${W} pt, 2º toque ${gap} ms depois (sobre "${u2}"): só o Almoço termina ${JSON.stringify(d)}`);
      if (gap === 450) {
        // um toque de propósito, logo depois de a ficha sumir e a tela mudar, vale (abre o bloco tocado)
        await G.page.waitForTimeout(300);
        await G.block('Jantar').locator('.tl-b-t').click(); await G.wait(800);
        const jt = await G.sheet().locator('.occ-title').allInnerTexts();
        assert(jt.length === 1 && /Jantar/.test(jt[0]), `${W} pt: um toque de propósito logo depois abre o bloco tocado`);
      }
      if (gap === 550) {
        assert(await G.page.locator('.tl-gap.l2-gap').count() === 1, '… o "Adiantar" continua lá');
        await G.page.locator('.tl-gap.l2-gap [data-all="0"]').click(); await G.wait(800);
        assert((await G.today()).Trabalho === '12:20–16:20 ongoing', 'passado o instante, a pílula responde ao toque');
      }
      await G.ctx.close();
    }
  }

  console.log('Atalho de avulso repetido: o mesmo avulso da última vez');
  {
    const P = await open(393, { data: seedPlantao });
    await P.page.locator('[data-view=agenda] .fab').click(); await P.wait(800);
    const chip = P.menu().locator('.l2-sc-b[data-sc=title]');
    assert(await chip.count() === 1 && /^Plantão · 4h$/.test((await chip.innerText()).replace(/\s+/g, ' ').trim()), '"Plantão · 4h" nos atalhos (os dois contam como o mesmo título)');
    await chip.click(); await P.wait(900);
    const rec = await P.S((st) => st.state.items.filter((i) => /plant/i.test(i.title)).sort((a, b) => b.createdAt - a.createdAt)[0]);
    assert(rec.title === 'Plantão' && rec.noTodo === true && rec.remind === 60 && rec.note === '' && (await P.today())['Plantão'] === '13:00–17:00 planned',
      `o novo Plantão vem como o da última vez: "Não incluir em Afazeres" e a notificação 1h antes (sem a observação) ${JSON.stringify({ noTodo: rec.noTodo, remind: rec.remind, note: rec.note })}`);
    await P.page.locator('.ag-head [data-mode=todos]').click(); await P.wait(800);
    const todayRows = (await P.page.locator('.ag-todos .sec-h[data-today] + .group .occ-row .row-title').allInnerTexts()).map((x) => x.trim());
    assert(todayRows.includes('Almoço') && !todayRows.some((x) => /lantão/.test(x)), `… e não aparece em Afazeres (hoje: ${JSON.stringify(todayRows)})`);
    await P.page.locator('.ag-todos [data-mode=day]').click(); await P.wait(600);
    await P.undo();
    assert(!(await P.today())['Plantão'] && await P.S((st) => st.state.items.length) === 3, '↶ desfaz o atalho');
    await P.ctx.close();
  }

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
