// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { ClaudeChatInput } from "@/components/ui/claude-style-chat-input";
import { getLanguage, getTranslations } from "@/lib/i18n";

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  URL.createObjectURL ??= () => "blob:x";
});
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

let draft = 0;
const composer = (props = {}) => (
  <ClaudeChatInput models={[{ id: "m1", name: "Model" }] as never} selectedModel="m1" onModelChange={() => {}} onSendMessage={() => {}} draftKey={`drop-${++draft}`} {...props} />
);

/** A chat with a message and its box, and something outside it. */
function chat() {
  render(
    <>
      <aside data-testid="sidebar" />
      <section data-file-drop-zone data-testid="chat">
        <p data-testid="message">hola</p>
        <div data-testid="own-zone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()} />
        {composer()}
      </section>
    </>,
  );
}

const at = (id: string) => document.querySelector(`[data-testid="${id}"]`)!;
const overlay = (id = "chat") => at(id).querySelector("[data-file-drop-overlay]");
const attached = (id = "chat") => at(id).querySelector('[data-tooltip="notes.txt"]');

function drag(type: string, target: Element, types: string[] = ["Files"]) {
  const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
  const dataTransfer = { types, files: types.includes("Files") ? [new File(["x"], "notes.txt", { type: "text/plain" })] : [], dropEffect: "" };
  Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
  act(() => void target.dispatchEvent(event));
  return { event, dataTransfer };
}

describe("files dragged onto the chat", () => {
  it("cover it with the sign, as a copy", () => {
    chat();
    drag("dragenter", at("message"));
    const { event, dataTransfer } = drag("dragover", at("message"));
    expect(overlay()?.textContent).toBe(getTranslations(getLanguage()).chatInput.dropFiles);
    expect(dataTransfer.dropEffect).toBe("copy");
    expect(event.defaultPrevented).toBe(true);
  });

  it("attach wherever they're dropped, and the sign goes", () => {
    chat();
    drag("dragenter", at("message"));
    drag("drop", at("message"));
    expect(overlay()).toBeNull();
    expect(attached()).not.toBeNull();
  });

  it("keep the sign while moving between the chat's elements", () => {
    chat();
    drag("dragenter", at("message"));
    const shown = overlay();
    drag("dragenter", document.querySelector("textarea")!);
    drag("dragleave", at("message"));
    expect(shown).not.toBeNull();
    expect(overlay()).toBe(shown);
  });

  it("take the sign away when they leave the window or Escape cancels", () => {
    chat();
    drag("dragenter", at("message"));
    drag("dragleave", at("message"));
    expect(overlay()).toBeNull();
  });

  it("take the sign away when the drag ends with no event", () => {
    chat();
    drag("dragenter", at("message"));
    act(() => void vi.advanceTimersByTime(900));
    drag("dragover", at("message"));
    act(() => void vi.advanceTimersByTime(900));
    expect(overlay()).not.toBeNull();
    act(() => void vi.advanceTimersByTime(200));
    expect(overlay()).toBeNull();
  });

  it("do nothing outside the chat, and don't open in place of the app", () => {
    chat();
    drag("dragenter", at("message"));
    drag("dragenter", at("sidebar"));
    const { event, dataTransfer } = drag("dragover", at("sidebar"));
    expect(overlay()).toBeNull();
    expect(dataTransfer.dropEffect).toBe("none");
    expect(event.defaultPrevented).toBe(true);
    expect(drag("drop", at("sidebar")).event.defaultPrevented).toBe(true);
    expect(attached()).toBeNull();
  });

  it("stay with a drop zone that takes them", () => {
    chat();
    drag("dragenter", at("message"));
    drag("dragover", at("own-zone"));
    expect(overlay()).toBeNull();
    drag("drop", at("own-zone"));
    expect(attached()).toBeNull();
  });

  it("go to the pane under the pointer in a split view", () => {
    render(
      <>
        <section data-file-drop-zone data-testid="left">{composer()}</section>
        <section data-file-drop-zone data-testid="right">{composer({ primary: false })}</section>
      </>,
    );
    drag("dragenter", at("left"));
    drag("dragenter", at("right"));
    expect(drag("dragover", at("right")).dataTransfer.dropEffect).toBe("copy");
    expect(overlay("left")).toBeNull();
    expect(overlay("right")).not.toBeNull();
    drag("drop", at("right"));
    expect(attached("left")).toBeNull();
    expect(attached("right")).not.toBeNull();
  });

  it("never land in the side chat, which takes no files", () => {
    render(<section data-file-drop-zone data-testid="chat">{composer({ sideChat: true })}</section>);
    drag("dragenter", at("chat"));
    expect(overlay()).toBeNull();
  });
});

describe("a file of the Files panel dragged onto the chat", () => {
  const MENTION = "application/x-nyxs-file-mention";
  function dragMention(type: string, target: Element, mention = "src/index.html") {
    const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
    const dataTransfer = { types: [MENTION, "text/plain"], files: [], dropEffect: "", getData: (t: string) => (t === MENTION || t === "text/plain" ? `@${mention}` : "") };
    Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
    act(() => void target.dispatchEvent(event));
    return { event, dataTransfer };
  }
  const box = () => document.querySelector("textarea")!;

  it("frames the chat without the files sign, as a copy", () => {
    chat();
    dragMention("dragenter", at("message"));
    const { event, dataTransfer } = dragMention("dragover", at("message"));
    expect(overlay()).not.toBeNull();
    expect(overlay()?.textContent).toBe("");
    expect(dataTransfer.dropEffect).toBe("copy");
    expect(event.defaultPrevented).toBe(true);
  });

  it("writes its mention at the caret, after what was there, and attaches no file", () => {
    chat();
    act(() => void box().focus());
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      set.call(box(), "mira");
      box().dispatchEvent(new Event("input", { bubbles: true }));
    });
    dragMention("dragenter", at("message"));
    const { event } = dragMention("drop", box());
    expect(event.defaultPrevented).toBe(true);
    expect(box().value).toBe("mira @src/index.html ");
    expect(overlay()).toBeNull();
    expect(attached()).toBeNull();
  });

  it("keeps the frame while moving between the chat's elements, and takes it away on leaving", () => {
    chat();
    dragMention("dragenter", at("message"));
    dragMention("dragenter", box());
    dragMention("dragleave", at("message"));
    expect(overlay()).not.toBeNull();
    dragMention("dragleave", box());
    expect(overlay()).toBeNull();
  });

  it("takes the frame away when the drag is cancelled", () => {
    chat();
    dragMention("dragenter", at("message"));
    act(() => void window.dispatchEvent(new Event("dragend")));
    expect(overlay()).toBeNull();
  });

  it("does nothing in the side chat", () => {
    render(<section data-file-drop-zone data-testid="chat">{composer({ sideChat: true })}</section>);
    dragMention("dragenter", at("chat"));
    expect(overlay()).toBeNull();
  });
});

describe("a file mention in the box", () => {
  const box = () => document.querySelector("textarea")!;
  const type = (value: string, caret = value.length) =>
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      set.call(box(), value);
      box().setSelectionRange(caret, caret);
      box().dispatchEvent(new Event("input", { bubbles: true }));
    });
  const select = (start: number, end = start) =>
    act(() => {
      box().focus();
      box().setSelectionRange(start, end);
      document.dispatchEvent(new Event("selectionchange"));
    });
  const key = (k: string) => act(() => void box().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
  const chip = () => document.querySelector("[data-composer-mention]");

  it("shows in the link colour with the file's icon, over a transparent box", () => {
    chat();
    type("mira @index.html ");
    expect(chip()?.getAttribute("data-composer-mention")).toBe("index.html");
    expect(chip()?.textContent?.startsWith("@")).toBe(true);
    expect(chip()?.textContent).toContain("index.html");
    expect(box().className).toContain("text-transparent");
  });

  it("is selected whole when the caret lands inside it, and marked", () => {
    chat();
    type("mira @index.html ");
    select(9);
    expect([box().selectionStart, box().selectionEnd]).toEqual([5, 16]);
    expect(chip()?.hasAttribute("data-selected")).toBe(true);
  });

  it("goes whole with Backspace right after it", () => {
    chat();
    type("mira @index.html");
    select(16);
    key("Backspace");
    expect(box().value).toBe("mira ");
  });

  it("leaves a text without mentions drawn by the box itself", () => {
    chat();
    type("plain text");
    expect(chip()).toBeNull();
    expect(box().className).not.toContain("text-transparent");
  });
});

describe("a drag that starts in the app", () => {
  it("shows no sign for a tab or a row", () => {
    chat();
    expect(drag("dragenter", at("message"), ["application/x-nyxs-session"]).event.defaultPrevented).toBe(false);
    expect(overlay()).toBeNull();
  });

  it("shows none for a picture of the chat, and files work again after it", () => {
    chat();
    drag("dragstart", at("message"));
    drag("dragenter", at("message"));
    expect(overlay()).toBeNull();
    drag("dragend", at("message"));
    drag("dragenter", at("message"));
    expect(overlay()).not.toBeNull();
  });
});
