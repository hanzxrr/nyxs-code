import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/components/Message";
import { chapterTitle, chaptersOf, isChapterTool, MARK_CHAPTER_TOOL, MAX_CHAPTERS } from "@/lib/chapters";

const reply = (id: string, content: string): ChatMessage => ({ id, role: "assistant", content, createdAt: 0 }) as ChatMessage;
const call = (id: string, name: string, detail: string) => `\n\n⟦TOOL⟧${id}⟦SEP⟧${name}⟦SEP⟧${detail}⟦/TOOL⟧\n\n`;

describe("chapters", () => {
  it("reads the chapters of a conversation in order, without failed calls", () => {
    const messages = [
      { id: "u1", role: "user", content: call("x", "MarkChapter", "Not mine"), createdAt: 0 } as ChatMessage,
      reply("a1", `${call("c1", "MarkChapter", "Research")}Looking…${call("t1", "Read", "a.ts")}${call("c2", "MarkChapter", "Implementation")}`),
      reply("a2", `${call("c3", "MarkChapter", "Broken")}⟦TOOLEND⟧c3⟦SEP⟧err⟦SEP⟧nope⟦/TOOLEND⟧${call("c4", "MarkChapter", "Verification")}`),
    ];
    expect(chaptersOf(messages).map((c) => [c.id, c.messageId, c.title])).toEqual([
      ["c1", "a1", "Research"],
      ["c2", "a1", "Implementation"],
      ["c4", "a2", "Verification"],
    ]);
  });

  it("knows both names and cuts a long title", () => {
    expect(isChapterTool("MarkChapter")).toBe(true);
    expect(isChapterTool("mcp__nyxs-sessions__mark_chapter")).toBe(true);
    expect(isChapterTool("WrapUp")).toBe(false);
    expect(chapterTitle({ title: `  ${"word ".repeat(20)}` }).length).toBeLessThanOrEqual(40);
  });

  it(`refuses more than ${MAX_CHAPTERS} in a session`, async () => {
    for (let i = 0; i < MAX_CHAPTERS; i++) await MARK_CHAPTER_TOOL.run({ title: `Phase ${i}` }, { chat: "s" });
    await expect(MARK_CHAPTER_TOOL.run({ title: "One more" }, { chat: "s" })).rejects.toThrow();
    await expect(MARK_CHAPTER_TOOL.run({ title: "Elsewhere" }, { chat: "other" })).resolves.toContain("Elsewhere");
  });
});
