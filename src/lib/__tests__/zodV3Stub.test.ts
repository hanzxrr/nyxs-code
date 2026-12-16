import { describe, expect, it } from "vitest";
import { ZodFirstPartyTypeKind as real } from "zod/v3";
import { ZodFirstPartyTypeKind as stub } from "../zodV3Stub";

describe("zod/v3 stub", () => {
  it("has exactly the real schema kinds", () => {
    expect({ ...stub }).toEqual({ ...real });
  });
});
