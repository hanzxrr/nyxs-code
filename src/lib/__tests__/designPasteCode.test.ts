// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { hasCode, stripCode } from "@/lib/artifacts/design/pasteCode";

describe("an artboard pasted from another canvas", () => {
  it("tells a page that runs code", () => {
    expect(hasCode("<p>Hola</p>")).toBe(false);
    expect(hasCode("<p>Hola</p><script>x()</script>")).toBe(true);
    expect(hasCode('<button onclick="x()">Go</button>')).toBe(true);
    expect(hasCode('<a href="javascript:alert(1)">x</a>')).toBe(true);
  });

  it("pastes without its code: scripts, handlers and javascript: links go, the rest stays", () => {
    const out = stripCode('<html><body><p class="a">Hola</p><script>x()</script><button onclick="x()">Go</button><a href="javascript:y()">l</a></body></html>');
    expect(out).toContain('<p class="a">Hola</p>');
    expect(hasCode(out)).toBe(false);
    expect(out).toContain("<button>Go</button>");
  });
});
