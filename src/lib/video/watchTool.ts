import type { ModelMessage } from "ai";
import { getActiveModels, getModel, PROVIDERS, supportsVideo, videoModelKey, type ModelInfo } from "@/lib/models";
import { ensureModelRegistry } from "@/lib/modelRegistry";
import { loadSettings, type Settings } from "@/lib/settings";
import { nativeVideoLimit, nativeVideoRejected, videoMarker } from "@/lib/toolMedia";
import { VideoToolError } from "./agentEdits";
import type { CaptionsClip, Composition } from "./timelineSchema";

// The agent's `second_look`: a model that takes video watches the draft moving, which frames and the
// checker can't show. The draft leaves the computer, so the model is always one the user named.

/** A stretch is short so the model looks at all of it, and so it fits in one request. */
export const STRETCH_SECS = 15;
/** Frames a second the model is asked to look at: DashScope takes up to 10. */
export const LOOK_FPS = 8;

export interface Stretch {
  from: number;
  /** Inclusive. */
  to: number;
}

/** The range in stretches of about {@link STRETCH_SECS}, none of them a short leftover. */
export function stretchesOf([first, last]: [number, number], fps: number): Stretch[] {
  const total = last - first + 1;
  const n = Math.max(1, Math.round(total / (STRETCH_SECS * fps)));
  return Array.from({ length: n }, (_, i) => ({
    from: first + Math.round((i * total) / n),
    to: first + Math.round(((i + 1) * total) / n) - 1,
  }));
}

/** What is said in a stretch, with the second of the clip each few words start at. */
export function spokenIn(comp: Composition, { from, to }: Stretch): string {
  const clips = comp.tracks.filter((t) => !t.hidden).flatMap((t) => t.clips).filter((c): c is CaptionsClip => c.type === "captions");
  const words = clips
    .flatMap((c) => c.captions.map((w) => ({ text: w.text.trim(), at: c.from + (w.startMs / 1000) * comp.fps })))
    .filter((w) => w.at >= from && w.at <= to)
    .sort((a, b) => a.at - b.at);
  const parts: string[] = [];
  words.forEach((w, i) => {
    if (i % 6 === 0) parts.push(`[${((w.at - from) / comp.fps).toFixed(1)}s] ${w.text}`);
    else parts[parts.length - 1] += ` ${w.text}`;
  });
  return parts.join(" ");
}

export function lookPrompt(comp: Composition, stretch: Stretch): string {
  const secs = (stretch.to - stretch.from + 1) / comp.fps;
  const said = spokenIn(comp, stretch);
  return `You review a draft of a short animated video, as a strict editor who has never seen it. Watch the attached clip, ${secs.toFixed(1)} seconds long: seconds ${(stretch.from / comp.fps).toFixed(1)} to ${((stretch.to + 1) / comp.fps).toFixed(1)} of the whole. It has no sound.
${said ? `\nThe narrator says, with the second of the clip where it starts:\n${said}\n` : ""}
Say only what you see. Look for:
1. Movement: a limb or body that jumps, feet that slide, a walk or run that doesn't read as one, a stiff or frozen character, something that goes through something else.
2. Things that appear, vanish or change from one moment to the next inside a shot.
3. Bodies: missing or extra arms or legs, hands that don't hold what they carry, faces hidden or cut.
4. Meaning: a moment where the picture doesn't show what is being said, or where somebody with the sound off wouldn't understand what happens or who is who.
5. Pace: a shot too short to be understood, or where nothing happens for too long.
6. Captions hard to read, or over a face or something important.
Big heads, simple bodies, thick outlines and text of one or two words are the style: don't report them.

Answer in English with one line for each fault, the most serious first, at most 10:
<second of the clip> | high, medium or low | <what is wrong and where in the picture>
If you see no fault, answer exactly: NONE. Don't guess, don't praise, don't propose a new story.`;
}

/** The models of the user that can be sent a video. */
export const videoModels = (settings: Settings): ModelInfo[] => getActiveModels(settings).filter((m) => supportsVideo(m) && !nativeVideoRejected.has(videoModelKey(m)));

/** One left out of the model picker, by its whole id ("qwen:qwen4-max"), as a chat takes it. */
function hiddenModel(settings: Settings, id: string): ModelInfo | undefined {
  const m = id.includes(":") ? getModel(id, settings) : undefined;
  if (!m || !supportsVideo(m) || nativeVideoRejected.has(videoModelKey(m))) return undefined;
  return settings[m.provider]?.apiKey?.trim() ? m : undefined;
}

/** The model asked for by its id or name; never one the agent picks by itself. */
export function pickVideoModel(settings: Settings, asked: unknown): ModelInfo {
  const models = videoModels(settings);
  const list = models.map((m) => `${m.apiModel} (${PROVIDERS[m.provider].name})`).join(", ");
  const name = typeof asked === "string" ? asked.trim().toLowerCase() : "";
  if (!models.length && !hiddenModel(settings, name)) throw new VideoToolError("None of the user's models takes video. They can add one in Settings > Models (a Qwen or Gemini key, for example).");
  if (!name) throw new VideoToolError(`Ask the user which model may watch the draft: it is sent to that company. They have: ${list}.`);
  const found = models.find((m) => [m.id, m.apiModel, m.name].some((x) => x.toLowerCase() === name)) ?? hiddenModel(settings, name);
  if (!found) throw new VideoToolError(`"${String(asked)}" isn't one of the user's models that take video: ${list}.`);
  return found;
}

/** Clips this big always fit: a data URL is a third bigger than its file. */
export const clipLimit = (model: ModelInfo): number => nativeVideoLimit(videoModelKey(model));

function messages(path: string, prompt: string, fps: number | undefined): ModelMessage[] {
  // A video goes to a model as what a tool returned, the one way `withToolMedia` sends it.
  return [
    { role: "user", content: prompt },
    { role: "assistant", content: [{ type: "tool-call", toolCallId: "draft", toolName: "open_draft", input: {} }] },
    { role: "tool", content: [{ type: "tool-result", toolCallId: "draft", toolName: "open_draft", output: { type: "text", value: videoMarker(path, "video/mp4", fps) } }] },
  ];
}

/** Has the model watch one clip and answers what it said. */
export async function watchClip(model: ModelInfo, settings: Settings, path: string, prompt: string, signal?: AbortSignal): Promise<string> {
  // Loaded here: the turn's modules import the tools, and this would close the circle.
  const [{ callModel }, { buildModel }, { collectText }] = await Promise.all([import("@/lib/callModel"), import("@/lib/modelClient"), import("@/lib/turnStream")]);
  const result = callModel({
    model: buildModel(model, settings),
    // Only DashScope is asked for a rate; the others choose their own.
    messages: messages(path, prompt, model.provider === "qwen" ? LOOK_FPS : undefined),
    maxRetries: 1,
    abortSignal: signal,
  });
  const text = (await collectText(result.fullStream)).trim();
  // Turned down, the request goes out again without the video: what it answers then is made up.
  if (nativeVideoRejected.has(videoModelKey(model))) throw new VideoToolError(`${model.apiModel} didn't take the video, so nothing was reviewed. Ask the user for another model.`);
  return text;
}

/** The user's models and keys, once it's known what each model takes. */
export async function watchSettings(): Promise<Settings> {
  await ensureModelRegistry(globalThis.fetch).catch(() => undefined);
  return loadSettings();
}
