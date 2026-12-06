// Which chats have a turn running now, for code outside App that has to know when one ends (the
// design editor shows Nyxs at work until its turn is over). useStreamingChats publishes it.

let busy: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

/** Called by useStreamingChats whenever the set changes. */
export function publishBusyChats(ids: ReadonlySet<string>): void {
  if (ids.size === busy.size && [...ids].every((id) => busy.has(id))) return;
  busy = new Set(ids);
  for (const l of [...listeners]) l();
}

export function busyChats(): ReadonlySet<string> {
  return busy;
}

export function subscribeBusyChats(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
