import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@/lib/ipc";
import { cn } from "@/lib/utils";
import { loadReloadState, reloadStateEntries, saveReloadState } from "@/lib/reloadState";
import { previewTabsOf, registerPreviewBrowser } from "@/lib/previewControl";
import { browserTabsKey, usePublishPanelTabs } from "@/lib/panelTabs";
import { pickAgentTab } from "@/lib/previewTabs";
import { useTranslations } from "@/lib/i18n";
import type { PageSnapshot, PreviewProps } from "./preview/helpers";
import { PreviewPage } from "./preview/PreviewPage";

interface BrowserTab {
  id: string;
  fresh: boolean;
  /** The agent opened it or started using it empty. Its next pages can go here; a tab of the
   *  user's keeps what it shows. */
  agent?: boolean;
}

interface SavedBrowser {
  tabs: BrowserTab[];
  activeId: string;
  pages: Record<string, PageSnapshot>;
}

const browserKey = (persistKey: string) => `browser:${persistKey}`;

// Tab ids restored after a reload are reused (their native pages are still open under them),
// so new ones have to start past them.
let tabSeq = Math.max(
  0,
  ...reloadStateEntries<SavedBrowser>("browser:").flatMap(([, s]) => s.tabs.map((tab) => Number(/^tab-(\d+)$/.exec(tab.id)?.[1]) || 0)),
);
const newTabId = () => `tab-${++tabSeq}`;

/** The tab for a page asked for from the chat: one that isn't the agent's, or a new one. */
const tabForRequest = (file: string, slot: string, workspace: string | null) =>
  pickAgentTab(file, previewTabsOf(slot).filter((tab) => !tab.agent), workspace) ?? newTabId();

/** Offers the browser's tabs to the agent's tools (previewControl), which act from outside React's
 *  render. Returns what makes a tab the user's: opening an address in it, whoever opened it. */
function useAgentTabs(
  slot: string,
  tabs: BrowserTab[],
  workspace: string | null,
  setTabs: Dispatch<SetStateAction<BrowserTab[]>>,
  setActiveId: (id: string) => void,
) {
  const live = useRef({ tabs, workspace });
  useLayoutEffect(() => { live.current = { tabs, workspace }; });
  const markAgentTab = useCallback((id: string, agent: boolean) => {
    setTabs((list) => (list.some((tab) => tab.id === id && !!tab.agent !== agent) ? list.map((tab) => (tab.id === id ? { ...tab, agent } : tab)) : list));
  }, [setTabs]);
  useEffect(
    () =>
      registerPreviewBrowser(slot, {
        workspace: () => live.current.workspace,
        isAgentTab: (id) => live.current.tabs.some((tab) => tab.id === id && !!tab.agent),
        openAgentTab: () => {
          const id = newTabId();
          setTabs((list) => [...list, { id, fresh: true, agent: true }]);
          setActiveId(id);
          return id;
        },
        claimTab: (id) => markAgentTab(id, true),
        focusTab: setActiveId,
      }),
    [slot, markAgentTab, setTabs, setActiveId],
  );
  return useCallback((id: string) => markAgentTab(id, false), [markAgentTab]);
}

/** The preview as a small browser: several tabs, shown in the side panel's bar, and Ctrl+T for a
 *  new one. */
export function PreviewView({ persistKey, ...props }: PreviewProps & { persistKey?: string }) {
  const t = useTranslations().views;
  const [restored] = useState(() => {
    const saved = persistKey ? loadReloadState<SavedBrowser>(browserKey(persistKey)) : null;
    return saved?.tabs.length ? saved : null;
  });
  const [tabs, setTabs] = useState<BrowserTab[]>(() => restored?.tabs ?? [{ id: newTabId(), fresh: false }]);
  const [activeId, setActiveId] = useState(() => (restored && tabs.some((tab) => tab.id === restored.activeId) ? restored.activeId : tabs[0].id));
  const [labels, setLabels] = useState<Record<string, string>>({});
  const visible = props.visible !== false;
  const slot = persistKey ?? "";

  // A page asked for from the chat (a link, the Preview tool) goes where it doesn't replace what
  // another tab shows, the agent's work included. Each tab keeps its request, or it would close a
  // local page once the next request went elsewhere (see useDevServers). After a reload the tabs
  // come back on their own pages, so the last request isn't replayed into one.
  const [routed, setRouted] = useState<{ file?: string; byTab: Record<string, string | undefined> }>(() => ({
    file: props.requestedFile,
    byTab: restored ? {} : { [activeId]: props.requestedFile },
  }));

  const pages = useRef<Record<string, PageSnapshot>>(restored?.pages ?? {});
  const persist = useCallback(() => {
    if (!persistKey) return;
    const live = new Set(tabs.map((tab) => tab.id));
    pages.current = Object.fromEntries(Object.entries(pages.current).filter(([id]) => live.has(id)));
    saveReloadState(browserKey(persistKey), { tabs, activeId, pages: pages.current } satisfies SavedBrowser);
  }, [persistKey, tabs, activeId]);
  useEffect(persist, [persist]);
  const onSnapshot = useCallback((id: string, snap: PageSnapshot) => {
    pages.current = { ...pages.current, [id]: snap };
    persist();
  }, [persist]);

  // The native pages of restored tabs are waiting, hidden, to be picked up again; any tab no
  // view claims soon after a reload is closed.
  useEffect(() => {
    if (restored) void invoke("preview_claim", { tabs: restored.tabs.map((tab) => tab.id) }).catch(() => undefined);
  }, [restored]);

  const newTab = useCallback(() => {
    const id = newTabId();
    setTabs((list) => [...list, { id, fresh: true }]);
    setActiveId(id);
  }, []);

  // A site's target="_blank" link or window.open (see on_new_window in preview_webview/open.rs)
  // opens in a new tab right after the one it came from, in front, as in a browser.
  const tabsRef = useRef(tabs);
  useLayoutEffect(() => { tabsRef.current = tabs; });
  useEffect(() => {
    let gone = false;
    let unlisten: (() => void) | undefined;
    void listen<{ tab: string; url: string }>("preview-new-tab", ({ payload }) => {
      if (!tabsRef.current.some((tab) => tab.id === payload.tab)) return;
      const id = newTabId();
      setTabs((list) => {
        const at = list.findIndex((tab) => tab.id === payload.tab) + 1;
        return [...list.slice(0, at), { id, fresh: true }, ...list.slice(at)];
      });
      setActiveId(id);
      setRouted((r) => ({ ...r, byTab: { ...r.byTab, [id]: payload.url } }));
    }).then((stop) => {
      if (gone) stop();
      else unlisten = stop;
    });
    return () => {
      gone = true;
      unlisten?.();
    };
  }, []);

  const closeTabs = (ids: string[], done?: () => void) => {
    const rest = tabs.filter((tab) => !ids.includes(tab.id));
    // Asked for again, what a closed tab showed has to open: the request starts over.
    if (props.requestedFile && ids.some((id) => routed.byTab[id] === props.requestedFile)) props.onRequestClosed?.();
    if (rest.length === 0) {
      // The browser goes with its last tab; the next open finds an empty one.
      const fresh = { id: newTabId(), fresh: true };
      setTabs([fresh]);
      setActiveId(fresh.id);
      props.onClose?.();
    } else {
      setTabs(rest);
      const at = tabs.findIndex((tab) => tab.id === activeId);
      if (ids.includes(activeId)) setActiveId((tabs.slice(0, at).reverse().find((tab) => rest.includes(tab)) ?? rest[0]).id);
    }
    done?.();
  };

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        newTab();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, newTab]);

  const setLabel = useCallback((id: string, label: string) => {
    setLabels((prev) => (prev[id] === label ? prev : { ...prev, [id]: label }));
  }, []);
  const [icons, setIcons] = useState<Record<string, string>>({});
  const setIcon = useCallback((id: string, icon: string) => {
    setIcons((prev) => (prev[id] === icon ? prev : { ...prev, [id]: icon }));
  }, []);
  const onUserLoad = useAgentTabs(slot, tabs, props.workspace, setTabs, setActiveId);

  const barTabs = useMemo(() => tabs.map((tab) => ({ id: tab.id, label: labels[tab.id] || t.newTab, icon: icons[tab.id] || undefined })), [tabs, labels, icons, t.newTab]);
  usePublishPanelTabs(browserTabsKey(slot), barTabs, activeId, { activate: setActiveId, close: closeTabs, add: newTab });

  if (props.requestedFile !== routed.file) {
    const tab = props.requestedFile ? tabForRequest(props.requestedFile, slot, props.workspace) : activeId;
    setTabs((list) => (list.some((t) => t.id === tab) ? list : [...list, { id: tab, fresh: true }]));
    setActiveId(tab);
    setRouted({ file: props.requestedFile, byTab: { ...routed.byTab, [tab]: props.requestedFile } });
  }

  return (
    <>
      {tabs.map((tab) => (
        <div key={tab.id} className={cn("h-full", tab.id !== activeId && "hidden")}>
          <PreviewPage
            {...props}
            requestedFile={routed.byTab[tab.id]}
            slot={slot}
            onUserLoad={onUserLoad}
            front={tab.id === activeId}
            active={visible && tab.id === activeId}
            fresh={tab.fresh}
            tabId={tab.id}
            onLabel={setLabel}
            onIcon={setIcon}
            restored={restored?.pages[tab.id]}
            onSnapshot={onSnapshot}
          />
        </div>
      ))}
    </>
  );
}
