/** What to finish before the window closes or the app restarts for an update: saves still waiting
 *  for their moment, or on their way to disk. */
type Finish = () => Promise<unknown> | void;

const pending = new Set<Finish>();

/** Runs `fn` before closing. Returns what takes it away. */
export function onBeforeClose(fn: Finish): () => void {
  pending.add(fn);
  return () => {
    pending.delete(fn);
  };
}

/** The longest a close waits: a remote machine that's off must not keep the window open. */
const CLOSE_WAIT_MS = 3000;

/** Runs them all and waits for them, up to a limit. Never rejects: the app closes anyway. */
export async function finishBeforeClose(maxMs = CLOSE_WAIT_MS): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = Promise.allSettled([...pending].map(async (fn) => fn()));
  await Promise.race([work, new Promise((r) => (timer = setTimeout(r, maxMs)))]);
  clearTimeout(timer);
}
