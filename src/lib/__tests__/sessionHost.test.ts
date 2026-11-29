// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { runNotificationAction, sendAsUser, useSessionHost, type SessionHost } from "@/lib/sessionHost";

describe("sessionHost", () => {
  it("sends to the given session through the app, and a wrap-up button as its step", () => {
    const sent: [string, string][] = [];
    const ref = { current: { sendAsUser: (id: string, text: string) => void sent.push([id, text]) } as SessionHost };
    expect(sendAsUser("a", "hi")).toBe(false);
    const { unmount } = renderHook(() => useSessionHost(ref));
    expect(sendAsUser("a", "hi")).toBe(true);
    expect(sendAsUser("a", "  ")).toBe(false);
    expect(runNotificationAction("b", "wrap-up:commit")).toBe(true);
    expect(runNotificationAction("b", "wrap-up:deploy")).toBe(false);
    expect(runNotificationAction("b", "approve")).toBe(false);
    expect(sent).toEqual([["a", "hi"], ["b", "/commit"]]);
    unmount();
    expect(sendAsUser("a", "hi")).toBe(false);
  });

  it("ignores a host that isn't filled in yet", () => {
    const ref = { current: null };
    const { unmount } = renderHook(() => useSessionHost(ref));
    expect(sendAsUser("a", "hi")).toBe(false);
    unmount();
  });
});
