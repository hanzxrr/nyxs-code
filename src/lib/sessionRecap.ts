import { accountKey } from "./accountScope";
import { callModel } from "./callModel";
import { chatUsedGoogleData } from "./connectorsMcp";
import { buildModel, pickHelperModel } from "./modelClient";
import { getModel, runsInCli } from "./models";
import { replyText } from "./promptSuggestion";
import type { Settings } from "./settings";
import { getMergedSnapshot } from "./settingsRuntime";

// "Recap when you come back" (Claude Desktop 6): a session the user left for a while gets two or
// three sentences on where it stands when they open it again. Asked of the cheap helper model,
// as prompt suggestions are, and kept only in memory: opening a session doesn't save it.

/** How long the user must have been away from a session for its recap to show. */
export const AWAY_MS = 5 * 60_000;
/** A short session is read at a glance: no recap below this much text. */
const MIN_CHARS = 1200;
const MAX_TURNS = 10;
const USER_CHARS = 1500;
const REPLY_CHARS = 3000;
const LAST_REPLY_CHARS = 6000;
const MAX_RECAP_CHARS = 600;

const CLOSED_KEY = "nyxs.sessionRecapClosed.v1";
const MAX_CLOSED = 300;
let closedReplies: string[] | null = null;

function closedList(): string[] {
  if (closedReplies) return closedReplies;
  try {
    const raw = JSON.parse(localStorage.getItem(accountKey(CLOSED_KEY)) || "[]") as unknown;
    closedReplies = Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
  } catch {
    closedReplies = [];
  }
  return closedReplies;
}

/** Whether the user closed the recap written after this reply. */
export function recapClosed(replyId: string): boolean {
  return closedList().includes(replyId);
}

/** A closed recap doesn't come back for that reply, not even after a restart or reload, which
 *  used to forget it and ask for the same recap again (the session looked "away" since its last
 *  message). Kept outside the session's files, so closing it never saves the session. */
export function closeRecap(replyId: string): void {
  closedReplies = [...closedList().filter((id) => id !== replyId), replyId].slice(-MAX_CLOSED);
  try {
    localStorage.setItem(accountKey(CLOSED_KEY), JSON.stringify(closedReplies));
  } catch {
    /* storage full: it stays closed until the app closes */
  }
}

export interface RecapTurn {
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
  cutOff?: unknown;
  /** A card the app added (a resume notice, a goal check): not something the user said. */
  notice?: unknown;
}

const RECAP_SYSTEM = `You write the recap a user reads when they come back to a session with their AI coding assistant after a break.

Write 2 or 3 short sentences, in the language the user writes in:
1. What the session is about and where it stands now (done, waiting on the user, stuck, half-way).
2. What was done last, naming the concrete files, commands or results.
3. Only if there is one: what the assistant asked the user or what is left to do.

Plain prose: no preamble ("Here is a recap"), no headings, no lists, no markdown. Don't invent anything the conversation doesn't show. Reply with the recap alone.`;

/** The user's first message and the last turns, cut so the recap stays cheap at any length. */
export function recapTranscript(turns: RecapTurn[]): string {
  const said = turns
    .filter((t) => !t.notice)
    .map((t) => ({ role: t.role, text: t.role === "assistant" ? replyText(t.content) : t.content.trim() }))
    .filter((t) => t.text);
  const recent = said.slice(-MAX_TURNS);
  const first = said.find((t) => t.role === "user");
  const shown = first && !recent.includes(first) ? [first, ...recent] : recent;
  return shown
    .map((t, i) => {
      if (t.role === "user") return `[User]: ${t.text.slice(0, USER_CHARS)}`;
      const max = i === shown.length - 1 ? LAST_REPLY_CHARS : REPLY_CHARS;
      return `[Assistant]: ${t.text.length > max ? `…${t.text.slice(-max)}` : t.text}`;
    })
    .join("\n\n");
}

/** Whether a recap is worth asking for: a finished reply last, and enough of a conversation that
 *  coming back to it takes reading. */
export function worthRecapping(turns: RecapTurn[]): boolean {
  const last = turns[turns.length - 1];
  if (!last || last.role !== "assistant" || last.streaming || last.cutOff || !last.content.trim()) return false;
  const replies = turns.filter((t) => t.role === "assistant" && !t.notice).length;
  if (replies < 2) return false;
  return turns.reduce((n, t) => n + t.content.length, 0) >= MIN_CHARS;
}

/** The model's answer as the card shows it: one paragraph, no wrapping quotes or label. */
export function cleanRecap(raw: string): string {
  const text = raw
    .replace(/⟦(TOOL|TOOLEND|REASONING)⟧[\s\S]*?⟦\/\1⟧|⟦(?:TODO|PLAN)⟧/g, "")
    .replace(/^\s*(recap|resumen|summary)\s*[:：]\s*/i, "")
    .replace(/[#*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'“”«»]+|["'“”«»]+$/g, "");
  if (!text || /^none\.?$/i.test(text)) return "";
  if (text.length <= MAX_RECAP_CHARS) return text;
  const cut = text.slice(0, MAX_RECAP_CHARS);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("。"));
  return end > MAX_RECAP_CHARS / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}

/** One short run of Claude Code on Haiku, on the user's own plan, as chat titles do. */
async function recapFromClaude(prompt: string, signal?: AbortSignal): Promise<string> {
  const { CLAUDE_CODE_MODELS, claudePlanRefused, streamClaudeCode } = await import("./claudeCode");
  if (claudePlanRefused()) return "";
  const haiku = CLAUDE_CODE_MODELS.find((m) => m.apiModel === "haiku") ?? CLAUDE_CODE_MODELS[0];
  let text = "";
  await streamClaudeCode({
    model: { ...haiku, effortLevels: [] },
    history: [{ role: "user", content: `${RECAP_SYSTEM}\n\n${prompt}` }],
    workspace: null,
    planMode: true,
    effort: "low",
    ephemeral: true,
    signal,
    onChunk: (delta) => {
      text += delta;
    },
  });
  return text;
}

/**
 * The recap of a session for a user coming back to it, or "" when there's none to show. API
 * models ask the helper model (a small one of their provider, or the one picked in Settings);
 * Claude Code asks Haiku once on the user's plan; other CLI agents only get one with an API helper
 * model picked, since a run of their CLI would spend the user's plan on it.
 */
export async function recapSession(modelId: string, settings: Settings, turns: RecapTurn[], signal?: AbortSignal): Promise<string> {
  // Both helpers are models the user didn't pick for this chat, which Google doesn't allow for
  // what Gmail or Calendar returned.
  if (chatUsedGoogleData(turns.map((t) => t.content))) return "";
  if (!worthRecapping(turns)) return "";
  const model = getModel(modelId, settings);
  if (!model) return "";
  const conversation = recapTranscript(turns);
  if (!conversation) return "";
  const prompt = `<conversation>\n${conversation}\n</conversation>\n\nThe recap:`;

  const preferred = (getMergedSnapshot() as { helperModel?: string }).helperModel;
  const helper = pickHelperModel(model, settings, preferred);
  if (runsInCli(helper.provider)) {
    if (model.provider === "claude-code") return cleanRecap(await recapFromClaude(prompt, signal));
    return "";
  }
  const result = callModel({
    model: buildModel(helper, settings),
    system: RECAP_SYSTEM,
    messages: [{ role: "user", content: prompt }],
    // Room for models that think before answering; the recap itself is three sentences.
    maxOutputTokens: 600,
    maxRetries: 1,
    abortSignal: signal,
  });
  let text = "";
  for await (const delta of result.textStream) text += delta;
  return cleanRecap(text);
}
