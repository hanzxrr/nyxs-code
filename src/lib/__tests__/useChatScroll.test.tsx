// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/components/Message";
import { useChatScroll } from "../useChatScroll";
import { setAppearance } from "../appearance";

const CLIENT_HEIGHT = 500;
const NO_MESSAGES: ChatMessage[] = [];

let resizeCallbacks: (() => void)[] = [];

/** jsdom has no layout: the test says how tall the chat is. */
function setContentHeight(el: HTMLElement, height: number) {
  Object.defineProperty(el, "scrollHeight", { configurable: true, value: height });
}

function Chat({ id }: { id: string }) {
  const { scrollRef, handleChatScroll } = useChatScroll(id, NO_MESSAGES);
  return (
    <div ref={scrollRef} data-testid="scroller" onScroll={handleChatScroll}>
      <div>
        <button>details</button>
        <iframe title="visual" />
      </div>
    </div>
  );
}

const LONG: ChatMessage[] = Array.from({ length: 100 }, (_, i) => ({ id: `m${i}`, role: i % 2 ? "assistant" : "user", content: `message ${i}` }) as ChatMessage);

function LongChat() {
  const { scrollRef, handleChatScroll, visibleCount } = useChatScroll("long", LONG);
  return (
    <div ref={scrollRef} data-testid="scroller" data-count={visibleCount} onScroll={handleChatScroll}>
      <div />
    </div>
  );
}

function MessagesChat({ messages }: { messages: ChatMessage[] }) {
  const { scrollRef, handleChatScroll } = useChatScroll("sending", messages);
  return (
    <div ref={scrollRef} data-testid="scroller" onScroll={handleChatScroll}>
      <div />
    </div>
  );
}

const msg = (id: string, role: "user" | "assistant", extra: Partial<ChatMessage> = {}) => ({ id, role, content: id, ...extra }) as ChatMessage;
const READ: ChatMessage[] = [msg("q1", "user"), msg("a1", "assistant")];

/** A chat the user scrolled up in to read, then sends `next` (or receives it). */
function sendWhileReading(next: ChatMessage) {
  const view = render(<MessagesChat messages={READ} />);
  const el = view.getByTestId("scroller");
  Object.defineProperty(el, "clientHeight", { configurable: true, value: CLIENT_HEIGHT });
  setContentHeight(el, 2000);
  userScrollsTo(el, 1500);
  userScrollsTo(el, 400);
  setContentHeight(el, 2400);
  view.rerender(<MessagesChat messages={[...READ, next]} />);
  return el.scrollTop;
}

function openChat() {
  const view = render(<Chat id="a" />);
  const el = view.getByTestId("scroller");
  Object.defineProperty(el, "clientHeight", { configurable: true, value: CLIENT_HEIGHT });
  setContentHeight(el, 800);
  return { ...view, el };
}

/** The content took a new height: what ResizeObserver reports after layout. */
function contentResizes(el: HTMLElement, height: number) {
  setContentHeight(el, height);
  act(() => resizeCallbacks.forEach((cb) => cb()));
}

function userScrollsTo(el: HTMLElement, top: number) {
  el.scrollTop = top;
  fireEvent.scroll(el);
}

beforeEach(() => {
  resizeCallbacks = [];
  vi.stubGlobal("ResizeObserver", class {
    private cb: () => void;
    constructor(cb: () => void) { this.cb = cb; resizeCallbacks.push(cb); }
    observe() {}
    disconnect() { resizeCallbacks = resizeCallbacks.filter((c) => c !== this.cb); }
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("useChatScroll", () => {
  it("stays at the end when a visual takes its height after the chat opened", () => {
    const { el } = openChat();
    userScrollsTo(el, 300);
    contentResizes(el, 1900);
    expect(el.scrollTop).toBe(1900);
  });

  it("leaves a user reading above where they are", () => {
    const { el } = openChat();
    userScrollsTo(el, 300);
    userScrollsTo(el, 100);
    contentResizes(el, 1900);
    expect(el.scrollTop).toBe(100);
  });

  it("keeps following when a shrinking visual moves the scroll up to the new end", () => {
    const { el } = openChat();
    userScrollsTo(el, 300);
    // The browser clamps scrollTop by itself when the content gets shorter.
    setContentHeight(el, 700);
    userScrollsTo(el, 200);
    contentResizes(el, 1900);
    expect(el.scrollTop).toBe(1900);
  });

  it("doesn't scroll away from what the user just opened", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const { el, getByText } = openChat();
    userScrollsTo(el, 300);
    fireEvent.click(getByText("details"));
    contentResizes(el, 1200);
    expect(el.scrollTop).toBe(300);
    // Later growth isn't theirs any more.
    vi.advanceTimersByTime(1100);
    contentResizes(el, 1900);
    expect(el.scrollTop).toBe(1900);
  });

  it("doesn't scroll while the user is using a visual", () => {
    const { el, getByTitle } = openChat();
    userScrollsTo(el, 300);
    getByTitle("visual").focus();
    contentResizes(el, 1200);
    expect(el.scrollTop).toBe(300);
  });

  it("follows again in another chat, whatever happened in the previous one", () => {
    const { el, rerender, getByText } = openChat();
    userScrollsTo(el, 300);
    userScrollsTo(el, 100);
    fireEvent.click(getByText("details"));
    rerender(<Chat id="b" />);
    contentResizes(el, 1900);
    expect(el.scrollTop).toBe(1900);
  });

  it("takes a user reading above down to the message they send", () => {
    setAppearance({ scrollOnSend: true });
    expect(sendWhileReading(msg("q2", "user"))).toBe(2400);
  });

  it("leaves a user reading above where they are when sending with Scroll to the bottom on send off", () => {
    setAppearance({ scrollOnSend: false });
    expect(sendWhileReading(msg("q2", "user"))).toBe(400);
    setAppearance({ scrollOnSend: true });
  });

  it("doesn't count what another session or the app adds as sending", () => {
    setAppearance({ scrollOnSend: true });
    expect(sendWhileReading(msg("s1", "user", { fromSession: { id: "x", title: "Other" } }))).toBe(400);
    cleanup();
    expect(sendWhileReading(msg("a2", "assistant"))).toBe(400);
  });

  it("opens a long chat with its last messages and draws more when the user scrolls to the top", () => {
    const view = render(<LongChat />);
    const el = view.getByTestId("scroller");
    Object.defineProperty(el, "clientHeight", { configurable: true, value: CLIENT_HEIGHT });
    setContentHeight(el, 3000);
    expect(el.dataset.count).toBe("20");
    userScrollsTo(el, 2000);
    userScrollsTo(el, 1200);
    expect(el.dataset.count).toBe("20");
    userScrollsTo(el, 100);
    expect(el.dataset.count).toBe("60");
  });

  it("lets the earlier messages go once the user is back at the end for a moment", () => {
    vi.useFakeTimers();
    const view = render(<LongChat />);
    const el = view.getByTestId("scroller");
    Object.defineProperty(el, "clientHeight", { configurable: true, value: CLIENT_HEIGHT });
    setContentHeight(el, 3000);
    userScrollsTo(el, 2000);
    userScrollsTo(el, 100);
    expect(el.dataset.count).toBe("60");
    // Passing by the end and going up again keeps them.
    setContentHeight(el, 9000);
    userScrollsTo(el, 8500);
    act(() => vi.advanceTimersByTime(1000));
    userScrollsTo(el, 4000);
    act(() => vi.advanceTimersByTime(3000));
    expect(el.dataset.count).toBe("60");
    // Staying at the end draws the last messages only.
    userScrollsTo(el, 8500);
    act(() => vi.advanceTimersByTime(2100));
    expect(el.dataset.count).toBe("20");
  });
});
