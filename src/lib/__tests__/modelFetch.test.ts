import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { cmd: string; args: unknown; options?: { headers: Record<string, string> } }[] = [];
let onMessage: ((buf: ArrayBuffer) => void) | undefined;

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    constructor(cb: (buf: ArrayBuffer) => void) {
      onMessage = cb;
    }
    toJSON() {
      return "__CHANNEL__:7";
    }
  },
}));
vi.mock("../ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: unknown, options?: { headers: Record<string, string> }) => {
    calls.push({ cmd, args, options });
  }),
}));

const { modelFetch } = await import("../modelFetch");

const enc = new TextEncoder();
function send(tag: number, data: Uint8Array | string = new Uint8Array(0)) {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  const out = new Uint8Array(bytes.length + 1);
  out.set(bytes);
  out[bytes.length] = tag;
  onMessage!(out.buffer);
}
const head = (status = 200) => JSON.stringify({ status, statusText: "OK", url: "https://api.example.com/v1/x", headers: [["content-type", "text/event-stream"]] });
const tick = () => new Promise((r) => setTimeout(r, 0));
function config() {
  return JSON.parse(decodeURIComponent(calls[0].options!.headers["x-model-fetch"])) as { id: number; method: string; url: string; headers: [string, string][]; channel: string };
}

beforeEach(() => {
  calls.length = 0;
  onMessage = undefined;
});

describe("modelFetch", () => {
  it("sends the body raw with the caller's headers, and streams the answer", async () => {
    const pending = modelFetch("https://api.example.com/v1/x", {
      method: "POST",
      headers: { "content-type": "application/json", Origin: "" },
      body: '{"a":1}',
    });
    await tick();
    const cfg = config();
    expect(calls[0].cmd).toBe("model_fetch");
    expect(new TextDecoder().decode(calls[0].args as Uint8Array)).toBe('{"a":1}');
    expect(cfg.method).toBe("POST");
    expect(cfg.channel).toBe("__CHANNEL__:7");
    expect(cfg.headers).toContainEqual(["origin", ""]);
    send(3, head());
    const res = await pending;
    expect(res.status).toBe(200);
    expect(res.url).toBe("https://api.example.com/v1/x");
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    send(0, "data: 1\n\n");
    send(0, "data: 2\n\n");
    send(1);
    expect(await res.text()).toBe("data: 1\n\ndata: 2\n\n");
  });

  it("rejects like a network error when the request never got an answer", async () => {
    const pending = modelFetch("https://api.example.com/v1/x", { method: "POST", body: "{}" });
    await tick();
    send(2, "error sending request for url (https://api.example.com/v1/x): dns error");
    const err = await pending.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TypeError);
    expect((err as TypeError).message).toBe("fetch failed");
    expect(((err as TypeError).cause as Error).message).toMatch(/error sending request/);
  });

  it("errors the body when the stream breaks after the head", async () => {
    const pending = modelFetch("https://api.example.com/v1/x", { method: "POST", body: "{}" });
    await tick();
    send(3, head());
    const res = await pending;
    send(0, "data: 1\n\n");
    send(2, "error decoding response body");
    await expect(res.text()).rejects.toThrow(/error decoding response body/);
  });

  it("cancels the request in Rust when aborted", async () => {
    const ctl = new AbortController();
    const pending = modelFetch("https://api.example.com/v1/x", { method: "POST", body: "{}", signal: ctl.signal });
    await tick();
    const { id } = config();
    ctl.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await tick();
    expect(calls.some((c) => c.cmd === "model_fetch_cancel" && (c.args as { id: number }).id === id)).toBe(true);
    // Whatever Rust still sends is ignored.
    send(3, head());
  });

  it("cancels in Rust when the reader stops reading", async () => {
    const pending = modelFetch("https://api.example.com/v1/x", { method: "POST", body: "{}" });
    await tick();
    send(3, head());
    const res = await pending;
    await res.body!.cancel();
    await tick();
    expect(calls.some((c) => c.cmd === "model_fetch_cancel")).toBe(true);
  });

  it("gives a body-less status no body", async () => {
    const pending = modelFetch("https://api.example.com/v1/x", { method: "DELETE" });
    await tick();
    send(3, head(204));
    const res = await pending;
    expect(res.body).toBeNull();
    send(1);
  });
});
