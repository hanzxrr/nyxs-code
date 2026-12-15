import { invoke } from "@/lib/ipc";
import { listen } from "@tauri-apps/api/event";
import { BackgroundWaker } from "@/lib/backgroundWake";
import { onDetachedAgent } from "@/lib/detachedAgents";
import type { AppScope } from "./appScope";

export function watchBackgroundShells(env: Pick<AppScope, "abortControllers" | "wakeChatRef" | "backgroundWakerRef">) {
  const { abortControllers, wakeChatRef, backgroundWakerRef } = env;
  const waker = new BackgroundWaker({
    isTurnRunning: (chatId) => abortControllers.current.has(chatId),
    readTail: async (shellId) =>
      (await invoke<{ output: string }>("agent_bg_output", { id: shellId, after: 0, waitMs: 0 })).output,
    wake: (chatId, shells) => void wakeChatRef.current?.(chatId, shells),
  });
  backgroundWakerRef.current = waker;
  const unlisten = listen<{ id: string; status: string; code: number | null }>("bg-shell-exit", (e) => {
    void waker.exited(e.payload.id, e.payload.status, e.payload.code);
  });
  // A monitor's new lines wake its chat's agent (the Monitor tool).
  const unlistenOutput = listen<{ id: string; line: string }>("bg-shell-output", (e) => waker.output(e.payload.id, e.payload.line));
  // Sub-agents "Send now" let go: their reports wake the chat as a finished command does.
  const offAgents = onDetachedAgent((e) => {
    if (e.kind === "started") waker.agentStarted(e.chatId, e.id, e.title);
    else waker.agentFinished(e.id, e.status, e.report);
  });
  return () => {
    void unlisten.then((f) => f());
    void unlistenOutput.then((f) => f());
    offAgents();
    if (backgroundWakerRef.current === waker) backgroundWakerRef.current = null;
  };
}
