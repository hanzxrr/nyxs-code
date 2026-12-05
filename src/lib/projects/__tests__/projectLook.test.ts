import { describe, expect, it } from "vitest";
import { iconsForSearch, PICKER_ICONS, projectAppearanceFromName, projectColorOf, projectIconOf, projectLook } from "../projectLook";

describe("a project's look from its name, as Claude's", () => {
  it("takes the icon from its last word that names one, singular or plural", () => {
    expect(projectAppearanceFromName("Payments API")?.icon).toBe("Code");
    // The last word first: "performance" is Lightning's.
    expect(projectAppearanceFromName("API performance")?.icon).toBe("Lightning");
    expect(projectAppearanceFromName("Fix the checkout bugs")?.icon).toBe("Bug");
    expect(projectAppearanceFromName("Team libraries")?.icon).toBe("Library");
  });

  it("falls back to a stable icon and colour for any other name, never yellow or the tray", () => {
    const a = projectAppearanceFromName("Nyxs Orquestador");
    expect(a).toEqual(projectAppearanceFromName("  nyxs   orquestador "));
    expect(a?.icon).not.toBe("Projects");
    for (const name of ["uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho"]) expect(projectAppearanceFromName(name)?.color).not.toBe("yellow");
    expect(projectAppearanceFromName("   ")).toBeUndefined();
  });

  it("shows an alias as the icon it stands for, and reads what an earlier build saved", () => {
    expect(projectAppearanceFromName("hiring")?.icon).toBe("Users");
    expect(PICKER_ICONS).not.toContain("Team");
    expect(projectIconOf("cpu")).toBe("Computer");
    expect(projectColorOf("teal")).toBe("aqua");
    expect(projectLook({})).toEqual({ icon: "Projects", color: undefined });
  });

  it("finds icons by their words", () => {
    expect([...iconsForSearch("api")]).toContain("Code");
    expect([...iconsForSearch("bugs")]).toContain("Bug");
    expect(iconsForSearch("").size).toBe(0);
  });
});
