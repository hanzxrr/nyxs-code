import { renameSession } from "@/lib/sessionStorage";
import type { AppScope } from "./appScope";

export async function renameSaved(id: string, title: string, env: Pick<AppScope, "sessions" | "workspace" | "setSessions" | "setChats">) {
  const { sessions, workspace, setSessions, setChats } = env;
  const t = title.trim();
  if (!t) return;
  const ws = sessions.find((s) => s.id === id)?.workspace ?? workspace;
  await renameSession(ws, id, t);
  setSessions((prev) => prev.map((s) => (s.id === id ? { ...s, title: t } : s)));
  setChats((prev) => prev.map((c) => (c.id === id ? { ...c, title: t } : c)));
}
