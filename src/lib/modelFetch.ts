// `fetch` for model APIs through Rust's `model_fetch` (src-tauri/src/model_fetch.rs), which keeps
// one HTTP client for the app's life. tauri-plugin-http built a new client for every request, so
// each step of a turn paid DNS, TCP and TLS again; it also read the body one IPC call per chunk,
// while here Rust pushes each chunk as it arrives.
import { Channel } from "@tauri-apps/api/core";
import { invoke } from "./ipc";

const TAG_CHUNK = 0;
const TAG_END = 1;
const TAG_ERROR = 2;
const TAG_HEAD = 3;

interface Head {
  status: number;
  statusText: string;
  url: string;
  headers: [string, string][];
}

// Ids are unique across the app's windows, which share Rust's table of running requests.
const idBase = Math.floor(Math.random() * 2 ** 31) * 2 ** 20;
let idCounter = 0;
const decoder = new TextDecoder();
const encoder = new TextEncoder();

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

async function requestBody(req: Request, init: RequestInit | undefined): Promise<Uint8Array> {
  const body = init?.body;
  if (typeof body === "string") return encoder.encode(body);
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (!req.body) return new Uint8Array(0);
  return new Uint8Array(await req.arrayBuffer());
}

/** The request's headers as the caller wrote them: `Request` drops the ones the browser
 *  forbids (an empty `Origin` asks Rust to send none), so only what it adds (a body's
 *  content type) comes from it. */
function requestHeaders(req: Request, init: RequestInit | undefined): [string, string][] {
  const headers = new Headers(init?.headers);
  for (const [k, v] of req.headers) if (!headers.has(k)) headers.set(k, v);
  return [...headers.entries()];
}

function nullBody(method: string, status: number): boolean {
  return method === "HEAD" || [101, 103, 204, 205, 304].includes(status);
}

function responseOf(head: Head, body: ReadableStream<Uint8Array> | null): Response {
  const res = new Response(body, { status: head.status, statusText: head.statusText, headers: head.headers });
  // `Response.url` can't be set through the constructor.
  Object.defineProperty(res, "url", { value: head.url });
  return res;
}

export const modelFetch: typeof fetch = async (input, init) => {
  const req = new Request(input, init);
  const signal = req.signal;
  if (signal.aborted) throw abortReason(signal);
  const body = await requestBody(req, init);
  if (signal.aborted) throw abortReason(signal);
  const id = idBase + (idCounter++ % 2 ** 20);

  return new Promise<Response>((resolve, reject) => {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    let gotHead = false;
    let finished = false;
    let started: Promise<unknown> = Promise.resolve();

    const finish = () => {
      finished = true;
      signal.removeEventListener("abort", onAbort);
    };
    // Rust only knows the request once `model_fetch` returned, so the cancel waits for it.
    const cancel = () => {
      if (finished) return;
      finish();
      void started.then(() => invoke("model_fetch_cancel", { id })).catch(() => undefined);
    };
    const fail = (error: unknown) => {
      if (finished) return;
      finish();
      if (!gotHead) reject(error);
      else controller?.error(error);
    };
    function onAbort() {
      const reason = abortReason(signal);
      if (!gotHead) reject(reason);
      else controller?.error(reason);
      cancel();
    }

    const channel = new Channel<ArrayBuffer>((buf) => {
      if (finished) return;
      const bytes = new Uint8Array(buf);
      const tag = bytes[bytes.length - 1];
      const data = bytes.subarray(0, bytes.length - 1);
      if (tag === TAG_CHUNK) {
        controller?.enqueue(data);
      } else if (tag === TAG_HEAD) {
        const head = JSON.parse(decoder.decode(data)) as Head;
        gotHead = true;
        const stream = nullBody(req.method, head.status)
          ? null
          : new ReadableStream<Uint8Array>({
              start: (c) => { controller = c; },
              cancel: () => cancel(),
            });
        resolve(responseOf(head, stream));
      } else if (tag === TAG_END) {
        finish();
        try { controller?.close(); } catch { /* already cancelled by the reader */ }
      } else if (tag === TAG_ERROR) {
        const message = decoder.decode(data);
        // Before the response, like a browser's network error, so callers (the AI SDK) treat
        // it as one and may retry it.
        fail(gotHead ? new Error(message) : new TypeError("fetch failed", { cause: new Error(message) }));
      }
    });

    signal.addEventListener("abort", onAbort, { once: true });
    const config = { id, method: req.method, url: req.url, headers: requestHeaders(req, init), channel: channel.toJSON() };
    started = invoke("model_fetch", body, {
      headers: { "x-model-fetch": encodeURIComponent(JSON.stringify(config)) },
    }).catch((e: unknown) => fail(e instanceof Error ? e : new Error(String(e))));
  });
};
