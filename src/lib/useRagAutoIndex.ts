import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { ragConfig, ragIndex, ragServiceAllowed, ragSyncKeywords } from "@/lib/rag";
import { onRagIndexRequest, setRagRunStatus } from "@/lib/ragStatus";
import { afterStartup } from "@/lib/splash";

/** How long after a folder opens its automatic pass runs. A pass walks and reads the whole project
 *  (Rust works out what changed): at 2 s it ran while the app was still opening. */
const OPEN_DELAY_MS = 10_000;

/** Keeps the semantic index of the open folder current when auto-indexing is on: a few seconds
 *  after the folder opens (and the start-up's splash has gone), and whenever `reindexRag` is called (after a turn that edited files). An
 *  automatic pass never runs during a reply: it waits until every reply has ended. Nothing is
 *  embedded for a project whose text may not go to the Nyxs service (ragServiceAllowed), though
 *  its keyword index, built on this PC, is kept current either way (code_search.rs). With
 *  `explicit` (the user just said "Index", or asked from Settings), it runs with auto-indexing
 *  off too. Each pass reports how it goes (ragStatus) so Settings shows it, failures included. */
export function useRagAutoIndex(workspace: string | null, idle: boolean) {
  const inFlightRef = useRef(false);
  const pendingRef = useRef<{ ws: string; explicit: boolean } | null>(null);
  const idleRef = useRef(idle);
  useLayoutEffect(() => { idleRef.current = idle; }, [idle]);
  /** The pass itself, so the one that ends can start the next request waiting for it. */
  const selfRef = useRef<(ws: string | null, explicit?: boolean) => void>(() => {});

  const reindexRag = useCallback((ws: string | null, explicit = false) => {
    if (!ws) return;
    const cfg = ragConfig();
    if (!cfg.enabled || (!cfg.autoIndex && !explicit)) return;
    // The user's own "Index now" runs at once: with sessions answering one after another, waiting
    // for every reply to end meant the button did nothing at all. Only automatic passes wait.
    if (inFlightRef.current || (!idleRef.current && !explicit)) {
      if (explicit || !pendingRef.current?.explicit) pendingRef.current = { ws, explicit };
      return;
    }
    inFlightRef.current = true;
    void ragServiceAllowed(ws)
      .then(async (allowed) => {
        // Shown from the start: the keyword pass alone can take a while on a big project.
        if (allowed) setRagRunStatus(ws, { state: "indexing", done: 0, total: 0 });
        // The keyword index is built on this PC and sends nothing, so it needs no consent; a
        // failure there doesn't keep the semantic index from updating.
        await ragSyncKeywords(ws).catch((e: unknown) => console.warn("[rag] keyword index failed:", e));
        if (!allowed) return;
        await ragIndex(ws, (p) => setRagRunStatus(ws, { state: "indexing", done: p.embedded, total: p.total }));
        setRagRunStatus(ws, undefined);
      })
      .catch((e) => {
        // Tried again on the next change; Settings shows it failed until then.
        console.warn("[rag] indexing failed:", e);
        setRagRunStatus(ws, { state: "failed" });
      })
      .finally(() => {
        inFlightRef.current = false;
        // A request that came during this pass runs now (an automatic one once replies end).
        const next = pendingRef.current;
        if (next && (next.explicit || idleRef.current)) {
          pendingRef.current = null;
          selfRef.current(next.ws, next.explicit);
        }
      });
  }, []);
  useLayoutEffect(() => { selfRef.current = reindexRag; }, [reindexRag]);

  useEffect(() => {
    if (!idle || !pendingRef.current) return;
    const { ws, explicit } = pendingRef.current;
    pendingRef.current = null;
    reindexRag(ws, explicit);
  }, [idle, reindexRag]);

  useEffect(() => {
    if (!workspace) return;
    let id: ReturnType<typeof setTimeout> | null = null;
    const cancel = afterStartup(() => {
      id = setTimeout(() => reindexRag(workspace), OPEN_DELAY_MS);
    });
    return () => {
      cancel();
      if (id) clearTimeout(id);
    };
  }, [workspace, reindexRag]);

  useEffect(() => onRagIndexRequest((ws) => reindexRag(ws, true)), [reindexRag]);

  return reindexRag;
}
