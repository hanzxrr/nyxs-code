// The user's asset library (models, textures, HDR skies) as the runtime sees it. It lives in
// `~/.nyxs/asset-library/items/<id>/` (src-tauri/src/video/asset_library.rs) and scenes reach it
// at `library/<id>/<file>` (the kit's `asset()`): a link `public/library` in the bundle, and the
// `/library/` route of serve.mjs. Every `asset()` call logs `[nyxs-asset] <id>` once per page; a
// render collects those and writes `<video>.assets.json` beside the video, with each asset's credit,
// so publishing can put the CC BY ones in the description.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const ASSET_MARK = "[nyxs-asset] ";

/** `NYXS_ASSET_LIBRARY` or `~/.nyxs/asset-library`, as the backend has it. */
export function libraryDir() {
  return process.env.NYXS_ASSET_LIBRARY || path.join(os.homedir(), ".nyxs", "asset-library");
}

/** The folder of every asset's folder: what `library/` points at. */
export function libraryItems() {
  return path.join(libraryDir(), "items");
}

/** An id the library could have: `site.name`, no way out of its folder. */
export function validAssetId(id) {
  return /^[a-z0-9_-]+\.[a-z0-9._-]+$/.test(id) && !id.includes("..");
}

/** `public/library` in a bundle, a link to the library's items (a junction on Windows, a symlink
 *  elsewhere, like `media/`). Made even before the library has anything, so the first asset
 *  imported while the editor is open is found. */
export function linkLibrary(serveUrl) {
  const items = libraryItems();
  const publicDir = path.join(serveUrl, "public");
  const link = path.join(publicDir, "library");
  fs.mkdirSync(items, { recursive: true });
  try {
    if (fs.realpathSync(link) === fs.realpathSync(items)) return;
  } catch {
    // No link yet, or one whose target is gone: made below.
  }
  fs.mkdirSync(publicDir, { recursive: true });
  fs.rmSync(link, { recursive: true, force: true });
  try {
    fs.symlinkSync(items, link, process.platform === "win32" ? "junction" : "dir");
  } catch (e) {
    // Another process using this bundle made it first.
    if (e.code !== "EEXIST") throw e;
  }
}

/** Collects the ids a page logs; its `onBrowserLog` can be chained after another one. */
export function assetCollector(next) {
  const ids = new Set();
  const onBrowserLog = (log) => {
    const text = log?.text ?? "";
    const at = text.indexOf(ASSET_MARK);
    if (at >= 0) {
      const id = text.slice(at + ASSET_MARK.length).trim();
      if (validAssetId(id)) ids.add(id);
    }
    next?.(log);
  };
  return { ids, onBrowserLog };
}

/** What a video shows of the library: each asset's id, name, licence and credit line, from its
 *  card (one gone from the library since is still listed, without a credit, so it is noticed). */
export function assetsUsed(ids) {
  return [...ids].sort().map((id) => {
    try {
      const card = JSON.parse(fs.readFileSync(path.join(libraryItems(), id, "asset.json"), "utf8"));
      return { id, name: card.name ?? id, license: card.license?.id ?? "", credit: card.credit ?? "", url: card.source?.url ?? "", status: card.status ?? "pending" };
    } catch {
      return { id, name: id, license: "", credit: "", url: "", missing: true };
    }
  });
}

/** `<video>.assets.json`, beside a finished video. */
export function assetsFileFor(output) {
  return `${output}.assets.json`;
}

export function writeAssetsFile(output, ids) {
  const file = assetsFileFor(output);
  fs.writeFileSync(file, JSON.stringify({ assets: assetsUsed(ids) }, null, 2) + "\n");
  return file;
}
