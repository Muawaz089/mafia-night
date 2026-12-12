import os from "node:os";
import dgram from "node:dgram";

/**
 * Interface names that usually belong to virtual adapters (Docker, WSL, VM
 * bridges, VPN tunnels). Phones on the Wi-Fi cannot reach those addresses, so
 * they should never be offered as the first invite/QR address.
 */
const VIRTUAL_IFACE =
  /^(docker|veth|virbr|br-|vmnet|vboxnet|utun|tun|tap|wg|tailscale|zt|ham|ppp)/i;

function isPrivateIPv4(ip) {
  if (ip.startsWith("10.")) return true;
  if (ip.startsWith("192.168.")) return true;
  return /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
}

function scoreAddress(name, ip, primaryIp) {
  let score = 0;
  // Link-local addresses (169.254.x.x) are almost never usable by other phones.
  if (ip.startsWith("169.254.")) score -= 100;
  // The address the OS would actually route traffic through is reachable by
  // definition, so it always wins over name-based guesses.
  if (primaryIp && ip === primaryIp) score += 1000;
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
 * `primaryIp` (when known) is the address the OS routes outbound traffic from.
 */
export function rankLanInterfaces(networks, primaryIp = "") {
  const entries = [];
  for (const [name, list] of Object.entries(networks || {})) {
    for (const info of list || []) {
      if (info.family !== "IPv4" || info.internal) continue;
      if (info.address.startsWith("169.254.")) continue;
      entries.push({ name, ip: info.address, score: scoreAddress(name, info.address, primaryIp) });
    }
  }
  entries.sort(
    (a, b) => b.score - a.score || a.ip.localeCompare(b.ip, undefined, { numeric: true })
  );
  return entries.map((entry) => entry.ip);
}

/**
 * Ask the OS which local IPv4 it would use to reach the outside world. No
 * packet is sent (UDP connect only sets the socket's route), so this works
 * offline and on any platform. Returns "" when the route cannot be resolved.
 */
export function getPrimaryIp() {
  return new Promise((resolve) => {
    const socket = dgram.createSocket("udp4");
    const done = (ip) => {
      try {
        socket.close();
      } catch {}
      resolve(ip);
    };
    socket.once("error", () => done(""));
    try {
      socket.connect(80, "8.8.8.8", () => done(socket.address().address));
    } catch {
      done("");
    }
  });
}

/** Return non-internal IPv4 addresses for LAN play / QR join URLs, best first. */
export async function getLanIps(env = process.env, primaryIp) {
  const override = typeof env.LAN_HOST === "string" ? env.LAN_HOST.trim() : "";
  let ips = [];
  try {
    const resolved = primaryIp === undefined ? await getPrimaryIp() : primaryIp;
    ips = rankLanInterfaces(os.networkInterfaces(), resolved);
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
