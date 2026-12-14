import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PreviewSlot, ViewId } from "@/components/ViewsPanel";
import { OPEN_IN_BROWSER_EVENT } from "@/lib/openExternal";
import { OPEN_PREVIEW_EVENT, previewTabsOf, setPreviewSlots } from "@/lib/previewControl";
import { OPEN_FILE_EVENT, openInFilesPanel } from "@/lib/filePaths";
import { openDiff } from "@/lib/diffComments";
import { SHOW_PANE_EVENT, type ShowPaneRequest } from "@/lib/showPane";
import { OPEN_VIDEO_EVENT, type VideoOpenRequest } from "@/lib/video/videoOpen";
import { EDIT_VIDEO_FILE_EVENT } from "@/components/video/editVideoFile";
import { setVideoChatContext } from "@/lib/video/videoControl";
import { loadReloadState, reloadStateEntries, saveReloadState } from "@/lib/reloadState";
import { claimDraftPanelVisual, dropPanelVisual, setPanelVisualChat } from "@/lib/visualPanel";

export interface ChatViews {
  open: boolean;
  /** The views open in the panel, each with its tab, in the order they were opened. */
  views: ViewId[];
  /** The one it shows (see `frontView`). */
  front?: ViewId | null;
  previewFile: string;
  slot: string;
  previewStarted: boolean;
  usedAt: number;
  /** When the chat's agent last used its browser (a browser tool or the Preview tool). */
  agentAt?: number;
  workspace: string | null;
}

/** The views of a chat not created yet; they pass to the chat when its first message makes it. */
const DRAFT_VIEWS = "__draft__";

const NO_CHATS: ReadonlySet<string> = new Set();

/** Browsers kept alive (each is a WebView2 page or more), the one on screen included. */
const MAX_LIVE_PREVIEWS = 4;

/** The hard cap: browsers an agent works with may go past MAX_LIVE_PREVIEWS up to here. Past
 *  it the one its agent used least recently sleeps; the agent's next browser command starts it
 *  again, with its saved tabs. */
export const MAX_BUSY_PREVIEWS = 8;

/** How long after its agent's last browser command a browser counts as in use. Measured from
 *  the latest browser start or switch (`usedAt`), not from the clock, so the choice stays a pure
 *  function of the state: it is made when another browser starts. */
const AGENT_USE_MS = 3 * 60_000;

/** How often an agent's browser commands may touch its chat's views: each touch re-renders. */
const TOUCH_MS = 30_000;

/** The browsers that stay alive. The one on screen always does; then those an agent is working
 *  with (its turn is running, or it ran a browser command lately), up to MAX_BUSY_PREVIEWS; then
 *  the rest up to MAX_LIVE_PREVIEWS, those with pages open before empty ones, the most recently
 *  used first. The list keeps one order (when each browser was created): reordering it on every
 *  switch remounted the browser that moved, closing its page and loading it again. */
export function livePreviews(
  viewsByChat: Record<string, ChatViews>,
  shown: string,
  busy: ReadonlySet<string>,
  hasPages: (slot: string) => boolean,
): [string, ChatViews][] {
  const started = Object.entries(viewsByChat).filter(([, v]) => v.previewStarted);
  const latest = Math.max(0, ...started.map(([, v]) => Math.max(v.usedAt, v.agentAt ?? 0)));
  const working = (k: string, v: ChatViews) => busy.has(k) || (!!v.agentAt && latest - v.agentAt < AGENT_USE_MS);
  const byUse = ([, a]: [string, ChatViews], [, b]: [string, ChatViews]) => Math.max(b.usedAt, b.agentAt ?? 0) - Math.max(a.usedAt, a.agentAt ?? 0);
  const cur = started.filter(([k]) => k === shown);
  const others = started.filter(([k]) => k !== shown);
  const agents = others.filter(([k, v]) => working(k, v)).sort(byUse);
  const idle = others
    .filter(([k, v]) => !working(k, v))
    .map((e) => ({ e, pages: hasPages(e[1].slot) }))
    .sort((a, b) => Number(b.pages) - Number(a.pages) || byUse(a.e, b.e))
    .map(({ e }) => e);
  const kept = [...cur, ...agents].slice(0, MAX_BUSY_PREVIEWS);
  for (const e of idle) {
    if (kept.length >= MAX_LIVE_PREVIEWS) break;
    kept.push(e);
  }
  return kept.sort(([, a], [, b]) => slotNumber(a.slot) - slotNumber(b.slot));
}

/** Marks the chat's agent as working with its browser, at most every TOUCH_MS. */
function agentTouch(cur: ChatViews): Partial<ChatViews> {
  const now = Date.now();
  return now - (cur.agentAt ?? 0) < TOUCH_MS ? {} : { agentAt: now };
}

/** Whether a mounted browser shows any page. One put to sleep has no tabs mounted. */
const slotHasPages = (slot: string) => previewTabsOf(slot).some((t) => t.page.kind !== "empty");

/** The view the panel shows: the others open in it are behind, as tabs. */
export function frontView(cur: Pick<ChatViews, "views" | "front">): ViewId | null {
  return cur.front && cur.views.includes(cur.front) ? cur.front : cur.views.at(-1) ?? null;
}

/** Shows a view in front, with its tab added when it wasn't open. */
export function withView(cur: ChatViews, v: ViewId): Partial<ChatViews> {
  return { open: true, front: v, views: cur.views.includes(v) ? cur.views : [...cur.views, v] };
}

/** Adds a view's tab. The panel comes up with it when it was hidden, but the view the user has in
 *  front stays there. */
export function withViewBehind(cur: ChatViews, v: ViewId): Partial<ChatViews> {
  const front = cur.open ? frontView(cur) : null;
  return front ? { ...withView(cur, v), front } : withView(cur, v);
}

/** Closes a view's tab. The one before it comes to the front (or the next), and the panel hides
 *  with its last one. */
export function withoutView(cur: ChatViews, v: ViewId): Partial<ChatViews> {
  const at = cur.views.indexOf(v);
  if (at < 0) return {};
  const views = cur.views.filter((x) => x !== v);
  if (!views.length) return { open: false, views, front: null };
  return { views, front: frontView(cur) === v ? views[Math.max(0, at - 1)] : frontView(cur) };
}

/** A view's shortcut: brings it to the front, or hides the panel when it's there already. */
export function toggledView(cur: ChatViews, v: ViewId): Partial<ChatViews> {
  return cur.open && frontView(cur) === v ? { open: false } : withView(cur, v);
}

/** The project a chat's panel belongs to: the chat's own folder, and the open project only for
 *  a chat not created yet. Switching projects changes the project and the chat in two steps;
 *  in between, the open project would hand the previous chat's browser to the new project, and
 *  it would close its page or open another project's server. */
export function chatViewsWorkspace(
  chats: { id: string; workspace?: string | null; worktree?: { path: string } }[],
  activeId: string | null,
  workspace: string | null,
): string | null {
  const chat = activeId ? chats.find((c) => c.id === activeId) : undefined;
  // A session with its own worktree shows that copy: its files, servers and terminal.
  if (chat?.worktree?.path) return chat.worktree.path;
  // Chats saved before they recorded their folder fall back to the open project, as before.
  return chat && chat.workspace !== undefined ? chat.workspace : workspace;
}

let viewSlotSeq = 0;
/** `obj` without `key`. Not `const { [key]: _, ...rest }`: the React Compiler can't compile that. */
function withoutKey<T>(obj: Record<string, T>, key: string): Record<string, T> {
  const rest = { ...obj };
  delete rest[key];
  return rest;
}

const slotNumber = (slot: string) => Number(/^views-(\d+)$/.exec(slot)?.[1]) || 0;
/** A slot no chat holds. Two chats on one slot share one browser (the same tabs and native
 *  pages), so each switch between them closed the page of the other; the counter alone isn't
 *  enough, as a hot reload of this module starts it over while the chats keep theirs. */
function nextSlot(taken: Record<string, ChatViews>): string {
  catchUpSlots(taken);
  return `views-${++viewSlotSeq}`;
}

function catchUpSlots(taken: Record<string, ChatViews>): void {
  for (const v of Object.values(taken)) viewSlotSeq = Math.max(viewSlotSeq, slotNumber(v.slot));
  // A deleted chat's browser leaves its tabs saved for a reload: a new chat on that slot would
  // come up with the other chat's pages.
  for (const [key] of reloadStateEntries("browser:")) viewSlotSeq = Math.max(viewSlotSeq, slotNumber(key.slice("browser:".length)));
}

const freshChatViews = (taken: Record<string, ChatViews>): ChatViews => ({
  open: false,
  views: [],
  previewFile: "",
  slot: nextSlot(taken),
  previewStarted: false,
  usedAt: 0,
  workspace: null,
});

/** The panels each chat had open before the app's page reloaded, so the browser, terminal and
 *  other views come back as they were (their native pages and shells kept running). */
export function restoreChatViews(): Record<string, ChatViews> {
  const saved = loadReloadState<Record<string, ChatViews>>("views") ?? {};
  const seen = new Set<string>();
  for (const v of Object.values(saved)) {
    // Saved before the panel could hold several views.
    if (!Array.isArray(v.views)) v.views = [(v as { view?: ViewId }).view ?? "preview"];
    // Saved while a chat that never opened its panel had the browser in it.
    if (!v.open && v.front === undefined && !v.previewStarted) v.views = v.views.filter((id) => id !== "preview");
    // A view that no longer exists would come back as an empty pane, and the side chat's
    // conversation lives in memory: after a reload it would come back empty.
    v.views = v.views.filter((id) => (id as string) !== "music" && id !== "sidechat");
    if (!v.views.length) v.open = false;
    // Saved while two chats shared a slot: the second gets a browser of its own.
    if (seen.has(v.slot)) v.slot = nextSlot(saved);
    seen.add(v.slot);
  }
  catchUpSlots(saved);
  return saved;
}

/** The side panel of each chat: which views it shows, the file or address in its browser, and
 *  which chats keep a live preview in the background. `busy` are the chats with a turn running:
 *  their browsers are never put to sleep below MAX_BUSY_PREVIEWS. */
export function useChatViews(
  activeId: string | null,
  workspace: string | null,
  workspaceOf: (chatId: string) => string | null,
  busy: ReadonlySet<string> = NO_CHATS,
) {
  const [viewsByChat, setViewsByChat] = useState<Record<string, ChatViews>>(restoreChatViews);
  useEffect(() => saveReloadState("views", viewsByChat), [viewsByChat]);
  // The agent's browser tools find each chat's own browser by its slot.
  useEffect(() => setPreviewSlots(Object.fromEntries(Object.entries(viewsByChat).map(([k, v]) => [k, v.slot]))), [viewsByChat]);
  const viewKey = activeId ?? DRAFT_VIEWS;
  const viewKeyRef = useRef(viewKey);
  useLayoutEffect(() => {
    viewKeyRef.current = viewKey;
    setPanelVisualChat(activeId);
  }, [viewKey, activeId]);
  const workspaceOfRef = useRef(workspaceOf);
  useLayoutEffect(() => { workspaceOfRef.current = workspaceOf; });
  // The agent's video tools route by the chat on screen and each chat's folder.
  useLayoutEffect(() => {
    setVideoChatContext({ active: () => (viewKeyRef.current === DRAFT_VIEWS ? undefined : viewKeyRef.current), workspaceOf: (chat) => workspaceOfRef.current(chat) });
  }, []);
  const currentViews = viewsByChat[viewKey];
  const viewsOpen = currentViews?.open ?? false;
  const front = currentViews ? frontView(currentViews) : null;
  /** What is on screen: the view in front, while the panel is open. */
  const openViews = useMemo<ViewId[]>(() => (viewsOpen && front ? [front] : []), [viewsOpen, front]);
  const previewShown = openViews.includes("preview");
  const patchViews = useCallback((patch: (cur: ChatViews) => Partial<ChatViews>) => {
    setViewsByChat((prev) => {
      const key = viewKeyRef.current;
      const cur = prev[key] ?? freshChatViews(prev);
      return { ...prev, [key]: { ...cur, ...patch(cur) } };
    });
  }, []);
  /** A browser used behind another tab runs out of sight, as one of a chat in the background. */
  const startedBehind = useCallback((cur: ChatViews): Partial<ChatViews> => {
    const key = viewKeyRef.current;
    return cur.previewStarted ? {} : { previewStarted: true, usedAt: Date.now(), workspace: key === DRAFT_VIEWS ? null : workspaceOfRef.current(key) };
  }, []);
  /** Opens a page in the browser of `chat`: the panel comes up for the chat on screen, and a chat
   *  in the background loads it out of sight, never in the browser the user is looking at. */
  const showPreviewOf = useCallback((chat: string, previewFile: string, opts?: { auto?: boolean }) => {
    if (chat === viewKeyRef.current) {
      // A file the agent wrote doesn't take the place of the view the user has in front: the
      // browser takes the file in a tab behind it.
      patchViews((cur) => ({ previewFile, ...agentTouch(cur), ...startedBehind(cur), ...(opts?.auto ? withViewBehind(cur, "preview") : withView(cur, "preview")) }));
      return;
    }
    setViewsByChat((prev) => {
      const cur = prev[chat] ?? freshChatViews(prev);
      const now = Date.now();
      return { ...prev, [chat]: { ...cur, previewFile, previewStarted: true, usedAt: now, agentAt: now, workspace: workspaceOfRef.current(chat) } };
    });
  }, [patchViews, startedBehind]);
  const openView = useCallback((v: ViewId) => patchViews((cur) => withView(cur, v)), [patchViews]);
  const claimDraftViews = useCallback((id: string) => {
    claimDraftPanelVisual(id);
    setViewsByChat((prev) => {
      const draft = prev[DRAFT_VIEWS];
      if (!draft) return prev;
      return { ...withoutKey(prev, DRAFT_VIEWS), [id]: draft };
    });
  }, []);
  const dropChatViews = useCallback((id: string) => {
    if (id !== DRAFT_VIEWS) dropPanelVisual(id);
    setViewsByChat((prev) => {
      if (!prev[id]) return prev;
      return withoutKey(prev, id);
    });
  }, []);

  const prevActiveIdRef = useRef(activeId);
  useEffect(() => {
    const prev = prevActiveIdRef.current;
    prevActiveIdRef.current = activeId;
    if (activeId === null && prev !== null) dropChatViews(DRAFT_VIEWS);
    // The new chat's visual goes when the user leaves it unsent (sending claims it first), not
    // when a new chat opens: a tile's artifact may be put there before this runs.
    if (prev === null && activeId !== null) dropPanelVisual(null);
  }, [activeId, dropChatViews]);
  useEffect(() => {
    if (previewShown) patchViews(() => ({ previewStarted: true, usedAt: Date.now(), workspace }));
  }, [viewKey, previewShown, workspace, patchViews]);
  // Which browsers have pages is read when the choice is made (a browser starts, the user
  // switches chats, a turn starts or ends), not followed between those moments.
  const previewSlots = useMemo<PreviewSlot[]>(
    () =>
      livePreviews(viewsByChat, viewKey, busy, slotHasPages).map(([k, v]) => ({
        slot: v.slot,
        workspace: k === viewKey ? workspace : v.workspace,
        previewFile: v.previewFile,
      })),
    [viewsByChat, viewKey, workspace, busy],
  );
  // Chat links, when the browser is set to open them in the app.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const url = (e as CustomEvent<string>).detail;
      if (!url) return;
      patchViews((cur) => ({ previewFile: url, ...withView(cur, "preview") }));
    };
    // The agent's browser tools bring their chat's browser to the front before they use it.
    // A chat in the background gets its browser started out of sight instead: showing it in
    // the chat on screen put one project's pages (the user's mail) in another's panel.
    const onShow = (e: Event) => {
      const chat = (e as CustomEvent<{ chat?: string } | undefined>).detail?.chat;
      if (!chat || chat === viewKeyRef.current) {
        // Each of its commands asks for it: one the user left behind another tab stays there.
        patchViews((cur) => ({ ...(cur.open && cur.views.includes("preview") ? startedBehind(cur) : withView(cur, "preview")), ...agentTouch(cur) }));
        return;
      }
      setViewsByChat((prev) => {
        const cur = prev[chat] ?? freshChatViews(prev);
        const ws = workspaceOfRef.current(chat);
        const now = Date.now();
        // Already live: touching it on every call would only re-render the panel.
        if (cur.previewStarted && cur.workspace === ws && now - (cur.agentAt ?? 0) < TOUCH_MS) return prev;
        return { ...prev, [chat]: { ...cur, previewStarted: true, usedAt: now, agentAt: now, workspace: ws } };
      });
    };
    // A file path clicked in the chat opens in the Files panel.
    const onFile = () => patchViews((cur) => withView(cur, "files"));
    // The agent's VideoOpen shows the Video view in its own chat's panel; the view picks the
    // project up with takePendingVideoOpen when it mounts.
    const onVideo = (e: Event) => {
      const chat = (e as CustomEvent<VideoOpenRequest | undefined>).detail?.chat;
      if (!chat || chat === viewKeyRef.current) {
        patchViews((cur) => withView(cur, "video"));
        return;
      }
      setViewsByChat((prev) => {
        const cur = prev[chat] ?? freshChatViews(prev);
        return { ...prev, [chat]: { ...cur, ...withView(cur, "video") } };
      });
    };
    // The agent's ShowPane. A chat in the background gets the pane in its own panel, there when
    // the user goes back to it; the panel on screen stays as it is. Changes goes through its own
    // way in (openDiff), which opens it at once and at the file.
    const onPane = (e: Event) => {
      const req = (e as CustomEvent<ShowPaneRequest | undefined>).detail;
      if (!req) return;
      const chat = req.chat;
      if (chat && chat !== viewKeyRef.current) {
        setViewsByChat((prev) => {
          const cur = prev[chat] ?? freshChatViews(prev);
          return { ...prev, [chat]: { ...cur, ...withView(cur, req.pane) } };
        });
        return;
      }
      if (req.pane === "diff") openDiff(req.path);
      else if (req.pane === "files" && req.path) openInFilesPanel(req.path);
      else patchViews((cur) => withView(cur, req.pane));
    };
    window.addEventListener(SHOW_PANE_EVENT, onPane);
    window.addEventListener(OPEN_IN_BROWSER_EVENT, onOpen);
    window.addEventListener(OPEN_VIDEO_EVENT, onVideo);
    // "Edit in Video" on a file: the Video view takes the file from editVideoFile.ts.
    const onEditVideo = () => patchViews((cur) => withView(cur, "video"));
    window.addEventListener(EDIT_VIDEO_FILE_EVENT, onEditVideo);
    window.addEventListener(OPEN_PREVIEW_EVENT, onShow);
    window.addEventListener(OPEN_FILE_EVENT, onFile);
    return () => {
      window.removeEventListener(SHOW_PANE_EVENT, onPane);
      window.removeEventListener(OPEN_IN_BROWSER_EVENT, onOpen);
      window.removeEventListener(OPEN_VIDEO_EVENT, onVideo);
      window.removeEventListener(EDIT_VIDEO_FILE_EVENT, onEditVideo);
      window.removeEventListener(OPEN_PREVIEW_EVENT, onShow);
      window.removeEventListener(OPEN_FILE_EVENT, onFile);
    };
  }, [patchViews, startedBehind]);

  return {
    currentViews,
    viewsOpen,
    openViews,
    previewSlots,
    patchViews,
    front,
    showPreviewOf,
    openView,
    claimDraftViews,
    dropChatViews,
  };
}
