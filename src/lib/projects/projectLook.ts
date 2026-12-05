import { ICON_ALIASES, ICON_WORDS, PICKER_ICONS, PROJECT_COLOR_IDS, PROJECT_ICON_IDS, type ProjectColorId, type ProjectIconId } from "./projectIconCatalog";

export { PICKER_ICONS, PROJECT_COLOR_IDS, PROJECT_ICON_IDS, type ProjectColorId, type ProjectIconId };

/** Claude's nine project colours as mid tones that read on both themes: the glyph takes the
 *  colour, its square a tint of it. */
export const PROJECT_COLORS: Record<ProjectColorId, string> = {
  gray: "#8a8a86",
  red: "#e5484d",
  orange: "#e2793c",
  yellow: "#c99a1c",
  green: "#3e9b5f",
  aqua: "#13a394",
  blue: "#4a8fe4",
  violet: "#8e6bd8",
  magenta: "#d45d9a",
};

/** Ids an earlier build of this picker saved (lucide names, other colour names). */
const LEGACY_ICONS: Record<string, ProjectIconId> = {
  archive: "Projects", atom: "Atom", rocket: "Lightning", code: "Code", bug: "Bug", "book-open": "Book", briefcase: "Box",
  brush: "Brush", "chart-line": "ChartLine", cloud: "Cloud", cpu: "Computer", database: "Database", "flask-conical": "Beaker",
  "gamepad-2": "Shapes", globe: "Globe", heart: "Heart", lightbulb: "Lightbulb", music: "Microphone", palette: "Palette",
  puzzle: "Shapes", shield: "Lock", "shopping-cart": "CreditCard", sparkles: "Star", video: "Recording", wrench: "Wrench",
  zap: "Lightning", leaf: "Sun", camera: "Camera",
};
const LEGACY_COLORS: Record<string, ProjectColorId> = { amber: "yellow", teal: "aqua", purple: "violet", pink: "magenta" };

export const isProjectIcon = (v: unknown): v is ProjectIconId => typeof v === "string" && (PROJECT_ICON_IDS as readonly string[]).includes(v);
export const isProjectColor = (v: unknown): v is ProjectColorId => typeof v === "string" && (PROJECT_COLOR_IDS as readonly string[]).includes(v);

/** A saved icon or colour as it is now, or undefined (the default) when unknown. */
export const projectIconOf = (v: unknown): ProjectIconId | undefined => (isProjectIcon(v) ? v : typeof v === "string" ? LEGACY_ICONS[v] : undefined);
export const projectColorOf = (v: unknown): ProjectColorId | undefined => (isProjectColor(v) ? v : typeof v === "string" ? LEGACY_COLORS[v] : undefined);

/** A project's look with the defaults filled in: the tray, no colour (grey). */
export function projectLook(p: { icon?: string; color?: string }): { icon: ProjectIconId; color?: ProjectColorId } {
  const icon = projectIconOf(p.icon) ?? "Projects";
  return { icon: ICON_ALIASES[icon] ?? icon, color: projectColorOf(p.color) };
}

const WORD_TO_ICON = new Map<string, ProjectIconId>(
  (Object.entries(ICON_WORDS) as [ProjectIconId, readonly string[]][]).flatMap(([icon, words]) => words.map((w) => [w, icon] as const)),
);

/** A name's words: accents off, split on anything but letters and digits. */
const wordsOf = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter(Boolean);

/** A word and its singulars ("libraries" → "library", "boxes" → "box", "apis" → "api"). */
function forms(w: string): string[] {
  const out = [w];
  if (w.length > 4 && w.endsWith("ies")) out.push(`${w.slice(0, -3)}y`);
  if (w.length > 3 && w.endsWith("es")) out.push(w.slice(0, -2));
  if (w.length > 3 && w.endsWith("s")) out.push(w.slice(0, -1));
  return out;
}

/** FNV-1a: a stable number from a name. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Claude leaves these out of the icons a name falls back to: the default, the computers, and
 *  its newest icons. */
const NOT_FALLBACK = new Set<ProjectIconId>(["Projects", "Computer", "ComputerClassic", "Brush", "PaintBucket", "Broom", "Ruler", "Printer", "HandWave", "Window", "Accessibility", "Numbers", "PercentSign", "Bug"]);
const FALLBACK = PICKER_ICONS.filter((i) => !NOT_FALLBACK.has(i));
const NOT_YELLOW = PROJECT_COLOR_IDS.filter((c) => c !== "yellow");

/** The look Claude gives a project from its name as it is typed: the icon its last matching word
 *  names (else one by the name's hash), and a colour by the hash (yellow traded for another).
 *  Undefined for an empty name. */
export function projectAppearanceFromName(name: string): { icon: ProjectIconId; color: ProjectColorId } | undefined {
  const n = name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  if (!n) return undefined;
  let icon: ProjectIconId | undefined;
  for (const w of wordsOf(n).reverse()) {
    for (const f of forms(w)) {
      icon = WORD_TO_ICON.get(f);
      if (icon) break;
    }
    if (icon) break;
  }
  icon ??= FALLBACK[hash(n) % FALLBACK.length];
  const c = hash(`color:${n}`);
  const pick = PROJECT_COLOR_IDS[c % PROJECT_COLOR_IDS.length];
  const color = pick === "yellow" ? NOT_YELLOW[(c >>> 8) % NOT_YELLOW.length] : pick;
  return { icon: ICON_ALIASES[icon] ?? icon, color };
}

/** The icons a search finds by their words ("api" finds Code), after the ones its name matches. */
export function iconsForSearch(query: string): Set<ProjectIconId> {
  const out = new Set<ProjectIconId>();
  const q = query.trim().toLowerCase();
  if (!q) return out;
  const qForms = forms(q);
  for (const [word, icon] of WORD_TO_ICON) if (word.startsWith(q) || qForms.includes(word)) out.add(ICON_ALIASES[icon] ?? icon);
  return out;
}
