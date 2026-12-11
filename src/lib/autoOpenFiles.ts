import { invoke } from "@/lib/ipc";
import { getBrowserPrefs } from "@/lib/browserPrefs";
import { getMergedSnapshot } from "@/lib/settingsRuntime";
import { reloadPreviewFile } from "@/lib/previewControl";
import type { ToolDetail } from "@/lib/toolDetail";

/** Pages, pictures, PDFs and videos: the files the built-in browser shows by themselves. */
export const AUTO_OPEN_FILE = /\.(html?|png|jpe?g|gif|webp|svg|pdf|mp4|webm|mov)$/i;

/** The tools that create or change a file they name, as every engine reports them (Claude Code's
 *  and the CLIs' edits come through as these too). */
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "WritePdf"]);

const isAbsolute = (p: string) => /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith("/") || p.startsWith("\\\\") || /^ssh:\/\//i.test(p);

/** The file a finished write tool left that the browser should open, absolute; null otherwise. */
export function autoOpenTarget(detail: ToolDetail, workspace: string | null): string | null {
  if (!detail.endedAt || !WRITE_TOOLS.has(detail.name)) return null;
  const p = detail.detail.trim();
  if (!p || !AUTO_OPEN_FILE.test(p)) return null;
  if (isAbsolute(p)) return p;
  if (!workspace) return null;
  return `${workspace.replace(/[\\/]+$/, "")}/${p.replace(/^\.[\\/]/, "")}`;
}

/** Both the setting and the browser tools are on. */
export function autoOpenEnabled(): boolean {
  if (!getBrowserPrefs().autoOpenFiles) return false;
  return (getMergedSnapshot() as { allowPreview?: boolean }).allowPreview !== false;
}

export interface AutoOpenDeps {
  /** Opens `path` in the browser of the chat (see useChatViews' showPreviewOf). */
  open: (path: string) => void;
  /** Reloads the tab that already shows `path`, and says whether one did. */
  reload?: (path: string) => boolean;
  exists?: (path: string) => Promise<boolean>;
  enabled?: () => boolean;
}

const defaultExists = (path: string) => invoke<boolean>("agent_path_exists", { path }).catch(() => false);

/**
 * Feeds a turn's tool events in: each page, picture, PDF or video the agent writes opens in the
 * chat's built-in browser. A file already open there is reloaded instead of opened again, and a
 * tool call counts once however many times its detail is reported.
 */
export function createAutoOpener(chat: string, workspace: string | null, deps: AutoOpenDeps) {
  const { open, reload = (p: string) => reloadPreviewFile(chat, p), exists = defaultExists, enabled = autoOpenEnabled } = deps;
  const seen = new Set<string>();
  return async (id: string, detail: ToolDetail): Promise<void> => {
    if (seen.has(id)) return;
    const path = autoOpenTarget(detail, workspace);
    if (!path) return;
    seen.add(id);
    if (!enabled()) return;
    // A write that failed left nothing to show.
    if (!(await exists(path))) return;
    if (reload(path)) return;
    open(path);
  };
}
