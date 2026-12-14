import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { invoke } from "@/lib/ipc";

/** A name to offer when saving: the file's own, else one from the description. */
function saveName(src: string, alt: string, mediaType: string): string {
  const ext = mediaType.includes("jpeg") ? "jpg" : mediaType.split("/")[1]?.split(/[;+]/)[0] || "png";
  const own = src.split(/[?#]/)[0].split(/[\\/]/).pop() ?? "";
  if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(own)) return decodeURIComponent(own);
  const base = alt.trim().replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 60) || "image";
  return `${base}.${ext}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Asks where to save the picture and writes it there. A web image is fetched through Tauri,
 *  which a site's cross-origin rules don't stop. */
export async function downloadImage(url: string, src: string, alt: string): Promise<void> {
  let base64: string;
  let mediaType: string;
  if (url.startsWith("data:")) {
    mediaType = url.slice(5, url.indexOf(";"));
    base64 = url.slice(url.indexOf(",") + 1);
  } else {
    const fetchImpl = "__TAURI_INTERNALS__" in window ? (tauriFetch as unknown as typeof fetch) : fetch;
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    mediaType = res.headers.get("content-type") ?? "image/png";
    base64 = bytesToBase64(new Uint8Array(await res.arrayBuffer()));
  }
  const name = saveName(src, alt, mediaType);
  const ext = name.split(".").pop() ?? "png";
  const path = await saveDialog({ defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (!path) return;
  await invoke("nyxs_artifact_save_bytes", { path, data: base64 });
}
