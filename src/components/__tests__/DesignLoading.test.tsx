// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { DesignLoading } from "@/components/artifacts/design/DesignTopBar";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;

describe("the canvas while its design loads", () => {
  afterEach(cleanup);

  it("shows Play, Properties and Zoom, not usable yet, saying when they will be", () => {
    render(<DesignLoading />);
    for (const name of [t.play, t.properties, t.zoom]) {
      const b = screen.getByRole("button", { name });
      expect(b.getAttribute("aria-disabled")).toBe("true");
      expect(b.getAttribute("data-tooltip")).toBe("Available once the canvas has loaded");
    }
    expect(screen.getByRole("status", { name: t.loading })).toBeTruthy();
  });
});
