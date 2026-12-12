import os from "node:os";
import { describe, expect, it, vi } from "vitest";
import { getLanIps, rankLanInterfaces } from "../../server/config/network.js";

function iface(family, address, internal = false) {
  return [{ address, family, internal }];
}

const ADAPTERS = {
  docker0: iface("IPv4", "172.17.0.1"),
  vboxnet0: iface("IPv4", "192.168.56.1"),
  wlp0s20f3: iface("IPv4", "192.168.1.42"),
  virbr0: iface("IPv4", "192.168.122.1"),
};

describe("LAN address selection", () => {
  it("prefers a real Wi-Fi/Ethernet private address over virtual adapters", () => {
    const ranked = rankLanInterfaces(ADAPTERS);
    expect(ranked[0]).toBe("192.168.1.42");
    expect(ranked).toContain("172.17.0.1");
    expect(ranked).toContain("192.168.56.1");
  });

  it("prefers the OS primary outbound address over name-based guesses", () => {
    // A VMware adapter looks private but phones cannot reach it; the real
    // Wi-Fi address the OS routes through must come first.
    const ranked = rankLanInterfaces(ADAPTERS, "192.168.56.1");
    expect(ranked[0]).toBe("192.168.56.1");
  });

  it("drops internal, IPv6 and link-local addresses", () => {
    const ranked = rankLanInterfaces({
      lo: iface("IPv4", "127.0.0.1", true),
      eth0: [
        { address: "fe80::1", family: "IPv6", internal: false },
        { address: "169.254.10.20", family: "IPv4", internal: false },
        { address: "10.0.0.7", family: "IPv4", internal: false },
      ],
    });
    expect(ranked).toEqual(["10.0.0.7"]);
  });

  it("puts the LAN_HOST override first", async () => {
    const ips = await getLanIps({ LAN_HOST: "192.168.1.50" }, "");
    expect(ips[0]).toBe("192.168.1.50");
  });

  it("keeps room networking available when interface discovery is denied", async () => {
    const discover = vi.spyOn(os, "networkInterfaces").mockImplementation(() => {
      throw new Error("Interface discovery denied");
    });
    try {
      expect(await getLanIps({}, "")).toEqual([]);
      expect(await getLanIps({ LAN_HOST: "192.168.1.50" }, "")).toEqual(["192.168.1.50"]);
    } finally {
      discover.mockRestore();
    }
  });
});
