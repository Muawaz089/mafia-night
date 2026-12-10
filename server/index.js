import express from "express";
import { createServer } from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Server } from "socket.io";
import { CLIENT_EVENTS, SERVER_EVENTS } from "../shared/events.js";
import { RoomManager } from "./rooms.js";
import { ACTIONS } from "./engine/game.js";
import { getLanIps } from "./config/network.js";

export function createAppServer({ logger = console, persist, storeFile } = {}) {
  const app = express();
  app.get("/health", (_req, res) => {
    res.json({ ok: true, lanIps: getLanIps() });
  });

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(__dirname, "../client/dist");
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.use((req, res, next) => {
      if (req.method !== "GET") return next();
      if (req.path.startsWith("/socket.io")) return next();
      if (req.path === "/health") return next();
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: "*" },
  });

  const rooms = new RoomManager({ io, logger, persist, storeFile });

  io.on("connection", (socket) => {
    socket.on(CLIENT_EVENTS.ROOM_CREATE, (payload, ack) => rooms.createRoom(socket, payload, ack));
    socket.on(CLIENT_EVENTS.ROOM_JOIN, (payload, ack) => rooms.joinRoom(socket, payload, ack));
    socket.on(CLIENT_EVENTS.ROOM_REJOIN, (payload, ack) => rooms.rejoinRoom(socket, payload, ack));
    socket.on(CLIENT_EVENTS.ROOM_SETTINGS, (payload, ack) => rooms.setSettings(socket, payload, ack));
    socket.on(CLIENT_EVENTS.ROOM_READY, (payload, ack) => rooms.setReady(socket, payload, ack));
    socket.on(CLIENT_EVENTS.ROOM_WATCH, (payload, ack) => rooms.watchRoom(socket, payload, ack));
    socket.on(CLIENT_EVENTS.PLAYER_PROFILE, (payload, ack) => rooms.updateProfile(socket, payload, ack));
    socket.on(CLIENT_EVENTS.GAME_START, (payload, ack) => rooms.startGame(socket, payload, ack));

    socket.on(CLIENT_EVENTS.NIGHT_SELECT, (payload, ack) =>
      rooms.submitAction(socket, ACTIONS.NIGHT_SELECT, payload, ack)
    );
    socket.on(CLIENT_EVENTS.NIGHT_LOCK, (payload, ack) =>
      rooms.submitAction(socket, ACTIONS.NIGHT_LOCK, payload, ack)
    );
    socket.on(CLIENT_EVENTS.NIGHT_SAVE, (payload, ack) =>
      rooms.submitAction(socket, ACTIONS.NIGHT_SAVE, payload, ack)
    );
    socket.on(CLIENT_EVENTS.VOTE_CAST, (payload, ack) =>
      rooms.submitAction(socket, ACTIONS.VOTE_CAST, payload, ack)
    );
    socket.on(CLIENT_EVENTS.CHAT_SEND, (payload, ack) => rooms.sendChat(socket, payload, ack));

    // Allow clients to confirm role reveal (not in protocol table, but engine supports it;
    // server also auto-advances by timer).
    socket.on("role:confirm", (payload, ack) =>
      rooms.submitAction(socket, ACTIONS.CONFIRM_ROLE, payload, ack)
    );

    socket.on(CLIENT_EVENTS.HOST_PAUSE, (payload, ack) => rooms.hostPause(socket, payload, ack));
    socket.on(CLIENT_EVENTS.HOST_SKIP, (payload, ack) => rooms.hostSkip(socket, payload, ack));
    socket.on(CLIENT_EVENTS.HOST_KICK, (payload, ack) => rooms.hostKick(socket, payload, ack));
    socket.on(CLIENT_EVENTS.HOST_RESTART, (payload, ack) => rooms.hostRestart(socket, payload, ack));
    socket.on(CLIENT_EVENTS.HOST_EXTEND, (payload, ack) => rooms.hostExtend(socket, payload, ack));

    // The room creator's device reports each narration cue as finished so the
    // server can unlock night actions exactly when the voice stops.
    socket.on(CLIENT_EVENTS.NARRATOR_DONE, (payload, ack) => rooms.narratorDone(socket, payload, ack));

    // Bots (available in every mode, lobby + creator only)
    socket.on(CLIENT_EVENTS.HOST_ADD_BOT, (payload, ack) => rooms.addBot(socket, payload, ack));
    socket.on(CLIENT_EVENTS.HOST_REMOVE_BOT, (payload, ack) => rooms.removeBot(socket, payload, ack));
    socket.on(CLIENT_EVENTS.HOST_FILL_BOTS, (payload, ack) => rooms.fillBots(socket, payload, ack));

    // Dev tools (server enforces dev-mode)
    socket.on("dev:addBot", (payload, ack) => rooms.devAddBot(socket, payload, ack));
    socket.on("dev:removeBot", (payload, ack) => rooms.devRemoveBot(socket, payload, ack));
    socket.on("dev:fillBots", (payload, ack) => rooms.devFillBots(socket, payload, ack));
    socket.on("dev:setRoles", (payload, ack) => rooms.devSetRolePlan(socket, payload, ack));
    socket.on("dev:clearRoles", (payload, ack) => rooms.devClearRolePlan(socket, payload, ack));
    socket.on("dev:renamePlayer", (payload, ack) => rooms.devRenamePlayer(socket, payload, ack));

    socket.on("disconnect", () => rooms.handleDisconnect(socket));
  });

  return { app, httpServer, io, rooms };
}

export async function startServer({ port = process.env.PORT || 3000, logger = console } = {}) {
  const { app, httpServer, io, rooms } = createAppServer({ logger });
  const isDev = process.env.DEV_MODE === "1" || process.env.DEV_MODE === "true";
  await new Promise((resolve) => httpServer.listen(port, resolve));
  const address = httpServer.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  logger.log?.(`Mafia Night server listening on port ${actualPort}`);
  const lanIps = getLanIps();
  if (lanIps.length > 0) {
    logger.log?.(`Local network URLs: ${lanIps.map((ip) => `http://${ip}:${actualPort}`).join(", ")}`);
  }
  if (isDev) logger.log?.("DEV_MODE enabled: dev tools and min players=3 are active.");
  return { app, httpServer, io, rooms, port: actualPort };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
