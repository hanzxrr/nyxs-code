import type { VideoToolDef } from "@/lib/videoTools";
import { changeMemory, loadMemory, syncPackages, type Memory, type ScriptLine, type VideoCard } from "./channelMemory";
import { listPackages, onPackageSaved, type PublishPackage } from "./publishApi";
import type { AudioClip, CaptionsClip, Composition, Timeline } from "./timelineSchema";
import { readTimeline } from "./videoApi";
import { workspaceFor } from "./videoControl";
import { recallVoice } from "./voiceTool";

// Fills the video cards on its own: what the publish package says, and the script with its times
// taken from the project's narration (or its captions), as it is when the video is prepared.

interface Captured {
  script: ScriptLine[];
  voice: string;
  durationSecs: number | null;
}

type Words = NonNullable<ScriptLine["words"]>;

const lineOf = (words: Words): ScriptLine => ({ start: words[0].start, end: words[words.length - 1].end, text: words.map((w) => w.text).join(" "), words });

const round = (n: number) => Math.round(n * 1000) / 1000;

const clipsOf = (comp: Composition) => comp.tracks.filter((t) => !t.muted).flatMap((t) => t.clips);

/** A narration's lines in the video's seconds: the clip may start later, or be trimmed. */
function narrationLines(clip: AudioClip, fps: number, lines: { words: Words }[]): ScriptLine[] {
  const shift = (clip.from - clip.trimStart) / fps;
  const [first, last] = [clip.from / fps, (clip.from + clip.durationInFrames) / fps];
  return lines.flatMap((l) => {
    const words = l.words
      .map((w) => ({ text: w.text, start: round(w.start + shift), end: round(w.end + shift) }))
      .filter((w) => w.start >= first - 0.05 && w.start < last);
    return words.length ? [lineOf(words)] : [];
  });
}

/** A captions clip's words as sentences, for a video whose voice wasn't made here. */
export function captionLines(clip: CaptionsClip, fps: number): ScriptLine[] {
  const shift = clip.from / fps;
  const out: ScriptLine[] = [];
  let words: Words = [];
  for (const c of clip.captions) {
    const text = c.text.trim();
    if (!text) continue;
    words.push({ text, start: round(c.startMs / 1000 + shift), end: round(c.endMs / 1000 + shift) });
    if (/[.!?…]["”')]*$/.test(text)) {
      out.push(lineOf(words));
      words = [];
    }
  }
  if (words.length) out.push(lineOf(words));
  return out;
}

async function captureComposition(workspace: string, slug: string, tl: Timeline, comp: Composition): Promise<Captured> {
  const clips = clipsOf(comp);
  const script: ScriptLine[] = [];
  let voice = "";
  for (const clip of clips) {
    const asset = clip.type === "audio" ? tl.assets.find((a) => a.id === clip.assetId) : undefined;
    const narration = asset ? await recallVoice(workspace, slug, asset.src).catch(() => null) : null;
    if (clip.type !== "audio" || !narration) continue;
    script.push(...narrationLines(clip, comp.fps, narration.lines));
    voice = [narration.request.engine, narration.request.voice].filter(Boolean).join(" ");
  }
  if (!script.length) {
    const captions = clips.find((c): c is CaptionsClip => c.type === "captions");
    if (captions) script.push(...captionLines(captions, comp.fps));
  }
  script.sort((a, b) => a.start - b.start);
  return { script, voice, durationSecs: comp.durationInFrames / comp.fps };
}

/** The script of a project: of the composition that says the most. Null when it can't be read. */
export async function captureProject(workspace: string, slug: string): Promise<Captured | null> {
  let tl: Timeline;
  try {
    tl = JSON.parse(await readTimeline(workspace, slug)) as Timeline;
  } catch {
    return null;
  }
  const all = await Promise.all((tl.compositions ?? []).map((c) => captureComposition(workspace, slug, tl, c)));
  const words = (c: Captured) => c.script.reduce((n, l) => n + (l.words?.length ?? 0), 0);
  return all.sort((a, b) => words(b) - words(a))[0] ?? null;
}

/** Puts a captured script in a card, keeping the parts already named on lines that didn't change. */
export function applyCapture(card: VideoCard, got: Captured): void {
  if (got.script.length && !card.fixed.includes("script")) {
    const parts = new Map(card.script.filter((l) => l.part).map((l) => [l.text, l.part]));
    card.script = got.script.map((l) => (parts.has(l.text) ? { ...l, part: parts.get(l.text) } : l));
  }
  if (got.voice && !card.fixed.includes("voice")) card.voice = got.voice;
  if (got.durationSecs && !card.fixed.includes("durationSecs")) card.durationSecs = got.durationSecs;
}

/** A video already on YouTube keeps its script: the project may be changing into another video. */
const mayCapture = (p: PublishPackage, card: VideoCard | undefined) => !!p.project && (p.status !== "uploaded" || !card?.script.length);

/**
 * Brings every card up to date with the publish packages. `fresh` is the package just saved: its
 * script is taken again; the others' only when they have none yet.
 */
export async function syncChannel(workspace: string, fresh?: string): Promise<Memory> {
  const packages = await listPackages(workspace);
  const before = await loadMemory(workspace);
  const got = new Map<string, Captured>();
  for (const p of packages) {
    const card = before.videos.find((v) => v.packageId === p.id);
    if (!p.project || before.forgotten.includes(p.id) || !mayCapture(p, card)) continue;
    if (p.id !== fresh && card?.script.length) continue;
    const captured = await captureProject(workspace, p.project);
    if (captured) got.set(p.id, captured);
  }
  return changeMemory(workspace, (m) => {
    syncPackages(m, packages);
    for (const [id, captured] of got) {
      const card = m.videos.find((v) => v.packageId === id);
      if (card) applyCapture(card, captured);
    }
    return structuredClone(m);
  });
}

// The user's own saves, in the publish dialog, make the card too.
const captures = new Map<string, Promise<Memory>>();
onPackageSaved((workspace, p) => {
  const job = syncChannel(workspace, p.id);
  captures.set(p.id, job);
  job.catch(() => undefined).finally(() => captures.get(p.id) === job && captures.delete(p.id));
});

/** Waits for the cards that saves started and nobody is waiting for. */
export async function capturesDone(): Promise<void> {
  while (captures.size) await Promise.allSettled(captures.values());
}

/** What a card still needs from the agent to be of use later. */
export function missingIn(card: VideoCard): string[] {
  const missing = (["idea", "subject", "topic", "hook", "structure"] as const).filter((k) => !card[k].trim()) as string[];
  if (!card.script.length) missing.push("script");
  else if (card.script.some((l) => !l.part)) missing.push("parts (one name per script line)");
  if (!card.cast) missing.push("cast");
  if (!card.places) missing.push("places");
  return missing;
}

/** The publish tools, with `publish_save` also writing the video's card. Saving the package never
 *  fails because of it. */
export function rememberingPublishTools(tools: VideoToolDef[]): VideoToolDef[] {
  return tools.map((def) => {
    if (def.name !== "publish_save") return def;
    return {
      ...def,
      run: async (input, ctx) => {
        const out = await def.run(input, ctx);
        const id = typeof input.id === "string" ? input.id : /^Saved (\S+)/.exec(out.text)?.[1];
        const capture = id ? captures.get(id) : undefined;
        const note = await (capture ?? syncChannel(workspaceFor(ctx), id)).then(
          (m) => {
            const card = m.videos.find((v) => v.packageId === id);
            const missing = card ? missingIn(card) : [];
            return card && `Channel memory: card ${card.id}${missing.length ? `. It lacks ${missing.join(", ")}: fill them with channel_save` : " is complete"}.`;
          },
          (e: unknown) => `Channel memory: not saved (${e instanceof Error ? e.message : String(e)}).`,
        );
        return note ? { ...out, text: `${out.text}\n${note}` } : out;
      },
    };
  });
}
