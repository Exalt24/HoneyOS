import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { Delta } from './stats.js';

// Applies one trigger delivery to the counters. A trigger can be delivered more than once, so the
// event id is recorded in the same transaction and a repeat changes nothing. Returns whether it applied.
export async function applyDeltas(db: Firestore, eventId: string, deltas: Delta[]): Promise<boolean> {
  if (deltas.length === 0) return false;
  return db.runTransaction(async (tx) => {
    const seen = db.doc(`statEvents/${eventId}`);
    if ((await tx.get(seen)).exists) return false;
    tx.create(seen, { at: FieldValue.serverTimestamp() });
    for (const d of deltas) {
      tx.set(
        db.doc(`userStats/${d.uid}`),
        {
          files: FieldValue.increment(d.files),
          folders: FieldValue.increment(d.folders),
          bytes: FieldValue.increment(d.bytes),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    }
    return true;
  });
}
