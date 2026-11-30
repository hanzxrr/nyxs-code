// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { WrapUpTray } from "@/components/WrapUpTray";
import { Message, type ChatMessage } from "@/components/Message";
import { getTranslations } from "@/lib/i18n";
import { lastWrapUpOf } from "@/lib/turnWrapUp";

const t = getTranslations("en-US").wrapUp;
afterEach(cleanup);

const reply = {
  id: "a1",
  role: "assistant",
  content: "First answer.\n\n⟦TOOL⟧w1⟦SEP⟧WrapUp⟦SEP⟧⟦/TOOL⟧\n\n⟦TOOLEND⟧w1⟦SEP⟧ok⟦/TOOLEND⟧\n\nWritten after the wrap-up.",
  toolData: { w1: { name: "WrapUp", detail: "", wrapUp: { recap: "Cards done, tests pass.", question: "Push now?", blocked: true, actions: ["commit"] } } },
} as unknown as ChatMessage;

describe("the turn's wrap-up", () => {
  it("isn't drawn inside the reply", () => {
    const { container } = render(<Message message={reply} chatId="c1" />);
    expect(container.textContent).toContain("Written after the wrap-up.");
    expect(container.textContent).not.toContain("Cards done, tests pass.");
  });

  it("shows over the composer with its question and steps, and stays closed once closed", () => {
    const wrapUp = lastWrapUpOf(reply)!;
    const first = render(<WrapUpTray chatId="c1" replyId="a1" wrapUp={wrapUp} />);
    expect(screen.getByText("Cards done, tests pass.")).toBeTruthy();
    expect(screen.getByText("Push now?")).toBeTruthy();
    expect(screen.getByText(t.blocked)).toBeTruthy();
    expect(screen.getByRole("button", { name: t.commit })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.close }));
    expect(screen.queryByText("Cards done, tests pass.")).toBeNull();
    first.unmount();
    render(<WrapUpTray chatId="c1" replyId="a1" wrapUp={wrapUp} />);
    expect(screen.queryByText("Cards done, tests pass.")).toBeNull();
  });

  it("is read from the reply's last wrap-up call", () => {
    expect(lastWrapUpOf(reply)?.recap).toBe("Cards done, tests pass.");
    expect(lastWrapUpOf({ role: "user" })).toBeUndefined();
  });
});
