import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  status: { paired: true, connected: true, connecting: false, phone: "+34600111222", name: "Ana", chats: 2, messages: 5 },
  calls: [] as { method: string; params: Record<string, unknown> }[],
  answers: {} as Record<string, unknown>,
}));

vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: { method: string; params: Record<string, unknown> }) => {
    if (cmd !== "whatsapp_call") return null;
    fake.calls.push(args);
    if (args.method === "status") return fake.status;
    if (args.method in fake.answers) return fake.answers[args.method];
    throw new Error(`unexpected ${args.method}`);
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));

const { runWhatsApp, formatTime } = await import("../tool");
const { handleWhatsAppMcp } = await import("@/lib/whatsappMcp");

const t0 = Math.floor(new Date(2026, 11, 9, 14, 3).getTime() / 1000);

beforeEach(() => {
  fake.calls = [];
  fake.answers = {};
  fake.status = { ...fake.status, paired: true };
});

describe("WhatsApp tool", () => {
  it("says how to link when no phone is linked, and reads nothing", async () => {
    fake.status = { ...fake.status, paired: false };
    const out = await runWhatsApp({ action: "list_chats" });
    expect(out.ok).toBe(false);
    expect(out.text).toContain("Plugins > Connectors > WhatsApp");
    expect(fake.calls.map((c) => c.method)).toEqual(["status"]);
  });

  it("lists chats newest first with their last message", async () => {
    fake.answers.chats = [{ jid: "34600333444@s.whatsapp.net", name: "Luis (+34600333444)", is_group: false, last_message: t0, preview: "¿Quedamos mañana?" }];
    const out = await runWhatsApp({ action: "list_chats", query: "luis" });
    expect(out.ok).toBe(true);
    expect(out.text).toContain("Luis (+34600333444) (chat, 34600333444@s.whatsapp.net) · last 2026-12-09 14:03");
    expect(out.text).toContain('"¿Quedamos mañana?"');
    expect(fake.calls[1]).toEqual({ method: "chats", params: { query: "luis", limit: 30 } });
  });

  it("reads a chat oldest first and says how to page back", async () => {
    fake.answers.messages = {
      chat: { jid: "123@g.us", name: "Familia", is_group: true, last_message: t0 + 60 },
      messages: [
        { id: "a", chat_jid: "123@g.us", sender: "Mamá", from_me: false, time: t0, text: "Llegamos a las 8", media: "" },
        { id: "b", chat_jid: "123@g.us", sender: "me", from_me: true, time: t0 + 60, text: "", media: "image" },
      ],
    };
    const out = await runWhatsApp({ action: "read_chat", chat: "Familia" });
    expect(out.text).toContain("Familia (group, 123@g.us), 2 messages, oldest first:");
    expect(out.text).toContain("[2026-12-09 14:03] Mamá: Llegamos a las 8");
    expect(out.text).toContain("[2026-12-09 14:04] Me: [image]");
    expect(out.text).toContain(`before=${t0}`);
  });

  it("needs a chat to read and a query to search", async () => {
    expect((await runWhatsApp({ action: "read_chat" })).ok).toBe(false);
    expect((await runWhatsApp({ action: "search", query: "  " })).ok).toBe(false);
  });

  it("passes a helper error on to the agent", async () => {
    const out = await runWhatsApp({ action: "read_chat", chat: "Nadie" });
    expect(out).toEqual({ ok: false, text: "unexpected messages" });
  });

  it("formats an unknown time as a dash", () => {
    expect(formatTime(0)).toBe("—");
  });
});

describe("WhatsApp replies", () => {
  const luis = { jid: "34600333444@s.whatsapp.net", name: "Luis (+34600333444)", is_group: false, last_message: t0 };
  const labels = async () => {
    const { getLanguage, getTranslations } = await import("@/lib/i18n");
    return getTranslations(getLanguage()).whatsapp;
  };
  const answering = (answer: string | null) =>
    vi.fn(async (qs: { question: string }[]) => (answer === null ? null : [{ question: qs[0].question, answer }]));

  beforeEach(() => {
    fake.status = { ...fake.status, connected: true };
    fake.answers.messages = { chat: luis, messages: [] };
    fake.answers.send = { id: "ABC", time: t0 };
  });

  it("sends the exact text to the resolved chat once the user approves it", async () => {
    const t = await labels();
    const askUser = answering(t.sendYes);
    const out = await runWhatsApp({ action: "reply", chat: "luis", text: "  Llego en 10 minutos  " }, { askUser });
    expect(out).toEqual({ ok: true, text: `Sent to Luis (+34600333444) (${luis.jid}).` });
    const question = askUser.mock.calls[0][0][0].question;
    expect(question).toContain("Luis (+34600333444)");
    expect(question).toContain("Llego en 10 minutos");
    expect(fake.calls.at(-1)).toEqual({ method: "send", params: { jid: luis.jid, text: "Llego en 10 minutos" } });
  });

  it("sends nothing when the user says no or types something else, and passes on what they typed", async () => {
    const t = await labels();
    expect((await runWhatsApp({ action: "reply", chat: "luis", text: "hola" }, { askUser: answering(t.sendNo) })).ok).toBe(false);
    const typed = await runWhatsApp({ action: "reply", chat: "luis", text: "hola" }, { askUser: answering("Dile que mañana") });
    expect(typed.text).toContain('They wrote: "Dile que mañana"');
    expect((await runWhatsApp({ action: "reply", chat: "luis", text: "hola" }, { askUser: answering(null) })).ok).toBe(false);
    expect(fake.calls.some((c) => c.method === "send")).toBe(false);
  });

  it("refuses without a way to ask, in plan mode, or while disconnected", async () => {
    const t = await labels();
    expect((await runWhatsApp({ action: "reply", chat: "luis", text: "hola" })).ok).toBe(false);
    expect((await runWhatsApp({ action: "reply", chat: "luis", text: "hola" }, { askUser: answering(t.sendYes), planMode: true })).ok).toBe(false);
    fake.status = { ...fake.status, connected: false };
    expect((await runWhatsApp({ action: "reply", chat: "luis", text: "hola" }, { askUser: answering(t.sendYes) })).ok).toBe(false);
    expect(fake.calls.some((c) => c.method === "send")).toBe(false);
  });

  it("never asks the permission card on top of its own, and plan mode refuses a reply", async () => {
    const { checkPermission } = await import("@/lib/permissions");
    for (const name of ["WhatsApp", "mcp__nyxs-whatsapp__whatsapp"]) {
      expect(checkPermission(name, { action: "reply" }, "ask", [])).toBe("allow");
      expect(checkPermission(name, { action: "read_chat" }, "ask", [])).toBe("allow");
      expect(checkPermission(name, { action: "reply" }, "plan", [])).toBe("deny");
    }
  });
});

describe("pairing QR", () => {
  it("draws each run of dark modules as one rectangle", async () => {
    const { qrPath } = await import("@/lib/whatsapp");
    expect(qrPath(["0110", "1001"])).toBe("M1 0h2v1h-2zM0 1h1v1h-1zM3 1h1v1h-1z");
  });
});

describe("WhatsApp MCP server", () => {
  it("lists one tool, not read-only since it can reply", async () => {
    const res = (await handleWhatsAppMcp({ jsonrpc: "2.0", id: 1, method: "tools/list" })) as { result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] } };
    expect(res.result.tools.map((t) => t.name)).toEqual(["whatsapp"]);
    expect(res.result.tools[0].annotations.readOnlyHint).toBe(false);
  });

  it("asks on the question card the chat's running turn lent, and refuses without one", async () => {
    const { lendConnectorAsk } = await import("@/lib/connectorsMcp");
    const { getLanguage, getTranslations } = await import("@/lib/i18n");
    fake.answers.messages = { chat: { jid: "1@s.whatsapp.net", name: "Ana", is_group: false, last_message: 0 }, messages: [] };
    fake.answers.send = { id: "X", time: 0 };
    const call = (chat?: string) =>
      handleWhatsAppMcp({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "whatsapp", arguments: { action: "reply", chat: "Ana", text: "ok" } } }, chat) as Promise<{ result: { isError?: boolean } }>;
    expect((await call("chat-1")).result.isError).toBe(true);
    const askUser = vi.fn(async (qs: { question: string }[]) => [{ question: qs[0].question, answer: getTranslations(getLanguage()).whatsapp.sendYes }]);
    const release = lendConnectorAsk("chat-1", askUser);
    try {
      expect((await call("chat-1")).result.isError).toBeUndefined();
      expect(askUser).toHaveBeenCalledTimes(1);
    } finally {
      release();
    }
  });

  it("refuses arguments that don't fit the schema", async () => {
    const res = (await handleWhatsAppMcp({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "whatsapp", arguments: { action: "send" } } })) as { result: { isError?: boolean } };
    expect(res.result.isError).toBe(true);
  });
});
