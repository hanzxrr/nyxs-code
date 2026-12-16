import { describe, it, expect } from "vitest";
import type { ModelMessage } from "ai";
import { endsWithLeakedToolCall, withoutLeakedToolCalls } from "@/lib/leakedToolCall";
import { parseMessage } from "@/components/message/parse";

const leaked = "Saya pulihkan field `de` asli.</｜DSML｜ parameter>\n</｜DSML｜ invoke>\n</｜DSML｜ calls>";

describe("leaked tool calls", () => {
  it("are found only on the pass's last reply", () => {
    expect(endsWithLeakedToolCall([{ role: "assistant", content: [{ type: "text", text: leaked }] }])).toBe(true);
    expect(endsWithLeakedToolCall([{ role: "assistant", content: leaked }, { role: "tool", content: [] }] as ModelMessage[])).toBe(false);
    expect(endsWithLeakedToolCall([{ role: "assistant", content: "Plain answer with <b>html</b>." }])).toBe(false);
  });

  it("are taken out of the replies the model sees again", () => {
    const [m] = withoutLeakedToolCalls([{ role: "assistant", content: [{ type: "text", text: leaked }] }]);
    expect(m.content).toEqual([{ type: "text", text: "Saya pulihkan field `de` asli." }]);
  });

  it("are not shown in the chat", () => {
    const shown = JSON.stringify(parseMessage(leaked).segments);
    expect(shown).toContain("Saya pulihkan field");
    expect(shown).not.toContain("DSML");
  });
});
