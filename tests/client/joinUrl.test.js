import { afterEach, describe, expect, it, vi } from "vitest";
import { buildJoinUrl, isLocalHostname } from "../../client/src/lib/joinUrl.js";

function withLocation(location) {
  vi.stubGlobal("window", { location });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("invite link building", () => {
  it("prefers the public share tunnel over LAN addresses", () => {
    withLocation({
      protocol: "http:",
      hostname: "localhost",
      port: "5173",
      origin: "http://localhost:5173",
    });
    expect(buildJoinUrl("ABCD", ["10.0.0.5"], "https://words-here.trycloudflare.com/")).toBe(
      "https://words-here.trycloudflare.com/?code=ABCD"
    );
  });

  it("uses the first LAN address when the host page is on localhost", () => {
    withLocation({
      protocol: "http:",
      hostname: "localhost",
      port: "5173",
      origin: "http://localhost:5173",
    });
    expect(buildJoinUrl("ABCD", ["10.0.0.5", "192.168.1.9"])).toBe(
      "http://10.0.0.5:5173/?code=ABCD"
    );
  });

  it("keeps a reachable LAN origin instead of substituting another adapter", () => {
    withLocation({
      protocol: "http:",
      hostname: "10.116.34.213",
      port: "3000",
      origin: "http://10.116.34.213:3000",
    });
    expect(buildJoinUrl("ABCD", ["192.168.75.1"])).toBe("http://10.116.34.213:3000/?code=ABCD");
  });

  it("keeps a public deployed origin", () => {
    withLocation({
      protocol: "https:",
      hostname: "mafia.example.com",
      port: "",
      origin: "https://mafia.example.com",
    });
    expect(buildJoinUrl("ABCD")).toBe("https://mafia.example.com/?code=ABCD");
  });

  it("falls back to a relative code when there is no browser", () => {
    expect(buildJoinUrl("ABCD")).toBe("?code=ABCD");
    expect(buildJoinUrl("ABCD", [], "https://x.trycloudflare.com")).toBe(
      "https://x.trycloudflare.com/?code=ABCD"
    );
  });

  it("recognizes local hostnames", () => {
    for (const host of ["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0", ""]) {
      expect(isLocalHostname(host)).toBe(true);
    }
    expect(isLocalHostname("192.168.1.5")).toBe(false);
    expect(isLocalHostname("mafia.example.com")).toBe(false);
  });
});
