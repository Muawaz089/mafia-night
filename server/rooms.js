import { randomBytes, randomUUID } from "node:crypto";
import { PHASES, SERVER_EVENTS } from "../shared/events.js";
import { applyAction, ACTIONS, startGame, createGame as _createGame } from "./engine/game.js";
import { addPlayer as engineAddPlayer, isValidEdition, getMinPlayers, getMaxPlayers } from "./engine/setup.js";
import { getPlayerLimits, isDevMode } from "./config/gameConfig.js";
import { getLanIps } from "./config/network.js";
import { ROLE_IDS } from "./engine/roles.js";
import { projectView } from "./views.js";
import { TimerService } from "./timers.js";

const ROOM_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no look-alikes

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
    }
  }

  roomMeta() {
    const limits = getPlayerLimits();
    return { devMode: isDevMode(), minPlayers: limits.min, maxPlayers: limits.max, lanIps: getLanIps() };
  }

  commitGame(room, nextGame) {
    room.game = { ...nextGame, creatorId: room.creatorId, paused: !!room.paused };
  }

  viewFor(room, playerId) {
    return { ...projectView(room.game, playerId), meta: this.roomMeta() };
  }

  createRoom(socket, payload = {}, ack) {
    try {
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
        tokens: new Map([[creator.player.id, creator.token]]),
        sockets: new Map([[creator.player.id, socket.id]]),
        paused: false,
        pausedRemainingMs: null,
        emptySince: null,
        lastActivityAt: Date.now(),
        devRolePlan: null,
        bots: new Set(),
        botTimer: null,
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
      const player = makePlayer(payload.name);
      if (!player.ok) return nack(ack, player.error);
      const result = engineAddPlayer(room.game, player.player);
      if (!result.ok) return nack(ack, result.error);

      room.game = result.value;
      room.game.players = room.game.players.map((p) =>
        p.id === player.player.id ? { ...p, connected: true } : p
      );
      room.creatorId = room.creatorId || player.player.id;
      room.game.creatorId = room.creatorId;
      room.tokens.set(player.player.id, player.token);
      room.sockets.set(player.player.id, socket.id);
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
    return ackOk(ack, { view: { ...projectView(room.game, playerId), meta: this.roomMeta() } });
  }

  submitAction(socket, actionType, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (room.paused) return nack(ack, { code: "PAUSED", message: "Game is paused." });
    const action = this.actionFromPayload(actionType, playerId, payload);
    if (!action) return nack(ack, { code: "INVALID_ACTION", message: "Invalid action payload." });
    const prevPhase = room.game.phase;
    const result = applyAction(room.game, action);
    if (!result.ok) return nack(ack, result.error);

    this.commitGame(room, result.value);
    room.lastActivityAt = Date.now();
    this.afterPhaseChange(room, prevPhase);
    return ackOk(ack, { view: { ...projectView(room.game, playerId), meta: this.roomMeta() } });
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
    room.paused = false;
    room.pausedRemainingMs = null;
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

  // --- Dev tools (dev mode only) ---

  devAddBot(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (!isDevMode()) return nack(ack, { code: "DEV_ONLY", message: "Dev tools are disabled." });
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can use dev tools." });
    if (room.game.phase !== PHASES.LOBBY) return nack(ack, { code: "INVALID_PHASE", message: "Bots can only be added in lobby." });
    const idx = room.game.players.filter((p) => p.isBot).length + 1;
    const name = (typeof payload?.name === "string" && payload.name.trim()) ? payload.name.trim().slice(0, 24) : ("Bot " + idx);
    const bot = { id: randomUUID(), name, roleId: null, alive: true, connected: true, isBot: true };
    const result = engineAddPlayer(room.game, bot);
    if (!result.ok) return nack(ack, result.error);
    room.game = result.value;
    room.bots = room.bots || new Set();
    room.bots.add(bot.id);
    room.lastActivityAt = Date.now();
    this.emitState(room);
    return ackOk(ack, { playerId: bot.id, meta: this.roomMeta() });
  }

  devRemoveBot(socket, payload = {}, ack) {
    const ctx = this.contextForSocket(socket, ack);
    if (!ctx) return;
    const { room, playerId } = ctx;
    if (!isDevMode()) return nack(ack, { code: "DEV_ONLY", message: "Dev tools are disabled." });
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can use dev tools." });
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
    if (!isDevMode()) return nack(ack, { code: "DEV_ONLY", message: "Dev tools are disabled." });
    if (room.creatorId !== playerId) return nack(ack, { code: "NOT_CREATOR", message: "Only the room creator can use dev tools." });
    if (room.game.phase !== PHASES.LOBBY) return nack(ack, { code: "INVALID_PHASE", message: "Bots can only be added in lobby." });
    const target = Math.min(getMaxPlayers(), Math.max(getMinPlayers(), Number(payload?.count) || getMinPlayers()));
    while (room.game.players.length < target) {
      const idx = room.game.players.filter((p) => p.isBot).length + 1;
      const bot = { id: randomUUID(), name: "Bot " + idx, roleId: null, alive: true, connected: true, isBot: true };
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
    const expectedMafia = n <= 6 ? 1 : 2;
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
    this.schedulePhase(room);
    this.emitState(room);
    this.maybeEmitNarration(room, prevPhase);
    this.scheduleBotActions(room);
  }

  schedulePhase(room) {
    this.timers.clear(room.code);
    if (room.paused) {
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

  maybeEmitNarration(room, prevPhase = null) {
    if (prevPhase === room.game.phase) return;
    const cues = narratorCuesForTransition(prevPhase, room.game.phase);
    for (const cue of cues) {
      this.io?.to(room.code).emit(SERVER_EVENTS.NARRATOR_CUE, { cue, round: room.game.round, phase: room.game.phase });
    }
  }

  scheduleBotActions(room) {
    if (!isDevMode()) return;
    if (room.botTimer) { clearTimeout(room.botTimer); room.botTimer = null; }
    if (room.paused) return;
    if (room.game.phase === PHASES.GAME_OVER || room.game.phase === PHASES.LOBBY) return;
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      this.runBotActions(room.code);
    }, 50);
    if (typeof room.botTimer.unref === "function") room.botTimer.unref();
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
      // pick a random legal action
      const action = actions[Math.floor(Math.random() * actions.length)];
      const result = applyAction(room.game, action);
      if (result.ok) {
        this.commitGame(room, result.value);
        changed = true;
      }
    }

    if (changed) {
      room.lastActivityAt = Date.now();
      this.afterPhaseChange(room, prevPhase);
    }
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
      if (!kill) return actions;
      if (!kill.locked) {
        const targets = game.players.filter((p) => p.alive && p.id !== player.id && p.roleId !== ROLE_IDS.MAFIA);
        if (!kill.targetId && targets.length > 0) {
          for (const t of targets) actions.push({ type: ACTIONS.NIGHT_SELECT, playerId: player.id, targetId: t.id });
        } else if (kill.targetId) {
          actions.push({ type: ACTIONS.NIGHT_LOCK, playerId: player.id });
          // also allow changing target
          for (const t of targets) if (t.id !== kill.targetId) actions.push({ type: ACTIONS.NIGHT_SELECT, playerId: player.id, targetId: t.id });
        }
      }
      return actions;
    }

    if (phase === PHASES.NIGHT_DOCTOR && player.roleId === ROLE_IDS.DOCTOR) {
      const targets = game.players.filter((p) => p.alive);
      // can save (including self); allow no-op by not forcing
      for (const t of targets) actions.push({ type: ACTIONS.NIGHT_SAVE, playerId: player.id, targetId: t.id });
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
    this.socketIndex.set(socket.id, { code, playerId });
  }

  reassignCreator(room) {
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
        if (room.botTimer) clearTimeout(room.botTimer);
        this.rooms.delete(code);
        for (const [sid, binding] of this.socketIndex) {
          if (binding.code === code) this.socketIndex.delete(sid);
        }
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

function ackOk(ack, payload) {
  if (typeof ack === "function") ack({ ok: true, ...payload });
  return { ok: true, ...payload };
}

function nack(ack, error) {
  if (typeof ack === "function") ack({ ok: false, error });
  return { ok: false, error };
}


