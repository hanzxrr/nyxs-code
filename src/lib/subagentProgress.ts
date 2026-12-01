import type { ActivityEvent } from "./agentActivity";
import { callModel } from "./callModel";
import { buildModel, pickHelperModel } from "./modelClient";
import { runsInCli, type ModelInfo } from "./models";
import type { Settings } from "./settings";
import { getMergedSnapshot } from "./settingsRuntime";
import { keepsGoogleData } from "./googleDataPolicy";

/** No status line before an agent has run this long: a short one's card needs none. */
export const FIRST_SUMMARY_MS = 20_000;
/** At most one summary request this often per agent. */
export const SUMMARY_INTERVAL_MS = 30_000;
/** Tool calls since the last line: an agent that only thinks gets no new one. */
export const MIN_NEW_CALLS = 2;
/** A very long agent stops asking after this many lines. */
export const MAX_SUMMARIES = 10;
const RECENT_CALLS = 12;
const TEXT_TAIL = 1200;
const TASK_CHARS = 600;
const MAX_LINE = 120;

const SUMMARY_SYSTEM = `You write the status line on a coding sub-agent's card in a chat app: what the agent is doing right now, judged from its task, its latest tool calls and what it last wrote.
One short sentence in the present tense, at most 12 words, starting with the verb ("Reading the auth middleware and its tests"). No quotes, no markdown, no final period, never "The agent". Reply with the line only.`;

/** Asks for one status line; "" when there is none. */
export type ProgressSummarizer = (prompt: string, signal: AbortSignal) => Promise<string>;

export interface ProgressTracker {
  /** Each activity event of the agent, as it happens. */
  note: (e: ActivityEvent) => void;
  /** The agent ended: a request in flight is dropped. */
  stop: () => void;
}

/** The first line of a reply, without quotes or markdown, cut to fit the card. */
export function cleanProgressLine(raw: string): string {
  const line = raw.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  const text = line.replace(/^[-*#>\s]+/, "").replace(/^["'“”«»`*_]+|["'“”«»`*_]+$/g, "").replace(/\.$/, "").trim();
  return text.length > MAX_LINE ? `${text.slice(0, MAX_LINE - 1).trimEnd()}…` : text;
}

/**
 * Summarizes what a long sub-agent is doing every so often, for its card. Cheap by design: nothing
 * before FIRST_SUMMARY_MS, then at most one request each SUMMARY_INTERVAL_MS, only after new tool
 * calls, one at a time and MAX_SUMMARIES in all. Only the calls' names and short details and the
 * end of the agent's text are sent, never the tools' results.
 */
export function trackSubagentProgress(o: {
  task: string;
  /** The user's language, which the line is written in. */
  language?: string;
  summarize: ProgressSummarizer;
  onSummary: (line: string) => void;
  now?: () => number;
}): ProgressTracker {
  const now = o.now ?? Date.now;
  const start = now();
  const controller = new AbortController();
  const calls: string[] = [];
  let text = "";
  let newCalls = 0;
  let lastAt = 0;
  let asked = 0;
  let inFlight = false;
  let stopped = false;

  const prompt = () =>
    [
      `Task: ${o.task.replace(/\s+/g, " ").trim().slice(0, TASK_CHARS)}`,
      `Latest tool calls (oldest first):\n${calls.map((c) => `- ${c}`).join("\n")}`,
      text.trim() ? `What it last wrote:\n${text.trim()}` : "",
      `Its status line${o.language ? `, in ${o.language}` : ""}:`,
    ]
      .filter(Boolean)
      .join("\n\n");

  const maybeAsk = () => {
    if (stopped || inFlight || asked >= MAX_SUMMARIES || newCalls < MIN_NEW_CALLS) return;
    const t = now();
    if (t - start < FIRST_SUMMARY_MS || (asked > 0 && t - lastAt < SUMMARY_INTERVAL_MS)) return;
    inFlight = true;
    lastAt = t;
    newCalls = 0;
    asked++;
    o.summarize(prompt(), controller.signal)
      .then((raw) => {
        const line = cleanProgressLine(raw);
        if (line && !stopped) o.onSummary(line);
      })
      .catch(() => undefined)
      .finally(() => {
        inFlight = false;
      });
  };

  return {
    note(e) {
      if (stopped) return;
      if (e.kind === "text") {
        text = (text + e.delta).slice(-TEXT_TAIL);
        return;
      }
      if (e.kind !== "tool-call") return;
      calls.push(e.detail ? `${e.name}: ${e.detail.replace(/\s+/g, " ").slice(0, 120)}` : e.name);
      if (calls.length > RECENT_CALLS) calls.shift();
      newCalls++;
      maybeAsk();
    },
    stop() {
      stopped = true;
      controller.abort();
    },
  };
}

/** The status lines' model: the helper model (the user's choice, or a small one of the chat's
 *  provider). Null when there is no cheap one to use: an agent CLI would spend the user's plan,
 *  and the chat's own model is not cheap. */
export function helperProgressSummarizer(model: ModelInfo, settings: Settings, googleData = false): ProgressSummarizer | null {
  const preferred = (getMergedSnapshot() as { helperModel?: string }).helperModel;
  const helper = pickHelperModel(model, settings, preferred);
  if (runsInCli(helper.provider) || (helper.id === model.id && helper.id !== preferred)) return null;
  // What a sub-agent read from Gmail or Calendar only goes to a helper that doesn't train on it.
  if (googleData && !keepsGoogleData(helper, settings)) return null;
  return async (prompt, signal) => {
    const result = callModel({
      model: buildModel(helper, settings),
      system: SUMMARY_SYSTEM,
      messages: [{ role: "user", content: prompt }],
      // Room for a model that thinks first; the line itself is a dozen words.
      maxOutputTokens: 300,
      maxRetries: 0,
      abortSignal: signal,
    });
    let text = "";
    for await (const delta of result.textStream) text += delta;
    return text;
  };
}
