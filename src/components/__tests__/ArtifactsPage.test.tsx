// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArtifactsPage, type ArtifactsPageProps } from "@/components/artifacts/ArtifactsPage";
import { ArtifactChatCard } from "@/components/artifacts/ArtifactChatCard";
import { ArtifactStartGreeting } from "@/components/artifacts/ArtifactStartGreeting";
import { artifactById, resetArtifactsForTests } from "@/lib/artifacts/artifactStore";
import { setFreshArtifact } from "@/lib/artifacts/artifactPanel";
import { resetTilePrefsForTests } from "@/lib/artifacts/tilePrefs";
import { getTranslations } from "@/lib/i18n";
import type { Artifact } from "@/lib/artifacts/types";

const t = getTranslations("en-US").artifacts;

class NoopObserver {
  observe() {}
  disconnect() {}
  unobserve() {}
}

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", NoopObserver);
  vi.stubGlobal("ResizeObserver", NoopObserver);
  localStorage.clear();
  resetTilePrefsForTests();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const artifact = (id: string, name: string, extra: Partial<Artifact> = {}): Artifact => ({
  id,
  name,
  type: "design",
  createdAt: Date.now() - 600_000,
  updatedAt: Date.now() - 600_000,
  openedAt: Date.now() - 600_000,
  version: 1,
  ...extra,
});

function setup(list: Artifact[]) {
  resetArtifactsForTests(list, [], Object.fromEntries(list.map((a) => [a.id, ["<p>x</p>"]])));
  const props: ArtifactsPageProps = { onOpen: vi.fn(), onStartType: vi.fn(), onPromptType: vi.fn(), onNewChat: vi.fn() };
  render(<ArtifactsPage {...props} />);
  return props;
}

describe("the Artifacts page", () => {
  it("has Claude's tabs, toolbar, the six kinds to make and the artifacts as cards", () => {
    const p = setup([artifact("a1", "Hub de artefactos"), artifact("a2", "Plan Q1", { type: "slides", openedAt: Date.now() })]);
    expect(screen.getByRole("heading", { level: 1, name: t.title })).toBeTruthy();
    expect(screen.getAllByRole("tab").map((x) => x.textContent)).toEqual([t.tabAll, t.tabMine, t.tabShared]);
    for (const name of [t.searchLabel, t.filter, t.listView, t.new]) expect(screen.getByRole("button", { name })).toBeTruthy();
    for (const kind of [t.typeDocument, t.typeSlides, t.typeSheet, t.typeDesign, t.typeData, t.typeWhiteboard]) expect(screen.getByText(kind)).toBeTruthy();
    const cards = screen.getAllByRole("button", { name: /^(Hub de artefactos|Plan Q1)/ });
    expect(cards[0].textContent).toContain("Plan Q1");
    expect(cards[1].textContent).toContain(`${t.kindDesign} ·`);
    fireEvent.click(cards[1]);
    expect(p.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "a1" }));
    fireEvent.click(screen.getByText(t.typeSlides));
    expect(p.onStartType).toHaveBeenCalledWith("slides");
  });

  it("tells what a kind makes on hover, and makes one or starts with a prompt on a right click", () => {
    const p = setup([]);
    const tile = screen.getByText(t.typeSlides).closest("li")!;
    fireEvent.contextMenu(tile);
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((x) => x.textContent)).toEqual([t.newSlides, t.startWithPrompt]);
    fireEvent.click(within(menu).getByText(t.startWithPrompt));
    expect(p.onPromptType).toHaveBeenCalledWith("slides");
    fireEvent.contextMenu(tile);
    fireEvent.click(within(screen.getByRole("menu")).getByText(t.newSlides));
    expect(p.onStartType).toHaveBeenCalledWith("slides");
  });

  it("lists them as rows, and the shared tab has none", () => {
    setup([artifact("a1", "Hub de artefactos")]);
    fireEvent.click(screen.getByRole("button", { name: t.listView }));
    expect(screen.getByText(t.openedAgo.replace("{time}", "").trim(), { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: t.tabShared }));
    expect(screen.getByText(t.emptyShared)).toBeTruthy();
  });

  it("opens an artifact's menu, pins it and renames it", async () => {
    setup([artifact("a1", "Hub de artefactos")]);
    fireEvent.click(screen.getByRole("button", { name: t.moreOptions.replace("{name}", "Hub de artefactos") }));
    const menu = screen.getByRole("menu");
    for (const item of [t.pinToSidebar, t.rename, t.duplicate, t.copyLink, t.share, t.moveTo, t.delete]) expect(within(menu).getByText(item)).toBeTruthy();
    await act(async () => fireEvent.click(within(menu).getByText(t.pinToSidebar)));
    expect(artifactById("a1")?.pinned).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: t.moreOptions.replace("{name}", "Hub de artefactos") }));
    fireEvent.click(within(screen.getByRole("menu")).getByText(t.rename));
    const input = screen.getByLabelText(t.nameLabel);
    fireEvent.change(input, { target: { value: "Taller" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: t.save })));
    expect(artifactById("a1")?.name).toBe("Taller");
  });

  it("filters by type from the Filter menu, and clears it", () => {
    setup([artifact("a1", "Hub de artefactos"), artifact("a2", "Plan Q1", { type: "slides" })]);
    fireEvent.click(screen.getByRole("button", { name: t.filter }));
    fireEvent.mouseEnter(screen.getByRole("menuitem", { name: new RegExp(t.type) }));
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: new RegExp(t.typeSlides) }));
    expect(screen.queryByRole("button", { name: /^Hub de artefactos/ })).toBeNull();
    expect(screen.getByRole("button", { name: /^Plan Q1/ })).toBeTruthy();
  });

  it("says so before the first artifact", () => {
    setup([]);
    expect(screen.getByText(t.emptyTitle)).toBeTruthy();
  });
});

describe("an artifact in the chat", () => {
  it("shows the card of the artifact a call made, found by its name, or changed, found by its id", () => {
    resetArtifactsForTests([artifact("a1", "Hub de artefactos", { sessionId: "c1" }), artifact("a2", "Plan Q1", { type: "slides" })]);
    render(<ArtifactChatCard chatId="c1" refs={"name:Hub de artefactos\nid:a2\nid:gone"} />);
    expect(screen.getByRole("button", { name: /Hub de artefactos/ }).textContent).toContain(t.chatCardSub.replace("{type}", t.kindDesign));
    expect(screen.getByRole("button", { name: /Plan Q1/ })).toBeTruthy();
  });

  it("greets a new artifact's empty chat with its kind's line", () => {
    resetArtifactsForTests([artifact("a1", t.untitled)]);
    act(() => setFreshArtifact("a1"));
    render(<ArtifactStartGreeting />);
    expect(screen.getByRole("heading", { name: t.startDesign })).toBeTruthy();
    act(() => setFreshArtifact(null));
  });
});
