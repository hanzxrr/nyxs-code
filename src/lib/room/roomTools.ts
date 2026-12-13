import { sessionBridge } from "@/lib/sessionBridge";
import { checkSessionLanguage } from "@/lib/sessionLanguage";
import type { SessionToolDef } from "@/lib/sessionTools";
import { postToRoom, roomRefusal, roomTeam } from "./roomPost";
import { ensureRoom, markRoomRead, roomMessages, setRoomAgreement, ROOM_APP, ROOM_USER, type RoomMessage } from "./roomStore";
import { localDateTime } from "@/lib/localDate";

// The project's room as an agent gets it: room_post to write, room_read to look something up.
// What is for it arrives by itself (roomMail.ts), so reading is only for what it needs to know.

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const strings = (v: unknown) => (Array.isArray(v) ? v : v == null ? [] : [v]).map((x) => str(x).trim()).filter(Boolean);

const MAX_POSTS = 8;
const MAX_TEXT = 2000;
const MAX_FOUND = 30;

function roomOf(chat: string | undefined): { chat: string; workspace: string } {
  const workspace = chat ? sessionBridge()?.workspaceOf?.(chat) : null;
  if (!chat || !workspace) throw new Error("The room belongs to a project folder, and this session has none.");
  return { chat, workspace };
}

/** What room_post wrote, as the chat's line shows it. */
export function roomPostDetail(input: unknown): string {
  const posts = (input as { messages?: unknown } | null)?.messages;
  const first = Array.isArray(posts) ? (posts[0] as { text?: unknown } | undefined) : undefined;
  return str(first?.text).replace(/\s+/g, " ").trim().slice(0, 160);
}

/** An agent mentions by id, in `mention`, and some write it in the text too: the room shows it
 *  beside the message as a name, so "@user" goes and "@<session id>" becomes that session's. */
function withNames(text: string, members: { id: string; title: string }[]): string {
  const named = text.replace(new RegExp(`@${ROOM_USER}\\b[,:]?[ \\t]*`, "gi"), "");
  return members.reduce((t, m) => t.replaceAll(`@${m.id}`, `@${m.title}`), named);
}

export const ROOM_POST_TOOL: SessionToolDef = {
  name: "RoomPost",
  mcpName: "room_post",
  description:
    "Write in this project's team room, the group chat its sessions and the user share. It doesn't end or interrupt your turn. " +
    "Mention a session only when you need something from it: a mention reaches it between two steps of its work (or starts it, when it is idle and needs_reply is true); without mentions nobody is interrupted. " +
    "Use it to say in one line what you'll change and in which files when other sessions are working here, to ask or answer another session, to settle who does what, and when you're blocked or done with something others wait for. Not for each step. " +
    "What is for you arrives by itself in a <team-room> message: answer everything it asks in one call, with reply_to. If you and another session don't agree after a couple of messages, mention \"user\" with the choices.",
  inputSchema: {
    type: "object",
    properties: {
      messages: {
        type: "array",
        description: `What to write, usually one message (at most ${MAX_POSTS}): several to answer several at once.`,
        items: {
          type: "object",
          properties: {
            text: { type: "string", description: "The message, short, in the language the user writes to you in: they read the room." },
            mention: { type: "array", items: { type: "string" }, description: "Who it is for: session ids (from room_read or a <team-room> message), or \"user\"." },
            needs_reply: { type: "boolean", description: "True only when you need an answer: it starts an idle session. Default false." },
            reply_to: { type: "string", description: "The id in brackets of the message it answers. Its author gets it without a mention." },
            agreement: { type: "boolean", description: "True when it says what the team agreed (who does what, a rule): every session of the project gets it and keeps to it." },
          },
          required: ["text"],
          additionalProperties: false,
        },
      },
      drop_agreements: { type: "array", items: { type: "string" }, description: "Ids of the sessions' agreements that no longer hold. The user drops their own." },
    },
    required: ["messages"],
    additionalProperties: false,
  },
  readOnly: false,
  // The <team-room> messages ask for it by name: deferred, answering one costs a search first.
  alwaysLoad: true,
  run: async (input, ctx) => {
    const { chat, workspace } = roomOf(ctx.chat);
    const posts = (Array.isArray(input.messages) ? input.messages : []).slice(0, MAX_POSTS) as Record<string, unknown>[];
    const drop = strings(input.drop_agreements);
    if (!posts.length && !drop.length) throw new Error("Pass the messages to write.");
    await ensureRoom(workspace);
    const bridge = sessionBridge();
    const members = new Map((bridge?.members?.(workspace) ?? []).map((m) => [m.id, m]));
    const title = members.get(chat)?.title || chat;
    const drafts = posts.map((p) => {
      const text = withNames(str(p.text), [...members.values()]).trim();
      if (!text) throw new Error("Nothing was sent: a message has no text.");
      if (text.length > MAX_TEXT) throw new Error(`Nothing was sent: a message has ${text.length} characters, and the room takes ${MAX_TEXT}. Say the essential, and where the rest is.`);
      const mentions = strings(p.mention).map((m) => m.replace(/^@/, ""));
      for (const id of mentions) {
        if (id === ROOM_USER || (members.has(id) && id !== chat)) continue;
        throw new Error(`Nothing was sent: ${id === chat ? "you can't mention yourself" : `there's no session "${id}" in this project`}. Sessions: ${roomTeam(workspace).filter((m) => m.id !== chat).map((m) => `${m.id} ("${m.title}")`).join(", ") || "none other"}.`);
      }
      const replyTo = str(p.reply_to).trim().replace(/^\[|\]$/g, "") || undefined;
      const quoted = replyTo ? roomMessages(workspace).find((m) => m.id === replyTo) : undefined;
      if (replyTo && !quoted) throw new Error(`Nothing was sent: there's no message "${replyTo}" in the room.`);
      const to = [...new Set([...mentions, ...(quoted && quoted.from !== ROOM_APP && quoted.from !== chat ? [quoted.from] : [])])];
      return { text, mentions, to, replyTo, needsReply: p.needs_reply === true, agreement: p.agreement === true };
    });
    for (const d of drafts) {
      await checkSessionLanguage(chat, d.text);
      const refused = roomRefusal(roomMessages(workspace), chat, d.to);
      if (refused) throw new Error(refused);
    }
    const denied = ctx.gate ? await ctx.gate("RoomPost", input) : null;
    if (denied) throw new Error(denied);
    const out: string[] = [];
    for (const d of drafts) {
      const m = await postToRoom(workspace, { from: chat, fromTitle: title, text: d.text, mentions: d.mentions, needsReply: d.needsReply, replyTo: d.replyTo, agreement: d.agreement });
      out.push(`Sent [${m.id}].${m.to.map((id) => ` ${reachText(id, bridge?.reach?.(id), m)}`).join("")}`);
    }
    for (const id of drop.map((d) => d.replace(/^\[|\]$/g, ""))) {
      const theirs = roomMessages(workspace).find((m) => m.id === id)?.from === ROOM_USER;
      out.push(theirs ? `[${id}] is the user's: only they drop it.` : (await setRoomAgreement(workspace, id, false)) ? `[${id}] is no longer in force.` : `[${id}] wasn't an agreement in force.`);
    }
    return `${out.join("\n")}\nAnswers arrive by themselves, also after your turn ends: go on with your work, or end your turn if nothing is left. Don't wait for them with a command.`;
  },
};

function reachText(id: string, reach: string | undefined, m: RoomMessage): string {
  if (id === ROOM_USER) return "The user was notified.";
  if (reach === "working") return `${id} gets it at its next pause.`;
  if (reach === "idle") return m.needsReply ? `${id} was idle: it starts on it now.` : `${id} is idle: it gets it in its next turn.`;
  return `${id} can't be started from here: it gets it when the user goes on with it.`;
}

/** A file or a topic's words, all of them in the message, whatever their case. */
function matches(m: RoomMessage, query: string): boolean {
  const text = `${m.text} ${m.fromTitle}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}

export const ROOM_READ_TOOL: SessionToolDef = {
  name: "RoomRead",
  mcpName: "room_read",
  description:
    "Look something up in this project's team room: who is in it and what each session is doing, the agreements in force, and the messages about a topic, a file or a session. " +
    "Messages for you arrive by themselves, so don't call it to check for them: only when you need to know what others said or who to ask.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Words or a file name the messages must have. Leave it out for the latest ones." },
      session_id: { type: "string", description: "Only the messages from or for this session." },
      last: { type: "number", description: `How many messages (default 10, at most ${MAX_FOUND}).` },
    },
    additionalProperties: false,
  },
  readOnly: true,
  run: async (input, ctx) => {
    const { chat, workspace } = roomOf(ctx.chat);
    const list = await ensureRoom(workspace);
    const query = str(input.query).trim();
    const session = str(input.session_id).trim();
    const last = Math.min(MAX_FOUND, Math.max(1, Math.round(Number(input.last)) || 10));
    const found = list.filter((m) => (!query || matches(m, query)) && (!session || m.from === session || m.to.includes(session))).slice(-last);
    const names = new Map((sessionBridge()?.members?.(workspace) ?? []).map((m) => [m.id, m.title]));
    const name = (id: string) => (id === ROOM_USER ? "the user" : id === ROOM_APP ? "Nyxs" : id === chat ? "you" : `"${names.get(id) ?? id}" (${id})`);
    const line = (m: RoomMessage) => `[${m.id}] ${localDateTime(m.createdAt)} ${name(m.from)}${m.to.length ? ` to ${m.to.map(name).join(", ")}` : ""}${m.replyTo ? `, answering [${m.replyTo}]` : ""}: ${m.text}`;
    const team = roomTeam(workspace).map((m) => `- ${m.title} (${m.id})${m.id === chat ? ", you" : m.working ? ", working" : ", idle"}`);
    const agreed = list.filter((m) => m.agreement);
    // Read here, so it doesn't arrive again.
    await markRoomRead(workspace, [...new Set([...found, ...agreed])].filter((m) => m.from !== chat && !m.readBy.includes(chat) && (m.to.includes(chat) || m.agreement)).map((m) => m.id), chat);
    return [
      `Sessions:\n${team.join("\n") || "- only you"}`,
      agreed.length ? `Agreements in force:\n${agreed.map((m) => `- [${m.id}] ${m.text} (${name(m.from)})`).join("\n")}` : "",
      found.length ? `Messages:\n${found.map(line).join("\n")}` : `No messages${query || session ? " match" : " yet"}.`,
    ].filter(Boolean).join("\n\n");
  },
};

export const ROOM_TOOLS: SessionToolDef[] = [ROOM_POST_TOOL, ROOM_READ_TOOL];

/** The sessions a room_post call asks something of by name, for the permission check. */
export function roomPostAsks(input: unknown): string[] {
  const posts = (input as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(posts)) return [];
  return posts.flatMap((p: Record<string, unknown> | null) => (p?.needs_reply === true ? strings(p.mention).map((m) => m.replace(/^@/, "")) : [])).filter((id) => id !== ROOM_USER);
}
