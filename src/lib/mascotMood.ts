import { useEffect, useState } from "react";

/** What the mascot shows. Each one is an animation in `src/lib/mascot/bandiFrames.ts`. */
export type MascotMood =
  | "intro" | "wave" | "rest" | "think" | "search" | "code" | "celebrate" | "surprised" | "sad" | "shy" | "sleep"
  | "commit" | "waiting" | "review" | "browser" | "plan" | "orchestrate" | "voice" | "compact" | "video";

/** After this long with nothing happening, the mascot falls asleep. */
const SLEEP_AFTER_MS = 3 * 60_000;
/** How long it reacts to what the user just wrote, before it starts thinking. */
const REACT_MS = 2600;
/** How long it shows that the turn ended on an error. */
const TURN_END_MS = 4000;

const plain = (text: string) => text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Order matters: "no funciona" is frustration, not "funciona".
const FRUSTRATED = /\b(no funciona|no sirve|no anda|sigue (sin|igual|fallando|mal)|otra vez|de nuevo mal|esta roto|falla|fallo|wtf|ugh|por que no|not working|doesn'?t work|still broken|broken|again\?)\b|!!|\?\?/;
const SORRY = /\b(perdon|perdona|disculpa|ups|oops|me equivoque|lo siento|sorry|my bad)\b/;
const GRATEFUL = /\b(gracias|genial|perfecto|excelente|increible|buenisimo|me encanta|bien hecho|funciona|funciono|crack|thanks|thank you|great|awesome|perfect|love it|nice)\b|🎉|❤|👍|🙌/;

/** How the mascot reacts to a message from the user, or null to go straight to thinking. */
export function moodOfMessage(text: string): MascotMood | null {
  const t = plain(text);
  if (FRUSTRATED.test(t)) return "sad";
  if (SORRY.test(t)) return "shy";
  if (GRATEFUL.test(t)) return "celebrate";
  return null;
}

/** A reply that ended on an error carries the "⚠️ Error:" line the turn appends. */
const endedOnError = (content: string) => /⚠️ Error:/.test(content.slice(-2000));

// Checked in order: the specific apps (browser, video, sessions) before the generic reading
// and writing tools.
const TOOL_MOODS: readonly (readonly [RegExp, MascotMood])[] = [
  [/^mcp__nyxs-browser__/, "browser"],
  [/^mcp__nyxs-video__/, "video"],
  [/^(Agent|Task|Workflow|SendMessage|mcp__nyxs-sessions__(create_session|send_to_session))$/, "orchestrate"],
  [/^(EnterPlanMode|ExitPlanMode|TodoWrite|update_plan|mcp__nyxs-sessions__propose_goal)$/, "plan"],
  [/^(ReportFindings|mcp__.*review\w*)$/i, "review"],
  [/^(mcp__.*git\w*|git_\w+)$/i, "commit"],
  [/^(Read|Grep|Glob|LS|WebSearch|WebFetch|ToolSearch|Lsp\w*|mcp__nyxs-search__\w+)$/, "search"],
  [/^(Edit|MultiEdit|Write|NotebookEdit|Bash|PowerShell|ApplyPatch)$/, "code"],
];

/** What the agent is doing by its latest tool call. */
export function moodOfTool(name: string | undefined): MascotMood | null {
  if (!name) return null;
  return TOOL_MOODS.find(([re]) => re.test(name))?.[1] ?? null;
}

interface MoodMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Tool calls in the order they ran. */
  toolData?: Record<string, { name: string }>;
}

function latestTool(m: MoodMessage | undefined): string | undefined {
  if (m?.role !== "assistant" || !m.toolData) return undefined;
  const calls = Object.values(m.toolData);
  return calls[calls.length - 1]?.name;
}

/**
 * The mascot's mood for a chat: it reacts to what the user writes, shows what the agent is doing
 * while it works (by its latest tool), waits when it needs the user, wears headphones in a voice
 * call, squashes pages while the chat is compacted, shows a turn that ended on an error and
 * falls asleep when nothing happens.
 */
export function useMascotMood({ messages, busy, waiting, compacting = false, voice = false }: {
  messages: readonly MoodMessage[];
  busy: boolean;
  waiting: boolean;
  compacting?: boolean;
  /** A voice call is live in this chat. */
  voice?: boolean;
}): MascotMood {
  const [flash, setFlash] = useState<{ mood: MascotMood; ms: number } | null>(null);

  let lastUser: MoodMessage | undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") { lastUser = messages[i]; break; }
  }
  const last = messages[messages.length - 1];

  // Reactions are worked out while rendering, when what they react to changes. Only messages
  // sent while the chat is open count: opening an old chat doesn't replay a reaction.
  const [seenUser, setSeenUser] = useState(lastUser?.id);
  if (lastUser && lastUser.id !== seenUser) {
    setSeenUser(lastUser.id);
    const mood = moodOfMessage(lastUser.content);
    if (mood) setFlash({ mood, ms: REACT_MS });
  }

  const [wasBusy, setWasBusy] = useState(busy);
  if (wasBusy !== busy) {
    setWasBusy(busy);
    // A turn that ends well goes straight back to rest (the user didn't want a thumbs-up after
    // every reply); only an error shows on the way out.
    if (!busy && last?.role === "assistant" && endedOnError(last.content)) setFlash({ mood: "surprised", ms: TURN_END_MS });
  }

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), flash.ms);
    return () => clearTimeout(t);
  }, [flash]);

  // Asleep while nothing has happened since the timer that put it to sleep.
  const activity = `${messages.length}:${busy}:${waiting}`;
  const [sleptAt, setSleptAt] = useState<string | null>(null);
  useEffect(() => {
    if (busy || waiting) return;
    const t = setTimeout(() => setSleptAt(activity), SLEEP_AFTER_MS);
    return () => clearTimeout(t);
  }, [activity, busy, waiting]);
  const asleep = sleptAt === activity;

  if (flash) return flash.mood;
  if (waiting) return "waiting";
  if (compacting) return "compact";
  if (voice) return "voice";
  if (busy) return moodOfTool(latestTool(last)) ?? "think";
  if (asleep) return "sleep";
  return messages.length === 0 ? "intro" : "rest";
}
