// @vitest-environment node
// The real client code (sign in, callable functions) against the local emulators. It is skipped
// unless the emulators are up: `npm run test:emulator` starts them, runs this file and stops them.
import { describe, expect, it, vi } from 'vitest';
import { createApi } from './api';
import { usernameToEmail } from './accounts';

// the console has no Node types installed (it is a browser app), so the one value read here is declared
declare const process: { env: Record<string, string | undefined> };
const on = !!process.env.FIREBASE_AUTH_EMULATOR_HOST; // set by emulators:exec
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';

async function signUp(username: string, password: string) {
  const res = await fetch(`${AUTH}/accounts:signUp?key=demo-api-key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: usernameToEmail(username), password, returnSecureToken: true }),
  });
  expect(res.status).toBe(200);
  const body = await res.json();
  // The console lists profile documents, so each person gets one, the way the Flutter app writes it.
  const profile = await fetch(`http://127.0.0.1:8080/v1/projects/demo-honeyos/databases/(default)/documents/users/${body.localId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${body.idToken}` },
    body: JSON.stringify({ fields: { name: { stringValue: username.slice(0, 10) }, profile_picture: { stringValue: 'x' } } }),
  });
  expect(profile.status).toBe(200);
  return body.localId as string;
}

describe.skipIf(!on)('real client against the emulators', () => {
  it('signs in by username, claims the first administrator once and lists people', async () => {
    const run = Date.now().toString(36).slice(-5);
    const first = `ann${run}`;
    const second = `ben${run}`;
    const uid1 = await signUp(first, 'secret1');
    await signUp(second, 'secret1');

    vi.stubEnv('VITE_USE_EMULATORS', '1');
    const api = createApi();
    expect(await api.signIn(first, 'secret1')).toEqual({ uid: uid1, admin: false });
    await expect(api.summary()).rejects.toThrow(/Administrators only|permission-denied/);

    await api.claimFirstAdmin();
    expect(await api.signIn(first, 'secret1')).toEqual({ uid: uid1, admin: true });
    const rows = await api.summary();
    expect(rows.find((r) => r.uid === uid1)?.role).toBe('admin');

    await api.signOut();
    expect((await api.signIn(second, 'secret1')).admin).toBe(false);
    await expect(api.claimFirstAdmin()).rejects.toThrow(/already/i);
    await expect(api.setRole(uid1, 'member')).rejects.toThrow(/administrator/i);
    await expect(api.signIn(first, 'wrong-pass')).rejects.toThrow();
  }, 30000);
});
