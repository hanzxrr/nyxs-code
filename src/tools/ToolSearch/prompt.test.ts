import { describe, it, expect } from "vitest";
import { catalogSummary, groupListing, groupNamed, otherMatches, rankDeferredTools, getToolSearchDescription, DEFER_THRESHOLD, type DeferredToolInfo } from "./prompt";

const CATALOG: DeferredToolInfo[] = [
  { name: "mcp__Linear__create_issue", summary: "Create a Linear issue" },
  { name: "mcp__Linear__search_issues", summary: "Search Linear issues" },
  { name: "mcp__GitHub__create_pr", summary: "Open a pull request on GitHub" },
  { name: "mcp__Stripe__list_payments", summary: "List Stripe payments" },
];

const TUBE: DeferredToolInfo[] = [
  { name: "mcp__Tube__video_stats", summary: "Stats of a video", group: "Tube" },
  { name: "mcp__Tube__video_comments", summary: "Comments on a video", group: "Tube" },
  { name: "mcp__Tube__get_video", summary: "One video", group: "Tube" },
  { name: "mcp__Tube__trending_videos", summary: "Videos on the rise", group: "Tube" },
  { name: "mcp__Tube__search_channels", summary: "Find a channel", group: "Tube" },
];

describe("rankDeferredTools", () => {
  it("ranks by keyword overlap (name weighted)", () => {
    const hits = rankDeferredTools(CATALOG, "create a linear issue", 5);
    expect(hits[0].name).toBe("mcp__Linear__create_issue");
  });

  it("supports exact 'select:' by name", () => {
    const hits = rankDeferredTools(CATALOG, "select:mcp__Stripe__list_payments,mcp__GitHub__create_pr", 5);
    expect(hits.map((h) => h.name).sort()).toEqual(
      ["mcp__GitHub__create_pr", "mcp__Stripe__list_payments"].sort(),
    );
  });

  it("respects the max-results cap", () => {
    expect(rankDeferredTools(CATALOG, "issue", 1).length).toBe(1);
  });

  it("returns nothing for an empty or non-matching query", () => {
    expect(rankDeferredTools(CATALOG, "   ", 5)).toEqual([]);
    expect(rankDeferredTools(CATALOG, "zzzznomatch", 5)).toEqual([]);
  });
});

describe("getToolSearchDescription", () => {
  it("lists every tool name without dumping schemas", () => {
    const desc = getToolSearchDescription(CATALOG);
    for (const c of CATALOG) expect(desc).toContain(c.name);
    expect(desc).toContain(String(CATALOG.length));
  });

  it("lists a server on one line, by what it is for and its topics", () => {
    const desc = getToolSearchDescription([...CATALOG, ...TUBE], { Tube: "Research channels." });
    expect(desc).toContain("- Tube (5 tools): Research channels. Topics: video, comments, stats, trending.");
    for (const c of TUBE) expect(desc).not.toContain(c.name);
    expect(desc).not.toContain("Stats of a video");
  });

  it("names the tools of a small group", () => {
    const desc = getToolSearchDescription(TUBE.slice(0, 2));
    expect(desc).toContain("- Tube (2 tools): mcp__Tube__video_stats, mcp__Tube__video_comments");
  });

  it("is the same text every time, as it is part of the cached prompt", () => {
    expect(getToolSearchDescription([...TUBE].reverse())).toBe(getToolSearchDescription(TUBE));
  });
});

describe("a server's tools", () => {
  it("are listed when the query is only the server's name", () => {
    expect(groupNamed(TUBE, "tube")).toBe("Tube");
    expect(groupNamed(TUBE, "server:Tube")).toBe("Tube");
    expect(groupNamed(TUBE, "tube video stats")).toBeUndefined();
    const listing = groupListing(TUBE, "Tube");
    for (const c of TUBE) expect(listing).toContain(c.name);
    expect(listing).not.toMatch(/^Activated/);
  });

  it("are found in plural or singular", () => {
    expect(rankDeferredTools(TUBE, "videos stat", 1)[0].name).toBe("mcp__Tube__video_stats");
  });

  it("that matched but weren't activated are named, outside the activated list", () => {
    const hits = rankDeferredTools(TUBE, "video", 1);
    const rest = otherMatches(TUBE, "video", hits);
    expect(rest).toContain("Also matched");
    expect(rest).not.toContain(hits[0].name);
    expect(rest).not.toMatch(/^- /m);
    expect(otherMatches(TUBE, "select:mcp__Tube__video_stats", hits)).toBe("");
  });
});

describe("catalogSummary", () => {
  it("keeps the first sentence and caps its length", () => {
    expect(catalogSummary("Launch a new agent.  It runs   alone.")).toBe("Launch a new agent.");
    expect(catalogSummary("x".repeat(300), 20)).toHaveLength(20);
  });
});

describe("DEFER_THRESHOLD", () => {
  it("is a sane positive default", () => {
    expect(DEFER_THRESHOLD).toBeGreaterThan(0);
  });
});
