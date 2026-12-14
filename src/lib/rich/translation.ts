import { readObject, text } from "./json";

export interface Translation {
  from?: string;
  to?: string;
  /** The language of the translation, as a code ("ja", "pt-BR"): for its voice. */
  lang?: string;
  source: string;
  text: string;
  pronunciation?: string;
}

/** A ```translation block: a text and what it says in another language. */
export function parseTranslation(source: string): Translation | null {
  const raw = readObject(source);
  const [original, translated] = [text(raw?.source), text(raw?.text) ?? text(raw?.translation)];
  if (!raw || !original || !translated) return null;
  const lang = text(raw.lang);
  return { from: text(raw.from), to: text(raw.to), lang: lang && /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/i.test(lang) ? lang : undefined, source: original, text: translated, pronunciation: text(raw.pronunciation) };
}
