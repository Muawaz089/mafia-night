import { io } from "socket.io-client";

const SERVER_URL = import.meta.env.VITE_SERVER_URL || undefined; // undefined = same origin (vite proxy / prod)
const ACK_TIMEOUT_MS = 10_000;

export function createSocket() {
  const socket = io(SERVER_URL, {
    autoConnect: false,
    transports: ["polling", "websocket"],
    tryAllTransports: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
    timeout: 10000,
  });
  return socket;
}

/**
 * Emit an event and wait for the server ack. Always resolves: a dead/hung
 * connection produces a friendly timeout instead of leaving the button stuck
 * on "Joining..." forever.
 */
export function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    if (!socket) {
      resolve({ ok: false, error: { code: "NO_SOCKET", message: "Not connected to the server." } });
      return;
    }
    if (socket.connected === false) {
      resolve({ ok: false, error: { code: "DISCONNECTED", message: "Connection lost. Try again once you reconnect." } });
      return;
    }
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(res || { ok: false, error: { code: "NO_ACK", message: "No response from server." } });
    };
    const timer = setTimeout(() => {
      finish({
        ok: false,
        error: {
          code: "TIMEOUT",
          message: "The server did not respond. Check your network connection and try again.",
        },
      });
    }, ACK_TIMEOUT_MS);
    try {
      socket.emit(event, payload, finish);
    } catch (err) {
      finish({ ok: false, error: { code: "EMIT_FAILED", message: err?.message || "Could not reach the server." } });
    }
  });
}
