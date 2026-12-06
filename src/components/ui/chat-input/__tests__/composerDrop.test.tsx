// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useComposerAttachments } from "../useComposerAttachments";

/** A drop of one file on the window, already taken by a drop zone of its own when `taken`. */
function dropFile(taken: boolean) {
  const file = new File(["x"], "clip.mp4", { type: "video/mp4" });
  const event = new Event("drop", { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(event, "dataTransfer", { value: { types: ["Files"], files: [file] } });
  if (taken) event.preventDefault();
  window.dispatchEvent(event);
}

describe("files dropped on the window", () => {
  afterEach(cleanup);
  const setup = () => {
    const setFiles = vi.fn();
    renderHook(() => useComposerAttachments({ textareaRef: { current: null }, setFiles, setPastedContent: vi.fn() }));
    return setFiles;
  };

  it("attach to the message", () => {
    const setFiles = setup();
    act(() => dropFile(false));
    expect(setFiles).toHaveBeenCalled();
  });

  it("stay with a drop zone that took them (a design's canvas)", () => {
    const setFiles = setup();
    act(() => dropFile(true));
    expect(setFiles).not.toHaveBeenCalled();
  });
});
