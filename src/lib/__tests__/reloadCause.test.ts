// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { takeReloadCause, watchReloadKeys } from "@/lib/reloadCause";

watchReloadKeys();
const press = (init: KeyboardEventInit) => window.dispatchEvent(new KeyboardEvent("keydown", init));

describe("the cause of a reload", () => {
  beforeEach(() => sessionStorage.clear());

  it("tells the keys that reload the page, once", () => {
    press({ key: "F5" });
    expect(takeReloadCause()).toBe("F5");
    expect(takeReloadCause()).toContain("not asked");

    press({ key: "R", ctrlKey: true, shiftKey: true });
    expect(takeReloadCause()).toBe("Ctrl+R");
  });

  it("isn't any other key", () => {
    press({ key: "r" });
    press({ key: "r", ctrlKey: true, altKey: true });
    expect(takeReloadCause()).toContain("not asked");
  });
});
