import type { LangCode, Translations } from "../locales/types";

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

/** Every language in its own chunk, English too: the start loads only the one shown. Bundled
 *  together they were ~1.6 MB parsed on every start, and English alone 211 KB for those who
 *  don't use it. */
const LOADERS: Record<LangCode, () => Promise<{ default: Translations }>> = {
  "en-US": () => import("../locales/en-US"),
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

export const loaded: Partial<Record<LangCode, Translations>> = {};
const loading = new Map<LangCode, Promise<Translations>>();

export function isLangCode(code: string): code is LangCode {
  return Object.hasOwn(LOADERS, code);
}

/** Loads a language's texts. The app waits for the one it shows before it draws (main.tsx,
 *  quick.tsx), so `getTranslations` and `useTranslations` stay synchronous. A chunk that fails to
 *  load leaves the language in English, and the next call tries again. */
export function loadLanguage(code: LangCode): Promise<Translations> {
  const done = loaded[code];
  if (done) return Promise.resolve(done);
  let p = loading.get(code);
  if (!p) {
    p = LOADERS[code]()
      .then((m) => (loaded[code] = m.default))
      .catch((e) => {
        console.error(`Couldn't load the ${code} texts`, e);
        return code === DEFAULT_LANG ? NO_TEXTS : loadLanguage(DEFAULT_LANG);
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

let warned = false;

/** The texts to show for `code` right now: its own once loaded, else those of a language that
 *  is (English first). Before any has loaded, which the app's start doesn't let happen, empty
 *  texts rather than an error in whatever asked. */
export function translationsNow(code: LangCode): Translations {
  const found = loaded[code] ?? loaded[DEFAULT_LANG] ?? Object.values(loaded)[0];
  if (found) return found;
  if (!warned) {
    warned = true;
    console.warn(`Texts asked for before any language loaded (${code}): shown empty.`);
  }
  return NO_TEXTS;
}

/** Texts that are all empty, whatever is read of them or called: "" for a text, and the same
 *  stand-in for a group of them or a function that makes one. */
const NO_TEXTS: Translations = (() => {
  const empty: object = new Proxy(() => "", {
    get: (_, key) => (key === Symbol.toPrimitive ? () => "" : key === "toString" || key === "valueOf" ? () => "" : empty),
    apply: () => "",
  });
  return empty as Translations;
})();
