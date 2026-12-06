// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeFilterCount, countByType, DEFAULT_FILTERS, filterArtifacts } from "@/lib/artifacts/artifactFilters";
import { applyArtifactEdits, artifactToolFor, ARTIFACT_TOOLS } from "@/lib/artifacts/artifactTools";
import { OPEN_ARTIFACT_EVENT, openArtifactLink, parseArtifactLink, takeArtifactLink } from "@/lib/artifacts/artifactLinks";
import { artifactById, artifactIdFromLink, artifactLink, artifactSrc, normalizeArtifact, readArtifactPage, resetArtifactsForTests } from "@/lib/artifacts/artifactStore";
import { artifactBuiltInName, artifactCardRef, isArtifactToolName } from "@/lib/artifacts/names";
import { blankArtifactPage } from "@/lib/artifacts/artifactBlank";
import { SHOW_ARTIFACT_EVENT, withOpenArtifactNote } from "@/lib/artifacts/artifactPanel";
import { setPanelVisual } from "@/lib/visualPanel";
import { describeToolCall } from "@/lib/toolDetail";
import { checkPermission } from "@/lib/permissions";
import type { Artifact } from "@/lib/artifacts/types";

const DAY = 86_400_000;
const NOW = new Date("2026-12-05T15:00:00").getTime();

const artifact = (id: string, extra: Partial<Artifact> = {}): Artifact => ({
  id,
  name: id,
  type: "document",
  createdAt: NOW - 10 * DAY,
  updatedAt: NOW - 5 * DAY,
  openedAt: NOW - 5 * DAY,
  version: 1,
  ...extra,
});

const tool = (name: string) => ARTIFACT_TOOLS.find((d) => d.mcpName === name)!;

describe("the Artifacts page's filters", () => {
  const list = [
    artifact("plan", { type: "slides", openedAt: NOW - 60_000, updatedAt: NOW - 3 * DAY }),
    artifact("budget", { type: "sheet", pinned: true, openedAt: NOW - 2 * DAY, updatedAt: NOW - 60_000 }),
    artifact("hub", { type: "design", name: "Hub de artefactos", openedAt: NOW - 20 * DAY }),
  ];

  it("sorts by last opened, or by last edited", () => {
    expect(filterArtifacts(list, "all", DEFAULT_FILTERS, "", NOW).map((a) => a.id)).toEqual(["plan", "budget", "hub"]);
    expect(filterArtifacts(list, "all", { ...DEFAULT_FILTERS, sort: "edited" }, "", NOW).map((a) => a.id)).toEqual(["budget", "plan", "hub"]);
  });

  it("keeps the type, date opened, pinned and search asked for", () => {
    expect(filterArtifacts(list, "all", { ...DEFAULT_FILTERS, types: ["sheet", "design"] }, "", NOW).map((a) => a.id)).toEqual(["budget", "hub"]);
    expect(filterArtifacts(list, "all", { ...DEFAULT_FILTERS, opened: "today" }, "", NOW).map((a) => a.id)).toEqual(["plan"]);
    expect(filterArtifacts(list, "all", { ...DEFAULT_FILTERS, opened: "7d" }, "", NOW).map((a) => a.id)).toEqual(["plan", "budget"]);
    expect(filterArtifacts(list, "all", { ...DEFAULT_FILTERS, pinned: true }, "", NOW).map((a) => a.id)).toEqual(["budget"]);
    expect(filterArtifacts(list, "all", DEFAULT_FILTERS, "hub de", NOW).map((a) => a.id)).toEqual(["hub"]);
  });

  it("has nothing shared: every artifact is the user's own", () => {
    expect(filterArtifacts(list, "shared", DEFAULT_FILTERS, "", NOW)).toEqual([]);
    expect(filterArtifacts(list, "mine", DEFAULT_FILTERS, "", NOW)).toHaveLength(3);
    expect(filterArtifacts(list, "all", { ...DEFAULT_FILTERS, owners: ["others"] }, "", NOW)).toEqual([]);
    expect(filterArtifacts(list, "all", { ...DEFAULT_FILTERS, sharing: "shared" }, "", NOW)).toEqual([]);
    expect(filterArtifacts(list, "all", { ...DEFAULT_FILTERS, sharing: "onlyYou" }, "", NOW)).toHaveLength(3);
  });

  it("counts the filters on and the artifacts of each type", () => {
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTERS, sort: "edited" })).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTERS, types: ["sheet"], pinned: true })).toBe(2);
    expect(countByType(list)).toMatchObject({ slides: 1, sheet: 1, design: 1, document: 0 });
  });
});

describe("an artifact as saved", () => {
  it("is read whole, whatever an older or hand-edited file holds", () => {
    expect(normalizeArtifact({ name: "x" })).toBeNull();
    const a = normalizeArtifact({ id: "a1", type: "nonsense", createdAt: 5, version: 0, pinned: "yes" }, true)!;
    expect(a).toMatchObject({ id: "a1", name: "a1", type: "other", createdAt: 5, updatedAt: 5, openedAt: 5, version: 1, thumb: true });
    expect(a.pinned).toBeUndefined();
  });

  it("has an address per version and a link that opens it", () => {
    expect(artifactSrc({ id: "a-1", version: 3 })).toMatch(/\/__nyxs\/artifact\/a-1\/v\/3$/);
    expect(artifactIdFromLink(artifactLink("a-1"))).toBe("a-1");
    expect(artifactIdFromLink("https://example.com/artifact/a-1")).toBeNull();
    expect(artifactIdFromLink(`${artifactLink("a-1")}#page-p2`)).toBe("a-1");
  });

  it("reads a link to a page or artboard of a design, and hands it to the editor once", () => {
    expect(parseArtifactLink("nyxs://artifact/a-1#artboard-b3")).toEqual({ id: "a-1", board: "b3" });
    expect(parseArtifactLink("nyxs://artifact/a-1#page-p2")).toEqual({ id: "a-1", page: "p2" });
    expect(parseArtifactLink("nyxs://artifact/a-1#something")).toBeNull();
    const opened: string[] = [];
    const onOpen = (e: Event) => opened.push((e as CustomEvent<string>).detail);
    window.addEventListener(OPEN_ARTIFACT_EVENT, onOpen);
    expect(openArtifactLink("nyxs://artifact/a-1#artboard-b3")).toBe(true);
    expect(openArtifactLink("https://example.com")).toBe(false);
    window.removeEventListener(OPEN_ARTIFACT_EVENT, onOpen);
    expect(opened).toEqual(["a-1"]);
    expect(takeArtifactLink("other")).toBeNull();
    expect(takeArtifactLink("a-1")).toEqual({ id: "a-1", board: "b3" });
    expect(takeArtifactLink("a-1")).toBeNull();
  });
});

describe("the agent's artifact tools", () => {
  beforeEach(() => resetArtifactsForTests());
  afterEach(() => setPanelVisual(null));

  it("makes an artifact, opens it beside its chat, changes it by edits and keeps each version", async () => {
    const shown = vi.fn();
    window.addEventListener(SHOW_ARTIFACT_EVENT, shown);
    const out = await tool("create_artifact").run({ type: "slides", name: "Plan Q1", html: "<h1>Plan</h1><p>Q1</p>" }, { chat: "c1", workspace: "E:/w" });
    const id = /Created artifact (\S+)/.exec(out)![1];
    expect(artifactById(id)).toMatchObject({ name: "Plan Q1", type: "slides", version: 1, sessionId: "c1", workspace: "E:/w" });
    expect((shown.mock.calls[0][0] as CustomEvent).detail).toEqual({ chat: "c1", id });

    await tool("update_artifact").run({ artifact_id: id, edits: [{ old_string: "Q1", new_string: "Q2" }] }, { chat: "c2" });
    expect(await readArtifactPage(id)).toBe("<h1>Plan</h1><p>Q2</p>");
    expect(await readArtifactPage(id, 1)).toBe("<h1>Plan</h1><p>Q1</p>");
    expect(artifactById(id)).toMatchObject({ version: 2, sessionId: "c2" });

    await tool("update_artifact").run({ artifact_id: id, name: "Plan Q2" }, {});
    expect(artifactById(id)?.name).toBe("Plan Q2");
    expect(await tool("list_artifacts").run({ query: "q2" }, {})).toContain(id);
    expect(await tool("read_artifact").run({ artifact_id: id, version: 1 }, {})).toContain("<p>Q1</p>");
    window.removeEventListener(SHOW_ARTIFACT_EVENT, shown);
  });

  it("refuses an empty page, an unknown artifact and edits that don't fit", async () => {
    await expect(tool("create_artifact").run({ type: "document", name: "x", html: " " }, {})).rejects.toThrow(/empty/);
    await expect(tool("read_artifact").run({ artifact_id: "nope" }, {})).rejects.toThrow(/No artifact nope/);
    expect(() => applyArtifactEdits("a b a", [{ old_string: "a", new_string: "c" }])).toThrow(/2 times/);
    expect(applyArtifactEdits("a b a", [{ old_string: "a", new_string: "c", replace_all: true }])).toBe("c b c");
    expect(() => applyArtifactEdits("a", [{ old_string: "z", new_string: "c" }])).toThrow(/isn't in the artifact/);
  });

  it("are named alike for every agent, and never ask for permission", () => {
    expect(artifactToolFor("mcp__nyxs-artifacts__create_artifact")?.name).toBe("CreateArtifact");
    expect(artifactBuiltInName("mcp__nyxs-artifacts__update_artifact")).toBe("UpdateArtifact");
    expect(artifactBuiltInName("mcp__nyxs-sessions__list_sessions")).toBeUndefined();
    expect(describeToolCall("mcp__nyxs-artifacts__create_artifact", { name: "Hub", html: "x" })).toEqual({ name: "CreateArtifact", detail: "Hub" });
    expect(isArtifactToolName("UpdateArtifact") && isArtifactToolName("mcp__nyxs-artifacts__read_artifact")).toBe(true);
    expect(checkPermission("mcp__nyxs-artifacts__create_artifact", { html: "x" }, "ask", [])).toBe("allow");
  });

  it("give the chat a card for a change, never for a design's list or read", () => {
    const ref = (input: Record<string, unknown>) => {
      const { name, detail } = describeToolCall("mcp__nyxs-artifacts__design_artboards", input);
      return artifactCardRef(name, detail);
    };
    expect(ref({ artifact_id: "d1", action: "list" })).toBeNull();
    expect(ref({ artifact_id: "d1", action: "read", artboard_id: "b1" })).toBeNull();
    expect(ref({ artifact_id: "d1", action: "add", title: "Inicio" })).toBe("id:d1");
    expect(artifactCardRef("CreateArtifact", "Hub")).toBe("name:Hub");
    // A call saved before the action was in its detail counts as a change.
    expect(artifactCardRef("DesignArtboards", "d1")).toBe("id:d1");
    expect(artifactCardRef("ReadArtifact", "d1")).toBeNull();
  });

  it("tells the agent once which artifact is open beside the chat", async () => {
    const out = await tool("create_artifact").run({ type: "design", name: "Sin título", html: "<p>x</p>" }, {});
    const id = /Created artifact (\S+)/.exec(out)![1];
    expect(withOpenArtifactNote("hola", "c1")).toBe("hola");
    setPanelVisual({ id: `artifact:${id}:1`, src: "x", title: "Sin título", artifactId: id, artifactVersion: 1 });
    expect(withOpenArtifactNote("hazlo azul", "c1")).toContain(`artifact ${id} ("Sin título", design)`);
    expect(withOpenArtifactNote("y más grande", "c1")).toBe("y más grande");
  });
});

describe("a new artifact's empty page", () => {
  it("says it's empty and asks Nyxs for the first piece, its texts escaped", () => {
    const html = blankArtifactPage("design", "Este lienzo aún no tiene <mesas>.", 'Añadir "una"', "es-ES");
    expect(html).toContain("Este lienzo aún no tiene &lt;mesas&gt;.");
    expect(html).toContain('window.sendPrompt(&quot;Añadir \\&quot;una\\&quot;&quot;)');
    expect(html).toContain('lang="es-ES"');
  });
});
