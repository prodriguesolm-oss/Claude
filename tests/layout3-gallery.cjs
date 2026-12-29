// Layout 3 — Explorar em cartões grandes com foto (a "galeria"), no iPhone emulado:
//  1) Locais e Eventos viram uma grade de 2 colunas de cartões: foto 4:3 em cima, nome, região, selos e idas;
//     títulos de seção e avisos continuam na largura toda; sem divisórias de linha
//  2) a foto do cartão vira a foto cheia do local (a miniatura gravada tem 192px e fica borrada), só para os cartões
//     na tela ou até 1 tela à frente, no máximo 4 carregando ao mesmo tempo; a lista redesenhada (ex.: tocar na ★)
//     já nasce com as fotos cheias (nenhum quadro com a miniatura)
//  3) os botões ★ 👍 ♥ ✓ (grupo de vidro sobre a foto, alvos ≥ 36px) e o toque no cartão continuam funcionando
//  4) Eventos usam a foto do local; local sem foto = degradê grande com as iniciais
//  5) Layouts 1 e 2 não mudam (as linhas continuam linhas, com a miniatura)
// Uso: python3 -m http.server 8765  (na raiz do projeto)  e depois:  node tests/layout3-gallery.cjs
//      (APP_URL=http://localhost:8765/ — o teste abre ?layout=3, ?layout=2 e ?layout=1 sozinho)
const { chromium, devices } = require('playwright');
const path = require('path');
const os = require('os');
const fs = require('fs');
const SHOTS = process.env.SHOTS_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'agentonator-l3-gallery-'));
const BASE = (process.env.APP_URL || 'http://localhost:8765/').replace(/[?#].*$/, '');
const J = JSON.stringify;
function assert(c, m) { if (!c) throw new Error('ASSERT: ' + m); console.log('  ✓', m); }
const near = (a, b, tol = 1.5) => Math.abs(a - b) <= tol;

// conta, na página, quantas leituras de foto (IndexedDB) e decodificações estão acontecendo ao mesmo tempo,
// e anota se algum cartão novo apareceu com a miniatura depois de a foto cheia já ter sido mostrada
function instrument() {
  const s = { now: 0, max: 0, total: 0, dnow: 0, dmax: 0, fades: 0 };
  window.__g = s;
  const get = IDBObjectStore.prototype.get;
  IDBObjectStore.prototype.get = function (...a) {
    const r = get.apply(this, a);
    if (this.name === 'photos') {
      s.now++; s.total++; s.max = Math.max(s.max, s.now);
      const done = () => { s.now--; };
      r.addEventListener('success', done); r.addEventListener('error', done);
    }
    return r;
  };
  const decode = HTMLImageElement.prototype.decode;
  HTMLImageElement.prototype.decode = function (...a) {
    s.dnow++; s.dmax = Math.max(s.dmax, s.dnow);
    return decode.apply(this, a).finally(() => { s.dnow--; });
  };
  new MutationObserver((recs) => {
    for (const r of recs) for (const n of r.addedNodes) if (n.nodeType === 1 && n.classList.contains('g-fade')) s.fades++;
  }).observe(document, { childList: true, subtree: true });
}

// dados: 22 locais com foto de verdade (JPEG desenhado num canvas, 1200×900 ou 900×1200, pelo mesmo caminho do
// cadastro: processPhoto(arquivo) + savePlace(local, foto)), 2 sem foto, visitas e eventos
async function seed() {
  const s = await import('./js/store.js');
  const t = await import('./js/time.js');
  const { processPhoto } = await import('./js/photo.js');
  await s.updateSettings({ installHintDismissed: true, lastBackupAt: Date.now() });
  const T = t.startOfDay(Date.now());
  const at = (d, h, m = 0) => t.addDays(T, d) + (h * 60 + m) * 60000;
  const scene = (w, h, hue, label) => new Promise((res) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, `hsl(${hue} 70% 60%)`); sky.addColorStop(1, `hsl(${hue + 50} 65% 45%)`);
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    g.fillStyle = `hsl(${hue + 150} 40% 30%)`; g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += w / 20) g.lineTo(x, h * 0.6 - Math.sin(x / 90 + hue) * h * 0.08);
    g.lineTo(w, h); g.fill();
    g.fillStyle = '#fff'; g.font = '600 48px sans-serif'; g.fillText(label, 40, h - 60);
    c.toBlob((b) => res(new File([b], 'foto.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.9);
  });
  const names = ['Bar Astor', 'Ilha de Paquetá', 'Museu do Amanhã', 'Pedra da Gávea', 'Confeitaria Colombo', 'Mirante Dona Marta',
    'Parque Lage', 'Bar do Mineiro', 'Jardim Botânico', 'Pão de Açúcar', 'CCBB Rio', 'Feira de São Cristóvão', 'Arpoador',
    'Aterro do Flamengo', 'Real Gabinete Português de Leitura', 'Vista Chinesa', 'Forte de Copacabana', 'Museu de Arte do Rio',
    'Praia Vermelha', 'Bar Urca', 'Casa Daros', 'Ilha Fiscal'];
  const cats = ['bares', 'aventura', 'cultura', 'aventura', 'bares', 'aventura', 'cultura', 'bares', 'aventura', 'aventura', 'cultura'];
  const zs = await s.saveRegion({ name: 'Zona Sul', kind: 'region' });
  const ids = {};
  for (const [i, name] of names.entries()) {
    const photo = await processPhoto(await scene(i % 5 === 2 ? 900 : 1200, i % 5 === 2 ? 1200 : 900, (i * 37) % 360, name));
    const p = await s.savePlace({ name, category: cats[i % cats.length], regionId: i % 2 ? zs.id : null, favorite: i === 0, liked: i === 0 }, photo);
    ids[name] = p.id;
  }
  ids['Theatro Municipal'] = (await s.savePlace({ name: 'Theatro Municipal', category: 'cultura' })).id; // sem foto
  ids['Escadaria Selarón'] = (await s.savePlace({ name: 'Escadaria Selarón', category: 'cultura' })).id; // sem foto
  for (const d of [-40, -21, -9, -2]) await s.saveVisit({ placeId: ids['Bar Astor'], start: at(d, 20), end: at(d, 23) });
  await s.saveEvent({ name: 'Show no Circo Voador', placeId: ids['Bar Astor'], start: at(2, 21), end: at(2, 23), favorite: true });
  await s.saveEvent({ name: 'Concerto de Ano Novo', placeId: ids['Theatro Municipal'], start: at(3, 20), end: at(3, 22) });
  await s.saveEvent({ name: 'Trilha ao nascer do sol', placeId: ids['Pedra da Gávea'], start: null, end: null });
  return ids;
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  const newPage = async (opts = {}) => {
    const ctx = await browser.newContext({ ...devices['iPhone 15'], deviceScaleFactor: 2, locale: 'pt-BR', serviceWorkers: 'block', ...opts });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await page.addInitScript(instrument);
    return page;
  };
  const page = await newPage();
  const wait = (ms) => page.waitForTimeout(ms);
  const until = async (fn, arg, ms = 8000) => {
    const t0 = Date.now();
    for (;;) {
      const v = await page.evaluate(fn, arg);
      if (v) return v;
      if (Date.now() - t0 > ms) return v;
      await wait(80);
    }
  };
  const shot = (n) => page.screenshot({ path: path.join(SHOTS, `l3-gallery-${n}.png`) });

  await page.goto(`${BASE}?layout=3`, { waitUntil: 'networkidle' });
  await wait(400);
  const ids = await page.evaluate(seed);
  await page.reload({ waitUntil: 'networkidle' });
  await wait(500);
  assert(await page.evaluate(() => document.documentElement.dataset.layout) === '3', 'abriu no Layout 3');

  // ---------- 1) a grade ----------
  console.log('Explorar → Locais em cartões');
  await page.click('.tab[data-tab=explore]');
  const pane = page.locator('[data-pane=places]');
  const sec = page.locator('[data-view=explore]');
  // cada cartão: [nome, largura natural da img (0 = sem img), a src é a foto cheia?]
  const cards = (side) => page.evaluate(async (side) => {
    const s = await import('./js/store.js');
    const out = [];
    for (const row of document.querySelectorAll(`[data-pane=${side}] .list .row`)) {
      const img = row.querySelector('img.thumb');
      const name = row.querySelector('.row-title').textContent;
      let full = null;
      if (img) {
        const placeId = side === 'places' ? row.dataset.id : s.state.events.find((e) => e.id === row.dataset.id)?.placeId;
        const p = s.state.places.find((x) => x.id === placeId);
        full = img.getAttribute('src') === await s.getPhoto(s.mainPhotoId(p));
      }
      out.push({ name, w: img ? img.naturalWidth : 0, full });
    }
    return out;
  }, side);
  const upgradedFirst = await until(() => {
    const imgs = [...document.querySelectorAll('[data-pane=places] .list .row img.thumb')].slice(0, 4);
    return imgs.length === 4 && imgs.every((i) => i.naturalWidth > 192 && i.complete);
  });
  assert(upgradedFirst, 'os 4 primeiros cartões (na tela) trocaram a miniatura pela foto cheia');
  await wait(400); // termina o esmaecer
  await shot('1-locais');

  const geo = await page.evaluate(() => {
    const list = document.querySelector('[data-pane=places] .list');
    const group = list.querySelector('.group');
    const rows = [...group.querySelectorAll(':scope > .row')];
    const r = (el) => el.getBoundingClientRect();
    const [a, b, c] = rows.map(r);
    const img = rows[0].querySelector('img.thumb');
    const ir = r(img);
    const lr = r(list);
    const cs = getComputedStyle(list);
    return {
      display: getComputedStyle(group).display,
      cols: getComputedStyle(group).gridTemplateColumns.split(' ').length,
      groupBg: getComputedStyle(group).backgroundColor,
      a: [a.left, a.top, a.width, a.height], b: [b.left, b.top, b.width], c: [c.left, c.top],
      inner: lr.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), listLeft: lr.left + parseFloat(cs.paddingLeft),
      img: [ir.left, ir.top, ir.width, ir.height], fit: getComputedStyle(img).objectFit,
      border: parseFloat(getComputedStyle(rows[0]).borderLeftWidth),
      radius: getComputedStyle(rows[0]).borderTopLeftRadius, cardBg: getComputedStyle(rows[0]).backgroundColor,
      divider: getComputedStyle(rows[1], '::before').content,
      secW: r(list.querySelector('.sec-h')).width,
      title: [getComputedStyle(rows[0].querySelector('.row-title')).webkitLineClamp, getComputedStyle(rows[0].querySelector('.row-title')).whiteSpace],
    };
  });
  const colW = (geo.inner - 12) / 2;
  assert(geo.display === 'grid' && geo.cols === 2, `.group é uma grade de 2 colunas (${geo.display}, ${geo.cols})`);
  assert(geo.groupBg === 'rgba(0, 0, 0, 0)', 'sem fundo atrás dos cartões (o cartão tem o próprio fundo)');
  assert(near(geo.a[2], colW) && near(geo.b[2], colW), `cartões com metade da largura (${geo.a[2].toFixed(1)}px ≈ ${colW.toFixed(1)}px)`);
  assert(near(geo.a[1], geo.b[1]) && near(geo.b[0] - (geo.a[0] + geo.a[2]), 12), `lado a lado, 12px de espaço (${(geo.b[0] - geo.a[0] - geo.a[2]).toFixed(1)}px)`);
  assert(near(geo.c[0], geo.a[0]) && near(geo.c[1] - (geo.a[1] + geo.a[3]), 12), 'o 3º cartão vai para a linha de baixo, 12px abaixo');
  assert(near(geo.a[0], geo.listLeft), 'a grade usa a largura toda da lista');
  assert(near(geo.img[2], geo.a[2] - 2 * geo.border, 0.5) && near(geo.img[3], geo.img[2] * 0.75, 0.5) && near(geo.img[1], geo.a[1] + geo.border, 0.5), `foto em cima, na largura do cartão, 4:3 (${geo.img[2].toFixed(1)}×${geo.img[3].toFixed(1)})`);
  assert(geo.fit === 'cover', 'foto em object-fit: cover');
  assert(geo.radius === '18px' && geo.cardBg === 'rgb(28, 28, 30)', 'cartão com cantos de 18px e fundo var(--card)');
  assert(geo.divider === 'none', 'sem divisória entre as linhas');
  assert(near(geo.secW, geo.inner, 16), `título de seção na largura toda, fora da grade (${geo.secW.toFixed(0)}px)`);
  assert(geo.title[0] === '2' && geo.title[1] === 'normal', 'nome em até 2 linhas');

  // ---------- 2) fotos cheias, só perto da tela, 4 por vez ----------
  console.log('Fotos cheias');
  // (antes de qualquer leitura feita pelo próprio teste)
  const lazy = await page.evaluate(() => ({ g: { ...window.__g }, last: [...document.querySelectorAll('[data-pane=places] .list .row img.thumb')].pop().naturalWidth }));
  let list = await cards('places');
  const withPhoto = list.filter((x) => x.w > 0);
  assert(withPhoto.length === 22 && list.length === 24, `24 cartões, 22 com foto (${list.length}, ${withPhoto.length})`);
  const firstFour = list.slice(0, 4);
  assert(firstFour.every((x) => x.w >= 900 && x.full), `os da tela mostram a foto cheia (${firstFour.map((x) => x.w).join(', ')}px de largura)`);
  assert(lazy.last === 192, 'o último cartão (bem abaixo, a mais de 1 tela) continua com a miniatura até chegar perto');
  assert(lazy.g.total < 22, `só leu as fotos perto da tela (${lazy.g.total} de 22)`);
  assert(lazy.g.max <= 4 && lazy.g.dmax <= 4, `no máximo 4 carregando ao mesmo tempo (leituras: ${lazy.g.max}, decodificações: ${lazy.g.dmax})`);
  assert(lazy.g.max >= 2, 'carrega em paralelo (mais de 1 ao mesmo tempo)');
  assert(lazy.g.fades >= 1, 'na tela, a foto cheia entra esmaecendo por cima da miniatura');
  assert(await page.locator('.g-fade').count() === 0, 'a camada do esmaecer sai depois (não fica nada a mais no cartão)');
  const bg = await page.evaluate(() => [...document.querySelectorAll('[data-pane=places] .list .row img.thumb')].slice(0, 4).map((i) => [i.style.backgroundImage.startsWith('url("data:image/jpeg;base64,'), i.style.backgroundSize, i.naturalWidth, i.naturalHeight]));
  // a miniatura é o quadrado do meio da foto: na foto deitada (4:3) ela cobre 75% da largura; na de pé, 100%
  assert(bg.every(([ok, size, w, h]) => ok && / auto$/.test(size) && near(parseFloat(size), w > h ? 75 : 100, 0.01)), `a miniatura fica de fundo, cobrindo o mesmo pedaço da foto cheia (nunca um quadro em branco): ${bg.map((x) => x[1]).join(', ')}`);

  // rolar até o fim: os de baixo também trocam
  await sec.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  assert(await until(() => [...document.querySelectorAll('[data-pane=places] .list .row img.thumb')].pop().naturalWidth > 192), 'rolando até o fim, o último cartão também ganha a foto cheia');
  await wait(400);
  await shot('2-locais-fim');
  await sec.evaluate((el) => { el.scrollTop = 0; });
  await wait(300);

  // ---------- 3) botões e toque no cartão ----------
  console.log('Botões ★ 👍 ♥ ✓ e toque no cartão');
  const card = (name) => pane.locator('.list .row', { hasText: name }).first();
  const tg = await card('Ilha de Paquetá').evaluate((row) => {
    const img = row.querySelector('img.thumb').getBoundingClientRect();
    const g = row.querySelector('.tgls.v');
    const gr = g.getBoundingClientRect();
    const bs = [...g.querySelectorAll('.tgl')].map((b) => b.getBoundingClientRect());
    return { acts: [...g.querySelectorAll('.tgl')].map((b) => b.dataset.act), inside: gr.top >= img.top && gr.bottom <= img.bottom + 0.5 && gr.left >= img.left && gr.right <= img.right, low: img.bottom - gr.bottom, row: bs.every((b) => Math.abs(b.top - bs[0].top) < 0.5), min: Math.min(...bs.map((b) => Math.min(b.width, b.height))), glass: getComputedStyle(g).backdropFilter || getComputedStyle(g).webkitBackdropFilter };
  });
  assert(J(tg.acts) === J(['fav', 'opinion', 'date', 'visited']), 'os mesmos 4 botões: ★ favorito, 👍 avaliação, ♥ Date, ✓ visitado');
  assert(tg.inside && tg.low > 0 && tg.low < 12, `grupo sobre a foto, no pé dela (${tg.low.toFixed(1)}px da borda)`);
  assert(tg.row && tg.min >= 36, `lado a lado, alvos de pelo menos 36px (${tg.min.toFixed(1)}px)`);
  assert(/blur/.test(tg.glass || ''), 'grupo de vidro (desfoque por trás)');
  const P = (id) => page.evaluate(async (id) => { const { state } = await import('./js/store.js'); const p = state.places.find((x) => x.id === id); return { favorite: !!p.favorite, liked: !!p.liked, disliked: !!p.disliked, isDate: !!p.isDate, visited: !!p.visited }; }, id);
  // a lista redesenhada já nasce com as fotos cheias: confere a src de cada cartão novo assim que ele entra no DOM
  // (o observador da galeria roda antes deste, porque foi criado antes) — e se algum na tela ainda é a miniatura
  const watchRerender = () => page.evaluate(async () => {
    const { state } = await import('./js/store.js');
    const thumbs = new Set(state.places.map((p) => p.thumb).filter(Boolean));
    const upgraded = new Set(); // locais cujo cartão já estava com a foto cheia antes do redesenho
    for (const i of document.querySelectorAll('[data-pane=places] .list .row img.thumb')) {
      i.__seen = true;
      if (i.naturalWidth > 192) upgraded.add(i.closest('.row').dataset.id);
    }
    window.__re = { added: 0, thumbs: 0, onScreen: 0 };
    const mo = new MutationObserver(() => {
      for (const img of document.querySelectorAll('[data-pane=places] .list .row img.thumb')) {
        if (img.__seen) continue;
        img.__seen = true;
        window.__re.added++;
        const r = img.getBoundingClientRect();
        if (r.bottom <= 0 || r.top >= innerHeight || !upgraded.has(img.closest('.row').dataset.id)) continue;
        window.__re.onScreen++;
        if (thumbs.has(img.getAttribute('src'))) window.__re.thumbs++;
      }
    });
    mo.observe(document.querySelector('[data-view=explore]'), { childList: true, subtree: true });
    window.__reStop = () => mo.disconnect();
  });
  const onScreenUpgraded = () => [...document.querySelectorAll('[data-pane=places] .list .row img.thumb')].filter((i) => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }).every((i) => i.naturalWidth > 192);
  await card('Ilha de Paquetá').scrollIntoViewIfNeeded();
  assert(await until(onScreenUpgraded), 'rolando até um cartão do meio, os da tela ganham a foto cheia');
  await watchRerender();
  await card('Ilha de Paquetá').locator('[data-act=fav]').click();
  await wait(250);
  const fv = await P(ids['Ilha de Paquetá']);
  assert(fv.favorite === true && fv.liked === true, '★ no cartão marca o favorito (e o 👍 junto, como nas linhas)');
  const re = await page.evaluate(() => window.__re);
  assert(re.added >= 20 && re.onScreen >= 4 && re.thumbs === 0, `a lista foi redesenhada (${re.added} cartões novos, ${re.onScreen} na tela) e nenhum apareceu com a miniatura`);
  assert(await card('Ilha de Paquetá').locator('.tgl.star.on').count() === 1, 'a ★ fica acesa (amarela) no cartão');
  list = await cards('places');
  assert(list.slice(0, 4).every((x) => x.w >= 900 && x.full), 'depois do redesenho, os cartões continuam com a foto cheia');
  await card('Ilha de Paquetá').locator('[data-act=opinion]').click(); await wait(200);
  const op = await P(ids['Ilha de Paquetá']);
  assert(op.disliked === true && op.liked === false && op.favorite === false, '👍 no cartão: Não gostei (e sai dos favoritos — o ciclo de sempre)');
  assert(await card('Ilha de Paquetá').locator('.tgl.like.on.dislike').count() === 1, 'o botão mostra o 👎 aceso');
  await card('Ilha de Paquetá').locator('[data-act=opinion]').click(); await wait(200);
  const op2 = await P(ids['Ilha de Paquetá']);
  assert(!op2.disliked && !op2.liked, '👍 de novo: sem avaliação');
  await card('Ilha de Paquetá').locator('[data-act=opinion]').click(); await wait(200);
  assert((await P(ids['Ilha de Paquetá'])).liked === true, '👍 mais uma vez: Gostei');
  await card('Ilha de Paquetá').locator('[data-act=date]').click(); await wait(200);
  assert((await P(ids['Ilha de Paquetá'])).isDate === true, '♥ no cartão marca Date');
  await card('Ilha de Paquetá').locator('[data-act=visited]').click(); await wait(300);
  assert((await P(ids['Ilha de Paquetá'])).visited === true, '✓ no cartão marca como visitado');
  const where = await page.evaluate(() => { const row = [...document.querySelectorAll('[data-pane=places] .list .row')].find((r) => r.textContent.includes('Ilha de Paquetá')); let h = row.parentElement.previousElementSibling; return h?.textContent || ''; });
  assert(/Visitados/.test(where) && !/Não/.test(where), `o cartão foi para "Visitados" (${where.replace(/\s+/g, ' ').trim()})`);
  await page.evaluate(() => window.__reStop());
  await card('Ilha de Paquetá').scrollIntoViewIfNeeded();
  assert(await until(() => { const row = [...document.querySelectorAll('[data-pane=places] .list .row')].find((r) => r.textContent.includes('Ilha de Paquetá')); return row.querySelector('img.thumb').naturalWidth > 192; }), 'no lugar novo, o cartão continua com a foto cheia');
  await wait(300);
  await shot('3-visitado');
  await card('Ilha de Paquetá').locator('[data-act=visited]').click(); await wait(300); // volta como estava
  await sec.evaluate((el) => { el.scrollTop = 0; }); await wait(200);

  // tocar no cartão (fora dos botões) abre a ficha do local
  await card('Bar Astor').locator('.row-title').click();
  await page.waitForSelector('.sheet-wrap.open .place-sheet', { timeout: 4000 });
  assert(await page.locator('.sheet-wrap.open .place-sheet').count() === 1, 'tocar no cartão abre a ficha do local');
  assert(/Bar Astor/.test(await page.locator('.sheet-wrap.open .pd-name').innerText()), 'a ficha é a do local tocado');
  await page.locator('.sheet-wrap.open [data-act=close]').click(); await wait(600);
  await card('Bar Astor').locator('img.thumb').click({ position: { x: 40, y: 30 } });
  await page.waitForSelector('.sheet-wrap.open .place-sheet', { timeout: 4000 });
  assert(true, 'tocar na foto (fora do grupo de botões) também abre a ficha');
  await page.locator('.sheet-wrap.open [data-act=close]').click(); await wait(600);
  // os números de idas aparecem no cartão
  const stats = (await card('Bar Astor').locator('.row-stats').innerText()).replace(/\s+/g, ' ').trim();
  assert(/^4 visitas 12h última há 2 dias$/.test(stats), `as idas no cartão: ${stats}`);

  // local sem foto: degradê grande com as iniciais
  const ph = await card('Theatro Municipal').evaluate((row) => { const t = row.querySelector('.thumb'); const r = t.getBoundingClientRect(); return { tag: t.tagName, ph: t.classList.contains('ph'), text: t.textContent.trim(), w: r.width, h: r.height, fs: parseFloat(getComputedStyle(t).fontSize), bg: getComputedStyle(t).backgroundImage }; });
  assert(ph.tag === 'DIV' && ph.ph && ph.text === 'TM' && near(ph.h, ph.w * 0.75, 1) && ph.fs >= 34 && /gradient/.test(ph.bg), `local sem foto: degradê do tamanho da foto, com as iniciais grandes (${ph.text}, ${ph.fs}px)`);

  // busca sem resultado: o aviso continua na largura toda
  await pane.locator('input[name=q]').fill('xyzxyz'); await wait(250);
  const noteW = await pane.locator('.list > .note').evaluate((n) => n.getBoundingClientRect().width);
  assert(near(noteW, geo.inner, 2), `"Nada encontrado" na largura toda (${noteW.toFixed(0)}px)`);
  await pane.locator('input[name=q]').fill('bar'); await wait(300);
  const found = await page.evaluate(() => { const g = document.querySelector('[data-pane=places] .list > .group'); return [getComputedStyle(g).display, g.children.length]; });
  assert(found[0] === 'grid' && found[1] >= 2, `resultados da busca também em cartões (${found[1]})`);
  assert(await until(() => [...document.querySelectorAll('[data-pane=places] .list .row img.thumb')].every((i) => i.naturalWidth > 192)), 'e com a foto cheia');
  await pane.locator('[data-act=clear-q]').click(); await wait(250);

  // ---------- 4) Eventos ----------
  console.log('Explorar → Eventos em cartões');
  await page.click('[data-act=side][data-side=events]:visible');
  const ev = page.locator('[data-pane=events]');
  assert(await until(() => { const imgs = [...document.querySelectorAll('[data-pane=events] .list .row img.thumb')]; return imgs.length === 2 && imgs.every((i) => i.naturalWidth > 192); }), 'eventos com a foto cheia do local deles');
  const evl = await cards('events');
  assert(evl.filter((x) => x.w).every((x) => x.full), 'é exatamente a foto principal do local do evento');
  const evGeo = await page.evaluate(() => { const g = document.querySelector('[data-pane=events] .list .group'); const rows = [...g.querySelectorAll('.row')].map((r) => r.getBoundingClientRect()); return [getComputedStyle(g).display, rows.length, Math.abs(rows[0].top - rows[1].top) < 1]; });
  assert(evGeo[0] === 'grid' && evGeo[2], `eventos também numa grade de 2 colunas (${evGeo[1]} cartões)`);
  const evPh = await ev.locator('.list .row', { hasText: 'Concerto de Ano Novo' }).locator('.thumb').evaluate((t) => [t.classList.contains('ph'), t.textContent.trim()]);
  assert(evPh[0] && evPh[1] === 'TM', 'evento num local sem foto: as iniciais do local');
  await wait(400);
  await shot('4-eventos');
  const E = (name) => page.evaluate(async (name) => { const { state } = await import('./js/store.js'); const e = state.events.find((x) => x.name === name); return { favorite: !!e.favorite, status: e.status }; }, name);
  await ev.locator('.list .row', { hasText: 'Trilha ao nascer do sol' }).locator('[data-act=fav]').click(); await wait(250);
  assert((await E('Trilha ao nascer do sol')).favorite === true, '★ no cartão do evento');
  await ev.locator('.list .row', { hasText: 'Trilha ao nascer do sol' }).locator('[data-act=event-done]').click(); await wait(300);
  assert((await E('Trilha ao nascer do sol')).status === 'done', '✓ no cartão do evento marca como feito');
  await ev.locator('.list .row', { hasText: 'Trilha ao nascer do sol' }).locator('[data-act=event-done]').click(); await wait(300);
  await ev.locator('.list .row', { hasText: 'Show no Circo Voador' }).locator('.row-title').click();
  await page.waitForSelector('.sheet-wrap.open', { timeout: 4000 });
  assert(/evento/i.test(await page.locator('.sheet-wrap.open .sheet-head').innerText()), 'tocar no cartão do evento abre o evento');
  await page.locator('.sheet-wrap.open [data-sheet=left]').click(); await wait(600);
  if (await page.locator('.alert-wrap.open').count()) { await page.locator('.alert-wrap.open .alert-btn').first().click(); await wait(400); }
  await page.click('[data-act=side][data-side=places]:visible'); await wait(300);

  // ---------- 5) "Reduzir movimento": troca direta, sem esmaecer ----------
  console.log('Reduzir movimento');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload({ waitUntil: 'networkidle' });
  await wait(300);
  await page.click('.tab[data-tab=explore]');
  assert(await until(() => [...document.querySelectorAll('[data-pane=places] .list .row img.thumb')].slice(0, 4).every((i) => i.naturalWidth > 192)), 'com "Reduzir movimento" a foto cheia também entra');
  assert(await page.evaluate(() => window.__g.fades) === 0, 'mas direto, sem esmaecer');
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // ---------- 6) Layouts 2 e 1 não mudam (mesmos dados) ----------
  for (const L of ['2', '1']) {
    console.log(`Layout ${L} não muda`);
    await page.goto(`${BASE}?layout=${L}`, { waitUntil: 'networkidle' });
    await wait(300);
    await page.click('.tab[data-tab=explore]');
    await wait(1500);
    const l2 = await page.evaluate(() => {
      const g = document.querySelector('[data-pane=places] .list .group');
      const row = g.querySelector('.row');
      const imgs = [...document.querySelectorAll('[data-pane=places] .list .row img.thumb')];
      return { layout: document.documentElement.dataset.layout, display: getComputedStyle(g).display, dir: getComputedStyle(row).flexDirection, thumbs: imgs.every((i) => i.naturalWidth === 192 && !i.style.backgroundImage), reads: window.__g.total, fades: window.__g.fades, n: imgs.length };
    });
    assert(l2.layout === L && l2.display !== 'grid' && l2.dir === 'row', `Layout ${L}: as linhas continuam linhas (${l2.display}, ${l2.dir})`);
    assert(l2.thumbs && l2.n > 4 && l2.reads === 0 && l2.fades === 0, `Layout ${L}: ${l2.n} linhas com a miniatura de sempre, sem carregar fotos cheias`);
    if (L === '2') await page.screenshot({ path: path.join(SHOTS, 'l3-gallery-5-layout2.png') });
  }

  console.log('\nCapturas em:', SHOTS);
  console.log('ERROS DE CONSOLE:', errors.length ? errors.join('\n') : 'nenhum');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
