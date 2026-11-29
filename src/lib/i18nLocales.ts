import type { LangCode, Translations } from "../locales/types";
import enUS from "../locales/en-US";

// Apart from i18n.ts, which imports the IPC layer: the tests' setup loads every language through
// this module without pulling that in ahead of the mocks of each test file.

export const DEFAULT_LANG: LangCode = "en-US";

export const LANGUAGES: { code: LangCode; label: string }[] = [
  { code: "en-US", label: "English (United States)" },
  { code: "fr-FR", label: "Français (France)" },
  { code: "de-DE", label: "Deutsch (Deutschland)" },
  { code: "hi-IN", label: "हिन्दी (भारत)" },
  { code: "id-ID", label: "Indonesia (Indonesia)" },
  { code: "it-IT", label: "Italiano (Italia)" },
  { code: "ja-JP", label: "日本語 (日本)" },
  { code: "ko-KR", label: "한국어 (대한민국)" },
  { code: "pt-BR", label: "Português (Brasil)" },
  { code: "es-ES", label: "Español (España)" },
];

/** The other languages, each in its own chunk: bundled together they were ~1.6 MB parsed on
 *  every start for the one language shown. */
const LOADERS: Record<Exclude<LangCode, "en-US">, () => Promise<{ default: Translations }>> = {
  "fr-FR": () => import("../locales/fr-FR"),
  "de-DE": () => import("../locales/de-DE"),
  "hi-IN": () => import("../locales/hi-IN"),
  "id-ID": () => import("../locales/id-ID"),
  "it-IT": () => import("../locales/it-IT"),
  "ja-JP": () => import("../locales/ja-JP"),
  "ko-KR": () => import("../locales/ko-KR"),
  "pt-BR": () => import("../locales/pt-BR"),
  "es-ES": () => import("../locales/es-ES"),
};

export const loaded: Partial<Record<LangCode, Translations>> = { [DEFAULT_LANG]: enUS };
const loading = new Map<LangCode, Promise<Translations>>();

export function isLangCode(code: string): code is LangCode {
  return code === DEFAULT_LANG || Object.hasOwn(LOADERS, code);
}

/** Loads a language's texts. The app waits for the one it shows before it draws (main.tsx), so
 *  `getTranslations` and `useTranslations` stay synchronous. A chunk that fails to load leaves
 *  the language in English, and the next call tries again. */
export function loadLanguage(code: LangCode): Promise<Translations> {
  const done = loaded[code];
  if (done) return Promise.resolve(done);
  let p = loading.get(code);
  if (!p) {
    p = LOADERS[code as keyof typeof LOADERS]()
      .then((m) => (loaded[code] = m.default))
      .catch((e) => {
        console.error(`Couldn't load the ${code} texts`, e);
        return enUS;
      })
      .finally(() => loading.delete(code));
    loading.set(code, p);
  }
  return p;
}

/** Loads every language, for tests that read several. */
export async function loadAllLanguages(): Promise<void> {
  await Promise.all(LANGUAGES.map((l) => loadLanguage(l.code)));
}
