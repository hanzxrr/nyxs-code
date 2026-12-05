import { afterEach, describe, expect, it } from "vitest";
import { projectAllowsNotification } from "../projectNotify";
import { noteProjectRole, resetProjectDirectoryForTests } from "../projectDirectory";
import { normalizeProject, resetProjectsForTests } from "../projectStore";
import type { Project, ProjectNotify } from "../types";

const project = (notify?: ProjectNotify): Project => ({
  id: "p", name: "Shop", createdAt: 1, repos: [], instructions: "", defaults: { where: "local" }, coordinatorChatId: "coord", memoryPath: "", ...(notify ? { notify } : {}),
});

function setUp(notify?: ProjectNotify) {
  resetProjectsForTests([project(notify)]);
  noteProjectRole("coord", "p", "coordinator");
  noteProjectRole("thread", "p", "thread");
}

afterEach(() => {
  resetProjectDirectoryForTests();
  resetProjectsForTests();
});

describe("a project's notifications", () => {
  it("by default: the coordinator, and a thread only when it needs the user", () => {
    setUp();
    expect(projectAllowsNotification("coord", "responseCompletions")).toBe(true);
    expect(projectAllowsNotification("thread", "responseCompletions")).toBe(false);
    expect(projectAllowsNotification("thread", "codePermissionRequests")).toBe(true);
  });

  it("all, only what needs the user, or nothing", () => {
    setUp("all");
    expect(projectAllowsNotification("thread", "responseCompletions")).toBe(true);
    setUp("needsYou");
    expect(projectAllowsNotification("coord", "responseCompletions")).toBe(false);
    expect(projectAllowsNotification("coord", "codePermissionRequests")).toBe(true);
    setUp("none");
    expect(projectAllowsNotification("thread", "codePermissionRequests")).toBe(false);
  });

  it("leaves sessions outside a project alone", () => {
    setUp("none");
    expect(projectAllowsNotification("other", "responseCompletions")).toBe(true);
    expect(projectAllowsNotification(undefined, "responseCompletions")).toBe(true);
  });
});

describe("a saved project's pin, archive and notifications", () => {
  const base = { id: "p", coordinatorChatId: "c" };
  it("counts a project saved before pinning existed as pinned", () => {
    expect(normalizeProject(base)?.pinned).toBeUndefined();
    expect(normalizeProject({ ...base, pinned: false })?.pinned).toBe(false);
  });

  it("keeps valid values and drops the rest", () => {
    expect(normalizeProject({ ...base, archivedAt: 5, notify: "none" })).toMatchObject({ archivedAt: 5, notify: "none" });
    const odd = normalizeProject({ ...base, archivedAt: "x", notify: "loud" });
    expect(odd?.archivedAt).toBeUndefined();
    expect(odd?.notify).toBeUndefined();
  });
});
