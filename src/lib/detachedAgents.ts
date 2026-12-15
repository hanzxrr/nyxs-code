// "Send now" while sub-agents run. The main agent waits inside its Agent tool calls, so a message
// can only reach it once those return. Instead of aborting the turn (which killed every sub-agent),
// the calls in flight return at once and their sub-agents keep working in the background; each one's
// report wakes the chat when it ends (BackgroundWaker, via `onDetachedAgent`).

type Detach = () => void;

export type DetachedAgentEvent =
  | { kind: "started"; chatId: string; id: string; title: string }
  | { kind: "finished"; chatId: string; id: string; title: string; status: "completed" | "failed" | "stopped"; report: string };

/** How long a message the user sent waits on sub-agents before they're let go without "Send now",
 *  as Claude's desktop app does: long enough for a quick sub-agent to just finish. */
export const STEER_DETACH_MS = 4000;

/** The Agent tool calls of each chat that are waiting on their sub-agent. */
const inFlight = new Map<string, Set<Detach>>();
const steerTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Whether a message of the chat waits for the main agent (the message queue says). */
let messageWaiting: (chatId: string) => boolean = () => false;

export function setMessageWaitingProbe(probe: (chatId: string) => boolean): void {
  messageWaiting = probe;
}

/** A message waits while sub-agents may be running: in a moment, if it still waits, they're let go. */
export function scheduleSteerDetach(chatId: string): void {
  if (steerTimers.has(chatId)) return;
  steerTimers.set(
    chatId,
    setTimeout(() => {
      steerTimers.delete(chatId);
      if (messageWaiting(chatId)) detachAgents(chatId);
    }, STEER_DETACH_MS),
  );
}
/** Sub-agents let go by their call and still running, by chat and task id. */
const detached = new Map<string, Map<string, AbortController>>();
const listeners = new Set<(event: DetachedAgentEvent) => void>();

/** An Agent tool call waits on its sub-agent: `detach` lets it return without it. Returns the
 *  function to call once the call has returned. */
export function whileAgentRuns(chatId: string, detach: Detach): () => void {
  const set = inFlight.get(chatId) ?? new Set<Detach>();
  inFlight.set(chatId, set.add(detach));
  // The user wrote before this sub-agent started: it doesn't keep them waiting long either.
  if (messageWaiting(chatId)) scheduleSteerDetach(chatId);
  return () => {
    set.delete(detach);
    if (!set.size) inFlight.delete(chatId);
  };
}

/** How many Agent tool calls of the chat are waiting on their sub-agent. */
export function runningAgents(chatId: string): number {
  return inFlight.get(chatId)?.size ?? 0;
}

/** Lets every Agent tool call of the chat return now, its sub-agent going on in the background.
 *  Returns how many there were. */
export function detachAgents(chatId: string): number {
  const set = inFlight.get(chatId);
  if (!set?.size) return 0;
  const all = [...set];
  inFlight.delete(chatId);
  for (const detach of all) detach();
  return all.length;
}

export function trackDetached(chatId: string, id: string, controller: AbortController): void {
  const map = detached.get(chatId) ?? new Map<string, AbortController>();
  detached.set(chatId, map.set(id, controller));
}

export function settleDetached(chatId: string, id: string): void {
  const map = detached.get(chatId);
  map?.delete(id);
  if (map && !map.size) detached.delete(chatId);
}

/** The user stopped the chat: its let-go sub-agents stop too, as they would have with their turn. */
export function stopDetachedAgents(chatId: string): void {
  const map = detached.get(chatId);
  if (!map) return;
  detached.delete(chatId);
  for (const controller of map.values()) controller.abort();
}

export function onDetachedAgent(listener: (event: DetachedAgentEvent) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitDetachedAgent(event: DetachedAgentEvent): void {
  for (const fn of [...listeners]) fn(event);
}

export function resetDetachedAgentsForTests(): void {
  inFlight.clear();
  detached.clear();
  listeners.clear();
  for (const t of steerTimers.values()) clearTimeout(t);
  steerTimers.clear();
  messageWaiting = () => false;
}
