import { useEffect, useMemo } from "react";
import { listen } from "@tauri-apps/api/event";
import { latestStep, questionAtEnd, useSessionDirectoryHost, waitingAsks } from "@/lib/sessionDirectory";
import type { AppScope } from "./appScope";

/** What the chat's session cards and the notifications read about every session. */
export function useAppSessionDirectory({ blockedIds, pending, pendingQuestion, sessions, chats, streamingIds, latest }: Pick<AppScope, "blockedIds" | "pending" | "pendingQuestion" | "sessions" | "chats" | "streamingIds" | "latest">) {
  "use no memo"; // App isn't compiled either: what it memoizes, it memoizes by hand.
  // The chat's session cards (a session an agent created, a message from another) read this.
  const blockedKey = blockedIds.join("\n");
  // What each waiting session asks (a voice call tells the user), keyed by its text.
  const asksKey = JSON.stringify([...waitingAsks(pending, pendingQuestion)]);
  const sessionDirectory = useMemo(() => {
    const saved = new Set(sessions.map((s) => s.id));
    const blocked = new Set(blockedKey ? blockedKey.split("\n") : []);
    const asks = new Map<string, string>(JSON.parse(asksKey) as [string, string][]);
    // What each session at work is doing now, for the card of the sessions an agent created;
    // and the question a finished one's last reply ends with.
    const activity = new Map<string, string>();
    const questions = new Map<string, string>();
    for (const c of chats) {
      const last = c.messages[c.messages.length - 1];
      if (last?.role !== "assistant") continue;
      const step = streamingIds.has(c.id) ? latestStep(last.content) : undefined;
      if (step) activity.set(c.id, step);
      const question = streamingIds.has(c.id) || last.notice ? undefined : questionAtEnd(last.content);
      if (question) questions.set(c.id, question);
    }
    const entry = (e: { id: string; title: string; parentId?: string }) => ({
      id: e.id,
      title: e.title,
      parentId: e.parentId,
      working: streamingIds.has(e.id),
      waiting: blocked.has(e.id),
      activity: activity.get(e.id),
      asks: asks.get(e.id),
      question: questions.get(e.id),
    });
    return [...sessions.map(entry), ...chats.filter((c) => !saved.has(c.id)).map(entry)];
  }, [sessions, chats, streamingIds, blockedKey, asksKey]);
  useSessionDirectoryHost(sessionDirectory, latest.openFromNotification);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    const off = listen<string>("notification-open", (e) => {
      if (e.payload) latest.openFromNotification(e.payload);
    });
    return () => { void off.then((fn) => fn()); };
  }, [latest]);
}
