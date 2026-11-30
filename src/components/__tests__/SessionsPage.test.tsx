// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionsPage, type SessionsPageProps } from "@/components/SessionsPage";
import type { SessionSummary } from "@/lib/sessionStorage";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").sessionsPage;
afterEach(cleanup);

const session = (id: string, title: string, minutesAgo: number, extra: Partial<SessionSummary> = {}): SessionSummary =>
  ({ id, title, createdAt: 0, modifiedAt: Date.now() - minutesAgo * 60_000, workspace: "C:/work/optimicer", ...extra }) as SessionSummary;

function setup() {
  const props: SessionsPageProps = {
    sessions: [session("a", "Fix the login", 5), session("b", "Music engine", 90)],
    archived: [session("z", "Old spike", 3000, { archivedAt: Date.now() })],
    onOpen: vi.fn(),
    onOpenArchived: vi.fn(),
    onNewSession: vi.fn(),
    onRename: vi.fn(),
    onFork: vi.fn(),
    onArchive: vi.fn(),
    onUnarchive: vi.fn(),
    onDelete: vi.fn(),
  };
  render(<SessionsPage {...props} />);
  return props;
}

describe("the Sessions page", () => {
  it("lists the active sessions, newest first, with their project, and the archived ones in their tab", () => {
    const p = setup();
    const rows = screen.getAllByRole("listitem").map((r) => r.textContent ?? "");
    expect(rows[0]).toContain("Fix the login");
    expect(rows[0]).toContain("optimicer");
    expect(rows[1]).toContain("Music engine");
    fireEvent.click(screen.getByRole("button", { name: /Fix the login/ }));
    expect(p.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
    fireEvent.click(screen.getByRole("tab", { name: t.archived }));
    expect(screen.getByText("Old spike")).toBeTruthy();
    expect(screen.queryByText("Fix the login")).toBeNull();
  });

  it("searches and starts a new session", () => {
    const p = setup();
    fireEvent.click(screen.getByRole("button", { name: t.search }));
    fireEvent.change(screen.getByPlaceholderText(t.search), { target: { value: "music" } });
    expect(screen.queryByText("Fix the login")).toBeNull();
    expect(screen.getByText("Music engine")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t.newSession) }));
    expect(p.onNewSession).toHaveBeenCalled();
  });

  it("runs a row's actions from its menu and their letters, and asks before deleting", () => {
    const p = setup();
    fireEvent.click(screen.getAllByRole("button", { name: t.options })[0]);
    fireEvent.keyDown(document, { key: "a" });
    expect(p.onArchive).toHaveBeenCalledWith("a");
    fireEvent.click(screen.getAllByRole("button", { name: t.options })[1]);
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(t.fork) }));
    expect(p.onFork).toHaveBeenCalledWith("b");
    fireEvent.click(screen.getAllByRole("button", { name: t.options })[0]);
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(t.delete) }));
    expect(p.onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t.delete }));
    expect(p.onDelete).toHaveBeenCalledWith("a");
  });

  it("unarchives from the Archived tab", () => {
    const p = setup();
    fireEvent.click(screen.getByRole("tab", { name: t.archived }));
    fireEvent.click(screen.getByRole("button", { name: t.options }));
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(t.unarchive) }));
    expect(p.onUnarchive).toHaveBeenCalledWith(expect.objectContaining({ id: "z" }));
  });
});
