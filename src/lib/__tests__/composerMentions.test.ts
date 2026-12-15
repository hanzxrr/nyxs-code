import { describe, expect, it } from "vitest";
import { mentionInside, mentionRanges } from "@/lib/composerMentions";

const paths = (text: string) => mentionRanges(text).map((m) => text.slice(m.start, m.end));

describe("file mentions in the composer", () => {
  it("finds files, folders and quoted paths", () => {
    expect(paths("mira @index.html y @src/lib/ y @\"My notes.md\"")).toEqual(["@index.html", "@src/lib/", "@\"My notes.md\""]);
    expect(mentionRanges("@src/lib/")[0]).toMatchObject({ path: "src/lib/", dir: true });
    expect(mentionRanges("@.env")[0]).toMatchObject({ path: ".env", dir: false });
  });

  it("leaves out handles, emails and the sentence's punctuation", () => {
    expect(paths("@all hola a@b.com")).toEqual([]);
    expect(paths("revisa @a.ts, luego @b/c.")).toEqual(["@a.ts", "@b/c"]);
  });

  it("knows when the caret is inside one, not at its edges", () => {
    const ranges = mentionRanges("x @a.ts y");
    expect(mentionInside(ranges, 4)?.path).toBe("a.ts");
    expect(mentionInside(ranges, 2)).toBeUndefined();
    expect(mentionInside(ranges, 7)).toBeUndefined();
  });
});
