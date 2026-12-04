import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usernameToEmail } from './accounts';
import { App } from './App';
import type { Api, Row } from './api';
import { formatBytes } from './format';

const rows: Row[] = [
  { uid: 'a', name: 'Ann', role: 'admin', files: 2, folders: 1, bytes: 2048 },
  { uid: 'b', name: 'Ben', role: 'member', files: 0, folders: 0, bytes: 0 },
];

function fakeApi(over: Partial<Api> = {}): Api {
  return {
    signIn: vi.fn().mockResolvedValue({ uid: 'a', admin: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    claimFirstAdmin: vi.fn().mockResolvedValue(undefined),
    summary: vi.fn().mockResolvedValue(rows),
    setRole: vi.fn().mockResolvedValue(undefined),
    ...over,
  };
}

async function signIn() {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ann' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

afterEach(cleanup);

describe('console', () => {
  it('shows the sign in form first', () => {
    render(<App api={fakeApi()} />);
    expect(screen.getByRole('form', { name: 'Sign in' })).toBeTruthy();
  });

  it('lists people with counters after an administrator signs in', async () => {
    const api = fakeApi();
    render(<App api={api} />);
    await signIn();
    await screen.findByText('Ben');
    expect(api.signIn).toHaveBeenCalledWith('ann', 'secret1');
    expect(screen.getByText('2.0 KB')).toBeTruthy();
  });

  it('shows a plain message when sign in fails and never lists anyone', async () => {
    const api = fakeApi({ signIn: vi.fn().mockRejectedValue(new Error('auth/invalid-credential')) });
    render(<App api={api} />);
    await signIn();
    expect((await screen.findByRole('alert')).textContent).toBe('Sign in failed. Check the username and password.');
    expect(api.summary).not.toHaveBeenCalled();
  });

  it('does not load the table for a member and offers the one-time claim', async () => {
    const api = fakeApi({ signIn: vi.fn().mockResolvedValue({ uid: 'b', admin: false }) });
    render(<App api={api} />);
    await signIn();
    await screen.findByText('This account is not an administrator.');
    expect(api.summary).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Claim first administrator' }));
    await screen.findByText('Ben');
    expect(api.claimFirstAdmin).toHaveBeenCalledTimes(1);
  });

  it('says so when the administrator has already been claimed', async () => {
    const api = fakeApi({
      signIn: vi.fn().mockResolvedValue({ uid: 'b', admin: false }),
      claimFirstAdmin: vi.fn().mockRejectedValue(new Error('already-exists')),
    });
    render(<App api={api} />);
    await signIn();
    fireEvent.click(await screen.findByRole('button', { name: 'Claim first administrator' }));
    expect((await screen.findByRole('alert')).textContent).toContain('already been claimed');
  });

  it('flips a role and reloads, and the signed in person cannot change their own', async () => {
    const api = fakeApi();
    render(<App api={api} />);
    await signIn();
    await screen.findByText('Ben');
    const own = screen.getByRole('button', { name: 'Make member' }) as HTMLButtonElement;
    expect(own.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Make admin' }));
    await waitFor(() => expect(api.setRole).toHaveBeenCalledWith('b', 'admin'));
    expect(api.summary).toHaveBeenCalledTimes(2);
  });

  it('shows the backend message when a role change is refused', async () => {
    const api = fakeApi({ setRole: vi.fn().mockRejectedValue(new Error('Only an administrator can change a role.')) });
    render(<App api={api} />);
    await signIn();
    fireEvent.click(await screen.findByRole('button', { name: 'Make admin' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Only an administrator can change a role.');
  });

  it('signs out and returns to the form', async () => {
    const api = fakeApi();
    render(<App api={api} />);
    await signIn();
    await screen.findByText('Ben');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('form', { name: 'Sign in' });
    expect(api.signOut).toHaveBeenCalled();
  });
});

describe('helpers', () => {
  it('maps a username to the same address as the Flutter app', () => {
    expect(usernameToEmail('Ann')).toBe('616e6e@honeyos.invalid');
    expect(usernameToEmail(' ANN ')).toBe('616e6e@honeyos.invalid');
  });

  it('formats sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBytes(-1)).toBe('0 B');
  });
});
