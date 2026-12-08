// The user's asset library (models, photographed textures, HDR skies), shared by every project:
// `~/.nyxs/asset-library`, reached at `library/` (src-tauri/src/video/asset_library.rs,
// nyxs/lib/assetLibrary.mjs). A scene or a piece of the kit names an asset by its id and file,
// never by a path in the project.
import { staticFile } from "remotion";

/** What a page logs the first time it uses an asset: a render reads it for the video's credits. */
export const ASSET_MARK = "[nyxs-asset]";

const told = new Set<string>();

/**
 * The URL of a file of a library asset: `asset("sketchfab.urban-10", "scene.gltf")`. The library
 * tool (`asset_library`) gives the exact call for each asset.
 */
export function asset(id: string, file: string): string {
  if (!told.has(id)) {
    told.add(id);
    console.log(`${ASSET_MARK} ${id}`);
  }
  return staticFile(`library/${id}/${file.replace(/^\/+/, "")}`);
}
