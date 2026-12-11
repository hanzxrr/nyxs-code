import { describe, expect, it } from "vitest";
import { NOTIFICATION_DEFAULTS, notificationEnabledIn, notificationLevelIn } from "@/lib/notificationPrefs";

describe("notification preferences", () => {
  it("has every kind on for a new install", () => {
    expect(Object.values(NOTIFICATION_DEFAULTS).every(Boolean)).toBe(true);
    expect(notificationEnabledIn({}, "scheduledTasks")).toBe(true);
    expect(notificationLevelIn({}, "permission")).toBe("banner");
    expect(notificationLevelIn({}, "question")).toBe("banner");
  });

  it("keeps questions off for those who had turned off permission requests, until they choose", () => {
    const saved = { notifications: { codePermissionRequests: false } };
    expect(notificationEnabledIn(saved, "questions")).toBe(false);
    expect(notificationLevelIn(saved, "question")).toBe("off");
    expect(notificationLevelIn(saved, "permission")).toBe("off");
    expect(notificationEnabledIn({ notifications: { codePermissionRequests: false, questions: true } }, "questions")).toBe(true);
  });

  it("takes a chosen level over the old switch, and ignores an unknown one", () => {
    const saved = { notifications: { codePermissionRequests: false }, notificationLevels: { permission: "badge" as const } };
    expect(notificationLevelIn(saved, "permission")).toBe("badge");
    const odd = { notificationLevels: { question: "loud" } } as unknown as Parameters<typeof notificationLevelIn>[0];
    expect(notificationLevelIn(odd, "question")).toBe("banner");
  });
});
