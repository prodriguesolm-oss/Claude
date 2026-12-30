// Checagem do código antes de publicar (pega erros que só apareceriam ao tocar num botão):
//  1) todo nome importado existe no arquivo de onde vem;
//  2) nenhum nome usado sem estar definido (ESLint, regra no-undef) — ex.: o "Ver local" da v18.
// Uso: npm run check   (o ESLint é baixado na hora pelo npx, se preciso)
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, normalize } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = [...readdirSync(join(root, 'js')).map((f) => `js/${f}`), ...readdirSync(join(root, 'js/views')).map((f) => `js/views/${f}`)].filter((f) => f.endsWith('.js'));
const exportsOf = new Map();
for (const f of files) {
  const s = readFileSync(join(root, f), 'utf8');
  const names = new Set([...s.matchAll(/export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));
  for (const m of s.matchAll(/export\s*\{([^}]*)\}/g)) for (const x of m[1].split(',')) if (x.trim()) names.add(x.trim().split(/\s+as\s+/).pop());
  exportsOf.set(normalize(f), names);
}
let bad = 0;
for (const f of files) {
  const s = readFileSync(join(root, f), 'utf8');
  for (const m of s.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    const target = normalize(join(dirname(f), m[2]));
    const names = exportsOf.get(target);
    if (!names) { console.log(`✗ ${f}: importa de ${m[2]}, que não existe`); bad++; continue; }
    for (const x of m[1].split(',')) {
      const name = x.trim().split(/\s+as\s+/)[0];
      if (name && !names.has(name)) { console.log(`✗ ${f}: importa "${name}", que ${m[2]} não exporta`); bad++; }
    }
  }
}
console.log(bad ? `${bad} importação(ões) quebrada(s)` : '✓ importações: todas existem');

// 2b) ícones: nenhum nome repetido (um ícone novo com o nome de um que já existe trocaria o desenho do antigo
//     em todo o app — aconteceu com "history", que é o ícone da aba Histórico)
{
  const src = readFileSync(join(root, 'js/icons.js'), 'utf8');
  const names = [...src.matchAll(/^\s{2}([A-Za-z0-9_]+):\s*'/gm)].map((m) => m[1]);
  const dup = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
  for (const n of dup) console.log(`✗ js/icons.js: o ícone "${n}" aparece mais de uma vez (o último apaga o primeiro)`);
  bad += dup.length;
  console.log(dup.length ? '✗ ícones repetidos' : `✓ ícones: ${names.length}, nenhum repetido`);
}

// 3) offline: todo arquivo que o app carrega (a partir de index.html e js/app.js) está na lista ASSETS do sw.js,
//    e todo item da lista existe — o service worker instala a versão inteira de uma vez (um que falte quebra o offline)
{
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const list = sw.slice(sw.indexOf('const ASSETS = ['), sw.indexOf('];', sw.indexOf('const ASSETS = [')));
  const assets = new Set([...list.matchAll(/'([^']+)'/g)].map((m) => normalize(m[1].replace(/^\.\//, '') || '.')));
  const loaded = new Set();
  const walk = (f) => {
    if (loaded.has(f)) return;
    loaded.add(f);
    const src = readFileSync(join(root, f), 'utf8');
    for (const m of src.matchAll(/(?:from\s*|import\s*\(\s*|^\s*import\s+)['"](\.[^'"]+)['"]/gm)) walk(normalize(join(dirname(f), m[1])));
  };
  walk('js/app.js');
  const page = readFileSync(join(root, 'index.html'), 'utf8');
  for (const m of page.matchAll(/(?:href|src)="([^"#?:]+)"/g)) loaded.add(normalize(m[1].replace(/^\.\//, '')));
  const missing = [...loaded].filter((f) => !assets.has(f));
  const ghost = [...assets].filter((f) => f !== '.' && (() => { try { readFileSync(join(root, f)); return false; } catch { return true; } })());
  for (const f of missing) console.log(`✗ sw.js: ${f} é carregado pelo app mas não está em ASSETS (quebraria o offline)`);
  for (const f of ghost) console.log(`✗ sw.js: ${f} está em ASSETS mas não existe (a instalação da versão falharia)`);
  bad += missing.length + ghost.length;
  console.log(missing.length || ghost.length ? '✗ lista offline (ASSETS) incompleta' : `✓ offline: os ${loaded.size} arquivos do app estão na lista do service worker`);
}
try {
  execFileSync('npx', ['--yes', 'eslint@9', '--no-config-lookup', '--rule', '{"no-undef":"error"}',
    '--parser-options', 'ecmaVersion:2023', '--parser-options', 'sourceType:module',
    '--global', 'window,document,navigator,location,localStorage,indexedDB,console,setTimeout,clearTimeout,setInterval,clearInterval,requestAnimationFrame,cancelAnimationFrame,performance,fetch,Request,Response,URL,Image,Audio,MediaRecorder,URLSearchParams,Blob,File,FileReader,FormData,Headers,Notification,crypto,caches,self,clients,atob,btoa,structuredClone,MutationObserver,IntersectionObserver,getComputedStyle,innerHeight,innerWidth,history,alert,confirm,HTMLElement,Event,CustomEvent,PushSubscription,ServiceWorkerRegistration,TextEncoder,TextDecoder,Intl,queueMicrotask,AbortController,DOMException,matchMedia,visualViewport,globalThis,Uint8Array,ArrayBuffer',
    'js', 'sw.js'], { cwd: root, stdio: 'inherit' });
  console.log('✓ nenhum nome indefinido');
} catch {
  console.log('✗ há nomes usados sem estar definidos (veja acima)');
  bad++;
}
process.exit(bad ? 1 : 0);
