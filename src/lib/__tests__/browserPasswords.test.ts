import { describe, it, expect, vi, beforeEach } from "vitest";

const exec = vi.fn();
/** What Rust reads from the browser: the passwords filled in the page (never sent to the app). */
const page = { filled: [] as string[], checked: true };
const passwords = vi.fn(async (text?: string) => ({
  filled: page.filled.length,
  checked: page.checked,
  text: text === undefined ? text : page.filled.reduce((t, p) => t.split(p).join("••••"), text),
}));
const tab = { exec, passwords, navigate: vi.fn(), reload: vi.fn(), info: () => ({ kind: "external", url: "https://accounts.example.com/login" }), bounds: () => null };
vi.mock("@/lib/previewControl", () => ({
  ensurePreview: async () => tab,
  previewForAddress: async () => tab,
  previewWorkspace: () => null,
}));

import { handleBrowserMcp } from "@/lib/browserMcp";
import { BROWSER_TOOLS } from "@/lib/browserTools";
import { lendConnectorAsk } from "@/lib/connectorsMcp";
import { getTranslations } from "@/lib/i18n";
import { checkPermission } from "@/lib/permissions";
import { addBrowserTools } from "@/tools/Browser/tool";
import type { AskQuestion } from "@/tools/AskUserQuestion/types";
import type { ToolContext } from "@/tools/context";
import type { ToolSet } from "ai";

const t = getTranslations("en-US").consent;
const READ = "document.querySelector('input[type=password]').value";

beforeEach(() => {
  exec.mockReset();
  passwords.mockClear();
  page.filled = [];
  page.checked = true;
});

/** The answer the user gives on the chat's question card, and what each card asked. */
function card(answer: string | null) {
  const asked: AskQuestion[] = [];
  const ask = vi.fn(async (qs: AskQuestion[]) => {
    asked.push(...qs);
    return answer === null ? null : [{ question: qs[0].question, answer }];
  });
  return { ask, asked };
}

/** The built-in models' browser tools, with the permission gate of `mode` and the chat's card. */
function builtinTools(mode: "auto" | "skip" | "acceptEdits", askUser?: ToolContext["askUser"]): ToolSet {
  const gate = async (name: string, input: unknown) => checkPermission(name, input, mode, []) === "allow";
  const tools: ToolSet = {};
  addBrowserTools(tools, { allowImages: true, nativeToolImages: true, browserChat: "chat-1", gate, askUser } as unknown as ToolContext);
  return tools;
}

const run = (tools: ToolSet, name: string, input: unknown) =>
  tools[name].execute!(input, { toolCallId: "1", messages: [] }) as Promise<{ text: string }>;

describe("code in a page with a password filled in", () => {
  it("asks the user first in auto mode, and doesn't run when they say no", async () => {
    page.filled = ["hunter22"];
    const { ask, asked } = card(t.passwordDontRun);
    const out = await run(builtinTools("auto", ask), "BrowserEval", { expression: READ });
    expect(ask).toHaveBeenCalledOnce();
    expect(asked[0].question).toContain(t.passwordQuestion.replace("{site}", "accounts.example.com"));
    expect(asked[0].question).toContain(READ);
    expect(asked[0].options.map((o) => o.label)).toEqual([t.passwordRun, t.passwordDontRun]);
    expect(exec).not.toHaveBeenCalled();
    expect(out.text).toMatch(/^Not run/);
  });

  it("asks in every mode, skip permissions too, and runs with the password hidden when allowed", async () => {
    page.filled = ["hunter22"];
    exec.mockResolvedValue('"hunter22"');
    for (const mode of ["skip", "acceptEdits"] as const) {
      const { ask } = card(t.passwordRun);
      const out = await run(builtinTools(mode, ask), "BrowserEval", { expression: READ });
      expect(ask, mode).toHaveBeenCalledOnce();
      expect(out.text).toBe('"••••"');
    }
  });

  it("runs without asking when no password is filled in", async () => {
    exec.mockResolvedValue('"Inicio"');
    const { ask } = card(t.passwordRun);
    const out = await run(builtinTools("auto", ask), "BrowserEval", { expression: "document.title" });
    expect(ask).not.toHaveBeenCalled();
    expect(out.text).toBe('"Inicio"');
  });

  it("isn't run when the chat can't ask", async () => {
    page.filled = ["hunter22"];
    const out = await run(builtinTools("auto"), "BrowserEval", { expression: READ });
    expect(exec).not.toHaveBeenCalled();
    expect(out.text).toMatch(/can't ask the user/);
  });

  it("asks for an eval inside a batch", async () => {
    page.filled = ["hunter22"];
    exec.mockResolvedValue("ok");
    const { ask } = card(t.passwordDontRun);
    const out = await run(builtinTools("auto", ask), "BrowserBatch", { actions: [{ tool: "click", input: { ref: "e1" } }, { tool: "eval", input: { expression: READ } }] });
    expect(ask).toHaveBeenCalledOnce();
    expect(exec.mock.calls.map(([cmd]) => cmd)).toEqual(["click"]);
    expect(out.text).toMatch(/2\. eval: Not run/);
  });

  it("asks a CLI agent's chat too, through the card its turn lends to Nyxs' servers", async () => {
    page.filled = ["hunter22"];
    const { ask } = card(t.passwordDontRun);
    const giveBack = lendConnectorAsk("chat-cli", ask);
    try {
      const res = (await handleBrowserMcp(
        { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "eval", arguments: { expression: READ, frame: "f2" } } },
        "chat-cli",
      )) as { result: { content: { text: string }[] } };
      expect(ask).toHaveBeenCalledOnce();
      expect(exec).not.toHaveBeenCalled();
      expect(res.result.content[0].text).toMatch(/^Not run/);
    } finally {
      giveBack();
    }
  });

  it("can't be run through navigate with a javascript: address", async () => {
    const navigate = BROWSER_TOOLS.find((d) => d.name === "navigate")!;
    for (const url of ["javascript:alert(1)", " JavaScript:void(0)", "java\tscript:alert(1)"]) {
      expect((await navigate.run({ url }, "chat-1")).text, url).toMatch(/use eval/);
    }
    expect(tab.navigate).not.toHaveBeenCalled();
  });

  it("hides a filled password in what the console and the requests return", async () => {
    page.filled = ["hunter22"];
    exec.mockResolvedValue("[log] pw is hunter22");
    const consoleLogs = BROWSER_TOOLS.find((d) => d.name === "console_logs")!;
    expect((await consoleLogs.run({}, "chat-1")).text).toBe("[log] pw is ••••");
    const network = BROWSER_TOOLS.find((d) => d.name === "network")!;
    expect((await network.run({ id: "3" }, "chat-1")).text).toBe("[log] pw is ••••");
  });
});
