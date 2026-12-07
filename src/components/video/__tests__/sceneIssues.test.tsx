// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// The Ask box records dictation; the test never records.
vi.mock("@/lib/transcribe", () => ({
  ensureMicPermission: async () => false,
  transcribeBlob: async () => "",
  VoiceRecorder: class {
    start() {}
    stop() {
      return new Blob();
    }
    cancel() {}
  },
}));

import { SceneIssues } from "../SceneIssues";
import { emptyTimeline } from "@/lib/video/timelineSchema";
import { closeTimeline, getTimelineState, openTimeline, resetTimelineStoreForTests, setTimelineIo } from "@/lib/video/timelineStore";
import { VIDEO_ASK_EVENT, type VideoAsk } from "@/lib/video/editorSelection";
import type { SceneIssue } from "@/lib/video/videoControl";

const message = 'Scene "scenes/Counter.tsx" has no component export "Counter". Exports: none.';
const issue: SceneIssue = {
  id: "scene:c1",
  kind: "scene",
  clipId: "c1",
  file: "Counter.tsx",
  exportName: "Counter",
  message,
  stack: `Error: ${message}\n    at pickExport (engine/sceneClip.tsx:34:11)`,
};

beforeEach(async () => {
  resetTimelineStoreForTests();
  const tl = emptyTimeline({ width: 1920, height: 1080, fps: 30, durationInFrames: 300 });
  tl.compositions[0].tracks[0].clips.push({ id: "c1", type: "scene", name: "Counter", from: 90, durationInFrames: 90, file: "Counter.tsx", exportName: "Counter", props: {} });
  setTimelineIo({ read: async () => JSON.stringify(tl), write: async () => {}, watch: () => () => {} });
  await openTimeline("ws", "promo");
});

afterEach(() => {
  cleanup();
  closeTimeline();
});

describe("the scene problems note", () => {
  it("says how many scenes fail and opens their details", async () => {
    const user = userEvent.setup();
    render(<SceneIssues issues={[issue]} />);
    await user.click(screen.getByRole("button", { name: "1 scene with an error" }));

    expect(screen.getByRole("dialog", { name: "Scene with an error" })).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
    // The clip it belongs to, with its frames, and selecting it from here.
    await user.click(screen.getByRole("button", { name: /Counter/ }));
    expect(getTimelineState().selection.clipIds).toEqual(["c1"]);
  });

  it("folds the stack and copies the whole error", async () => {
    const user = userEvent.setup();
    // The setup gives the page a clipboard stub; the app must write through it.
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    render(<SceneIssues issues={[issue]} />);
    await user.click(screen.getByRole("button", { name: "1 scene with an error" }));

    expect(screen.queryByText(/at pickExport/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show stack" }));
    expect(screen.getByText(/at pickExport/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Copy error" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining("scenes/Counter.tsx#Counter")));
    expect(writeText.mock.calls[0][0]).toContain("at pickExport");
    expect(screen.getByText("Copied")).toBeTruthy();
  });

  it("asks Nyxs with that clip selected and the error already written", async () => {
    const user = userEvent.setup();
    const asked: VideoAsk[] = [];
    const onAsk = (e: Event) => asked.push((e as CustomEvent<VideoAsk>).detail);
    window.addEventListener(VIDEO_ASK_EVENT, onAsk);
    try {
      render(<SceneIssues issues={[issue]} />);
      await user.click(screen.getByRole("button", { name: "1 scene with an error" }));
      await user.click(screen.getByRole("button", { name: "Ask Nyxs to fix it" }));

      const box = await screen.findByRole("dialog", { name: /Ask Nyxs/ });
      const textarea = box.querySelector("textarea") as HTMLTextAreaElement;
      expect(textarea.value).toBe(`Fix the scene Counter.tsx: ${message}`);

      await user.click(screen.getByRole("button", { name: /send/i }));
      expect(asked).toHaveLength(1);
      expect(asked[0].selection.clips.map((c) => c.id)).toEqual(["c1"]);
      expect(asked[0].text).toBe(`Fix the scene Counter.tsx: ${message}`);
    } finally {
      window.removeEventListener(VIDEO_ASK_EVENT, onAsk);
    }
  });

  it("calls a build that didn't go through what it is", () => {
    render(<SceneIssues issues={[{ id: "build", kind: "build", file: "scenes/Counter.tsx", message: "Expected )" }]} />);
    expect(screen.getByRole("button", { name: "1 scene doesn't compile" })).toBeTruthy();
  });
});