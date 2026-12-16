import { describe, expect, it } from "vitest";
import * as basics from "../timelineBasics";
import * as schema from "../timelineSchema";

describe("timelineBasics", () => {
  it("has the same helpers as timelineSchema", () => {
    expect(basics.clipEnd.toString()).toBe(schema.clipEnd.toString());
    expect(basics.newId.toString()).toBe(schema.newId.toString());
  });
});
