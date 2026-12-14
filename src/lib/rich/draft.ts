import { isObj, readObject, text } from "./json";

export interface DraftVersion {
  label?: string;
  subject?: string;
  text: string;
}

export interface Draft {
  email: boolean;
  to?: string;
  versions: DraftVersion[];
}

/** A ```draft block: an email or a message, in one or several versions. */
export function parseDraft(source: string): Draft | null {
  const raw = readObject(source);
  if (!raw) return null;
  const list = Array.isArray(raw.versions) ? raw.versions : [raw];
  const versions = list.flatMap((v): DraftVersion[] => {
    if (!isObj(v)) return [];
    const body = typeof v.text === "string" ? v.text.trim() : "";
    return body ? [{ label: text(v.label), subject: text(v.subject) ?? text(raw.subject), text: body }] : [];
  });
  if (!versions.length) return null;
  return { email: raw.kind === "email" || versions.some((v) => v.subject), to: text(raw.to), versions: versions.slice(0, 4) };
}

/** What opens the user's mail app with the draft written. Windows cuts a longer address. */
export function mailtoUrl(to: string | undefined, subject: string | undefined, body: string): string | null {
  const address = to && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(to) ? encodeURIComponent(to).replace("%40", "@") : "";
  const params = [subject && `subject=${encodeURIComponent(subject)}`, `body=${encodeURIComponent(body.replace(/\r?\n/g, "\r\n"))}`].filter(Boolean);
  const url = `mailto:${address}?${params.join("&")}`;
  return url.length <= 2000 ? url : null;
}
