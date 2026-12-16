import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { invoke } from "@/lib/ipc";
import { base64ToBytes } from "@/lib/base64";

/** A name to offer when saving: the file's own, else one from the description. */
function saveName(src: string, alt: string, mediaType: string): string {
  const ext = mediaType.includes("jpeg") ? "jpg" : mediaType.split("/")[1]?.split(/[;+]/)[0] || "png";
  const own = src.split(/[?#]/)[0].split(/[\\/]/).pop() ?? "";
  if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(own)) return decodeURIComponent(own);
  const base = alt.trim().replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || "image";
  return `${base}.${ext}`;
}

/** Writes `bytes` to a path the user chose (a save dialog's), sent as the raw body. */
export const saveFileBytes = (path: string, bytes: Uint8Array) =>
  invoke<void>("nyxs_artifact_save_bytes", bytes, { headers: { "x-path": encodeURIComponent(path) } });

/** Asks where to save the picture and writes it there. A web image is fetched through Tauri,
 *  which a site's cross-origin rules don't stop. */
export async function downloadImage(url: string, src: string, alt: string): Promise<void> {
  let bytes: Uint8Array;
  let mediaType: string;
  if (url.startsWith("data:")) {
    mediaType = url.slice(5, url.indexOf(";"));
    bytes = base64ToBytes(url.slice(url.indexOf(",") + 1));
  } else {
    const fetchImpl = "__TAURI_INTERNALS__" in window ? (tauriFetch as unknown as typeof fetch) : fetch;
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    mediaType = res.headers.get("content-type") ?? "image/png";
    bytes = new Uint8Array(await res.arrayBuffer());
  }
  const name = saveName(src, alt, mediaType);
  const ext = name.split(".").pop() ?? "png";
  const path = await saveDialog({ defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (!path) return;
  await saveFileBytes(path, bytes);
}
