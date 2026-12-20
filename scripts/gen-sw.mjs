// Génère docs/sw.js après la compilation : liste des fichiers à mettre en cache + version unique.
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';

const out = 'docs';
const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== 'maquette') walk(p); }
    else if (f !== 'sw.js') files.push(relative(out, p).split('\\').join('/'));
  }
})(out);
const hash = createHash('sha256');
for (const f of files.sort()) hash.update(f).update(readFileSync(join(out, f)));
const version = hash.digest('hex').slice(0, 12);
const urls = ['./', ...files.filter(f => f !== 'index.html')];

writeFileSync(join(out, 'sw.js'), `// Généré automatiquement. Version ${version}
const CACHE = 'budget-${version}';
const URLS = ${JSON.stringify(urls)};
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(URLS))); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('budget-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') { e.respondWith(caches.match('./', { ignoreSearch: true }).then(r => r || fetch(req))); return; }
  e.respondWith(caches.match(req).then(r => r || fetch(req)));
});
`);
// Fichier .nojekyll : GitHub Pages sert les fichiers tels quels
writeFileSync(join(out, '.nojekyll'), '');
console.log(`sw.js : ${urls.length} fichiers, version ${version}`);
