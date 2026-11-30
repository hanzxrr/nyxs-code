import type { ChangelogEntry } from "@/lib/changelog";

/** A version's lists in one language (synced from the website by scripts/sync-changelog-i18n.mjs). */
export type ChangelogLists = Pick<ChangelogEntry, "added" | "improved" | "fixed">;
export type ChangelogTranslation = Record<string, ChangelogLists>;

// One file per language, loaded only when What's new opens in it (they're 100–200 KB each).
const FILES = import.meta.glob("./changelogI18n/*.json", { import: "default" }) as Record<string, () => Promise<ChangelogTranslation>>;
const cache = new Map<string, Promise<ChangelogTranslation>>();

/** The changelog's translation into `lang`, or none for English or a language without one. */
export function loadChangelogTranslation(lang: string): Promise<ChangelogTranslation | null> {
  const load = FILES[`./changelogI18n/${lang}.json`];
  if (!load) return Promise.resolve(null);
  let p = cache.get(lang);
  if (!p) {
    p = load().catch((e) => {
      cache.delete(lang);
      throw e;
    });
    cache.set(lang, p);
  }
  return p.catch(() => null);
}

/** The entry in the translation's words. A list whose length differs from the English one (the
 *  English changed after it was translated, or it isn't translated yet) stays in English, as the
 *  website does: a translation is only trusted when it matches line for line. */
export function localizeEntry(entry: ChangelogEntry, translation: ChangelogTranslation | null): ChangelogEntry {
  const t = translation?.[entry.version];
  if (!t) return entry;
  const pick = (k: keyof ChangelogLists) => {
    const en = entry[k];
    const tr = t[k];
    return en && tr && tr.length === en.length ? tr : en;
  };
  return { ...entry, added: pick("added"), improved: pick("improved"), fixed: pick("fixed") };
}

/** The entry's date ("November 30, 2026") as the language writes dates, or as it is when it
 *  can't be read. */
export function formatChangelogDate(date: string, lang: string): string {
  const m = /^([A-Z][a-z]+) (\d{1,2}), (\d{4})$/.exec(date.trim());
  const month = m ? MONTHS.indexOf(m[1]) : -1;
  if (!m || month < 0) return date;
  try {
    return new Intl.DateTimeFormat(lang, { year: "numeric", month: "long", day: "numeric" }).format(new Date(Number(m[3]), month, Number(m[2])));
  } catch {
    return date;
  }
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
