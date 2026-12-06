// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ShapeView } from "@/components/artifacts/design/CanvasShapes";
import type { ShapeItem } from "@/lib/artifacts/design/model";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;
const card = (over: Partial<ShapeItem>) => ({ kind: "shape", id: "s1", shape: "link", x: 0, y: 0, w: 640, h: 112, color: "default", href: "nyxs://artifact/a1", ...over }) as ShapeItem;

describe("a card linking to another artifact", () => {
  afterEach(cleanup);

  it("shows the artifact's name and kind", () => {
    render(<ShapeView item={card({ title: "Pitch", linkKind: "slides" })} t={t} />);
    expect(screen.getByText("Pitch")).toBeTruthy();
    expect(screen.getByText(t.linkKindSlides)).toBeTruthy();
  });

  it("falls back to Artifact when its kind is unknown", () => {
    render(<ShapeView item={card({})} t={t} />);
    expect(screen.getAllByText(t.linkKindArtifact).length).toBeGreaterThan(0);
  });
});
