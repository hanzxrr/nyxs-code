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

export const recentTrail = (): Promise<TrailStep[]> => invoke<TrailStep[] | null>("nyxs_trail").then((t) => t ?? [], () => []);
