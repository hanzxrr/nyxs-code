import { getTranslations } from "@/lib/i18n";
import { loadLibrary, musicPreviewUrl, playPreview, stopPreview } from "@/components/video/library/soundActions";
import { VideoToolError } from "./agentEdits";
import { MOTION_PRESETS } from "./motionPresets";
import { MUSIC_MOODS, MUSIC_PREVIEW_SECS, SFX_GROUPS, SFX_LOOPS, isMusicMood, isSfxKind } from "./soundPresets";
import { TEXT_TEMPLATES } from "./textPresets";
import { COLOR_STYLES, STYLE_EFFECTS } from "./colorPresets";
import { TRANSITION_CATEGORIES, TRANSITION_PRESETS } from "./transitionPresets";

// The agent's view of the editor's media bin libraries: everything the Sounds, Motion,
// Transitions, Text and Color tabs offer, listed and searched by id or name, and a sound played for the
// user as hovering its row does. Each entry says which tool puts it in the video.

export const LIBRARY_SECTIONS = ["sounds", "music", "motion", "transitions", "text", "color"] as const;
type Section = (typeof LIBRARY_SECTIONS)[number];

const MOTION_NOTES: Record<(typeof MOTION_PRESETS)[number], string> = {
  "push-in": "scale ×1.08 over the clip",
  "pull-out": "scale ×1.08 → 1",
  "pan-right": "4 % of the frame, enlarged ×1.12",
  "pan-left": "4 % of the frame, enlarged ×1.12",
  "tilt-up": "4 % of the frame, enlarged ×1.12",
  "ken-burns": "scale ×1.15 with a slight drift",
  shake: "2 s from frame, fixed pattern",
  "punch-zoom": "×1.25 in 4 frames at frame",
};

/** The libraries as text, filtered by section and by a query on ids and names (English and the user's language). */
export async function libraryListing(input: { section?: unknown; query?: unknown; category?: unknown }, userLang: string): Promise<string> {
  const section = input.section === undefined ? null : String(input.section);
  if (section !== null && !(LIBRARY_SECTIONS as readonly string[]).includes(section)) {
    throw new VideoToolError(`section must be one of ${LIBRARY_SECTIONS.join(", ")}, got ${JSON.stringify(input.section)}.`);
  }
  const en = getTranslations("en-US");
  const mine = getTranslations(userLang);
  const q = typeof input.query === "string" ? input.query.trim().toLowerCase() : "";
  const hit = (...names: string[]) => !q || names.some((n) => n.toLowerCase().includes(q));
  const want = (s: Section) => section === null || section === s;
  const category = typeof input.category === "string" && input.category ? input.category : null;
  const out: string[] = [];

  if (want("sounds")) {
    let recorded: Set<string> | null = null;
    try {
      recorded = new Set((await loadLibrary()).first.keys());
    } catch {
      recorded = null;
    }
    const lines: string[] = [];
    for (const g of SFX_GROUPS) {
      const kinds = g.kinds.filter((k) => hit(k, k.replace(/_/g, " "), en.videoLibrary.kinds[k], mine.videoLibrary.kinds[k], en.videoLibrary.groups[g.id]));
      if (!kinds.length) continue;
      const tag = (k: string) => `${k}${SFX_LOOPS.includes(k as never) ? " (loop)" : ""}${recorded && !recorded.has(k) ? " (not recorded yet: the first sfx call records it with the user's ElevenLabs key)" : ""}`;
      lines.push(`  ${en.videoLibrary.groups[g.id]}: ${kinds.map(tag).join(", ")}`);
    }
    if (lines.length) out.push(`Sound effects, put with sfx {kind, frame} (the Sounds tab's first take is seed 1):`, ...lines);
  }
  if (want("music")) {
    const moods = MUSIC_MOODS.filter((m) => hit(m, en.videoLibrary.moods[m], mine.videoLibrary.moods[m]));
    if (moods.length) out.push(`Music moods, composed with music {mood}: ${moods.join(", ")}.`);
  }
  if (want("motion")) {
    const presets = MOTION_PRESETS.filter((p) => hit(p, en.videoLibrary.motionPresets[p], mine.videoLibrary.motionPresets[p]));
    if (presets.length) out.push(`Camera moves, put with keyframe {action: "preset", preset}: ${presets.map((p) => `${p} (${MOTION_NOTES[p]})`).join(", ")}.`);
  }
  if (want("transitions")) {
    const lines: string[] = [];
    for (const c of TRANSITION_CATEGORIES) {
      if (category && category !== c) continue;
      const names = [en.videoLibrary.transitionCategories[c], mine.videoLibrary.transitionCategories[c], c];
      const cards = TRANSITION_PRESETS.filter((p) => p.category === c && hit(p.id, p.kind, en.videoLibrary.transitionCards[p.id], mine.videoLibrary.transitionCards[p.id], ...names));
      if (cards.length) lines.push(`  ${c} (${en.videoLibrary.transitionCategories[c]}): ${cards.map((p) => p.id).join(", ")}`);
    }
    if (lines.length) out.push(`Transitions, put with set_transition {clip_id, preset} (or kind and direction), by category:`, ...lines);
  }
  if (want("text")) {
    const templates = TEXT_TEMPLATES.filter((t) => hit(t, en.videoLibrary.textTemplates[t], mine.videoLibrary.textTemplates[t]));
    if (templates.length) out.push(`Text templates, put with add_clip {template, clip: {text}}: ${templates.join(", ")}.`);
  }
  if (want("color")) {
    const styles = COLOR_STYLES.filter((c) => hit(c, en.videoLibrary.colorStyles[c], mine.videoLibrary.colorStyles[c]));
    const what = (c: (typeof COLOR_STYLES)[number]) => STYLE_EFFECTS[c].map((e) => ("amount" in e ? `${e.kind} ${e.amount as number}` : e.kind)).join(", ") || "no colour effects";
    if (styles.length) out.push(`Colour styles, put with effect {action: "style", style}: ${styles.map((c) => `${c} (${what(c)})`).join(", ")}.`);
  }
  return out.length ? out.join("\n") : `Nothing in the libraries matches "${q}".`;
}

/** Plays a library sound for the user in the editor, as hovering its row in the Sounds tab does. */
export async function playLibrarySound(id: string): Promise<string> {
  const [type, name] = id.split(":");
  if (id === "stop") {
    stopPreview();
    return "Stopped.";
  }
  if (type === "sfx" && isSfxKind(name)) {
    const take = (await loadLibrary()).first.get(name);
    if (!take) throw new VideoToolError(`"${name}" isn't recorded yet: sfx records it the first time it's used.`);
    playPreview(`sfx:${name}`, take.url);
    return `Playing "${name}" (${take.secs.toFixed(1)} s) for the user.`;
  }
  if (type === "music" && isMusicMood(name)) {
    const url = musicPreviewUrl(name);
    if (!url) throw new VideoToolError("Open the project in the Video view first.");
    playPreview(`music:${name}`, await url, MUSIC_PREVIEW_SECS);
    return `Playing ${MUSIC_PREVIEW_SECS} s of "${name}" music for the user.`;
  }
  throw new VideoToolError(`play takes "sfx:<kind>", "music:<mood>" or "stop", got ${JSON.stringify(id)}.`);
}
