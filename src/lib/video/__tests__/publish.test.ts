import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishPackage } from "@/lib/video/publishApi";

const backend = vi.hoisted(() => ({ list: [] as unknown[], calls: [] as string[], checkedAt: [] as unknown[] }));

vi.mock("@/lib/ipc", () => ({
  invoke: vi.fn(async (cmd: string, args: Record<string, unknown>) => {
    backend.calls.push(cmd);
    const list = backend.list as PublishPackage[];
    if (cmd === "video_publish_list") return list.map((p) => ({ ...p }));
    if (cmd === "video_publish_save") {
      const next = { ...(args.package as PublishPackage) };
      const at = list.findIndex((p) => p.id === next.id);
      if (at >= 0 && list[at].revision !== next.revision) throw new Error("It changed meanwhile");
      next.revision++;
      if (!next.id) next.id = `pub-${list.length + 1}`;
      if (at >= 0) list[at] = next;
      else list.push(next);
      return { ...next };
    }
    if (cmd === "video_publish_delete") return void (backend.list = list.filter((p) => p.id !== args.id));
    if (cmd === "video_publish_check") {
      backend.checkedAt.push(args.publishAtUtc);
      return { facts: null, issues: [{ code: "kidsUnanswered", level: "error", message: "unanswered" }], description: "d" };
    }
    throw new Error(`unexpected command ${cmd}`);
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));
vi.mock("@/lib/workspace", () => ({ loadWorkspace: () => "/w" }));

import { emptyPackage, onPackageSaved, savePackage } from "@/lib/video/publishApi";
import { addDays, inCalendarOrder, planSlots, slotProblem, slotTakenBy, slotToUtc, todayIn } from "@/lib/video/publishPlan";
import { closePublishReview, currentReview, registerPublishHost } from "@/lib/video/publishReview";
import { setVideoChatContext } from "@/lib/video/videoControl";
import { PUBLISH_TOOLS } from "@/lib/video/publishTool";
import { VIDEO_TOOLS } from "@/lib/videoTools";

const run = (name: string, input: Record<string, unknown>, extra = {}) => {
  const def = PUBLISH_TOOLS.find((d) => d.name === name);
  if (!def) throw new Error(`no tool ${name}`);
  return def.run(input, { chat: "c", workspace: "/w", ...extra });
};

const slot = (date: string, time = "10:00", timeZone = "Europe/Madrid") => ({ date, time, timeZone });

beforeEach(() => {
  backend.list = [];
  backend.calls = [];
  backend.checkedAt = [];
});

describe("dates and time zones", () => {
  it("turns a local hour into UTC, in winter and summer", () => {
    expect(slotToUtc(slot("2026-12-05"))).toBe("2026-12-05T09:00:00Z");
    expect(slotToUtc(slot("2026-07-05"))).toBe("2026-07-05T08:00:00Z");
    expect(slotToUtc(slot("2026-12-05", "20:30", "America/New_York"))).toBe("2026-12-06T01:30:00Z");
    expect(slotToUtc(slot("2026-12-05", "00:15", "Asia/Kolkata"))).toBe("2026-12-04T18:45:00Z");
  });

  it("handles the hours the clocks skip and repeat", () => {
    // Madrid skips 02:00–03:00 on 2027-03-28 and repeats it on 2026-10-25.
    expect(slotToUtc(slot("2027-03-28", "02:30"))).toBe("2027-03-28T01:30:00Z");
    expect(slotToUtc(slot("2026-10-25", "02:30"))).toBe("2026-10-25T00:30:00Z");
    expect(slotToUtc(slot("2027-03-28", "01:59"))).toBe("2027-03-28T00:59:00Z");
    expect(slotToUtc(slot("2027-03-28", "03:00"))).toBe("2027-03-28T01:00:00Z");
  });

  it("says what is wrong with a slot", () => {
    expect(slotProblem(slot("2026-02-30"))).toMatch(/isn't a date/);
    expect(slotProblem(slot("2026-13-01"))).toMatch(/isn't a date/);
    expect(slotProblem(slot("2026-12-05", "24:00"))).toMatch(/isn't a time/);
    expect(slotProblem(slot("2026-12-05", "10:00", "Madrid"))).toMatch(/isn't a time zone/);
    expect(slotToUtc(slot("2026-02-30"))).toBeNull();
    expect(slotToUtc(null)).toBeNull();
  });

  it("counts days on the calendar", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(todayIn("Asia/Tokyo", Date.parse("2026-12-05T20:00:00Z"))).toBe("2026-12-06");
  });

  it("plans one a day for ten days and then one every two", () => {
    const dates = planSlots(13, { startDate: "2026-12-10", time: "10:00", timeZone: "Europe/Madrid", dailyCount: 10, thenEveryDays: 2 }).map((s) => s.date);
    expect(dates[0]).toBe("2026-12-10");
    expect(dates[9]).toBe("2026-12-19");
    expect(dates.slice(10)).toEqual(["2026-12-21", "2026-12-23", "2026-12-25"]);
    // The hour stays the same on the clock across a change of clocks.
    const spring = planSlots(2, { startDate: "2027-03-27", time: "10:00", timeZone: "Europe/Madrid", dailyCount: 10, thenEveryDays: 2 });
    expect(spring.map(slotToUtc)).toEqual(["2027-03-27T09:00:00Z", "2027-03-28T08:00:00Z"]);
  });

  it("orders the calendar and finds a taken moment", () => {
    const at = (id: string, date: string | null, createdAt = 0): PublishPackage => ({ ...emptyPackage(), id, createdAt, visibility: date ? "scheduled" : "private", publishAt: date ? slot(date) : null });
    const all = [at("later", "2026-12-09"), at("none", null, 2), at("soon", "2026-12-05"), at("old", null, 1)];
    expect(inCalendarOrder(all).map((p) => p.id)).toEqual(["soon", "later", "old", "none"]);
    expect(slotTakenBy(all, "x", { date: "2026-12-05", time: "09:00", timeZone: "UTC" })?.id).toBe("soon");
    expect(slotTakenBy(all, "soon", slot("2026-12-05"))).toBeUndefined();
  });
});

describe("the agent's publish tools", () => {
  it("prepares a package, private and with nothing answered for the user", async () => {
    const out = await run("publish_save", { video_path: "videos/a/out/a.mp4", title: "A", sources: [{ title: "NASA", url: "https://nasa.gov/x" }], language: "en" });
    const p = backend.list[0] as PublishPackage;
    expect(p).toMatchObject({ videoPath: "/w/videos/a/out/a.mp4", visibility: "private", category: "27", realisticAi: null, madeForKids: null, publishAt: null });
    expect(out.text).toContain("ERROR kidsUnanswered");
  });

  it("changes only what it's given, and refuses what it can't read", async () => {
    await run("publish_save", { video_path: "C:\\v\\a.mp4", title: "A", language: "en" });
    await run("publish_save", { id: "pub-1", visibility: "scheduled", publish_at: { date: "2027-01-05", time: "10:00", time_zone: "Europe/Madrid" } });
    expect(backend.list[0]).toMatchObject({ title: "A", videoPath: "C:\\v\\a.mp4", publishAt: slot("2027-01-05") });
    expect(backend.checkedAt.at(-1)).toBe("2027-01-05T09:00:00Z");
    await expect(run("publish_save", { id: "nope" })).rejects.toThrow(/pub-1 "A"/);
    await expect(run("publish_save", { id: "pub-1", publish_at: { date: "5/1/2027" } })).rejects.toThrow(/YYYY-MM-DD/);
    await expect(run("publish_save", { id: "pub-1", visibility: "live" })).rejects.toThrow(/visibility is/);
    await expect(run("publish_save", { id: "pub-1", sources: ["not a url"] })).rejects.toThrow(/isn't a web address/);
    await expect(run("publish_save", { id: "pub-1", realistic_ai: "no" })).rejects.toThrow(/true, false or null/);
    await run("publish_save", { id: "pub-1", category: "24" });
    expect(backend.list[0]).toMatchObject({ title: "A", category: "24" });
    await expect(run("publish_save", { id: "pub-1", category: "Education" })).rejects.toThrow(/category is one of/);
    await expect(run("publish_save", { title: "B" })).rejects.toThrow(/video_path/);
  });

  it("shows the plan before saving it, and saves only dates", async () => {
    for (const n of [1, 2, 3]) await run("publish_save", { video_path: `/v/${n}.mp4`, title: `T${n}` });
    const plan = { time: "10:00", time_zone: "Europe/Madrid", start_date: "2027-01-05", daily_count: 2 };
    const shown = await run("publish_plan", plan);
    expect(shown.text).toMatch(/not saved/);
    expect(shown.text).toMatch(/Only 3 ready/);
    expect((backend.list as PublishPackage[]).every((p) => p.publishAt === null)).toBe(true);
    const saved = await run("publish_plan", { ...plan, apply: true });
    expect(saved.text).toMatch(/Nothing was sent to YouTube/);
    expect((backend.list as PublishPackage[]).map((p) => p.publishAt?.date)).toEqual(["2027-01-05", "2027-01-06", "2027-01-08"]);
    await run("publish_save", { video_path: "/v/4.mp4", title: "T4" });
    await expect(run("publish_plan", { ...plan, ids: ["pub-4"] })).rejects.toThrow(/Another video already goes out/);
    await expect(run("publish_plan", { ...plan, ids: ["zzz"] })).rejects.toThrow(/zzz/);
  });

  it("leaves what is already on YouTube out of the plan", async () => {
    backend.list = [{ ...emptyPackage(), id: "up", title: "Up", status: "uploaded" }, { ...emptyPackage(), id: "maybe", title: "Maybe", status: "unconfirmed" }];
    await expect(run("publish_plan", { time: "10:00" })).rejects.toThrow(/no packages waiting/);
  });

  it("only opens the dialog: it never uploads", async () => {
    await run("publish_save", { video_path: "/v/1.mp4", title: "T1" });
    setVideoChatContext({ active: () => "c", workspaceOf: () => "/w" });
    await expect(run("publish_review", { id: "pub-1" })).rejects.toThrow(/isn't available in this window/);
    const off = registerPublishHost();
    await expect(run("publish_review", { id: "pub-1" }, { chat: "other" })).rejects.toThrow(/looking at another chat/);
    const out = await run("publish_review", { id: "pub-1" });
    expect(currentReview()).toEqual({ workspace: "/w", id: "pub-1" });
    expect(out.text).toMatch(/The user decides there/);
    await expect(run("publish_review", { id: "pub-1" })).rejects.toThrow(/already open/);
    await expect(run("publish_review", { id: "pub-1" }, { txn: "batch" })).rejects.toThrow(/batch/);
    closePublishReview();
    expect(currentReview()).toBeNull();
    off();
    expect(backend.calls).not.toContain("video_publish_upload");
  });

  it("is part of the video tools, with only reading allowed without permission", () => {
    const names = VIDEO_TOOLS.filter((d) => d.name.startsWith("publish_")).map((d) => [d.name, d.readOnly]);
    expect(names).toEqual([["publish_list", true], ["publish_save", false], ["publish_plan", false], ["publish_delete", false], ["publish_review", false]]);
  });
});

describe("a saved package", () => {
  it("is told to whoever asked, without waiting for them or failing with them", async () => {
    const seen: string[] = [];
    const offs = [onPackageSaved(() => { throw new Error("x"); }), onPackageSaved(() => Promise.reject(new Error("y"))), onPackageSaved((ws, p) => void seen.push(`${ws} ${p.id} ${p.title}`))];
    const saved = await savePackage("/w", { ...emptyPackage(), title: "T" });
    await Promise.resolve();
    expect(seen).toEqual([`/w ${saved.id} T`]);
    await expect(savePackage("/w", { ...saved, revision: 99 })).rejects.toThrow();
    for (const off of offs) off();
    await savePackage("/w", saved);
    await Promise.resolve();
    expect(seen).toHaveLength(1);
  });
});

describe("the upload's only way in", () => {
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "__tests__" ? [] : sources(join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

  it("is the publish dialog", () => {
    const files = sources("src").map((f) => [f.replace(/\\/g, "/"), readFileSync(f, "utf8")] as const);
    expect(files.filter(([, text]) => text.includes("video_publish_upload")).map(([f]) => f)).toEqual(["src/lib/video/publishApi.ts"]);
    const callers = files.filter(([f, text]) => f !== "src/lib/video/publishApi.ts" && text.includes("uploadConfirmedPackage")).map(([f]) => f);
    expect(callers.filter((f) => f !== "src/components/video/publish/PublishDialog.tsx")).toEqual([]);
  });
});
