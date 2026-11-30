import { describe, expect, it } from "vitest";
import { CHANGELOG } from "@/lib/changelog";
import { formatChangelogDate, loadChangelogTranslation, localizeEntry } from "@/lib/changelogTranslations";

const entry = { version: "1.0.0", date: "November 30, 2026", added: ["A thing"], fixed: ["A bug", "Another bug"] };

describe("localizeEntry", () => {
  it("uses a list translated line for line, and keeps the English of one that doesn't match", () => {
    const out = localizeEntry(entry, { "1.0.0": { added: ["Una cosa"], fixed: ["Un fallo"] } });
    expect(out.added).toEqual(["Una cosa"]);
    expect(out.fixed).toEqual(["A bug", "Another bug"]);
  });

  it("leaves a version without a translation in English", () => {
    expect(localizeEntry(entry, {})).toBe(entry);
    expect(localizeEntry(entry, null)).toBe(entry);
  });
});

describe("formatChangelogDate", () => {
  it("writes the date as the language does", () => {
    expect(formatChangelogDate("November 30, 2026", "es-ES")).toBe("30 de noviembre de 2026");
    expect(formatChangelogDate("November 30, 2026", "en-US")).toBe("November 30, 2026");
  });

  it("keeps a date it can't read", () => {
    expect(formatChangelogDate("Late 2026", "es-ES")).toBe("Late 2026");
  });
});

describe("loadChangelogTranslation", () => {
  it("has a file for each translated language and none for English", async () => {
    expect(await loadChangelogTranslation("en-US")).toBeNull();
    const es = await loadChangelogTranslation("es-ES");
    expect(es?.[CHANGELOG[CHANGELOG.length - 1].version]).toBeTruthy();
  });

  it("can read every entry's date", () => {
    for (const e of CHANGELOG) expect(formatChangelogDate(e.date, "es-ES")).not.toBe(e.date);
  });
});
