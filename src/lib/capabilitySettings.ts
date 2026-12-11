import { getMergedSnapshot, settingsSnapshotFor } from "@/lib/settingsRuntime";

/** Settings › Capabilities, kept in settings.json under `capabilities`. */
export interface CapabilitySettings {
  /** The agent can open artifacts (pages, documents, designs) beside the chat. */
  artifacts?: boolean;
  /** The agent can draw charts, diagrams and mockups right in the chat (`preview` blocks). */
  inlineVisuals?: boolean;
}

const capsOf = (ws: string | null | undefined): CapabilitySettings =>
  ((settingsSnapshotFor(ws).merged as { capabilities?: CapabilitySettings }).capabilities ?? {}) as CapabilitySettings;

/** Whether the agents of `ws` get artifacts. On unless turned off. */
export const artifactsEnabled = (ws: string | null | undefined): boolean => capsOf(ws).artifacts ?? true;

/** Whether the agents of `ws` are told to draw visuals in the chat. On unless turned off. */
export const inlineVisualsEnabled = (ws: string | null | undefined): boolean => capsOf(ws).inlineVisuals ?? true;

export type VoiceSpeed = "slow" | "normal" | "fast";

/** Settings › Capabilities › Voice (the voice call), kept in settings.json under `voice`. */
export interface VoiceSettings {
  /** The spoken language's code ("es", "en-GB"); unset, the one matching the app's language. */
  language?: string;
  /** The voice's id ("buttery", "es-suave"); each spoken language has its own voices. */
  style?: string;
  speed?: VoiceSpeed;
}

/** The read-aloud service's speed for each choice. */
export const VOICE_SPEEDS: Record<VoiceSpeed, number> = { slow: 0.8, normal: 1, fast: 1.2 };

export interface VoiceOption {
  id: string;
  name: string;
  /** A short recording of the voice, played to choose it. */
  preview: string;
}

const sample = (id: string, version: number) => `https://assets.claude.ai/voice/selection/${id}-v${version}.mp3`;
const voices = (list: [string, string, number][]): VoiceOption[] => list.map(([id, name, v]) => ({ id, name, preview: sample(id, v) }));
const ENGLISH = voices([["buttery", "Buttery", 8], ["airy", "Airy", 8], ["mellow", "Mellow", 8], ["glassy", "Glassy", 8], ["rounded", "Rounded", 8]]);

/** The spoken languages the voice services offer, each with its own voices (the first is its
 *  default), in the order they are listed. */
export const VOICE_CATALOG: { code: string; voices: VoiceOption[] }[] = [
  { code: "en", voices: ENGLISH },
  { code: "en-IN", voices: ENGLISH },
  { code: "en-GB", voices: ENGLISH },
  { code: "zh-CN", voices: voices([["zh-CN-rouhe", "柔和", 6], ["zh-CN-mingkuai", "明快", 5]]) },
  { code: "yue", voices: voices([["yue-seonhau", "醇厚", 8], ["yue-mingloeng", "明亮", 7]]) },
  { code: "fr", voices: voices([["fr-douce", "Douce", 6], ["fr-claire", "Claire", 5]]) },
  { code: "fr-CA", voices: voices([["fr-CA-douce", "Douce", 6], ["fr-CA-claire", "Claire", 5]]) },
  { code: "de", voices: voices([["de-hell", "Hell", 5], ["de-sanft", "Sanft", 6]]) },
  { code: "de-AT", voices: voices([["de-AT-hell", "Hell", 5], ["de-AT-sanft", "Sanft", 6]]) },
  { code: "hi", voices: voices([["hi-shant", "शांत", 6], ["hi-ujjwal", "उज्ज्वल", 5]]) },
  { code: "id", voices: voices([["id-lembut", "Lembut", 6], ["id-ringan", "Ringan", 5]]) },
  { code: "it", voices: voices([["it-dolce", "Dolce", 6], ["it-chiara", "Chiara", 2]]) },
  { code: "ja", voices: voices([["ja-maroyaka", "まろやか", 6], ["ja-akarui", "明るい", 5]]) },
  { code: "ko", voices: voices([["ko-balgeun", "밝은", 5], ["ko-chabunhan", "차분한", 6]]) },
  { code: "pt", voices: voices([["pt-BR-clara", "Clara", 5], ["pt-BR-suave", "Suave", 6]]) },
  { code: "pt-BR", voices: voices([["pt-BR-clara", "Clara", 5], ["pt-BR-suave", "Suave", 6]]) },
  { code: "pt-PT", voices: voices([["pt-PT-clara", "Clara", 6], ["pt-PT-suave", "Suave", 7]]) },
  { code: "ru", voices: voices([["ru-zvonkiy", "Звонкий", 5], ["ru-myagkiy", "Мягкий", 6]]) },
  { code: "es", voices: voices([["es-suave", "Suave", 6], ["es-clara", "Clara", 5]]) },
  { code: "es-419", voices: voices([["es-419-clara", "Clara", 5], ["es-419-suave", "Suave", 6]]) },
  { code: "tr", voices: voices([["tr-yumusak", "Yumuşak", 6], ["tr-parlak", "Parlak", 5]]) },
  { code: "uk", voices: voices([["uk-yaskravyi", "Яскравий", 5], ["uk-lahidnyi", "Лагідний", 7]]) },
];

const base = (code: string) => code.trim().replace(/_/g, "-").split("-")[0].toLowerCase();

/** The catalog's language for a code: the same code, else one of the same language ("es-MX" → "es"),
 *  else English. */
export function voiceLanguageFor(code: string): (typeof VOICE_CATALOG)[number] {
  const exact = VOICE_CATALOG.find((l) => l.code.toLowerCase() === code.toLowerCase());
  return exact ?? VOICE_CATALOG.find((l) => base(l.code) === base(code)) ?? VOICE_CATALOG[0];
}

/** The voice call's language, voice and speed: what Settings say, else the app's language and
 *  that language's first voice. */
export function resolveVoice(v: VoiceSettings, appLanguage: string): { language: string; voice: VoiceOption; speed: VoiceSpeed; voices: VoiceOption[] } {
  const lang = voiceLanguageFor(typeof v.language === "string" && v.language ? v.language : appLanguage);
  const voice = lang.voices.find((x) => x.id === v.style) ?? lang.voices[0];
  return { language: lang.code, voice, voices: lang.voices, speed: v.speed === "slow" || v.speed === "fast" ? v.speed : "normal" };
}

/** {@link resolveVoice} with the user's settings. */
export function voiceSettings(appLanguage: string): ReturnType<typeof resolveVoice> {
  return resolveVoice(((getMergedSnapshot() as { voice?: VoiceSettings }).voice ?? {}) as VoiceSettings, appLanguage);
}
