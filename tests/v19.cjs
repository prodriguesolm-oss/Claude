// Teste de ponta a ponta da versão 19 (iPhone emulado): ficha do local redesenhada e cadastro do local.
//  - topo com as fotos (desliza), nome e região por cima; barra que fica sólida ao rolar; abas presas no topo
//  - Sobre (próximo na agenda, detalhes, observações, eventos), Mapas, resumo das visitas → aba Visitas
//  - visualizador de fotos por cima de tudo (camadas certas)
//  - cadastro: lista de região/sub-região flutuante (não empurra o formulário); categoria tira tocando de novo
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/v19.cjs
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-v19-'));
const APP_URL = process.env.APP_URL || 'http://localhost:8765/';
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 1, locale: 'pt-BR' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `v19-${n}.png`) });
  const top = () => page.locator('.sheet-wrap.open').last();
  const S = (f) => page.evaluate(async (src) => { const { state } = await import('./js/store.js'); return (0, eval)(src)(state); }, f.toString());

  await page.goto(APP_URL, { waitUntil: 'networkidle' });
  await wait(400);
  const ids = await page.evaluate(async () => {
    const s = await import('./js/store.js'); const t = await import('./js/time.js');
    await s.updateSettings({ installHintDismissed: true, backupSnoozeUntil: Date.now() + 7 * 864e5 });
    const img = (c) => { const cv = document.createElement('canvas'); cv.width = 600; cv.height = 400; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 600, 400); const full = cv.toDataURL('image/jpeg', 0.8); const tc = document.createElement('canvas'); tc.width = 96; tc.height = 96; tc.getContext('2d').drawImage(cv, 0, 0, 96, 96); return { full, thumb: tc.toDataURL('image/jpeg', 0.7) }; };
    const k = (n) => t.dateKey(t.addDays(Date.now(), n));
    const bg = await s.saveRegion({ name: 'Baía de Guanabara', kind: 'region' });
    const zs = await s.saveRegion({ name: 'Zona Sul', kind: 'region' });
    const ilha = await s.saveRegion({ name: 'Paquetá', kind: 'sub', regionIds: [bg.id] });
    await s.saveRegion({ name: 'Copacabana', kind: 'sub', regionIds: [zs.id] });
    const paq = await s.savePlace({ name: 'Ilha de Paquetá', category: 'aventura', regionId: bg.id, subRegionId: ilha.id, notes: 'Barca na Praça XV.', isDate: true }, img('#2a9df4'));
    await s.addPlacePhotos(paq.id, [img('#f7971e'), img('#11998e')]);
    await s.saveVisit({ placeId: paq.id, start: t.atMinutes(k(-12), 12 * 60 + 30), end: t.atMinutes(k(-12), 16 * 60) });
    await s.saveVisit({ placeId: paq.id, start: t.atMinutes(k(3), 9 * 60), end: t.atMinutes(k(3), 14 * 60) });
    await s.saveEvent({ placeId: paq.id, name: 'Luau na praia' });
    await s.runSweep();
    const nf = await s.savePlace({ name: 'Bar sem foto', category: 'bares' });
    return { paq: paq.id, nf: nf.id };
  });

  // ---------- 1) ficha do local ----------
  console.log('Ficha do local');
  await page.evaluate(async (id) => { (await import('./js/sheets.js')).openPlaceDetail(id); }, ids.paq); await wait(900);
  await shot('1-topo');
  assert(await top().locator('.pd-slide').count() === 3 && (await top().locator('.pd-count').textContent()) === '1/3', 'topo com as 3 fotos (contador 1/3)');
  assert((await top().locator('.pd-name').textContent()) === 'Ilha de Paquetá' && /Baía de Guanabara · Paquetá/.test(await top().locator('.pd-area').textContent()), 'nome e região sobre a foto');
  assert(!(await top().locator('.pd-bar').getAttribute('class')).includes('solid'), 'barra transparente sobre a foto');
  // desliza para a 2ª foto
  await top().locator('.pd-photos').evaluate((el) => { el.scrollLeft = el.clientWidth; }); await wait(400);
  assert((await top().locator('.pd-count').textContent()) === '2/3', 'deslizar a foto muda o contador (2/3)');
  // Sobre
  assert(await top().locator('.pd-tabs .seg2-btn.on').textContent() === 'Sobre', 'abre na aba Sobre');
  assert(/Visita/.test(await top().locator('.pd-next').textContent()) && /em 3 dias/.test(await top().locator('.pd-next').textContent()), 'próximo na agenda: a visita daqui a 3 dias');
  const info = (await top().locator('.pd-info').innerText()).replace(/\s+/g, ' ');
  assert(/Região Baía de Guanabara/.test(info) && /Sub-região Paquetá/.test(info) && /Aventura/.test(info), 'detalhes: região, sub-região e categoria');
  assert((await top().locator('.pd-obs').textContent()).includes('Barca na Praça XV.'), 'observações');
  assert(await top().locator('.pd-ev', { hasText: 'Luau na praia' }).count() === 1, 'eventos neste local (sem data)');
  // ao rolar, a barra fica sólida e as abas ficam presas logo abaixo dela
  await top().locator('.sheet-body').evaluate((el) => { el.scrollTop = 700; }); await wait(400);
  assert((await top().locator('.pd-bar').getAttribute('class')).includes('solid'), 'ao rolar, a barra fica sólida (com o nome)');
  const barBox = await top().locator('.pd-bar').boundingBox();
  const tabsBox = await top().locator('.pd-tabs').boundingBox();
  assert(Math.abs(tabsBox.y - (barBox.y + barBox.height)) < 14, `abas presas logo abaixo da barra (${Math.round(tabsBox.y)} vs ${Math.round(barBox.y + barBox.height)})`);
  await shot('2-sobre');
  // resumo das visitas leva à aba Visitas
  await top().locator('.sheet-body').evaluate((el) => { el.scrollTop = 0; }); await wait(300);
  assert(/1 visita\b/.test(await top().locator('.pd-strip').textContent()) && /3h30/.test(await top().locator('.pd-strip').textContent()), 'resumo: 1 visita, 3h30 (o "visitado" automático do mesmo dia não conta de novo)');
  await top().locator('.pd-strip').click(); await wait(600);
  assert(await top().locator('.pd-tabs .seg2-btn.on').innerText().then((x) => x.startsWith('Visitas')), 'tocar no resumo abre a aba Visitas');
  assert(await top().locator('.pd-kpi').count() === 4 && await top().locator('.pd-tl-item').count() >= 1, 'Visitas: 4 números e a linha do tempo');
  await shot('3-visitas');
  // trocar de aba com as abas presas não pula a tela
  await top().locator('.pd-tabs [data-tab=photos]').click(); await wait(400);
  const tabsBox2 = await top().locator('.pd-tabs').boundingBox();
  assert(Math.abs(tabsBox2.y - tabsBox.y) < 14, 'trocar de aba mantém as abas no topo');
  // Mapas
  await top().locator('.sheet-body').evaluate((el) => { el.scrollTop = 0; }); await wait(300);
  await top().locator('[data-act=maps]').click(); await wait(500);
  const hrefs = await page.locator('.as-wrap.open a.as-btn').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  assert(hrefs.length === 2 && hrefs[0].startsWith('https://maps.apple.com/?q=Ilha%20de%20Paquet') && hrefs[1].includes('google.com/maps'), 'Mapas: Apple Maps e Google Maps (com nome e região)');
  await page.locator('.as-wrap.open .as-cancel').click(); await wait(400);
  // visualizador por cima de tudo
  await top().locator('.pd-slide').nth(1).click(); await wait(800);
  assert(/de 3/.test(await top().locator('.sheet-title').textContent()), 'tocar na foto abre o visualizador');
  const covered = await page.evaluate(() => {
    const viewer = [...document.querySelectorAll('.sheet-wrap.open')].pop();
    return [[30, 40], [350, 40], [196, 300], [196, 560]].every(([x, y]) => viewer.contains(document.elementFromPoint(x, y)));
  });
  assert(covered, 'o visualizador fica por cima de tudo (nada da ficha aparece por cima dele)');
  await shot('4-visualizador');
  await top().locator('[data-act=main]').click(); await wait(500);
  assert(await S((st) => { const p = st.places.find((x) => x.name === 'Ilha de Paquetá'); return p.mainPhotoId === p.photoIds[1]; }), 'tornar principal pelo visualizador');
  await top().locator('[data-sheet=left]').click(); await wait(500);
  assert((await top().locator('.pd-count').textContent()) === '1/3', 'a nova principal passa a ser a primeira do topo');

  // ---------- 2) cadastro do local ----------
  console.log('Cadastro do local');
  await top().locator('[data-act=edit]').click(); await wait(800);
  assert(await top().locator('.pf-name').inputValue() === 'Ilha de Paquetá' && await top().locator('.pf-photo img').count() === 1, 'nome em destaque e foto principal ao lado');
  assert(/\+2 fotos/.test(await top().locator('.pf-hint').textContent()), 'avisa quantas outras fotos há na aba Fotos');
  const y0 = (await top().locator('textarea[name=notes]').boundingBox()).y;
  await top().locator('[data-combo=region] [data-combo-act=toggle]').click(); await wait(400);
  const y1 = (await top().locator('textarea[name=notes]').boundingBox()).y;
  assert(Math.abs(y1 - y0) < 1, 'abrir a lista de regiões não empurra o formulário');
  const pop = await top().locator('[data-combo=region] .combo-list').boundingBox();
  const vh = page.viewportSize().height;
  assert(pop && pop.y > 0 && pop.y + pop.height <= vh, 'a lista flutua inteira na tela');
  assert(await page.evaluate(() => { const l = document.querySelector('.sheet-wrap.open:last-of-type [data-combo=region] .combo-list') || [...document.querySelectorAll('[data-combo=region] .combo-list')].pop(); const r = l.getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return l.contains(el); }), 'a lista fica por cima dos campos de baixo');
  await shot('5-lista-regiao');
  await top().locator('[data-combo=region] [data-combo-pick]', { hasText: 'Zona Sul' }).click(); await wait(300);
  assert(await top().locator('[data-combo=region] .combo-in').inputValue() === 'Zona Sul' && await top().locator('[data-combo=sub] .combo-in').inputValue() === '', 'trocou a região (a sub-região de outra região saiu)');
  // digitar filtra, sem empurrar
  await top().locator('[data-combo=sub] .combo-in').click(); await wait(200);
  await top().locator('[data-combo=sub] .combo-in').fill('copa'); await wait(300);
  assert(Math.abs((await top().locator('textarea[name=notes]').boundingBox()).y - y0) < 1, 'digitando: a lista filtra sem empurrar nada');
  await page.keyboard.press('Enter'); await wait(300);
  assert(await top().locator('[data-combo=sub] .combo-in').inputValue() === 'Copacabana', 'Enter escolhe Copacabana');
  // categoria: tocar de novo tira
  await top().locator('.catseg button[data-v=aventura]').click(); await wait(150);
  assert(await top().locator('.catseg input[type=hidden]').inputValue() === '', 'tocar de novo na categoria escolhida tira');
  await top().locator('.catseg button[data-v=cultura]').click(); await wait(150);
  assert(await top().locator('.catseg input[type=hidden]').inputValue() === 'cultura', 'escolhe outra categoria');
  await shot('6-cadastro');
  await top().locator('[data-sheet=right]').click(); await wait(700);
  const saved = await S((st) => { const p = st.places.find((x) => x.name === 'Ilha de Paquetá'); const n = (i) => st.regions.find((r) => r.id === i)?.name; return [n(p.regionId), n(p.subRegionId), p.category]; });
  assert(JSON.stringify(saved) === JSON.stringify(['Zona Sul', 'Copacabana', 'cultura']), 'salvou região, sub-região e categoria: ' + saved.join(', '));
  assert(/Zona Sul · Copacabana/.test(await top().locator('.pd-area').textContent()), 'a ficha atualiza na hora');
  await top().locator('[data-act=close]').click(); await wait(500);

  // ---------- 3) local sem foto ----------
  console.log('Local sem foto');
  await page.evaluate(async (id) => { (await import('./js/sheets.js')).openPlaceDetail(id); }, ids.nf); await wait(800);
  assert(await top().locator('.pd-initials').textContent() === 'BF' && await top().locator('.pd-addphoto').count() === 1, 'sem foto: iniciais e "Adicionar foto" no topo');
  assert(await top().locator('.pd-plan').count() === 1, 'nada na agenda: atalho para agendar uma visita');
  await shot('7-sem-foto');

  await top().locator('[data-act=close]').click(); await wait(500);

  // ---------- 4) todos os caminhos que abrem a ficha do local ----------
  // (a v18 quebrou o "Ver local" da ficha de um item da agenda: nenhum teste passava por ele)
  console.log('Todos os caminhos que abrem a ficha do local');
  const opened = async (label) => {
    await wait(700);
    const ok = await page.locator('.sheet-wrap.open .place-sheet').count() >= 1 && await page.locator('.alert-wrap.open').count() === 0;
    assert(ok, `${label} abre a ficha (sem erro)`);
    while (await page.locator('.sheet-wrap.open').count()) { // fecha tudo o que abriu
      const w = page.locator('.sheet-wrap.open').last();
      if (await w.locator('[data-act=close]').count()) await w.locator('[data-act=close]').click(); else await w.locator('[data-sheet=left]').click();
      await wait(450);
    }
  };
  // a) agenda: ficha do item → "Ver local"
  const visitKey = await page.evaluate(async () => { const { state } = await import('./js/store.js'); const v = state.visits.find((x) => x.start > Date.now()); return `visit:${v.id}`; });
  await page.evaluate(async (k) => { (await import('./js/sheets.js')).openOccurrenceSheet(k); }, visitKey); await wait(700);
  await top().locator('[data-act=open-place]').click();
  await opened('Agenda → ficha do item → "Ver local"');
  // b) Explorar → Locais → linha
  await page.click('.tab[data-tab=explore]'); await wait(400);
  await page.locator('[data-pane=places] .row', { hasText: 'Bar sem foto' }).locator('.row-main').click();
  await opened('Explorar → Locais');
  // c) Explorar → Avaliação → ♥ Date → linha (a aba Favoritos saiu na v25; este é o caminho dela agora)
  await page.locator('[data-pane=places] [data-fdrop=mark]').click(); await wait(250);
  await page.locator('[data-pane=places] .fmenu [data-chip=date]').click(); await wait(250);
  await page.locator('[data-pane=places] [data-fclose]').click(); await wait(200);
  await page.locator('[data-pane=places] .row', { hasText: 'Ilha de Paquetá' }).locator('.row-main').click();
  await opened('Explorar → Avaliação → ♥ Date');
  await page.locator('[data-pane=places] [data-act=clear-facets]').click(); await wait(250);
  // d) Histórico → ⓘ → "Ver local"
  await page.click('.tab[data-tab=history]'); await wait(400);
  await page.locator('[data-view=history] .hrow').first().click(); await wait(500);
  if (await page.locator('.as-wrap.open').count() === 0) await page.locator('[data-view=history] .hrow .info-btn').first().click();
  await wait(400);
  await page.locator('.as-wrap.open .as-btn', { hasText: 'Ver local' }).click();
  await opened('Histórico → "Ver local"');
  // e) agenda: tocar no bloco da visita → ficha → "Ver local" (o caminho do seu print)
  await page.click('.tab[data-tab=agenda]'); await wait(400);
  const dayKey = await page.evaluate(async (k) => { const { state } = await import('./js/store.js'); const t = await import('./js/time.js'); return t.dateKey(state.visits.find((v) => `visit:${v.id}` === k).start); }, visitKey);
  await page.locator('[data-ref=jump]').fill(dayKey); await wait(500);
  await page.locator(`.tl-b[data-key="${visitKey}"]`).click(); await wait(800);
  await top().locator('[data-act=open-place]').click();
  await opened('Agenda → bloco da visita → "Ver local"');

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
