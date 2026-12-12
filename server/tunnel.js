import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOOLS_DIR = path.resolve(__dirname, "../tools");
const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

/**
 * Campus and guest Wi-Fi networks (eduroam, many hotels) enable client
 * isolation: phones cannot open a direct connection to the host laptop even
 * when the firewall allows it. A free Cloudflare Quick Tunnel gives the lobby
 * a public HTTPS URL that works from any network (same Wi-Fi, another Wi-Fi,
 * or mobile data) without an account or port forwarding.
 */
const ASSETS = {
  "win32-x64": "cloudflared-windows-amd64.exe",
  "win32-arm64": "cloudflared-windows-arm64.exe",
  "linux-x64": "cloudflared-linux-amd64",
  "linux-arm64": "cloudflared-linux-arm64",
};

/** Extract the public URL from one line of cloudflared output. */
export function parseTunnelUrl(line) {
  if (typeof line !== "string") return "";
  const match = line.match(URL_RE);
  return match ? match[0] : "";
}

let active = { url: "", child: null, starting: null };

/** Public share URL for the current tunnel, or "" when no tunnel is running. */
export function getPublicUrl() {
  return active.url;
}

/** True when the server was started with TUNNEL=1 (public invite links). */
export function isShareTunnelEnabled(env = process.env) {
  return /^(1|true|yes)$/i.test(env.TUNNEL || "");
}

function binaryName() {
  return process.platform === "win32" ? "cloudflared.exe" : "cloudflared";
}

function findOnPath() {
  try {
    const tool = process.platform === "win32" ? "where" : "which";
    const result = spawnSync(tool, ["cloudflared"], { encoding: "utf8" });
    if (result.status !== 0) return "";
    const first = (result.stdout || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    return first || "";
  } catch {
    return "";
  }
}

async function downloadBinary(destination, logger) {
  const asset = ASSETS[`${process.platform}-${process.arch}`];
  if (!asset) {
    throw new Error(
      `No automatic cloudflared download for ${process.platform}/${process.arch}. ` +
        "Install cloudflared and set CLOUDFLARED_BIN to its path."
    );
  }
  const url = `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`;
  logger.log?.("Downloading the share-tunnel helper (cloudflared, first run only)...");
  const response = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok || !response.body) {
    throw new Error(`cloudflared download failed (HTTP ${response.status}).`);
  }
  await fsp.mkdir(TOOLS_DIR, { recursive: true });
  const temp = `${destination}.download`;
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(temp));
  await fsp.rename(temp, destination);
  if (process.platform !== "win32") await fsp.chmod(destination, 0o755);
}

async function resolveBinary(logger) {
  const override =
    typeof process.env.CLOUDFLARED_BIN === "string" ? process.env.CLOUDFLARED_BIN.trim() : "";
  if (override) return override;
  const local = path.join(TOOLS_DIR, binaryName());
  if (fs.existsSync(local)) return local;
  const fromPath = findOnPath();
  if (fromPath) return fromPath;
  await downloadBinary(local, logger);
  return local;
}

/**
 * Start (or reuse) a Quick Tunnel pointing at the given local port.
 * Resolves to the public https URL, or "" when the tunnel could not start.
 */
export async function startTunnel({ targetPort, logger = console, timeoutMs = 30_000 } = {}) {
  if (active.url) return active.url;
  if (active.starting) return active.starting;

  active.starting = (async () => {
    let binary;
    try {
      binary = await resolveBinary(logger);
    } catch (err) {
      logger.warn?.(`Share tunnel unavailable: ${err?.message || err}`);
      return "";
    }

    const target = `http://127.0.0.1:${targetPort}`;
    logger.log?.(`Starting public share tunnel -> ${target} ...`);

    let child;
    try {
      registerCleanup();
      child = spawn(binary, ["tunnel", "--url", target, "--no-autoupdate"], {
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (err) {
      logger.warn?.(`Share tunnel unavailable: ${err?.message || err}`);
      return "";
    }
    active.child = child;

    const url = await new Promise((resolve) => {
      let settled = false;
      let buffer = "";
      const finish = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      };
      const timer = setTimeout(() => {
        logger.warn?.("Share tunnel did not become ready in time; using LAN address instead.");
        finish("");
      }, timeoutMs);
      timer.unref?.();

      const inspect = (chunk) => {
        if (active.url) return;
        buffer = (buffer + chunk.toString()).slice(-8000);
        const found = parseTunnelUrl(buffer);
        if (found) {
          active.url = found;
          logger.log?.(`Public share link: ${found}`);
          logger.log?.("Players can join from any network with this link or its QR code.");
          finish(found);
        }
      };
      child.stdout?.on("data", inspect);
      child.stderr?.on("data", inspect);
      child.on("error", (err) => {
        logger.warn?.(`Share tunnel failed: ${err?.message || err}`);
        finish("");
      });
      child.on("exit", (code) => {
        if (active.url)
          logger.warn?.(
            `Share tunnel stopped (code ${code ?? "?"}); invite links will fall back to LAN.`
          );
        active.url = "";
        active.child = null;
        finish("");
      });
    });

    return url;
  })().finally(() => {
    active.starting = null;
  });

  return active.starting;
}

export function stopTunnel() {
  const child = active.child;
  active.url = "";
  active.child = null;
  if (child) {
    try {
      child.kill();
    } catch {}
  }
}

let cleanupRegistered = false;
function registerCleanup() {
  if (cleanupRegistered) return;
  cleanupRegistered = true;
  process.once("exit", stopTunnel);
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      stopTunnel();
      process.exit(0);
    });
  }
}
