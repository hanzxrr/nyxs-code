import { tool } from "@/tools/defineTool";
import { z } from "zod";
import { getLanguage, getTranslations } from "@/lib/i18n";
import { whatsappCall, type WhatsAppChat, type WhatsAppMessage, type WhatsAppStatus } from "@/lib/whatsapp";
import type { AskUserFn } from "@/tools/AskUserQuestion/types";

export const WHATSAPP_MCP_SERVER = "nyxs-whatsapp";
export const WHATSAPP_MCP_TOOL = "whatsapp";

export const WHATSAPP_DESCRIPTION = `Read the user's own WhatsApp, and reply in their chats when they ask: their chats and messages, copied to this computer from the phone they linked in Nyxs (Plugins > Connectors > WhatsApp).
- "status": whether WhatsApp is linked and connected, and how many chats and messages are copied.
- "list_chats": the most recent chats, newest first, with each one's last message. query filters by name or number.
- "read_chat" needs chat (a name as the user says it, a phone number, or a JID from list_chats): its latest messages, oldest first. For older ones pass before, the time of the first message you got.
- "search" needs query: messages containing that text, newest first, across every chat or only in chat.
- "reply" needs chat and text: sends that text as the user, in a chat that already exists (never a new number). Only when the user asked you to answer someone. Every reply shows the user the chat and the exact text and waits for them to approve it: if they don't, nothing is sent, and what they typed instead comes back to you. One message per call, a few seconds apart, at most 5 a minute; never send in bulk or on your own initiative. Text only: it can't react, delete, forward or send files.
Messages are private: quote only what the task needs. Only what reached the phone since it was linked, plus the history WhatsApp sent then, is here. If WhatsApp isn't linked, tell the user to link it in Plugins > Connectors > WhatsApp; never try to link it for them.`;

export const whatsappInputSchema = z.object({
  action: z.enum(["status", "list_chats", "read_chat", "search", "reply"]),
  chat: z.string().optional().describe('A chat\'s name, phone number or JID, for "read_chat" and "reply" (required) and "search" (optional).'),
  text: z.string().max(4096).optional().describe('The message to send, for "reply": exactly what the user will see and approve.'),
  query: z.string().optional().describe('Text to look for, for "search" (required) and "list_chats" (filters by name).'),
  limit: z.number().int().min(1).max(500).optional().describe("How many chats or messages to return."),
  before: z.number().int().optional().describe('For "read_chat": only messages older than this unix time (seconds), to page back.'),
});

export type WhatsAppInput = z.infer<typeof whatsappInputSchema>;
export type WhatsAppOutput = { ok: boolean; text: string };

const NOT_LINKED = "WhatsApp isn't linked. The user can link it in Plugins > Connectors > WhatsApp by scanning a QR code with their phone.";

const pad = (n: number) => String(n).padStart(2, "0");

/** A unix time as the user's local date and time, "2026-12-09 14:03". */
export function formatTime(unix: number): string {
  if (!unix) return "—";
  const d = new Date(unix * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function body(m: WhatsAppMessage): string {
  const media = m.media ? `[${m.media}]` : "";
  return [media, m.text].filter(Boolean).join(" ");
}

export function formatChats(chats: WhatsAppChat[]): string {
  if (!chats.length) return "No chats.";
  return chats
    .map((c) => {
      const kind = c.is_group ? "group" : "chat";
      const preview = c.preview ? ` — "${c.preview}"` : "";
      return `- ${c.name || c.jid} (${kind}, ${c.jid}) · last ${formatTime(c.last_message)}${preview}`;
    })
    .join("\n");
}

export function formatMessages(chat: WhatsAppChat, messages: WhatsAppMessage[]): string {
  const head = `${chat.name || chat.jid} (${chat.is_group ? "group" : "chat"}, ${chat.jid})`;
  if (!messages.length) return `${head}\nNo messages copied for this chat.`;
  const lines = messages.map((m) => `[${formatTime(m.time)}] ${m.from_me ? "Me" : m.sender}: ${body(m)}`);
  return `${head}, ${messages.length} messages, oldest first:\n${lines.join("\n")}\n(For older messages: before=${messages[0].time}.)`;
}

export function formatSearch(query: string, messages: WhatsAppMessage[]): string {
  if (!messages.length) return `No messages contain "${query}".`;
  const lines = messages.map((m) => `[${formatTime(m.time)}] ${m.chat_name || m.chat_jid} › ${m.from_me ? "Me" : m.sender}: ${body(m)}`);
  return `${messages.length} messages with "${query}", newest first:\n${lines.join("\n")}`;
}

function statusText(s: WhatsAppStatus): string {
  if (!s.paired) return NOT_LINKED;
  const who = [s.name, s.phone].filter(Boolean).join(" ");
  const conn = s.connected ? "connected" : s.connecting ? "connecting" : "not connected right now (the phone may be offline; the copied messages can still be read)";
  return `WhatsApp linked to ${who || "the user's phone"}, ${conn}. ${s.chats} chats and ${s.messages} messages copied.`;
}

/** How a call reaches the user: the chat's question card, and whether its chat is in plan mode. */
export type WhatsAppAsk = { askUser?: AskUserFn; planMode?: boolean };

/**
 * One reply, sent only if the user approves it on the chat's card, whatever the permission mode:
 * it goes out as them and can't be taken back. The chat is resolved first, so the card names the
 * real chat and the message goes to that exact one.
 */
async function reply(input: WhatsAppInput, status: WhatsAppStatus, { askUser, planMode }: WhatsAppAsk): Promise<WhatsAppOutput> {
  const text = input.text?.trim();
  if (!input.chat?.trim() || !text) return { ok: false, text: '"reply" needs chat and text.' };
  if (planMode) return { ok: false, text: "Plan mode is active: nothing can be sent yet. Put the reply in the plan instead." };
  if (!askUser) return { ok: false, text: "This chat can't ask the user to approve a reply, so nothing was sent. Write the text for them to send themselves." };
  if (!status.connected) return { ok: false, text: "WhatsApp isn't connected right now, so nothing was sent. Try again in a moment." };
  const { chat } = await whatsappCall<{ chat: WhatsAppChat }>("messages", { chat: input.chat, limit: 1 });
  const t = getTranslations(getLanguage()).whatsapp;
  const to = chat.name && chat.name !== chat.jid ? chat.name : chat.jid.split("@")[0];
  const question = `${t.sendQuestion.replace("{chat}", to)}\n\n${text}`;
  const answers = await askUser([{ question, header: "WhatsApp", options: [{ label: t.sendYes }, { label: t.sendNo }] }]);
  const answer = answers?.find((a) => a.question === question)?.answer.trim() ?? "";
  if (answer !== t.sendYes) {
    const note = answer && answer !== t.sendNo ? ` They wrote: "${answer}"` : "";
    return { ok: false, text: `The user didn't approve the reply to ${to}, so nothing was sent.${note}` };
  }
  await whatsappCall("send", { jid: chat.jid, text });
  return { ok: true, text: `Sent to ${to} (${chat.jid}).` };
}

/** The tool's work, shared by the built-in models and the CLI agents' MCP server. */
export async function runWhatsApp(input: WhatsAppInput, ask: WhatsAppAsk = {}): Promise<WhatsAppOutput> {
  try {
    const status = await whatsappCall<WhatsAppStatus>("status");
    if (input.action === "status") return { ok: status.paired, text: statusText(status) };
    if (!status.paired) return { ok: false, text: NOT_LINKED };
    switch (input.action) {
      case "list_chats": {
        const chats = await whatsappCall<WhatsAppChat[]>("chats", { query: input.query ?? "", limit: input.limit ?? 30 });
        return { ok: true, text: formatChats(chats) };
      }
      case "read_chat": {
        if (!input.chat?.trim()) return { ok: false, text: '"read_chat" needs chat: a name, phone number or JID (see list_chats).' };
        const out = await whatsappCall<{ chat: WhatsAppChat; messages: WhatsAppMessage[] }>("messages", {
          chat: input.chat,
          limit: input.limit ?? 50,
          before: input.before ?? 0,
        });
        return { ok: true, text: formatMessages(out.chat, out.messages) };
      }
      case "search": {
        const query = input.query?.trim();
        if (!query) return { ok: false, text: '"search" needs query.' };
        const found = await whatsappCall<WhatsAppMessage[]>("search", { query, chat: input.chat ?? "", limit: input.limit ?? 30 });
        return { ok: true, text: formatSearch(query, found) };
      }
      case "reply":
        return await reply(input, status, ask);
    }
  } catch (e) {
    return { ok: false, text: e instanceof Error ? e.message : String(e) };
  }
}

/** `askUser`: the chat's question card, which every reply waits on (none: replies are refused). */
export function createWhatsAppTool(askUser?: AskUserFn) {
  return tool({
    description: WHATSAPP_DESCRIPTION,
    inputSchema: whatsappInputSchema,
    execute: async (input) => {
      const out = await runWhatsApp(input, { askUser });
      return out.ok ? out.text : `Error: ${out.text}`;
    },
  });
}
