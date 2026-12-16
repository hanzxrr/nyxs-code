import { tool } from "@/tools/defineTool";
import { z } from "zod";
import { invoke } from "@/lib/ipc";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { loadSettings } from "@/lib/settings";

export { IMAGE_GEN_MCP_SERVER, IMAGE_GEN_MCP_TOOL, IMAGE_GEN_TOOL } from "./names";

export const IMAGE_GEN_DESCRIPTION = `Generate a picture from a text description (an illustration, a photo-like scene, an icon, a cover, a mockup) with the user's OpenAI or Google image model. It takes a few seconds to a minute.
- prompt: describe the picture fully in English: subject, setting, style, colors, composition, any text it must contain (in quotes, in the user's language).
- shape: "square" (default), "landscape" or "portrait".
It answers with the saved file's path. Then show it to the user with ![short description](path) on its own line, and don't describe it at length: they see it.
Use it only when the user asks for a picture to be made; to show an existing image, just write ![description](path or URL).`;

export const imageGenInputSchema = z.object({
  prompt: z.string().min(3).describe("What the picture shows, in detail."),
  shape: z.enum(["square", "landscape", "portrait"]).optional().describe('Default "square".'),
});

export type ImageGenInput = z.infer<typeof imageGenInputSchema>;
export type ImageGenOutput = { ok: true; path: string; model: string } | { ok: false; error: string };

// Newest first: an account that can't use a model (not released to it, retired) moves on to the next.
const OPENAI_MODELS = ["gpt-image-2.5-flare", "gpt-image-2", "gpt-image-1"];
const GOOGLE_MODELS = ["gemini-3.1-flash-image", "gemini-nano-banana-2.1", "gemini-2.5-flash-image"];

const OPENAI_SIZE = { square: "1024x1024", landscape: "1536x1024", portrait: "1024x1536" } as const;
const GOOGLE_ASPECT = { square: "1:1", landscape: "16:9", portrait: "9:16" } as const;

type Shot = { base64: string; ext: string };
/** A model the account can't use: worth trying the next one. Anything else is the answer. */
class ModelUnavailable extends Error {}

// Through Tauri: the services' APIs don't answer a webview's cross-origin requests.
const fetchImpl = (): typeof fetch => ("__TAURI_INTERNALS__" in window ? (tauriFetch as unknown as typeof fetch) : globalThis.fetch);

async function errorText(res: Response): Promise<string> {
  const body = await res.text().catch(() => "");
  try {
    const j = JSON.parse(body) as { error?: { message?: string } };
    return j.error?.message || body || `HTTP ${res.status}`;
  } catch {
    return body || `HTTP ${res.status}`;
  }
}

const unavailable = (status: number, text: string) =>
  status === 404 || /model.*(not (found|exist|supported)|does not have access|unavailable)|unknown model|is not found/i.test(text);

async function openAiImage(key: string, model: string, input: ImageGenInput): Promise<Shot> {
  const res = await fetchImpl()("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt: input.prompt, size: OPENAI_SIZE[input.shape ?? "square"], n: 1 }),
  });
  if (!res.ok) {
    const text = await errorText(res);
    if (unavailable(res.status, text)) throw new ModelUnavailable(text);
    throw new Error(`OpenAI: ${text}`);
  }
  const json = (await res.json()) as { data?: { b64_json?: string }[]; output_format?: string };
  const b64 = json.data?.[0]?.b64_json;
  if (!b64) throw new Error("OpenAI returned no image.");
  return { base64: b64, ext: json.output_format === "jpeg" ? "jpg" : json.output_format === "webp" ? "webp" : "png" };
}

async function googleImage(key: string, model: string, input: ImageGenInput): Promise<Shot> {
  const res = await fetchImpl()(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: input.prompt }] }],
      generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: GOOGLE_ASPECT[input.shape ?? "square"] } },
    }),
  });
  if (!res.ok) {
    const text = await errorText(res);
    if (unavailable(res.status, text)) throw new ModelUnavailable(text);
    throw new Error(`Google: ${text}`);
  }
  const json = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[] };
  const part = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) throw new Error("Google returned no image (the request may have been blocked by its safety filters).");
  const mime = part.inlineData.mimeType ?? "image/png";
  return { base64: part.inlineData.data, ext: mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png" };
}

type Service = { name: string; key: string; models: string[]; run: (key: string, model: string, input: ImageGenInput) => Promise<Shot> };

/** The services the user has a key for, OpenAI first. */
function services(): Service[] {
  const s = loadSettings() as Record<string, { apiKey?: string } | undefined>;
  const out: Service[] = [];
  const openai = s.openai?.apiKey?.trim();
  const google = s.google?.apiKey?.trim();
  if (openai) out.push({ name: "OpenAI", key: openai, models: OPENAI_MODELS, run: openAiImage });
  if (google) out.push({ name: "Google", key: google, models: GOOGLE_MODELS, run: googleImage });
  return out;
}

/** Whether a picture can be made now: the user has an OpenAI or Google key. */
export function imageGenAvailable(): boolean {
  return services().length > 0;
}

/** The tool's work, shared by the built-in models and the CLI agents' MCP server. */
export async function runImageGen(input: ImageGenInput): Promise<ImageGenOutput> {
  const list = services();
  if (!list.length) return { ok: false, error: "No image service is set up. The user can add an OpenAI or Google API key in Settings > Providers." };
  const errors: string[] = [];
  for (const service of list) {
    for (const model of service.models) {
      try {
        const shot = await service.run(service.key, model, input);
        const path = await invoke<string>("nyxs_generated_image_save", { data: shot.base64, ext: shot.ext });
        return { ok: true, path, model };
      } catch (e) {
        if (e instanceof ModelUnavailable) continue;
        errors.push(e instanceof Error ? e.message : String(e));
        break;
      }
    }
  }
  return { ok: false, error: errors.join(" ") || "None of the image models is available to this account." };
}

export function imageGenResultText(out: ImageGenOutput): string {
  return out.ok
    ? `Image saved to ${out.path} (made with ${out.model}). Show it now with ![short description](${out.path}) on its own line.`
    : `Error: ${out.error}`;
}

export function createImageGenTool() {
  return tool({
    description: IMAGE_GEN_DESCRIPTION,
    inputSchema: imageGenInputSchema,
    execute: async (input) => imageGenResultText(await runImageGen(input)),
  });
}
