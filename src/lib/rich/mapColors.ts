import type { StyleSpecification } from "maplibre-gl";

interface Palette {
  land: string;
  built: string;
  green: string;
  wood: string;
  sand: string;
  water: string;
  building: string;
  minor: string;
  street: string;
  main: string;
  motorway: string;
  rail: string;
  border: string;
  text: string;
  quiet: string;
  waterText: string;
  halo: string;
}

/** The colours people know from road maps: mint parks, blue water, streets in blue greys. */
const LIGHT: Palette = {
  land: "#f6f4f1",
  built: "#f1efec",
  green: "#c5efd2",
  wood: "#b3e6c3",
  sand: "#f6edcf",
  water: "#8fd8ec",
  building: "#e6e3de",
  minor: "#e1e6ee",
  street: "#d2dae6",
  main: "#bccadb",
  motorway: "#8fabcd",
  rail: "#d5d3d0",
  border: "#a9a7a4",
  text: "#33373c",
  quiet: "#63676d",
  waterText: "#2d7d95",
  halo: "#ffffff",
};

const DARK: Palette = {
  land: "#23272d",
  built: "#272b32",
  green: "#20463a",
  wood: "#1e4034",
  sand: "#38352a",
  water: "#12374a",
  building: "#2e333b",
  minor: "#343a44",
  street: "#3d4552",
  main: "#4a566a",
  motorway: "#5d7796",
  rail: "#3a3f47",
  border: "#5c626b",
  text: "#e0e3e7",
  quiet: "#a3a9b2",
  waterText: "#7fbcd2",
  halo: "#1c1f24",
};

const HIDDEN = /^(natural_earth|building-3d|.*hatching|.*one_way.*|road_area_pattern|landcover_wetland|park_outline|poi_r20|landuse_hospital|landuse_school)$/;

/** By a layer's id, its colour. */
const RULES: [RegExp, keyof Palette][] = [
  [/^background$/, "land"],
  [/^landuse_residential$/, "built"],
  [/^landcover_wood$/, "wood"],
  [/^landcover_sand$/, "sand"],
  [/^(park|landcover_grass|landuse_(pitch|track|cemetery))$/, "green"],
  [/^water/, "water"],
  [/^building/, "building"],
  [/^aeroway/, "street"],
  [/^boundary/, "border"],
  [/rail/, "rail"],
  [/motorway/, "motorway"],
  [/trunk_primary/, "main"],
  [/secondary_tertiary|_link/, "street"],
  [/^(road|bridge|tunnel)_/, "minor"],
];

/** The signs of a road's number: blue for motorways, amber for the rest. */
export const SHIELDS = { "nyxs-shield-blue": "#3b6fc4", "nyxs-shield-amber": "#c98522" } as const;

type Layer = StyleSpecification["layers"][number];

function recolored(layer: Layer, c: Palette, language: string): Layer {
  const l = structuredClone(layer) as { id: string; type: string; paint?: Record<string, unknown>; layout?: Record<string, unknown>; filter?: unknown; minzoom?: number; maxzoom?: number };
  l.paint ??= {};
  // Up close, every fountain has its name and the blocks of buildings cover the streets.
  if (l.id === "water_name_point_label") l.maxzoom = 13;
  if (l.id === "building") l.minzoom = 15;
  if (l.type === "symbol") {
    const layout = (l.layout ??= {});
    if (l.id === "highway-shield-non-us") {
      Object.assign(layout, {
        "icon-image": ["match", ["get", "class"], "motorway", "nyxs-shield-blue", "nyxs-shield-amber"],
        "icon-text-fit": "both",
        "icon-text-fit-padding": [2, 4, 2, 4],
        "text-font": ["Noto Sans Bold"],
        "text-size": 9,
      });
      l.paint["text-color"] = "#ffffff";
      return l as unknown as Layer;
    }
    if (/shield/.test(l.id)) return l as unknown as Layer;
    if (layout["text-field"]) layout["text-field"] = ["coalesce", ["get", `name:${language}`], ["get", "name:latin"], ["get", "name"]];
    // A stop on every corner hides the places the map is for.
    if (l.id === "poi_transit") l.filter = ["all", l.filter ?? true, ["!=", ["get", "class"], "bus"]];
    if (l.id === "label_other") layout["text-font"] = ["Noto Sans Regular"];
    l.paint["text-color"] = /water/.test(l.id) ? c.waterText : /label_(other|state)|highway|poi/.test(l.id) ? c.quiet : c.text;
    l.paint["text-halo-color"] = c.halo;
    return l as unknown as Layer;
  }
  const rule = RULES.find(([id]) => id.test(l.id));
  if (rule) {
    const color = c[rule[1]];
    l.paint[`${l.type}-color`] = color;
    if (l.type === "fill") {
      delete l.paint["fill-outline-color"];
      if (rule[1] === "green" || rule[1] === "wood") l.paint["fill-opacity"] = 1;
    }
  }
  return l as unknown as Layer;
}

/** A street map's style in the app's colours for the theme, with its names in `language`. */
export function recolor(style: StyleSpecification, dark: boolean, language: string): StyleSpecification {
  const palette = dark ? DARK : LIGHT;
  return { ...style, layers: style.layers.filter((l) => !HIDDEN.test(l.id)).map((l) => recolored(l, palette, language)) };
}
