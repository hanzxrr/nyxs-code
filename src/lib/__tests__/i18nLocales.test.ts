import { beforeEach, describe, expect, it, vi } from "vitest";

// The test setup loads every language; these start from a fresh module with none loaded.
beforeEach(() => {
  vi.resetModules();
  vi.doUnmock("@/locales/en-US");
  vi.doUnmock("@/locales/es-ES");
});

describe("the languages the app loads", () => {
  it("has none until one is asked for, and then only that one", async () => {
    const i18n = await import("@/lib/i18nLocales");
    expect(Object.keys(i18n.loaded)).toEqual([]);
    const es = await i18n.loadLanguage("es-ES");
    expect(Object.keys(i18n.loaded)).toEqual(["es-ES"]);
    // English isn't there: its texts are the Spanish ones until it is.
    expect(i18n.translationsNow("en-US")).toBe(es);
  });

  it("shows empty texts, not an error, if something asks before any has loaded", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { translationsNow } = await import("@/lib/i18nLocales");
    const t = translationsNow("es-ES");
    expect(`${t.recentsGroups.today}`).toBe("");
    expect(String(t.modals)).toBe("");
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("falls back to English when the language's texts don't load", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.doMock("@/locales/es-ES", () => {
      throw new Error("chunk failed to load");
    });
    const i18n = await import("@/lib/i18nLocales");
    const shown = await i18n.loadLanguage("es-ES");
    const en = await i18n.loadLanguage("en-US");
    expect(shown).toBe(en);
    expect(i18n.loaded["es-ES"]).toBeUndefined();
    error.mockRestore();
  });
});
