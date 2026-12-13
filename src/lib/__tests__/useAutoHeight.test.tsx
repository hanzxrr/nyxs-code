// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoomComposer } from "@/components/room/RoomComposer";
import { ClaudeChatInput } from "@/components/ui/claude-style-chat-input";

const LINE = 19;
const CHAR = 7;
let width = 0;
const observers = new Set<() => void>();

/** A box as the browser lays it out: its text, or its placeholder, wrapped at the box's width. */
function linesOf(el: HTMLTextAreaElement): number {
  const text = el.value || el.placeholder;
  return width === 0 ? text.split(" ").length : Math.max(1, Math.ceil((text.length * CHAR) / width));
}

function resizeTo(next: number) {
  width = next;
  act(() => observers.forEach((notify) => notify()));
}

beforeEach(() => {
  width = 0;
  observers.clear();
  vi.stubGlobal("ResizeObserver", class {
    private notify: () => void;
    constructor(cb: ResizeObserverCallback) { this.notify = () => cb([], this as unknown as ResizeObserver); }
    observe() { observers.add(this.notify); }
    unobserve() { observers.delete(this.notify); }
    disconnect() { observers.delete(this.notify); }
  });
  vi.spyOn(HTMLTextAreaElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.spyOn(HTMLTextAreaElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLTextAreaElement) {
    return Math.max(linesOf(this) * LINE, parseFloat(this.style.height) || 0);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const composers = {
  "the chat's box": () => (
    <ClaudeChatInput models={[{ id: "m1", name: "Model" }] as never} selectedModel="m1" onModelChange={() => {}} onSendMessage={() => {}} draftKey="auto-height" placeholder="Describe a task or ask a question" />
  ),
  "the room's box": () => (
    <RoomComposer roomId="auto-height" team={[]} directory={[]} replyingTo={null} onCancelReply={() => {}} onSend={async () => {}} />
  ),
};

describe.each(Object.entries(composers))("the height of %s", (_name, composer) => {
  const box = () => screen.getByRole<HTMLTextAreaElement>("textbox");
  const type = (value: string) => fireEvent.change(box(), { target: { value } });
  afterEach(() => type(""));

  it("is one line after the page loaded in a minimized window", () => {
    render(composer());
    // Nothing to measure yet: the box keeps the height of its one row.
    expect(["", "auto"]).toContain(box().style.height);
    resizeTo(700);
    expect(box().style.height).toBe(`${LINE}px`);
  });

  it("fits the text that changed while the window was minimized", () => {
    width = 700;
    render(composer());
    resizeTo(0);
    type("x".repeat(250));
    resizeTo(700);
    expect(box().style.height).toBe(`${3 * LINE}px`);
  });

  it("follows the width: more lines when narrower, fewer when wider", () => {
    width = 700;
    render(composer());
    type("x".repeat(250));
    expect(box().style.height).toBe(`${3 * LINE}px`);
    resizeTo(350);
    expect(box().style.height).toBe(`${5 * LINE}px`);
    resizeTo(700);
    expect(box().style.height).toBe(`${3 * LINE}px`);
  });
});

it("stops growing in the chat at its limit, and scrolls from there", () => {
  width = 700;
  render(composers["the chat's box"]());
  const box = screen.getByRole<HTMLTextAreaElement>("textbox");
  fireEvent.change(box, { target: { value: "x".repeat(3000) } });
  expect(box.style.height).toBe("342px");
  expect(box.style.overflowY).toBe("auto");
  fireEvent.change(box, { target: { value: "" } });
  expect(box.style.height).toBe(`${LINE}px`);
  expect(box.style.overflowY).toBe("hidden");
});
