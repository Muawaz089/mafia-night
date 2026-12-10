import { randomBytes, randomUUID } from "node:crypto";
import { EVENT_TYPES, PHASES, SERVER_EVENTS } from "../shared/events.js";
import { applyAction, ACTIONS, startGame, createGame as _createGame } from "./engine/game.js";
import { addPlayer as engineAddPlayer, isValidEdition, getMinPlayers, getMaxPlayers } from "./engine/setup.js";
import { getPlayerLimits, isDevMode } from "./config/gameConfig.js";
import { getLanIps } from "./config/network.js";
import { ROLE_IDS, ROLES } from "./engine/roles.js";
import { projectView } from "./views.js";
import { TimerService } from "./timers.js";
import { createRoomStore } from "./persistence.js";
import { applyGameToStandings, emptyStandings } from "./standings.js";
import { estimateNarrationMs } from "../shared/narration.js";
import { sanitizeProfile } from "../shared/profile.js";

const ROOM_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no look-alikes
const CHAT_MAX_LENGTH = 200;
const CHAT_MAX_MESSAGES = 120;
const CHAT_WINDOW_MS = 2000;
const CHAT_MAX_PER_WINDOW = 4;

export class RoomManager {
  constructor({ io, logger = console, persist, storeFile } = {}) {
    this.io = io;
    this.logger = logger;
    this.rooms = new Map(); // code -> room
    this.socketIndex = new Map(); // socketId -> { code, playerId }
    this.watcherIndex = new Map(); // socketId -> code (read-only display clients)
    this.timers = new TimerService({ onTimeout: (code, phase) => this.onTimeout(code, phase) });
    this.store = createRoomStore({ logger, enabled: persist, file: storeFile });
    this.restoreRooms();
    this.cleanupInterval = setInterval(() => this.cleanup(), 60_000);
    if (typeof this.cleanupInterval.unref === "function") this.cleanupInterval.unref();
  }

  stop() {
    clearInterval(this.cleanupInterval);
    this.timers.clearAll();
    for (const room of this.rooms.values()) {
      if (room.botTimer) clearTimeout(room.botTimer);
      this.clearNarration(room);
    }
    this.store.flush();
  }

  restoreRooms() {
    if (!this.store.enabled) return;
    const saved = this.store.load();
    let restored = 0;
    for (const raw of saved) {
      try {
        if (!raw?.code || !raw?.game || !Array.isArray(raw.game.players)) continue;
        if (this.rooms.has(raw.code)) continue;
        if (!raw.game.players.some((p) => p && !p.isBot)) continue;
        const room = {
          code: raw.code,
          game: {
            ...raw.game,
            creatorId: raw.creatorId || raw.game.creatorId || null,
            players: raw.game.players.map((p) => ({ ...p, connected: !!p.isBot })),
            phaseEndsAt: null,
            paused: false,
          },
          creatorId: raw.creatorId || raw.game.creatorId || null,
          ownerId: raw.ownerId || raw.creatorId || raw.game.creatorId || null,
          tokens: new Map(Array.isArray(raw.tokens) ? raw.tokens : []),
          sockets: new Map(),
          paused: false,
          pausedRemainingMs: null,
          emptySince: Date.now(),
          lastActivityAt: Date.now(),
          devRolePlan: null,
          bots: new Set(Array.isArray(raw.bots) ? raw.bots : []),
          botTimer: null,
          ready: new Set(Array.isArray(raw.ready) ? raw.ready : []),
          watchers: new Set(),
          chat: Array.isArray(raw.chat) ? raw.chat.slice(-100) : [],
          chatRate: new Map(),
          standings: raw.standings || emptyStandings(),
          hostNotes: typeof raw.hostNotes === "string" ? raw.hostNotes : "",
          rate: new Map(),
          narration: null,
        };
        this.rooms.set(room.code, room);
        if (room.game.phase !== PHASES.LOBBY && room.game.phase !== PHASES.GAME_OVER) {
          this.schedulePhase(room);
          this.scheduleBotActions(room);
        }
        restored++;
      } catch (err) {
        this.logger.error?.("Could not restore room:", err?.message || err);
      }
    }
    if (restored > 0) this.logger.log?.(`Restored ${restored} room(s) from disk.`);
  }

  roomMeta() {
    const limits = getPlayerLimits();
    return { devMode: isDevMode(), minPlayers: limits.min, maxPlayers: limits.max, lanIps: getLanIps() };
  }

  commitGame(room, nextGame) {
    room.game = { ...nextGame, creatorId: room.creatorId, paused: !!room.paused };
  }

  viewFor(room, playerId) {
    return {
      ...projectView(room.game, playerId, {
        ownerId: room.ownerId,
        chat: room.chat,
        hostNotes: room.hostNotes,
        standings: room.standings,
        readyIds: room.ready,
      }),
      narrationEndsAt: room.narration ? room.narration.endsAt : null,
      meta: this.roomMeta(),
    };
  }

  displayViewFor(room) {
    const publicChat = (room.chat || []).filter((m) => m.channel === "public");
    return {
      ...projectView(room.game, null, {
        ownerId: room.ownerId,
        chat: publicChat,
        standings: room.standings,
        readyIds: room.ready,
        display: true,
      }),
      narrationEndsAt: room.narration ? room.narration.endsAt : null,
      meta: this.roomMeta(),
    };
  }

  createRoom(socket, payload = {}, ack) {
    try {
      const name = payload.name;
      const code = this.generateCode();
      const edition = payload.edition || "simple";
      const base = _createGame({ code, edition, settings: payload.settings || {} });
      if (!base.ok) return nack(ack, base.error);

      const creator = makePlayer(name, payload.profile);
      if (!creator.ok) return nack(ack, creator.error);
      const withPlayer = engineAddPlayer(base.value, creator.player);
      if (!withPlayer.ok) return nack(ack, withPlayer.error);

      const room = {
        code,
        game: withPlayer.value,
        creatorId: creator.player.id,
        ownerId: creator.player.id,
        tokens: new Map([[creator.player.id, creator.token]]),
        sockets: new Map([[creator.player.id, socket.id]]),
        paused: false,
        pausedRemainingMs: null,
        emptySince: null,
        lastActivityAt: Date.now(),
        devRolePlan: null,
        bots: new Set(),
        botTimer: null,
        ready: new Set(), // playerId -> ready in lobby
        watchers: new Set(), // read-only display socket ids
        chat: [],
        chatRate: new Map(), // playerId -> {count, resetAt}
        standings: emptyStandings(), // accumulated across rounds in this room
        hostNotes: "",
        rate: new Map(), // playerId -> {count, resetAt}
        narration: null, // active narration gate: { phase, pending, endsAt, timer }
      };
      this.commitGame(room, {
        ...room.game,
        players: room.game.players.map((p) =>
          p.id === creator.player.id ? { ...p, connected: true } : p
        ),
      });

      this.rooms.set(code, room);
      this.bindSocket(socket, code, creator.player.id);
      socket.join(code);
      this.emitState(room);
      return ackOk(ack, {
        code,
        playerId: creator.player.id,
        rejoinToken: creator.token,
        view: this.viewFor(room, creator.player.id),
        meta: this.roomMeta(),
      });
    } catch (e) {
      return nack(ack, { code: "INTERNAL_ERROR", message: "Could not create room." });
    }
  }

  joinRoom(socket, payload = {}, ack) {
    try {
      const room = this.rooms.get(normalizeCode(payload.code));
      if (!room) return nack(ack, { code: "ROOM_NOT_FOUND", message: "Room not found." });
      const player = makePlayer(payload.name, payload.profile);
      if (!player.ok) return nack(ack, player.error);
      const result = engineAddPlayer(room.game, player.player);
      if (!result.ok) return nack(ack, result.error);

      room.game = result.value;
      room.game.players = room.game.players.map((p) =>
        p.id === player.player.id ? { ...p, connected: true } : p
      );
      room.creatorId = room.creatorId || player.player.id;
      room.ownerId = room.ownerId || room.creatorId;
      room.game.creatorId = room.creatorId;
      room.tokens.set(player.player.id, player.token);
      room.sockets.set(player.player.id, socket.id);
      room.ready?.delete(player.player.id);
      room.emptySince = null;
      room.lastActivityAt = Date.now();

      this.bindSocket(socket, room.code, player.player.id);
      socket.join(room.code);
      this.emitState(room);
      return ackOk(ack, {
        code: room.code,
        playerId: player.player.id,
        rejoinToken: player.token,
        view: this.viewFor(room, player.player.id),
        meta: this.roomMeta(),
      });
    } catch (e) {
      return nack(ack, { code: "INTERNAL_ERROR", message: "Could not join room." });
    }
  }

  rejoinRoom(socket, payload = {}, ack) {
    try {
      const room = this.rooms.get(normalizeCode(payload.code));
      if (!room) return nack(ack, { code: "ROOM_NOT_FOUND", message: "Room not found." });
      const playerId = payload.playerId;
      const token = payload.rejoinToken;
      if (!playerId || typeof playerId !== "string" || !token || typeof token !== "string") {
        return nack(ack, { code: "INVALID_REJOIN", message: "Missing rejoin credentials." });
      }
      const expected = room.tokens.get(playerId);
      if (!expected || expected !== token) {
        return nack(ack, { code: "INVALID_REJOIN", message: "Invalid rejoin token." });
      }
      const player = room.game.players.find((p) => p.id === playerId);
      if (!player) return nack(ack, { code: "INVALID_REJOIN", message: "Player not found." });

      const oldSocketId = room.sockets.get(playerId);
      if (oldSocketId && oldSocketId !== socket.id) {
        this.socketIndex.delete(oldSocketId);
        const oldSocket = this.io?.sockets?.sockets?.get(oldSocketId);
        if (oldSocket) oldSocket.leave(room.code);
      }

      room.sockets.set(playerId, socket.id);
      room.game.players = room.game.players.map((p) =>
        p.id === playerId ? { ...p, connected: true } : p
      );
      room.emptySince = null;
      room.lastActivityAt = Date.now();
      // Preserve original creator privileges on refresh/rejoin.
      if (!room.ownerId && room.creatorId === playerId) room.ownerId = playerId;
      if (room.ownerId === playerId) {
        room.creatorId = playerId;
        room.game.creatorId = playerId;
      }

      this.bindSocket(socket, room.code, playerId);
      socket.join(room.code);
      this.emitState(room);
      return ackOk(ack, {
        code: room.code,
        playerId,
        rejoinToken: token,
        view: this.viewFor(room, playerId),
        meta: this.roomMeta(),
      });
    } catch (e) {
      return nack(ack, { code: "INTERNAL_ERROR", message: "Could not rejoin room." });
    }
  }

  watchRoom(socket, payload = {}, ack) {
    const code = normalizeCode(payload.code);
    const room = this.rooms.get(code);
    if (!room) return nack(ack, { code: "ROOM_NOT_FOUND", message: "Room not found." });
    socket.join(code);
    room.watchers.add(socket.id);
    this.watcherIndex.set(socket.id, code);
    room.lastActivityAt = Date.now();
    const view = this.displayViewFor(room);
    socket.emit(SERVER_EVENTS.STATE_UPDATE, view);
    return ackOk(ack, { code, view, meta: this.roomMeta() });
  }

  setReady(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId, player } = ctx;
    if (player.isBot) return nack(ack, { code: "INVALID_PLAYER", message: "Bots are always ready." });
    if (room.game.phase !== PHASES.LOBBY) {
      return nack(ack, { code: "INVALID_PHASE", message: "Ready is only available in the lobby." });
    }
    const ready = payload.ready === undefined ? !room.ready.has(playerId) : !!payload.ready;
    if (ready) room.ready.add(playerId);
    else room.ready.delete(playerId);
    room.lastActivityAt = Date.now();
    this.emitState(room);
    const allReady = room.game.players.every((p) => p.isBot || room.ready.has(p.id));
    return ackOk(ack, { ready, allReady });
  }

  updateProfile(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.game.phase !== PHASES.LOBBY) {
      return nack(ack, { code: "INVALID_PHASE", message: "Avatars can only be changed in the lobby." });
    }
    const profile = sanitizeProfile(payload.profile || payload, player.id);
    room.game = {
      ...room.game,
      players: room.game.players.map((p) => (p.id === player.id ? { ...p, ...profile } : p)),
    };
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { profile });
  }

  handleDisconnect(socket) {
    const watchedCode = this.watcherIndex.get(socket.id);
    if (watchedCode) {
      this.watcherIndex.delete(socket.id);
      const watched = this.rooms.get(watchedCode);
      if (watched) {
        watched.watchers.delete(socket.id);
        this.emitState(watched);
      }
    }
    const binding = this.socketIndex.get(socket.id);
    if (!binding) return;
    this.socketIndex.delete(socket.id);
    const room = this.rooms.get(binding.code);
    if (!room) return;
    if (room.sockets.get(binding.playerId) === socket.id) {
      room.sockets.delete(binding.playerId);
      room.game.players = room.game.players.map((p) =>
        p.id === binding.playerId ? { ...p, connected: false } : p
      );
    }
    if (room.creatorId === binding.playerId) {
      this.reassignCreator(room);
    }
    if (this.roomConnectedCount(room) === 0) {
      room.emptySince = Date.now();
    }
    room.lastActivityAt = Date.now();
    this.emitState(room);
  }

  setSettings(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can change settings." });
    if (room.game.phase !== PHASES.LOBBY) return nack(ack, { code: "INVALID_PHASE", message: "Settings can only be changed in lobby." });

    const edition = payload.edition ?? room.game.edition;
    if (!isValidEdition(edition)) return nack(ack, { code: "INVALID_EDITION", message: "Invalid edition." });
    const nextSettings = { ...room.game.settings, ...(payload.timers || {}) };
    for (const key of ["mafiaSecs", "doctorSecs", "discussionSecs", "voteSecs"]) {
      if (nextSettings[key] !== undefined) {
        const v = Number(nextSettings[key]);
        if (!Number.isFinite(v) || v <= 0 || v > 600) {
          return nack(ack, { code: "INVALID_SETTINGS", message: "Invalid timer: " + key });
        }
        nextSettings[key] = v;
      }
    }
    if (payload.settings && typeof payload.settings === "object") {
      if (payload.settings.revealOnElimination !== undefined) {
        nextSettings.revealOnElimination = !!payload.settings.revealOnElimination;
      }
      if (payload.settings.botSpeed !== undefined) {
        const allowed = new Set(["slow", "normal", "fast"]);
        if (!allowed.has(payload.settings.botSpeed)) {
          return nack(ack, { code: "INVALID_SETTINGS", message: "Invalid bot speed." });
        }
        nextSettings.botSpeed = payload.settings.botSpeed;
      }
    }
    this.commitGame(room, { ...room.game, edition, settings: nextSettings });
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { view: this.viewFor(room, playerId) });
  }

  startGame(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can start the game." });
    const notReady = room.game.players.filter((p) => !p.isBot && !room.ready.has(p.id));
    if (notReady.length > 0) {
      return nack(ack, {
        code: "NOT_READY",
        message: `Waiting for ${notReady.map((p) => p.name).join(", ")} to press Ready.`,
      });
    }
    const prevPhase = room.game.phase;
    const result = startGame(room.game, { minPlayers: getMinPlayers(), maxPlayers: getMaxPlayers() });
    if (!result.ok) return nack(ack, result.error);
    let next = { ...result.value };
    if (room.devRolePlan && isDevMode()) {
      const plan = room.devRolePlan;
      const valid = this.validateRolePlan(room.game, plan);
      if (!valid.ok) return nack(ack, valid.error);
      next = { ...next, players: next.players.map((p) => ({ ...p, roleId: plan[p.id] || p.roleId })) };
      room.devRolePlan = null;
    }
    this.commitGame(room, next);
    room.lastActivityAt = Date.now();
    this.afterPhaseChange(room, prevPhase);
    return ackOk(ack, { view: this.viewFor(room, playerId) });
  }

  submitAction(socket, actionType, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (!this.allowAction(room, playerId, actionType)) {
      return nack(ack, { code: "RATE_LIMIT", message: "Too many actions. Please slow down." });
    }
    if (room.paused) return nack(ack, { code: "PAUSED", message: "Game is paused." });
    if (room.narration) {
      return nack(ack, { code: "NARRATING", message: "Wait for the narrator to finish speaking." });
    }
    const action = this.actionFromPayload(actionType, playerId, payload);
    if (!action) return nack(ack, { code: "INVALID_ACTION", message: "Invalid action payload." });
    const prevPhase = room.game.phase;
    const result = applyAction(room.game, action);
    if (!result.ok) return nack(ack, result.error);

    this.commitGame(room, result.value);
    room.lastActivityAt = Date.now();
    this.afterPhaseChange(room, prevPhase);
    return ackOk(ack, { view: this.viewFor(room, playerId) });
  }

  sendChat(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId, player } = ctx;
    if (room.paused) return nack(ack, { code: "PAUSED", message: "Game is paused." });
    if (room.game.phase === PHASES.LOBBY) {
      return nack(ack, { code: "INVALID_PHASE", message: "Chat opens when the game starts." });
    }
    const text = typeof payload?.text === "string" ? payload.text.trim() : "";
    if (!text) return nack(ack, { code: "INVALID_MESSAGE", message: "Message cannot be empty." });
    if (text.length > CHAT_MAX_LENGTH) {
      return nack(ack, { code: "INVALID_MESSAGE", message: `Messages are limited to ${CHAT_MAX_LENGTH} characters.` });
    }
    if (!this.allowChat(room, playerId)) {
      return nack(ack, { code: "RATE_LIMIT", message: "You are sending messages too quickly." });
    }

    // The server decides the channel from alive status. Clients cannot request one.
    let channel;
    if (player.alive) {
      if (room.game.phase !== PHASES.DISCUSSION && room.game.phase !== PHASES.VOTE) {
        return nack(ack, {
          code: "INVALID_PHASE",
          message: "Living players can chat during discussion and voting.",
        });
      }
      channel = "public";
    } else {
      channel = "spectator";
    }

    const message = {
      id: randomUUID(),
      at: Date.now(),
      channel,
      fromId: player.id,
      fromName: player.name,
      text,
    };
    room.chat.push(message);
    if (room.chat.length > CHAT_MAX_MESSAGES) {
      room.chat.splice(0, room.chat.length - CHAT_MAX_MESSAGES);
    }
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { messageId: message.id, channel });
  }

  allowChat(room, playerId) {
    const now = Date.now();
    let bucket = room.chatRate.get(playerId);
    if (!bucket || now > bucket.resetAt) {
      bucket = { count: 0, resetAt: now + CHAT_WINDOW_MS };
      room.chatRate.set(playerId, bucket);
    }
    bucket.count++;
    return bucket.count <= CHAT_MAX_PER_WINDOW;
  }

  allowAction(room, playerId, actionType) {
    const now = Date.now();
    const key = `${playerId}:${actionType}`;
    const bucket = room.rate.get(key) || { count: 0, resetAt: now + 1000 };
    if (now > bucket.resetAt) { bucket.count = 0; bucket.resetAt = now + 1000; }
    bucket.count++;
    room.rate.set(key, bucket);
    const limit = actionType === ACTIONS.NIGHT_SELECT ? 6 : 4; // per second
    return bucket.count <= limit;
  }

  hostPause(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can pause." });
    if (room.game.phase === PHASES.LOBBY || room.game.phase === PHASES.GAME_OVER) {
      return nack(ack, { code: "INVALID_PHASE", message: "Pause is only available during an active game." });
    }
    room.paused = !room.paused;
    if (room.paused) {
      room.pausedRemainingMs = room.game.phaseEndsAt
        ? Math.max(0, room.game.phaseEndsAt - Date.now())
        : null;
      this.timers.clear(room.code);
      this.commitGame(room, { ...room.game, phaseEndsAt: null });
      if (room.botTimer) { clearTimeout(room.botTimer); room.botTimer = null; }
    } else {
      const remaining = room.pausedRemainingMs;
      room.pausedRemainingMs = null;
      if (remaining != null) {
        const endsAt = this.timers.reschedule(room.code, room.game.phase, Date.now() + remaining);
        this.commitGame(room, { ...room.game, phaseEndsAt: endsAt });
      } else {
        this.schedulePhase(room);
      }
      this.scheduleBotActions(room);
    }
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { paused: room.paused, view: this.viewFor(room, playerId) });
  }

  hostSkip(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can skip." });
    if (room.paused) return nack(ack, { code: "PAUSED", message: "Unpause before skipping." });
    const prevPhase = room.game.phase;
    const result = applyAction(room.game, { type: ACTIONS.ADVANCE });
    if (!result.ok) return nack(ack, result.error);
    this.commitGame(room, result.value);
    room.lastActivityAt = Date.now();
    this.afterPhaseChange(room, prevPhase);
    return ackOk(ack, { view: this.viewFor(room, playerId) });
  }

  hostKick(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can kick." });
    const targetId = payload.playerId;
    if (!targetId || targetId === playerId) return nack(ack, { code: "INVALID_TARGET", message: "Invalid kick target." });
    const target = room.game.players.find((p) => p.id === targetId);
    if (!target) return nack(ack, { code: "UNKNOWN_PLAYER", message: "Player not found." });
    if (room.game.phase !== PHASES.LOBBY) {
      return nack(ack, { code: "INVALID_PHASE", message: "Kick is only supported in lobby for now." });
    }
    this.commitGame(room, { ...room.game, players: room.game.players.filter((p) => p.id !== targetId) });
    room.tokens.delete(targetId);
    room.ready?.delete(targetId);
    room.bots?.delete(targetId);
    const sockId = room.sockets.get(targetId);
    room.sockets.delete(targetId);
    if (sockId) {
      this.socketIndex.delete(sockId);
      const targetSocket = this.io?.sockets?.sockets?.get(sockId);
      if (targetSocket) {
        targetSocket.emit(SERVER_EVENTS.ROOM_KICKED, {
          code: room.code,
          message: "You were removed from the room by the host.",
        });
        targetSocket.leave(room.code);
      }
    }
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, {});
  }

  hostRestart(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can restart." });
    this.timers.clear(room.code);
    if (room.botTimer) { clearTimeout(room.botTimer); room.botTimer = null; }
    this.clearNarration(room);
    room.paused = false;
    room.pausedRemainingMs = null;
    room.chat = [];
    room.chatRate.clear();
    room.ready.clear();
    this.commitGame(room, {
      ...room.game,
      phase: PHASES.LOBBY,
      round: 0,
      players: room.game.players.map((p) => ({ ...p, alive: true, roleId: null })),
      night: { kills: [], save: null },
      votes: {},
      log: [],
      roleConfirmations: {},
      winner: null,
      phaseEndsAt: null,
    });
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { view: this.viewFor(room, playerId) });
  }

  hostExtend(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can extend the timer." });
    if (room.paused) return nack(ack, { code: "PAUSED", message: "Unpause before extending." });
    if (room.game.phase !== PHASES.DISCUSSION) {
      return nack(ack, { code: "INVALID_PHASE", message: "Timer can only be extended during discussion." });
    }
    const seconds = Number(payload?.seconds ?? 30);
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 300) {
      return nack(ack, { code: "INVALID_SETTINGS", message: "Extension must be between 1 and 300 seconds." });
    }
    const current = room.game.phaseEndsAt || Date.now();
    const nextEndsAt = Math.max(current, Date.now()) + seconds * 1000;
    this.timers.reschedule(room.code, room.game.phase, nextEndsAt);
    this.commitGame(room, { ...room.game, phaseEndsAt: nextEndsAt });
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { phaseEndsAt: nextEndsAt });
  }

  // --- Bots (room creator, lobby only; available in every mode) ---

  addBot(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can add bots." });
    if (room.game.phase !== PHASES.LOBBY) return nack(ack, { code: "INVALID_PHASE", message: "Bots can only be added in lobby." });
    if (room.game.players.length >= getMaxPlayers()) {
      return nack(ack, { code: "ROOM_FULL", message: "Room is full." });
    }
    const requested = typeof payload?.name === "string" ? payload.name.trim().slice(0, 24) : "";
    let name = requested || this.nextBotName(room.game);
    // Ensure uniqueness even if a custom/requested name collides.
    if (room.game.players.some((p) => (p.name || "").trim().toLowerCase() === name.toLowerCase())) {
      name = this.nextBotName(room.game);
    }
    const bot = this.makeBot(name);
    const result = engineAddPlayer(room.game, bot);
    if (!result.ok) return nack(ack, result.error);
    room.game = result.value;
    room.bots = room.bots || new Set();
    room.bots.add(bot.id);
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { playerId: bot.id, meta: this.roomMeta() });
  }

  removeBot(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can remove bots." });
    if (room.game.phase !== PHASES.LOBBY) return nack(ack, { code: "INVALID_PHASE", message: "Bots can only be removed in lobby." });
    const bot = [...room.game.players].reverse().find((p) => p.isBot);
    if (!bot) return nack(ack, { code: "NO_BOT", message: "No bot to remove." });
    room.game = { ...room.game, players: room.game.players.filter((p) => p.id !== bot.id) };
    room.bots?.delete(bot.id);
    room.ready?.delete(bot.id);
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { meta: this.roomMeta() });
  }

  fillBots(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can add bots." });
    if (room.game.phase !== PHASES.LOBBY) return nack(ack, { code: "INVALID_PHASE", message: "Bots can only be added in lobby." });
    const target = Math.min(getMaxPlayers(), Math.max(getMinPlayers(), Number(payload?.count) || getMinPlayers()));
    while (room.game.players.length < target) {
      const bot = this.makeBot(this.nextBotName(room.game));
      const result = engineAddPlayer(room.game, bot);
      if (!result.ok) return nack(ack, result.error);
      room.game = result.value;
      room.bots = room.bots || new Set();
      room.bots.add(bot.id);
    }
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { meta: this.roomMeta() });
  }

  makeBot(name) {
    const id = randomUUID();
    const profile = sanitizeProfile({}, `bot:${id}`);
    return {
      id,
      name,
      roleId: null,
      alive: true,
      connected: true,
      isBot: true,
      ...profile,
    };
  }

  // Backwards-compatible dev event aliases.
  devAddBot(socket, payload = {}, ack) {
    return this.addBot(socket, payload, ack);
  }

  devRemoveBot(socket, payload = {}, ack) {
    return this.removeBot(socket, payload, ack);
  }

  devFillBots(socket, payload = {}, ack) {
    return this.fillBots(socket, payload, ack);
  }

  nextBotName(game) {
    const used = new Set(game.players.map((p) => (p.name || "").trim().toLowerCase()));
    let i = 1;
    while (used.has(("bot " + i).toLowerCase())) i++;
    return "Bot " + i;
  }

  devSetRolePlan(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (!isDevMode()) return nack(ack, { code: "DEV_ONLY", message: "Dev tools are disabled." });
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can use dev tools." });
    if (room.game.phase !== PHASES.LOBBY) return nack(ack, { code: "INVALID_PHASE", message: "Roles can only be assigned in lobby." });
    const assignments = payload?.assignments;
    if (!assignments || typeof assignments !== "object") {
      return nack(ack, { code: "INVALID_PAYLOAD", message: "assignments map is required." });
    }
    const validation = this.validateRolePlan(room.game, assignments);
    if (!validation.ok) return nack(ack, validation.error);
    room.devRolePlan = { ...assignments };
    room.lastActivityAt = Date.now();
    return ackOk(ack, { ok: true });
  }

  devClearRolePlan(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (!isDevMode()) return nack(ack, { code: "DEV_ONLY", message: "Dev tools are disabled." });
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can use dev tools." });
    room.devRolePlan = null;
    return ackOk(ack, { ok: true });
  }

  devRenamePlayer(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (!isDevMode()) return nack(ack, { code: "DEV_ONLY", message: "Dev tools are disabled." });
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can use dev tools." });
    if (room.game.phase !== PHASES.LOBBY) return nack(ack, { code: "INVALID_PHASE", message: "Names can only be changed in lobby." });
    const targetId = payload?.playerId;
    const name = typeof payload?.name === "string" ? payload.name.trim() : "";
    if (!targetId || !name) return nack(ack, { code: "INVALID_NAME", message: "Player and name are required." });
    if (name.length > 24) return nack(ack, { code: "INVALID_NAME", message: "Name is too long." });
    const normalized = name.toLowerCase();
    if (room.game.players.some((p) => p.id !== targetId && (p.name || "").trim().toLowerCase() === normalized)) {
      return nack(ack, { code: "DUPLICATE_NAME", message: "Display names must be unique within a room." });
    }
    const target = room.game.players.find((p) => p.id === targetId);
    if (!target) return nack(ack, { code: "UNKNOWN_PLAYER", message: "Player not found." });
    room.game = { ...room.game, players: room.game.players.map((p) => p.id === targetId ? { ...p, name } : p) };
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { ok: true });
  }

  validateRolePlan(game, assignments) {
    const legal = new Set([ROLE_IDS.MAFIA, ROLE_IDS.DOCTOR, ROLE_IDS.CIVILIAN, ROLE_IDS.GRANDMA]);
    for (const p of game.players) {
      const r = assignments[p.id];
      if (!legal.has(r)) return { ok: false, error: { code: "INVALID_ROLE", message: "Invalid role for " + p.name + "." } };
      if (r === ROLE_IDS.GRANDMA && game.edition !== "grandma") {
        return { ok: false, error: { code: "INVALID_ROLE", message: "Grandma role only allowed in Grandma edition." } };
      }
    }
    const counts = { mafia: 0, doctor: 0, civilian: 0, grandma: 0 };
    for (const p of game.players) counts[assignments[p.id]]++;
    const n = game.players.length;
    const expectedMafia = ROLES[ROLE_IDS.MAFIA].count(game.edition, n);
    const expectedDoctor = 1;
    const expectedGrandma = game.edition === "grandma" ? 1 : 0;
    const expectedCivilian = n - expectedMafia - expectedDoctor - expectedGrandma;
    if (counts.mafia !== expectedMafia || counts.doctor !== expectedDoctor || counts.grandma !== expectedGrandma || counts.civilian !== expectedCivilian) {
      return { ok: false, error: { code: "INVALID_COUNTS", message: "Invalid role counts for " + n + " players." } };
    }
    return { ok: true };
  }

  actionFromPayload(actionType, playerId, payload) {
    switch (actionType) {
      case ACTIONS.NIGHT_SELECT:
        return { type: ACTIONS.NIGHT_SELECT, playerId, targetId: payload?.targetId };
      case ACTIONS.NIGHT_LOCK:
        return { type: ACTIONS.NIGHT_LOCK, playerId };
      case ACTIONS.NIGHT_SAVE:
        return { type: ACTIONS.NIGHT_SAVE, playerId, targetId: payload?.targetId };
      case ACTIONS.VOTE_CAST:
        return {
          type: ACTIONS.VOTE_CAST,
          playerId,
          targetId: payload?.targetId === undefined ? null : payload.targetId,
        };
      case ACTIONS.CONFIRM_ROLE:
        return { type: ACTIONS.CONFIRM_ROLE, playerId };
      default:
        return null;
    }
  }

  onTimeout(code, phaseAtSchedule) {
    const room = this.rooms.get(code);
    if (!room || room.paused) return;
    if (room.game.phase !== phaseAtSchedule) return;
    const prevPhase = room.game.phase;
    const result = applyAction(room.game, { type: ACTIONS.ADVANCE });
    if (!result.ok) {
      this.logger.error?.("Timer advance failed", code, phaseAtSchedule, result.error);
      return;
    }
    this.commitGame(room, result.value);
    room.lastActivityAt = Date.now();
    this.afterPhaseChange(room, prevPhase);
  }

  afterPhaseChange(room, prevPhase = null) {
    const phaseChanged = prevPhase !== room.game.phase;
    if (phaseChanged && room.game.phase === PHASES.GAME_OVER) {
      room.standings = applyGameToStandings(room.standings, room.game);
    }
    if (phaseChanged) {
      this.beginNarration(room, narratorCuesForTransition(prevPhase, room.game.phase));
      this.schedulePhase(room);
    }
    this.emitState(room);
    if (phaseChanged) this.maybeEmitNarration(room, prevPhase);
    this.scheduleBotActions(room);
  }

  schedulePhase(room) {
    this.timers.clear(room.code);
    if (room.paused || room.narration) {
      // The phase timer does not start until the narrator has finished.
      this.commitGame(room, { ...room.game, phaseEndsAt: null });
      return;
    }
    const endsAt = this.timers.schedule(room.code, room.game.phase, room.game.settings);
    this.commitGame(room, { ...room.game, phaseEndsAt: endsAt });
  }

  emitState(room) {
    for (const player of room.game.players) {
      const socketId = room.sockets.get(player.id);
      if (!socketId) continue;
      const socket = this.io?.sockets?.sockets?.get(socketId);
      if (!socket) continue;
      socket.emit(SERVER_EVENTS.STATE_UPDATE, this.viewFor(room, player.id));
    }
    if (room.watchers?.size) {
      const displayView = this.displayViewFor(room);
      for (const socketId of room.watchers) {
        const socket = this.io?.sockets?.sockets?.get(socketId);
        if (socket) socket.emit(SERVER_EVENTS.STATE_UPDATE, displayView);
      }
    }
    this.store.scheduleSave(this.rooms);
  }

  beginNarration(room, cues = []) {
    this.clearNarration(room);
    if (!cues || cues.length === 0) return;
    const totalMs = estimateNarrationMs(cues);
    const narration = {
      phase: room.game.phase,
      pending: cues.length,
      endsAt: Date.now() + totalMs,
      timer: null,
    };
    narration.timer = setTimeout(() => {
      narration.timer = null;
      if (room.narration === narration) this.finishNarration(room);
    }, totalMs);
    if (typeof narration.timer.unref === "function") narration.timer.unref();
    room.narration = narration;
  }

  clearNarration(room) {
    const narration = room?.narration;
    if (!narration) return;
    if (narration.timer) clearTimeout(narration.timer);
    room.narration = null;
  }

  finishNarration(room) {
    const narration = room.narration;
    if (!narration) return;
    if (narration.timer) clearTimeout(narration.timer);
    room.narration = null;
    room.lastActivityAt = Date.now();
    if (!room.paused) {
      this.schedulePhase(room);
      this.scheduleBotActions(room);
    }
    this.emitState(room);
  }

  narratorDone(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    // Only the shared narration device (room creator) may unlock the phase.
    if (room.creatorId !== playerId) return ackOk(ack, { ignored: true });
    const narration = room.narration;
    if (!narration) return ackOk(ack, { ignored: true });
    if (payload?.phase && payload.phase !== narration.phase) return ackOk(ack, { ignored: true });
    narration.pending = Math.max(0, narration.pending - 1);
    if (narration.pending === 0) this.finishNarration(room);
    return ackOk(ack, { pending: narration.pending });
  }

  maybeEmitNarration(room, prevPhase = null) {
    if (prevPhase === room.game.phase) return;
    const cues = narratorCuesForTransition(prevPhase, room.game.phase);
    for (const cue of cues) {
      this.io?.to(room.code).emit(SERVER_EVENTS.NARRATOR_CUE, { cue, round: room.game.round, phase: room.game.phase });
    }
  }

  scheduleBotActions(room) {
    if (room.botTimer) { clearTimeout(room.botTimer); room.botTimer = null; }
    if (room.paused || room.narration) return;
    const hasBots = room.game.players.some((p) => p.isBot);
    if (!hasBots) return;
    if (room.game.phase === PHASES.GAME_OVER || room.game.phase === PHASES.LOBBY) return;
    const delay = this.botActionDelayMs(room.game.phase, room.game.settings?.botSpeed);
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      this.runBotActions(room.code);
    }, delay);
    if (typeof room.botTimer.unref === "function") room.botTimer.unref();
  }

  botActionDelayMs(phase, speed = "normal") {
    let base;
    switch (phase) {
      case PHASES.ROLE_REVEAL: base = 1200; break;
      case PHASES.NIGHT_MAFIA: base = 5000; break;
      case PHASES.NIGHT_DOCTOR: base = 3500; break;
      case PHASES.VOTE: base = 4000; break;
      default: base = 1500;
    }
    const multiplier = speed === "fast" ? 0.35 : speed === "slow" ? 1.8 : 1;
    return Math.max(250, Math.round(base * multiplier));
  }

  runBotActions(roomCode) {
    const room = this.rooms.get(roomCode);
    if (!room || room.paused || room.narration) return;
    if (!room.game.players.some((p) => p.isBot)) return;

    const prevPhase = room.game.phase;
    let changed = false;
    for (const bot of room.game.players.filter((p) => p.isBot)) {
      let guard = 0;
      while (guard++ < 4) {
        if (room.game.phase !== prevPhase) break;
        const current = room.game.players.find((p) => p.id === bot.id);
        const action = this.botActionFor(room.game, current);
        if (!action) break;
        const result = applyAction(room.game, action);
        if (!result.ok) break;
        this.commitGame(room, result.value);
        changed = true;
      }
      if (room.game.phase === PHASES.GAME_OVER) break;
    }

    // If no humans can act in this phase, auto-complete to avoid deadlocks in bot-only games.
    if (room.game.phase === prevPhase && this.shouldAutoAdvanceBotPhase(room.game)) {
      const adv = applyAction(room.game, { type: ACTIONS.ADVANCE });
      if (adv.ok) {
        this.commitGame(room, adv.value);
        changed = true;
      }
    }

    if (changed) {
      room.lastActivityAt = Date.now();
      this.afterPhaseChange(room, prevPhase);
    }
  }

  botActionFor(game, bot) {
    if (!bot) return null;
    const phase = game.phase;

    if (phase === PHASES.ROLE_REVEAL) {
      return game.roleConfirmations?.[bot.id]
        ? null
        : { type: ACTIONS.CONFIRM_ROLE, playerId: bot.id };
    }
    if (!bot.alive) return null;

    if (phase === PHASES.NIGHT_MAFIA && bot.roleId === ROLE_IDS.MAFIA) {
      const kill = (game.night.kills || []).find((k) => k.mafiaId === bot.id);
      if (!kill || kill.locked) return null;
      const target = kill.targetId || this.pickBotMafiaTarget(game, bot);
      if (!target) return null;
      if (!kill.targetId) {
        return { type: ACTIONS.NIGHT_SELECT, playerId: bot.id, targetId: target };
      }
      return { type: ACTIONS.NIGHT_LOCK, playerId: bot.id };
    }

    if (phase === PHASES.NIGHT_DOCTOR && bot.roleId === ROLE_IDS.DOCTOR) {
      if (game.night?.save) return null;
      const target = this.pickBotDoctorTarget(game, bot);
      if (!target) return null;
      return { type: ACTIONS.NIGHT_SAVE, playerId: bot.id, targetId: target };
    }

    if (phase === PHASES.VOTE) {
      if (Object.prototype.hasOwnProperty.call(game.votes || {}, bot.id)) return null;
      const targetId = this.pickBotVoteTarget(game, bot);
      return { type: ACTIONS.VOTE_CAST, playerId: bot.id, targetId };
    }

    return null;
  }

  pickBotMafiaTarget(game, bot) {
    const kills = game.night?.kills || [];
    const partnerKill = kills.find((k) => k.mafiaId !== bot.id && k.targetId);
    if (partnerKill && game.players.some((p) => p.id === partnerKill.targetId && p.alive)) {
      // Mafia partners share their live selection to focus the kill.
      return partnerKill.targetId;
    }
    const candidates = game.players.filter(
      (p) => p.alive && p.id !== bot.id && p.roleId !== ROLE_IDS.MAFIA
    );
    if (candidates.length === 0) return null;
    const focus = this.publicVoteFocus(game, candidates);
    if (focus && Math.random() < 0.65) return focus.id;
    return candidates[Math.floor(Math.random() * candidates.length)].id;
  }

  pickBotDoctorTarget(game, bot) {
    const living = game.players.filter((p) => p.alive);
    if (living.length === 0) return null;
    if (Math.random() < 0.3) return bot.id;
    const focus = this.publicVoteFocus(game, living.filter((p) => p.id !== bot.id));
    if (focus && Math.random() < 0.5) return focus.id;
    return living[Math.floor(Math.random() * living.length)].id;
  }

  pickBotVoteTarget(game, bot) {
    const others = game.players.filter((p) => p.alive && p.id !== bot.id);
    if (others.length === 0) return null;
    if (bot.roleId === ROLE_IDS.MAFIA) {
      const town = others.filter((p) => p.roleId !== ROLE_IDS.MAFIA);
      if (town.length === 0) return null;
      const focus = this.publicVoteFocus(game, town);
      if (focus) return focus.id;
      return [...town].sort((a, b) => a.id.localeCompare(b.id))[0].id;
    }
    if (Math.random() < 0.07) return null; // occasional abstain
    const focus = this.publicVoteFocus(game, others);
    if (focus) return focus.id;
    return others[Math.floor(Math.random() * others.length)].id;
  }

  /** Most-voted living player from the last public vote tally, if any. */
  publicVoteFocus(game, candidates) {
    const lastVote = [...(game.log || [])]
      .reverse()
      .find((e) => e.type === EVENT_TYPES.VOTE_RESULT);
    if (!lastVote?.totals) return null;
    const ranked = candidates
      .filter((p) => (lastVote.totals[p.id] || 0) > 0)
      .sort(
        (a, b) =>
          (lastVote.totals[b.id] || 0) - (lastVote.totals[a.id] || 0) ||
          a.id.localeCompare(b.id)
      );
    return ranked[0] || null;
  }

  shouldAutoAdvanceBotPhase(game) {
    const phase = game.phase;
    if (phase === PHASES.ROLE_REVEAL) {
      return game.players.every((p) => p.isBot || !!game.roleConfirmations?.[p.id]);
    }
    if (phase === PHASES.NIGHT_MAFIA) {
      const humans = game.players.filter((p) => !p.isBot && p.alive && p.roleId === ROLE_IDS.MAFIA);
      if (humans.length > 0) return false;
      const aliveMafia = game.players.filter((p) => p.alive && p.roleId === ROLE_IDS.MAFIA);
      return aliveMafia.every((m) => {
        const k = (game.night.kills || []).find((x) => x.mafiaId === m.id);
        return k && (k.locked || k.targetId);
      });
    }
    if (phase === PHASES.NIGHT_DOCTOR) {
      const humanDoc = game.players.find((p) => !p.isBot && p.alive && p.roleId === ROLE_IDS.DOCTOR);
      if (humanDoc) return false;
      const docAlive = game.players.some((p) => p.alive && p.roleId === ROLE_IDS.DOCTOR);
      if (!docAlive) return true;
      const save = game.night?.save;
      return !!(save && save.doctorId);
    }
    if (phase === PHASES.VOTE) {
      const humanVoters = game.players.filter((p) => !p.isBot && p.alive);
      if (humanVoters.length > 0) return false;
      const living = game.players.filter((p) => p.alive);
      return living.length > 0 && living.every((p) => Object.prototype.hasOwnProperty.call(game.votes || {}, p.id));
    }
    return false;
  }

  contextForSocket(socket, ack) {
    const binding = this.socketIndex.get(socket.id);
    if (!binding) {
      nack(ack, { code: "NOT_IN_ROOM", message: "Not in a room." });
      return null;
    }
    const room = this.rooms.get(binding.code);
    if (!room) {
      nack(ack, { code: "ROOM_NOT_FOUND", message: "Room not found." });
      return null;
    }
    const player = room.game.players.find((p) => p.id === binding.playerId);
    if (!player) {
      nack(ack, { code: "UNKNOWN_PLAYER", message: "Player not found." });
      return null;
    }
    return { room, playerId: binding.playerId, player };
  }

  bindSocket(socket, code, playerId) {
    this.socketIndex.set(socket.id, { code, playerId });
  }

  reassignCreator(room) {
    // Never transfer original creator ownership away (so refresh can reclaim).
    if (room.ownerId) return;
    const next = room.game.players.find((p) => p.connected && !p.isBot && p.id !== room.creatorId);
    if (next) {
      room.creatorId = next.id;
      room.game.creatorId = next.id;
    }
  }

  roomConnectedCount(room) {
    let n = 0;
    for (const p of room.game.players) if (p.connected || p.isBot) n++; // bots count as present
    // but for "empty room" cleanup we should care about human sockets
    let humans = 0;
    for (const p of room.game.players) if (p.connected && !p.isBot) humans++;
    return humans;
  }

  generateCode() {
    for (let i = 0; i < 50; i++) {
      let code = "";
      for (let j = 0; j < 4; j++) code += ROOM_CODE_CHARS[randomBytes(1)[0] % ROOM_CODE_CHARS.length];
      if (!this.rooms.has(code)) return code;
    }
    return randomUUID().slice(0, 6).toUpperCase();
  }

  cleanup() {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      const idleMs = now - (room.lastActivityAt || now);
      const emptyMs = room.emptySince ? now - room.emptySince : null;
      if ((emptyMs !== null && emptyMs > 30 * 60 * 1000) || idleMs > 30 * 60 * 1000) {
        this.timers.clear(code);
        this.clearNarration(room);
        if (room.botTimer) clearTimeout(room.botTimer);
        this.rooms.delete(code);
        for (const [sid, binding] of this.socketIndex) {
          if (binding.code === code) this.socketIndex.delete(sid);
        }
        for (const [sid, watchedCode] of this.watcherIndex) {
          if (watchedCode === code) this.watcherIndex.delete(sid);
        }
        this.store.scheduleSave(this.rooms);
      }
    }
  }
}

function makePlayer(name, profile) {
  if (typeof name !== "string" || name.trim().length === 0) {
    return { ok: false, error: { code: "INVALID_NAME", message: "A display name is required." } };
  }
  const id = randomUUID();
  return {
    ok: true,
    player: { id, name: name.trim(), ...sanitizeProfile(profile, name.trim()) },
    token: randomBytes(24).toString("hex"),
  };
}

function normalizeCode(code) {
  return typeof code === "string" ? code.trim().toUpperCase() : "";
}

export function narratorCuesForTransition(prevPhase, phase) {
  if (prevPhase === phase) return [];
  const cues = [];
  if (phase === PHASES.NIGHT_MAFIA) {
    cues.push("night_start", "mafia_wake");
  } else if (prevPhase === PHASES.NIGHT_MAFIA && phase === PHASES.NIGHT_DOCTOR) {
    cues.push("mafia_sleep", "doctor_wake");
  } else if (prevPhase === PHASES.NIGHT_MAFIA && (phase === PHASES.DAWN || phase === PHASES.GAME_OVER)) {
    // Doctor was skipped because Doctor is dead
    cues.push("mafia_sleep", "dawn");
  } else if (prevPhase === PHASES.NIGHT_DOCTOR && (phase === PHASES.DAWN || phase === PHASES.GAME_OVER)) {
    cues.push("doctor_sleep", "dawn");
  } else if (phase === PHASES.DAWN) {
    cues.push("dawn");
  } else if (phase === PHASES.VOTE && prevPhase === PHASES.DISCUSSION) {
    cues.push("vote_start");
  }
  return cues;
}

function ackOk(ack, payload) {
  if (typeof ack === "function") ack({ ok: true, ...payload });
  return { ok: true, ...payload };
}

function nack(ack, error) {
  if (typeof ack === "function") ack({ ok: false, error });
  return { ok: false, error };
}


