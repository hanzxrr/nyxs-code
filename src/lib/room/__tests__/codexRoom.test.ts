import { expect, it, vi } from "vitest";
import type { InboxMessage, TurnInbox } from "@/lib/turnInbox";

// Codex takes a message into its running turn (`turn/steer`) and says when it gets to it, between
// two steps: only then does the reply split. One it refuses is left for the turn's end.

type Json = Record<string, unknown>;
const fake = vi.hoisted(() => ({ channel: null as { onmessage: (e: unknown) => void } | null, onRpc: (_msg: Json) => {} }));

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    onmessage: (message: unknown) => void = () => {};
  },
  invoke: async (cmd: string, args: Json) => {
    if (cmd === "agent_cli_start") {
      fake.channel = args.onEvent as { onmessage: (e: unknown) => void };
      return "C:/work";
    }
    if (cmd === "agent_cli_send") {
      const msg = JSON.parse(args.line as string) as Json;
      queueMicrotask(() => fake.onRpc(msg));
    }
    return undefined;
  },
}));

const { streamCodexCli } = await import("@/lib/codexCli");
const emit = (obj: Json) => fake.channel!.onmessage({ kind: "stdout", line: JSON.stringify(obj) });
const note = (method: string, params: Json) => emit({ method, params: { threadId: "th1", turnId: "tu1", ...params } });
const flush = () => new Promise((r) => setTimeout(r, 0));

async function run(steer: (id: unknown, params: Json) => void) {
  const waiting: InboxMessage[] = [];
  let arrive: () => void = () => undefined;
  const consumed = vi.fn();
  const inbox: TurnInbox = {
    take: () => { throw new Error("what the user queued stays for the next turn"); },
    takeRoom: () => waiting.splice(0),
    consumed,
    onArrive: (fn) => { arrive = fn; return () => undefined; },
    onHurry: () => () => undefined,
  };
  fake.onRpc = (msg) => {
    if (msg.method === "initialize") emit({ id: msg.id, result: {} });
    else if (msg.method === "account/read") emit({ id: msg.id, result: { account: { type: "chatgpt" } } });
    else if (msg.method === "thread/start") emit({ id: msg.id, result: { thread: { id: "th1" } } });
    else if (msg.method === "turn/start") {
      emit({ id: msg.id, result: { turn: { id: "tu1" } } });
      setTimeout(() => { waiting.push({ id: "room-1", text: "<team-room>hi</team-room>" }); arrive(); }, 5);
    } else if (msg.method === "turn/steer") steer(msg.id, msg.params as Json);
    else if (msg.id !== undefined) emit({ id: msg.id, result: {} });
  };
  await streamCodexCli({
    model: { id: "codex-cli:x", apiModel: "x", name: "X", description: "", provider: "codex-cli" },
    history: [{ role: "user", content: "go" }], planMode: false, effort: "low", onChunk: () => undefined, inbox, ephemeral: true,
  });
  return consumed;
}

it("gives the room's mail to the running turn, and counts it once Codex gets to it", async () => {
  const consumed = await run((id, params) => {
    expect(params).toMatchObject({ threadId: "th1", expectedTurnId: "tu1", clientUserMessageId: "room-1", input: [{ type: "text", text: "<team-room>hi</team-room>" }] });
    emit({ id, result: { turnId: "tu1" } });
    void flush().then(() => {
      note("item/started", { item: { type: "userMessage", id: "u2", clientId: "room-1" } });
      note("turn/completed", { turn: { id: "tu1", status: "completed" } });
    });
  });
  expect(consumed).toHaveBeenCalledExactlyOnceWith([{ id: "room-1", text: "<team-room>hi</team-room>" }]);
});

it("leaves the mail unread when Codex doesn't take it", async () => {
  const consumed = await run((id) => {
    emit({ id, error: { code: -32600, message: "no active turn to steer" } });
    void flush().then(() => note("turn/completed", { turn: { id: "tu1", status: "completed" } }));
  });
  expect(consumed).not.toHaveBeenCalled();
});
