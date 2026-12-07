import { describe, expect, it } from "vitest";
import { createCliShellWatch } from "@/lib/cliShellChanges";
import type { ShellChange } from "@/lib/shellChanges";

/** A workspace whose shadow tree is whatever `tree.now` says; diff lists `changed`. */
function fakeShadow() {
  const tree = { now: "t0", snapshots: 0 };
  const changed: string[] = ["src/locales/es-ES.ts"];
  return {
    tree,
    changed,
    deps: {
      snapshot: async () => {
        tree.snapshots++;
        return tree.now;
      },
      diff: async () => changed,
      now: () => 1000,
    },
  };
}

describe("createCliShellWatch", () => {
  it("records what a script run with Bash changed, for a rewind to put back", async () => {
    const shadow = fakeShadow();
    const changes: ShellChange[] = [];
    const watch = createCliShellWatch("D:/p", (c) => changes.push(c), shadow.deps);
    watch.start("tool-1", "Bash");
    watch.input("tool-1", { command: "python add_keys.py src/locales" });
    await watch.ready("tool-1");
    shadow.tree.now = "t1";
    watch.end("tool-1");
    await watch.finish();
    expect(changes).toEqual([{ before: "t0", after: "t1", files: ["src/locales/es-ES.ts"], startedAt: 1000, endedAt: 1000 }]);
  });

  it("records nothing for a command that changed nothing", async () => {
    const shadow = fakeShadow();
    const changes: ShellChange[] = [];
    const watch = createCliShellWatch("D:/p", (c) => changes.push(c), shadow.deps);
    watch.start("tool-1", "PowerShell", { command: "npm test" });
    watch.end("tool-1");
    await watch.finish();
    expect(changes).toEqual([]);
  });

  it("leaves out read-only and background commands and other tools", async () => {
    const shadow = fakeShadow();
    const changes: ShellChange[] = [];
    const watch = createCliShellWatch("D:/p", (c) => changes.push(c), shadow.deps);
    watch.start("read", "Bash");
    watch.input("read", { command: "git status" });
    watch.start("bg", "Bash", { command: "npm run dev", run_in_background: true });
    watch.start("edit", "Edit", { file_path: "a.ts" });
    shadow.tree.now = "t1";
    for (const id of ["read", "bg", "edit"]) watch.end(id);
    await watch.finish();
    expect(changes).toEqual([]);
  });

  it("opens each call once, though Claude Code names it several times", async () => {
    const shadow = fakeShadow();
    const changes: ShellChange[] = [];
    const watch = createCliShellWatch("D:/p", (c) => changes.push(c), shadow.deps);
    watch.start("tool-1", "Bash");
    watch.start("tool-1", "Bash", { command: "node gen.mjs" });
    shadow.tree.now = "t1";
    watch.end("tool-1");
    // Its permission asked after it ended (a sub-agent's) doesn't open it again.
    watch.start("tool-1", "Bash", { command: "node gen.mjs" });
    await watch.finish();
    expect(changes).toHaveLength(1);
    expect(changes[0].before).toBe("t0");
  });

  it("settles a command still open when the turn ends (stopped)", async () => {
    const shadow = fakeShadow();
    const changes: ShellChange[] = [];
    const watch = createCliShellWatch("D:/p", (c) => changes.push(c), shadow.deps);
    watch.start("tool-1", "Bash", { command: "node gen.mjs" });
    shadow.tree.now = "t1";
    await watch.finish();
    expect(changes.map((c) => c.after)).toEqual(["t1"]);
  });
});
