import { afterEach, describe, expect, it } from "vitest";
import { leaveViewGuarded, setViewCloseGuard } from "@/lib/viewCloseGuard";

afterEach(() => setViewCloseGuard("files", null));

describe("leaving a view through its guard", () => {
  it("goes on at once without a guard, and says whether the user let it go", async () => {
    await expect(leaveViewGuarded("files")).resolves.toBe(true);
    setViewCloseGuard("files", (_close, cancel) => cancel?.());
    await expect(leaveViewGuarded("files")).resolves.toBe(false);
    setViewCloseGuard("files", (close) => close());
    await expect(leaveViewGuarded("files")).resolves.toBe(true);
  });
});
