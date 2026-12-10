import { randomBytes, randomUUID } from "node:crypto";
import { EVENT_TYPES, PHASES, SERVER_EVENTS } from "../shared/events.js";
import { applyAction, ACTIONS, startGame, createGame as _createGame } from "./engine/game.js";
import { addPlayer as engineAddPlayer, isValidEdition, getMinPlayers, getMaxPlayers, normalizeName } from "./engine/setup.js";
import { areBotsEnabled, getPlayerLimits, isDevMode } from "./config/gameConfig.js";
import { getLanIps } from "./config/network.js";
import { ROLE_IDS } from "./engine/roles.js";
import { buildRoleCounts } from "../shared/rules.js";
import { projectView } from "./views.js";
import { TimerService } from "./timers.js";
import { applyGameToStandings, emptyStandings } from "./standings.js";
import { estimateNarrationMs } from "../shared/narration.js";

const ROOM_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no look-alikes
const CHAT_MAX_LENGTH = 200;
const CHAT_MAX_MESSAGES = 120;
const CHAT_WINDOW_MS = 2000;
const CHAT_MAX_PER_WINDOW = 4;

// If the room creator's phone drops off (screen lock, Wi-Fi hiccup), give them
// this long to reconnect before handing host controls to another human.
export const CREATOR_FALLBACK_MS = 30_000;

export class RoomManager {
  constructor({ io, logger = console } = {}) {
    this.io = io;
    this.logger = logger;
    this.rooms = new Map(); // code -> room
    this.socketIndex = new Map(); // socketId -> { code, playerId }
    this.timers = new TimerService({ onTimeout: (code, phase) => this.onTimeout(code, phase) });
    this.cleanupInterval = setInterval(() => this.cleanup(), 60_000);
    if (typeof this.cleanupInterval.unref === "function") this.cleanupInterval.unref();
  }

  stop() {
    clearInterval(this.cleanupInterval);
    this.timers.clearAll();
    for (const room of this.rooms.values()) {
      if (room.botTimer) clearTimeout(room.botTimer);
      this.clearCreatorFallback(room);
      this.clearNarration(room);
    }
  }

  roomMeta() {
    const limits = getPlayerLimits();
    return {
      devMode: isDevMode(),
      botsEnabled: areBotsEnabled(),
      minPlayers: limits.min,
      maxPlayers: limits.max,
      lanIps: getLanIps(),
    };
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
      }),
      narrationEndsAt: room.narration ? room.narration.endsAt : null,
      meta: this.roomMeta(),
    };
  }

  createRoom(socket, payload = {}, ack) {
    try {
      this.detachExistingBinding(socket);
      const name = payload.name;
      const code = this.generateCode();
      const edition = payload.edition || "simple";
      const base = _createGame({ code, edition, settings: payload.settings || {} });
      if (!base.ok) return nack(ack, base.error);

      const creator = makePlayer(name);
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
        creatorOfflineSince: null,
        creatorFallbackTimer: null,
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
      this.detachExistingBinding(socket);
      const room = this.rooms.get(normalizeCode(payload.code));
      if (!room) return nack(ack, { code: "ROOM_NOT_FOUND", message: "Room not found." });
      const player = makePlayer(payload.name);
      if (!player.ok) return nack(ack, player.error);

      // In the lobby a disconnected player keeps their seat so they can rejoin
      // with their saved token. If a brand-new device joins under the same
      // name (new phone, cleared storage), reuse that seat instead of failing
      // with DUPLICATE_NAME or filling the room with ghosts.
      if (room.game.phase === PHASES.LOBBY) {
        const wanted = normalizeName(player.player.name);
        const stale = room.game.players.find(
          (p) => !p.isBot && !p.connected && normalizeName(p.name) === wanted
        );
        if (stale) {
          room.game = {
            ...room.game,
            players: room.game.players.filter((p) => p.id !== stale.id),
          };
          room.tokens.delete(stale.id);
          const staleSocketId = room.sockets.get(stale.id);
          room.sockets.delete(stale.id);
          if (staleSocketId) {
            this.socketIndex.delete(staleSocketId);
            const staleSocket = this.io?.sockets?.sockets?.get(staleSocketId);
            if (staleSocket) staleSocket.leave?.(room.code);
          }
          if (room.creatorId === stale.id) {
            room.creatorId = null;
            room.creatorOfflineSince = null;
            this.clearCreatorFallback(room);
          }
        }
      }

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
      room.emptySince = null;
      room.lastActivityAt = Date.now();

      this.bindSocket(socket, room.code, player.player.id);
      socket.join(room.code);
      this.ensureCreatorFallback(room);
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
      if (room.creatorId === playerId) {
        room.creatorOfflineSince = null;
        this.clearCreatorFallback(room);
      }
      this.ensureCreatorFallback(room);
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

  handleDisconnect(socket) {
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
    // A temporary drop should not steal host controls from the creator. Give
    // them a grace period to reconnect instead of reassigning immediately.
    this.ensureCreatorFallback(room);
    if (this.roomConnectedCount(room) === 0) {
      room.emptySince = Date.now();
    }
    room.lastActivityAt = Date.now();
    this.emitState(room);
  }

  /** Explicitly leave a room (the "Leave" button). Never leaves a ghost player. */
  leaveRoom(socket, _payload = {}, ack) {
    const binding = this.socketIndex.get(socket.id);
    if (!binding) return ackOk(ack, { left: false });
    this.detachSocket(socket, binding);
    return ackOk(ack, { left: true });
  }

  /**
   * Remove this socket's old room membership. In the lobby the player is fully
   * removed (so the name can be reused); mid-game they are marked disconnected
   * and kept so the game can continue and they can rejoin with their token.
   */
  detachSocket(socket, binding) {
    this.socketIndex.delete(socket.id);
    socket.leave?.(binding.code);
    const room = this.rooms.get(binding.code);
    if (!room) return;

    const inLobby = room.game.phase === PHASES.LOBBY;
    if (inLobby) {
      room.game = {
        ...room.game,
        players: room.game.players.filter((p) => p.id !== binding.playerId),
      };
      room.tokens.delete(binding.playerId);
      room.bots?.delete(binding.playerId);
    } else {
      room.game = {
        ...room.game,
        players: room.game.players.map((p) =>
          p.id === binding.playerId ? { ...p, connected: false } : p
        ),
      };
    }
    room.sockets.delete(binding.playerId);

    if (room.creatorId === binding.playerId) {
      room.creatorOfflineSince = null;
      this.clearCreatorFallback(room);
      this.reassignCreator(room);
    }
    room.lastActivityAt = Date.now();

    // A lobby with only bots left is dead weight; drop it.
    if (inLobby && !room.game.players.some((p) => !p.isBot)) {
      this.deleteRoom(room.code);
      return;
    }
    this.emitState(room);
  }

  detachExistingBinding(socket) {
    const binding = this.socketIndex.get(socket.id);
    if (binding) this.detachSocket(socket, binding);
  }

  setSettings(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can change settings." });
    if (room.game.phase !== PHASES.LOBBY) return nack(ack, { code: "INVALID_PHASE", message: "Settings can only be changed in lobby." });

    const edition = payload.edition ?? room.game.edition;
    if (!isValidEdition(edition)) return nack(ack, { code: "INVALID_EDITION", message: "Invalid edition." });
    const nextSettings = { ...room.game.settings };
    if (payload.timers && typeof payload.timers === "object") {
      Object.assign(nextSettings, payload.timers);
    }
    for (const key of ["mafiaSecs", "doctorSecs", "discussionSecs", "voteSecs"]) {
      if (nextSettings[key] !== undefined) {
        const v = Number(nextSettings[key]);
        if (!Number.isFinite(v) || v <= 0 || v > 600) {
          return nack(ack, { code: "INVALID_SETTINGS", message: "Invalid timer: " + key });
        }
        nextSettings[key] = v;
      }
    }
    if (payload.mafiaCount !== undefined) {
      const raw = payload.mafiaCount;
      if (raw === null || raw === "" || raw === "auto" || Number(raw) === 0) {
        nextSettings.mafiaCount = 0;
      } else {
        const count = Number(raw);
        if (!Number.isInteger(count) || count < 1 || count > getMaxPlayers()) {
          return nack(ack, { code: "INVALID_SETTINGS", message: "Mafia count must be between 1 and " + getMaxPlayers() + ", or Auto." });
        }
        nextSettings.mafiaCount = count;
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
    // Idempotent actions (e.g. confirming an already-confirmed role) return the
    // same state. Ack them without rebroadcasting state or rescheduling timers.
    if (result.value === room.game) {
      return ackOk(ack, { view: { ...projectView(room.game, playerId), meta: this.roomMeta() } });
    }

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
      if (room.game.phase !== PHASES.DISCUSSION) {
        return nack(ack, { code: "INVALID_PHASE", message: "Living players can chat during discussion." });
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
    this.commitGame(room, {
      ...room.game,
      phase: PHASES.LOBBY,
      round: 0,
      players: room.game.players.map((p) => ({ ...p, alive: true, roleId: null })),
      night: { kills: [], save: null },
      lastSaveTargetId: null,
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

  // --- Bots and dev tools ---

  devAddBot(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (!areBotsEnabled()) return nack(ack, { code: "BOTS_DISABLED", message: "Bots are disabled on this server." });
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can add bots." });
    if (room.game.phase !== PHASES.LOBBY) return nack(ack, { code: "INVALID_PHASE", message: "Bots can only be added in lobby." });
    const result = this.addBotToRoom(room, payload?.name);
    if (!result.ok) return nack(ack, result.error);
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { playerId: result.playerId, meta: this.roomMeta() });
  }

  devRemoveBot(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (!areBotsEnabled()) return nack(ack, { code: "BOTS_DISABLED", message: "Bots are disabled on this server." });
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can remove bots." });
    if (room.game.phase !== PHASES.LOBBY) return nack(ack, { code: "INVALID_PHASE", message: "Bots can only be removed in lobby." });
    const bot = [...room.game.players].reverse().find((p) => p.isBot);
    if (!bot) return nack(ack, { code: "NO_BOT", message: "No bot to remove." });
    room.game = { ...room.game, players: room.game.players.filter((p) => p.id !== bot.id) };
    room.bots?.delete(bot.id);
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { meta: this.roomMeta() });
  }

  devFillBots(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (!areBotsEnabled()) return nack(ack, { code: "BOTS_DISABLED", message: "Bots are disabled on this server." });
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can add bots." });
    if (room.game.phase !== PHASES.LOBBY) return nack(ack, { code: "INVALID_PHASE", message: "Bots can only be added in lobby." });
    const target = Math.min(getMaxPlayers(), Math.max(getMinPlayers(), Number(payload?.count) || getMinPlayers()));
    while (room.game.players.length < target) {
      const result = this.addBotToRoom(room);
      if (!result.ok) return nack(ack, result.error);
    }
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { meta: this.roomMeta() });
  }

  /**
   * Add a server-driven player and keep its metadata on the player object.
   * The pure engine only persists game fields, so isBot/connected must be
   * attached here; the rest of the server keys bot behavior off `isBot`.
   */
  addBotToRoom(room, requestedName) {
    const used = new Set(room.game.players.map((p) => (p.name || "").trim().toLowerCase()));
    let name = typeof requestedName === "string" && requestedName.trim()
      ? requestedName.trim().slice(0, 24)
      : "";
    if (name && used.has(name.toLowerCase())) name = "";
    if (!name || used.has(name.toLowerCase())) name = this.nextBotName(room.game);
    const botId = randomUUID();
    const result = engineAddPlayer(room.game, { id: botId, name });
    if (!result.ok) return result;
    room.game = {
      ...result.value,
      players: result.value.players.map((p) =>
        p.id === botId ? { ...p, isBot: true, connected: true } : p
      ),
    };
    room.bots = room.bots || new Set();
    room.bots.add(botId);
    return { ok: true, playerId: botId };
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
    const expected = buildRoleCounts(game.edition, n, game.settings?.mafiaCount);
    if (
      counts.mafia !== expected.mafia ||
      counts.doctor !== expected.doctor ||
      counts.grandma !== expected.grandma ||
      counts.civilian !== expected.civilian
    ) {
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
      case ACTIONS.NIGHT_SAVE_LOCK:
        return { type: ACTIONS.NIGHT_SAVE_LOCK, playerId };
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
    // Only start a fresh timer when the phase actually changes. Actions inside
    // a phase (mafia target changes, doctor save, votes) must not reset the
    // countdown, otherwise the phase can appear stuck forever.
    const phaseChanged = prevPhase !== room.game.phase;
    if (phaseChanged && room.game.phase === PHASES.GAME_OVER) {
      room.standings = applyGameToStandings(room.standings, room.game);
    }
    if (phaseChanged) {
      this.beginNarration(room, narratorCuesForTransition(prevPhase, room.game.phase));
    }
    if (phaseChanged || !room.game.phaseEndsAt) {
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
    const report = buildNarrationReport(room.game, prevPhase);
    if (report) {
      for (const text of report.texts) {
        this.io?.to(room.code).emit(SERVER_EVENTS.NARRATOR_CUE, {
          cue: report.cue,
          text,
          fallbackCue: report.fallbackCue,
          preferText: true,
          round: room.game.round,
          phase: room.game.phase,
        });
      }
    }
  }

  scheduleBotActions(room) {
    if (!areBotsEnabled()) return;
    if (room.botTimer) { clearTimeout(room.botTimer); room.botTimer = null; }
    if (room.paused || room.narration) return;
    if (room.game.phase === PHASES.GAME_OVER || room.game.phase === PHASES.LOBBY) return;
    if (!room.game.players.some((p) => p.isBot)) return;
    const delay = this.botActionDelayMs(room.game.phase);
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      this.runBotActions(room.code);
    }, delay);
    if (typeof room.botTimer.unref === "function") room.botTimer.unref();
  }

  botActionDelayMs(phase) {
    switch (phase) {
      case PHASES.ROLE_REVEAL: return 1500;
      case PHASES.NIGHT_MAFIA: return 8000;
      case PHASES.NIGHT_DOCTOR: return 6000;
      case PHASES.VOTE: return 5000;
      default: return 2000;
    }
  }

  runBotActions(roomCode) {
    const room = this.rooms.get(roomCode);
    if (!room || room.paused) return;
    const botIds = room.game.players.filter((p) => p.isBot).map((p) => p.id);
    if (botIds.length === 0) return;

    const prevPhase = room.game.phase;
    let changed = false;
    for (const botId of botIds) {
      const player = room.game.players.find((p) => p.id === botId);
      if (!player) continue;
      const actions = this.legalBotActions(room.game, player);
      if (actions.length === 0) continue;
      const action = actions[Math.floor(Math.random() * actions.length)];
      const result = applyAction(room.game, action);
      if (result.ok) {
        this.commitGame(room, result.value);
        changed = true;
      }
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

  legalBotActions(game, player) {
    const actions = [];
    const phase = game.phase;
    if (phase === PHASES.ROLE_REVEAL) {
      if (!game.roleConfirmations?.[player.id]) {
        actions.push({ type: ACTIONS.CONFIRM_ROLE, playerId: player.id });
      }
      return actions;
    }
    if (!player.alive) return actions;

    if (phase === PHASES.NIGHT_MAFIA && player.roleId === ROLE_IDS.MAFIA) {
      const kill = (game.night.kills || []).find((k) => k.mafiaId === player.id);
      if (!kill || kill.locked || kill.targetId) return actions; // wait for timer/human lock
      const targets = game.players.filter((p) => p.alive && p.id !== player.id && p.roleId !== ROLE_IDS.MAFIA);
      for (const t of targets) actions.push({ type: ACTIONS.NIGHT_SELECT, playerId: player.id, targetId: t.id });
      return actions;
    }

    if (phase === PHASES.NIGHT_DOCTOR && player.roleId === ROLE_IDS.DOCTOR) {
      const current = game.night.save;
      if (current && current.doctorId === player.id) {
        actions.push({ type: ACTIONS.NIGHT_SAVE_LOCK, playerId: player.id });
        return actions;
      }
      const lastSavedId = game.lastSaveTargetId || null;
      const targets = game.players.filter((p) => p.alive && p.id !== lastSavedId);
      // can save (including self unless that target was saved last night); also
      // allow finishing without a save
      for (const t of targets) actions.push({ type: ACTIONS.NIGHT_SAVE, playerId: player.id, targetId: t.id });
      actions.push({ type: ACTIONS.NIGHT_SAVE_LOCK, playerId: player.id });
      return actions;
    }

    if (phase === PHASES.VOTE) {
      if (Object.prototype.hasOwnProperty.call(game.votes || {}, player.id)) return actions;
      actions.push({ type: ACTIONS.VOTE_CAST, playerId: player.id, targetId: null }); // abstain
      for (const t of game.players.filter((p) => p.alive && p.id !== player.id)) {
        actions.push({ type: ACTIONS.VOTE_CAST, playerId: player.id, targetId: t.id });
      }
      return actions;
    }

    return actions;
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
    // One socket belongs to one room only. If it was already bound somewhere
    // else, detach cleanly so the old room does not keep a ghost player.
    const existing = this.socketIndex.get(socket.id);
    if (existing && (existing.code !== code || existing.playerId !== playerId)) {
      this.detachSocket(socket, existing);
    }
    this.socketIndex.set(socket.id, { code, playerId });
  }

  reassignCreator(room) {
    // Bots must never hold host controls. Prefer a connected human; if nobody
    // is connected, keep the original creator so they can rejoin as host.
    const next = room.game.players.find((p) => p.connected && !p.isBot && p.id !== room.creatorId);
    if (next) {
      room.creatorId = next.id;
      room.game.creatorId = next.id;
      room.creatorOfflineSince = null;
      this.clearCreatorFallback(room);
    }
  }

  ensureCreatorFallback(room) {
    this.clearCreatorFallback(room);
    const creator = room.game.players.find((p) => p.id === room.creatorId);
    if (!creator || creator.connected) {
      room.creatorOfflineSince = null;
      return;
    }
    if (!room.creatorOfflineSince) room.creatorOfflineSince = Date.now();
    const remaining = Math.max(0, CREATOR_FALLBACK_MS - (Date.now() - room.creatorOfflineSince));
    room.creatorFallbackTimer = setTimeout(() => {
      room.creatorFallbackTimer = null;
      const current = room.game.players.find((p) => p.id === room.creatorId);
      if (current && current.connected) return;
      this.reassignCreator(room);
      this.emitState(room);
    }, remaining);
    if (typeof room.creatorFallbackTimer.unref === "function") room.creatorFallbackTimer.unref();
  }

  clearCreatorFallback(room) {
    if (room.creatorFallbackTimer) {
      clearTimeout(room.creatorFallbackTimer);
      room.creatorFallbackTimer = null;
    }
  }

  roomConnectedCount(room) {
    let humans = 0;
    for (const p of room.game.players) if (p.connected && !p.isBot) humans++;
    return humans;
  }

  deleteRoom(code) {
    const room = this.rooms.get(code);
    if (!room) return;
    this.timers.clear(code);
    if (room.botTimer) clearTimeout(room.botTimer);
    this.clearCreatorFallback(room);
    this.clearNarration(room);
    this.rooms.delete(code);
    for (const [sid, binding] of this.socketIndex) {
      if (binding.code === code) this.socketIndex.delete(sid);
    }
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
      // Keep rooms while humans are connected (even if a long pause is active).
      if (this.roomConnectedCount(room) > 0) continue;
      if ((emptyMs !== null && emptyMs > 30 * 60 * 1000) || idleMs > 30 * 60 * 1000) {
        this.deleteRoom(code);
      }
    }
  }
}

function makePlayer(name) {
  if (typeof name !== "string" || name.trim().length === 0) {
    return { ok: false, error: { code: "INVALID_NAME", message: "A display name is required." } };
  }
  return {
    ok: true,
    player: { id: randomUUID(), name: name.trim() },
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

const NIGHT_EVENT_TYPES = new Set([
  EVENT_TYPES.ELIMINATED,
  EVENT_TYPES.ATTACKED_BUT_SAVED,
  EVENT_TYPES.MAFIA_REMOVED,
  EVENT_TYPES.NOBODY_DIED,
]);

/**
 * Build the spoken report for the phase that just ended. Keep this separate
 * from the socket layer so it can be unit tested with plain game objects.
 */
export function buildNarrationReport(game, prevPhase) {
  if (!game) return null;
  const enteringDawn =
    (game.phase === PHASES.DAWN || game.phase === PHASES.GAME_OVER) &&
    (prevPhase === PHASES.NIGHT_MAFIA || prevPhase === PHASES.NIGHT_DOCTOR);
  if (enteringDawn) return buildNightReport(game);

  const enteringVoteResult =
    (game.phase === PHASES.VOTE_RESULT || game.phase === PHASES.GAME_OVER) && prevPhase === PHASES.VOTE;
  if (enteringVoteResult) return buildVoteReport(game);

  return null;
}

function buildNightReport(game) {
  const names = playerNames(game);
  const events = (game.log || []).filter((e) => e.round === game.round && NIGHT_EVENT_TYPES.has(e.type));
  const removed = uniqueNames(events.filter((e) => e.type === EVENT_TYPES.MAFIA_REMOVED).map((e) => names.get(e.playerId)));
  const saved = uniqueNames(events.filter((e) => e.type === EVENT_TYPES.ATTACKED_BUT_SAVED).map((e) => names.get(e.playerId)));
  const killed = uniqueNames(
    events
      .filter((e) => e.type === EVENT_TYPES.ELIMINATED && e.cause !== "VOTE")
      .map((e) => names.get(e.playerId))
  );
  // The grandma trap discards the kill, so there is no "saved" event. Look at
  // the night's targets to name the Grandma who survived the attack.
  const grandmaTargets = uniqueNames(
    (game.night?.kills || [])
      .map((k) => (game.players || []).find((p) => p.id === k.targetId))
      .filter((p) => p && p.roleId === ROLE_IDS.GRANDMA)
      .map((p) => p.name)
  );

  const sentences = [];
  if (removed.length > 0) {
    const targetLabel =
      grandmaTargets.length > 0 ? `attacking Grandma ${joinNames(grandmaTargets)}` : "attacking Grandma";
    sentences.push(
      removed.length === 1
        ? `The mafia ${removed[0]} was caught ${targetLabel} and was removed from the game.`
        : `The mafia members ${joinNames(removed)} were caught ${targetLabel} and were removed from the game.`
    );
    if (grandmaTargets.length > 0) {
      sentences.push(`${joinNames(grandmaTargets)} ${grandmaTargets.length === 1 ? "lives" : "live"} because Grandma caught the mafia.`);
    }
  }
  if (saved.length > 0) {
    for (const name of saved) {
      sentences.push(`The mafia attacked ${name}. The doctor saved ${name}, so ${name} lives.`);
    }
  }
  if (killed.length > 0) {
    sentences.push(
      killed.length === 1
        ? `The mafia attacked ${killed[0]}, and ${killed[0]} was eliminated.`
        : `The mafia attacked ${joinNames(killed)}, and they were eliminated.`
    );
  }
  if (sentences.length === 0) {
    sentences.push("Nobody died last night.");
  } else if (removed.length > 0 && saved.length === 0 && killed.length === 0) {
    sentences.push("Nobody else died last night.");
  }
  if (game.phase === PHASES.GAME_OVER) sentences.push(winSentence(game.winner));

  return {
    cue: "night_report",
    fallbackCue: reportFallback(game, killed.length > 0, saved.length > 0, removed.length > 0),
    texts: splitForSpeech(sentences.join(" ")),
  };
}

function buildVoteReport(game) {
  const result = [...(game.log || [])]
    .reverse()
    .find((e) => e.type === EVENT_TYPES.VOTE_RESULT && e.round === game.round);
  if (!result) return null;

  const name = result.eliminatedId ? playerNames(game).get(result.eliminatedId) : null;
  const player = result.eliminatedId ? (game.players || []).find((p) => p.id === result.eliminatedId) : null;
  const sentences = [];
  if (name) {
    sentences.push(`The town voted out ${name}. ${name} was ${roleLabel(player?.roleId)}.`);
  } else {
    sentences.push("Nobody was eliminated by the vote.");
  }
  if (game.phase === PHASES.GAME_OVER) sentences.push(winSentence(game.winner));

  return {
    cue: "vote_report",
    fallbackCue: name ? "vote_report_eliminated" : "vote_report_no_elimination",
    texts: splitForSpeech(sentences.join(" ")),
  };
}

function reportFallback(game, hasKill, hasSave, hasRemoved) {
  if (game.phase === PHASES.GAME_OVER) {
    return game.winner === "TOWN" ? "game_over_town" : "game_over_mafia";
  }
  if (hasKill) return "night_report_killed";
  if (hasSave) return "night_report_saved";
  if (hasRemoved) return "night_report_mafia_caught";
  return "night_report_nobody";
}

function winSentence(winner) {
  return winner === "TOWN"
    ? "All the mafia have been caught. Town wins."
    : "The mafia has eliminated the whole town. Mafia wins.";
}

function playerNames(game) {
  return new Map((game.players || []).map((p) => [p.id, p.name]));
}

function uniqueNames(values) {
  return [...new Set(values.filter(Boolean))];
}

function joinNames(names) {
  if (names.length <= 1) return names[0] || "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function roleLabel(roleId) {
  switch (roleId) {
    case ROLE_IDS.MAFIA:
      return "Mafia";
    case ROLE_IDS.DOCTOR:
      return "the Doctor";
    case ROLE_IDS.GRANDMA:
      return "Grandma";
    case ROLE_IDS.CIVILIAN:
      return "a Civilian";
    default:
      return "a player";
  }
}

/** Split long announcements so each TTS request stays comfortably small. */
export function splitForSpeech(text, maxLength = 190) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [clean];
  const chunks = [];
  let current = "";
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (!sentence) continue;
    let candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length <= maxLength) {
      current = candidate;
      continue;
    }
    if (current) chunks.push(current);
    if (sentence.length <= maxLength) {
      current = sentence;
      continue;
    }
    // Very long sentence (many names): split on commas as a last resort.
    const pieces = sentence.split(/,\s*/);
    current = "";
    for (const piece of pieces) {
      const next = current ? `${current}, ${piece}` : piece;
      if (next.length <= maxLength) current = next;
      else {
        if (current) chunks.push(current);
        current = piece;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function ackOk(ack, payload) {
  if (typeof ack === "function") ack({ ok: true, ...payload });
  return { ok: true, ...payload };
}

function nack(ack, error) {
  if (typeof ack === "function") ack({ ok: false, error });
  return { ok: false, error };
}


