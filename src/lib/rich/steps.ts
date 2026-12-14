import { isObj, readObject, text } from "./json";

export interface GuideStep {
  title: string;
  /** Markdown. */
  text?: string;
  code?: string;
  lang?: string;
}

export interface Guide {
  title?: string;
  steps: GuideStep[];
}

/** A ```steps block: `{"title"?, "steps": [{"title", "text"?, "code"?, "lang"?}]}`. Null when it
 *  has no step to show. */
export function parseGuide(source: string): Guide | null {
  const raw = readObject(source);
  if (!raw || !Array.isArray(raw.steps)) return null;
  const steps = raw.steps.flatMap((s): GuideStep[] => {
    if (!isObj(s)) return [];
    const title = text(s.title);
    const body = text(s.text) ?? text(s.description);
    const code = typeof s.code === "string" && s.code.trim() ? s.code.replace(/^\n+|\s+$/g, "") : undefined;
    if (!title && !body && !code) return [];
    return [{ title: title ?? "", text: body, code, lang: code ? (text(s.lang) ?? "bash") : undefined }];
  });
  return steps.length ? { title: text(raw.title), steps } : null;
}
