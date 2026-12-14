import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

/** One of a view's own tabs (a page of the browser, a terminal) in the side panel's tab bar. */
export interface PanelTab {
  id: string;
  label: string;
  /** The page's icon (a data URL or an address); the view's own icon without it. */
  icon?: string;
}

interface PanelTabActions {
  activate: (id: string) => void;
  /** Closes some of them, asking first when it would stop something; `done` runs once closed. */
  close: (ids: string[], done?: () => void) => void;
  add: () => void;
}

/** What a view with several tabs tells the panel about them. The view keeps them (its pages and
 *  shells live in it); the panel only draws them. */
export interface PanelTabs extends PanelTabActions {
  tabs: PanelTab[];
  activeId: string;
}

/** Which browser or terminal: each chat has its browser and each project its terminal. */
export const browserTabsKey = (slot: string) => `preview:${slot}`;
export const terminalTabsKey = (workspace: string | null) => `terminal:${workspace ?? ""}`;

const byKey = new Map<string, PanelTabs>();
const listeners = new Set<() => void>();

function publish(key: string, tabs: PanelTabs | null): void {
  if (tabs) byKey.set(key, tabs);
  else if (!byKey.delete(key)) return;
  listeners.forEach((l) => l());
}

/** Shows the view's tabs in the panel's bar while it is mounted. `tabs` must be memoized. */
export function usePublishPanelTabs(key: string, tabs: PanelTab[], activeId: string, actions: PanelTabActions): void {
  const latest = useRef(actions);
  useLayoutEffect(() => { latest.current = actions; });
  useLayoutEffect(() => {
    publish(key, {
      tabs,
      activeId,
      activate: (id) => latest.current.activate(id),
      close: (ids, done) => latest.current.close(ids, done),
      add: () => latest.current.add(),
    });
  }, [key, tabs, activeId]);
  useEffect(() => () => publish(key, null), [key]);
}

export function usePanelTabs(key: string): PanelTabs | undefined {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => byKey.get(key),
  );
}

/** Opens another tab in a view; false when the view isn't mounted yet (it starts with one). */
export function addPanelTab(key: string): boolean {
  const view = byKey.get(key);
  view?.add();
  return !!view;
}

/** The view a tab of the bar belongs to: "preview:tab-3" is the browser's, "files" its own. */
export const viewOfTab = (id: string) => id.split(":", 1)[0];

/** The bar's order once `ids` (each view's tabs together) are the ones open: those already there
 *  stay where they were, one opened from another comes right after it, and the rest go last. A
 *  view's own name stands in for its tabs until it says them, and gives them its place. */
export function orderPanelTabs(order: string[], ids: string[]): string[] {
  const open = new Set(ids);
  const known = new Set(order);
  const out: string[] = [];
  const put = (id: string) => { if (!out.includes(id)) out.push(id); };
  for (const id of order) {
    if (open.has(id)) put(id);
    else if (id === viewOfTab(id)) ids.filter((x) => viewOfTab(x) === id && !known.has(x)).forEach(put);
    else if (open.has(viewOfTab(id)) && !known.has(viewOfTab(id))) put(viewOfTab(id));
  }
  ids.forEach((id, i) => {
    if (out.includes(id)) return;
    const prev = ids[i - 1];
    const next = ids[i + 1];
    const between = prev && next && viewOfTab(prev) === viewOfTab(id) && viewOfTab(next) === viewOfTab(id) && known.has(next);
    if (between) out.splice(out.indexOf(prev) + 1, 0, id);
    else out.push(id);
  });
  return out;
}
