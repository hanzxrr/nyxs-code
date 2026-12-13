// Bringing in media and Remotion scenes.

import { invoke } from "@/lib/ipc";
import * as edits from "@/lib/video/agentEdits";
import { VideoToolError } from "@/lib/video/agentEdits";
import type { SceneClip } from "@/lib/video/timelineSchema";
import { importMedia, listProjects } from "@/lib/video/videoApi";
import { targetFor, type VideoTarget } from "@/lib/video/videoControl";
import { type VideoToolDef, schema } from "./toolDef";
import { edit, absolute } from "./shared";
import { ensureRuntime } from "./jobs";

/** A path ready for the player, or a refusal the model understands: scenes live in one folder. */
function sceneFileName(file: unknown): string {
  const name = String(file ?? "").trim();
  if (!name || /[\\/]|\.\./.test(name)) throw new VideoToolError(`file must be a file name inside scenes/, like "TitleCard.tsx", got ${JSON.stringify(file)}.`);
  const withExtension = /\.(tsx|ts|jsx|js)$/i.test(name) ? name : `${name}.tsx`;
  if (!withExtension.toLowerCase().endsWith(".tsx")) {
    throw new VideoToolError(`A scene's file is a .tsx, like "TitleCard.tsx"; the player only compiles those. Got ${JSON.stringify(file)}.`);
  }
  return withExtension;
}

interface SceneCheckError {
  file: string | null;
  line: number | null;
  column: number | null;
  text: string;
  lineText: string | null;
}

interface SceneCheck {
  ok: boolean;
  errors: SceneCheckError[];
}

/** Compiles a scene with the player's own build, before anything is written or after a file edit. */
async function checkSceneCode(t: VideoTarget, file: string, code: string | undefined, toolCallId?: string): Promise<SceneCheck> {
  await ensureRuntime(toolCallId);
  return invoke<SceneCheck>("video_check_scene", { workspace: t.workspace, slug: t.slug, file, code: code ?? null });
}

function sceneCheckLines(r: SceneCheck): string {
  return r.errors
    .map((e) => `${e.file ?? `scenes/${"?"}`}${e.line ? `:${e.line}${e.column ? `:${e.column}` : ""}` : ""}: ${e.text}${e.lineText ? `\n    ${e.lineText.trim()}` : ""}`)
    .join("\n");
}

export const SCENE_TOOLS: VideoToolDef[] = [
  {
    name: "import_media",
    description: "Copies files (video, image, audio, font) into the project's media/, probes their length, size and fps, and adds them to the assets. Returns their ids for add_clip.",
    inputSchema: schema({ paths: { type: "array", items: { type: "string" }, description: "Files to import." } }, ["paths"]),
    readOnly: false,
    run: async ({ paths }, ctx) => {
      const list = Array.isArray(paths) ? paths.map(String) : [];
      if (!list.length) throw new VideoToolError("Pass the files in paths.");
      const t = await targetFor(ctx);
      await ensureRuntime(ctx.toolCallId);
      const assets = await importMedia(t.workspace, t.slug, list.map((p) => absolute(ctx, t.workspace, p)));
      return edit(ctx, (tl) => {
        const known = new Set(tl.assets.map((a) => a.id));
        const added = assets.filter((a) => !known.has(a.id));
        return {
          timeline: added.length ? { ...tl, assets: [...tl.assets, ...added] } : tl,
          message: `Imported (no clips yet; add them with add_clip):\n${assets.map((a) => `${a.id} ${a.kind} "${a.name}"${a.durationInFrames ? ` ${a.durationInFrames}f@${a.fps}` : ""}${a.width ? ` ${a.width}×${a.height}` : ""}`).join("\n")}`,
        };
      });
    },
  },
  {
    name: "add_scene",
    description:
      "Adds a custom React scene: writes scenes/<file> when code is given (see the video skill's Remotion rules) and puts a scene clip on the timeline. The code is compiled with the player's own build first: if it has errors, nothing is written or added and you get them as file:line:column to fix. The player rebuilds by itself: look with screenshot, and read build errors with console_logs. Without code, it uses a file already in scenes/ (TitleCard.tsx, LowerThird.tsx, LogoReveal.tsx come with new projects).",
    inputSchema: schema(
      {
        file: { type: "string", description: "File name in scenes/, like \"StatCounter.tsx\"." },
        export_name: { type: "string", description: "The named export; the file's name by default." },
        code: { type: "string", description: "The file's whole source. It replaces what the file has." },
        props: { type: "object" },
        from: { type: "number", description: "The playhead by default." },
        durationInFrames: { type: "number", description: "3 s by default." },
        track_id: { type: "string" },
        name: { type: "string" },
      },
      ["file"],
    ),
    readOnly: false,
    run: async (input, ctx) => {
      const file = sceneFileName(input.file);
      const exportName = typeof input.export_name === "string" && input.export_name ? input.export_name : file.replace(/\.[^.]+$/, "");
      const t = await targetFor(ctx);
      if (typeof input.code === "string") {
        const checked = await checkSceneCode(t, file, input.code, ctx.toolCallId);
        if (!checked.ok) {
          throw new VideoToolError(`The scene wasn't written: scenes/${file} doesn't compile.\n${sceneCheckLines(checked)}\nFix these and call add_scene again; the file and the timeline are unchanged.`);
        }
        const project = (await listProjects(t.workspace)).find((p) => p.slug === t.slug);
        const path = `${(project?.path ?? `${t.workspace}/videos/${t.slug}`).replace(/\\/g, "/")}/scenes/${file}`;
        await ctx.trackEdit?.(path);
        await invoke<string>("agent_write_file", { path, content: input.code, scope: null, allowConfig: false, expectedMtime: null });
      }
      const raw: Partial<SceneClip> & { type: "scene" } = { type: "scene", file, exportName, props: (input.props as Record<string, unknown> | undefined) ?? {}, name: typeof input.name === "string" ? input.name : undefined };
      if (input.from !== undefined) raw.from = Number(input.from);
      if (input.durationInFrames !== undefined) raw.durationInFrames = Number(input.durationInFrames);
      return edit(ctx, (tl, c, target) => edits.addClip(tl, c, { clip: raw, track_id: input.track_id }, target.playhead()));
    },
  },
  {
    name: "check_scene",
    description:
      "Compiles one scene with the player's own build (the same esbuild, imports and plugins) without changing anything, and returns the errors the player would hit as file:line:column. Use it after editing a scene with the file tools, or to check one already in scenes/. With code it checks that source; without it, the file.",
    inputSchema: schema(
      {
        file: { type: "string", description: "File name in scenes/, like \"StatCounter.tsx\"." },
        code: { type: "string", description: "Source to check instead of the file's." },
      },
      ["file"],
    ),
    readOnly: true,
    run: async ({ file, code }, ctx) => {
      const t = await targetFor(ctx);
      const name = sceneFileName(file);
      const r = await checkSceneCode(t, name, typeof code === "string" ? code : undefined, ctx.toolCallId);
      return { text: r.ok ? `scenes/${name} compiles cleanly.` : `scenes/${name} does not compile:\n${sceneCheckLines(r)}` };
    },
  },
];
