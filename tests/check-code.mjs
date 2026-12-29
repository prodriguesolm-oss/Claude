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
