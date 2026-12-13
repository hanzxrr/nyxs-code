import { sessionBridge } from "@/lib/sessionBridge";
import { getLanguage, getTranslations } from "@/lib/i18n";
import { notifyQuestion } from "@/lib/notify";
import { normActivityPath } from "@/lib/fileActivity";
import { deliverRoomMessage } from "./roomMail";
import { addRoomMessage, ensureRoom, roomMessages, ROOM_APP, ROOM_USER, type RoomMessage } from "./roomStore";

// Writing in a project's room: the user from its view, an agent with room_post, and Nyxs itself
// when two sessions edit one file.

export interface RoomMember {
  id: string;
  title: string;
  working: boolean;
  modifiedAt: number;
}

const DAY = 24 * 60 * 60_000;
const MAX_MEMBERS = 12;

/** The sessions the team is made of: the ones at work and the ones used in the last day, so `@all`
 *  doesn't start every old conversation of the project. The ones at work go first. */
export function roomTeam(workspace: string, now = Date.now()): RoomMember[] {
  return (sessionBridge()?.members?.(workspace) ?? [])
    .filter((m) => m.working || now - m.modifiedAt < DAY)
    .sort((a, b) => Number(b.working) - Number(a.working) || b.modifiedAt - a.modifiedAt)
    .slice(0, MAX_MEMBERS);
}

/** Back-and-forth between two sessions, without the user writing, before they have to ask them. */
const ROUND_LIMIT = 6;
const ROUND_MS = 15 * 60_000;
/** Messages one session may write in a minute. */
const RATE_LIMIT = 10;

/** Why `from`'s agent may not write this now, or null when it can. */
export function roomRefusal(list: RoomMessage[], from: string, to: string[], now = Date.now()): string | null {
  if (list.filter((m) => m.from === from && now - m.createdAt < 60_000).length >= RATE_LIMIT) {
    return "Not sent: too many messages in a minute. Write fewer, fuller ones.";
  }
  // Writing to the user is the way out, so it always goes.
  if (to.includes(ROOM_USER)) return null;
  const spoke = list.filter((m) => m.from === ROOM_USER).at(-1)?.createdAt ?? 0;
  const recent = list.filter((m) => m.createdAt > spoke && now - m.createdAt < ROUND_MS);
  for (const other of to) {
    const between = recent.filter((m) => (m.from === from && m.to.includes(other)) || (m.from === other && m.to.includes(from)));
    if (between.length >= ROUND_LIMIT && between.some((m) => m.from === other)) {
      return `Not sent: you and ${other} have gone back and forth ${ROUND_LIMIT} times without settling it. Write to the user instead (mention "user") with the choices in one message, and go on with what doesn't depend on it.`;
    }
  }
  return null;
}

const ID_CHARS = "abcdefghijkmnpqrstuvwxyz23456789";
function newId(list: RoomMessage[]): string {
  for (;;) {
    // Short, as agents copy it to say what they answer.
    const id = `m${Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => ID_CHARS[b % ID_CHARS.length]).join("")}`;
    if (!list.some((m) => m.id === id)) return id;
  }
}

export interface RoomDraft {
  from: string;
  fromTitle: string;
  text: string;
  mentions: string[];
  needsReply: boolean;
  replyTo?: string;
  agreement?: boolean;
}

/** Writes a message in the room and hands it to whoever it is for. */
export async function postToRoom(workspace: string, draft: RoomDraft): Promise<RoomMessage> {
  const list = await ensureRoom(workspace);
  const text = draft.text.trim();
  if (!text) throw new Error("A message needs a text.");
  const quoted = draft.replyTo ? list.find((m) => m.id === draft.replyTo) : undefined;
  const to = new Set(draft.mentions);
  // A reply is for whoever wrote what it answers, mentioned or not.
  if (quoted && quoted.from !== ROOM_APP) to.add(quoted.from);
  to.delete(draft.from);
  const message: RoomMessage = {
    id: newId(list),
    from: draft.from,
    fromTitle: draft.fromTitle,
    text,
    to: [...to],
    needsReply: draft.needsReply && to.size > 0,
    ...(quoted ? { replyTo: quoted.id } : {}),
    ...(draft.agreement ? { agreement: true } : {}),
    readBy: [],
    createdAt: Date.now(),
  };
  await addRoomMessage(workspace, message);
  deliverRoomMessage(workspace, message);
  // An answer to the user only leaves the dot on the room's button.
  if (to.has(ROOM_USER) && message.needsReply) void notifyQuestion(text, draft.from);
  return message;
}

/** The mentions written in a text ("@Title", "@all"), longest titles first so "@Menus" isn't found
 *  inside "@Menus and colours". */
export function mentionsIn(text: string, sessions: { id: string; title: string }[], all: string): { ids: string[]; everyone: boolean; parts: { text: string; mention?: boolean }[] } {
  const names = [...sessions.map((m) => ({ id: m.id, title: m.title })), { id: "*", title: all }].filter((m) => m.title.trim()).sort((a, b) => b.title.length - a.title.length);
  const ids = new Set<string>();
  const parts: { text: string; mention?: boolean }[] = [];
  let everyone = false;
  let plain = "";
  for (let i = 0; i < text.length; ) {
    const hit = text[i] === "@" && !/[\p{L}\p{N}]/u.test(text[i - 1] ?? "") ? names.find((n) => text.slice(i + 1, i + 1 + n.title.length).toLowerCase() === n.title.toLowerCase() && !/[\p{L}\p{N}]/u.test(text[i + 1 + n.title.length] ?? "")) : undefined;
    if (!hit) {
      plain += text[i++];
      continue;
    }
    if (plain) parts.push({ text: plain });
    plain = "";
    parts.push({ text: text.slice(i, i + 1 + hit.title.length), mention: true });
    if (hit.id === "*") everyone = true;
    else ids.add(hit.id);
    i += 1 + hit.title.length;
  }
  if (plain) parts.push({ text: plain });
  return { ids: [...ids], everyone, parts };
}

/** What the user wrote in the room's view. A mention asks for an answer; without one nobody is
 *  interrupted. `picked`: the sessions taken from the `@` menu, which tell two with one title apart. */
export function postAsUser(workspace: string, text: string, replyTo?: string, picked: string[] = []): Promise<RoomMessage> {
  const members = [...(sessionBridge()?.members?.(workspace) ?? [])].sort((a, b) => Number(picked.includes(b.id)) - Number(picked.includes(a.id)));
  const { ids, everyone } = mentionsIn(text, members, getTranslations(getLanguage()).room.everyone);
  // `@all` is the team, not every session the project ever had.
  const mentions = everyone ? [...new Set([...ids, ...roomTeam(workspace).map((m) => m.id)])] : ids;
  return postToRoom(workspace, { from: ROOM_USER, fromTitle: "", text, mentions, needsReply: true, replyTo });
}

/** Files two sessions were already told about, by room, file and pair. */
const clashes = new Map<string, number>();
const CLASH_MS = 60 * 60_000;

/** `chatId` is editing a file other sessions of the project are editing in their running turns
 *  (`others`, the one that started first in front): they are told, once an hour per file. */
export async function tellSameFile(workspace: string, chatId: string, path: string, others: string[], now = Date.now()): Promise<void> {
  const members = new Map((sessionBridge()?.members?.(workspace) ?? []).map((m) => [m.id, m]));
  const me = members.get(chatId);
  const first = others.map((id) => members.get(id)).find((m) => m && m.id !== chatId);
  if (!me || !first) return;
  const file = normActivityPath(path);
  const key = [workspace, file, ...[chatId, first.id].sort()].join("\n");
  if (now - (clashes.get(key) ?? -Infinity) < CLASH_MS) return;
  clashes.set(key, now);
  const root = `${normActivityPath(workspace).replace(/\/+$/, "")}/`;
  const shown = file.startsWith(root) ? path.replace(/\\/g, "/").replace(/\/+/g, "/").slice(root.length) : path;
  const t = getTranslations(getLanguage()).room;
  const text = t.sameFile.replaceAll("{first}", `@${first.title}`).replaceAll("{second}", `@${me.title}`).replaceAll("{file}", `\`${shown}\``);
  await postToRoom(workspace, { from: ROOM_APP, fromTitle: "Nyxs", text, mentions: [first.id, chatId], needsReply: false });
}

/** The user hasn't seen a message that mentions them. */
export function unseenByUser(workspace: string, seenAt: number): boolean {
  return roomMessages(workspace).some((m) => m.to.includes(ROOM_USER) && m.createdAt > seenAt);
}

export function resetRoomPostForTests(): void {
  clashes.clear();
}
