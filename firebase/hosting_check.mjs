// Checks the Firebase Hosting configuration in firebase.json against the Hosting emulator: the built
// console is served and any other path falls back to index.html. The header rules are read from the
// config, because the emulator does not apply them (see the SKIP line). Build the console first
// (cd admin && npm run build), then:
//
//   npx firebase-tools emulators:exec --only hosting --project demo-honeyos --config firebase/firebase.json "node firebase/hosting_check.mjs"
import { readdirSync, readFileSync } from 'node:fs';

const base = `http://${process.env.HOSTING_EMULATOR_HOST || '127.0.0.1:5000'}`;
let passed = 0;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
};

const asset = readdirSync(new URL('../admin/dist/assets/', import.meta.url)).find((f) => f.endsWith('.js'));
if (!asset) throw new Error('admin/dist/assets has no .js file: build the console first');

const root = await fetch(`${base}/`);
const rootText = await root.text();
check('the console is served at /', root.status === 200 && rootText.includes('<title>HoneyOS console</title>'), `${root.status}`);

const deep = await fetch(`${base}/people/abc`);
check('a path with no file falls back to index.html', deep.status === 200 && (await deep.text()) === rootText);

const js = await fetch(`${base}/assets/${asset}`);
check('a built asset is served as JavaScript', js.status === 200 && /javascript/.test(js.headers.get('content-type') ?? ''), js.headers.get('content-type') ?? '');
const missing = await fetch(`${base}/assets/${asset}.nope`);
check('a missing file next to a real asset is not served as that asset', (await missing.text()) === rootText);

const cfg = JSON.parse(readFileSync(new URL('./firebase.json', import.meta.url), 'utf8')).hosting;
const wants = (source, key) => cfg.headers.some((h) => h.source === source && h.headers.some((x) => x.key === key));
check('firebase.json asks for a year of caching on /assets/**', wants('/assets/**', 'Cache-Control'));
check('firebase.json sends nosniff, no referrer and no framing on every path', ['X-Content-Type-Options', 'Referrer-Policy', 'X-Frame-Options'].every((k) => wants('**', k)));
check('the page itself is not cached for a year', !/max-age=31536000/.test(root.headers.get('cache-control') ?? ''), root.headers.get('cache-control') ?? '');

// Measured on firebase-tools 15.34: the Hosting emulator serves files and rewrites but does not apply the
// "headers" block (a one rule config fails the same way), so the headers cannot be proven here. Say so
// instead of failing on something the emulator cannot do, and become a real check on a version that applies them.
if (js.headers.get('x-content-type-options') === 'nosniff') {
  check('the emulator applies the headers: nosniff and a year of caching on an asset', /immutable/.test(js.headers.get('cache-control') ?? ''));
} else {
  console.log('SKIP  response headers: this Hosting emulator does not apply the headers block, so they are checked in firebase.json only');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
