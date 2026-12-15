// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ClaudeChatInput } from "@/components/ui/claude-style-chat-input";

vi.mock("@/lib/useSettings", () => ({ useSettings: () => ({ settings: {}, update: vi.fn() }) }));

afterEach(cleanup);
beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

const models = [{ id: "m1", name: "Model" }] as never;
let draft = 0;

function composer(suggestion?: string) {
  const view = render(
    <ClaudeChatInput models={models} selectedModel="m1" onModelChange={() => {}} onSendMessage={vi.fn()} draftKey={`suggestion-${++draft}`} suggestion={suggestion} />,
  );
  const box = view.container.querySelector("textarea")!;
  const tab = () => view.container.querySelector<HTMLButtonElement>('button[aria-keyshortcuts="Tab"]');
  return { box, tab };
}

describe("the next-prompt suggestion in an empty chat box", () => {
  it("has a Tab button that writes it into the box", () => {
    const { box, tab } = composer("run the tests again");
    expect(tab()).not.toBeNull();
    fireEvent.click(tab()!);
    expect(box.value).toBe("run the tests again");
    expect(tab()).toBeNull();
  });

  it("is still taken by the Tab key", () => {
    const { box, tab } = composer("run the tests again");
    fireEvent.keyDown(box, { key: "Tab" });
    expect(box.value).toBe("run the tests again");
    expect(tab()).toBeNull();
  });

  it("shows no button once the user types, or without a suggestion", () => {
    const { box, tab } = composer("run the tests again");
    fireEvent.change(box, { target: { value: "something else" } });
    expect(tab()).toBeNull();
    cleanup();
    expect(composer().tab()).toBeNull();
  });
});
