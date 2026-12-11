import { useEffect, useRef, useSyncExternalStore } from "react";
import { invoke } from "@/lib/ipc";
import { clearWrapUp, subscribeWrapUps, wrapUpStatuses, type WrapUpStatus } from "@/lib/turnWrapUp";
import { getNotificationLevel, useNotificationPrefsVersion } from "@/lib/notificationPrefs";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
/** The overlay's pixels: Windows draws it at 16 px, so 32 covers a 200 % screen. */
const SIZE = 32;

/** How many sessions wait on the user: a permission or a question open, or a finished turn whose
 *  wrap-up said it's blocked on them. A permission or a question whose notifications are off in
 *  Settings isn't counted. */
export function attentionCount(
  working: ReadonlySet<string>,
  permission: ReadonlySet<string>,
  question: ReadonlySet<string>,
  statuses: Record<string, WrapUpStatus>,
  counts: { permission: boolean; question: boolean } = { permission: true, question: true },
): number {
  const ids = new Set([...(counts.permission ? permission : []), ...(counts.question ? question : [])]);
  for (const [id, s] of Object.entries(statuses)) if (s.blocked && !working.has(id)) ids.add(id);
  return ids.size;
}

/** The count as the taskbar overlay: a red disc with the number ("9+" past nine), as RGBA. */
function drawBadge(count: number): number[] | null {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#dc2626";
  ctx.beginPath();
  ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, Math.PI * 2);
  ctx.fill();
  const text = count > 9 ? "9+" : String(count);
  ctx.fillStyle = "#ffffff";
  ctx.font = `bold ${text.length > 1 ? 17 : 22}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, SIZE / 2, SIZE / 2 + 1);
  return Array.from(ctx.getImageData(0, 0, SIZE, SIZE).data);
}

/** Which needs-you kinds the count includes. Takes the preferences' version so a render after
 *  a change reads them again instead of reusing an earlier answer. */
function countedKinds(_version: number): { permission: boolean; question: boolean } {
  return { permission: getNotificationLevel("permission") !== "off", question: getNotificationLevel("question") !== "off" };
}

/**
 * Keeps the app's taskbar (or dock) icon showing how many sessions wait on the user, and drops a
 * session's old wrap-up status when it starts a new turn (turnWrapUp.ts): the new turn's wrap-up
 * says where it stands next.
 */
export function useAttentionBadge(working: ReadonlySet<string>, permission: ReadonlySet<string>, question: ReadonlySet<string>): void {
  const statuses = useSyncExternalStore(subscribeWrapUps, wrapUpStatuses);
  const prev = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const now = Date.now();
    for (const id of working) if (!prev.current.has(id)) clearWrapUp(id, now);
    prev.current = new Set(working);
  }, [working]);

  const counts = countedKinds(useNotificationPrefsVersion());
  const count = attentionCount(working, permission, question, statuses, counts);
  useEffect(() => {
    if (!isTauri) return;
    const rgba = count > 0 ? drawBadge(count) : null;
    void invoke("nyxs_set_badge", { count, rgba, size: rgba ? SIZE : null }).catch(() => {});
  }, [count]);
}
