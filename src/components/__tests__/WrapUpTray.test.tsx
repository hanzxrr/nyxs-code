// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WrapUpTray } from "@/components/WrapUpTray";
import { Message, type ChatMessage } from "@/components/Message";
import { getTranslations } from "@/lib/i18n";
import { lastWrapUpOf, noteWrapUp, wrapUpStatus } from "@/lib/turnWrapUp";
import { proposalsOf } from "@/lib/proposeTask";
import { withLanguageNote } from "@/lib/slashCommand";

const host = vi.hoisted(() => ({ sent: [] as { chatId: string; text: string; shown?: string }[] }));
vi.mock("@/lib/sessionHost", () => ({
  sendAsUser: (chatId: string, text: string, shown?: string) => (host.sent.push({ chatId, text, shown }), true),
  startSessionWith: () => true,
}));

const t = getTranslations("en-US").wrapUp;
const tc = getTranslations("en-US").chatUi;
afterEach(cleanup);

const reply = {
  id: "a1",
  role: "assistant",
  content: "The cards are done and every test passes on this branch.\n\n⟦TOOL⟧w1⟦SEP⟧WrapUp⟦SEP⟧⟦/TOOL⟧\n\n⟦TOOLEND⟧w1⟦SEP⟧ok⟦/TOOLEND⟧\n\nThe cards are done, and every test passes.",
  toolData: { w1: { name: "WrapUp", detail: "", wrapUp: { recap: "Cards done, tests pass.", question: "Push now?", blocked: true, actions: ["commit"] } } },
} as unknown as ChatMessage;

describe("the turn's wrap-up", () => {
  it("isn't drawn inside the reply, nor is the answer written again after it", () => {
    const { container } = render(<Message message={reply} chatId="c1" />);
    expect(container.textContent).toContain("The cards are done and every test passes on this branch.");
    expect(container.textContent).not.toContain("Cards done, tests pass.");
    expect(container.textContent).not.toContain("The cards are done, and every test passes.");
  });

  it("keeps the final message written after the wrap-up", () => {
    const final = {
      ...reply,
      content: "Checking the tests.\n\n⟦TOOL⟧b1⟦SEP⟧Bash⟦SEP⟧npm test⟦/TOOL⟧\n\n⟦TOOLEND⟧b1⟦SEP⟧ok⟦/TOOLEND⟧\n\n⟦TOOL⟧w1⟦SEP⟧WrapUp⟦SEP⟧⟦/TOOL⟧\n\n⟦TOOLEND⟧w1⟦SEP⟧ok⟦/TOOLEND⟧\n\nFixed: each session keeps its own effort.",
    } as ChatMessage;
    const { container } = render(<Message message={final} chatId="c1" />);
    expect(container.textContent).toContain("Fixed: each session keeps its own effort.");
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

  it("sends a reply it offers as the user's message, with one click", () => {
    host.sent.length = 0;
    render(<WrapUpTray chatId="c3" replyId="a3" wrapUp={{ recap: "Recon done.", question: "Next?", replies: ["lanjut bb-sweep", "lanjut bb-access"] }} />);
    fireEvent.click(screen.getByRole("button", { name: "lanjut bb-access" }));
    expect(host.sent).toEqual([{ chatId: "c3", text: "lanjut bb-access", shown: undefined }]);
    expect(screen.getByRole("button", { name: "lanjut bb-sweep" })).toBeTruthy();
  });

  it("offers the app's next-prompt suggestion as the reply when the wrap-up offers none", () => {
    host.sent.length = 0;
    render(<WrapUpTray chatId="c4" replyId="a4" wrapUp={{ recap: "Accounts made." }} suggestion="lanjut provisioning objek B" />);
    fireEvent.click(screen.getByRole("button", { name: "lanjut provisioning objek B" }));
    expect(host.sent).toEqual([{ chatId: "c4", text: "lanjut provisioning objek B", shown: undefined }]);
  });

  it("prefers the wrap-up's own replies over the suggestion", () => {
    render(<WrapUpTray chatId="c5" replyId="a5" wrapUp={{ recap: "Done.", replies: ["lanjut bb-sweep"] }} suggestion="something else" />);
    expect(screen.getByRole("button", { name: "lanjut bb-sweep" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "something else" })).toBeNull();
  });

  it("is read from the reply's last wrap-up call", () => {
    expect(lastWrapUpOf(reply)?.recap).toBe("Cards done, tests pass.");
    expect(lastWrapUpOf({ role: "user" })).toBeUndefined();
  });
});

describe("the tasks a turn proposed", () => {
  const proposing = {
    id: "a2",
    role: "assistant",
    content: "Done.\n\n⟦TOOL⟧p1⟦SEP⟧ProposeTask⟦SEP⟧Update the site pictures⟦/TOOL⟧\n\n⟦TOOLEND⟧p1⟦SEP⟧ok⟦/TOOLEND⟧",
    toolData: { p1: { name: "ProposeTask", detail: "Update the site pictures", proposal: { title: "Update the site pictures", message: "Long brief: audit 70 pictures, then update them in 10 languages." } } },
  } as unknown as ChatMessage;

  it("show in the turn's card, not between the reply's texts", () => {
    const { container } = render(<Message message={proposing} chatId="c2" />);
    expect(container.textContent).not.toContain(tc.proposalNewSession);
    cleanup();
    render(<WrapUpTray chatId="c2" replyId="a2" proposals={proposalsOf(proposing)} />);
    expect(screen.getByText("Update the site pictures")).toBeTruthy();
    expect(screen.getByRole("button", { name: tc.proposalNewSession })).toBeTruthy();
  });

  it("Do it here shows a short line in the chat and sends the whole task", () => {
    render(<WrapUpTray chatId="c3" replyId="a3" proposals={proposalsOf(proposing)} />);
    fireEvent.click(screen.getByRole("button", { name: tc.proposalDoHere }));
    expect(host.sent.at(-1)).toEqual({ chatId: "c3", text: withLanguageNote("Long brief: audit 70 pictures, then update them in 10 languages."), shown: tc.proposalDoHereShown.replace("{title}", "Update the site pictures") });
  });
});

describe("closing the turn's card", () => {
  it("takes the recap off the session's row in the sidebar", () => {
    noteWrapUp("c4", { recap: "Site pictures updated. Pushed." });
    expect(wrapUpStatus("c4")?.line).toBe("Site pictures updated");
    render(<WrapUpTray chatId="c4" replyId="a4" wrapUp={{ recap: "Site pictures updated. Pushed." }} />);
    fireEvent.click(screen.getByRole("button", { name: t.close }));
    expect(wrapUpStatus("c4")).toBeUndefined();
  });
});
