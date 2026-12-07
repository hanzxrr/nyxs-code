// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SceneBoundary } from "../../../../src-tauri/resources/video-template/nyxs/engine/sceneBoundary";
import type { SceneClip } from "../../../../src-tauri/resources/video-template/nyxs/engine/schema";

const clip = (id: string, props: Record<string, unknown> = {}): SceneClip => ({
  id,
  type: "scene",
  from: 0,
  durationInFrames: 90,
  file: "Boom.tsx",
  exportName: "Boom",
  props,
});

const posted = () => ((window as unknown as { __nyxsBoot?: { post: ReturnType<typeof vi.fn> } }).__nyxsBoot?.post ?? vi.fn());

beforeEach(() => {
  const post = vi.fn();
  (window as unknown as { __nyxsBoot?: unknown }).__nyxsBoot = { post };
  (window as unknown as { __nyxsUi?: unknown }).__nyxsUi = { sceneUnavailable: "Esta escena no se pudo cargar" };
  // React prints the caught error; the test checks what the user sees instead.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as unknown as { __nyxsBoot?: unknown }).__nyxsBoot;
  delete (window as unknown as { __nyxsUi?: unknown }).__nyxsUi;
});

function Boom(): React.ReactElement {
  throw new Error("three is not defined");
}

describe("the scene error boundary", () => {
  it("keeps the rest of the video drawing when one scene throws", () => {
    render(
      <div>
        <div data-testid="other">The next scene</div>
        <SceneBoundary clip={clip("clip-bad")}>
          <Boom />
        </SceneBoundary>
      </div>,
    );
    // The sibling outside the boundary is untouched: the video carries on.
    expect(screen.getByTestId("other").textContent).toBe("The next scene");
    // The clip shows a quiet state inside its own frame, with the app's language.
    expect(screen.getByText("Esta escena no se pudo cargar")).toBeTruthy();
    expect(posted()).toHaveBeenCalledWith(
      expect.objectContaining({ type: "sceneError", clipId: "clip-bad", file: "Boom", exportName: "Boom", message: "three is not defined" }),
    );
  });

  it("reports a scene that renders fine, and gives it another try when its props change", () => {
    const { rerender } = render(
      <SceneBoundary clip={clip("clip-ok")}>
        <span>Scene</span>
      </SceneBoundary>,
    );
    expect(screen.getByText("Scene")).toBeTruthy();
    expect(posted()).toHaveBeenCalledWith(expect.objectContaining({ type: "sceneOk", clipId: "clip-ok" }));

    rerender(
      <SceneBoundary clip={clip("clip-ok")}>
        <Boom />
      </SceneBoundary>,
    );
    expect(screen.getByText("Esta escena no se pudo cargar")).toBeTruthy();

    // The agent fixed the scene and changed its data: the clip renders again, not stuck on the error.
    rerender(
      <SceneBoundary clip={clip("clip-ok", { text: "fixed" })}>
        <span>Fixed scene</span>
      </SceneBoundary>,
    );
    expect(screen.getByText("Fixed scene")).toBeTruthy();
  });
});