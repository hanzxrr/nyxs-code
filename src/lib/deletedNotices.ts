/** Sessions just deleted, each delete with its "Undo" in the corner (DeletedNotices). */
export interface DeletedNotice {
  id: number;
  /** The deleted session's title; with several, only how many. */
  title: string;
  count: number;
  /** The undo didn't bring everything back. */
  failed?: boolean;
  undo: () => Promise<boolean>;
}

/** How long a notice stays, unless Settings keeps popups on screen. */
export const DELETED_NOTICE_MS = 10_000;

let notices: readonly DeletedNotice[] = [];
let seq = 0;
const listeners = new Set<() => void>();

function set(next: readonly DeletedNotice[]): void {
  notices = next;
  for (const fn of [...listeners]) fn();
}

export const deletedNotices = (): readonly DeletedNotice[] => notices;

export function subscribeDeletedNotices(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function showDeletedNotice(notice: Pick<DeletedNotice, "title" | "count" | "undo">): void {
  set([...notices, { ...notice, id: ++seq }]);
}

export function dismissDeletedNotice(id: number): void {
  set(notices.filter((n) => n.id !== id));
}

/** Undoes the delete. The notice leaves at once (a second press can't run it again) and comes
 *  back only to say it failed. */
export async function undoDeleted(notice: DeletedNotice): Promise<void> {
  dismissDeletedNotice(notice.id);
  const ok = await notice.undo().catch((e: unknown) => {
    console.warn("undoing a delete failed", e);
    return false;
  });
  if (!ok) set([...notices, { ...notice, id: ++seq, failed: true }]);
}
