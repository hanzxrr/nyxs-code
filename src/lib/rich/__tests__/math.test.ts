import { describe, expect, it } from "vitest";
import { INLINE_MATH, looksLikeMath, mathBlockAfter, readMathBlock } from "../math";

/** What the inline regex takes as single-dollar formulas in a sentence. */
const inline = (s: string) => [...s.matchAll(new RegExp(INLINE_MATH, "g"))].map((m) => m[4]).filter((m) => m !== undefined && looksLikeMath(m));

describe("single-dollar formulas", () => {
  it("reads formulas", () => {
    expect(inline("La media $\\bar{x}$ de $n$ valores, con $a_1 + b^2 = c$.")).toEqual(["\\bar{x}", "n", "a_1 + b^2 = c"]);
  });

  it("reads quantities named in capitals", () => {
    expect(inline("donde $C_0$ es el capital, $PV$ el valor y $NPV_1 > 0$")).toEqual(["C_0", "PV", "NPV_1 > 0"]);
  });

  it.each([
    "Cuesta entre $5 y $10 al mes.",
    "De $5-$10 a $20/mes.",
    "Son US$5 o US$6$.",
    "La ruta es $HOME/bin y luego $PATH.",
    "echo $HOME$ y $MY_VAR$ aparte",
    "$100 de margen y luego 200$",
  ])("leaves prices and shell variables: %s", (s) => {
    expect(inline(s)).toEqual([]);
  });
});

describe("formulas on their own lines", () => {
  it("reads one over several lines and goes on after it", () => {
    expect(readMathBlock(["$$", "a = b", "+ c", "$$", "texto"], 0)).toEqual({ tex: "a = b\n+ c", next: 4, closed: true });
    expect(readMathBlock(["\\[ x^2 \\]."], 0)).toEqual({ tex: "x^2.", next: 1, closed: true });
  });

  it("leaves one inside a sentence to the inline forms", () => {
    expect(readMathBlock(["$$x$$ es la incógnita"], 0)).toBeNull();
  });

  it("says when the closing mark hasn't been written", () => {
    expect(readMathBlock(["$$", "\\frac{1"], 0)).toEqual({ tex: "\\frac{1", next: 2, closed: false });
  });

  it("follows a block across lines", () => {
    let open = mathBlockAfter("$$", null);
    expect(open).toBe("$$");
    open = mathBlockAfter("", open);
    expect(open).toBe("$$");
    expect(mathBlockAfter("$$", open)).toBeNull();
    expect(mathBlockAfter("$$x$$", null)).toBeNull();
  });
});
