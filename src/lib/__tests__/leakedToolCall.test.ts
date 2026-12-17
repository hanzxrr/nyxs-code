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

const asCode =
  'Saya cek konteks string itu.\n\n<tool_code>\n<bash>\n<parameter name="command">wc -l _work/x.txt</parameter>\n<parameter name="description">Count</parameter>\n</bash>';

describe("calls left as <tool_code> text", () => {
  it("are found, with or without the <tool_code> tag", () => {
    expect(endsWithLeakedToolCall([{ role: "assistant", content: asCode }])).toBe(true);
    const bare = 'Lanjut.\n<bash>\n<parameter name="command">ls</parameter>\n</bash>';
    expect(endsWithLeakedToolCall([{ role: "assistant", content: bare }])).toBe(true);
  });

  it("are found as an <invoke name=…> block without DeepSeek's markers", () => {
    const invoke =
      'Saya ulang dengan cek URL di setiap langkah.\n\n<invoke name="mcp__playwright__browser_run_code_unsafe">\n<parameter name="code">async (page) => { return page.url(); }</parameter>\n</invoke>';
    expect(endsWithLeakedToolCall([{ role: "assistant", content: invoke }])).toBe(true);
    const [m] = withoutLeakedToolCalls([{ role: "assistant", content: invoke }]);
    expect(m.content).toBe("Saya ulang dengan cek URL di setiap langkah.");
  });

  it("are found when their tags lost their names, and cut from the reply", () => {
    const nameless = "Saya kosongkan cart lalu baca opsi `billingcycle`.\n\n<>: code\n</>";
    expect(endsWithLeakedToolCall([{ role: "assistant", content: nameless }])).toBe(true);
    const [m] = withoutLeakedToolCalls([{ role: "assistant", content: nameless }]);
    expect(m.content).toBe("Saya kosongkan cart lalu baca opsi `billingcycle`.");
    // A generic or a fragment inside a line is not a call.
    expect(endsWithLeakedToolCall([{ role: "assistant", content: "Use `List<>` here, or a fragment <> in JSX." }])).toBe(false);
  });

  it("are not found in an example inside a code block", () => {
    const example = 'The format looks like this:\n\n```xml\n<bash>\n<parameter name="command">ls</parameter>\n</bash>\n```\n';
    expect(endsWithLeakedToolCall([{ role: "assistant", content: example }])).toBe(false);
    expect(JSON.stringify(parseMessage(example).segments)).toContain("parameter name");
  });

  it("leave a reply that talks about the format whole", () => {
    const replies = [
      // In an inline code span, inside a sentence.
      'The format is `<bash><parameter name="command">ls</parameter></bash>` and the rest of the explanation follows.',
      // In a ~~~ fence.
      'Example:\n~~~xml\n<bash>\n<parameter name="command">ls</parameter>\n</bash>\n~~~\nAnd the explanation goes on here.',
      // A line that starts with Java's diamond, with prose after it.
      "In Java:\n<> is the diamond operator and lets the compiler infer the types.\nMore important text.",
      // A block on its own line, with prose after it: an example, not the end of the reply.
      'Write it like this:\n<bash>\n<parameter name="command">ls</parameter>\n</bash>\nThen run the next step.',
    ];
    for (const content of replies) {
      expect(endsWithLeakedToolCall([{ role: "assistant", content }])).toBe(false);
      expect(withoutLeakedToolCalls([{ role: "assistant", content }])[0].content).toBe(content);
      expect(JSON.stringify(parseMessage(content).segments)).toContain(content.slice(-12));
    }
  });

  it("are cut from the reply the model sees again and from the chat", () => {
    const [m] = withoutLeakedToolCalls([{ role: "assistant", content: asCode }]);
    expect(m.content).toBe("Saya cek konteks string itu.");
    const shown = JSON.stringify(parseMessage(asCode).segments);
    expect(shown).toContain("Saya cek konteks");
    expect(shown).not.toContain("tool_code");
    expect(shown).not.toContain("wc -l");
  });
});
