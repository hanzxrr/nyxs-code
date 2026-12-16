import { describe, expect, it } from "vitest";
import { knownBoxes, Recent, rememberBoxes, sceneKey } from "../memo";

/** A `Storage` in memory, as the window's would be. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (k) => items.get(k) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (k) => void items.delete(k),
    setItem: (k, v) => void items.set(k, String(v)),
  };
}

const boxCount = (s: Storage) => [...Array(s.length).keys()].map((i) => s.key(i)).filter((k) => k && !k.endsWith("order")).length;

describe("scene memo", () => {
  it("keys an Svg by its content", () => {
    expect(sceneKey("<svg a/>")).toBe(sceneKey("<svg a/>"));
    expect(sceneKey("<svg a/>")).not.toBe(sceneKey("<svg b/>"));
  });

  it("gives back the boxes found for the same Svg, also from storage alone", () => {
    const store = memoryStorage();
    const boxes = [[1, 2, 3, 4], null];
    rememberBoxes("<svg stored/>", boxes, store);
    expect(knownBoxes("<svg stored/>", 2, store)).toEqual(boxes);
    // Another Svg, or the same with another number of pieces, finds them again.
    expect(knownBoxes("<svg other/>", 2, store)).toBeNull();
    expect(knownBoxes("<svg stored/>", 3, store)).toBeNull();
  });

  it("ignores what storage holds when it isn't boxes", () => {
    const store = memoryStorage();
    store.setItem(`nyxs.sceneBoxes.v1:${sceneKey("<svg broken/>")}`, '[["x", 1, 2, 3]]');
    store.setItem(`nyxs.sceneBoxes.v1:${sceneKey("<svg cut/>")}`, "[[1, 2");
    store.setItem(`nyxs.sceneBoxes.v1:${sceneKey("<svg fine/>")}`, "[[1, 2, 3, 4]]");
    expect(knownBoxes("<svg broken/>", 1, store)).toBeNull();
    expect(knownBoxes("<svg cut/>", 1, store)).toBeNull();
    expect(knownBoxes("<svg fine/>", 1, store)).toEqual([[1, 2, 3, 4]]);
  });

  it("keeps a few scenes stored, forgetting the oldest", () => {
    const store = memoryStorage();
    for (let i = 0; i < 12; i++) rememberBoxes(`<svg n="${i}"/>`, [[i, 0, 1, 1]], store);
    expect(boxCount(store)).toBe(8);
    expect(knownBoxes(`<svg n="11"/>`, 1, store)).toEqual([[11, 0, 1, 1]]);
  });

  it("forgets the entry used longest ago", () => {
    const r = new Recent<number>(2);
    r.set("a", 1);
    r.set("b", 2);
    r.get("a");
    r.set("c", 3);
    expect(r.get("a")).toBe(1);
    expect(r.get("b")).toBeUndefined();
    expect(r.get("c")).toBe(3);
  });
});
