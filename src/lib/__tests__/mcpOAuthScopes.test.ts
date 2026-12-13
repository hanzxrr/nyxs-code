import { describe, expect, it } from "vitest";
import { CONNECTOR_CATALOG } from "@/lib/mcp";

describe("the scopes a connector signs in with", () => {
  it("are the ones it chose, not every scope its server accepts", () => {
    const gmail = CONNECTOR_CATALOG.find((c) => c.name === "Gmail")!;
    expect(gmail.oauthScopes).toEqual(["https://www.googleapis.com/auth/gmail.modify"]);
  });

  it("keep Gmail off Nyxs's own Google client, whose verification can't hold a restricted scope", () => {
    const gmail = CONNECTOR_CATALOG.find((c) => c.name === "Gmail")!;
    expect(gmail.oauthManualClient).toBe(true);
    expect(gmail.oauthClientId).toBeUndefined();
    expect(gmail.oauthClientSecret).toBeUndefined();
  });
});
