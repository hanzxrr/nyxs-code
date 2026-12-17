import { describe, it, expect } from "vitest";
import { isInside, joinPath, normalizePath, normalizeRoots, resolvePath } from "@/tools/paths";

// turnRequest pulls in much of the app: imported once here, outside any test's time limit, which a
// busy CI machine took it past when it was imported inside the test.
const { fileSystemRoots } = await import("@/lib/turnRequest");

describe("resolvePath on a macOS or Linux project", () => {
  const WS = "/Users/me/proj";

  it("keeps the root and forward slashes", () => {
    expect(resolvePath("src/a.ts", WS)).toBe("/Users/me/proj/src/a.ts");
    expect(resolvePath("./src/../lib/b.ts", `${WS}/`)).toBe("/Users/me/proj/lib/b.ts");
    expect(resolvePath("/Users/me/proj/README.md", WS)).toBe("/Users/me/proj/README.md");
    expect(resolvePath(".", WS)).toBe("/Users/me/proj");
  });

  it("refuses what is outside, case and all, since POSIX names are case-sensitive", () => {
    expect(() => resolvePath("../other/x", WS)).toThrow(/outside the project folder/);
    expect(() => resolvePath("/etc/passwd", WS)).toThrow(/outside the project folder/);
    expect(() => resolvePath("/Users/me/PROJ/a.ts", WS)).toThrow(/outside the project folder/);
    expect(() => resolvePath("/Users/me/proj-evil/a.ts", WS)).toThrow(/outside the project folder/);
  });

  it("allows the extra roots in POSIX form", () => {
    const roots = normalizeRoots(["/Users/me/.nyxs/skills/"]);
    expect(roots).toEqual(["/Users/me/.nyxs/skills"]);
    expect(resolvePath("/Users/me/.nyxs/skills/x/SKILL.md", WS, roots)).toBe("/Users/me/.nyxs/skills/x/SKILL.md");
  });
});

describe("resolvePath when the permission prompts are skipped", () => {
  it("reaches any folder of the PC, the project still the start of relative paths", () => {
    expect(resolvePath("/Users/me/engagements/x/notes.md", "/Users/me/proj", [], true)).toBe("/Users/me/engagements/x/notes.md");
    expect(resolvePath("../other/x", "/Users/me/proj", [], true)).toBe("/Users/me/other/x");
    expect(resolvePath("C:\\Windows\\win.ini", "E:\\ws", [], true)).toBe("C:\\Windows\\win.ini");
    expect(resolvePath("src/a.ts", "/Users/me/proj", [], true)).toBe("/Users/me/proj/src/a.ts");
  });

  it("stays in the project otherwise", () => {
    expect(() => resolvePath("/Users/me/engagements/x/notes.md", "/Users/me/proj", [], false)).toThrow(/outside the project folder/);
  });

  it("still keeps network shares out, as the native file commands do", () => {
    expect(() => resolvePath("\\\\server\\share\\x.txt", "E:\\ws", [], true)).toThrow(/outside the project folder/);
  });
});

describe("fileSystemRoots", () => {
  it("is / on macOS and Linux, and every drive on Windows, not just the project's", () => {
    expect(fileSystemRoots("/Users/me/proj")).toEqual(["/"]);
    const drives = fileSystemRoots("E:\\ws\\app");
    expect(drives).toHaveLength(26);
    expect(drives).toContain("C:\\");
    expect(drives).toContain("E:\\");
  });
});

describe("resolvePath on Windows, UNC and remote projects", () => {
  it("still works with drive letters, case-insensitively", () => {
    expect(resolvePath("src/a.ts", "E:\\ws")).toBe("E:\\ws\\src\\a.ts");
    expect(resolvePath("e:/WS/src/a.ts", "E:\\ws")).toBe("e:\\WS\\src\\a.ts");
    expect(() => resolvePath("C:\\Windows\\win.ini", "E:\\ws")).toThrow(/outside the project folder/);
    expect(() => resolvePath("/etc/passwd", "E:\\ws")).toThrow(/outside the project folder/);
  });

  it("treats //server/share as a UNC path, not a POSIX one", () => {
    expect(normalizePath("//server/share/a/../b")).toBe("\\\\server\\share\\b");
    expect(resolvePath("src/a.ts", "\\\\server\\share\\ws")).toBe("\\\\server\\share\\ws\\src\\a.ts");
  });

  it("leaves ssh:// projects to the remote resolver", () => {
    expect(resolvePath("src/a.ts", "ssh://box/home/me/app")).toBe("ssh://box/home/me/app/src/a.ts");
  });
});

describe("joinPath", () => {
  it("joins with the separator the base already uses", () => {
    expect(joinPath("/Users/me/app/", "package.json")).toBe("/Users/me/app/package.json");
    expect(joinPath("E:\\ws\\", "/package.json")).toBe("E:\\ws\\package.json");
    expect(joinPath("C:/ws", "package.json")).toBe("C:/ws/package.json");
    expect(joinPath("ssh://box/home/me/app", "package.json")).toBe("ssh://box/home/me/app/package.json");
  });
});

describe("isInside", () => {
  it("matches by path segment in both styles", () => {
    expect(isInside("/a/b/c", "/a/b")).toBe(true);
    expect(isInside("/a/bc", "/a/b")).toBe(false);
    expect(isInside("/A/b", "/a")).toBe(false);
    expect(isInside("E:\\WS\\x", "e:\\ws")).toBe(true);
  });
});
