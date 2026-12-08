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

/** The sky a real world gets when its scene puts none (`World`). */
export const DEFAULT_SKY = { id: "polyhaven.kloofendal_48d_partly_cloudy_puresky", file: "sky.hdr" } as const;

/**
 * Where the kit's pieces found their files before the library: a folder of `media/` and the asset
 * it is now. Only the kit's own loaders read it (`kitMedia`), when they load, so a render notes just
 * what it shows.
 */
const FOLDERS: Record<string, string> = {
  "bananas": "polyhaven.bananas",
  "bark003": "ambientcg.bark003",
  "bark012": "ambientcg.bark012",
  "Barrel_01": "polyhaven.barrel_01",
  "beige_wall_001": "polyhaven.beige_wall_001",
  "bicolor_cat": "sketchfab.bicolor-cat",
  "bicycle": "sketchfab.bicycle",
  "boulder_01": "polyhaven.boulder_01",
  "box_truck": "sketchfab.box-truck",
  "chicken": "sketchfab.chicken",
  "civil_service_pack": "sketchfab.civil-service-pack",
  "clay_roof_tiles_02": "polyhaven.clay_roof_tiles_02",
  "clean_asphalt": "polyhaven.clean_asphalt",
  "coast_sand_01": "polyhaven.coast_sand_01",
  "cobblestone_floor_01": "polyhaven.cobblestone_floor_01",
  "compact_hatchback": "sketchfab.compact-hatchback",
  "conquer-89-pickup": "sketchfab.conquer-89-pickup",
  "crow": "sketchfab.crow",
  "dining_chair_02": "polyhaven.dining_chair_02",
  "dirt": "polyhaven.dirt",
  "dirty_carpet": "polyhaven.dirty_carpet",
  "duck_walk": "sketchfab.duck-walk",
  "eastern_blue_bird": "sketchfab.eastern-blue-bird",
  "eurasian_robin": "sketchfab.eurasian-robin",
  "fairheaven-sw-84": "sketchfab.fairheaven-sw-84",
  "fire_hydrant": "polyhaven.fire_hydrant",
  "food_apple_01": "polyhaven.food_apple_01",
  "food_avocado_01": "polyhaven.food_avocado_01",
  "food_kiwi_01": "polyhaven.food_kiwi_01",
  "food_lime_01": "polyhaven.food_lime_01",
  "food_pears_asian_01": "polyhaven.food_pears_asian_01",
  "food_pomegranate_01": "polyhaven.food_pomegranate_01",
  "forest_leaves_02": "polyhaven.forest_leaves_02",
  "gallinera_chair": "polyhaven.gallinera_chair",
  "gravel_floor_02": "polyhaven.gravel_floor_02",
  "grey_roof_tiles": "polyhaven.grey_roof_tiles",
  "hessian_230": "polyhaven.hessian_230",
  "island_tree_01": "polyhaven.island_tree_01",
  "island_tree_02": "polyhaven.island_tree_02",
  "kitchen_wood": "polyhaven.kitchen_wood",
  "labrador_dog": "sketchfab.labrador-dog",
  "leafset005": "ambientcg.leafset005",
  "leafset010": "ambientcg.leafset010",
  "leafy_grass": "polyhaven.leafy_grass",
  "lemon": "polyhaven.lemon",
  "mixer_truck": "sketchfab.mixer-truck",
  "mobile_crane": "sketchfab.mobile-crane",
  "modular_electricity_poles": "polyhaven.modular_electricity_poles",
  "motorcycle": "sketchfab.motorcycle",
  "namaqualand_boulder_02": "polyhaven.namaqualand_boulder_02",
  "oak_veneer_01": "polyhaven.oak_veneer_01",
  "painted_concrete": "polyhaven.painted_concrete",
  "painted_plaster_wall": "polyhaven.painted_plaster_wall",
  "painted_wooden_chair_01": "polyhaven.painted_wooden_chair_01",
  "pigeon": "sketchfab.pigeon",
  "planter_pot_clay": "polyhaven.planter_pot_clay",
  "plantsreal": "ambientcg.leaf-cutouts",
  "plastered_wall_02": "polyhaven.plastered_wall_02",
  "plastic_crate_02": "polyhaven.plastic_crate_02",
  "potted_plant_01": "polyhaven.potted_plant_01",
  "potted_plant_02": "polyhaven.potted_plant_02",
  "red_brick": "polyhaven.red_brick",
  "ribbed_concrete_wall": "polyhaven.ribbed_concrete_wall",
  "rock_07": "polyhaven.rock_07",
  "rock_09": "polyhaven.rock_09",
  "rough_wood": "polyhaven.rough_wood",
  "sand_01": "polyhaven.sand_01",
  "sand_02": "polyhaven.sand_02",
  "SchoolChair_01": "polyhaven.schoolchair_01",
  "scooter": "sketchfab.scooter",
  "seagull": "sketchfab.seagull",
  "shrub_01": "polyhaven.shrub_01",
  "shrub_04": "polyhaven.shrub_04",
  "snow_01": "polyhaven.snow_01",
  "snow_02": "polyhaven.snow_02",
  "song_sparrow": "sketchfab.song-sparrow",
  "song_sparrow_in_flight": "sketchfab.song-sparrow-in-flight",
  "sparse_grass": "polyhaven.sparse_grass",
  "stone_01": "polyhaven.stone_01",
  "stone_wall": "polyhaven.stone_wall",
  "street_lamp_01": "polyhaven.street_lamp_01",
  "sweet_potato": "polyhaven.sweet_potato",
  "tractor_02": "sketchfab.tractor-02",
  "truck_tractor": "sketchfab.truck-tractor",
  "urban-10": "sketchfab.urban-10",
  "weathered_planks": "polyhaven.weathered_planks",
  "white_planks_clean": "polyhaven.white_planks_clean",
  "white_plaster_02": "polyhaven.white_plaster_02",
  "white_rough_plaster": "polyhaven.white_rough_plaster",
  "wicker_basket_01": "polyhaven.wicker_basket_01",
  "wine_barrel_01": "polyhaven.wine_barrel_01",
  "wood_planks": "polyhaven.wood_planks",
  "wooden_bowl_01": "polyhaven.wooden_bowl_01",
  "wooden_crate_01": "polyhaven.wooden_crate_01",
  "wooden_military_crate": "polyhaven.wooden_military_crate",
  "wooden_table_02": "polyhaven.wooden_table_02",
  "WoodenChair_01": "polyhaven.woodenchair_01",
  "WoodenTable_01": "polyhaven.woodentable_01",
  "yellow_onion": "polyhaven.yellow_onion",
};

/** Files that lay loose in `media/`, and the asset and file each one is. */
const LOOSE: Record<string, readonly [string, string]> = {
  "media/car.glb": ["khronos.car-concept", "car.glb"],
  "media/sky.hdr": ["polyhaven.kloofendal_48d_partly_cloudy_puresky", "sky.hdr"],
  "media/asphalt_02_diff_2k.jpg": ["polyhaven.asphalt_02", "diff.jpg"],
  "media/asphalt_02_nor_gl_2k.jpg": ["polyhaven.asphalt_02", "nor.jpg"],
  "media/asphalt_02_rough_2k.jpg": ["polyhaven.asphalt_02", "rough.jpg"],
  "media/aerial_grass_rock_diff_2k.jpg": ["polyhaven.aerial_grass_rock", "diff.jpg"],
  "media/aerial_grass_rock_nor_gl_2k.jpg": ["polyhaven.aerial_grass_rock", "nor.jpg"],
  ...Object.fromEntries(
    (
      [
        ["drive", "polyhaven.grooved_concrete_driveway"],
        ["roof", "polyhaven.grey_roof_tiles_02"],
        ["sidewalk", "polyhaven.concrete_pavement"],
        ["siding", "polyhaven.white_planks_clean"],
        ["wall", "polyhaven.concrete_panels"],
      ] as const
    ).flatMap(([name, id]) => (["diff", "nor", "rough"] as const).map((map) => [`media/${name}_${map}.jpg`, [id, `${map}.jpg`] as const])),
  ),
};

/**
 * A file a piece of the kit loads: its library asset when it is one (noted for the credits), a URL
 * as it is, anything else from the project's `media/`.
 */
export function kitMedia(src: string): string {
  if (/^(https?:|data:|blob:|\/)/.test(src)) return src;
  const loose = LOOSE[src];
  if (loose) return asset(loose[0], loose[1]);
  const m = /^media\/([^/]+)\/(.+)$/.exec(src);
  const id = m ? FOLDERS[m[1]] : undefined;
  return id ? asset(id, m![2]) : staticFile(src);
}

/** The library asset a URL is a file of, if any. */
export function libraryIdOf(url: string): string | null {
  const m = /\/library\/([^/]+)\//.exec(url);
  return m ? decodeURIComponent(m[1]) : null;
}

/** A card's `hide` pattern (`*Carbadges*`) as a test on a mesh's or material's name. */
export function hideTest(patterns: readonly string[]): (name: string) => boolean {
  const res = patterns.map((p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`, "i"));
  return (name) => res.some((r) => r.test(name));
}
