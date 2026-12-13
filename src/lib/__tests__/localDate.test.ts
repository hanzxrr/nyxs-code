import { afterEach, expect, it, vi } from "vitest";
import { localDate, localDateTime } from "@/lib/localDate";

afterEach(() => {
  vi.unstubAllEnvs();
});

it("is the user's day in the evening west of UTC, when UTC's is already the next", () => {
  vi.stubEnv("TZ", "America/New_York");
  const evening = new Date("2026-12-13T03:43:00Z");
  expect(evening.getTimezoneOffset()).toBe(300);
  expect(localDate(evening)).toBe("2026-12-12");
  expect(localDateTime(evening)).toBe("2026-12-12 22:43");
});

it("is the user's day after midnight east of UTC, when UTC's is still the one before", () => {
  vi.stubEnv("TZ", "Asia/Tokyo");
  expect(localDateTime(Date.parse("2026-12-31T15:05:00Z"))).toBe("2027-01-01 00:05");
});
