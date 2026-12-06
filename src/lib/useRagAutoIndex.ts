import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { ragConfig, ragIndex, ragServiceAllowed, ragSyncKeywords } from "@/lib/rag";
import { onRagIndexRequest, setRagRunStatus } from "@/lib/ragStatus";

/** Keeps the semantic index of the open folder current when auto-indexing is on: shortly after
 *  the folder opens, and whenever `reindexRag` is called (after a turn that edited files). It
 *  never runs during a reply: a request made then waits until every reply has ended. Nothing is
 *  embedded for a project whose text may not go to the Nyxs service (ragServiceAllowed), though
 *  its keyword index, built on this PC, is kept current either way (code_search.rs). With
 *  `explicit` (the user just said "Index", or asked from Settings), it runs with auto-indexing
 *  off too. Each pass reports how it goes (ragStatus) so Settings shows it, failures included. */
export function useRagAutoIndex(workspace: string | null, idle: boolean) {
  const inFlightRef = useRef(false);
  const pendingRef = useRef<{ ws: string; explicit: boolean } | null>(null);
  const idleRef = useRef(idle);
  useLayoutEffect(() => { idleRef.current = idle; }, [idle]);

  const reindexRag = useCallback((ws: string | null, explicit = false) => {
    if (!ws || inFlightRef.current) return;
    const cfg = ragConfig();
    if (!cfg.enabled || (!cfg.autoIndex && !explicit)) return;
    if (!idleRef.current) {
      pendingRef.current = { ws, explicit };
      return;
    }
    inFlightRef.current = true;
    // The keyword index is built on this PC and sends nothing, so it needs no consent; a failure
    // there doesn't keep the semantic index from updating.
    void ragSyncKeywords(ws)
      .catch((e: unknown) => console.warn("[rag] keyword index failed:", e))
      .then(() => ragServiceAllowed(ws))
      .then(async (allowed) => {
        if (!allowed) return;
        setRagRunStatus(ws, { state: "indexing", done: 0, total: 0 });
        await ragIndex(ws, (p) => setRagRunStatus(ws, { state: "indexing", done: p.embedded, total: p.total }));
        setRagRunStatus(ws, undefined);
      })
      .catch((e) => {
        // Tried again on the next change; Settings shows it failed until then.
        console.warn("[rag] indexing failed:", e);
        setRagRunStatus(ws, { state: "failed" });
      })
      .finally(() => { inFlightRef.current = false; });
  }, []);

  useEffect(() => {
    if (!idle || !pendingRef.current) return;
    const { ws, explicit } = pendingRef.current;
    pendingRef.current = null;
    reindexRag(ws, explicit);
  }, [idle, reindexRag]);

  useEffect(() => {
    if (!workspace) return;
    const id = setTimeout(() => reindexRag(workspace), 2000);
    return () => clearTimeout(id);
  }, [workspace, reindexRag]);

  useEffect(() => onRagIndexRequest((ws) => reindexRag(ws, true)), [reindexRag]);

  return reindexRag;
}
