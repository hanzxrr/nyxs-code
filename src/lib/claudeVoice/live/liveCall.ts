import type { ChatMessage } from "@/components/Message";
import { invoke } from "@/lib/ipc";
import { sessionBridge } from "@/lib/sessionBridge";
import { abortChatTurn } from "@/lib/turnAborts";
import { promptAnswers } from "@/lib/promptAnswers";
import { currentUserProfilePrompt } from "@/lib/prompts/userProfile";
import { speakableText } from "../speech";
import { ENGINE_GLOBAL, VOICE_PAGE, VOICE_TAB, type LiveErrorCode, type LiveEvent, type LivePhase, type LivePoll, type LiveStart, type LiveTool } from "./protocol";

// A voice call on claude.ai's voice mode: Claude's voice assistant talks with the person in the
// call's chat, and hands whatever needs the project to a Claude Code session of its own (a new
// one, or a recent one the request goes on with), so the agents' work stays apart from the
// conversation. The assistant runs on claude.ai with the claude.ai login of the built-in browser;
// its engine (page.ts) lives in a page of claude.ai's address placed off the window, and this
// side polls it.

const POLL_MS = 100;
const PAGE_READY_WAIT_MS = 15_000;
const OFF_WINDOW = { x: -4000, y: -4000, width: 800, height: 600 };
/** How much of Claude Code's reply the assistant gets when a request finishes. */
const REPLY_NOTE_CHARS = 1500;
/** Between two notes: long enough for the first one's reply to start. */
const NOTE_GAP_MS = 4000;
/** How long after a request's result the assistant has to start talking about it before it
 *  gets the note too. */
const FOLLOW_UP_MS = 8000;
/** A request whose session stopped working this long after it with no reply has failed. */
const STOPPED_AFTER_MS = 5000;

const SEND = "nyxs_send_to_session";
const LIST = "nyxs_list_sessions";
const STATUS = "nyxs_session_status";
const STOP = "nyxs_stop_session";
const ANSWER = "nyxs_answer_session";
const PERSON = "nyxs_person_instructions";
/** The voice service takes tool descriptions up to this long. */
const TOOL_DESCRIPTION_MAX = 4096;

const SESSION_ID = { type: "string", description: "The id of one of the person's sessions, from nyxs_list_sessions or an earlier hand-off." };

export const LIVE_TOOLS: LiveTool[] = [
  {
    name: SEND,
    description:
      "Hands a request to Claude Code, the coding agent that works in the person's project on this computer, in a session of its own (the person sees it in their sessions and can open it). Use it for anything that needs the project: reading or changing code, running commands, looking something up in the files, investigating a bug. Write the request complete and self-contained, in the person's language, with every detail they gave. Give `session` to go on in a recent session whose work the request continues (same task or topic, see nyxs_list_sessions); leave it out to start a new session, named by `title`. You get Claude Code's reply when it is done.",
    input_schema: {
      type: "object",
      properties: {
        request: { type: "string", description: "What Claude Code should do, as the person would type it." },
        title: { type: "string", description: "A short title for a new session, 2 to 6 words, in the person's language." },
        session: SESSION_ID,
      },
      required: ["request", "title"],
      additionalProperties: false,
    },
  },
  {
    name: LIST,
    description: "Lists the person's recent sessions in this project, each with its id, title, when it was last used and how it is doing right now (Claude Code working in it and its latest step, waiting for the person, or idle). Use it to count or pick sessions, or to see which are working.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: STATUS,
    description: "Tells how the work is going. Without `session`: every session where Claude Code is working or waiting for the person right now, then the session of the latest request in detail. With `session`: that session's state, its latest steps and the end of its last reply. Use it when the person asks how the work is going or whether something is still running.",
    input_schema: { type: "object", properties: { session: SESSION_ID }, additionalProperties: false },
  },
  {
    name: ANSWER,
    description:
      "Answers, for the person, what a session waits on them for: allows or denies its permission request (`permission`), or answers its question (`answers`, one per question, in order, using the options' words when it offers some). When the session's finished reply asked them something instead, `answers` goes to it as their reply, and you get Claude Code's next reply when it is done. Only when the person has said, in this call, what to answer: never decide a permission yourself, and if what they said could mean either, ask them first.",
    input_schema: {
      type: "object",
      properties: {
        session: SESSION_ID,
        permission: { type: "string", enum: ["allow", "deny"], description: "The person's decision on the session's permission request." },
        answers: { type: "array", items: { type: "string" }, description: "The person's answer to each of the session's questions, in order." },
      },
      required: ["session"],
      additionalProperties: false,
    },
  },
  {
    name: STOP,
    description: "Stops what Claude Code is doing in a session (without `session`, the one of the latest request). Only when the person asks to stop it.",
    input_schema: { type: "object", properties: { session: SESSION_ID }, additionalProperties: false },
  },
];

/** Who the person is and their own instructions (Settings › Your Nyxs), as the descriptions of
 *  tools that do nothing: the assistant follows them there, while it ignores them in a note
 *  (those reach it marked as outside data) and answers them aloud in a typed message. As many
 *  tools as the text needs. */
export function personTools(profile: string): LiveTool[] {
  const tools: LiveTool[] = [];
  let rest = profile.trim();
  while (rest) {
    const n = tools.length + 1;
    const head =
      n === 1
        ? "Not an action, never call it. It holds who the person is and how they asked you to talk in this call, in their own words. Follow it in every reply, from the first one, over any default style of yours:\n\n"
        : "Not an action, never call it. What the person asked of you goes on here, to follow in every reply too:\n\n";
    const room = TOOL_DESCRIPTION_MAX - head.length;
    let end = rest.length;
    if (end > room) {
      // At a paragraph, a line or a word, as long as that doesn't leave the tool half empty.
      end = [rest.lastIndexOf("\n\n", room), rest.lastIndexOf("\n", room), rest.lastIndexOf(" ", room)].find((at) => at > room / 2) ?? room;
    }
    tools.push({
      name: n === 1 ? PERSON : `${PERSON}_${n}`,
      description: head + rest.slice(0, end),
      input_schema: { type: "object", properties: {}, additionalProperties: false },
    });
    rest = rest.slice(end).trim();
  }
  return tools;
}

/** The note that tells the assistant where it is and what its tools are for. */
export function introNote(session: { title: string; project: string } | null): string {
  const where = session ? ` The call is in the session "${session.title}" of the project "${session.project}".` : "";
  return [
    "You are on a voice call inside Nyxs, a desktop app for coding. The person works with Claude Code, a coding agent that works in their project on this computer, in sessions." + where,
    `You are the voice of the call: talk with the person, keep replies short and natural, and hand every request that needs the project to Claude Code with ${SEND}: in a recent session when the request goes on with its work (${LIST} shows them), else in a new one. Claude Code works in its session while you keep talking; you get its reply when it is done, and a note if it needs the person. ${STATUS} tells which sessions are working or waiting right now and how the latest request goes; ${LIST} shows every recent session with its state. When a session waits for the person (a permission, a question), tell them what it asks and, once they say what to answer, answer it with ${ANSWER}. Use ${STOP} only when the person asks to stop it.`,
    "Speak in the person's language.",
  ].join("\n");
}

/** How long ago, for the assistant: "5 minutes ago". */
function ago(at: number, now = Date.now()): string {
  const min = Math.round((now - at) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} minutes ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} hours ago` : `${Math.round(h / 24)} days ago`;
}

/** One of the person's sessions as the call's tools see it. */
export interface CallSession {
  id: string;
  title: string;
  modifiedAt: number;
  working: boolean;
  /** Claude Code waits for the person there: a permission or a question. */
  waiting?: boolean;
  /** Its latest step while it works ("Read src/App.tsx"). */
  activity?: string;
  /** While it waits: the permissions it asks for, or its question with the options. */
  asks?: string;
  /** Not working, and its last reply ends asking the person this. */
  question?: string;
}

/** How a session is doing, in a few words. */
function stateOf(s: CallSession): string {
  if (s.waiting) return `Claude Code is waiting for the person there: ${s.asks ?? "a permission or a question"}`;
  if (s.working) return `Claude Code is working in it${s.activity ? ` (latest step: ${s.activity})` : ""}`;
  if (s.question) return `idle; its last reply asks the person: "${s.question}"`;
  return "idle";
}

/** The person's recent sessions with how each is doing, for the assistant. */
export function sessionList(list: CallSession[], now = Date.now()): string {
  if (!list.length) return "The person has no other sessions in this project.";
  const busy = list.filter((s) => s.working || s.waiting).length;
  return [
    busy ? `${busy} of them busy right now.` : "None of them is working right now.",
    ...list.slice(0, 12).map((s) => `- ${s.id}: "${s.title}", used ${ago(s.modifiedAt, now)}: ${stateOf(s)}`),
  ].join("\n");
}

/** The sessions working or waiting for the person now, and the finished ones whose reply asks
 *  them something, for the assistant. */
export function busySessions(list: CallSession[]): string {
  const busy = list.filter((s) => s.working || s.waiting);
  const asking = list.filter((s) => !s.working && !s.waiting && s.question);
  const line = (s: CallSession) => `- ${s.id}: "${s.title}": ${stateOf(s)}`;
  return [
    busy.length ? busy.map(line).join("\n") : "No session is working right now.",
    asking.length ? `Finished, with a question for the person:\n${asking.map(line).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The note that tells the assistant a session needs the person: its permission request or its
 *  question, or the question its finished reply ends with. */
export function attentionNote(s: CallSession): string {
  if (s.waiting) return `The session "${s.title}" (${s.id}) is waiting for the person: ${s.asks ?? "a permission or a question"}. Tell them briefly what it asks, and answer it with ${ANSWER} once they tell you what to answer.`;
  return `The session "${s.title}" (${s.id}) finished, and its reply asks the person: "${s.question}". Tell them briefly, if it fits the conversation; their answer goes to it with ${ANSWER}.`;
}

/** What Claude Code is doing, for the assistant: from the chat's messages as they are now. */
export function sessionStatus(msgs: ChatMessage[] | undefined, working = false): string {
  // A session nobody opened since the app started has its messages on disk only.
  if (!msgs?.length) return working ? "Claude Code is working in it; its messages can't be read from the call." : "Its messages can't be read from the call: it hasn't been opened since the app started.";
  const last = [...msgs].reverse().find((m) => m.role === "assistant" && !m.notice);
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

/** Whether Claude Code is at work on any of the call's requests, given the sessions they went to.
 *  One that waits for the person isn't: it needs them, they don't wait for it. */
export function workingOn(requests: Iterable<{ sessionId: string }>, list: CallSession[]): boolean {
  const waiting = new Set(list.filter((s) => s.waiting).map((s) => s.id));
  for (const r of requests) if (!waiting.has(r.sessionId)) return true;
  return false;
}

/** The end of Claude Code's reply, as the assistant gets it. */
function replyTail(reply: string): string {
  const said = speakableText(reply).trim();
  return (said.length > REPLY_NOTE_CHARS ? `…${said.slice(-REPLY_NOTE_CHARS)}` : said) || "(nothing written)";
}

/** The result of a request handed to Claude Code, given to the assistant once its reply is
 *  done: the tool call stays open until then (the service puts it aside meanwhile and adds the
 *  result when it comes). */
export function finishedResult(reply: string): string {
  return `Claude Code finished. Its reply: ${replyTail(reply)}\nTell the person what matters from it, briefly.`;
}

/** The note for the assistant once Claude Code's reply to a request is done, when its result
 *  didn't get the assistant talking. */
export function finishedNote(request: string, reply: string): string {
  return `Claude Code finished the request "${request.slice(0, 200)}". Its reply: ${replyTail(reply)}\nTell the person what matters from it, briefly.`;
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
  /** `working`: Claude Code is at work on a request of the call. */
  phase(phase: LivePhase, level: number, working: boolean): void;
  heard(text: string | null): void;
  /** What the person said: as last heard when they stop (`whole` false), then as the assistant
   *  stored it, whole, which replaces it. */
  personSaid(text: string, whole: boolean): void;
  /** A word of Claude's voice, ahead of its audio: `pts` is when it sounds there, in ms. */
  word(text: string, pts?: number): void;
  /** What the assistant's current message says, as written so far; null when its next words are
   *  another message, or (`end`) once all its audio is sent ("sent": the last of it may still be
   *  playing) or it was cut short ("cut"). */
  said(text: string | null, end?: "sent" | "cut"): void;
  ended(error: LiveErrorCode | null): void;
  read(chatId: string): ChatMessage[] | undefined;
  /** The person's recent sessions with how each is doing, the call's own left out. */
  sessions(): CallSession[];
  /** Hands the request to a session (`session`, or a new one titled `title`) and shows it in the
   *  call's chat; answers where it went and its message's id, or why it couldn't. */
  hand(request: string, title: string, session: string | undefined): Promise<{ sessionId: string; messageId: string; queued: boolean } | { error: string }>;
}

export class LiveCall {
  live = true;
  chatId: string;
  private host: LiveHost;
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  /** Requests handed to Claude Code, by the id of the message that carried them, with the open
   *  tool call that waits for their result. */
  private pending = new Map<string, { request: string; toolId: string; sessionId: string; at: number }>();
  /** The session of the latest request: what status and stop are about when not told. */
  private lastWork: string | null = null;
  /** The sessions this call handed requests to: their replies reach the assistant as results. */
  private handed = new Set<string>();
  /** What the assistant was told each session needs from the person, so it hears it once. */
  private told = new Map<string, string>();
  private watchedOnce = false;
  /** A result just given: if the assistant hasn't spoken by `due`, it gets the note instead. */
  private followUps: { note: string; given: number; due: number }[] = [];
  /** When the assistant last started speaking. */
  private spokeAt = 0;
  /** What the person is saying, as heard so far. */
  private heardText = "";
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
    // Listed for no session in particular: the list leaves out the one asking.
    const info = sessionBridge()?.list(undefined).find((s) => s.id === this.chatId) ?? null;
    const profile = await currentUserProfilePrompt();
    if (!this.live) return;
    const start: LiveStart = { ...opts, tools: [...LIVE_TOOLS, ...personTools(profile)], intro: introNote(info) };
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
      this.watchAttention();
      this.checkFollowUps();
      this.giveNote();
      if (this.live) this.host.phase(this.lastPhase, got.level, this.pending.size > 0 && workingOn(this.pending.values(), this.host.sessions()));
    } finally {
      this.polling = false;
    }
  }

  private lastPhase: LivePhase = "connecting";

  /** What the assistant's current reply says, as written so far. */
  private saying = "";
  /** The person talked over the voice: the reply ending now was cut short. */
  private cut = false;

  private onEvent(e: LiveEvent): void {
    if (e.type === "phase") {
      // Back to listening: everything the voice wrote has been sent (its last audio may still be
      // playing here), or it was cut.
      if (e.phase === "listening" && this.lastPhase === "speaking") {
        this.saying = "";
        this.host.said(null, this.cut ? "cut" : "sent");
        this.cut = false;
      }
      if (e.phase === "speaking") this.spokeAt = Date.now();
      this.lastPhase = e.phase;
    } else if (e.type === "cut") {
      this.cut = true;
    } else if (e.type === "said_break") {
      if (this.saying) {
        this.saying = "";
        this.host.said(null);
      }
    } else if (e.type === "word") {
      this.host.word(e.text, e.pts);
    } else if (e.type === "person_said") {
      this.host.personSaid(e.text, true);
    } else if (e.type === "said") {
      // A message's text blocks are one line (a tool call in between breaks it, said_break).
      this.saying = e.fresh && this.saying ? `${this.saying.trimEnd()} ${e.text.trimStart()}` : this.saying + e.text;
      if (this.saying.trim()) this.host.said(this.saying);
    } else if (e.type === "heard") {
      this.hearing = true;
      this.heardText = e.text;
      this.host.heard(e.text);
    } else if (e.type === "heard_end") {
      this.hearing = false;
      if (e.final && this.heardText.trim()) this.host.personSaid(this.heardText.trim(), false);
      this.heardText = "";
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
      const asked = typeof input.session === "string" && input.session.trim() ? input.session.trim() : undefined;
      if (name === SEND) {
        const request = typeof input.request === "string" ? input.request.trim() : "";
        if (!request) throw new Error("The request was empty.");
        const title = typeof input.title === "string" && input.title.trim() ? input.title.trim() : request.slice(0, 60);
        return await this.handOff(id, request, title, asked);
      } else if (name === ANSWER) {
        if (!asked) throw new Error("Say which session: its id.");
        const prompts = promptAnswers();
        if (!prompts) throw new Error("Answers can't be given from the call right now.");
        const permission = input.permission === "allow" || input.permission === "deny" ? input.permission : undefined;
        const answers = Array.isArray(input.answers) ? input.answers.filter((a): a is string => typeof a === "string" && !!a.trim()) : [];
        if (permission) {
          if (!prompts.permission(asked, permission === "allow")) throw new Error("That session isn't waiting for a permission.");
          text = permission === "allow" ? "Allowed: Claude Code goes on there." : "Denied: Claude Code won't do it.";
        } else if (answers.length && prompts.question(asked)) {
          prompts.answer(asked, answers);
          text = "Answered: Claude Code goes on there.";
        } else if (answers.length) {
          // A finished reply asked them: the answer is their next message to that session.
          const s = this.host.sessions().find((x) => x.id === asked);
          if (s?.working) throw new Error("That session is working and has no question open: wait for it, or hand a request.");
          return await this.handOff(id, answers.join("\n"), s?.title ?? "", asked);
        } else throw new Error("Give `permission` or `answers`.");
        this.told.delete(asked);
      } else if (name === LIST) {
        text = sessionList(this.host.sessions());
      } else if (name === STATUS) {
        const list = this.host.sessions();
        const detail = (id: string) => {
          const s = list.find((x) => x.id === id);
          return [s ? `"${s.title}" (${id}): ${stateOf(s)}.` : "", sessionStatus(this.host.read(id), !!s?.working)].filter(Boolean).join("\n");
        };
        if (asked) text = detail(asked);
        else {
          text = `Sessions busy right now:\n${busySessions(list)}`;
          if (this.lastWork) text += `\n\nThe session of the latest request:\n${detail(this.lastWork)}`;
        }
      } else if (name === STOP) {
        const session = asked ?? this.lastWork;
        if (!session) throw new Error("No request was handed to Claude Code in this call yet.");
        text = abortChatTurn(session) ? "Claude Code stopped." : "Claude Code wasn't working.";
      } else if (name.startsWith(PERSON)) {
        text = "Nothing to do: follow what its description says.";
      } else {
        throw new Error(`No tool called ${name}.`);
      }
    } catch (e) {
      text = e instanceof Error ? e.message : String(e);
      isError = true;
    }
    if (this.live) await run(`${engine}?.toolResult(${JSON.stringify(id)}, ${JSON.stringify(text)}, ${isError}), true`).catch(() => undefined);
  }

  /** Hands `request` to a session (or a new one) and keeps tool call `id` open until its reply is
   *  done (watchReplies); answers it now only when the hand-off fails. */
  private async handOff(id: string, request: string, title: string, session: string | undefined): Promise<void> {
    const sent = await this.host.hand(request, title, session);
    if ("error" in sent) {
      if (this.live) await run(`${engine}?.toolResult(${JSON.stringify(id)}, ${JSON.stringify(sent.error)}, true), true`).catch(() => undefined);
      return;
    }
    this.lastWork = sent.sessionId;
    this.handed.add(sent.sessionId);
    this.pending.set(sent.messageId, { request, toolId: id, sessionId: sent.sessionId, at: Date.now() });
  }

  /** Tells the assistant about each request whose reply is done. */
  private watchReplies(): void {
    if (!this.pending.size) return;
    const list = this.host.sessions();
    const working = new Set(list.filter((s) => s.working || s.waiting).map((s) => s.id));
    for (const [messageId, { request, toolId, sessionId, at: since }] of this.pending) {
      const msgs = this.host.read(sessionId);
      if (!msgs) continue;
      const at = msgs.findIndex((m) => m.id === messageId);
      // Not in the session yet: it waits for the turn running there.
      if (at < 0) continue;
      const reply = msgs.slice(at + 1).find((m) => m.role === "assistant" && !m.notice);
      if (reply?.streaming) continue;
      if (!reply) {
        // The turn ended (failed, or stopped) with no reply: the call isn't left waiting.
        if (working.has(sessionId) || Date.now() - since < STOPPED_AFTER_MS) continue;
        this.pending.delete(messageId);
        void run(`${engine}?.toolResult(${JSON.stringify(toolId)}, ${JSON.stringify("Claude Code stopped without replying.")}, true), true`).catch(() => undefined);
        continue;
      }
      this.pending.delete(messageId);
      const given = Date.now();
      void run(`${engine}?.toolResult(${JSON.stringify(toolId)}, ${JSON.stringify(finishedResult(reply.content))}, false), true`).catch(() => undefined);
      this.followUps.push({ note: finishedNote(request, reply.content), given, due: given + FOLLOW_UP_MS });
    }
  }

  /** Tells the assistant, once each, when a session needs the person: a permission or question
   *  it waits on, or a finished reply that asks them something. Questions already there when the
   *  call starts aren't news; the replies to the call's own requests come as their results. */
  private watchAttention(): void {
    const list = this.host.sessions();
    for (const s of list) {
      const need = s.waiting ? `waits:${s.asks ?? ""}` : s.question && !s.working && !this.handed.has(s.id) ? `asks:${s.question}` : "";
      if (!need) {
        this.told.delete(s.id);
        continue;
      }
      if (this.told.get(s.id) === need) continue;
      this.told.set(s.id, need);
      if (!this.watchedOnce && !s.waiting) continue;
      this.notes.push(attentionNote(s));
    }
    this.watchedOnce = true;
  }

  /** A result the assistant didn't speak about: it gets the note, as when the call was quiet. */
  private checkFollowUps(): void {
    if (!this.followUps.length) return;
    const now = Date.now();
    this.followUps = this.followUps.filter((f) => {
      if (now < f.due) return true;
      if (this.spokeAt < f.given) this.notes.push(f.note);
      return false;
    });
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
