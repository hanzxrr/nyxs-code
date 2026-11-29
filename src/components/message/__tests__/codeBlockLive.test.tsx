// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CodeBlock } from "../markdown";

afterEach(cleanup);

const code = Array.from({ length: 95 }, (_, i) => `const v${i} = "${i}"; // line ${i}`).join("\n") + "\nconst last = ";

describe("a code block being written", () => {
  it("shows exactly the code written so far", () => {
    const { container } = render(<CodeBlock lang="ts" content={code} closed={false} />);
    expect(container.querySelector("code")?.textContent).toBe(code);
  });

  it("shows the same text once it closes", () => {
    const { container, rerender } = render(<CodeBlock lang="ts" content={code} closed={false} />);
    rerender(<CodeBlock lang="ts" content={code} closed />);
    expect(container.querySelector("code")?.textContent).toBe(code);
  });
});
