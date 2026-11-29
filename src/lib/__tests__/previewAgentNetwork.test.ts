// @vitest-environment jsdom
// The page bridge (src-tauri/src/agent/preview_agent.js) keeps a local page's requests for the
// `network` tool: what each one was and what its response brought back.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

type Bridge = Window & {
  __nyxsAgentRun: (id: string, cmd: string, args?: unknown) => string;
  __nyxsAgentTake: (id: string) => { pending?: boolean; ok?: boolean; result?: unknown; error?: string };
};
const w = window as unknown as Bridge;

/** A response as the page's fetch would get it. */
function reply(status: number, type: string, body: string, url: string) {
  const res = {
    ok: status < 400,
    status,
    url,
    headers: { get: (h: string) => (h.toLowerCase() === "content-type" ? type : null) },
    clone: () => ({ text: async () => body }),
    text: async () => body,
  };
  return res;
}

/** The resource timings the page's observers will be given, by entry type. */
const timings: Record<string, (entries: unknown[]) => void> = {};

beforeAll(() => {
  (window as unknown as { PerformanceObserver: unknown }).PerformanceObserver = class {
    cb: (list: { getEntries: () => unknown[] }) => void;
    constructor(cb: (list: { getEntries: () => unknown[] }) => void) {
      this.cb = cb;
    }
    observe(o: { type: string }) {
      timings[o.type] = (entries) => this.cb({ getEntries: () => entries });
    }
  };
  window.fetch = (async (input: string) => {
    if (input.endsWith("/down")) throw new TypeError("Failed to fetch");
    if (input.endsWith("/app.js")) return reply(200, "text/javascript", "console.log(1)", input);
    if (input.endsWith("/logo.png")) return reply(200, "image/png", "\u0089PNG", input);
    return reply(input.endsWith("/missing") ? 404 : 200, "application/json; charset=utf-8", '{"users":[1,2]}', input);
  }) as unknown as typeof window.fetch;
  new Function(readFileSync("src-tauri/src/agent/preview_agent.js", "utf8"))();
});

let seq = 0;
async function run(cmd: string, args: Record<string, unknown> = {}) {
  const id = `t${++seq}`;
  w.__nyxsAgentRun(id, cmd, args);
  for (let i = 0; i < 50; i++) {
    const r = w.__nyxsAgentTake(id);
    if (!r.pending) return r;
    await new Promise((res) => setTimeout(res, 5));
  }
  throw new Error("no answer");
}

describe("the network tool on a local page", () => {
  it("lists the page's requests and reads a response's body", async () => {
    await window.fetch("http://localhost:5173/api/users", { method: "POST", body: '{"name":"Ana"}' });
    await window.fetch("http://localhost:5173/api/missing");
    await window.fetch("http://localhost:5173/logo.png");
    await window.fetch("http://localhost:5173/down").catch(() => {});
    await new Promise((res) => setTimeout(res, 0));

    const list = String((await run("network")).result);
    expect(list).toContain("(4 of 4)");
    expect(list).toMatch(/- id b1: POST http:\/\/localhost:5173\/api\/users \[fetch\] -> 200 application\/json, 15 chars, \d+ ms/);
    expect(list).toMatch(/- id b2: GET .*\/api\/missing \[fetch\] -> 404/);
    expect(list).toContain("- id b4: GET http://localhost:5173/down [fetch] -> failed: ");

    const one = String((await run("network", { id: "b1" })).result);
    expect(one).toContain("Request body:\n{\"name\":\"Ana\"}");
    expect(one).toContain('Response body:\n{"users":[1,2]}');
    expect(String((await run("network", { id: "b3" })).result)).toContain("(not text: image/png)");
    expect(String((await run("network", { id: "b4" })).result)).toContain("It has no response body.");
  });

  it("filters by address and says when there's no such request", async () => {
    expect(String((await run("network", { filter: "API" })).result)).toContain("(2 of 2)");
    expect(String((await run("network", { filter: "nothing" })).result)).toContain('has "nothing" in its address');
    expect((await run("network", { id: "b99" })).error).toContain("There is no request b99");
  });

  it("lists the document and what it loaded, and reads this site's text files again", async () => {
    const site = location.origin;
    timings.navigation([{ name: `${site}/`, initiatorType: "navigation", startTime: 0, duration: 12, responseStatus: 200, contentType: "text/html" }]);
    timings.resource([
      { name: `${site}/app.js`, initiatorType: "script", startTime: 5, duration: 3, responseStatus: 200, decodedBodySize: 14 },
      { name: `${site}/logo.png`, initiatorType: "img", startTime: 6, duration: 2, responseStatus: 200 },
      { name: `${site}/api/users`, initiatorType: "fetch", startTime: 7, duration: 2, responseStatus: 200 },
    ]);
    const list = String((await run("network")).result);
    expect(list).toContain("(7 of 7)");
    const lines = list.split("\n").filter((l) => l.startsWith("- id"));
    // Started before the fetch calls; the fetch one isn't listed twice.
    expect(lines[0]).toBe(`- id b5: GET ${site}/ [document] -> 200 text/html, 12 ms`);
    expect(lines[1]).toBe(`- id b6: GET ${site}/app.js [script] -> 200 ?, 14 bytes, 3 ms`);
    expect(lines[2]).toContain("[image]");
    expect(String((await run("network", { id: "b6" })).result)).toContain("Response body:\nconsole.log(1)");
    expect(String((await run("network", { id: "b7" })).result)).toContain("(not kept:");
  });
});
