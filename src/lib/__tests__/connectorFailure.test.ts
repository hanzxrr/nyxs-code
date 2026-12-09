import { describe, expect, it } from "vitest";
import { connectorFailure } from "@/lib/connectorFailure";

describe("why a connector failed", () => {
  it("tells an expired sign-in", () => {
    expect(connectorFailure("Stripe: HTTP 401 Unauthorized")).toBe("signInExpired");
    expect(connectorFailure("Linear: invalid_token")).toBe("signInExpired");
  });

  it("tells a server that can't be reached", () => {
    expect(connectorFailure("The New Pipeline: error sending request for url (http://localhost:4100/api/mcp)")).toBe("unreachable");
    expect(connectorFailure("Neon: request timed out")).toBe("unreachable");
  });

  it("leaves anything else to the server's own words", () => {
    expect(connectorFailure("Notion: tool list was malformed")).toBe("other");
    expect(connectorFailure(undefined)).toBe("other");
  });
});
