// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { noteNodes, noteText, parseInline, parseNote } from "@/lib/artifacts/design/noteMarkup";

const roundTrip = (text: string) => {
  const div = document.createElement("div");
  div.replaceChildren(noteNodes(text));
  return noteText(div);
};

describe("a note's light markdown", () => {
  it("reads bold, italic, both, code and links, and keeps escaped stars as text", () => {
    expect(parseInline("a **b** *c* ***d*** `e` [f](https://x.dev) \\*g\\*")).toEqual([
      { kind: "text", text: "a " },
      { kind: "bold", text: "b" },
      { kind: "text", text: " " },
      { kind: "italic", text: "c" },
      { kind: "text", text: " " },
      { kind: "bolditalic", text: "d" },
      { kind: "text", text: " " },
      { kind: "code", text: "e" },
      { kind: "text", text: " " },
      { kind: "link", text: "f", href: "https://x.dev" },
      { kind: "text", text: " *g*" },
    ]);
  });

  it("reads list lines, and an older note whose whole text was a list", () => {
    expect(parseNote("- one\n3. two\nplain").map((l) => l.list)).toEqual([{ kind: "bullet" }, { kind: "numbered", n: 3 }, undefined]);
    expect(parseNote("a\nb", "numbered").map((l) => l.list)).toEqual([
      { kind: "numbered", n: 1 },
      { kind: "numbered", n: 2 },
    ]);
  });

  it("comes back the same after the nodes it is typed in", () => {
    for (const text of ["Hello **world**", "- milk\n- *eggs*\n\nend", "1. a\n2. b", "a `x*y` [docs](https://d.dev)", "2 \\* 3", "first\n\nthird"]) expect(roundTrip(text)).toBe(text);
  });

  it("reads what typing makes: bold spans, a line per block, and a bold split by two presses joined", () => {
    const div = document.createElement("div");
    div.innerHTML = 'one <span style="font-weight: 700">two</span><div><b>th</b><b>ree</b></div><div><br></div><ul><li>x</li></ul>';
    expect(noteText(div)).toBe("one **two**\n**three**\n\n- x");
  });
});
