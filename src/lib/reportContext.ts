import { useEffect } from "react";
import { invoke } from "@/lib/ipc";

/** What the app was showing and doing when something failed. Names of its own parts only: which
 *  project, chat or file it was stays out. */
export interface ReportContext {
  /** Where the window was: in front, behind another one, or not shown. */
  window: "front" | "behind" | "hidden";
  /** The page on screen (`code`, `settings`…) and the side panel's views. */
  section?: string;
  views?: string[];
  /** How many sessions were at work. */
  working?: number;
  /** How long the page had been open, in seconds. */
  uptime: number;
}

type Shown = Required<Pick<ReportContext, "section" | "views" | "working">>;
let shown: Shown | null = null;

/** Keeps what the app is showing at hand for the reports. */
export function useReportContext(section: string, views: readonly string[], working: number): void {
  useEffect(() => {
    shown = { section, views: [...views], working };
  }, [section, views, working]);
  useEffect(() => noteUiStep(`ui:view ${section}`), [section]);
}

export function reportContext(): ReportContext {
  return {
    window: document.hidden ? "hidden" : document.hasFocus() ? "front" : "behind",
    ...shown,
    uptime: Math.round(performance.now() / 1000),
  };
}

/** One of the last things the app's native side was asked (`stall_watch/trail.rs`): how long before,
 *  in ms, and how many times in a row. */
export interface TrailStep {
  what: string;
  ago: number;
  times: number;
}

/** The interface's own steps: what the user did (`ui:click button in sidebar`, `ui:key Ctrl+K`)
 *  and the pages shown (`ui:view settings`). A freeze inside a React render names no component,
 *  only React's scheduler, so these are what tell one from another. Only where in the app, never
 *  a label or what was typed: a label can carry a session's or a file's name. */
interface UiStep {
  what: string;
  /** `performance.now()` of the last time. */
  last: number;
  times: number;
}

const uiSteps: UiStep[] = [];
const KEEP_UI = 12;
/** As the native trail's: done again after this long, it's another time. */
const UI_BURST_MS = 30_000;

export function noteUiStep(what: string, now = performance.now()): void {
  const i = uiSteps.findIndex((s) => s.what === what);
  const old = i >= 0 ? uiSteps.splice(i, 1)[0] : null;
  const times = old && now - old.last < UI_BURST_MS ? old.times + 1 : 1;
  uiSteps.push({ what, last: now, times });
  if (uiSteps.length > KEEP_UI) uiSteps.shift();
}

/** The part of the app an element is in, by the app's own landmarks. */
export function areaOf(el: Element | null): string {
  const at = (selector: string) => !!el?.closest(selector);
  if (at("[role=menu],[role=menuitem],[role=listbox]")) return "menu";
  if (at("[role=dialog],[role=alertdialog]")) return "dialog";
  if (at("[data-composer]") || el?.closest("form")?.querySelector("textarea[data-composer]")) return "composer";
  if (at("aside[data-mod-panel]")) return "sidebar";
  if (at("aside")) return "panel";
  if (at("header")) return "header";
  if (at("nav")) return "nav";
  if (at("main")) return "main";
  return "window";
}

/** What was used, by its kind: `button`, `link`, `tab`, `input`… */
function kindOf(el: Element | null): string {
  const hit = el?.closest("button,a,input,textarea,select,[role]");
  if (!hit) return "page";
  const role = hit.getAttribute("role");
  if (role) return role;
  const tag = hit.tagName.toLowerCase();
  return tag === "a" ? "link" : tag;
}

const QUIET_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "Backspace", "Delete", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "CapsLock", "Dead", "Process", "Unidentified"]);

/** `Ctrl+Shift+K`, `Enter`, `Escape`; null for a plain character, which says what was typed. */
export function keyName(e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): string | null {
  const mods = [e.ctrlKey && "Ctrl", e.metaKey && "Meta", e.altKey && "Alt", e.shiftKey && "Shift"].filter(Boolean);
  if (e.key.length === 1) return e.ctrlKey || e.metaKey || e.altKey ? [...mods, e.key.toUpperCase()].join("+") : null;
  // Editing and moving in a text say nothing; modifiers alone neither.
  if (QUIET_KEYS.has(e.key)) return null;
  return [...mods, e.key].join("+");
}

let watching = false;

/** Notes the user's clicks and shortcuts for the reports, in the capture phase so a handler that
 *  stops them doesn't hide them. */
export function watchUiSteps(): void {
  if (watching || typeof document === "undefined") return;
  watching = true;
  document.addEventListener("pointerdown", (e) => {
    const el = e.target instanceof Element ? e.target : null;
    noteUiStep(`ui:${e.button === 2 ? "right-click" : "click"} ${kindOf(el)} in ${areaOf(el)}`);
  }, { capture: true, passive: true });
  document.addEventListener("keydown", (e) => {
    const key = keyName(e);
    if (key && !e.repeat) noteUiStep(`ui:key ${key} in ${areaOf(e.target instanceof Element ? e.target : null)}`);
  }, { capture: true, passive: true });
}

/** The interface's steps as the native trail has them, `ago` counted back from `now`. */
export function uiTrail(now = performance.now()): TrailStep[] {
  return uiSteps.map((s) => ({ what: s.what, ago: Math.max(0, Math.round(now - s.last)), times: s.times }));
}

/** How many steps a report tells, both sides together. */
const TELL = 16;

/** The native side's last steps and the interface's, newest first. */
export const recentTrail = (): Promise<TrailStep[]> =>
  invoke<TrailStep[] | null>("nyxs_trail")
    .then((t) => t ?? [], () => [])
    .then((native) => [...native, ...uiTrail()].sort((a, b) => a.ago - b.ago).slice(0, TELL));
