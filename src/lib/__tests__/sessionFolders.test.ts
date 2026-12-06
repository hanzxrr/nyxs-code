// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  addSessionFolder,
  moveSessionFolders,
  newSessionKey,
  removeSessionFolder,
  resetSessionFoldersForTests,
  sessionFolders,
} from "@/lib/sessionFolders";

describe("the folders added to a session", () => {
  beforeEach(() => {
    localStorage.clear();
    resetSessionFoldersForTests();
  });

  it("keeps each folder once, and never the project's own", () => {
    addSessionFolder("s1", "D:\\docs", "E:\\app");
    addSessionFolder("s1", "d:\\docs\\", "E:\\app");
    addSessionFolder("s1", "E:\\app", "E:\\app");
    addSessionFolder("s1", "D:\\assets", "E:\\app");
    expect(sessionFolders("s1")).toEqual(["D:\\docs", "D:\\assets"]);

    removeSessionFolder("s1", "D:\\docs");
    expect(sessionFolders("s1")).toEqual(["D:\\assets"]);
  });

  it("gives a new session the folders added to its draft before its first message", () => {
    const draft = newSessionKey("E:\\app");
    addSessionFolder(draft, "D:\\docs", "E:\\app");
    moveSessionFolders(draft, "chat-1");
    expect(sessionFolders("chat-1")).toEqual(["D:\\docs"]);
    expect(sessionFolders(draft)).toEqual([]);
  });

  it("keeps a session's folders across a restart, but not a draft's", () => {
    addSessionFolder("chat-1", "D:\\docs");
    addSessionFolder(newSessionKey("E:\\app"), "D:\\draft");
    resetSessionFoldersForTests();
    expect(sessionFolders("chat-1")).toEqual(["D:\\docs"]);
    expect(sessionFolders(newSessionKey("E:\\app"))).toEqual([]);
  });
});
