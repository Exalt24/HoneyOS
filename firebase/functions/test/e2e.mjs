// End to end check of the Cloud Functions and the new security rules against the local emulators.
// No mocks: real sign-ups, real Firestore requests that go through the rules, real callable requests.
//
//   npm run test:e2e        (starts the auth, firestore and functions emulators, runs this, stops them)
//
// Every negative check has a positive control next to it, so a broken request cannot pass as a refusal.
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { applyDeltas } from '../lib/src/apply.js';

const PROJECT = 'demo-honeyos';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const FN = process.env.FUNCTIONS_EMULATOR_HOST || '127.0.0.1:5001';
const authBase = `http://${AUTH}/identitytoolkit.googleapis.com/v1`;
const fsBase = `http://${FS}/v1/projects/${PROJECT}/databases/(default)/documents`;
const run = Date.now().toString(36);

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
}

async function post(url, body, headers = {}) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function signUp(label) {
  const email = `${label}-${run}@honeyos.invalid`;
  const r = await post(`${authBase}/accounts:signUp?key=demo-api-key`, { email, password: 'check123', returnSecureToken: true });
  if (r.status !== 200) throw new Error(`signUp ${label}: ${JSON.stringify(r.json)}`);
  return { label, email, uid: r.json.localId, token: r.json.idToken };
}

// A fresh token carries the custom claims set since the last one.
async function freshToken(user) {
  const r = await post(`${authBase}/accounts:signInWithPassword?key=demo-api-key`, { email: user.email, password: 'check123', returnSecureToken: true });
  user.token = r.json.idToken;
}

async function fsCall(token, method, path, body) {
  const res = await fetch(`${fsBase}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const str = (v) => ({ stringValue: v });
const doc = (o) => ({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, str(v)])) });

async function callable(name, user, data = {}) {
  const headers = user ? { Authorization: `Bearer ${user.token}` } : {};
  const r = await post(`http://${FN}/${PROJECT}/us-central1/${name}`, { data }, headers);
  return { status: r.status, result: r.json?.result, error: r.json?.error?.status };
}

async function claimsOf(user) {
  const r = await post(`${authBase}/accounts:lookup?key=demo-api-key`, { idToken: user.token });
  const raw = r.json?.users?.[0]?.customAttributes;
  return raw ? JSON.parse(raw) : {};
}

async function waitFor(fn, label) {
  const until = Date.now() + 15000;
  while (Date.now() < until) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function stats(user, as = user) {
  const r = await fsCall(as.token, 'GET', `/userStats/${user.uid}`);
  if (r.status !== 200) return null;
  const f = r.json.fields ?? {};
  const n = (k) => Number(f[k]?.integerValue ?? f[k]?.doubleValue ?? 0);
  return { files: n('files'), folders: n('folders'), bytes: n('bytes') };
}

const u1 = await signUp('one');
const u2 = await signUp('two');
const u3 = await signUp('three');

// --- profiles (the console lists these) ---------------------------------------------------------
for (const [u, name] of [[u1, 'Ann'], [u2, 'Ben'], [u3, 'Cy']]) {
  const r = await fsCall(u.token, 'PATCH', `/users/${u.uid}`, doc({ name, profile_picture: 'x' }));
  check(`profile created for ${name}`, r.status === 200, JSON.stringify(r.json).slice(0, 120));
}

// --- the first administrator: two callers at the same moment, exactly one wins -------------------
const [c1, c2] = await Promise.all([callable('claimFirstAdmin', u1), callable('claimFirstAdmin', u2)]);
const winners = [c1, c2].filter((c) => c.status === 200);
const losers = [c1, c2].filter((c) => c.status === 409);
check('two simultaneous claims: exactly one wins and one is refused as already claimed', winners.length === 1 && losers.length === 1, JSON.stringify([c1.status, c2.status]));
const admin = c1.status === 200 ? u1 : u2;
const member = admin === u1 ? u2 : u1;
await freshToken(admin);
await freshToken(member);
check('the winner now carries the admin claim', (await claimsOf(admin)).role === 'admin');
check('the loser carries no role', (await claimsOf(member)).role === undefined);
check('a later claim from a third person is refused', (await callable('claimFirstAdmin', u3)).status === 409);
check('a claim with no sign-in is refused', (await callable('claimFirstAdmin', null)).status === 401);

// --- counters from the trigger --------------------------------------------------------------------
const mk = (u, id, f) => fsCall(u.token, 'PATCH', `/FileSystem/${id}`, doc({ userId: u.uid, path: '/FileSystem/disk-C', ...f }));
const id = (s) => `${s}-${run}`;
await fsCall(u3.token, 'PATCH', '/FileSystem/disk-C', doc({ name: 'C', path: '/FileSystem', type: 'disk' })); // may already exist
check('a folder is created', (await mk(u3, id('d1'), { name: 'docs', type: 'folder' })).status === 200);
check('a file is created', (await mk(u3, id('f1'), { name: 'a.txt', type: 'file', content: 'hello' })).status === 200);
check('a second file is created', (await mk(u3, id('f2'), { name: 'b.txt', type: 'file', content: 'abc' })).status === 200);
check('trigger: 2 files, 1 folder, 8 bytes', !!(await waitFor(async () => { const s = await stats(u3); return s && s.files === 2 && s.folders === 1 && s.bytes === 8 ? s : null; }, 'counters after create')));
await mk(u3, id('f1'), { name: 'a.txt', type: 'file', content: 'hello world' });
check('trigger: an edit changes only the bytes (14)', !!(await waitFor(async () => { const s = await stats(u3); return s && s.files === 2 && s.bytes === 14 ? s : null; }, 'counters after edit')));
await fsCall(u3.token, 'DELETE', `/FileSystem/${id('f2')}`);
check('trigger: a delete takes the file back out', !!(await waitFor(async () => { const s = await stats(u3); return s && s.files === 1 && s.bytes === 11 ? s : null; }, 'counters after delete')));

// --- a repeated delivery changes nothing ---------------------------------------------------------
initializeApp({ projectId: PROJECT });
const db = getFirestore();
const before = await stats(u3);
const first = await applyDeltas(db, `repeat-${run}`, [{ uid: u3.uid, files: 5, folders: 0, bytes: 0 }]);
const mid = await stats(u3, admin);
const again = await applyDeltas(db, `repeat-${run}`, [{ uid: u3.uid, files: 5, folders: 0, bytes: 0 }]);
const after = await stats(u3, admin);
check('first delivery of an event id applies', first === true && mid.files === before.files + 5, JSON.stringify(mid));
check('the same event id delivered again is ignored', again === false && after.files === mid.files, JSON.stringify(after));

// --- the new rules --------------------------------------------------------------------------------
check('a person reads their own counters', (await stats(u3)) !== null);
check('a person cannot read someone else\'s counters', (await stats(u3, member)) === null);
check('an administrator reads anyone\'s counters', (await stats(u3, admin)) !== null);
check('no one can write counters from a client', (await fsCall(u3.token, 'PATCH', `/userStats/${u3.uid}`, { fields: { files: { integerValue: '999' } } })).status === 403);
check('the first-admin marker is closed to clients', (await fsCall(admin.token, 'GET', '/meta/firstAdmin')).status === 403);

// --- setUserRole -----------------------------------------------------------------------------------
check('setUserRole with no sign-in is refused', (await callable('setUserRole', null, { uid: u3.uid, role: 'admin' })).status === 401);
check('setUserRole by a member is refused', (await callable('setUserRole', member, { uid: u3.uid, role: 'admin' })).error === 'PERMISSION_DENIED');
check('setUserRole on yourself is refused', (await callable('setUserRole', admin, { uid: admin.uid, role: 'member' })).error === 'FAILED_PRECONDITION');
check('setUserRole with a role outside the list is refused', (await callable('setUserRole', admin, { uid: u3.uid, role: 'owner' })).error === 'INVALID_ARGUMENT');
check('setUserRole with no uid is refused', (await callable('setUserRole', admin, { role: 'member' })).error === 'INVALID_ARGUMENT');
const ok = await callable('setUserRole', admin, { uid: u3.uid, role: 'admin' });
check('setUserRole by an administrator succeeds (positive control)', ok.status === 200 && ok.result?.role === 'admin', JSON.stringify(ok));
await freshToken(u3);
check('the new role is in the person\'s token after a refresh', (await claimsOf(u3)).role === 'admin');
const log = await fsCall(null, 'GET', '/roleChanges');
check('the role change log is closed to clients', log.status === 403 || log.status === 401);

// --- adminSummary ----------------------------------------------------------------------------------
check('adminSummary with no sign-in is refused', (await callable('adminSummary', null)).status === 401);
check('adminSummary for a member is refused', (await callable('adminSummary', member)).error === 'PERMISSION_DENIED');
const sum = await callable('adminSummary', admin);
const rows = sum.result?.rows ?? [];
const row3 = rows.find((r) => r.uid === u3.uid);
check('adminSummary lists all three people by name', rows.length === 3 && rows.map((r) => r.name).join() === 'Ann,Ben,Cy', JSON.stringify(rows));
check('adminSummary carries the counters and the role', row3?.folders === 1 && row3?.role === 'admin' && row3?.bytes === 11, JSON.stringify(row3));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
