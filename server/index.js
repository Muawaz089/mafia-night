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
import { createTtsService, normalizeText } from "./tts.js";
import { startTunnel, getPublicUrl, isShareTunnelEnabled } from "./tunnel.js";

export function createAppServer({ logger = console, persist, storeFile } = {}) {
  const app = express();
  const tts = createTtsService({ logger });
  app.get("/health", async (_req, res) => {
    res.json({ ok: true, lanIps: await getLanIps(), publicUrl: getPublicUrl(), tts: tts.enabled });
  });

  // Dynamic narration (night results, vote results) needs speech synthesis for
  // arbitrary player names. The host device plays the result, so this stays
  // same-origin and needs no API key.
  app.get("/api/tts", async (req, res) => {
    const text = normalizeText(req.query.text);
    if (!text) return res.status(400).type("text/plain").send("Missing text.");
    try {
      const audio = await tts.synthesize(text);
      if (!audio) return res.status(503).type("text/plain").send("Speech synthesis unavailable.");
      res.set("Content-Type", audio.contentType);
      res.set("Cache-Control", "public, max-age=86400");
      return res.send(audio.buffer);
    } catch {
      return res.status(503).type("text/plain").send("Speech synthesis unavailable.");
    }
  });

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(__dirname, "../client/dist");
  const hasClientBuild = fs.existsSync(path.join(clientDist, "index.html"));
  if (hasClientBuild) {
    app.use(express.static(clientDist));
    // Missing audio should be a clean 404, not the SPA's index.html (which
    // makes <audio> fail with a confusing decode error).
    app.use((req, res, next) => {
      if (req.method === "GET" && req.path.startsWith("/audio/")) {
        return res.status(404).type("text/plain").send("Audio clip not found.");
      }
      next();
    });
    app.use((req, res, next) => {
      if (req.method !== "GET") return next();
      if (req.path.startsWith("/socket.io")) return next();
      if (req.path === "/health") return next();
      res.sendFile(path.join(clientDist, "index.html"));
    });
  } else {
    // A fresh checkout without `npm run build` should explain itself instead
    // of returning a bare 404 to every phone that opens the LAN URL.
    app.get("/", (_req, res) => {
      res
        .status(200)
        .type("text/plain")
        .send(
          "Mafia Night server is running, but the client build is missing.\n" +
            "Run `npm run build` and restart, or use `npm run dev` and open the Vite URL.\n"
        );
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
    socket.on(CLIENT_EVENTS.ROOM_LEAVE, (payload, ack) => rooms.leaveRoom(socket, payload, ack));
    socket.on(CLIENT_EVENTS.ROOM_SETTINGS, (payload, ack) =>
      rooms.setSettings(socket, payload, ack)
    );
    socket.on(CLIENT_EVENTS.ROOM_READY, (payload, ack) => rooms.setReady(socket, payload, ack));
    socket.on(CLIENT_EVENTS.ROOM_WATCH, (payload, ack) => rooms.watchRoom(socket, payload, ack));
    socket.on(CLIENT_EVENTS.PLAYER_PROFILE, (payload, ack) =>
      rooms.updateProfile(socket, payload, ack)
    );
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
    socket.on(CLIENT_EVENTS.NIGHT_SAVE_LOCK, (payload, ack) =>
      rooms.submitAction(socket, ACTIONS.NIGHT_SAVE_LOCK, payload, ack)
    );
    socket.on(CLIENT_EVENTS.VOTE_CAST, (payload, ack) =>
      rooms.submitAction(socket, ACTIONS.VOTE_CAST, payload, ack)
    );
    socket.on(CLIENT_EVENTS.CHAT_SEND, (payload, ack) => rooms.sendChat(socket, payload, ack));

    // Allow clients to confirm role reveal (not in protocol table, but engine supports it;
    // server also auto-advances by timer).
    socket.on(CLIENT_EVENTS.ROLE_CONFIRM, (payload, ack) =>
      rooms.submitAction(socket, ACTIONS.CONFIRM_ROLE, payload, ack)
    );

    socket.on(CLIENT_EVENTS.HOST_PAUSE, (payload, ack) => rooms.hostPause(socket, payload, ack));
    socket.on(CLIENT_EVENTS.HOST_SKIP, (payload, ack) => rooms.hostSkip(socket, payload, ack));
    socket.on(CLIENT_EVENTS.HOST_KICK, (payload, ack) => rooms.hostKick(socket, payload, ack));
    socket.on(CLIENT_EVENTS.HOST_RESTART, (payload, ack) =>
      rooms.hostRestart(socket, payload, ack)
    );
    socket.on(CLIENT_EVENTS.HOST_EXTEND, (payload, ack) => rooms.hostExtend(socket, payload, ack));

    // The room creator's device reports each narration cue as finished so the
    // server can unlock night actions exactly when the voice stops.
    socket.on(CLIENT_EVENTS.NARRATOR_DONE, (payload, ack) =>
      rooms.narratorDone(socket, payload, ack)
    );

    // Bots (available in every mode, lobby + creator only)
    socket.on(CLIENT_EVENTS.HOST_ADD_BOT, (payload, ack) => rooms.addBot(socket, payload, ack));
    socket.on(CLIENT_EVENTS.HOST_REMOVE_BOT, (payload, ack) =>
      rooms.removeBot(socket, payload, ack)
    );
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
  const wantTunnel = isShareTunnelEnabled();
  // In dev the browser talks to Vite, so the tunnel must point there (Vite
  // proxies /socket.io to this server). In production it points at Express.
  const portNumber = Number(port) || 3000;
  const tunnelPort = Number(process.env.DEV_CLIENT_PORT) || portNumber;
  // Open the port immediately. The tunnel can take a few seconds (or a
  // one-time download), and waiting here makes Vite's proxy report
  // ECONNREFUSED while the lobby is still loading.
  await new Promise((resolve) => httpServer.listen(port, "0.0.0.0", resolve));
  const address = httpServer.address();
  const actualPort = typeof address === "object" && address ? address.port : port;
  logger.log?.(`Mafia Night server listening on port ${actualPort}`);
  if (wantTunnel) {
    const url = await startTunnel({ targetPort: tunnelPort, logger });
    // Rooms created while the tunnel was starting still show a LAN invite
    // link. Push the new public URL to every connected client.
    if (url) rooms.broadcastMeta();
  }
  const lanIps = await getLanIps();
  const clientPort = process.env.DEV_CLIENT_PORT || actualPort;
  const publicUrl = getPublicUrl();
  if (publicUrl) {
    logger.log?.(`Public join URL: ${publicUrl}`);
  }
  if (lanIps.length > 0) {
    logger.log?.(
      `Local network URLs: ${lanIps.map((ip) => `http://${ip}:${clientPort}`).join(", ")}`
    );
  } else if (!publicUrl) {
    logger.warn?.(
      "No LAN IPv4 address found. Players on other devices may need a hotspot, LAN_HOST override, or TUNNEL=1."
    );
  }
  const clientIndex = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../client/dist/index.html"
  );
  if (!process.env.DEV_CLIENT_PORT && !fs.existsSync(clientIndex)) {
    logger.warn?.(
      "client/dist is missing: run `npm run build` before `npm start`, or use `npm run dev`."
    );
  }
  if (isDev) logger.log?.("DEV_MODE enabled: manual role tools and min players=3 are active.");
  return { app, httpServer, io, rooms, port: actualPort };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
