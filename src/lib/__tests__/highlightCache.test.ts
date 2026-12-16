import { describe, expect, it } from "vitest";
import { tokenize } from "@/lib/highlight";

const code = Array.from({ length: 300 }, (_, i) => `export function render${i}(props: Props) { return props.items.map((x) => x * ${i}); } // line ${i}`).join("\n");

describe("tokenize", () => {
  it("highlights a text again from what it gave before", () => {
    const first = tokenize(code, "ts");
    const t0 = performance.now();
    const again = tokenize(code, "ts");
    const ms = performance.now() - t0;
    expect(again).toBe(first);
    expect(ms).toBeLessThan(5);
    // Another language is another highlight.
    expect(tokenize(code, "py")).not.toBe(first);
  });

  it("stays the same highlight as before the cache", () => {
    expect(tokenize("const a = 1; // hi", "ts").map((t) => t.text).join("")).toBe("const a = 1; // hi");
    expect(tokenize("x = 'a' # c", "py").at(-1)?.text).toBe("# c");
  });
});
