/** Sent after a project is left out of semantic search or put back, so Settings shows it at once. */
const CHANGED_EVENT = "nyxs:rag-consent-changed";

export function notifyRagConsentChanged(): void {
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

export function onRagConsentChanged(fn: () => void): () => void {
  window.addEventListener(CHANGED_EVENT, fn);
  return () => window.removeEventListener(CHANGED_EVENT, fn);
}
