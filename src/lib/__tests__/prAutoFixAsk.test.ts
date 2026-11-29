// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/accountScope", () => ({ accountKey: (k: string) => k }));

type Mod = typeof import("@/lib/prAutoFix");
const load = async (): Promise<Mod> => {
  vi.resetModules();
  return import("@/lib/prAutoFix");
};

const URL = "https://github.com/acme/app/pull/7";
const failing = { status: "open" as const, number: 7, url: URL, head: "feature", headSha: "abc123", ci: { failed: 1, pending: 0 } };
const linked = { prs: [{ host: "github.com", repo: "acme/app", number: 7 }], branch: null };
const base = { workspace: "D:/app", sessionId: "s1", autoFix: true, pr: failing, linked };

beforeEach(() => localStorage.clear());

describe("ciFixKey", () => {
  it("asks for the session that opened the PR once its checks have failed", async () => {
    const { ciFixKey } = await load();
    expect(ciFixKey(base)).toBe("D:/app\n7\nabc123");
  });

  it("never asks a chat that isn't the PR's session, such as a new empty one", async () => {
    const { ciFixKey } = await load();
    expect(ciFixKey({ ...base, sessionId: undefined })).toBe("");
    expect(ciFixKey({ ...base, linked: { prs: [], branch: null } })).toBe("");
    expect(ciFixKey({ ...base, linked: { prs: [], branch: "feature" } })).toBe("D:/app\n7\nabc123");
  });

  it("waits for the checks to finish, and only with auto-fix on", async () => {
    const { ciFixKey } = await load();
    expect(ciFixKey({ ...base, pr: { ...failing, ci: { failed: 1, pending: 2 } } })).toBe("");
    expect(ciFixKey({ ...base, pr: { ...failing, ci: { failed: 0, pending: 0 } } })).toBe("");
    expect(ciFixKey({ ...base, autoFix: false })).toBe("");
    expect(ciFixKey({ ...base, pr: { ...failing, status: "merged" } })).toBe("");
  });
});

describe("asked keys", () => {
  it("are remembered across restarts", async () => {
    const first = await load();
    expect(first.ciFixAlreadyAsked("D:/app\n7\nabc123")).toBe(false);
    first.noteCiFixAsked("D:/app\n7\nabc123");

    const afterRestart = await load();
    expect(afterRestart.ciFixAlreadyAsked("D:/app\n7\nabc123")).toBe(true);
    expect(afterRestart.ciFixAlreadyAsked("D:/app\n7\nnext-push")).toBe(false);
  });
});

describe("conflicts and review comments", () => {
  const viewer = "me";
  /** A fake `gh api`: the PR, its inline comments and its reviews. */
  const ghWith = (pull: object, comments: object[] = [], reviews: object[] = []) =>
    vi.fn(async (args: string[]) => {
      const path = args[args.length - 1];
      const body = path === "user" ? { login: viewer } : path.includes("/comments") ? comments : path.includes("/reviews") ? reviews : pull;
      return { code: 0, stdout: JSON.stringify(body) };
    });
  const clean = { mergeable: true, mergeable_state: "clean", base: { ref: "main", sha: "b1" } };
  const dirty = { mergeable: false, mergeable_state: "dirty", base: { ref: "main", sha: "b1" } };

  it("wake the agent once for a conflict, and again when the base moves on", async () => {
    const { checkPrFeedback, setPrAutoFix } = await load();
    setPrAutoFix("D:/app", "feature", true);
    expect(await checkPrFeedback(base, "feature", { now: 1e13, run: ghWith(dirty) })).toMatchObject({ conflictWith: "main", comments: [] });
    expect(await checkPrFeedback(base, "feature", { now: 1e13 + 61_000, run: ghWith(dirty) })).toBeNull();
    const moved = { ...dirty, base: { ref: "main", sha: "b2" } };
    expect(await checkPrFeedback(base, "feature", { now: 1e13 + 122_000, run: ghWith(moved) })).toMatchObject({ conflictWith: "main" });
  });

  it("ask GitHub at most once a minute per PR", async () => {
    const { checkPrFeedback, setPrAutoFix } = await load();
    setPrAutoFix("D:/app", "feature", true);
    const run = ghWith(clean);
    await checkPrFeedback(base, "feature", { now: 1e13, run });
    const calls = run.mock.calls.length;
    await checkPrFeedback(base, "feature", { now: 1e13 + 30_000, run });
    expect(run.mock.calls.length).toBe(calls);
  });

  it("pass on review comments left since auto-fix was turned on, once, without the agent's own", async () => {
    const { checkPrFeedback, setPrAutoFix } = await load();
    setPrAutoFix("D:/app", "feature", true);
    const later = new Date(Date.now() + 60_000).toISOString();
    const comments = [
      { id: 1, user: { login: "ana" }, created_at: "2020-01-01T00:00:00Z", body: "old one", path: "a.ts", line: 1 },
      { id: 2, user: { login: "ana" }, created_at: later, body: "rename this", path: "src/a.ts", line: 4 },
      { id: 3, user: { login: "me" }, created_at: later, body: "done" },
    ];
    const reviews = [
      { id: 9, user: { login: "bob" }, submitted_at: later, state: "CHANGES_REQUESTED", body: "needs tests" },
      { id: 10, user: { login: "bob" }, submitted_at: later, state: "APPROVED", body: "lgtm" },
    ];
    const first = await checkPrFeedback(base, "feature", { now: Date.now() + 120_000, run: ghWith(clean, comments, reviews) });
    expect(first?.conflictWith).toBeNull();
    expect(first?.comments.map((c) => c.body).sort()).toEqual(["needs tests", "rename this"]);
    const again = await checkPrFeedback(base, "feature", { now: Date.now() + 240_000, run: ghWith(clean, comments, reviews) });
    expect(again).toBeNull();
  });

  it("stay quiet with auto-fix off or on another session's PR", async () => {
    const { checkPrFeedback } = await load();
    const run = ghWith(dirty);
    expect(await checkPrFeedback({ ...base, autoFix: false }, "feature", { now: 1e13, run })).toBeNull();
    expect(await checkPrFeedback({ ...base, linked: { prs: [], branch: null } }, "feature", { now: 1e13, run })).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it("write the comments into the prompt, quoted", async () => {
    const { prFeedbackPrompt } = await load();
    const text = prFeedbackPrompt(
      { number: 7, conflictWith: "main", comments: [{ id: "c1", author: "ana", at: 1, body: "rename\nthis", path: "src/a.ts", line: 4 }] },
      { conflict: "Conflict #{n} with {base}.", review: "Review #{n}:\n{comments}" },
    );
    expect(text).toBe("Conflict #7 with main.\n\nReview #7:\n- @ana src/a.ts:4:\n  > rename\n  > this");
  });
});
