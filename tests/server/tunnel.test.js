import { describe, expect, it } from "vitest";
import { getPublicUrl, parseTunnelUrl } from "../../server/tunnel.js";

describe("share tunnel URL parsing", () => {
  it("extracts the quick-tunnel URL from cloudflared output", () => {
    const line = "INF |  https://random-words-here.trycloudflare.com  |";
    expect(parseTunnelUrl(line)).toBe("https://random-words-here.trycloudflare.com");
  });

  it("ignores unrelated lines and invalid values", () => {
    expect(parseTunnelUrl("INF Starting tunnel")).toBe("");
    expect(parseTunnelUrl("https://example.com")).toBe("");
    expect(parseTunnelUrl(undefined)).toBe("");
  });
});

it("reports no public URL before a tunnel starts", () => {
  expect(getPublicUrl()).toBe("");
});
