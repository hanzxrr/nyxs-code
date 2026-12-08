// The agent's tools for the user's asset library of 3D models, textures and HDR skies
// (src-tauri/src/video/asset_library.rs): look in the library first, then on Poly Haven (CC0) and
// Sketchfab (CC BY 4.0), import what a story needs and review it before a render uses it.
import { invoke } from "@/lib/ipc";
import type { VideoToolDef, VideoToolResult } from "@/lib/videoTools";
import { VideoToolError } from "./agentEdits";

type Json = Record<string, unknown>;

const schema = (properties: Json, required?: string[]): VideoToolDef["inputSchema"] => ({ type: "object", properties, ...(required ? { required } : {}), additionalProperties: false });

const KINDS = ["model", "texture", "hdri"] as const;

/** One asset of the library as the backend lists it. */
export type AssetLine = { id: string; kind: string; name: string; tags: string[]; status: string; license: string; credit: string | null; use: string; thumbnail?: string | null };

/** A Poly Haven or Sketchfab result. */
export type AssetCandidate = {
  site: "polyhaven" | "sketchfab";
  ref: string;
  id: string;
  kind: string;
  name: string;
  authors: string[];
  tags: string[];
  license: string;
  faces?: number | null;
  animations?: number;
  thumbnail?: string | null;
  url: string;
  gameRip?: { ok: boolean; why: string };
  realBrands?: string[];
  inLibrary: boolean;
  error?: string;
};

export const assetLibrary = (request: Json) => invoke<Json>("video_asset_library", { request });

const line = (a: AssetLine) =>
  `${a.id} — ${a.name} (${a.kind}, ${a.license}${a.status === "ready" ? "" : ", PENDING review"})\n  use: ${a.use}${a.credit ? `\n  credit: ${a.credit}` : ""}${a.tags.length ? `\n  tags: ${a.tags.slice(0, 10).join(", ")}` : ""}`;

/** How a web result reads to the agent, with what speaks against it. */
export function candidateText(c: AssetCandidate): string {
  if (c.error) return `${c.site}: couldn't search (${c.error})`;
  const against = [
    c.gameRip && !c.gameRip.ok ? `LEAVE IT: looks taken from a game (${c.gameRip.why})` : "",
    c.realBrands?.length ? `LEAVE IT: named after a real make (${c.realBrands.join(", ")})` : "",
  ].filter(Boolean);
  const size = c.faces ? `, ${c.faces.toLocaleString("en")} faces` : "";
  const anim = c.animations ? `, ${c.animations} animations` : "";
  return `${c.site} ${c.ref} — ${c.name} by ${c.authors.join(", ") || "?"} (${c.kind}, ${c.license}${size}${anim})${c.inLibrary ? " [already in the library]" : ""}\n  ${c.url}${c.thumbnail ? `\n  thumbnail: ${c.thumbnail}` : ""}${against.length ? `\n  ${against.join("\n  ")}` : ""}`;
}

async function libraryTool(input: Json): Promise<VideoToolResult> {
  const action = String(input.action ?? "search");
  const r = await assetLibrary({ ...input, action });
  switch (action) {
    case "search":
    case "list": {
      const assets = (r.assets as AssetLine[]) ?? [];
      const head = `${assets.length} of ${String(r.total)} assets${input.query ? ` for "${String(input.query)}"` : ""} (library in ${String(r.dir)}).`;
      const problems = (r.problems as string[]) ?? [];
      const none = action === "search" && !assets.length ? "\nNothing: look on the web (asset_web_search)." : "";
      return { text: [head, ...assets.map(line), ...problems.map((p) => `Unreadable: ${p}`)].join("\n") + none };
    }
    case "get":
      return { text: `${JSON.stringify(r.asset, null, 2)}\nUse: ${String(r.use)}\nFolder: ${String(r.folder)}` };
    case "review":
      return { text: `Reviewed:\n${line(r.asset as AssetLine)}` };
    case "remove":
      return { text: `Removed ${String(r.removed)}.` };
    case "adopt":
      return { text: `Adopted:\n${line(r.asset as AssetLine)}` };
    default:
      throw new VideoToolError(`Unknown action "${action}".`);
  }
}

async function webSearchTool(input: Json): Promise<VideoToolResult> {
  if (!String(input.query ?? "").trim()) throw new VideoToolError("Say what to look for: query.");
  const r = await assetLibrary({ ...input, action: "web_search" });
  const parts: string[] = [];
  for (const site of ["polyhaven", "sketchfab"] as const) {
    const found = r[site] as AssetCandidate[] | undefined;
    if (!found) continue;
    parts.push(`${site === "polyhaven" ? "Poly Haven (CC0)" : "Sketchfab (CC BY 4.0, downloadable)"}: ${found.length ? "" : "nothing."}`);
    parts.push(...found.map(candidateText));
  }
  parts.push("Nothing was downloaded. Look at the thumbnails, pick, then asset_import.");
  return { text: parts.join("\n") };
}

async function importTool(input: Json): Promise<VideoToolResult> {
  const site = String(input.site ?? "");
  const ref = String(input.ref ?? "").trim();
  if (!ref) throw new VideoToolError("ref: the Poly Haven name or the Sketchfab uid, as asset_web_search gave it.");
  const r = await assetLibrary({ action: "import", site, ref, ...(typeof input.answer === "string" ? { answer: input.answer } : {}) });
  if (r.inLibrary) return { text: `Already in the library:\n${line(r.inLibrary as AssetLine)}` };
  if (typeof r.script === "string") {
    return {
      text: [
        `Checked on Sketchfab: CC BY 4.0, downloadable, no sign of a game.\n${candidateText(r.candidate as AssetCandidate)}`,
        "Now, in the built-in browser, on a tab already at https://sketchfab.com (navigate there first if needed; don't navigate it again until this is done), run this with eval and pass what it returns, as it is, to asset_import with the same ref as answer:",
        r.script,
        'If it returns {"login":true}, ask the user to sign in to Sketchfab in the built-in browser, then start over.',
      ].join("\n\n"),
    };
  }
  const a = r.asset as AssetLine;
  const next =
    a.status === "ready"
      ? "Ready to use."
      : "PENDING: before a scene uses it, look at its textures (badges, plates, labels, logos of real makes) and its page, then asset_library review with hide (material or mesh name patterns to hide, like *Carbadges*), game_rip_ok, a Spanish name and tags.";
  return { text: `Imported:\n${line(a)}\n${next}` };
}

export const ASSET_TOOLS: VideoToolDef[] = [
  {
    name: "asset_library",
    description:
      "The user's library of 3D models, photographed textures and HDR skies, shared by every project: look here first. search (query in Spanish or English, kind), list, get (one by id), review (after importing: hide, game_rip_ok, why, name, tags; makes it ready), remove (only when the user asks), adopt (bring in a folder already on disk with its card). Each result says how a scene uses it: asset(id, file) from @nyxs/3d.",
    inputSchema: schema(
      {
        action: { type: "string", enum: ["search", "list", "get", "review", "remove", "adopt"] },
        query: { type: "string" },
        kind: { type: "string", enum: [...KINDS] },
        limit: { type: "number" },
        id: { type: "string", description: "site.name, like sketchfab.urban-10." },
        hide: { type: "array", items: { type: "string" }, description: "review: material or mesh name patterns the kit hides, like *Carbadges* or *Numberplates*." },
        game_rip_ok: { type: "boolean", description: "review: false when it turned out to be taken from a game." },
        why: { type: "string" },
        name: { type: "string", description: "review: its name in Spanish." },
        tags: { type: "array", items: { type: "string" }, description: "review: more tags, Spanish and English." },
        from: { type: "string", description: "adopt: the folder or file on disk." },
        card: { type: "object", description: "adopt: its asset.json (id, kind, name, tags, files, source, author, license, credit, checks, status)." },
      },
      ["action"],
    ),
    readOnly: false,
    run: (input) => libraryTool(input),
  },
  {
    name: "asset_web_search",
    description:
      "Looks for models, textures or HDR skies on Poly Haven (CC0) and Sketchfab (downloadable CC BY 4.0 only), when the library hasn't got what the story needs. It downloads nothing. Each result says its licence, size and what speaks against it: a model that looks taken from a game or is named after a real make is left.",
    inputSchema: schema(
      {
        query: { type: "string", description: "In English: both sites search English words." },
        kind: { type: "string", enum: [...KINDS] },
        site: { type: "string", enum: ["polyhaven", "sketchfab"], description: "Only one site; both by default (Sketchfab only for models)." },
        limit: { type: "number" },
      },
      ["query"],
    ),
    readOnly: true,
    run: (input) => webSearchTool(input),
  },
  {
    name: "asset_import",
    description:
      "Brings a Poly Haven or Sketchfab asset into the library, one at a time. Poly Haven: fetched whole at once. Sketchfab, in two steps: with only ref it checks the model again and gives a script to run with eval in the built-in browser on sketchfab.com (the user's own session); then call again with ref and answer (what the script returned) to download it. Models come PENDING until asset_library review. CC0 and CC BY 4.0 go in without asking the user; never NC, ND or paid.",
    inputSchema: schema(
      {
        site: { type: "string", enum: ["polyhaven", "sketchfab"] },
        ref: { type: "string", description: "Poly Haven's name (clean_asphalt) or Sketchfab's uid." },
        answer: { type: "string", description: "Sketchfab, second step: what the browser script returned." },
      },
      ["site", "ref"],
    ),
    readOnly: false,
    run: (input) => importTool(input),
  },
];
