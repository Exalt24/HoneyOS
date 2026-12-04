import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall, type FunctionsErrorCode } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { applyDeltas } from './apply.js';
import { checkRoleChange, type RoleRefusal } from './roles.js';
import { statDeltas } from './stats.js';

initializeApp();
const db = getFirestore();

// Keeps the per-person counters in userStats up to date (see apply.ts for the repeat guard).
export const fileStats = onDocumentWritten('FileSystem/{itemId}', async (event) => {
  await applyDeltas(db, event.id, statDeltas(event.data?.before.data(), event.data?.after.data()));
});

const REFUSALS: Record<RoleRefusal, [FunctionsErrorCode, string]> = {
  unauthenticated: ['unauthenticated', 'Sign in first.'],
  'not-admin': ['permission-denied', 'Only an administrator can change a role.'],
  'bad-uid': ['invalid-argument', 'uid must be a non-empty string.'],
  'bad-role': ['invalid-argument', 'role must be admin or member.'],
  'own-role': ['failed-precondition', 'You cannot change your own role.'],
};

// Sets the `role` custom claim. The new claim reaches the person's token at their next refresh.
export const setUserRole = onCall(async (request) => {
  const caller = request.auth ? { uid: request.auth.uid, role: request.auth.token.role } : null;
  const { uid, role } = (request.data ?? {}) as { uid?: unknown; role?: unknown };
  const refusal = checkRoleChange(caller, uid, role);
  if (refusal) throw new HttpsError(...REFUSALS[refusal]);
  await getAuth().setCustomUserClaims(uid as string, { role });
  await db.collection('roleChanges').add({
    by: caller!.uid,
    uid,
    role,
    at: FieldValue.serverTimestamp(),
  });
  return { uid, role };
});

// A brand new project has no administrator. The first signed-in caller becomes one, once:
// the marker document is created inside a transaction, so two simultaneous callers cannot both win.
export const claimFirstAdmin = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const marker = db.doc('meta/firstAdmin');
  const won = await db.runTransaction(async (tx) => {
    if ((await tx.get(marker)).exists) return false;
    tx.create(marker, { uid: request.auth!.uid, at: FieldValue.serverTimestamp() });
    return true;
  });
  if (!won) throw new HttpsError('already-exists', 'An administrator has already been claimed.');
  await getAuth().setCustomUserClaims(request.auth.uid, { role: 'admin' });
  return { uid: request.auth.uid, role: 'admin' };
});

// One row per person for the console: name, role and counters.
export const adminSummary = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  if (request.auth.token.role !== 'admin') throw new HttpsError('permission-denied', 'Administrators only.');
  const [users, stats] = await Promise.all([db.collection('users').get(), db.collection('userStats').get()]);
  const byUid = new Map(stats.docs.map((d) => [d.id, d.data()]));
  const rows = await Promise.all(
    users.docs.map(async (u) => {
      const s = byUid.get(u.id) ?? {};
      const claims = (await getAuth().getUser(u.id).catch(() => null))?.customClaims ?? {};
      return {
        uid: u.id,
        name: String(u.data().name ?? ''),
        role: claims.role === 'admin' ? 'admin' : 'member',
        files: Number(s.files ?? 0),
        folders: Number(s.folders ?? 0),
        bytes: Number(s.bytes ?? 0),
      };
    }),
  );
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return { rows };
});
