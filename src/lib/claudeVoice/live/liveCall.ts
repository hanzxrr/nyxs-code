import type { ChatMessage } from "@/components/Message";
import { invoke } from "@/lib/ipc";
import { sessionBridge } from "@/lib/sessionBridge";
import { abortChatTurn } from "@/lib/turnAborts";
import { speakableText } from "../speech";
import { ENGINE_GLOBAL, VOICE_PAGE, VOICE_TAB, type LiveErrorCode, type LiveEvent, type LivePhase, type LivePoll, type LiveStart, type LiveTool } from "./protocol";

// A voice call on Claude's own voice mode, the one Claude Desktop and Duet use: Claude's voice
// assistant talks with the person, and hands whatever needs the project to the chat's Claude
// Code session through the tools below. The assistant runs on claude.ai with the claude.ai login
// of the built-in browser; its engine (page.ts) lives in a page of claude.ai's address placed off
// the window, and this side polls it.

const POLL_MS = 100;
const PAGE_READY_WAIT_MS = 15_000;
const OFF_WINDOW = { x: -4000, y: -4000, width: 800, height: 600 };
/** How much of Claude Code's reply the assistant gets when a request finishes. */
const REPLY_NOTE_CHARS = 1500;
/** Between two notes: long enough for the first one's reply to start. */
const NOTE_GAP_MS = 4000;

const SEND = "nyxs_send_to_session";
const STATUS = "nyxs_session_status";
const STOP = "nyxs_stop_session";

export const LIVE_TOOLS: LiveTool[] = [
  {
    name: SEND,
    description:
      "Hands a request to Claude Code, the coding agent working in the person's project on this computer. Use it for anything that needs the project: reading or changing code, running commands, looking something up in the files, investigating a bug. Write the request complete and self-contained, in the person's language, with every detail they gave. It returns at once: Claude Code works in the background, and you get a note when it finishes.",
    input_schema: {
      type: "object",
      properties: { request: { type: "string", description: "What Claude Code should do, as the person would type it." } },
      required: ["request"],
      additionalProperties: false,
    },
  },
  {
    name: STATUS,
    description: "Tells what Claude Code is doing right now in the person's session: whether it is working, its latest steps and the end of its last reply. Use it when the person asks how the work is going.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: STOP,
    description: "Stops what Claude Code is doing. Only when the person asks to stop it.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
];

/** The note that tells the assistant where it is and what its tools are for. */
export function introNote(session: { title: string; project: string } | null): string {
  const where = session ? ` They are in the session "${session.title}" of the project "${session.project}".` : "";
  return [
    "You are on a voice call inside Nyxs, a desktop app for coding. The person works with Claude Code, a coding agent that works in their project on this computer." + where,
    `You are the voice of the call: talk with the person, keep replies short and natural, and hand every request that needs the project to Claude Code with ${SEND}. Claude Code works in the background: you get a note when it finishes, and ${STATUS} tells what it is doing meanwhile. Use ${STOP} only when the person asks to stop it.`,
    "Speak in the person's language.",
  ].join("\n");
}

/** What Claude Code is doing, for the assistant: from the chat's messages as they are now. */
export function sessionStatus(msgs: ChatMessage[] | undefined): string {
  const last = [...(msgs ?? [])].reverse().find((m) => m.role === "assistant" && !m.notice);
  if (!last) return "Claude Code hasn't replied anything in this session yet.";
  const steps = Object.values(last.toolData ?? {})
    .slice(-6)
    .map((t) => `- ${t.name}${t.detail ? `: ${t.detail.replace(/\s+/g, " ").slice(0, 100)}` : ""}${t.streaming ? " (running)" : ""}`);
  const said = speakableText(last.content).trim().slice(-800);
  return [
    last.streaming ? "Claude Code is working right now." : "Claude Code isn't working right now; its last reply is finished.",
    steps.length ? `Its latest steps:\n${steps.join("\n")}` : "",
    said ? `The end of its reply so far: ${said}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The note for the assistant once Claude Code's reply to a request is done. */
export function finishedNote(request: string, reply: string): string {
  const said = speakableText(reply).trim();
  const tail = said.length > REPLY_NOTE_CHARS ? `…${said.slice(-REPLY_NOTE_CHARS)}` : said;
  return `Claude Code finished the request "${request.slice(0, 200)}". Its reply: ${tail || "(nothing written)"}\nTell the person what matters from it, briefly.`;
}

/** Runs `script` in the call's page and gives its value, through JSON text as the music page does. */
async function run<T>(script: string): Promise<T | null> {
  const wrapped = `(() => { try { return JSON.stringify((${script}) ?? null); } catch (e) { return "null"; } })()`;
  const raw = await invoke<string>("claude_voice_live_run", { script: wrapped });
  try {
    const outer: unknown = JSON.parse(raw);
    return (typeof outer === "string" ? JSON.parse(outer) : outer) as T;
  } catch {
    return null;
  }
}

const engine = `globalThis[${JSON.stringify(ENGINE_GLOBAL)}]`;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What the call needs from the rest of the app (call.ts gives it). */
export interface LiveHost {
  phase(phase: LivePhase, level: number): void;
  heard(text: string | null): void;
  ended(error: LiveErrorCode | null): void;
  read(chatId: string): ChatMessage[] | undefined;
  /** Sends the request to the chat (a new session when the call started in one), and answers
   *  the chat and the message's id, or null. */
  send(chatId: string, text: string): Promise<{ chatId: string; messageId: string; queued: boolean } | null>;
}

export class LiveCall {
  live = true;
  chatId: string;
  private host: LiveHost;
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  /** Requests handed to Claude Code, by the id of the message that carried them. */
  private pending = new Map<string, string>();
  /** Notes for the assistant, given only while the call is quiet: one sent while it speaks, or
   *  while the person talks, is dropped by the voice service. */
  private notes: string[] = [];
  /** The person is saying something (heard, not yet sent). */
  private hearing = false;
  /** No note before this time: the one just given has to start its reply first. */
  private noteHold = 0;

  constructor(chatId: string, host: LiveHost) {
    this.chatId = chatId;
    this.host = host;
  }

  async start(opts: Omit<LiveStart, "tools" | "intro">): Promise<void> {
    await invoke("preview_open", { tab: VOICE_TAB, url: VOICE_PAGE, ...OFF_WINDOW, hidden: false, nav: 0, focus: false });
    const since = Date.now();
    while (!(await run<boolean>(`location.host === "claude.ai" && document.readyState === "complete"`).catch(() => false))) {
      if (!this.live) return;
      if (Date.now() - since > PAGE_READY_WAIT_MS) throw new Error("page");
      await delay(200);
    }
    await invoke("claude_voice_live_allow_mic");
    const { loadLiveEngineSource } = await import("./source");
    const code = await loadLiveEngineSource();
    if (!this.live) return;
    await invoke("claude_voice_live_run", { script: `${code};true` });
    const info = sessionBridge()?.list(this.chatId).find((s) => s.id === this.chatId) ?? null;
    const start: LiveStart = { ...opts, tools: LIVE_TOOLS, intro: introNote(info) };
    await run(`${engine}.start(${JSON.stringify(start)}), true`);
    this.timer = setInterval(() => void this.tick(), POLL_MS);
  }

  setMuted(muted: boolean): void {
    void run(`${engine}?.setMuted(${muted}), true`).catch(() => undefined);
  }

  private async tick(): Promise<void> {
    if (!this.live || this.polling) return;
    this.polling = true;
    try {
      const got = await run<LivePoll>(`${engine}?.poll()`).catch(() => null);
      if (!got || !this.live) return;
      for (const e of got.events) this.onEvent(e);
      this.watchReplies();
      this.giveNote();
      if (this.live) this.host.phase(this.lastPhase, got.level);
    } finally {
      this.polling = false;
    }
  }

  private lastPhase: LivePhase = "connecting";

  private onEvent(e: LiveEvent): void {
    if (e.type === "phase") this.lastPhase = e.phase;
    else if (e.type === "heard") {
      this.hearing = true;
      this.host.heard(e.text);
    } else if (e.type === "heard_end") {
      this.hearing = false;
      this.host.heard(null);
    }
    else if (e.type === "tool") void this.runTool(e.id, e.name, e.input);
    else if (e.type === "ended") {
      this.close();
      this.host.ended(e.reason === "hung_up" || e.reason === "agent_hangup" ? null : (e.error ?? "failed"));
    }
  }

  private async runTool(id: string, name: string, input: Record<string, unknown>): Promise<void> {
    let text: string;
    let isError = false;
    try {
      if (name === SEND) {
        const request = typeof input.request === "string" ? input.request.trim() : "";
        if (!request) throw new Error("The request was empty.");
        const sent = await this.host.send(this.chatId, request);
        if (!sent) throw new Error("Claude Code couldn't take the request in this session.");
        this.chatId = sent.chatId;
        this.pending.set(sent.messageId, request);
        text = sent.queued ? "Claude Code is busy: the request is queued and runs after its current work." : "Claude Code started on it.";
      } else if (name === STATUS) {
        text = sessionStatus(this.host.read(this.chatId));
      } else if (name === STOP) {
        text = abortChatTurn(this.chatId) ? "Claude Code stopped." : "Claude Code wasn't working.";
      } else {
        throw new Error(`No tool called ${name}.`);
      }
    } catch (e) {
      text = e instanceof Error ? e.message : String(e);
      isError = true;
    }
    if (this.live) await run(`${engine}?.toolResult(${JSON.stringify(id)}, ${JSON.stringify(text)}, ${isError}), true`).catch(() => undefined);
  }

  /** Tells the assistant about each request whose reply is done. */
  private watchReplies(): void {
    if (!this.pending.size) return;
    const msgs = this.host.read(this.chatId);
    if (!msgs) return;
    for (const [messageId, request] of this.pending) {
      const at = msgs.findIndex((m) => m.id === messageId);
      if (at < 0) continue;
      const reply = msgs.slice(at + 1).find((m) => m.role === "assistant" && !m.notice);
      if (!reply || reply.streaming) continue;
      this.pending.delete(messageId);
      this.notes.push(finishedNote(request, reply.content));
    }
  }

  private giveNote(): void {
    if (!this.notes.length || this.lastPhase !== "listening" || this.hearing || !this.live || Date.now() < this.noteHold) return;
    this.noteHold = Date.now() + NOTE_GAP_MS;
    const note = this.notes.shift() as string;
    void run(`${engine}?.observe(${JSON.stringify(note)}, true), true`).catch(() => undefined);
  }

  private close(): void {
    this.live = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    void invoke("preview_close", { tab: VOICE_TAB }).catch(() => undefined);
  }

  end(): void {
    if (!this.live) return;
    this.live = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    // The engine says goodbye to the service, then the page goes.
    void run(`${engine}?.hangUp(), true`)
      .catch(() => undefined)
      .finally(() => setTimeout(() => void invoke("preview_close", { tab: VOICE_TAB }).catch(() => undefined), 1500));
  }
}
