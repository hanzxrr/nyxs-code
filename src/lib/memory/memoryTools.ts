import { forgetNote, NOTE_TYPES, recallNote, saveNote } from "./memoryStore";
import { notesToolsFor } from "./memoryPrompt";
import { reviewText } from "./reviewText";

// The agent's tools for the project's notes. One set of definitions serves the built-in models
// (tools/Memory/tool.ts) and the agents with their own CLI, through the `nyxs-memory` MCP server
// Nyxs hosts (memoryMcp.ts).

export interface MemoryToolRun {
  /** The chat the agent runs in. */
  chat?: string;
  workspace: string | null;
}

export interface MemoryToolDef {
  /** The built-in models' name ("SaveMemory"). */
  name: string;
  /** The MCP tool's name ("save_memory"). */
  mcpName: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  readOnly: boolean;
  /** Resolves with what to tell the model; throws when nothing was done. */
  run(input: Record<string, unknown>, ctx: MemoryToolRun): Promise<string>;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

function folder(ctx: MemoryToolRun): string {
  if (!notesToolsFor(ctx.workspace, ctx.chat)) throw new Error("There are no notes here: they are kept for a project folder on this computer.");
  return ctx.workspace as string;
}

export const MEMORY_TOOLS: MemoryToolDef[] = [
  {
    name: "SaveMemory",
    mcpName: "save_memory",
    description:
      "Save a durable note about the user or this project, which every agent and later session reads: one fact per note. Saving a topic that already has a note changes it, once you say so with replaces. " +
      "The user sees the note in the chat and can undo it. It answers with the notes that look like it, for you to fix or remove the ones it makes wrong.",
    inputSchema: {
      type: "object",
      properties: {
        topic: { type: "string", description: 'What the note is about, in two to five words that stay the same when the fact changes: "auth-model", "deploy-steps". In Latin letters; it names the note.' },
        title: { type: "string", description: "A short title, in the user's language." },
        description: { type: "string", description: "The fact in one line: it goes in the index every session reads, and decides whether the note gets opened." },
        type: {
          type: "string",
          enum: [...NOTE_TYPES],
          description: "user: who they are. feedback: how they want you to work. project: decisions, constraints and state of the project. reference: where something outside the code is.",
        },
        text: { type: "string", description: "The whole note, in Markdown: the fact, why, and how to apply it. Write dates in full." },
        replaces: { type: "array", items: { type: "string" }, description: "Topics of the notes this one takes the place of; include its own topic to change a note that exists (read it first)." },
      },
      required: ["topic", "title", "description", "type", "text"],
      additionalProperties: false,
    },
    readOnly: false,
    run: async (input, ctx) => {
      const { change, similar, due } = await saveNote(
        folder(ctx),
        {
          topic: str(input.topic),
          title: str(input.title),
          description: str(input.description),
          type: str(input.type),
          text: str(input.text),
          replaces: Array.isArray(input.replaces) ? input.replaces.map(str).filter(Boolean) : [],
        },
        ctx.chat,
      );
      const done = change.action === "updated" ? `Updated the note "${change.topic}".` : `Saved the note "${change.topic}".`;
      const gone = change.replaced.length ? ` Removed the ones it replaces: ${change.replaced.map((r) => r.topic).join(", ")}.` : "";
      return [done + gone, reviewText({ similar, due })].filter(Boolean).join("\n\n");
    },
  },
  {
    name: "ForgetMemory",
    mcpName: "forget_memory",
    description: "Remove a note that is wrong or no longer useful, by its topic. The user sees it in the chat and can undo it. To correct one, save it again instead.",
    inputSchema: {
      type: "object",
      properties: { topic: { type: "string", description: "The note's topic: its file name in the index, without .md." } },
      required: ["topic"],
      additionalProperties: false,
    },
    readOnly: false,
    run: async (input, ctx) => `Removed the note "${(await forgetNote(folder(ctx), str(input.topic), ctx.chat)).topic}".`,
  },
  {
    name: "RecallMemory",
    mcpName: "recall_memory",
    description: "Read one of the project's notes in full by its topic, or the index of all of them without one. Read a note before working on something it covers, and before changing it.",
    inputSchema: {
      type: "object",
      properties: { topic: { type: "string", description: "The note's topic: its file name in the index, without .md. Leave it out for the index." } },
      additionalProperties: false,
    },
    readOnly: true,
    run: async (input, ctx) => (await recallNote(folder(ctx), str(input.topic) || undefined)).trim() || "There are no notes yet.",
  },
];
