import { useSyncExternalStore } from "react";
import type { SendPayload } from "@/components/ui/claude-style-chat-input";
import { textPayload } from "@/lib/chatMessages";
import { VoiceRecorder } from "@/lib/transcribe";
import { demoDiscard, demoFrame, demoStart, demoStop, type Demo } from "./demoApi";
import { demoSkillPrompt, pickFrames } from "./demoPrompt";

/** Past this the recording stops by itself (the backend stops shooting there too). */
export const MAX_RECORDING_MS = 20 * 60 * 1000;

/** How the narration became text: transcribed, not recorded (no microphone), or why not. */
export type NarrationStatus = "done" | "none" | "empty" | "not-signed-in" | "failed";

interface Target {
  id: string;
  workspace: string;
  /** The chat `/demo` ran in: the draft is asked for there. */
  chatId: string | null;
}

export type DemoState =
  | { phase: "idle" }
  /** Asked to record ("Record a skill", `/demo`): nothing is recorded until the user starts it. */
  | { phase: "confirm"; workspace: string; chatId: string | null }
  | { phase: "starting" }
  | (Target & { phase: "recording"; startedAt: number; narrating: boolean })
  | (Target & { phase: "processing"; step: "stopping" | "transcribing" })
  | (Target & {
      phase: "review";
      demo: Demo;
      /** The frames picked to send; the user can leave any out. */
      picks: number[];
      excluded: number[];
      narration: string;
      narrationStatus: NarrationStatus;
    })
  | { phase: "error"; message: string };

let state: DemoState = { phase: "idle" };
const listeners = new Set<() => void>();
let recorder: VoiceRecorder | null = null;
let limitTimer: ReturnType<typeof setTimeout> | null = null;

const set = (next: DemoState) => {
  state = next;
  listeners.forEach((l) => l());
};

export function getDemoState(): DemoState {
  return state;
}

export function useDemoState(): DemoState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** "Record a skill" and `/demo`: shows what will be recorded first, as Claude does; the
 *  recording starts from there (startDemo). A recording already going on is left alone. */
export function askDemo(workspace: string, chatId: string | null): void {
  if (state.phase !== "idle" && state.phase !== "error") return;
  set({ phase: "confirm", workspace, chatId });
}

export function cancelDemoAsk(): void {
  if (state.phase === "confirm") set({ phase: "idle" });
}

/** The microphone a recording narrates with: off, or on with a device (none: the system's). */
export interface DemoMic {
  on: boolean;
  deviceId?: string;
}

const MIC_KEY = "nyxs.demo.mic";

/** The microphone picked for the last recording, kept for the next one. */
export function savedDemoMic(): DemoMic {
  try {
    const raw = JSON.parse(localStorage.getItem(MIC_KEY) ?? "null") as Partial<DemoMic> | null;
    return { on: raw?.on !== false, ...(typeof raw?.deviceId === "string" && raw.deviceId ? { deviceId: raw.deviceId } : {}) };
  } catch {
    return { on: true };
  }
}

export function saveDemoMic(mic: DemoMic): void {
  try {
    localStorage.setItem(MIC_KEY, JSON.stringify(mic));
  } catch {
    // The choice still holds for this recording.
  }
}

/** Starts recording the screen (and the microphone, when it's on, there is one and the user
 *  allows it) for a project. A recording already going on is left alone. */
export async function startDemo(workspace: string, chatId: string | null, mic: DemoMic = { on: true }): Promise<void> {
  if (state.phase !== "idle" && state.phase !== "error" && state.phase !== "confirm") return;
  set({ phase: "starting" });
  let id: string;
  try {
    id = await demoStart(workspace);
  } catch (e) {
    set({ phase: "error", message: e instanceof Error ? e.message : String(e) });
    return;
  }
  // The narration is optional: without a microphone the frames and the windows still go.
  let narrating = false;
  if (mic.on) {
    try {
      recorder = new VoiceRecorder();
      await recorder.start(mic.deviceId);
      narrating = true;
    } catch {
      recorder = null;
    }
  }
  set({ phase: "recording", id, workspace, chatId, startedAt: Date.now(), narrating });
  limitTimer = setTimeout(() => void stopDemo(), MAX_RECORDING_MS);
}

/** The narration as text, transcribed by the app's service in short chunks (any length). */
async function transcribe(blob: Blob): Promise<{ text: string; status: NarrationStatus }> {
  const { SAMPLE_RATE, CaptionsError, transcribeSamples } = await import("@/lib/video/captions");
  try {
    const samples = await decodeMono(blob, SAMPLE_RATE);
    const { words } = await transcribeSamples(samples, SAMPLE_RATE);
    const text = words.map((w) => w.text).join(" ").trim();
    return { text, status: text ? "done" : "empty" };
  } catch (e) {
    return { text: "", status: e instanceof CaptionsError && e.reason === "not-signed-in" ? "not-signed-in" : "failed" };
  }
}

async function decodeMono(blob: Blob, rate: number): Promise<Float32Array> {
  const ctx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  } finally {
    void ctx.close();
  }
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  return (await offline.startRendering()).getChannelData(0);
}

/** Whether recording `id` is still being got ready (not discarded meanwhile). A function, so
 *  the check reads the state as it is after an await. */
function stillProcessing(id: string): boolean {
  const now = getDemoState();
  return now.phase === "processing" && now.id === id;
}

/** Ends the recording and gets it ready for the user to review. */
export async function stopDemo(): Promise<void> {
  if (state.phase !== "recording") return;
  if (limitTimer) clearTimeout(limitTimer);
  limitTimer = null;
  const { id, workspace, chatId } = state;
  set({ phase: "processing", id, workspace, chatId, step: "stopping" });
  const audio = recorder?.stop().catch(() => null) ?? Promise.resolve(null);
  recorder = null;
  let demo: Demo;
  try {
    demo = await demoStop(id);
  } catch (e) {
    void demoDiscard(id).catch(() => {});
    if (stillProcessing(id)) set({ phase: "error", message: e instanceof Error ? e.message : String(e) });
    return;
  }
  const blob = await audio;
  let narration = "";
  let narrationStatus: NarrationStatus = "none";
  if (blob && blob.size > 0) {
    set({ phase: "processing", id, workspace, chatId, step: "transcribing" });
    ({ text: narration, status: narrationStatus } = await transcribe(blob));
  }
  // Discarded while it was being transcribed.
  if (!stillProcessing(id)) return;
  set({ phase: "review", id, workspace, chatId, demo, picks: pickFrames(demo.frames), excluded: [], narration, narrationStatus });
}

/** Throws the recording away, frames included, at any point. */
export function discardDemo(): void {
  if (limitTimer) clearTimeout(limitTimer);
  limitTimer = null;
  recorder?.cancel();
  recorder = null;
  if ("id" in state) void demoDiscard(state.id).catch(() => {});
  set({ phase: "idle" });
}

export function dismissDemoError(): void {
  if (state.phase === "error") set({ phase: "idle" });
}

export function setNarration(narration: string): void {
  if (state.phase === "review") set({ ...state, narration });
}

/** Leaves a frame out of what is sent, or puts it back. */
export function toggleFrame(index: number): void {
  if (state.phase !== "review") return;
  const excluded = state.excluded.includes(index) ? state.excluded.filter((i) => i !== index) : [...state.excluded, index];
  set({ ...state, excluded });
}

/** Asks the agent of the chat `/demo` ran in for a draft skill, with the frames left in attached
 *  as images. The frames are deleted once read: the chat keeps its copies. */
export async function proposeSkill(
  send: (payload: SendPayload, displayText: string, chatId: string | null) => void,
  model: string,
  shown: string,
): Promise<void> {
  if (state.phase !== "review") return;
  const { id, chatId, demo, picks, excluded, narration } = state;
  const frames = picks.filter((i) => !excluded.includes(i));
  const files = await Promise.all(
    frames.map(async (index, n) => {
      const bytes = Uint8Array.from(atob(await demoFrame(id, index)), (c) => c.charCodeAt(0));
      const file = new File([bytes], `demo-${String(n + 1).padStart(2, "0")}.jpg`, { type: "image/jpeg" });
      return { id: `${id}-${index}`, file, type: file.type, preview: null, uploadStatus: "complete" };
    }),
  );
  send({ ...textPayload(demoSkillPrompt(demo, frames, narration), model), files }, shown, chatId);
  void demoDiscard(id).catch(() => {});
  set({ phase: "idle" });
}
