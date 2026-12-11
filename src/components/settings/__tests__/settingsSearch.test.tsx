// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const { getTranslations } = await import("@/lib/i18n");
const { SETTINGS_SEARCH_INDEX, findFolded, searchOptions, searchSettings } = await import("../settingsSearchIndex");
const { SettingsSearch } = await import("../SettingsSearch");
const { findSettingRow } = await import("../revealSettingRow");
const { PaneGroup, PaneRow, PaneBadge } = await import("../settingsControls");
const { NAV } = await import("../settingsNav");

const LOCALES = ["en-US", "es-ES", "fr-FR", "de-DE", "it-IT", "pt-BR", "id-ID", "ja-JP", "ko-KR", "hi-IN"] as const;

afterEach(cleanup);

describe("the settings search index", () => {
  it("covers every page and has a title in every language", () => {
    const sections = new Set(SETTINGS_SEARCH_INDEX.map((e) => e.section));
    for (const id of NAV.flatMap((g) => g.items.map((i) => i.id))) expect(sections.has(id)).toBe(true);
    for (const lang of LOCALES) {
      const t = getTranslations(lang);
      for (const e of SETTINGS_SEARCH_INDEX) expect(e.label(t).trim().length).toBeGreaterThan(0);
    }
  });

  it("finds rows of several pages", () => {
    const t = getTranslations("en-US");
    const groups = searchSettings("theme", t);
    const sections = groups.map((g) => g.section);
    expect(sections).toContain("apariencia");
    expect(sections).toContain("code");
    expect(sections).toContain("escritorio");
    const appearance = groups.find((g) => g.section === "apariencia")!;
    expect(appearance.rows.map((r) => r.label.text)).toContain(t.settings.appearancePane.theme);
  });

  it("ignores case and accents, and marks the match in the original text", () => {
    const t = getTranslations("es-ES");
    const title = t.settings.notificationsPane.sound; // "Sonido"
    const accentless = searchSettings("NOTIFICACION", t);
    expect(accentless[0].section).toBe("notificaciones");
    expect(accentless[0].pageMatches).toBe(true);
    expect(searchSettings("sonido", t).some((g) => g.rows.some((r) => r.label.text === title))).toBe(true);
    expect(findFolded("Notificación de sesión", "sesion")).toEqual([16, 22]);
    expect(findFolded("Apariencia", "zz")).toBeUndefined();
  });

  it("finds a row by its description or an untranslated name, without marking it", () => {
    const t = getTranslations("en-US");
    const groups = searchSettings("worktree", t);
    const code = groups.find((g) => g.section === "code")!;
    const row = code.rows.find((r) => r.label.text === t.settings.codePane.worktreeLocation)!;
    expect(row).toBeTruthy();
  });

  it("returns nothing for an empty query or one nothing has", () => {
    const t = getTranslations("en-US");
    expect(searchSettings("   ", t)).toEqual([]);
    expect(searchSettings("zzqx", t)).toEqual([]);
  });

  it("folds a page with a single matching row into one choice", () => {
    const t = getTranslations("en-US");
    const options = searchOptions(searchSettings(t.settings.capabilitiesPane.inlineVisuals, t));
    const caps = options.filter((o) => o.section === "capacidades");
    expect(caps).toHaveLength(1);
    expect(caps[0]).toMatchObject({ kind: "row", single: true });
  });
});

describe("the settings search box", () => {
  const t = getTranslations("en-US");
  const box = () => screen.getByRole("combobox", { name: t.settings.searchSettingsLabel });

  it("lists the results under the box and opens the one picked with Enter", () => {
    const onPick = vi.fn();
    render(<SettingsSearch onPick={onPick} />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: t.settings.codePane.worktreeLocation } });
    expect(box().getAttribute("aria-expanded")).toBe("true");
    const options = screen.getAllByRole("option");
    expect(options.length).toBeGreaterThan(0);
    expect(options[0].getAttribute("aria-selected")).toBe("true");
    expect(box().getAttribute("aria-activedescendant")).toBe(options[0].id);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(onPick).toHaveBeenCalledWith("code", t.settings.codePane.worktreeLocation, undefined);
    expect((box() as HTMLInputElement).value).toBe("");
  });

  it("moves through the results with the arrow keys, wrapping at the ends", () => {
    const onPick = vi.fn();
    render(<SettingsSearch onPick={onPick} />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "theme" } });
    const options = screen.getAllByRole("option");
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    expect(screen.getAllByRole("option")[options.length - 1].getAttribute("aria-selected")).toBe("true");
    // A row under a page names its page for screen readers.
    const row = options.find((o) => o.getAttribute("aria-label")?.includes(t.settings.appearanceNav));
    expect(row).toBeTruthy();
  });

  it("says when nothing matches", () => {
    render(<SettingsSearch onPick={vi.fn()} />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "zzqx" } });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByRole("status").textContent).toBe(t.settings.noMatchingSettings);
  });

  it("clears the box with Escape without letting it close Settings, and lets it through when empty", () => {
    render(<SettingsSearch onPick={vi.fn()} />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: "theme" } });
    const first = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => { box().dispatchEvent(first); });
    expect(first.defaultPrevented).toBe(true);
    expect((box() as HTMLInputElement).value).toBe("");
    expect(box().getAttribute("aria-expanded")).toBe("false");
    const second = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => { box().dispatchEvent(second); });
    expect(second.defaultPrevented).toBe(false);
  });

  it("opens a page picked with the mouse", () => {
    const onPick = vi.fn();
    render(<SettingsSearch onPick={onPick} />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: t.settings.appearanceNav } });
    fireEvent.click(screen.getAllByRole("option")[0]);
    expect(onPick).toHaveBeenCalledWith("apariencia", undefined, undefined);
  });
});

describe("finding the row on its page", () => {
  it("finds a row by its title, also with a tag after it", () => {
    const { container } = render(
      <PaneGroup title="Tools">
        <PaneRow label="Theme" desc="Light or dark" />
        <PaneRow label={<>Auto memory<PaneBadge>Local only</PaneBadge></>} />
      </PaneGroup>,
    );
    const theme = findSettingRow(container, "Theme")!;
    expect(theme.hasAttribute("data-setting-row")).toBe(true);
    expect(theme.textContent).toContain("Light or dark");
    expect(findSettingRow(container, "Auto memory")!.textContent).toContain("Local only");
    expect(findSettingRow(container, "tools")!.querySelector("h3")?.textContent).toBe("Tools");
    expect(findSettingRow(container, "Nothing")).toBeNull();
  });

  it("falls back to a link with exactly the setting's name", () => {
    const { container } = render(<div><button type="button">Browse and add more plugins</button></div>);
    expect(findSettingRow(container, "browse and add more plugins")?.tagName).toBe("BUTTON");
    expect(findSettingRow(container, "Browse")).toBeNull();
  });
});
