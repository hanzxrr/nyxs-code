import { loadReloadState, saveReloadState } from "./reloadState";

// Who asked for a reload of the app's page, so its line in Nyxs.log says it: a reload stops what
// only lives in the page, and nothing else told one the user made from one Nyxs made.

const KEY = "cause";

/** Reloads the app's page, noting why. */
export function reloadApp(cause: string): void {
  saveReloadState(KEY, cause);
  window.location.reload();
}

/** The keys WebView2 itself reloads the page with: the page sees them first. */
export function watchReloadKeys(): void {
  window.addEventListener("keydown", (e) => {
    if (e.key === "F5") saveReloadState(KEY, "F5");
    else if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "r") saveReloadState(KEY, "Ctrl+R");
  }, true);
}

/** What caused the reload this page comes from, once. */
export function takeReloadCause(): string {
  const cause = loadReloadState<string>(KEY);
  saveReloadState(KEY, null);
  return cause ?? "not asked by Nyxs or the keyboard";
}
