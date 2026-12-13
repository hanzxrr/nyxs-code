// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/notify", () => ({ notifyQuestion: vi.fn(async () => undefined) }));

import { getLanguage, getTranslations } from "@/lib/i18n";
import { setSessionBridge, type SessionBridge } from "@/lib/sessionBridge";
import { setSessionDirectory } from "@/lib/sessionDirectory";
import { postToRoom } from "@/lib/room/roomPost";
import { resetRoomsForTests, roomMessages } from "@/lib/room/roomStore";
import { RoomView } from "../RoomView";

const WS = "E:\\proj";
const t = () => getTranslations(getLanguage()).room;
const members = [
  { id: "mcp", title: "MCP to Rust", working: true, modifiedAt: Date.now() },
  { id: "menus", title: "Menus", working: false, modifiedAt: Date.now() },
];

beforeEach(() => {
  resetRoomsForTests();
  setSessionBridge({ members: () => members, reach: () => "working", workspaceOf: () => WS } as unknown as SessionBridge);
  setSessionDirectory(members.map((m) => ({ id: m.id, title: m.title, working: m.working, activity: m.working ? "Edit src/App.tsx" : undefined })));
});
afterEach(() => {
  cleanup();
  setSessionBridge(null);
  setSessionDirectory([]);
});

const show = () => render(<RoomView workspace={WS} onClose={() => undefined} onToggleMaximize={() => undefined} maximized={false} />);
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox");
const type = (value: string) => fireEvent.change(box(), { target: { value, selectionStart: value.length } });

it("shows who wrote, what they answer, and names who a message is for", async () => {
  const q = await postToRoom(WS, { from: "mcp", fromTitle: "MCP to Rust", text: "Are `menus.css` yours?", mentions: ["menus"], needsReply: true });
  await postToRoom(WS, { from: "menus", fromTitle: "Menus", text: "Not any more", mentions: [], needsReply: false, replyTo: q.id });
  show();
  const log = within(screen.getByRole("log"));
  expect(log.getByText("@Menus")).toBeTruthy();
  expect(log.getAllByText("menus.css")[0].tagName).toBe("CODE");
  expect(log.getByText("Not any more")).toBeTruthy();
  // The answer quotes the question and doesn't repeat who it's for.
  expect(log.queryByText("@MCP to Rust")).toBeNull();
});

it("offers the sessions with what each does, and sends to the one picked", async () => {
  show();
  type("Look at this @m");
  const options = screen.getAllByRole("option");
  expect(options.map((o) => o.textContent)).toEqual([expect.stringContaining("Edit src/App.tsx"), expect.stringContaining(t().idle)]);
  fireEvent.keyDown(box(), { key: "ArrowDown" });
  fireEvent.keyDown(box(), { key: "Enter" });
  expect(box().value).toBe("Look at this @Menus ");
  expect(screen.queryByRole("option")).toBeNull();
  await act(async () => { fireEvent.keyDown(box(), { key: "Enter" }); });
  expect(roomMessages(WS)).toMatchObject([{ from: "user", to: ["menus"], text: "Look at this @Menus", needsReply: true }]);
  expect(box().value).toBe("");
});

it("pins a message as an agreement and drops it", async () => {
  await postToRoom(WS, { from: "user", fromTitle: "", text: "No commits yet", mentions: [], needsReply: false });
  show();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: t().pin })); });
  expect(roomMessages(WS)[0].agreement).toBe(true);
  expect(screen.getAllByText("No commits yet")).toHaveLength(2);
  await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: t().unpin })[0]); });
  expect(roomMessages(WS)[0].agreement).toBe(false);
});

// v0.8.102 went down with "Maximum update depth exceeded": a session in its first turn has no saved
// date, so its own changed at every read and the team never compared equal.
it("stays up while a session's date changes at every read", () => {
  let now = Date.now();
  setSessionBridge({ members: () => [{ ...members[0], modifiedAt: now++ }, members[1]], reach: () => "working", workspaceOf: () => WS } as unknown as SessionBridge);
  show();
  expect(screen.getByText(`MCP to Rust, Menus, ${t().you}`)).toBeTruthy();
});
