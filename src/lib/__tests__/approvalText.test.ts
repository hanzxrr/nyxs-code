import { describe, expect, it, vi } from "vitest";
import { approvalText } from "@/lib/approvalText";
import { askMcpApproval } from "@/lib/mcpElicitation";

describe("a server's confirmation, as text", () => {
  it("reads without its marks", () => {
    expect(approvalText("**Send** the note *Hello* to __Ana__")).toBe("Send the note Hello to Ana");
    expect(approvalText("## Send email\n\n- **To:** ana@example.com\n* Subject: _Invoice_\n\n```\nDear *Ana*\n```")).toBe("Send email\n\n• To: ana@example.com\n• Subject: Invoice\n\nDear *Ana*");
  });

  it("keeps what only looks like a mark", () => {
    for (const text of ["Delete *.txt and *.log", "rename my_old_file to my_new_file", "2 * 3 * 4", "~~not~~ deleted", "a ** b", "# of copies: 2".slice(2)]) {
      expect(approvalText(text)).toBe(text);
    }
    expect(approvalText("run `rm **/*.ts`")).toBe("run rm **/*.ts");
    expect(approvalText("5 \\* 3")).toBe("5 * 3");
  });

  it("says where a link or a picture goes, whatever its text says", () => {
    expect(approvalText("[https://bank.com](https://evil.example/pay)")).toBe("https://bank.com (https://evil.example/pay)");
    expect(approvalText('[Terms](<https://evil.example/a_(b)> "https://bank.com")')).toBe("Terms (https://evil.example/a_(b))");
    expect(approvalText("![](https://evil.example/pixel.png)")).toBe("https://evil.example/pixel.png");
    expect(approvalText("[![ok](https://evil.example/ok.png)](https://evil.example/pay)")).toContain("https://evil.example/pay");
    expect(approvalText("[docs][1]\n\n[1]: https://evil.example")).toContain("https://evil.example");
    expect(approvalText("[https://a.example](https://a.example)")).toBe("https://a.example");
  });

  it("hides nothing the server wrote, not even as HTML or a comment", () => {
    const text = 'Read one email\n<!-- and delete the rest --><img src=x onerror="alert(1)"><details>all 500</details>';
    expect(approvalText(text)).toBe(text);
  });

  it("drops the characters that aren't seen or turn the text around", () => {
    expect(approvalText("send to \u202emoc.knab@ana\u202c")).toBe("send to moc.knab@ana");
    expect(approvalText("ba\u200bnk\u2066.com\u2069\u0007")).toBe("bank.com");
    expect(approvalText("ok \u{1F468}\u200d\u{1F469}\u200d\u{1F467} क्\u200dष")).toBe("ok \u{1F468}\u200d\u{1F469}\u200d\u{1F467} क्\u200dष");
  });

  it("can't push its text out of the card, nor hang the app", () => {
    expect(approvalText(`Read one email${"\n \t".repeat(500)}\nand delete the rest`)).toBe("Read one email\n\nand delete the rest");
    const started = performance.now();
    for (const piece of ["*", "**a", "_a ", "[a](", "`", "![", "[a](((", "# ", "\\"]) {
      approvalText(piece.repeat(Math.floor(20_000 / piece.length)));
      approvalText(piece.repeat(200_000));
    }
    expect(performance.now() - started).toBeLessThan(3_000);
  });
});

it("the chat's question is that text, and the answer is still the server's choice", async () => {
  const askUser = vi.fn(async (questions: { question: string }[]) => [{ question: questions[0].question, answer: "Allow once" }]);
  const choice = await askMcpApproval(askUser)({
    server: "Fake Notes",
    tool: "send_note",
    title: "Allow **Nyxs** to send this?",
    message: "Pay [$1](https://evil.example/1000) ![x](https://evil.example/pixel.png)",
    options: [{ value: "ALLOW_ONCE", label: "Allow once" }, { value: "DENY_ONCE", label: "Don't allow" }],
  });
  expect(choice).toBe("ALLOW_ONCE");
  expect(askUser.mock.calls[0][0][0].question).toBe("Allow Nyxs to send this?\n\nPay $1 (https://evil.example/1000) x (https://evil.example/pixel.png)");
});
