// The checks behind the role callables, kept free of Firebase so they can be tested alone.

export const ROLES = ['admin', 'member'] as const;
export type Role = (typeof ROLES)[number];

export type RoleRefusal = 'unauthenticated' | 'not-admin' | 'bad-uid' | 'bad-role' | 'own-role';

export interface Caller {
  uid: string;
  role?: unknown;
}

export function checkRoleChange(caller: Caller | null, targetUid: unknown, role: unknown): RoleRefusal | null {
  if (!caller) return 'unauthenticated';
  if (caller.role !== 'admin') return 'not-admin';
  if (typeof targetUid !== 'string' || targetUid.length === 0 || targetUid.length > 128) return 'bad-uid';
  if (typeof role !== 'string' || !(ROLES as readonly string[]).includes(role)) return 'bad-role';
  // An admin cannot demote or re-promote themselves, so the last admin cannot lock the console out.
  if (targetUid === caller.uid) return 'own-role';
  return null;
}
