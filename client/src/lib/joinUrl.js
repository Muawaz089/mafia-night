export function isLocalHostname(hostname) {
  return (
    !hostname ||
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]" ||
    hostname === "0.0.0.0"
  );
}

export function buildJoinUrl(code, lanIps = [], publicUrl = "") {
  const shared = typeof publicUrl === "string" ? publicUrl.trim().replace(/\/+$/, "") : "";
  if (typeof window === "undefined") {
    return /^https?:\/\//i.test(shared)
      ? `${shared}/?code=${encodeURIComponent(code)}`
      : `?code=${code}`;
  }
  const { protocol, hostname, port, origin } = window.location;
  const candidates = (lanIps || []).filter(
    (ip) => typeof ip === "string" && ip && !isLocalHostname(ip)
  );
  // A public share tunnel works from any phone network, so it wins.
  // Otherwise, if the host already opened the page through a LAN address,
  // that address is reachable by definition. Only substitute an IP when on localhost.
  const base = /^https?:\/\//i.test(shared)
    ? shared
    : isLocalHostname(hostname) && candidates.length > 0
      ? `${protocol}//${candidates[0]}${port ? `:${port}` : ""}`
      : origin;
  return `${base}/?code=${encodeURIComponent(code)}`;
}
