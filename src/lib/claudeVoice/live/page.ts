// The call's engine. It runs only in the call's page, a webview on claude.ai's own address with
// the built-in browser's cookies (bundled with `?page-script`, never imported by the app). It
// opens Claude's voice mode the way claude.ai does: a conversation for the call, the voice
// service's WebSocket for signalling and events, and WebRTC for the audio, so the browser does
// the microphone, echo cancelling and playback. Tools the app declares are run by the app: the
// engine hands their calls out through `poll` and posts their results back.

import { ENGINE_GLOBAL, type LiveEngine, type LiveErrorCode, type LiveEvent, type LivePhase, type LiveStart } from "./protocol";

const VERSION = "1";
const KEEP_ALIVE_MS = 4000;
/** close_stream, then this long for the service to let go, as claude.ai waits. */
const GOODBYE_MS = 500;
const DUCKED_VOLUME = 0.25;
const TOOL_RESULT_RETRIES = [500, 1500];

type Json = Record<string, unknown>;

const events: LiveEvent[] = [];
let phase: LivePhase | null = null;
let ws: WebSocket | null = null;
let pc: RTCPeerConnection | null = null;
let mic: MediaStream | null = null;
let audio: HTMLAudioElement | null = null;
let ctx: AudioContext | null = null;
let micLevel: AnalyserNode | null = null;
let replyLevel: AnalyserNode | null = null;
let keepAlive: ReturnType<typeof setInterval> | null = null;
let org = "";
let conv = "";
let ended = false;
let hungUp = false;
let ready = false;
/** Tool calls being written, by their block's index in the reply. */
let blocks = new Map<number, { id: string; name: string; json: string; input: Json; local: boolean }>();

function push(e: LiveEvent): void {
  events.push(e);
}

function setPhase(p: LivePhase): void {
  if (p === phase) return;
  phase = p;
  push({ type: "phase", phase: p });
}

function end(reason: string, error?: LiveErrorCode, message?: string): void {
  if (ended) return;
  ended = true;
  push({ type: "ended", reason, ...(error ? { error } : {}), ...(message ? { message } : {}) });
  cleanUp();
}

function cleanUp(): void {
  if (keepAlive) clearInterval(keepAlive);
  keepAlive = null;
  try {
    ws?.close(1000);
  } catch {
    // Already closed.
  }
  ws = null;
  pc?.close();
  pc = null;
  mic?.getTracks().forEach((t) => t.stop());
  mic = null;
  if (audio) {
    audio.srcObject = null;
    audio.remove();
  }
  audio = null;
  void ctx?.close().catch(() => undefined);
  ctx = null;
  micLevel = replyLevel = null;
  blocks = new Map();
  // The call's conversation is the engine's own: it doesn't stay in claude.ai's list.
  if (org && conv) void fetch(`/api/organizations/${org}/chat_conversations/${conv}`, { method: "DELETE", credentials: "include" }).catch(() => undefined);
  conv = "";
}

function send(msg: Json): void {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

/** The organization voice mode runs under: the one the claude.ai login chats with. */
async function pickOrg(): Promise<string | LiveErrorCode> {
  const res = await fetch("/api/organizations", { credentials: "include" });
  if (res.status === 401 || res.status === 403) return "signed_out";
  if (!res.ok) return "failed";
  const orgs = (await res.json()) as { uuid: string; capabilities?: string[] }[];
  const chat = orgs.filter((o) => o.capabilities?.includes("chat"));
  const paid = chat.find((o) => o.capabilities?.some((c) => c === "claude_max" || c === "claude_pro" || c === "raven"));
  const pick = paid ?? chat[0];
  return pick ? pick.uuid : "unavailable";
}

function level(node: AnalyserNode | null): number {
  if (!node) return 0;
  const data = new Float32Array(node.fftSize);
  node.getFloatTimeDomainData(data);
  let sum = 0;
  for (const v of data) sum += v * v;
  return Math.min(1, Math.sqrt(sum / data.length) * 4);
}

function analyser(stream: MediaStream): AnalyserNode | null {
  if (!ctx) return null;
  const node = ctx.createAnalyser();
  node.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(node);
  return node;
}

/** The code a fatal error or a close means for the person. */
function codeOf(token: string | number): LiveErrorCode {
  const t = String(token);
  if (["auth_error", "auth_unavailable", "session_expired", "4001", "credential_expired", "credential_revoked"].includes(t)) return "signed_out";
  if (["access_denied", "disabled", "voice_unavailable", "conversation_unavailable", "4003", "4004", "out_of_credits"].includes(t)) return "unavailable";
  if (["rate_limited", "overloaded", "4029", "4529"].includes(t)) return "rate_limited";
  return "failed";
}

function onSse(ev: { type: string; data?: Json }): void {
  const data = ev.data ?? {};
  if (ev.type === "content_block_start") {
    const block = data.content_block as Json | undefined;
    if (block?.type === "tool_use") {
      // Tools of claude.ai's own (first_party) or ones waiting for an approval aren't the app's.
      const local = block.tool_origin !== "first_party" && !block.approval_key && !block.approval_options;
      blocks.set(data.index as number, { id: String(block.id), name: String(block.name), json: "", input: (block.input as Json) ?? {}, local });
    }
  } else if (ev.type === "content_block_delta") {
    const delta = data.delta as Json | undefined;
    const b = blocks.get(data.index as number);
    if (b && delta?.type === "input_json_delta") b.json += String(delta.partial_json ?? "");
  } else if (ev.type === "content_block_stop") {
    const b = blocks.get(data.index as number);
    if (!b) return;
    blocks.delete(data.index as number);
    if (!b.local) return;
    let input = b.input;
    if (b.json) {
      try {
        input = JSON.parse(b.json) as Json;
      } catch {
        // A cut call: the tool gets what came whole.
      }
    }
    push({ type: "tool", id: b.id, name: b.name, input });
  }
}

function onFrame(raw: string, opts: LiveStart): void {
  let m: Json;
  try {
    m = JSON.parse(raw) as Json;
  } catch {
    return;
  }
  const data = (m.data as Json | undefined) ?? {};
  switch (m.type) {
    case "session_server_initialized":
      send({ type: "tools_register", data: { tools: opts.tools } });
      send({ type: "voice_select", data: { voice: opts.voice, language: opts.language, speed: opts.speed } });
      void offer();
      break;
    case "media_answer":
      void pc?.setRemoteDescription({ type: "answer", sdp: String(data.sdp ?? "") }).catch(() => end("failed", "failed", "media"));
      break;
    case "message_sse": {
      const ev = m.event as { type: string; data?: Json } | undefined;
      if (!ev) break;
      if (ev.type === "conversation_ready") becomeReady(opts);
      else onSse(ev);
      break;
    }
    case "transcript_interim":
      if (typeof m.text === "string" && m.text.trim()) push({ type: "heard", text: m.text });
      break;
    case "transcript_empty":
      push({ type: "heard_end" });
      break;
    case "user_input_end":
      push({ type: "heard_end" });
      setPhase("thinking");
      break;
    case "thinking_status":
      if (phase !== "speaking") setPhase(m.active || data.active ? "thinking" : "listening");
      break;
    case "playback_start":
      setPhase("speaking");
      break;
    case "playback_end":
    case "playback_stop":
    case "server_interrupt":
      setPhase("listening");
      if (audio) audio.volume = 1;
      break;
    case "server_duck":
      if (audio) audio.volume = DUCKED_VOLUME;
      break;
    case "server_unduck":
      if (audio) audio.volume = 1;
      break;
    case "reconnect_requested":
      // This engine doesn't redial yet: the call ends and the person starts another.
      end("reconnect_requested", "failed", "reconnect");
      break;
    case "error": {
      if (data.type === "error_fatal") end("error", codeOf(String(data.error_code ?? "")), String(data.display_message ?? data.error_code ?? ""));
      break;
    }
    default:
      break;
  }
}

/** The call can be talked to: the audio is up (WebRTC sends no conversation_ready) or the
 *  conversation said it is ready. The assistant gets its note once. */
function becomeReady(opts: LiveStart): void {
  if (ready || ended) return;
  ready = true;
  if (opts.intro) send({ type: "user_message", data: { text: opts.intro, kind: "observation", respond: false } });
  setPhase("listening");
}

async function offer(): Promise<void> {
  if (!pc) return;
  try {
    const o = await pc.createOffer();
    await pc.setLocalDescription(o);
    send({ type: "media_offer", data: { sdp: pc.localDescription?.sdp ?? o.sdp } });
  } catch {
    end("failed", "failed", "offer");
  }
}

async function start(opts: LiveStart): Promise<void> {
  setPhase("connecting");
  const picked = await pickOrg().catch(() => "failed" as const);
  if (ended) return;
  if (picked === "signed_out" || picked === "failed" || picked === "unavailable" || picked === "no_mic" || picked === "rate_limited") return end("error", picked);
  org = picked;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    return end("error", "no_mic");
  }
  if (ended) return cleanUp();
  conv = crypto.randomUUID();
  const made = await fetch(`/api/organizations/${org}/chat_conversations`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ uuid: conv, name: "" }),
  }).catch(() => null);
  if (ended) return cleanUp();
  if (!made || !made.ok) {
    const code = !made ? "failed" : made.status === 401 ? "signed_out" : made.status === 403 ? "unavailable" : made.status === 429 ? "rate_limited" : "failed";
    conv = "";
    return end("error", code);
  }

  ctx = new AudioContext();
  micLevel = analyser(mic);
  pc = new RTCPeerConnection({ iceServers: [] });
  const track = mic.getAudioTracks()[0];
  pc.addTransceiver(track ?? "audio", { direction: "sendrecv" });
  pc.ontrack = (e) => {
    const stream = e.streams[0] ?? new MediaStream([e.track]);
    audio = document.createElement("audio");
    audio.autoplay = true;
    audio.srcObject = stream;
    document.body?.appendChild(audio);
    void audio.play().catch(() => undefined);
    replyLevel = analyser(stream);
  };
  pc.onconnectionstatechange = () => {
    if (pc?.connectionState === "connected") becomeReady(opts);
    if (pc && (pc.connectionState === "failed" || pc.connectionState === "closed") && !hungUp) {
      send({ type: "media_lost", data: { cause: "connection_lost", last_ice_state: pc.iceConnectionState } });
      end("failed", "failed", "media");
    }
  };

  const q = new URLSearchParams({
    input_encoding: "opus",
    input_sample_rate: "16000",
    input_channels: "1",
    output_format: "opus_48000_32",
    language: opts.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    tts_speed: opts.speed.toFixed(2),
    server_interrupt_enabled: "true",
    client_aec: "true",
    client_platform: "desktop_app",
    entry_source: "chat_button",
    connect_reason: "initial",
    voice: opts.voice,
    capabilities: "webrtc_media,client_tools,thinking_status,listening_status",
  });
  const socket = new WebSocket(`wss://claude.ai/api/ws/voice/webrtc/organizations/${org}/chat_conversations/${conv}?${q}`);
  ws = socket;
  socket.onmessage = (e) => {
    if (typeof e.data === "string") onFrame(e.data, opts);
  };
  socket.onclose = (e) => {
    if (ws !== socket) return;
    if (hungUp) return end("hung_up");
    if (e.code === 1000 && e.reason.startsWith("agent_hangup")) return end("agent_hangup");
    end("closed", e.code === 1000 ? "failed" : codeOf(e.code), `${e.code} ${e.reason}`.trim());
  };
  keepAlive = setInterval(() => send({ type: "keep_alive" }), KEEP_ALIVE_MS);
}

async function postToolResult(id: string, text: string, isError: boolean): Promise<void> {
  const body = JSON.stringify({ tool_use_id: id, content: [{ type: "text", text }], is_error: isError });
  for (let attempt = 0; attempt <= TOOL_RESULT_RETRIES.length; attempt++) {
    if (!org || !conv) return;
    const res = await fetch(`/api/organizations/${org}/chat_conversations/${conv}/tool_result`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body,
    }).catch(() => null);
    if (res?.ok || res?.status === 404) return;
    if (res && res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) return;
    const wait = TOOL_RESULT_RETRIES[attempt];
    if (wait === undefined) return;
    await new Promise((r) => setTimeout(r, wait));
  }
}

const engine: LiveEngine = {
  version: VERSION,
  start(opts) {
    events.length = 0;
    phase = null;
    ended = false;
    hungUp = false;
    ready = false;
    void start(opts).catch(() => end("failed", "failed", "start"));
  },
  poll() {
    const out = events.splice(0, events.length);
    return { events: out, level: phase === "speaking" ? level(replyLevel) : level(micLevel) };
  },
  toolResult(id, text, isError) {
    void postToolResult(id, text, isError);
  },
  observe(text, respond) {
    send({ type: "user_message", data: { text, kind: "observation", respond } });
  },
  type(text) {
    send({ type: "user_message", data: { text, kind: "typed" } });
  },
  setMuted(muted) {
    mic?.getAudioTracks().forEach((t) => (t.enabled = !muted));
  },
  hangUp() {
    if (ended) return;
    hungUp = true;
    send({ type: "close_stream" });
    setTimeout(() => end("hung_up"), GOODBYE_MS);
  },
};

(globalThis as unknown as Record<string, unknown>)[ENGINE_GLOBAL] = engine;
