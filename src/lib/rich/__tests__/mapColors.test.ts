import { expect, it } from "vitest";
import type { StyleSpecification } from "maplibre-gl";
import { recolor } from "../mapColors";

const layer = (id: string, type: string, more: object = {}) => ({ id, type, source: "s", "source-layer": "x", ...more });
const STYLE = {
  version: 8,
  sources: {},
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#f8f4f0" } },
    layer("building-3d", "fill-extrusion"),
    layer("water", "fill", { paint: { "fill-color": "#9ebdff" } }),
    layer("road_motorway", "line", { paint: { "line-color": "#fc8", "line-width": 3 } }),
    layer("label_city", "symbol", { layout: { "text-field": ["get", "name"] } }),
    layer("road_shield_us", "symbol", { layout: { "icon-image": "us" } }),
  ],
} as unknown as StyleSpecification;

it("gives the map the theme's colours and the app's language, and leaves the rest as it was", () => {
  const before = JSON.stringify(STYLE);
  const read = (dark: boolean) => Object.fromEntries(recolor(STYLE, dark, "es").layers.map((l) => [l.id, l as { paint: Record<string, unknown>; layout?: Record<string, unknown> }]));
  const [light, dark] = [read(false), read(true)];
  expect(light["building-3d"]).toBeUndefined();
  expect(light.water.paint["fill-color"]).not.toBe(dark.water.paint["fill-color"]);
  expect(light.road_motorway.paint).toMatchObject({ "line-width": 3 });
  expect(light.road_motorway.paint["line-color"]).not.toBe("#fc8");
  expect(light.label_city.layout!["text-field"]).toEqual(["coalesce", ["get", "name:es"], ["get", "name:latin"], ["get", "name"]]);
  expect(light.road_shield_us.layout).toEqual({ "icon-image": "us" });
  expect(JSON.stringify(STYLE)).toBe(before);
});
