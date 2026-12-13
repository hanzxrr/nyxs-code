import { describe, expect, it } from "vitest";
import { parseNumstat, parseWholeFiles } from "../parse";

const cutLine = "\n… [123456 bytes de salida omitidos] …\n";

describe("parseNumstat", () => {
  it("names a renamed file by its new path and keeps the old one", () => {
    expect(parseNumstat("1\t1\tsrc/{a => b}/f.ts\n2\t0\told.txt => new.txt\n0\t3\tsrc/{ => lib}/g.ts\n")).toEqual([
      { path: "src/b/f.ts", from: "src/a/f.ts", added: 1, removed: 1, binary: false },
      { path: "new.txt", from: "old.txt", added: 2, removed: 0, binary: false },
      { path: "src/lib/g.ts", from: "src/g.ts", added: 0, removed: 3, binary: false },
    ]);
  });

  it("leaves out the partial line on each side of a cut", () => {
    const head = "1\t1\ta.ts\n2\t2\tb.ts\n3\t3\tc.t";
    const tail = "\t9\tx.ts\n4\t4\ty.ts\n";
    expect(parseNumstat(head + cutLine + tail).map((n) => n.path)).toEqual(["a.ts", "b.ts", "y.ts"]);
  });
});

describe("parseWholeFiles", () => {
  const file = (name: string, line: string) => `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -1 +1 @@\n-old\n+${line}\n`;

  it("keeps only the files whose patch came whole", () => {
    const head = file("a.ts", "a") + file("b.ts", "b").slice(0, -3);
    const tail = "more\n+of c\n" + file("d.ts", "d");
    const { patches, cut } = parseWholeFiles(head + cutLine + tail);
    expect(cut).toBe(true);
    expect([...patches.keys()]).toEqual(["a.ts", "d.ts"]);
    expect(patches.get("d.ts")?.hunks[0].rows.map((r) => r.text)).toEqual(["old", "d"]);
  });

  it("reads a whole patch as it is", () => {
    const { patches, cut } = parseWholeFiles(file("a.ts", "a") + file("b.ts", "b"));
    expect(cut).toBe(false);
    expect([...patches.keys()]).toEqual(["a.ts", "b.ts"]);
  });
});
