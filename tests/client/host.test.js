import { describe, expect, it } from "vitest";
import { isViewHost } from "../../client/src/lib/host.js";

describe("isViewHost", () => {
  it("trusts the server-provided isHost flag", () => {
    expect(isViewHost({ isHost: true, creatorId: "other", ownerId: null }, "me")).toBe(true);
    expect(isViewHost({ isHost: false, creatorId: "me", ownerId: "me" }, "me")).toBe(false);
  });

  it("falls back to creator and owner ids", () => {
    expect(isViewHost({ creatorId: "me", ownerId: null }, "me")).toBe(true);
    expect(isViewHost({ creatorId: "other", ownerId: "me" }, "me")).toBe(true);
    expect(isViewHost({ creatorId: "other", ownerId: "other" }, "me")).toBe(false);
  });

  it("never treats a missing view or player as host", () => {
    expect(isViewHost(null, "me")).toBe(false);
    expect(isViewHost({ creatorId: "me" }, null)).toBe(false);
  });
});
