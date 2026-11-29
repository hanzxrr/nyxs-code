import { invoke } from "@/lib/ipc";

/** A window the user brought to the front while recording (`demos.rs`). */
export interface DemoWindow {
  atMs: number;
  title: string;
  process: string;
}

/** A kept screenshot of the demonstration. */
export interface DemoFrame {
  index: number;
  atMs: number;
  title: string;
  process: string;
  reason: "start" | "window" | "change";
}

export interface Demo {
  id: string;
  durationMs: number;
  frames: DemoFrame[];
  windows: DemoWindow[];
  /** It reached the longest recording and stopped by itself. */
  hitLimit: boolean;
}

/** Starts recording the screen for a project; its frames go to the project's data folder. */
export const demoStart = (workspace: string) => invoke<string>("demo_start", { workspace });

export const demoStop = (id: string) => invoke<Demo>("demo_stop", { id });

/** A frame as base64 JPEG. */
export const demoFrame = (id: string, index: number) => invoke<string>("demo_frame", { id, index });

/** Stops it if needed and deletes its frames. */
export const demoDiscard = (id: string) => invoke<void>("demo_discard", { id });
