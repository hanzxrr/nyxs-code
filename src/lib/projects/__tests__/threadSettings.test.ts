import { beforeEach, describe, expect, it } from "vitest";
import { checkGate } from "@/tools/gate";
import { resetProjectsForTests } from "../projectStore";
import { buildProjectDirectory, resetProjectDirectoryForTests, setProjectDirectory } from "../projectDirectory";
import { cleanAllowedPath, projectFieldsOf, threadSettingsOf } from "../sessionFields";
import { projectPromptFor } from "../projectPrompt";
import { defaultMascot, MASCOT_EYES, MASCOT_PALETTE, MASCOT_SHAPES, mascotOf, parseMascot, randomMascot, tipFor } from "../threadMascot";
import { relativeToRoots, scopeRefusal, threadScopeOf, withThreadScope } from "../threadScope";
import { threadAge } from "../threadLabels";
import type { Project, ThreadSettings } from "../types";

const project: Project = {
  id: "p-1",
  name: "Shop",
  createdAt: 1,
  repos: [{ path: "C:\\code\\shop" }],
  instructions: "Use pnpm.",
  defaults: { where: "local" },
  coordinatorChatId: "coord",
  memoryPath: "project-hubs/p-1/MEMORY.md",
};

const NOW = 1_000_000_000_000;
const WORKTREE = "C:\\Users\\me\\.nyxs\\worktree\\C--code-shop\\t-1";

function publish(settings?: ThreadSettings) {
  const thread = {
    id: "t-1",
    title: "Fix checkout",
    projectId: "p-1",
    projectRole: "thread" as const,
    threadStatus: "working" as const,
    threadLocation: { kind: "local" as const, workspace: "C:\\code\\shop", worktree: WORKTREE },
    workspace: "C:\\code\\shop",
    ...(settings ? { threadSettings: settings } : {}),
  };
  setProjectDirectory(buildProjectDirectory([project], [thread], [], new Set(), new Set(), NOW), [["t-1", { projectId: "p-1", role: "thread" }]]);
}

beforeEach(() => {
  resetProjectsForTests([project], {});
  resetProjectDirectoryForTests();
});

describe("default mascot", () => {
  it("is the same for an id on every call, with nothing stored", () => {
    expect(defaultMascot("s-20261126-abc")).toEqual(defaultMascot("s-20261126-abc"));
    // Pinned: a change to the hash would give every existing thread a new mascot.
    expect(defaultMascot("t-1")).toEqual({ shape: "flower", colors: ["#e26a9d", "#ffbdd9"], eyes: "dashes" });
    expect(defaultMascot("s-20261126-abc")).toEqual({ shape: "flower", colors: ["#2e7ed6", "#b3e0ff"], eyes: "dashes" });
  });

  it("takes its shape, palette colours and eyes from the approved sets", () => {
    for (let i = 0; i < 50; i++) {
      const m = defaultMascot(`id-${i}`);
      expect(MASCOT_SHAPES).toContain(m.shape);
      expect(MASCOT_EYES).toContain(m.eyes);
      expect(MASCOT_PALETTE.some((c) => c[0] === m.colors[0] && c[1] === m.colors[1])).toBe(true);
    }
  });

  it("spreads close ids over shapes, colours and eyes", () => {
    const ms = Array.from({ length: 300 }, (_, i) => defaultMascot(`s-${i}`));
    expect(new Set(ms.map((m) => m.shape)).size).toBe(MASCOT_SHAPES.length);
    expect(new Set(ms.map((m) => m.colors[0])).size).toBe(MASCOT_PALETTE.length);
    expect(new Set(ms.map((m) => m.eyes)).size).toBe(MASCOT_EYES.length);
  });

  it("gives way to the mascot chosen in the settings", () => {
    const chosen = { shape: "cube" as const, colors: ["#2e7ed6", "#b3e0ff"] as [string, string], eyes: "big" as const };
    expect(mascotOf("t-1", { mascot: chosen })).toBe(chosen);
    expect(mascotOf("t-1", {})).toEqual(defaultMascot("t-1"));
  });

  it("shuffles to a different one", () => {
    const m = defaultMascot("x");
    expect(randomMascot(m)).not.toEqual(m);
  });
});

describe("custom colour", () => {
  it("lightens the root toward white for the tip", () => {
    expect(tipFor("#000000")).toBe("#999999");
    expect(tipFor("#2e7ed6")).toBe("#abcbef");
    expect(tipFor("nope")).toBe("#ffffff");
  });
});

describe("saving and reading the settings", () => {
  const settings: ThreadSettings = {
    mascot: { shape: "triangle", colors: ["#fc3b2f", "#ffa89c"], eyes: "short" },
    focus: "Bug",
    instructions: "Only touch the checkout.",
    allowedPaths: ["src/checkout", "docs"],
    model: "claude-opus-5-5",
    effort: "high",
  };

  it("come back from a saved meta as they were written", () => {
    const meta = JSON.parse(JSON.stringify({ title: "Fix", projectId: "p-1", projectRole: "thread", threadSettings: settings }));
    expect(projectFieldsOf(meta).threadSettings).toEqual(settings);
  });

  it("are optional: a thread saved before them reads without any", () => {
    expect(projectFieldsOf({ projectId: "p-1", projectRole: "thread", threadStatus: "review" })).toEqual({ projectId: "p-1", projectRole: "thread", threadStatus: "review" });
  });

  it("drop what isn't well formed", () => {
    const read = threadSettingsOf({
      mascot: { shape: "star", colors: ["#fff", "red"], eyes: "pills" },
      focus: "   ",
      allowedPaths: ["src\\ui", "../outside", "C:\\abs", "/abs", "./docs/", 7, "src/ui"],
      effort: "huge",
      model: "",
    });
    expect(read).toEqual({ allowedPaths: ["src/ui", "docs"] });
    expect(threadSettingsOf({ mascot: { shape: "puff", colors: ["#AABBCC", "#ffffff"], eyes: "big" } })?.mascot).toEqual({ shape: "puff", colors: ["#aabbcc", "#ffffff"], eyes: "big" });
    expect(parseMascot(null)).toBeUndefined();
    expect(threadSettingsOf({})).toBeUndefined();
  });

  it("reach the thread's row and its prompt", () => {
    publish(settings);
    expect(threadScopeOf("t-1")?.allowed).toEqual(["src/checkout", "docs"]);
    const prompt = projectPromptFor("t-1");
    expect(prompt).toContain("This thread's focus: Bug.");
    expect(prompt).toContain("## Thread instructions");
    expect(prompt).toContain("Only touch the checkout.");
    expect(prompt).toContain("Use pnpm.");
    expect(prompt).toContain("src/checkout, docs");
  });

  it("cleans a folder of 'Puede tocar' to a relative path", () => {
    expect(cleanAllowedPath(" src\\components\\ ")).toBe("src/components");
    expect(cleanAllowedPath("a/../b")).toBeNull();
    expect(cleanAllowedPath("")).toBeNull();
  });
});

describe("'Puede tocar'", () => {
  const scope = { roots: [WORKTREE, "C:\\code\\shop"], allowed: ["src/checkout", "docs"] };

  it("lets writes inside the folders through, however the path is written", () => {
    expect(scopeRefusal("Write", { file_path: "src/checkout/pay.ts" }, scope)).toBeNull();
    expect(scopeRefusal("Edit", { file_path: `${WORKTREE}\\src\\checkout\\pay.ts` }, scope)).toBeNull();
    expect(scopeRefusal("Edit", { file_path: "x", resolved_path: `${WORKTREE.toUpperCase()}\\DOCS\\a.md` }, scope)).toBeNull();
    expect(scopeRefusal("MultiEdit", { file_path: "C:/code/shop/docs/readme.md" }, scope)).toBeNull();
    expect(scopeRefusal("NotebookEdit", { notebook_path: "docs/n.ipynb" }, scope)).toBeNull();
  });

  it("refuses writes outside them with a message that names the folders", () => {
    const out = scopeRefusal("Write", { file_path: "src/app.ts" }, scope);
    expect(out).toContain("src/checkout, docs");
    expect(out).toContain("was refused");
    expect(scopeRefusal("Edit", { file_path: "src/checkout/../app.ts" }, scope)).not.toBeNull();
    // A sibling whose name only starts like an allowed folder isn't inside it.
    expect(scopeRefusal("Write", { file_path: "src/checkout-old/a.ts" }, scope)).not.toBeNull();
    expect(scopeRefusal("WritePdf", { file_path: "C:\\Users\\me\\Desktop\\x.pdf" }, scope)).not.toBeNull();
    expect(scopeRefusal("Edit", {}, scope)).not.toBeNull();
  });

  it("leaves reads, commands and threads without folders alone", () => {
    expect(scopeRefusal("Read", { file_path: "src/app.ts" }, scope)).toBeNull();
    expect(scopeRefusal("Bash", { command: "echo > src/app.ts" }, scope)).toBeNull();
    expect(scopeRefusal("Write", { file_path: "src/app.ts" }, { ...scope, allowed: [] })).toBeNull();
  });

  it("is applied by the chat's gate before the user's rules, and the agent is told why", async () => {
    publish({ allowedPaths: ["src/checkout"] });
    const asked: string[] = [];
    const gate = withThreadScope("t-1", async (tool) => {
      asked.push(tool);
      return true;
    });
    expect(await gate("Write", { file_path: "src/checkout/a.ts" })).toBe(true);
    expect(await gate("Write", { file_path: "README.md" })).toBe(false);
    expect(asked).toEqual(["Write"]);
    expect(await checkGate(gate, "Edit", { file_path: "README.md" })).toContain("may only change files in: src/checkout");
  });

  it("doesn't touch other sessions", async () => {
    publish();
    const gate = withThreadScope("t-1", async () => false);
    expect(await checkGate(gate, "Write", { file_path: "README.md" })).toBe("Permission denied by the user for this Write action.");
    expect(threadScopeOf("other")).toBeNull();
  });

  it("stores a picked folder relative to the worktree or the project", () => {
    const roots = [WORKTREE, "C:\\code\\shop"];
    expect(relativeToRoots(`${WORKTREE}\\src\\checkout`, roots)).toBe("src/checkout");
    expect(relativeToRoots("c:\\code\\shop\\docs\\", roots)).toBe("docs");
    expect(relativeToRoots("C:\\code\\shop", roots)).toBeNull();
    expect(relativeToRoots("D:\\elsewhere", roots)).toBeNull();
  });
});

describe("threadAge", () => {
  const t = { timeNow: "ahora", timeMinutes: "{n} min", timeHours: "{n} h", timeYesterday: "ayer", timeDays: "{n} d" };
  it("says it in one short word or two", () => {
    expect(threadAge(t, NOW - 20_000, NOW)).toBe("ahora");
    expect(threadAge(t, NOW - 12 * 60_000, NOW)).toBe("12 min");
    expect(threadAge(t, NOW - 65 * 60_000, NOW)).toBe("1 h");
    expect(threadAge(t, NOW - 30 * 3600_000, NOW)).toBe("ayer");
    expect(threadAge(t, NOW - 3 * 86400_000, NOW)).toBe("3 d");
  });
});
