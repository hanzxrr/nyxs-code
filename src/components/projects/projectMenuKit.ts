import { useEffect, type RefObject } from "react";
import { cn } from "@/lib/utils";
import type { Project } from "@/lib/projects/types";

/** A menu's panel and its rows, as the house menus (nyxs-menus). */
export const MENU_PANEL = "z-30 rounded-[8px] border border-bg-300 bg-bg-100 p-1.5 shadow-xl";
export const MENU_ITEM = "w-full flex items-center justify-between gap-6 px-2.5 py-1.5 rounded-[6px] text-left text-[13px] whitespace-nowrap transition-colors";
export const MENU_ROW = cn(MENU_ITEM, "text-text-200 hover:bg-bg-200 hover:text-text-100");
export const MENU_SEPARATOR = "h-px bg-bg-300 my-1.5 -mx-1.5";

/** Closes on a click outside `ref` and on Escape; while open, `onKey` gets the other keys. */
export function useMenuDismiss(open: boolean, ref: RefObject<HTMLElement | null>, onClose: () => void, onKey?: (e: KeyboardEvent) => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      onKey?.(e);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", key);
    };
  }, [open, ref, onClose, onKey]);
}

/** Runs `onRun` for the letter pressed while a menu is open (Claude's shortcuts). */
export function letterKeys<A extends string>(keys: Partial<Record<A, string>>, onRun: (a: A) => void) {
  return (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    const hit = (Object.keys(keys) as A[]).find((a) => keys[a] === e.key.toUpperCase());
    if (hit) {
      e.preventDefault();
      onRun(hit);
    }
  };
}

export type ProjectAction = "pin" | "unread" | "rename" | "settings" | "feedback" | "archive" | "delete";
/** The letter that runs each action while a project's menu is open, as in Claude's desktop app. */
export const PROJECT_KEYS: Partial<Record<ProjectAction, string>> = { pin: "P", unread: "U", rename: "R", settings: "S", archive: "A", delete: "D" };

/** The project with its archive flipped: archived now, or back out of the archive. */
export function toggleArchived(project: Project): Project {
  const { archivedAt, ...rest } = project;
  return archivedAt ? rest : { ...rest, archivedAt: Date.now() };
}
