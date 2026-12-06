import { io } from "socket.io-client";

const SERVER_URL = import.meta.env.VITE_SERVER_URL || undefined; // undefined = same origin (vite proxy / prod)

export function createSocket() {
  const socket = io(SERVER_URL, {
    autoConnect: false,
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
    timeout: 10000,
  });
  return socket;
}

export function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    if (!socket || !socket.connected) {
      // try once anyway; socket.io will buffer if connecting
    }
    socket.emit(event, payload, (res) => {
      resolve(res || { ok: false, error: { code: "NO_ACK", message: "No response from server." } });
    });
  });
}
