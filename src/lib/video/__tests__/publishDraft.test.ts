import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ipc", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
vi.mock("@/lib/workspace", () => ({ loadWorkspace: () => "/w" }));

import { emptyPackage } from "@/lib/video/publishApi";
import { firstFreeSlot, publishLanguage, samePackage, sourcesFromText, sourcesToText, zoneOptions } from "@/lib/video/publishDraft";

describe("sources as text", () => {
  it("reads one per line, with or without a title or https", () => {
    expect(sourcesFromText("Smithsonian Ocean: ocean.si.edu/ocean-life\n\n  https://nasa.gov/a?b=1  \nA book, 1998\nNOAA – http://noaa.gov")).toEqual([
      { title: "Smithsonian Ocean", url: "https://ocean.si.edu/ocean-life" },
      { title: "", url: "https://nasa.gov/a?b=1" },
      { title: "A book, 1998", url: "" },
      { title: "NOAA", url: "http://noaa.gov" },
    ]);
  });

  it("writes back what it reads", () => {
    const list = [{ title: "NASA", url: "https://nasa.gov/x" }, { title: "", url: "https://a.org" }, { title: "A book", url: "" }];
    expect(sourcesFromText(sourcesToText(list))).toEqual(list);
  });
});

describe("a package's starting values", () => {
  it("takes the app's language as YouTube writes it", () => {
    expect(["es-ES", "en-US", "pt-BR", "hi-IN"].map(publishLanguage)).toEqual(["es", "en", "pt-BR", "hi"]);
  });

  it("offers the first free day at 10:00", () => {
    const now = Date.parse("2026-12-05T12:00:00Z");
    const taken = { ...emptyPackage(), id: "a", visibility: "scheduled" as const, publishAt: { date: "2026-12-06", time: "10:00", timeZone: "Europe/Madrid" } };
    expect(firstFreeSlot([taken], "b", "Europe/Madrid", now).date).toBe("2026-12-07");
    expect(firstFreeSlot([taken], "a", "Europe/Madrid", now).date).toBe("2026-12-06");
  });

  it("lists this computer's zone first, once", () => {
    const zones = zoneOptions("Europe/Madrid", "Europe/Madrid");
    expect(zones[0]).toEqual({ id: "Europe/Madrid", label: "Madrid" });
    expect(zones.filter((z) => z.id === "Europe/Madrid")).toHaveLength(1);
    expect(zones.find((z) => z.id === "America/New_York")?.label).toBe("New York");
  });

  it("tells an edit from what the list changes by itself", () => {
    const p = emptyPackage();
    expect(samePackage(p, { ...p, revision: 4, status: "failed", error: "x" })).toBe(true);
    expect(samePackage(p, { ...p, madeForKids: false })).toBe(false);
    expect(samePackage(p, { ...p, category: "23" })).toBe(false);
  });
});
