// @vitest-environment jsdom
// The Changes view while the agent goes on editing: comments and unfolded lines after a refresh.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { diffLines, patchHunks } from "@/lib/lineDiff";
import { VISUAL_PROMPT_EVENT } from "@/lib/visualBridge";
import { clearDiffComments, diffComments } from "@/lib/diffComments";

const WS = "C:/p";
/** A repo drawn from texts: each file at the branch's start, at HEAD and on disk. */
const repo = vi.hoisted(() => ({ main: {} as Record<string, string>, head: {} as Record<string, string>, disk: {} as Record<string, string>, renames: {} as Record<string, string>, readFails: false }));

const changed = (base: Record<string, string>) =>
  [...new Set([...Object.keys(base), ...Object.keys(repo.disk)])]
    .filter((p) => !Object.values(repo.renames).includes(p) || p in repo.disk)
    .map((path) => {
      const from = repo.renames[path];
      return { path, from, changes: diffLines(base[from ?? path] ?? "", repo.disk[path] ?? "") };
    })
    .filter((f) => f.from || f.changes.some((c) => c.type !== "context"));

function fakeGit(args: string[]): string {
  if (args.includes("rev-parse")) return "main\n";
  if (args.includes("symbolic-ref")) return "origin/main\n";
  if (args.includes("merge-base")) return "start\n";
  if (!args.includes("diff")) return "";
  const files = changed(args.includes("start") ? repo.main : repo.head);
  if (args.includes("--numstat")) {
    const count = (f: (typeof files)[number], type: string) => f.changes.filter((c) => c.type === type).reduce((n, c) => n + c.lines.length, 0);
    return files.map((f) => `${count(f, "add")}\t${count(f, "del")}\t${f.from ? `${f.from} => ${f.path}` : f.path}\n`).join("");
  }
  return files
    .map((f) => `diff --git a/${f.from ?? f.path} b/${f.path}\n${patchHunks(f.changes, 3)
      .map((h) => {
        const old = h.lines.filter((l) => l[0] !== "+" && l[0] !== "\\").length;
        const now = h.lines.filter((l) => l[0] !== "-" && l[0] !== "\\").length;
        return `@@ -${old ? h.oldStart : h.oldStart - 1},${old} +${now ? h.newStart : h.newStart - 1},${now} @@\n${h.lines.join("\n")}\n`;
      })
      .join("")}`)
    .join("");
}

vi.mock("@/lib/gitErrors", async (real) => ({
  ...(await real<typeof import("@/lib/gitErrors")>()),
  runGit: async (_cwd: string, args: string[]) => ({ stdout: fakeGit(args), stderr: "", code: 0, timed_out: false }),
}));
vi.mock("@/lib/ipc", async (real) => ({
  ...(await real<typeof import("@/lib/ipc")>()),
  invoke: async (cmd: string, args: { args: string[]; path: string }) => {
    if (cmd === "agent_git_patch") return fakeGit(args.args);
    if (cmd === "agent_git_list") return { text: fakeGit(args.args), cut: false };
    if (cmd !== "agent_read_text") return null;
    if (repo.readFails) throw new Error("no connection");
    return repo.disk[args.path.replace(/\\/g, "/").replace(`${WS}/`, "")] ?? null;
  },
}));
vi.mock("@/lib/fsWatch", async (real) => ({
  ...(await real<typeof import("@/lib/fsWatch")>()),
  subscribeSourceChange: () => () => {},
  subscribeGitChange: () => () => {},
}));
// Every file's lines are drawn, as if they were all in view.
vi.stubGlobal("IntersectionObserver", class {
  cb: (e: { isIntersecting: boolean }[]) => void;
  constructor(cb: (e: { isIntersecting: boolean }[]) => void) { this.cb = cb; }
  observe() { this.cb([{ isIntersecting: true }]); }
  disconnect() {}
});

const { DiffPanel } = await import("@/components/DiffPanel");
const { lastLoaded } = await import("../load");

const lines = (n: number, tag = "line") => Array.from({ length: n }, (_, i) => `${tag} ${i + 1}`);
const changedAt = (l: string[], line: number, to: string) => l.map((x, i) => (i === line - 1 ? to : x));
const insertedAt = (l: string[], line: number, what: string) => [...l.slice(0, line - 1), what, ...l.slice(line - 1)];
const text = (l: string[]) => `${l.join("\n")}\n`;
/** The drawn line with this text. */
const row = (code: string) => {
  const el = [...document.querySelectorAll<HTMLElement>(".group\\/line")].find((r) => r.lastElementChild?.textContent === code);
  if (!el) throw new Error(`No line "${code}" in:\n${document.body.textContent}`);
  return el;
};
const numberOf = (code: string) => [...row(code).children].map((c) => c.textContent).find((t) => /^\d+$/.test(t ?? ""));
/** What is right under a drawn line until the next one. */
const under = (code: string) => row(code).nextElementSibling;

const sent: string[] = [];
const onSend = (e: Event) => sent.push((e as CustomEvent<string>).detail);
const refresh = async () => {
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await new Promise((r) => setTimeout(r, 30));
  });
};
const open = async () => {
  render(<DiffPanel workspace={WS} />);
  await waitFor(() => expect(document.querySelector(".group\\/line")).toBeTruthy());
};
const write = (code: string, comment: string) => {
  fireEvent.click(row(code).querySelector("button")!);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: comment } });
};
const comment = async (code: string, body: string) => {
  write(code, body);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    await new Promise((r) => setTimeout(r, 10));
  });
};
const send = async () => {
  fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
  await waitFor(() => expect(sent).toHaveLength(1));
  return sent[0].split("\n\n").slice(1).join("\n\n");
};

beforeEach(() => {
  localStorage.setItem("optimicer.diffMode.v1", JSON.stringify({ "c:/p": "uncommitted" }));
  localStorage.setItem("nyxs.language.v1", "en-US");
  Object.assign(repo, { main: {}, head: {}, disk: {}, renames: {}, readFails: false });
  sent.length = 0;
  window.addEventListener(VISUAL_PROMPT_EVENT, onSend);
  const base = lines(40);
  repo.main["a.ts"] = repo.head["a.ts"] = text(base);
  repo.disk["a.ts"] = text(changedAt(base, 20, "changed 20"));
});
afterEach(() => {
  cleanup();
  clearDiffComments(WS);
  lastLoaded.clear();
  window.removeEventListener(VISUAL_PROMPT_EVENT, onSend);
});

describe("a comment after the diff is refreshed", () => {
  it("follows its line when the code above grows or shrinks", async () => {
    await open();
    await comment("changed 20", "Why?");
    repo.disk["a.ts"] = text(["one", "two", ...changedAt(lines(40), 20, "changed 20")]);
    await refresh();
    expect(numberOf("changed 20")).toBe("22");
    expect(under("changed 20")?.textContent).toContain("Why?");
    repo.disk["a.ts"] = text(changedAt(lines(40), 20, "changed 20").slice(5));
    await refresh();
    expect(under("changed 20")?.textContent).toContain("Why?");
    expect(await send()).toBe("`a.ts:15`\n> changed 20\nWhy?");
  });

  it("is sent with where its line is now, also before the view catches up", async () => {
    await open();
    await comment("changed 20", "Why?");
    repo.disk["a.ts"] = text(["new first", ...changedAt(lines(40), 20, "changed 20")]);
    expect(await send()).toBe("`a.ts:21`\n> changed 20\nWhy?");
  });

  it.each([
    ["edited", changedAt(lines(40), 20, "something else")],
    ["deleted", lines(40).filter((l) => l !== "line 20")],
  ])("stays in sight without a line when its line was %s", async (_how, now) => {
    await open();
    await comment("changed 20", "Why?");
    repo.disk["a.ts"] = text(now);
    await refresh();
    expect(screen.getByText("Why?")).toBeTruthy();
    expect(under("line 21")?.textContent ?? "").not.toContain("Why?");
    expect(await send()).toBe("`a.ts`\n> changed 20\nWhy?");
  });

  it("finds its line again when the edit is undone", async () => {
    await open();
    await comment("changed 20", "Why?");
    const before = repo.disk["a.ts"];
    repo.disk["a.ts"] = text(changedAt(lines(40), 19, "near"));
    await refresh();
    repo.disk["a.ts"] = before;
    await refresh();
    expect(await send()).toBe("`a.ts:20`\n> changed 20\nWhy?");
  });

  it("keeps to its own closing brace among equal ones", async () => {
    const fn = (name: string) => [`function ${name}() {`, `  work("${name}");`, "}", ""];
    repo.head["a.ts"] = repo.main["a.ts"] = text([...fn("a"), ...fn("z")]);
    repo.disk["a.ts"] = text([...fn("a"), ...fn("b"), ...fn("z")]);
    await open();
    const braces = [...document.querySelectorAll<HTMLElement>(".group\\/line")].filter((r) => r.lastElementChild?.textContent === "}");
    // b's: the one on line 7, whichever of the equal ones git calls added.
    const mine = braces.find((r) => [...r.children].some((c) => c.textContent === "7"))!;
    fireEvent.click(mine.querySelector("button")!);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "b's" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Comment" }));
      await new Promise((r) => setTimeout(r, 10));
    });
    repo.disk["a.ts"] = text([...fn("new"), ...fn("a"), ...fn("b"), ...fn("z")]);
    await refresh();
    expect(diffComments(WS)[0].line).toBe(11);
    repo.disk["a.ts"] = text([...fn("new"), ...fn("a"), ...fn("z")]);
    await refresh();
    expect(await send()).toBe("`a.ts`\n> }\nb's");
  });

  it("goes with a renamed file", async () => {
    await open();
    await comment("changed 20", "Why?");
    repo.disk = { "b.ts": text(["first", ...changedAt(lines(40), 20, "changed 20")]) };
    repo.renames["b.ts"] = "a.ts";
    await refresh();
    expect(under("changed 20")?.textContent).toContain("Why?");
    expect(await send()).toBe("`b.ts:21`\n> changed 20\nWhy?");
  });

  it("stays in sight when its file was deleted, or has no changes left", async () => {
    repo.head["z.ts"] = "z\n";
    repo.disk["z.ts"] = "zz\n";
    await open();
    await comment("changed 20", "Why?");
    // Committed: the line is still there, though the view no longer draws the file.
    const committed = repo.head["a.ts"];
    repo.head["a.ts"] = repo.disk["a.ts"];
    await refresh();
    expect(screen.getByText("Why?")).toBeTruthy();
    expect(diffComments(WS)[0].line).toBe(20);
    repo.head["a.ts"] = committed;
    delete repo.disk["a.ts"];
    await refresh();
    expect(screen.getByText("Why?")).toBeTruthy();
    expect(await send()).toBe("`a.ts`\n> changed 20\nWhy?");
  });

  it("stays when there are no changes at all", async () => {
    await open();
    await comment("changed 20", "Why?");
    repo.head["a.ts"] = repo.disk["a.ts"];
    await refresh();
    expect(screen.getByText("Why?")).toBeTruthy();
    expect(await send()).toBe("`a.ts:20`\n> changed 20\nWhy?");
  });

  it("on a removed line keeps its old number, until the line is back", async () => {
    await open();
    await comment("line 20", "Keep it");
    repo.disk["a.ts"] = text(["first", ...changedAt(lines(40), 20, "changed 20")]);
    await refresh();
    expect(under("line 20")?.textContent).toContain("Keep it");
    expect(diffComments(WS)[0].line).toBe(20);
    repo.disk["a.ts"] = text(["first", ...lines(40)]);
    await refresh();
    expect(screen.getByText("Keep it")).toBeTruthy();
    expect(await send()).toBe("`a.ts` (removed line)\n> line 20\nKeep it");
  });

  it("goes with its line between uncommitted changes and the whole branch", async () => {
    // The branch had added two lines on top: what is line 22 in HEAD is 20 where it started.
    repo.head["a.ts"] = text(["h1", "h2", ...lines(40)]);
    repo.disk["a.ts"] = text(["h1", "h2", ...changedAt(lines(40), 20, "changed 20")]);
    await open();
    await comment("line 20", "Old");
    await comment("changed 20", "New");
    const places = () => diffComments(WS).map((c) => c.line);
    expect(places()).toEqual([22, 22]);
    const to = async (name: string) => {
      await act(async () => {
        fireEvent.click(screen.getByRole("radio", { name }));
        await new Promise((r) => setTimeout(r, 30));
      });
    };
    await to("All branch changes");
    expect(places()).toEqual([20, 22]);
    expect(under("line 20")?.textContent).toContain("Old");
    await to("Uncommitted");
    expect(places()).toEqual([22, 22]);
    expect(under("changed 20")?.textContent).toContain("New");
  });

  it("gives no line it couldn't check", async () => {
    await open();
    await comment("changed 20", "Why?");
    repo.readFails = true;
    await refresh();
    expect(under("changed 20")?.textContent).toContain("Why?");
    expect(await send()).toBe("`a.ts`\n> changed 20\nWhy?");
  });
});

describe("a comment being written when the diff is refreshed", () => {
  it("keeps its text, its line and the cursor", async () => {
    await open();
    write("changed 20", "Half a tho");
    const box = screen.getByRole<HTMLTextAreaElement>("textbox");
    box.focus();
    box.setSelectionRange(4, 6);
    repo.disk["a.ts"] = text(["one", ...changedAt(lines(40), 20, "changed 20")]);
    await refresh();
    const now = screen.getByRole<HTMLTextAreaElement>("textbox");
    expect(now.value).toBe("Half a tho");
    expect(under("changed 20")?.contains(now)).toBe(true);
    expect(document.activeElement).toBe(now);
    expect([now.selectionStart, now.selectionEnd]).toEqual([4, 6]);
    // Nothing is waiting to be sent yet.
    expect(screen.queryByRole("button", { name: /^Send/ })).toBeNull();
    fireEvent.keyDown(now, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toContain("`a.ts:21`\n> changed 20\nHalf a tho");
  });

  it("stays in sight when its line goes, without taking the focus from elsewhere", async () => {
    await open();
    write("changed 20", "Half a tho");
    const elsewhere = document.body.appendChild(document.createElement("input"));
    elsewhere.focus();
    repo.disk["a.ts"] = text(changedAt(lines(40), 11, "other"));
    await refresh();
    expect([...document.querySelectorAll("textarea")].map((t) => t.value)).toEqual(["Half a tho"]);
    const focused = document.activeElement;
    elsewhere.remove();
    expect(focused).toBe(elsewhere);
  });

  it("keeps the text of one being changed", async () => {
    await open();
    await comment("changed 20", "Saved");
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Saved, and more" } });
    repo.disk["a.ts"] = text(["one", ...changedAt(lines(40), 20, "changed 20")]);
    await refresh();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("Saved, and more");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(under("changed 20")?.textContent).toContain("Saved");
  });
});

describe("unfolded lines after the diff is refreshed", () => {
  it("show the file as it is now, and stay unfolded", async () => {
    await open();
    // The first 16 lines.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /16 unmodified/ }));
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(numberOf("line 10")).toBe("10");
    // A change above moves them, and cuts the stretch in two.
    repo.disk["a.ts"] = text([...insertedAt(changedAt(lines(40), 20, "changed 20"), 2, "new second")]);
    await refresh();
    expect(numberOf("line 10")).toBe("11");
    expect(numberOf("line 16")).toBe("17");
    // Another far below: the stretch between the two isn't one of them, and stays folded.
    repo.disk["a.ts"] = text([...insertedAt(changedAt(changedAt(lines(40), 20, "changed 20"), 36, "changed 36"), 2, "new second")]);
    await refresh();
    expect(numberOf("line 10")).toBe("11");
    expect(() => row("line 28")).toThrow();
  });

  it("show the text a pull brought, when the changes are the same", async () => {
    await open();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /16 unmodified/ }));
      await new Promise((r) => setTimeout(r, 10));
    });
    repo.head["a.ts"] = text(changedAt(lines(40), 5, "pulled 5"));
    repo.disk["a.ts"] = text(changedAt(changedAt(lines(40), 5, "pulled 5"), 20, "changed 20"));
    await refresh();
    expect(numberOf("pulled 5")).toBe("5");
    expect(() => row("line 5")).toThrow();
  });
});
