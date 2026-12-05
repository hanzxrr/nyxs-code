// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { getTranslations } from "@/lib/i18n";
import { projectMemory, projectMemoryFiles, readProjectMemoryFile, resetProjectsForTests, saveProject } from "@/lib/projects/projectStore";
import { resetProjectDirectoryForTests, setProjectDirectory } from "@/lib/projects/projectDirectory";
import { setProjectHost, type ProjectHost } from "@/lib/projects/projectHost";
import { PROJECT_MEMORY_MAX, type Project } from "@/lib/projects/types";

const ended = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/claudeCodeProcesses", () => ({ endClaudeCodeChat: (id: string) => ended.push(id) }));
vi.mock("@/lib/acpProcesses", () => ({ endAcpChat: () => undefined }));

import { ProjectSettingsDialog } from "../ProjectSettingsDialog";

const t = getTranslations("en-US").projects;
const ts = t.settingsDialog;
const tm = t.memory;

const project: Project = {
  id: "p-1", name: "Shop", createdAt: 1, repos: [], instructions: "Use pnpm.", defaults: { where: "local" }, coordinatorChatId: "coord", memoryPath: "",
};

let host: { abortTurn: ReturnType<typeof vi.fn>; setSessionModel: ReturnType<typeof vi.fn> };

async function open(section?: Parameters<typeof ProjectSettingsDialog>[0]["initialSection"]) {
  const onSave = vi.fn(async (p: Project) => saveProject(p));
  const onClose = vi.fn();
  render(<ProjectSettingsDialog project={project} models={[{ id: "m1", name: "Model one" }]} defaultModel="m1" onClose={onClose} onSave={onSave} initialSection={section} />);
  await act(async () => {});
  return { onSave, onClose };
}

const nav = () => within(screen.getByRole("navigation", { name: ts.sections }));
// The editor's way back reads "Memory", as the section beside it in the navigation.
const backButton = () => screen.getAllByRole("button", { name: tm.back }).find((b) => !b.closest("nav"))!;

beforeEach(() => {
  ended.length = 0;
  resetProjectsForTests([project], { "p-1": "- The API is in server/" });
  setProjectDirectory(
    [{
      project,
      threads: [{ id: "t1", projectId: "p-1", title: "Fix checkout", threadTitle: "Fix checkout", group: "working", updatedAt: 1, replies: 1, streaming: true, blocked: false }],
      coordinator: { streaming: false, blocked: false },
      dot: null,
    }],
    [],
  );
  host = { abortTurn: vi.fn(), setSessionModel: vi.fn(async () => {}) };
  setProjectHost({
    ...host,
    stopThread: async () => false,
    ensureLoaded: async () => true,
    sessionModel: () => ({ model: "m1", effort: "high" }),
    sessionUsage: (id: string) => (id === "coord" ? { input: 100, output: 0, cacheWrite: 0, cacheRead: 0 } : { input: 200, output: 100, cacheWrite: 0, cacheRead: 0 }),
  } as unknown as ProjectHost);
});

afterEach(() => {
  cleanup();
  setProjectHost(null);
  resetProjectDirectoryForTests();
});

describe("the project settings dialog", () => {
  it("moves between Claude's sections", async () => {
    await open();
    expect(screen.getByRole("heading", { name: ts.general })).toBeTruthy();
    expect(nav().getAllByRole("button").map((b) => b.textContent)).toEqual([ts.general, ts.memory, ts.environment, ts.usage, ts.advanced]);
    fireEvent.click(nav().getByRole("button", { name: ts.memory }));
    expect(screen.getByRole("heading", { name: ts.memory })).toBeTruthy();
    expect((screen.getByRole("textbox", { name: ts.instructionsTitle }) as HTMLTextAreaElement).value).toBe("Use pnpm.");
    expect(screen.getByText(tm.readByAll)).toBeTruthy();
    expect(screen.getByRole("button", { name: /MEMORY\.md/ }).textContent).toContain("23 / 16384");
    expect(screen.getByText(tm.noFiles)).toBeTruthy();
    expect(nav().getByRole("button", { name: ts.memory }).getAttribute("aria-current")).toBe("page");
  });

  it("creates a memory file, opens it and deletes it", async () => {
    await open("memory");
    fireEvent.click(screen.getByRole("button", { name: tm.newFile }));
    await act(async () => {});
    const path = screen.getByRole("textbox", { name: tm.path });
    fireEvent.change(path, { target: { value: "/../x.md" } });
    fireEvent.click(screen.getByRole("button", { name: tm.create }));
    expect(screen.getByText(tm.pathInvalid)).toBeTruthy();
    fireEvent.change(path, { target: { value: "/notes/deploys.md" } });
    fireEvent.click(screen.getByRole("button", { name: tm.create }));
    const editor = () => screen.getByRole("textbox", { name: tm.contents.replace("{name}", "/notes/deploys.md") }) as HTMLTextAreaElement;
    fireEvent.change(editor(), { target: { value: "Deploy with make ship" } });
    // Leaving with edits asks first.
    fireEvent.click(backButton());
    await act(async () => {});
    expect(screen.getByText(tm.unsavedTitle)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tm.keepEditing }));
    // The editor's own Save, before the dialog's.
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: t.save })[0]);
    });
    expect(await readProjectMemoryFile("p-1", "/notes/deploys.md")).toBe("Deploy with make ship");
    fireEvent.click(backButton());
    // Listed now, and it opens with its text.
    fireEvent.click(screen.getByRole("button", { name: /\/notes\/deploys\.md/ }));
    await act(async () => {});
    expect(editor().value).toBe("Deploy with make ship");
    fireEvent.click(screen.getByRole("button", { name: tm.delete }));
    await act(async () => {});
    const confirm = screen.getByRole("alertdialog");
    expect(within(confirm).getByText(tm.deleteConfirm.replace("{name}", "deploys.md"))).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(confirm).getByRole("button", { name: tm.delete }));
    });
    expect(projectMemoryFiles("p-1")).toEqual([]);
    expect(screen.getByText(tm.noFiles)).toBeTruthy();
  });

  it("won't save an index over its limit, and says why", async () => {
    const { onClose } = await open("memory");
    fireEvent.click(screen.getByRole("button", { name: /MEMORY\.md/ }));
    const editor = screen.getByRole("textbox", { name: tm.contents.replace("{name}", "MEMORY.md") }) as HTMLTextAreaElement;
    expect(editor.value).toBe("- The API is in server/");
    fireEvent.change(editor, { target: { value: "x".repeat(PROJECT_MEMORY_MAX + 1) } });
    expect(screen.getByText(`${PROJECT_MEMORY_MAX + 1} / ${PROJECT_MEMORY_MAX}`)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(tm.tooLong.replace("{max}", String(PROJECT_MEMORY_MAX)));
    const saveButtons = screen.getAllByRole("button", { name: t.save });
    await act(async () => {
      fireEvent.click(saveButtons[saveButtons.length - 1]);
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(projectMemory("p-1")).toBe("- The API is in server/");
    fireEvent.change(editor, { target: { value: "- Short" } });
    await act(async () => {
      fireEvent.click(saveButtons[0]);
    });
    expect(projectMemory("p-1")).toBe("- Short");
  });

  it("opens on the section it is asked for", async () => {
    await open("advanced");
    expect(screen.getByRole("heading", { name: ts.advanced })).toBeTruthy();
  });

  it("saves what was edited, and the coordinator's model on its session", async () => {
    const { onSave, onClose } = await open();
    fireEvent.change(screen.getByRole("textbox", { name: t.nameLabel }), { target: { value: "Store" } });
    fireEvent.change(screen.getByPlaceholderText(ts.goalPlaceholder), { target: { value: "Faster checkout" } });
    fireEvent.click(screen.getByRole("button", { name: `${ts.coordinator}: ${ts.effort}` }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: getTranslations("en-US").chatInput.effortMax }));
    fireEvent.click(nav().getByRole("button", { name: ts.memory }));
    fireEvent.change(screen.getByRole("textbox", { name: ts.instructionsTitle }), { target: { value: "Use npm." } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: t.save }));
    });
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: "Store", goal: "Faster checkout", instructions: "Use npm." }));
    expect(host.setSessionModel).toHaveBeenCalledWith("coord", "m1", "max");
    expect(onClose).toHaveBeenCalled();
  });

  it("pauses at once, stopping the project's turns", async () => {
    const { onSave, onClose } = await open("advanced");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: ts.pause }));
    });
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ paused: true }));
    expect(host.abortTurn.mock.calls.map((c) => c[0])).toEqual(["coord", "t1"]);
    expect(ended).toEqual(["coord", "t1"]);
    expect(onClose).not.toHaveBeenCalled();
    // The button turns into Resume, which takes the pause away.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: ts.resume }));
    });
    expect(onSave.mock.calls.at(-1)?.[0].paused).toBeUndefined();
  });

  it("shows each session's share of the project's tokens", async () => {
    await open("usage");
    expect(screen.getByText("400")).toBeTruthy();
    const rows = screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
    expect(rows).toEqual([
      ["Fix checkout", "300", "75%"],
      [ts.coordinator, "100", "25%"],
    ]);
  });
});
