import { useState, type FormEvent } from 'react';
import type { Api, Row } from './api';
import { formatBytes } from './format';

type Session = { uid: string; admin: boolean } | null;

export function App({ api }: { api: Api }) {
  const [session, setSession] = useState<Session>(null);
  const [error, setError] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  async function load() {
    setError('');
    try {
      setRows(await api.summary());
    } catch (e) {
      fail(e);
    }
  }

  async function onSignIn(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = new FormData(ev.currentTarget);
    setBusy(true);
    setError('');
    try {
      const s = await api.signIn(String(form.get('username') ?? ''), String(form.get('password') ?? ''));
      setSession(s);
      if (s.admin) await load();
    } catch {
      setError('Sign in failed. Check the username and password.');
    } finally {
      setBusy(false);
    }
  }

  async function onClaim() {
    setError('');
    try {
      await api.claimFirstAdmin();
      setSession((s) => (s ? { ...s, admin: true } : s));
      await load();
    } catch {
      setError('An administrator has already been claimed for this project.');
    }
  }

  async function onRole(row: Row) {
    setError('');
    try {
      await api.setRole(row.uid, row.role === 'admin' ? 'member' : 'admin');
      await load();
    } catch (e) {
      fail(e);
    }
  }

  async function onSignOut() {
    await api.signOut();
    setSession(null);
    setRows(null);
  }

  if (!session) {
    return (
      <main>
        <h1>HoneyOS console</h1>
        <form onSubmit={onSignIn} aria-label="Sign in">
          <label>
            Username
            <input name="username" autoComplete="username" required maxLength={10} />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <button type="submit" disabled={busy}>
            Sign in
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
      </main>
    );
  }

  return (
    <main>
      <h1>HoneyOS console</h1>
      <button type="button" onClick={onSignOut}>
        Sign out
      </button>
      {error && <p role="alert">{error}</p>}
      {!session.admin ? (
        <section>
          <p>This account is not an administrator.</p>
          <button type="button" onClick={onClaim}>
            Claim first administrator
          </button>
          <p className="hint">Works once, for a project that has no administrator yet.</p>
        </section>
      ) : rows === null ? (
        <p>Loading</p>
      ) : (
        <table>
          <caption>People and what they store</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Role</th>
              <th scope="col">Files</th>
              <th scope="col">Folders</th>
              <th scope="col">Size</th>
              <th scope="col">Change role</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.uid}>
                <td>{r.name}</td>
                <td>{r.role}</td>
                <td>{r.files}</td>
                <td>{r.folders}</td>
                <td>{formatBytes(r.bytes)}</td>
                <td>
                  <button type="button" disabled={r.uid === session.uid} onClick={() => onRole(r)}>
                    {r.role === 'admin' ? 'Make member' : 'Make admin'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
