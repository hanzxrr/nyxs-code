// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CommentComposer, CommentPins } from "@/components/artifacts/design/DesignComments";
import { defaultDesign, type DesignComment } from "@/lib/artifacts/design/model";
import { getTranslations } from "@/lib/i18n";

const t = getTranslations("en-US").design as unknown as Record<string, string>;

const comment = (id: string, x: number, y: number): DesignComment => ({ id, pageId: "page-1", x, y, label: "", text: id, author: "user", at: 1, replies: [] });

describe("comment pins", () => {
  it("gather the ones off screen in edge stacks that jump to the nearest", () => {
    const doc = defaultDesign("D");
    const onJump = vi.fn();
    const comments = [comment("in", 100, 100), comment("far", 3000, 100), comment("near", 1200, 120)];
    render(<CommentPins comments={comments} doc={{ ...doc, comments }} view={{ x: 0, y: 0, zoom: 1 }} size={{ w: 800, h: 600 }} onOpen={() => {}} onJump={onJump} t={t} />);
    // One pin on screen, a stack of two on the right.
    expect(screen.getAllByRole("button", { name: t.commentFromYou })).toHaveLength(1);
    const stack = screen.getByRole("button", { name: t.edgeStack.replace("{count}", "2").replace("{side}", t.side_right) });
    fireEvent.click(stack);
    expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ id: "near" }));
  });

  it("move their comment box with its handle, by keyboard too", () => {
    render(<CommentComposer draft={{ x: 100, y: 100, label: "Inicio", elements: [], anchor: "artboard", clientX: 0, clientY: 0 }} view={{ x: 0, y: 0, zoom: 1 }} onCancel={() => {}} onPost={() => {}} t={t} />);
    const box = screen.getByRole("dialog", { name: t.addComment });
    const left = parseFloat(box.style.left);
    fireEvent.keyDown(screen.getByRole("button", { name: t.moveCommentBox }), { key: "ArrowRight", shiftKey: true });
    expect(parseFloat(box.style.left)).toBe(left + 40);
    expect(screen.getByRole("button", { name: t.dictateComment })).toBeTruthy();
  });
});
