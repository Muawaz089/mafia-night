import os from "node:os";

/**
 * Interface names that usually belong to virtual adapters (Docker, WSL, VM
 * bridges, VPN tunnels). Phones on the Wi-Fi cannot reach those addresses, so
 * they should never be offered as the first invite/QR address.
 */
const VIRTUAL_IFACE = /^(docker|veth|virbr|br-|vmnet|vboxnet|utun|tun|tap|wg|tailscale|zt|ham|ppp)/i;

function isPrivateIPv4(ip) {
  if (ip.startsWith("10.")) return true;
  if (ip.startsWith("192.168.")) return true;
  return /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
}

function scoreAddress(name, ip) {
  let score = 0;
  // Link-local addresses (169.254.x.x) are almost never usable by other phones.
  if (ip.startsWith("169.254.")) score -= 100;
  if (VIRTUAL_IFACE.test(name)) score -= 20;
  if (isPrivateIPv4(ip)) score += 10;
  // Classic home Wi-Fi routers usually hand out 192.168.x.x addresses.
  if (ip.startsWith("192.168.")) score += 5;
  if (ip.startsWith("10.")) score += 3;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) score += 2;
  return score;
}

/**
 * Rank usable IPv4 LAN addresses from a Node `os.networkInterfaces()` map.
 * Exported separately so the ordering can be unit tested without real adapters.
 */
export function rankLanInterfaces(networks) {
  const entries = [];
  for (const [name, list] of Object.entries(networks || {})) {
    for (const info of list || []) {
      if (info.family !== "IPv4" || info.internal) continue;
      if (info.address.startsWith("169.254.")) continue;
      entries.push({ name, ip: info.address, score: scoreAddress(name, info.address) });
    }
  }
  entries.sort((a, b) => b.score - a.score || a.ip.localeCompare(b.ip, undefined, { numeric: true }));
  return entries.map((entry) => entry.ip);
}

/** Return non-internal IPv4 addresses for LAN play / QR join URLs, best first. */
export function getLanIps(env = process.env) {
  const override = typeof env.LAN_HOST === "string" ? env.LAN_HOST.trim() : "";
  let ips = [];
  try {
    ips = rankLanInterfaces(os.networkInterfaces());
  } catch {
    // Restricted hosts can refuse adapter enumeration. Room state and an
    // explicitly configured invite address still work on those hosts.
  }
  if (override) {
    const without = ips.filter((ip) => ip !== override);
    return [override, ...without];
  }
  return ips;
}
