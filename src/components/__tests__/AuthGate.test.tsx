// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser } from "@/lib/auth";

const auth = vi.hoisted(() => ({
  known: null as AuthUser | null,
  ended: false,
  answer: null as ((u: AuthUser | null) => void) | null,
  getSession: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  knownSignedInUser: () => auth.known,
  isSessionEnded: () => auth.ended,
  getSession: auth.getSession,
}));
const reportDevice = vi.fn(async () => {});
vi.mock("@/lib/telemetry", () => ({ reportDevice: () => reportDevice() }));
vi.mock("@/lib/reloadCause", () => ({ reloadApp: vi.fn() }));
vi.mock("../LoginScreen", () => ({ LoginScreen: () => <div>sign in</div> }));

// The app's own window (a dev server tab in a browser shows the app without an account).
(window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = { metadata: { currentWebview: { label: "main" } } };
const { AuthGate } = await import("../AuthGate");
const ANA: AuthUser = { id: 7, email: "ana@example.com" };

beforeEach(() => {
  auth.known = null;
  auth.ended = false;
  auth.getSession.mockReset();
  // The server answers only when the test says so.
  auth.getSession.mockImplementation(() => new Promise((resolve) => (auth.answer = resolve)));
  reportDevice.mockClear();
});
afterEach(cleanup);

describe("AuthGate", () => {
  it("shows the app at once with the session read at start, asking the server behind it", async () => {
    auth.known = ANA;
    render(<AuthGate><div>app</div></AuthGate>);
    expect(screen.getByText("app")).toBeTruthy();
    expect(auth.getSession).toHaveBeenCalledTimes(1);
    await act(async () => auth.answer?.(ANA));
    expect(reportDevice).toHaveBeenCalledTimes(1);
  });

  it("keeps the app open when the server ends the session (SessionNotice asks then)", async () => {
    auth.known = ANA;
    render(<AuthGate><div>app</div></AuthGate>);
    auth.ended = true;
    await act(async () => auth.answer?.(ANA));
    expect(screen.getByText("app")).toBeTruthy();
    expect(screen.queryByText("sign in")).toBeNull();
    expect(reportDevice).not.toHaveBeenCalled();
  });

  it("without a session waits for getSession, then shows the sign-in", async () => {
    const { container } = render(<AuthGate><div>app</div></AuthGate>);
    expect(container.textContent).toBe("");
    await act(async () => auth.answer?.(null));
    expect(screen.getByText("sign in")).toBeTruthy();
  });

  it("without a live session, an ended account's session also goes to the sign-in", async () => {
    auth.ended = true;
    render(<AuthGate><div>app</div></AuthGate>);
    await act(async () => auth.answer?.(ANA));
    expect(screen.getByText("sign in")).toBeTruthy();
  });
});
