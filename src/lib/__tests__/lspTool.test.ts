import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolSet } from "ai";
import type { ToolContext } from "@/tools/context";

const fake = vi.hoisted(() => ({
  /** What the server answers about the file it's asked for, and what it had said before. */
  fresh: {} as Record<string, unknown[]>,
  stored: {} as Record<string, unknown[]>,
  waits: [] as { timeoutMs: number; uri: string | null }[],
}));

vi.mock("@/lib/settingsRuntime", () => ({
  folderCodeTrusted: async () => true,
  getMergedSnapshot: () => ({ lsp: { enabled: true, autoInstall: false, diagnosticsWaitMs: 1500 } }),
}));
vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: { timeoutMs: number; uri: string | null }) => {
    if (cmd === "lsp_ensure_server") return { state: "ready" };
    if (cmd === "nyxs_read_text") return "const a: string = 1;";
    if (cmd !== "lsp_diagnostics_wait") return null;
    fake.waits.push({ timeoutMs: args.timeoutMs, uri: args.uri });
    return args.uri ? fake.fresh : fake.stored;
  }),
}));

const { addLspTools } = await import("@/tools/Lsp/tool");

const URI = "file:///E:/proj/src/a.ts";
const error = { range: { start: { line: 0, character: 6 }, end: { line: 0, character: 7 } }, severity: 1, message: "wrong type", source: "ts", code: "2322" };

async function diagnostics(): Promise<string> {
  const tools: ToolSet = {};
  addLspTools(tools, { workspace: "E:/proj", resolve: (p: string) => `E:/proj/${p}` } as unknown as ToolContext);
  return (await tools.Lsp.execute!({ action: "diagnostics", file_path: "src/a.ts" }, {} as never)) as string;
}

beforeEach(() => {
  fake.fresh = {};
  fake.stored = {};
  fake.waits.length = 0;
});

describe("the agent's Lsp tool, asked for a file's diagnostics", () => {
  it("asks about that file, which TypeScript 7 needs to say anything", async () => {
    fake.fresh = { [URI]: [error] };
    expect(await diagnostics()).toContain("src/a.ts:1:7 error wrong type (ts 2322)");
    expect(fake.waits).toEqual([{ timeoutMs: 1500, uri: URI }]);
  });

  it("gives the last ones when the server has nothing new to say", async () => {
    fake.stored = { "file:///e%3A/proj/src/a.ts": [error] };
    expect(await diagnostics()).toContain("wrong type");
    expect(fake.waits.at(-1)).toEqual({ timeoutMs: 0, uri: null });
  });

  it("says a file is clean only when the server did", async () => {
    fake.stored = { "file:///E:/proj/src/other.ts": [error] };
    const silent = await diagnostics();
    expect(silent).toContain("didn't answer");
    expect(silent).not.toContain("no errors or warnings");
    fake.fresh = { [URI]: [] };
    expect(await diagnostics()).toContain("no errors or warnings");
  });
});
