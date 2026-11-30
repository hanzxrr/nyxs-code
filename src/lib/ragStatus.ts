/**
 * What the semantic index of each project is doing right now, for Settings › Privacy: indexing
 * (with how far it got) or failed on its last pass. A project with no entry isn't being indexed;
 * whether its index exists is `ragStats`. Kept in memory: a failure shows until the next pass.
 */
export type RagRunStatus =
  | { state: "indexing"; done: number; total: number }
  | { state: "failed" };

const statuses = new Map<string, RagRunStatus>();
const CHANGED_EVENT = "nyxs:rag-status-changed";
/** Asks the app to index a project now (Settings' "Index now" / "Retry" once consent is given). */
const REQUEST_EVENT = "nyxs:rag-index-request";

export function ragRunStatus(workspace: string): RagRunStatus | undefined {
  return statuses.get(workspace);
}

export function setRagRunStatus(workspace: string, status: RagRunStatus | undefined): void {
  if (status) statuses.set(workspace, status);
  else statuses.delete(workspace);
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

export function onRagRunStatusChanged(fn: () => void): () => void {
  window.addEventListener(CHANGED_EVENT, fn);
  return () => window.removeEventListener(CHANGED_EVENT, fn);
}

export function requestRagIndex(workspace: string): void {
  window.dispatchEvent(new CustomEvent<string>(REQUEST_EVENT, { detail: workspace }));
}

export function onRagIndexRequest(fn: (workspace: string) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<string>).detail);
  window.addEventListener(REQUEST_EVENT, h);
  return () => window.removeEventListener(REQUEST_EVENT, h);
}
