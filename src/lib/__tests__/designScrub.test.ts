import { describe, expect, it } from "vitest";
import { endScrub, scrubMerges, startScrub } from "@/lib/artifacts/design/scrub";

describe("a drag of a number field", () => {
  it("makes its changes one undo step, and leaves other changes alone", () => {
    expect(scrubMerges()).toBe(false);
    startScrub();
    expect(scrubMerges()).toBe(false);
    expect(scrubMerges()).toBe(true);
    expect(scrubMerges()).toBe(true);
    endScrub();
    expect(scrubMerges()).toBe(false);
  });
});
