import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/components/Message";
import { modelHistoryImageKeep, OLD_TOOL_IMAGE_NOTE, withoutOldToolImages } from "@/lib/toolImageHistory";

const JPEG = "A".repeat(200_000);

/** An assistant turn whose tool call took a screenshot (as Computer's or BrowserScreenshot's). */
function screenshotTurn(n: number, kind: "image-data" | "file-data" = "image-data"): ChatMessage {
  return {
    id: `a${n}`,
    role: "assistant",
    content: `step ${n}`,
    responseMessages: [
      { role: "assistant", content: [{ type: "tool-call", toolCallId: `c${n}`, toolName: "Computer", input: { action: "screenshot" } }] },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: `c${n}`,
            toolName: "Computer",
            output: { type: "content", value: [{ type: "text", text: `shot ${n}` }, { type: kind, data: JPEG, mediaType: "image/jpeg" }] },
          },
        ],
      },
    ],
  } as ChatMessage;
}

const images = (msgs: ChatMessage[]) => JSON.stringify(msgs).split(JPEG).length - 1;

describe("withoutOldToolImages", () => {
  it("keeps the latest screenshots and leaves a note for the model in place of the older ones", () => {
    const user: ChatMessage = { id: "u", role: "user", content: "hola", images: [{ name: "mine.png", dataUrl: `data:image/png;base64,${JPEG}` } as never] };
    const chat = [user, ...Array.from({ length: 10 }, (_, i) => screenshotTurn(i, i % 2 ? "file-data" : "image-data"))];
    const saved = withoutOldToolImages(chat, 3);
    // The user's own image stays; of the ten screenshots, the last three.
    expect(images(saved)).toBe(1 + 3);
    expect(JSON.stringify(saved).length).toBeLessThan(JSON.stringify(chat).length / 2);
    const old = saved[1].responseMessages![1] as { content: { output: { value: unknown[] } }[] };
    expect(old.content[0].output.value).toEqual([{ type: "text", text: "shot 0" }, { type: "text", text: OLD_TOOL_IMAGE_NOTE }]);
    expect(saved[10]).toBe(chat[10]);
    // What the chat shows is untouched.
    expect(saved.map((m) => m.content)).toEqual(chat.map((m) => m.content));
  });

  it("returns the same chat when there's nothing to drop", () => {
    const chat = [screenshotTurn(1), screenshotTurn(2)];
    expect(withoutOldToolImages(chat, 3)).toBe(chat);
  });

  it("gives the same copy of a message while what goes of it stays the same", () => {
    const chat = Array.from({ length: 5 }, (_, i) => screenshotTurn(i));
    const first = withoutOldToolImages(chat, 3);
    const again = withoutOldToolImages([...chat], 3);
    expect(again[0]).toBe(first[0]);
    expect(again[1]).toBe(first[1]);
    // A newer screenshot: one more goes, and only the message that loses it is copied again.
    const more = withoutOldToolImages([...chat, screenshotTurn(5)], 3);
    expect(more[0]).toBe(first[0]);
    expect(more[1]).toBe(first[1]);
    expect(more[2]).not.toBe(chat[2]);
    expect(images(more)).toBe(3);
  });

  it("drops the older images of a message first, across its tool results", () => {
    const shot = (id: string, n: number) => ({
      role: "tool",
      content: [{ type: "tool-result", toolCallId: id, toolName: "Computer", output: { type: "content", value: Array.from({ length: n }, (_, k) => ({ type: "image-data", data: `${id}${k}`, mediaType: "image/png" })) } }],
    });
    const m = { id: "a", role: "assistant", content: "", responseMessages: [shot("x", 2), shot("y", 2)] } as ChatMessage;
    const left = (keep: number) =>
      withoutOldToolImages([m], keep)[0].responseMessages!.flatMap((r) =>
        (r as { content: { output: { value: { type: string; data?: string }[] } }[] }).content[0].output.value.map((v) => v.data ?? "-"),
      );
    expect(left(1)).toEqual(["-", "-", "-", "y1"]);
    expect(left(3)).toEqual(["-", "x1", "y0", "y1"]);
    expect(left(4)).toEqual(["x0", "x1", "y0", "y1"]);
  });
});

describe("modelHistoryImageKeep", () => {
  it("lets old screenshots go six at a time, so the history before them stays the same", () => {
    const keeps = Array.from({ length: 16 }, (_, n) => modelHistoryImageKeep(Array.from({ length: n }, (_, i) => screenshotTurn(i))));
    expect(keeps).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 3, 4, 5, 6, 7, 8, 3]);
    // What is dropped only changes when a batch goes: 6 screenshots in a row send the same start.
    const dropped = keeps.map((k, n) => n - k);
    expect(new Set(dropped.slice(9, 15)).size).toBe(1);
  });
});
