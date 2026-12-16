/** The files behind a project's sessions and the chats' own copies, with the rules the backend keeps
 *  (src-tauri/src/agent/sessions.rs and account.rs): the stamp a save must know, the marks of deleted
 *  sessions, the trash, the meta's compare-and-write and the paged reads. One disk can serve several
 *  windows. */
import { savedChat } from "./savedChat";

interface DiskFile {
  text: string;
  mtime: number;
}

interface Stamp {
  len: number;
  mtime: number;
}

type Args = Record<string, unknown>;

const stampOf = (f: DiskFile | undefined): Stamp | null => (f ? { len: Buffer.byteLength(f.text), mtime: f.mtime } : null);

/** A meta's version, as `meta_version` gives it: "" for none, else changed by any change of its text. */
const versionOf = (text: string): string => {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  return text ? `${text.length}-${h >>> 0}` : "";
};

export class SessionDisk {
  transcripts = new Map<string, DiskFile>();
  metas = new Map<string, string>();
  deleted = new Set<string>();
  trash = new Map<string, { transcript?: DiskFile; meta?: string }>();
  /** The chats' own copies (`nyxs_save_chat`), by id, and their index. */
  chats = new Map<string, string>();
  index = "";
  /** Commands that fail, as on a full disk or a machine that's off. */
  failing = new Set<string>();
  /** What a command waits for before it runs. */
  held = new Map<string, Promise<void>>();
  /** The commands that changed a file, in order. */
  writes: string[] = [];
  /** Every command asked for, whatever came of it. */
  asked: string[] = [];
  /** How much text each save of a transcript sent, in characters. */
  sent: number[] = [];
  /** How much text each save of a meta sent, in characters. */
  metaSent: number[] = [];
  /** The transcripts the backend still has in memory as it wrote them, with their stamp. */
  kept = new Map<string, Stamp>();
  /** The most lines a page holds, under what the app asks for. */
  pageLines = Infinity;
  private clock = 1000;

  /** Writes a transcript as something other than the app does: another PC, a crash halfway. */
  put(id: string, text: string): void {
    this.transcripts.set(id, { text, mtime: ++this.clock });
  }

  text(id: string): string | undefined {
    return this.transcripts.get(id)?.text;
  }

  /** The messages in a session's transcript. Throws on a line that isn't whole. */
  messages(id: string): { id: string; content: string }[] {
    return (this.text(id) ?? "").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { id: string; content: string });
  }

  /** Holds a command back until the returned function is called. */
  hold(cmd: string): () => void {
    let release = () => {};
    this.held.set(cmd, new Promise<void>((r) => { release = r; }));
    return () => {
      this.held.delete(cmd);
      release();
    };
  }

  invoke = async (cmd: string, args: Args = {}, options?: { headers?: unknown }): Promise<unknown> => {
    const chat = cmd === "nyxs_save_chat" ? savedChat(args, options) : null;
    const id = chat ? chat.id : String(args.sessionId ?? args.id ?? "");
    this.asked.push(`${cmd} ${id}`);
    // Every command answers later, so those of two windows mix.
    await Promise.resolve();
    await this.held.get(cmd);
    if (this.failing.has(cmd)) throw new Error(`${cmd}: no space left on device`);
    // What follows has no wait in it: the backend runs each one under the session's lock.
    switch (cmd) {
      case "nyxs_session_write_transcript":
        this.sent.push(String(args.content).length);
        return this.writeTranscript(id, String(args.content), args.known as Stamp | null);
      case "nyxs_session_write_tail":
        this.sent.push(String(args.tail).length);
        return this.writeTail(id, Number(args.keep), String(args.tail), args.known as Stamp);
      case "nyxs_session_write_meta":
        if (this.deleted.has(id)) return true;
        if (args.expected !== undefined && args.expected !== (this.metas.get(id) ?? "")) return false;
        this.metas.set(id, String(args.json));
        this.writes.push(`meta ${id}`);
        return true;
      case "nyxs_session_save_meta": {
        if (this.deleted.has(id)) return { written: true, version: null };
        const now = this.metas.get(id) ?? "";
        if (args.version !== versionOf(now)) return { written: false, version: null };
        const next = JSON.parse(String(args.json)) as Record<string, unknown>;
        const history = now ? (JSON.parse(now) as Record<string, unknown>).fileHistory : undefined;
        if (args.keepFileHistory && history !== undefined && !("fileHistory" in next)) next.fileHistory = history;
        const text = JSON.stringify(next, null, 2);
        this.metas.set(id, text);
        this.writes.push(`meta ${id}`);
        this.metaSent.push(String(args.json).length);
        return { written: true, version: versionOf(text) };
      }
      case "nyxs_session_read":
        return { transcript: this.text(id) ?? "", meta: this.metas.get(id) ?? "", error: null, dir: "C:/data" };
      case "nyxs_session_read_meta": {
        const meta = this.metas.get(id) ?? "";
        let shown = meta;
        if (args.slim && meta) {
          try {
            const { fileHistory: _history, ...rest } = JSON.parse(meta) as Record<string, unknown>;
            shown = JSON.stringify(rest);
          } catch {
            // Sent whole, for the app to find it unreadable.
          }
        }
        return {
          transcript: "", meta: shown, error: null, dir: "C:/data", version: versionOf(meta),
          ...(args.withStamp ? { stamp: stampOf(this.transcripts.get(id)) } : {}),
        };
      }
      case "nyxs_session_read_tail":
        return this.page(id, null, Number(args.limit));
      case "nyxs_session_read_before":
        return this.page(id, { cursor: Number(args.cursor), len: Number(args.len), mtime: Number(args.mtime) }, Number(args.limit));
      case "nyxs_session_delete": {
        this.deleted.add(id);
        this.kept.delete(id);
        const transcript = this.transcripts.get(id);
        const meta = this.metas.get(id);
        if (transcript || meta !== undefined) this.trash.set(id, { transcript, meta });
        this.transcripts.delete(id);
        this.metas.delete(id);
        this.writes.push(`delete ${id}`);
        return null;
      }
      case "nyxs_session_restore": {
        const kept = this.trash.get(id);
        if (!kept?.transcript) return false;
        this.deleted.delete(id);
        this.transcripts.set(id, kept.transcript);
        if (kept.meta !== undefined) this.metas.set(id, kept.meta);
        this.trash.delete(id);
        this.writes.push(`restore ${id}`);
        return true;
      }
      case "nyxs_list_sessions":
        return [...this.transcripts]
          .filter(([sid]) => !this.deleted.has(sid))
          .map(([sid, f]) => ({ id: sid, meta: this.metas.get(sid) ?? "", modifiedAt: f.mtime, messageCount: f.text.split("\n").length - 1, gitBranch: null }));
      case "nyxs_load_chat_index":
        return this.index;
      case "nyxs_save_chat_index":
        this.index = String(args.json);
        return null;
      case "nyxs_load_chat":
        return new TextEncoder().encode(this.chats.get(id) ?? "").buffer;
      case "nyxs_save_chat":
        this.chats.set(id, chat!.json);
        this.writes.push(`chat ${id}`);
        return null;
      case "nyxs_load_chats":
        return "";
      case "room_list":
        return [];
      default:
        throw new Error(`unexpected command ${cmd}`);
    }
  };

  private writeTail(id: string, keep: number, tail: string, known: Stamp) {
    if (this.deleted.has(id)) return { stamp: null, changedElsewhere: false, needsWhole: false };
    const mine = this.kept.get(id);
    const now = stampOf(this.transcripts.get(id));
    const same = (s: Stamp | null | undefined) => s?.len === known.len && s.mtime === known.mtime;
    const lines = (this.text(id) ?? "").split("\n").slice(0, -1);
    if (!same(mine) || !same(now) || keep < 1 || keep > lines.length || (tail && !tail.endsWith("\n"))) {
      this.kept.delete(id);
      return { stamp: null, changedElsewhere: false, needsWhole: true };
    }
    return { ...this.writeTranscript(id, lines.slice(0, keep).map((l) => `${l}\n`).join("") + tail, known), needsWhole: false };
  }

  private writeTranscript(id: string, content: string, known: Stamp | null) {
    if (this.deleted.has(id)) return { stamp: null, changedElsewhere: false };
    const file = this.transcripts.get(id);
    const now = stampOf(file);
    // The same content leaves the file, and the time Recents sorts by, as they are.
    if (file && now && file.text === content) {
      this.kept.set(id, now);
      return { stamp: now, changedElsewhere: false };
    }
    if (now && now.len > 0 && (known?.len !== now.len || known.mtime !== now.mtime)) return { stamp: null, changedElsewhere: true };
    this.put(id, content);
    this.writes.push(`transcript ${id}`);
    const stamp = stampOf(this.transcripts.get(id))!;
    this.kept.set(id, stamp);
    return { stamp, changedElsewhere: false };
  }

  private page(id: string, before: { cursor: number; len: number; mtime: number } | null, limit: number) {
    const file = this.transcripts.get(id);
    const now = stampOf(file);
    if (!file || !now) {
      if (before) throw new Error("The session changed while it was read");
      return { lines: [], start: 0, len: 0, mtime: 0 };
    }
    if (before && (before.len !== now.len || before.mtime !== now.mtime)) throw new Error("The session changed while it was read");
    const bytes = Buffer.from(file.text).subarray(0, before?.cursor ?? now.len);
    const most = Math.min(limit, this.pageLines);
    let start = 0;
    let found = 0;
    for (let i = bytes.length - 2; i >= 0; i--) {
      if (bytes[i] !== 10 || ++found < most) continue;
      start = i + 1;
      break;
    }
    return { lines: bytes.subarray(start).toString().split("\n").filter((l) => l.trim()), start, ...now };
  }
}
