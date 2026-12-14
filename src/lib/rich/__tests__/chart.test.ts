import { describe, expect, it } from "vitest";
import { niceScale, numberFormat, parseChart, valueRange } from "../chart";

const chart = (o: object) => parseChart(JSON.stringify(o));

describe("parseChart", () => {
  it("reads a line chart, with its gaps", () => {
    const c = chart({ type: "line", title: "T", labels: ["a", "b", "c"], y: { unit: "ms" }, series: [{ name: "API", values: [1, null, "3"] }] })!;
    expect(c).toMatchObject({ type: "line", title: "T", labels: ["a", "b", "c"], unit: "ms" });
    expect(c.series[0].values).toEqual([1, null, 3]);
  });

  it("numbers the labels it wasn't given", () => {
    expect(chart({ type: "bar", labels: ["a"], series: [{ values: [1, 2] }] })!.labels).toEqual(["a", "2"]);
  });

  it("reads a scatter's points as objects or pairs, without the broken ones", () => {
    const c = chart({ type: "scatter", series: [{ points: [{ x: 1, y: 2, label: "p" }, [3, 4], { x: 1 }] }] })!;
    expect(c.series[0].points).toEqual([{ x: 1, y: 2, label: "p" }, { x: 3, y: 4, label: undefined }]);
  });

  it("forgives a trailing comma", () => {
    expect(parseChart('{"type":"bar","series":[{"values":[1,2,],}]}')).not.toBeNull();
  });

  it.each(["", "hola", "[]", '{"type":"radar","series":[{"values":[1]}]}', '{"type":"bar","series":[]}', '{"type":"bar","series":[{"values":["x"]}]}'])("has nothing to draw in %j", (s) => {
    expect(parseChart(s)).toBeNull();
  });

  it("doesn't stack values on both sides of zero", () => {
    expect(chart({ type: "bar", stacked: true, series: [{ values: [1] }, { values: [-1] }] })!.stacked).toBe(false);
  });
});

describe("the axis", () => {
  it("takes round ticks that cover the values", () => {
    expect(niceScale(0, 4730, 5).ticks).toEqual([0, 1000, 2000, 3000, 4000, 5000]);
    expect(niceScale(0, 0.3, 3).ticks).toEqual([0, 0.1, 0.2, 0.3]);
  });

  it("works with a single value and with fixed limits", () => {
    const one = niceScale(7, 7, 5);
    expect(one.max).toBeGreaterThan(one.min);
    expect(niceScale(0, 80, 5, { min: 0, max: 100 })).toMatchObject({ min: 0, max: 100 });
  });

  it("starts bars at zero and draws a far line close up", () => {
    const of = (type: string) => valueRange(chart({ type, series: [{ values: [980, 1000] }] })!);
    expect(of("bar")).toEqual([0, 1000]);
    expect(of("line")).toEqual([980, 1000]);
  });

  it("adds up stacked bars", () => {
    expect(valueRange(chart({ type: "bar", stacked: true, series: [{ values: [1, 2] }, { values: [3, 4] }] })!)).toEqual([0, 6]);
  });
});

it("writes the unit where it belongs", () => {
  expect(numberFormat("en-US", "ms")(1200)).toBe("1,200 ms");
  expect(numberFormat("en-US", "$")(-5)).toBe("-$5");
  expect(numberFormat("en-US", "$", true)(12_500)).toBe("$12.5K");
});
