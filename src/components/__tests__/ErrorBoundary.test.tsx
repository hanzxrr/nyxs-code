// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { getTranslations, LANGUAGES, setLanguage } from "@/lib/i18n";
import { loaded } from "@/lib/i18nLocales";

function Broken(): never {
  throw new Error("boom");
}
const show = () => render(<ErrorBoundary><Broken /></ErrorBoundary>);

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the whole app's error screen", () => {
  it.each(LANGUAGES.map((l) => l.code))("is in the app's language: %s", async (code) => {
    await setLanguage(code);
    show();
    const t = getTranslations(code).errorScreen;
    expect(screen.getByRole("heading", { name: t.title })).toBeTruthy();
    expect(screen.getByText(t.description)).toBeTruthy();
    expect(screen.getByRole("button", { name: t.reload })).toBeTruthy();
    expect(screen.getByRole("button", { name: t.tryToContinue })).toBeTruthy();
    if (code !== "en-US") expect(t.title).not.toBe(getTranslations("en-US").errorScreen.title);
  });

  it("shows in English when the texts can't be read", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("no storage"); });
    show();
    expect(screen.getByRole("heading", { name: "Something broke in the UI" })).toBeTruthy();
  });

  it("shows in English what a language lacks", async () => {
    await setLanguage("es-ES");
    const kept = loaded["es-ES"]!;
    loaded["es-ES"] = { ...kept, errorScreen: undefined } as unknown as typeof kept;
    try {
      show();
      expect(screen.getByRole("button", { name: "Reload app" })).toBeTruthy();
    } finally {
      loaded["es-ES"] = kept;
    }
  });
});
