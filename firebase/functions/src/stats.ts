// Pure arithmetic for the per-user counters. No Firebase import, so the unit tests
// run without an emulator.

export interface Item {
  userId?: unknown;
  type?: unknown;
  content?: unknown;
}

export interface Delta {
  uid: string;
  files: number;
  folders: number;
  bytes: number;
}

// What one stored item counts for. The shared disk document has no owner and counts for nobody.
function weigh(item: Item | undefined): { uid: string; files: number; folders: number; bytes: number } | null {
  if (!item || typeof item.userId !== 'string' || item.userId === '') return null;
  if (item.type === 'file') {
    const bytes = typeof item.content === 'string' ? Buffer.byteLength(item.content, 'utf8') : 0;
    return { uid: item.userId, files: 1, folders: 0, bytes };
  }
  if (item.type === 'folder') return { uid: item.userId, files: 0, folders: 1, bytes: 0 };
  return null;
}

// Create, edit and delete all come through the same trigger as a (before, after) pair.
// Items are never reassigned (the rules forbid it), but if one ever were, the old owner
// loses it and the new owner gains it, so the totals still add up.
export function statDeltas(before: Item | undefined, after: Item | undefined): Delta[] {
  const out = new Map<string, Delta>();
  const add = (w: ReturnType<typeof weigh>, sign: 1 | -1) => {
    if (!w) return;
    const d = out.get(w.uid) ?? { uid: w.uid, files: 0, folders: 0, bytes: 0 };
    d.files += sign * w.files;
    d.folders += sign * w.folders;
    d.bytes += sign * w.bytes;
    out.set(w.uid, d);
  };
  add(weigh(before), -1);
  add(weigh(after), 1);
  return [...out.values()].filter((d) => d.files !== 0 || d.folders !== 0 || d.bytes !== 0);
}
