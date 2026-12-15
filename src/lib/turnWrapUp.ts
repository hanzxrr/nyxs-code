import { useSyncExternalStore } from "react";
import { accountKey } from "@/lib/accountScope";
import { turnWrapUp } from "@/lib/featureSettings";
import { getLanguage, getTranslations } from "@/lib/i18n";
import { projectRoleOf } from "@/lib/projects/projectDirectory";
import { pendingTasksNote } from "@/lib/proposeTask";
import type { SessionToolDef } from "@/lib/sessionTools";

// The turn's wrap-up (`wrap_up`): at the end of a turn that did work, the agent
// sums it up in two or three sentences, may ask one question, says whether it is blocked on the
// user, offers one or two next steps as buttons, and up to three short replies the user can send
// with a click instead of typing them. The chat draws it over the composer
// (WrapUpTray) until the next message, and its first sentence becomes the session's status line
// in the sidebar, as a project thread's `report` sets the thread's state.

export const WRAP_UP_ACTIONS = ["commit", "create_pr", "verify"] as const;
export type WrapUpAction = (typeof WRAP_UP_ACTIONS)[number];

export interface WrapUp {
  recap: string;
  question?: string;
  blocked?: boolean;
  actions?: WrapUpAction[];
  /** Short replies drawn as buttons: a click sends the text as the user's message. */
  replies?: string[];
}

/** A session's status as the sidebar shows it, from its latest wrap-up. */
export interface WrapUpStatus {
  line: string;
  blocked: boolean;
  at: number;
  /** Its next-step buttons, which its notification offers too. */
  actions?: WrapUpAction[];
}

const STATUS_CHARS = 90;
const MAX_REPLIES = 3;
const REPLY_CHARS = 80;
const MAX_KEPT = 300;
const KEY = "nyxs.wrapUpStatus.v1";

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

/** A wrap_up call's input, checked: a recap, at most two known actions and at most three short
 *  replies (one line each, none longer than REPLY_CHARS, none twice). */
export function wrapUpOf(input: unknown): WrapUp | null {
  const i = (input ?? {}) as Record<string, unknown>;
  const recap = str(i.recap).replace(/\s+/g, " ").trim();
  if (!recap) return null;
  const question = str(i.question).trim();
  const actions = [...new Set((Array.isArray(i.actions) ? i.actions : []).map(str))]
    .filter((a): a is WrapUpAction => (WRAP_UP_ACTIONS as readonly string[]).includes(a))
    .slice(0, 2);
  const replies = [...new Set((Array.isArray(i.replies) ? i.replies : []).filter((r): r is string => typeof r === "string").map((r) => r.replace(/\s+/g, " ").trim()))]
    .filter((r) => r && r.length <= REPLY_CHARS)
    .slice(0, MAX_REPLIES);
  return {
    recap,
    ...(question ? { question } : {}),
    ...(i.blocked === true ? { blocked: true } : {}),
    ...(actions.length ? { actions } : {}),
    ...(replies.length ? { replies } : {}),
  };
}

/** The wrap-up's call in a reply, by the built-in models' name or the MCP one a CLI agent uses. */
export function isWrapUpTool(name: string): boolean {
  return name === "WrapUp" || name.endsWith("__wrap_up");
}

const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** A reply's parts without the text written after its last wrap-up, when that text repeats the
 *  answer written right before the call (most of its words again). The final message normally
 *  comes after the call; a model that already wrote it before sometimes writes it again. Text
 *  before the call that a tool separates from it (a progress line) is no answer to repeat. */
export function withoutRepeatAfterWrapUp<S extends { type: string; name?: string; content?: string }>(segments: S[]): S[] {
  let w = -1;
  for (let k = segments.length - 1; k >= 0; k--) {
    const s = segments[k];
    if (s.type === "tool" && isWrapUpTool(s.name ?? "")) {
      w = k;
      break;
    }
  }
  if (w < 0) return segments;
  const after = segments.slice(w + 1);
  const isText = (s: S) => s.type === "text" || s.type === "code";
  if (after.some((s) => s.type === "tool")) return segments;
  const before: string[] = [];
  for (let k = w - 1; k >= 0 && segments[k].type !== "tool"; k--) if (isText(segments[k])) before.unshift(segments[k].content ?? "");
  const said = wordsOf(before.join(" "));
  const again = wordsOf(after.filter(isText).map((s) => s.content ?? "").join(" "));
  if (said.size < 8 || again.size === 0) return segments;
  let shared = 0;
  for (const word of again) if (said.has(word)) shared++;
  if (shared / again.size < 0.6) return segments;
  return [...segments.slice(0, w + 1), ...after.filter((s) => !isText(s))];
}

/** The recap's first sentence, cut to fit a sidebar row. */
export function statusLine(recap: string): string {
  const text = recap.replace(/\s+/g, " ").trim();
  const end = text.search(/[.!?。！？](\s|$)/);
  const first = end >= 0 ? text.slice(0, end + 1) : text;
  const line = first.replace(/[.。]$/, "");
  if (line.length <= STATUS_CHARS) return line;
  const cut = line.slice(0, STATUS_CHARS);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > STATUS_CHARS / 2 ? cut.slice(0, sp) : cut).trimEnd()}…`;
}

let statuses: Record<string, WrapUpStatus> | null = null;
let statusesKey = "";
const listeners = new Set<() => void>();

function load(): Record<string, WrapUpStatus> {
  if (statuses && statusesKey === accountKey(KEY)) return statuses;
  statusesKey = accountKey(KEY);
  try {
    const raw = JSON.parse(localStorage.getItem(statusesKey) || "{}") as Record<string, WrapUpStatus>;
    statuses = raw && typeof raw === "object" ? raw : {};
  } catch {
    statuses = {};
  }
  return statuses;
}

function save(next: Record<string, WrapUpStatus>): void {
  // The newest ones are kept: a status nobody will see again isn't worth the storage.
  const kept = Object.entries(next).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_KEPT);
  statuses = Object.fromEntries(kept);
  try {
    localStorage.setItem(accountKey(KEY), JSON.stringify(statuses));
  } catch {
    /* storage full: the status still shows until the app closes */
  }
  for (const l of listeners) l();
}

export function noteWrapUp(chatId: string, wrapUp: WrapUp, now = Date.now()): void {
  const status: WrapUpStatus = { line: statusLine(wrapUp.recap), blocked: !!wrapUp.blocked, at: now };
  if (wrapUp.actions?.length) status.actions = wrapUp.actions;
  save({ ...load(), [chatId]: status });
}

/** What a next-step button sends to the session, as if the user had typed it. */
export function wrapUpPrompt(action: WrapUpAction): string {
  if (action === "commit") return "/commit";
  if (action === "create_pr") return "/create-pr";
  return getTranslations(getLanguage()).wrapUp.verifyPrompt;
}

/** A next-step button's label. */
export function wrapUpLabel(action: WrapUpAction, t = getTranslations(getLanguage()).wrapUp): string {
  return action === "commit" ? t.commit : action === "create_pr" ? t.createPr : t.verify;
}

/** A new turn started in the session: its last wrap-up no longer says where it stands. It stays
 *  as an empty line with the time, so a status saved in the session's meta before (on another
 *  computer, see newestWrapUp) doesn't show again, and the next save drops it from there. */
export function clearWrapUp(chatId: string, before = Date.now()): void {
  const cur = load()[chatId];
  if (cur && (cur.at >= before || !cur.line)) return;
  save({ ...load(), [chatId]: { line: "", blocked: false, at: before } });
}

export function wrapUpStatus(chatId: string): WrapUpStatus | undefined {
  const s = load()[chatId];
  return s?.line ? s : undefined;
}

/** A status read from a session's meta, checked. */
export function wrapUpStatusOf(v: unknown): WrapUpStatus | undefined {
  const o = (v ?? {}) as Record<string, unknown>;
  if (typeof o.line !== "string" || typeof o.at !== "number" || !Number.isFinite(o.at)) return undefined;
  const actions = (Array.isArray(o.actions) ? o.actions : []).filter((a): a is WrapUpAction => (WRAP_UP_ACTIONS as readonly string[]).includes(String(a)));
  return { line: o.line.slice(0, STATUS_CHARS + 1), blocked: o.blocked === true, at: o.at, ...(actions.length ? { actions } : {}) };
}

/** The later of this app's status and the one in the session's meta (written where the session
 *  last ran: another computer, or the same one before its storage was cleared). None when the
 *  later one is a new turn's empty line. */
export function newestWrapUp(local: WrapUpStatus | undefined, saved: WrapUpStatus | undefined): WrapUpStatus | undefined {
  const s = !saved || (local && local.at >= saved.at) ? local : saved;
  return s?.line ? s : undefined;
}

/** What a session's save writes in its meta: the newer of its status here and the one there. */
export function savedWrapUp(chatId: string, saved: unknown): WrapUpStatus | undefined {
  return newestWrapUp(load()[chatId], wrapUpStatusOf(saved));
}

/** The wrap-up a reply ended with, from its tool details: the last one it called. */
export function lastWrapUpOf(message: { role: string; toolData?: Record<string, { wrapUp?: WrapUp }> } | undefined): WrapUp | undefined {
  if (message?.role !== "assistant" || !message.toolData) return undefined;
  let found: WrapUp | undefined;
  for (const d of Object.values(message.toolData)) if (d?.wrapUp) found = d.wrapUp;
  return found;
}

const CLOSED_KEY = "nyxs.wrapUpClosed.v1";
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

/** Whether the user closed the wrap-up card of this reply. */
export function wrapUpClosed(replyId: string): boolean {
  return closedList().includes(replyId);
}

/** The card over the composer closed: it doesn't come back for this reply, not even after a restart. */
export function closeWrapUp(replyId: string): void {
  closedReplies = [...closedList().filter((id) => id !== replyId), replyId].slice(-MAX_CLOSED);
  try {
    localStorage.setItem(accountKey(CLOSED_KEY), JSON.stringify(closedReplies));
  } catch {
    /* storage full: it stays closed until the app closes */
  }
}

/** Every session's status from its latest wrap-up (the same object until one changes). */
export const wrapUpStatuses = (): Record<string, WrapUpStatus> => load();

export function subscribeWrapUps(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Every session's status from its latest wrap-up, for the sidebar. A session's old one goes
 *  when it starts a new turn (useAttentionBadge, in App). */
export function useWrapUpStatuses(): Record<string, WrapUpStatus> {
  return useSyncExternalStore(subscribeWrapUps, wrapUpStatuses);
}

export const WRAP_UP_TOOL: SessionToolDef = {
  name: "WrapUp",
  mcpName: "wrap_up",
  description:
    "Close a turn in which you did work (changed files, ran commands, finished or got stuck on a task): the user sees a short recap card above the chat box, and its first sentence becomes this session's status in their sidebar. " +
    "Call it once, when the work is done; then end the turn with your final message as visible text, saying what you did, what you found and what is left. The card goes away with the next message, so it doesn't replace that message. Skip it for a plain answer to a question or a quick chat reply. " +
    "When your final message asks the user something or leaves them a choice of next steps, put that question in `question` and the likely answers in `replies`: the card shows them as buttons the user sends with one click.",
  inputSchema: {
    type: "object",
    properties: {
      recap: {
        type: "string",
        description:
          "2 or 3 short sentences in the user's language. The first is the status line: where the task stands, under 80 characters (\"Login fixed, tests pass\"). Then what was done and what is left.",
      },
      question: {
        type: "string",
        description: "One question, when you need the user's answer or choice to go on (the one your final message ends with). Pair it with `replies`.",
      },
      blocked: { type: "boolean", description: "True when you can't go on without the user (an answer, an approval, a credential)." },
      actions: {
        type: "array",
        items: { type: "string", enum: [...WRAP_UP_ACTIONS] },
        maxItems: 2,
        description:
          'Up to 2 buttons for the obvious next step: "commit" (uncommitted changes worth keeping), "create_pr" (a branch ready for review), "verify" (changes not checked yet). Leave it out when none fits.',
      },
      replies: {
        type: "array",
        items: { type: "string" },
        maxItems: MAX_REPLIES,
        description:
          "Up to 3 short replies the user can send with one click instead of typing: the answers to your question or the choices you offered, or the next instructions they would give (\"Continue with the sweep\", \"Stop here\"). Written as the user would type them, in the user's language, under 80 characters each. Pass them whenever you ask a question or offer choices; leave it out only when there is no obvious next reply.",
      },
    },
    required: ["recap"],
    additionalProperties: false,
  },
  readOnly: true,
  // Claude Code defers MCP tools behind its tool search; deferred, the model only sees the name
  // and rarely closes its turns with it.
  alwaysLoad: true,
  run: async (input, ctx) => {
    const wrapUp = wrapUpOf(input);
    if (!wrapUp) throw new Error("Pass the recap.");
    if (ctx.chat) noteWrapUp(ctx.chat, wrapUp);
    const tasks = await pendingTasksNote(ctx.chat).catch(() => "");
    return `Shown to the user. Now end the turn with your final message as visible text (what you did, what you found, what is left), unless you wrote it in full just before this call.${tasks && `\n\n${tasks}`}`;
  },
};

/** Whether the session gets the tool: on in Settings, and not a project's coordinator or thread
 *  (a thread's `report` already says where it stands). */
export function wrapUpAvailable(chatId: string | undefined | null): boolean {
  return turnWrapUp() && !projectRoleOf(chatId);
}

/** The wrap-up tool, in the sessions that get it. */
export function wrapUpToolsFor(chatId: string | undefined | null): SessionToolDef[] {
  return wrapUpAvailable(chatId) ? [WRAP_UP_TOOL] : [];
}
