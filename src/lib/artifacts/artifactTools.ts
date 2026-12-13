import { ARTIFACT_TYPES, isArtifactType, type Artifact, type ArtifactType } from "./types";
import { artifactById, artifactsSnapshot, createArtifact, ensureArtifactsLoaded, readArtifactPage, saveArtifact, updateArtifactPage } from "./artifactStore";
import { requestShowArtifact } from "./artifactPanel";
import { ARTIFACTS_MCP_SERVER } from "./names";
import { DESIGN_ARTBOARDS_TOOL } from "./design/designAgent";
import { MAIN_BOARD_ID } from "./design/model";
import { noteNyxsWork } from "./design/nyxsWork";
import { localDateTime } from "@/lib/localDate";

// The agent's tools for the user's artifacts (the Artifacts page): make one,
// change it, read it, list them. One set of definitions serves the built-in models (agentTools.ts)
// and the agents with their own CLI, through the `nyxs-artifacts` MCP server Nyxs hosts
// (artifactsMcp.ts).

export { ARTIFACTS_MCP_SERVER };

/** How each kind should be made; the agent reads it in the create tool's description. */
const KIND_GUIDE: Record<ArtifactType, string> = {
  document: "a document people read and edit: a centered column (max ~720px) of well-set prose with headings, lists, tables and callouts, printable.",
  slides: "a slide deck: 16:9 slides scaled to fit the window, one shown at a time, with arrow keys, clicks and a counter to move between them, and a presenter-friendly look.",
  sheet: "a spreadsheet: a grid with column letters and row numbers, real cells the user can edit, formulas (SUM, AVERAGE…) that recompute, and number formatting.",
  design: "a design: screens, flows or graphics laid out as artboards on one canvas, at their real sizes, finished and exact (real copy, colors, type), never wireframes. The html you give is its first artboard; add more (one per screen or state) with design_artboards.",
  data: "data shown as charts, numbers and tables, each figure labeled with its source; interactive filters where they help.",
  whiteboard: "a whiteboard: boxes, arrows and sticky notes on a large canvas the user can pan and drag things on, to explain or plan something.",
  other: "any other page: a tool, a calculator, a game, an interactive explainer.",
};

const TYPE_LIST = [...ARTIFACT_TYPES, "other"].map((k) => `- "${k}": ${KIND_GUIDE[k as ArtifactType]}`).join("\n");

export const ARTIFACTS_INSTRUCTIONS =
  "The user's artifacts in Nyxs: standalone pages (documents, slides, sheets, designs, data, whiteboards) kept on their Artifacts page, outside any project. " +
  "When the user asks for one of those, or for something they'll keep, reopen or share rather than read once, make it with create_artifact: it opens in the panel beside the chat. " +
  "To change one, update_artifact (small edits with edits, a rewrite with html); read_artifact and list_artifacts find and read them. " +
  "A quick visual that only answers the question stays a ```preview block in the chat.";

export interface ArtifactToolRun {
  /** The chat the agent runs in. */
  chat?: string;
  /** The folder that chat works in. */
  workspace?: string | null;
}

export interface ArtifactToolDef {
  /** The built-in models' name ("CreateArtifact"). */
  name: string;
  /** The MCP tool's name ("create_artifact"). */
  mcpName: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  readOnly: boolean;
  /** Resolves with what to tell the model; throws when nothing was done. */
  run(input: Record<string, unknown>, ctx: ArtifactToolRun): Promise<string>;
}

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const MAX_READ = 120_000;

function describe(a: Artifact): string {
  return `${a.id} · "${a.name}" · ${a.type} · v${a.version} · changed ${localDateTime(a.updatedAt)}`;
}

function found(id: string): Artifact {
  const a = artifactById(id);
  if (!a) throw new Error(`No artifact ${id}. list_artifacts gives the ids.`);
  return a;
}

interface Edit {
  old_string: string;
  new_string: string;
  replace_all?: boolean;
}

/** `html` with each edit applied in turn; throws naming the first one that doesn't fit. */
export function applyArtifactEdits(html: string, edits: Edit[]): string {
  let out = html;
  edits.forEach((e, i) => {
    const from = str(e.old_string);
    if (!from) throw new Error(`Edit ${i + 1}: old_string is empty.`);
    const count = out.split(from).length - 1;
    if (count === 0) throw new Error(`Edit ${i + 1}: old_string isn't in the artifact. Read it again with read_artifact.`);
    if (count > 1 && !e.replace_all) throw new Error(`Edit ${i + 1}: old_string is in the artifact ${count} times. Give more context, or set replace_all.`);
    out = e.replace_all ? out.split(from).join(str(e.new_string)) : out.replace(from, () => str(e.new_string));
  });
  return out;
}

const artifactId = { type: "string", description: "The artifact's id, from create_artifact or list_artifacts." };

export const ARTIFACT_TOOLS: ArtifactToolDef[] = [
  {
    name: "CreateArtifact",
    mcpName: "create_artifact",
    description: `Make a new artifact on the user's Artifacts page and open it in the panel beside the chat. An artifact is one standalone HTML page (inline CSS and JS; libraries only from cdnjs.cloudflare.com, cdn.jsdelivr.net, unpkg.com or esm.sh) that works on its own, kept with its version history. Pick its type:
${TYPE_LIST}
Make it finished and exact: real content in the user's language, a designed look, every control working, no placeholders. Name it as the user would (a few words, in their language). Say in one sentence what you made; the user sees it in the panel.`,
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: [...ARTIFACT_TYPES, "other"], description: "Its kind." },
        name: { type: "string", description: "Its name, as it shows on the Artifacts page." },
        html: { type: "string", description: "The whole page: a full HTML document." },
        description: { type: "string", description: "One line on what it is (optional)." },
      },
      required: ["type", "name", "html"],
      additionalProperties: false,
    },
    readOnly: false,
    run: async (input, ctx) => {
      await ensureArtifactsLoaded();
      const type = isArtifactType(input.type) ? input.type : "other";
      const html = str(input.html);
      if (!html.trim()) throw new Error("html is empty: give the whole page.");
      const a = await createArtifact({ name: str(input.name), type, html, description: str(input.description), sessionId: ctx.chat, workspace: ctx.workspace });
      requestShowArtifact({ chat: ctx.chat, id: a.id });
      return `Created artifact ${a.id} ("${a.name}", ${a.type}, version 1). It's open in the panel beside the chat and on the Artifacts page.`;
    },
  },
  {
    name: "UpdateArtifact",
    mcpName: "update_artifact",
    description: "Change an artifact: each call saves a new version (older ones stay in its history). Give edits (exact old_string → new_string replacements, applied in order, like Edit) for small changes, or html to replace the whole page. name renames it. The panel beside the chat shows the new version.",
    inputSchema: {
      type: "object",
      properties: {
        artifact_id: artifactId,
        edits: {
          type: "array",
          description: "Replacements in the current page, applied in order.",
          items: {
            type: "object",
            properties: {
              old_string: { type: "string", description: "Text in the page, exactly; unique unless replace_all." },
              new_string: { type: "string", description: "What replaces it." },
              replace_all: { type: "boolean", description: "Replace every occurrence." },
            },
            required: ["old_string", "new_string"],
            additionalProperties: false,
          },
        },
        html: { type: "string", description: "The whole new page, instead of edits." },
        name: { type: "string", description: "A new name." },
      },
      required: ["artifact_id"],
      additionalProperties: false,
    },
    readOnly: false,
    run: async (input, ctx) => {
      await ensureArtifactsLoaded();
      const a = found(str(input.artifact_id));
      const edits = Array.isArray(input.edits) ? (input.edits as Edit[]) : [];
      const html = str(input.html);
      const name = str(input.name).trim();
      if (!edits.length && !html.trim() && !name) throw new Error("Nothing to change: give edits, html or name.");
      let next = a;
      if (edits.length || html.trim()) {
        const page = html.trim() ? html : applyArtifactEdits(await readArtifactPage(a.id), edits);
        next = await updateArtifactPage(a.id, page, { sessionId: ctx.chat, workspace: ctx.workspace });
        // A design's page is its first artboard: the editor can follow Nyxs to it.
        if (a.type === "design") noteNyxsWork(a.id, ctx.chat, MAIN_BOARD_ID);
      }
      if (name && name !== next.name) {
        next = { ...next, name };
        await saveArtifact(next);
      }
      requestShowArtifact({ chat: ctx.chat, id: a.id });
      return `Updated artifact ${a.id} ("${next.name}") to version ${next.version}.`;
    },
  },
  {
    name: "ReadArtifact",
    mcpName: "read_artifact",
    description: "Read an artifact's page (its HTML), the current version or an older one.",
    inputSchema: {
      type: "object",
      properties: { artifact_id: artifactId, version: { type: "number", description: "An older version to read (default: the current one)." } },
      required: ["artifact_id"],
      additionalProperties: false,
    },
    readOnly: true,
    run: async (input) => {
      await ensureArtifactsLoaded();
      const a = found(str(input.artifact_id));
      const version = typeof input.version === "number" ? input.version : undefined;
      const html = await readArtifactPage(a.id, version);
      const head = `Artifact ${a.id} ("${a.name}", ${a.type}), version ${version ?? a.version} of ${a.version}:\n\n`;
      return head + (html.length > MAX_READ ? `${html.slice(0, MAX_READ)}\n… (cut at ${MAX_READ} characters)` : html);
    },
  },
  {
    name: "ListArtifacts",
    mcpName: "list_artifacts",
    description: "List the user's artifacts, most recently changed first: id, name, type, version and when it changed. query keeps those whose name contains it.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "Part of the name to look for (optional)." } },
      additionalProperties: false,
    },
    readOnly: true,
    run: async (input) => {
      await ensureArtifactsLoaded();
      const q = str(input.query).trim().toLowerCase();
      const list = [...artifactsSnapshot()]
        .filter((a) => !q || a.name.toLowerCase().includes(q))
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 50);
      return list.length ? list.map(describe).join("\n") : q ? `No artifact's name contains "${q}".` : "The user has no artifacts yet.";
    },
  },
  DESIGN_ARTBOARDS_TOOL,
];

const BY_NAME = new Map(ARTIFACT_TOOLS.flatMap((d) => [[d.name, d], [d.mcpName, d], [`mcp__${ARTIFACTS_MCP_SERVER}__${d.mcpName}`, d]] as const));

/** The artifact tool a call names, by its built-in, MCP or qualified MCP name. */
export const artifactToolFor = (toolName: string): ArtifactToolDef | undefined => BY_NAME.get(toolName);
