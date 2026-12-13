// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { getTranslations } from "@/lib/i18n";

const auth = vi.hoisted(() => ({
  ended: false,
  signInAgain: vi.fn(),
  getToken: vi.fn(async () => null),
  getSession: vi.fn(async () => ({ id: 7, email: "ana@example.com" })),
}));
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  isSessionEnded: () => auth.ended,
  signInAgain: () => auth.signInAgain(),
  getToken: () => auth.getToken(),
  getSession: () => auth.getSession(),
}));
const reloadApp = vi.fn();
vi.mock("@/lib/reloadCause", () => ({ reloadApp: (cause: string) => reloadApp(cause) }));

const { AUTH_CHANGED_EVENT } = await import("@/lib/auth");
const { SessionNotice } = await import("@/components/SessionNotice");
const t = getTranslations("en-US").login;

const end = () =>
  act(async () => {
    auth.ended = true;
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
  });
const settle = () => act(async () => {});

beforeEach(() => {
  auth.ended = false;
  auth.signInAgain.mockReset();
  reloadApp.mockReset();
});
afterEach(cleanup);

describe("SessionNotice", () => {
  it("shows nothing while the session is good, and asks to sign in once it ended", async () => {
    render(<SessionNotice />);
    expect(screen.queryByRole("alert")).toBeNull();
    await end();
    expect(screen.getByRole("alert").textContent).toContain(t.ended);
    expect(screen.getByRole("button", { name: t.signInAgain })).toBeTruthy();
  });

  it("goes away when the same account signs in again, without reloading", async () => {
    auth.signInAgain.mockImplementation(async () => {
      auth.ended = false;
      window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
      return { status: "in" };
    });
    render(<SessionNotice />);
    await end();
    fireEvent.click(screen.getByRole("button", { name: t.signInAgain }));
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(reloadApp).not.toHaveBeenCalled();
  });

  it("asks before switching to another account, and only then reloads", async () => {
    const switchAccount = vi.fn(async () => {});
    auth.signInAgain.mockResolvedValue({ status: "other", email: "luis@example.com", switchAccount });
    render(<SessionNotice />);
    await end();
    fireEvent.click(screen.getByRole("button", { name: t.signInAgain }));
    await settle();
    expect(screen.getByRole("alert").textContent).toBe(
      t.otherAccount.replace("{email}", "luis@example.com").replace("{account}", "ana@example.com") + t.switchAccount + t.signInAgain,
    );
    expect(switchAccount).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t.switchAccount }));
    await settle();
    expect(switchAccount).toHaveBeenCalledOnce();
    expect(reloadApp).toHaveBeenCalledWith("account changed");
  });

  it("can be left for later", async () => {
    render(<SessionNotice />);
    await end();
    fireEvent.click(screen.getByRole("button", { name: t.later }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
