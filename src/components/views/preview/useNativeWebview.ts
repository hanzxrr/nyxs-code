import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { localizedError } from "@/lib/i18n";
import { invoke } from "@/lib/ipc";
import {
  openPreviewWebview,
  setPreviewWebviewBounds,
  hidePreviewWebview,
  closePreviewWebview,
  placedPreviewBounds,
  type Bounds,
} from "@/lib/previewWebview";
import { endPanelDrag, followPanelDrag, pageColor } from "@/lib/previewDrag";
import { setNativeViewShown } from "@/lib/nativeViews";
import { useSplashUp } from "@/lib/splash";
import { isPanelDragging, onPanelDragEnd } from "@/lib/panelDrag";
import { isWindows } from "@/lib/plugins/paths";
import { NATIVE_HOLES, decodeImage, nextPaint } from "./helpers";
import { useCoveredByApp, useWebviewHoles } from "./webviewHoles";

/** Where the tab's native webview goes (`contentBounds`), and whether it has to hide: behind
 *  the app's own menus and dialogs, in a background tab, under the start-up splash. */
export function useWebviewVisibility({
  tabId,
  active,
  extUrl,
  contentRef,
  rootRef,
  menuOpen,
  serversOpen,
  pickTipShown,
  barShown,
  setMenuOpen,
  setServersOpen,
}: {
  tabId: string;
  active: boolean;
  extUrl: string;
  contentRef: RefObject<HTMLDivElement | null>;
  rootRef: RefObject<HTMLDivElement | null>;
  menuOpen: boolean;
  serversOpen: boolean;
  pickTipShown: boolean;
  barShown: boolean;
  setMenuOpen: (open: boolean) => void;
  setServersOpen: (open: boolean) => void;
}) {
  // A website stays on screen while the panel is resized: its bounds follow the drag (the
  // ResizeObserver below), and the mouse stays with the drag even over it.

  const contentBounds = useCallback((): Bounds | null => {
    const el = contentRef.current;
    const r = el?.getBoundingClientRect();
    if (!r) return null;
    // The native webview draws over the page, so it would cover the panel's resize handle:
    // leave that strip uncovered.
    const handle = el?.closest("aside")?.querySelector("[data-panel-resize]")?.getBoundingClientRect();
    const left = handle && handle.right > r.left && handle.left <= r.left ? handle.right : r.left;
    // Never past the window's edges: a panel wider than a shrunken window would otherwise put
    // a page bigger than the window on it.
    const right = Math.min(r.right, window.innerWidth);
    const bottom = Math.min(r.bottom, window.innerHeight);
    return { x: left, y: r.top, width: Math.max(0, right - left), height: Math.max(0, bottom - r.top) };
  }, [contentRef]);
  const { covered, dialog } = useCoveredByApp(contentRef, rootRef, contentBounds, active && !!extUrl);
  const holesActive = NATIVE_HOLES && (menuOpen || serversOpen || pickTipShown || barShown || dialog) && active && !!extUrl;
  useWebviewHoles(rootRef, tabId, contentBounds, holesActive, dialog);
  // A click on the page around a menu goes to the native webview, never to the app's
  // click-outside handlers; the app only sees its window lose focus.
  useEffect(() => {
    if (!holesActive) return;
    const close = () => { setMenuOpen(false); setServersOpen(false); };
    window.addEventListener("blur", close);
    return () => window.removeEventListener("blur", close);
  }, [holesActive, setMenuOpen, setServersOpen]);
  const overlayOpen = (!NATIVE_HOLES && (menuOpen || serversOpen)) || covered;
  // After a reload the restored tab would show its website over the start-up splash.
  const splashUp = useSplashUp();
  const webviewHidden = overlayOpen || !active || splashUp;
  return { contentBounds, overlayOpen, webviewHidden };
}

/** Opens, moves, hides and closes the tab's native webview for `extUrl`. Returns the snapshot
 *  shown in its place while an overlay of the app hides it. */
export function useNativeWebview({
  tabId,
  active,
  extUrl,
  webviewHidden,
  overlayOpen,
  contentBounds,
  contentRef,
  profile,
  awaitingRestore,
  setExtError,
}: {
  tabId: string;
  active: boolean;
  extUrl: string;
  webviewHidden: boolean;
  overlayOpen: boolean;
  contentBounds: () => Bounds | null;
  contentRef: RefObject<HTMLDivElement | null>;
  profile: string;
  awaitingRestore: RefObject<boolean>;
  setExtError: (error: string) => void;
}) {
  const [frozen, setFrozen] = useState<{ url: string; src: string; left: number; width: number; height: number } | null>(null);
  const webviewShown = useRef(false);
  const webviewSeq = useRef(0);
  /** The address the tab's native webview was last opened at ("" while it has none). Opening
   *  one already open there (a page restored after a reload) changes nothing. */
  const openedUrl = useRef("");

  // While the tab has no page yet (its server is starting), WebView2 loads the tab's cookie
  // profile: making the first webview of a cold profile held up the app's main thread 1-2 s.
  useEffect(() => {
    if (!extUrl) void invoke("preview_warm", { profile }).catch(() => undefined);
  }, [extUrl, profile]);

  // Each tab owns its native webview; a tab in the background only hides it, so the page
  // stays loaded (scroll, forms, where the user browsed to) like in a real browser.
  useEffect(() => {
    const seq = ++webviewSeq.current;
    if (!extUrl) {
      if (awaitingRestore.current) return;
      webviewShown.current = false;
      openedUrl.current = "";
      setNativeViewShown(tabId, false);
      void closePreviewWebview(tabId);
      return;
    }
    if (webviewHidden) {
      const b = contentBounds();
      // A site opened while the tab is out of sight (the agent of a chat in the background, or
      // one behind a menu) loads hidden, at the panel's size or a common one while it has none.
      if (openedUrl.current !== extUrl && !awaitingRestore.current) {
        openedUrl.current = extUrl;
        const size = b && b.width >= 200 && b.height >= 200 ? b : { x: 0, y: 0, width: 1280, height: 800 };
        webviewShown.current = false;
        setNativeViewShown(tabId, false);
        void openPreviewWebview(tabId, extUrl, size, profile, true).catch((e) => setExtError(localizedError(e)));
        return;
      }
      const freeze = overlayOpen && active && webviewShown.current && b;
      void (async () => {
        if (freeze) {
          // The picture is taken where the page is, not where its box is now: the box can have
          // moved when this runs, and its area cut the page and stretched it.
          const at = (await placedPreviewBounds(tabId)) ?? freeze;
          // JPEG made in Rust at the page's full size: a fraction of a PNG's bytes to send and
          // decode, so the picture takes the page's place sooner.
          const shot = await invoke<{ data: string }>("preview_capture_jpeg", { ...at, tab: tabId, max: 8192, crop: null }).catch(() => null);
          if (seq !== webviewSeq.current) return;
          if (shot) {
            const src = `data:image/jpeg;base64,${shot.data}`;
            // Hiding the webview before the snapshot is on screen showed the empty panel for a
            // moment, a visible blink: decode it first and wait until it has been painted.
            await decodeImage(src);
            const rect = contentRef.current?.getBoundingClientRect();
            const now = contentBounds();
            if (seq !== webviewSeq.current) return;
            if (rect && now) {
              // Pinned to the box's left edge, where the page will be, in case the box moved.
              setFrozen({ url: extUrl, src, left: now.x - rect.left, width: at.width, height: at.height });
              await nextPaint();
              if (seq !== webviewSeq.current) return;
            }
          }
        }
        webviewShown.current = false;
        await hidePreviewWebview(tabId);
        setNativeViewShown(tabId, false);
      })();
      return;
    }
    const b = contentBounds();
    if (!b) return;
    openedUrl.current = extUrl;
    openPreviewWebview(tabId, extUrl, b, profile)
      .then(() => {
        webviewShown.current = true;
        setNativeViewShown(tabId, true);
        if (seq === webviewSeq.current) setFrozen(null);
      })
      .catch((e) => setExtError(localizedError(e)));
  }, [tabId, extUrl, webviewHidden, overlayOpen, active, contentBounds, profile, awaitingRestore, contentRef, setExtError]);

  useEffect(() => {
    if (!extUrl || webviewHidden) return;
    const el = contentRef.current;
    if (!el) return;
    let last: Bounds | null = null;
    // While the panel's edge is dragged, what shows between it and the page has the page's color.
    let painted = false;
    const paint = (color: string) => {
      const under = el.firstElementChild;
      if (under instanceof HTMLElement) under.style.backgroundColor = color;
    };
    const follow = (b: Bounds) => {
      followPanelDrag(tabId, b);
      if (painted) return;
      painted = true;
      void pageColor(tabId).then((color) => { if (color && painted) paint(color); });
    };
    const letGo = () => {
      endPanelDrag(tabId);
      if (!painted) return;
      painted = false;
      void placedPreviewBounds(tabId).then(() => { if (!painted) paint(""); });
    };
    const update = (onlyIfMoved = false) => {
      const b = contentBounds();
      if (!b) return;
      if (onlyIfMoved && last && b.x === last.x && b.y === last.y && b.width === last.width && b.height === last.height) return;
      last = b;
      if (isPanelDragging() && isWindows()) follow(b);
      else setPreviewWebviewBounds(tabId, b);
    };
    const onResize = () => update();
    const ro = new ResizeObserver(onResize);
    ro.observe(el);
    window.addEventListener("resize", onResize);
    // The observers only see the box change size. A box that only moves (a layout change that
    // shifts it, the window coming back from the computer-control corner) left the page where
    // it was, over the chat: check now and then that it's still in place.
    const check = window.setInterval(() => update(true), 400);
    const offDragEnd = onPanelDragEnd(() => { letGo(); update(); });
    return () => { offDragEnd(); letGo(); ro.disconnect(); window.removeEventListener("resize", onResize); window.clearInterval(check); };
  }, [tabId, extUrl, webviewHidden, contentBounds, contentRef]);

  useEffect(() => () => { setNativeViewShown(tabId, false); void closePreviewWebview(tabId); }, [tabId]);

  return frozen;
}
