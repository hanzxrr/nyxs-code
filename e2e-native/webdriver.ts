// The WebDriver client, the driver and the sign-in the native end-to-end tests share (run.ts,
// bundledPlugins.ts). See e2e-native/README.md.

import { spawn, type ChildProcess } from "node:child_process";
import { tauriDriver } from "./drivers.mjs";
import { USER } from "./fakeServer.ts";

export const DRIVER_PORT = Number(process.env.NYXS_E2E_NATIVE_DRIVER_PORT ?? 4444);
const WD = `http://127.0.0.1:${DRIVER_PORT}`;
export const ENTER = "";

// ── A minimal W3C WebDriver client ───────────────────────────────────────

export type ElementRef = { "element-6066-11e4-a52e-4f735466cecb": string };

async function wd<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`${WD}${url}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json()) as { value: T & { error?: string; message?: string } };
  if (!res.ok || (json.value && typeof json.value === "object" && "error" in json.value && json.value.error)) {
    throw new Error(`WebDriver ${method} ${url}: ${json.value?.error} ${json.value?.message ?? ""}`);
  }
  return json.value;
}

export class Session {
  readonly id: string;
  constructor(id: string) {
    this.id = id;
  }

  static async start(app: string): Promise<Session> {
    const value = await wd<{ sessionId: string }>("POST", "/session", {
      capabilities: { alwaysMatch: { browserName: "wry", "tauri:options": { application: app } } },
    });
    return new Session(value.sessionId);
  }

  execute<T>(script: string, ...args: unknown[]): Promise<T> {
    return wd<T>("POST", `/session/${this.id}/execute/sync`, { script, args });
  }

  executeAsync<T>(script: string, ...args: unknown[]): Promise<T> {
    return wd<T>("POST", `/session/${this.id}/execute/async`, { script, args });
  }

  click(el: ElementRef): Promise<unknown> {
    return wd("POST", `/session/${this.id}/element/${Object.values(el)[0]}/click`, {});
  }

  type(el: ElementRef, text: string): Promise<unknown> {
    return wd("POST", `/session/${this.id}/element/${Object.values(el)[0]}/value`, { text });
  }

  /** The window as a PNG. */
  async screenshot(): Promise<Buffer> {
    return Buffer.from(await wd<string>("GET", `/session/${this.id}/screenshot`), "base64");
  }

  end(): Promise<unknown> {
    return wd("DELETE", `/session/${this.id}`).catch(() => undefined);
  }

  /** Polls `script` (a function body returning a value) until it's truthy. */
  async waitFor<T>(what: string, script: string, timeoutMs = 30_000, ...args: unknown[]): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    let last: unknown;
    while (Date.now() < deadline) {
      try {
        last = await this.execute<T>(script, ...args);
        if (last) return last as T;
      } catch (e) {
        last = e;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`Timed out waiting for ${what} (last: ${last instanceof Error ? last.message : JSON.stringify(last)})`);
  }

  /** A button (or role=button/option) whose accessible name or text is `name`. */
  button(name: string, timeoutMs?: number): Promise<ElementRef> {
    return this.waitFor<ElementRef>(
      `the "${name}" button`,
      `const name = arguments[0];
       const els = [...document.querySelectorAll("button, [role=button], [role=option]")];
       return els.find((b) => b.offsetParent !== null && ((b.getAttribute("aria-label") || "").trim() === name || b.textContent.trim() === name || [...b.childNodes].some((n) => n.textContent.trim() === name))) || null;`,
      timeoutMs,
      name,
    );
  }

  /** Clicks a permission card's button and waits for that card to go, so the next card found
   *  is a new one and not this one on its way out. */
  async answerCard(label: string): Promise<void> {
    const el = await this.button(label, 60_000);
    await this.click(el);
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      try {
        if (await this.execute<boolean>("return arguments[0].offsetParent === null", el)) return;
      } catch (e) {
        // WebDriver calls an element that left the page "stale": the card is gone.
        if (String(e).includes("stale element")) return;
        throw e;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`the card answered with "${label}" didn't close`);
  }

  /** Whether some visible element's own text contains `text`. */
  hasText(text: string): Promise<boolean> {
    return this.execute<boolean>(
      `const t = arguments[0];
       const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
       for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.includes(t) && n.parentElement?.offsetParent !== null) return true;
       return false;`,
      text,
    );
  }

  waitForText(text: string, timeoutMs?: number): Promise<boolean> {
    return this.waitFor<boolean>(`the text "${text}"`, `
      const t = arguments[0];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.includes(t) && n.parentElement?.offsetParent !== null) return true;
      return false;`, timeoutMs, text);
  }
}

/** An unsigned session token: the app only decodes it, and /api/me is the scripted server. */
export function sessionToken(): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "none", typ: "JWT" })}.${b64({ uid: String(USER.id), email: USER.email, exp: Math.floor(Date.now() / 1000) + 3600 })}.`;
}

export function startDriver(dataDir: string, native: string | null): Promise<ChildProcess> {
  const args = ["--port", String(DRIVER_PORT), ...(native ? ["--native-driver", native] : [])];
  const child = spawn(tauriDriver(), args, {
    // The app inherits this environment from the drivers: its own data folder.
    env: { ...process.env, NYXS_DATA_DIR: dataDir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (d) => process.env.NYXS_E2E_NATIVE_VERBOSE && process.stdout.write(`[driver] ${d}`));
  child.stderr?.on("data", (d) => process.env.NYXS_E2E_NATIVE_VERBOSE && process.stderr.write(`[driver] ${d}`));
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + 15_000;
    const poll = async () => {
      try {
        await fetch(`${WD}/status`);
        resolve(child);
      } catch {
        if (Date.now() > deadline) reject(new Error("tauri-driver didn't start"));
        else setTimeout(poll, 200);
      }
    };
    child.once("exit", (code) => reject(new Error(`tauri-driver exited (${code})`)));
    void poll();
  });
}
