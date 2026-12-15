import { useEffect, useState, useSyncExternalStore } from "react";
import type { LangCode, Translations } from "../locales/types";
import { DEFAULT_LANG, isLangCode, loadLanguage, translationsNow } from "./i18nLocales";
import { describeError } from "./ipc";
import { LocalizedError } from "./localizedError";

// Re-exported from the single source so UI code never reaches into the locales folder.
export type { LangCode, Translations } from "../locales/types";
export { DEFAULT_LANG, LANGUAGES, loadLanguage, loadAllLanguages } from "./i18nLocales";

export const LANG_KEY = "nyxs.language.v1";
export const LANG_EVENT = "nyxs:language-changed";

/** The language's texts, or a loaded language's while they haven't loaded (see translationsNow). */
export function getTranslations(code: string): Translations {
  return translationsNow(isLangCode(code) ? code : DEFAULT_LANG);
}

/** `describeError` in the language the app is showing right now, for code outside React. */
export function localizedError(e: unknown): string {
  const t = getTranslations(getLanguage());
  return e instanceof LocalizedError ? e.text(t) : describeError(e, t);
}

export function getLanguage(): LangCode {
  // Outside a page (node tests, headless helpers) there is no storage: the default applies.
  const code = typeof localStorage === "undefined" ? null : localStorage.getItem(LANG_KEY);
  return code && isLangCode(code) ? code : DEFAULT_LANG;
}

/** Switches the app's language. The app changes once its texts have loaded. */
export async function setLanguage(code: LangCode): Promise<void> {
  localStorage.setItem(LANG_KEY, code);
  await loadLanguage(code);
  window.dispatchEvent(new CustomEvent(LANG_EVENT));
}

function subscribeLanguage(onChange: () => void): () => void {
  window.addEventListener(LANG_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(LANG_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The language the user picked (none: the system's), for dates and numbers in a render. */
export function useLanguageSetting(): string | undefined {
  return useSyncExternalStore(subscribeLanguage, () => (typeof localStorage === "undefined" ? null : localStorage.getItem(LANG_KEY)) || undefined, () => undefined);
}

export function useTranslations(): Translations {
  const [code, setCode] = useState<LangCode>(getLanguage);
  useEffect(() => {
    const sync = () => setCode(getLanguage());
    // Another window changed it: shown once its texts are here.
    const fromStorage = () => void loadLanguage(getLanguage()).then(sync);
    window.addEventListener(LANG_EVENT, sync);
    window.addEventListener("storage", fromStorage);
    return () => {
      window.removeEventListener(LANG_EVENT, sync);
      window.removeEventListener("storage", fromStorage);
    };
  }, []);
  return getTranslations(code);
}
