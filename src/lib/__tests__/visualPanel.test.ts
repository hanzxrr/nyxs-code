import { afterEach, describe, expect, it } from "vitest";
import { claimDraftPanelVisual, closePanelVisuals, dropPanelVisual, panelVisualNow, panelVisualOf, setPanelVisual, setPanelVisualChat } from "@/lib/visualPanel";

const visual = (id: string, artifactId?: string) => ({ id, src: `nyxs://${id}`, title: id, artifactId });

describe("visualPanel", () => {
  afterEach(() => {
    for (const chat of ["a", "b", "c"]) dropPanelVisual(chat);
    dropPanelVisual(null);
    setPanelVisualChat(null);
  });

  it("keeps each chat's visual apart: one made in a chat doesn't show in another", () => {
    setPanelVisualChat("a");
    setPanelVisual(visual("preview-a"));
    setPanelVisualChat("b");
    setPanelVisual(visual("artifact-b", "art1"));
    setPanelVisualChat("a");
    expect(panelVisualNow()?.id).toBe("preview-a");
    expect(panelVisualOf("b")?.id).toBe("artifact-b");
  });

  it("writes to the chat named, whichever chat is on screen", () => {
    setPanelVisualChat("a");
    setPanelVisual(visual("for-b"), "b");
    expect(panelVisualNow()).toBeNull();
    expect(panelVisualOf("b")?.id).toBe("for-b");
  });

  it("hands the new chat's visual to the chat its first message made", () => {
    setPanelVisualChat(null);
    setPanelVisual(visual("draft"));
    claimDraftPanelVisual("c");
    expect(panelVisualOf(null)).toBeNull();
    expect(panelVisualOf("c")?.id).toBe("draft");
  });

  it("closes a deleted artifact in every chat", () => {
    setPanelVisual(visual("x", "art1"), "a");
    setPanelVisual(visual("y", "art1"), "b");
    setPanelVisual(visual("z", "art2"), "c");
    closePanelVisuals((v) => v.artifactId === "art1");
    expect(panelVisualOf("a")).toBeNull();
    expect(panelVisualOf("b")).toBeNull();
    expect(panelVisualOf("c")?.id).toBe("z");
  });
});
