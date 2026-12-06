// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { drawnByCode, sourceSigs } from "@/lib/artifacts/design/drawnByCode";

describe("an element drawn by the page's scripts", () => {
  const sigs = sourceSigs("<body><header><h1>Hi</h1></header><script>x()</script><main><p>a</p><p>b</p></main></body>");

  it("names the saved page's elements by tag and place", () => {
    expect([...sigs]).toEqual(["header0", "header0/h10", "main0", "main0/p0", "main0/p1"]);
  });

  it("is one that isn't in the saved page and wasn't added by the editor", () => {
    expect(drawnByCode({ sig: "main0/p1" }, sigs)).toBe(false);
    expect(drawnByCode({ sig: "main0/p2" }, sigs)).toBe(true);
    expect(drawnByCode({ sig: "main0/p2", made: true }, sigs)).toBe(false);
    expect(drawnByCode({ sig: "main0/p2" }, null)).toBe(false);
  });
});
