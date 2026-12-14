import { useSyncExternalStore } from "react";

let version = 0;

/** Counts the changes of theme, for what is drawn with colours read once (an SVG made into a
 *  picture) and has to be drawn again. The theme lives in the root element's attributes. */
export function useThemeVersion(): number {
  return useSyncExternalStore(subscribe, () => version);
}

const listeners = new Set<() => void>();
let observer: MutationObserver | null = null;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  observer ??= new MutationObserver(() => {
    version += 1;
    for (const l of listeners) l();
  });
  if (listeners.size === 1) observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
  return () => {
    listeners.delete(listener);
    if (!listeners.size) observer?.disconnect();
  };
}
