import { describe, expect, it } from "vitest";
import { foldsFor } from "@/components/ui/chat-input/foldLabels";

// As measured in Spanish in a new session: "Este equipo", a folder, "Worktree", "Omitir permisos"
// and a long model name.
const sizes = { full: 676, saves: { machine: 73, worktree: 58, permissions: 95, folder: 59 }, modelName: 136 };

describe("the labels of the row under the text box", () => {
  it("all show while they fit", () => {
    expect(foldsFor(676, sizes)).toEqual({ hidden: [], wrap: false });
  });

  it("go one after another, only as many as it takes", () => {
    expect(foldsFor(675, sizes).hidden).toEqual(["machine"]);
    expect(foldsFor(545, sizes).hidden).toEqual(["machine", "worktree"]);
    expect(foldsFor(500, sizes).hidden).toEqual(["machine", "worktree", "permissions"]);
  });

  it("the model's name is cut before the folder's goes", () => {
    expect(foldsFor(404, sizes).hidden).toEqual(["machine", "worktree", "permissions"]);
    expect(foldsFor(403, sizes).hidden).toEqual(["machine", "worktree", "permissions", "folder"]);
  });

  it("skips the buttons that aren't there, as in a session already started", () => {
    const started = { full: 330, saves: { permissions: 99 }, modelName: 128 };
    expect(foldsFor(300, started)).toEqual({ hidden: ["permissions"], wrap: false });
    expect(foldsFor(200, started)).toEqual({ hidden: ["permissions"], wrap: false });
  });

  it("takes a second line when not even the icons fit", () => {
    expect(foldsFor(295, sizes)).toEqual({ hidden: ["machine", "worktree", "permissions", "folder"], wrap: false });
    expect(foldsFor(294, sizes).wrap).toBe(true);
  });
});
