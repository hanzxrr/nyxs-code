import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("remotion", () => ({ staticFile: (p: string) => `/static/${p}` }));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nyxs-asset-library-test-"));
process.env.NYXS_ASSET_LIBRARY = dir;
const lib = await import("../../../../src-tauri/resources/video-template/nyxs/lib/assetLibrary.mjs");
// Loaded by path at run time, like kit3d.test.ts: the kit is typed with the runtime's packages.
const kitFile = "../../../../src-tauri/resources/video-template/nyxs/kit3d/library.ts";
const { asset, ASSET_MARK } = await import(/* @vite-ignore */ kitFile);

afterAll(() => {
  delete process.env.NYXS_ASSET_LIBRARY;
  fs.rmSync(dir, { recursive: true, force: true });
});

const card = (id: string, license: string, credit: string) => {
  const folder = path.join(dir, "items", id);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "asset.json"), JSON.stringify({ id, name: id, license: { id: license }, credit, source: { url: `https://x/${id}` } }));
};

describe("the asset library in scenes and renders", () => {
  it("gives a library URL and tells the page once per asset", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(asset("sketchfab.urban-10", "scene.gltf")).toBe("/static/library/sketchfab.urban-10/scene.gltf");
    expect(asset("sketchfab.urban-10", "/textures/a.png")).toBe("/static/library/sketchfab.urban-10/textures/a.png");
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(`${ASSET_MARK} sketchfab.urban-10`);
    expect(`${ASSET_MARK} `).toBe(lib.ASSET_MARK);
    log.mockRestore();
  });

  it("collects what a page used, and writes the credits beside the video", () => {
    card("sketchfab.urban-10", "CC-BY-4.0", "Urban '10, de Daniel Zhabotinsky (Sketchfab), CC BY 4.0");
    card("polyhaven.clean_asphalt", "CC0-1.0", "Clean Asphalt, de Dimitrios Savva (Poly Haven), CC0");
    const seen: string[] = [];
    const c = lib.assetCollector((l: { text: string }) => seen.push(l.text));
    c.onBrowserLog({ text: "[nyxs-asset] sketchfab.urban-10" });
    c.onBrowserLog({ text: "[nyxs-asset] polyhaven.clean_asphalt" });
    c.onBrowserLog({ text: "[nyxs-asset] sketchfab.urban-10" });
    c.onBrowserLog({ text: "[nyxs-asset] ../escape" });
    c.onBrowserLog({ text: "something else" });
    c.onBrowserLog({ text: "[nyxs-asset] sketchfab.gone" });
    expect([...c.ids].sort()).toEqual(["polyhaven.clean_asphalt", "sketchfab.gone", "sketchfab.urban-10"]);
    expect(seen).toHaveLength(6);
    const video = path.join(dir, "out", "short.mp4");
    fs.mkdirSync(path.dirname(video), { recursive: true });
    const file = lib.writeAssetsFile(video, c.ids);
    expect(file).toBe(`${video}.assets.json`);
    const { assets } = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(assets.map((a: { id: string }) => a.id)).toEqual(["polyhaven.clean_asphalt", "sketchfab.gone", "sketchfab.urban-10"]);
    expect(assets[2]).toMatchObject({ license: "CC-BY-4.0", credit: "Urban '10, de Daniel Zhabotinsky (Sketchfab), CC BY 4.0" });
    expect(assets[1]).toMatchObject({ missing: true, credit: "" });
  });

  it("links a bundle's public/library to the library", () => {
    const bundle = path.join(dir, "bundle");
    lib.linkLibrary(bundle);
    lib.linkLibrary(bundle);
    expect(fs.realpathSync(path.join(bundle, "public", "library"))).toBe(fs.realpathSync(lib.libraryItems()));
    expect(fs.existsSync(path.join(bundle, "public", "library", "sketchfab.urban-10", "asset.json"))).toBe(true);
    // Unlinked before the folder goes: removing a junction's folder must not empty the library.
    fs.rmSync(path.join(bundle, "public", "library"), { recursive: true, force: true });
    expect(fs.existsSync(path.join(lib.libraryItems(), "sketchfab.urban-10", "asset.json"))).toBe(true);
  });
});
