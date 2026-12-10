import { io } from "socket.io-client";
import { CLIENT_EVENTS, SERVER_EVENTS, PHASES } from "../../shared/events.js";
import { ROLE_IDS } from "../../server/engine/roles.js";

export class BotClient {
  constructor({ url, name, logger = null, autoPlay = true, autoAckNarration = true, autoReady = true }) {
    this.url = url;
    this.name = name;
    this.logger = logger;
    this.socket = null;
    this.playerId = null;
    this.rejoinToken = null;
    this.code = null;
    this.views = [];
    this.errors = [];
    this.cues = [];
    this.latestView = null;
    this._connected = false;
    this.autoPlay = autoPlay;
    this.autoAckNarration = autoAckNarration;
    this.autoReady = autoReady;
  }

  async connect() {
    this.socket = io(this.url, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: true,
    });
    this.socket.on(SERVER_EVENTS.STATE_UPDATE, (view) => {
      this.latestView = view;
      this.views.push(structuredClone(view));
      this._maybeAct(view).catch((e) => {
        this.errors.push({ type: "ACT_ERROR", message: e?.message || String(e) });
      });
    });
    this.socket.on(SERVER_EVENTS.NARRATOR_CUE, (payload) => {
      this.cues.push(payload?.cue);
      // Simulate a muted host device: acknowledge immediately so tests do not wait
      // for the server's narration fallback timer.
      if (this.autoAckNarration && this.latestView?.creatorId === this.playerId) {
        this.emitAck(CLIENT_EVENTS.NARRATOR_DONE, {
          cue: payload?.cue,
          phase: payload?.phase,
        }).catch(() => {});
      }
    });
    this.socket.on(SERVER_EVENTS.ERROR, (err) => {
      this.errors.push(err);
    });
    await new Promise((resolve, reject) => {
      this.socket.once("connect", () => {
        this._connected = true;
        resolve();
      });
      this.socket.once("connect_error", reject);
    });
  }

  async disconnect() {
    if (!this.socket) return;
    if (!this._connected) return;
    await new Promise((resolve) => {
      this.socket.once("disconnect", () => resolve());
      this.socket.disconnect();
    });
    this._connected = false;
  }

  async createRoom({ edition = "simple", settings = {} } = {}) {
    const res = await this.emitAck(CLIENT_EVENTS.ROOM_CREATE, { name: this.name, edition, settings });
    this._applyJoinRes(res);
    await this._autoReady();
    return res;
  }

  async joinRoom(code) {
    const res = await this.emitAck(CLIENT_EVENTS.ROOM_JOIN, { code, name: this.name });
    this._applyJoinRes(res);
    await this._autoReady();
    return res;
  }

  async rejoin() {
    const res = await this.emitAck(CLIENT_EVENTS.ROOM_REJOIN, {
      code: this.code,
      playerId: this.playerId,
      rejoinToken: this.rejoinToken,
    });
    this._applyJoinRes(res);
    await this._autoReady();
    return res;
  }

  async setReady(ready = true) {
    return this.emitAck(CLIENT_EVENTS.ROOM_READY, { ready });
  }

  async _autoReady() {
    if (!this.autoReady) return;
    if (this.latestView?.phase !== PHASES.LOBBY) return;
    if (this.latestView?.me?.ready) return;
    await this.setReady(true).catch(() => {});
  }

  async startGame() {
    return this.emitAck(CLIENT_EVENTS.GAME_START, {});
  }

  async setSettings(payload) {
    return this.emitAck(CLIENT_EVENTS.ROOM_SETTINGS, payload);
  }

  async skip() {
    return this.emitAck(CLIENT_EVENTS.HOST_SKIP, {});
  }

  async sendChat(text) {
    return this.emitAck(CLIENT_EVENTS.CHAT_SEND, { text });
  }

  async pause() {
    return this.emitAck(CLIENT_EVENTS.HOST_PAUSE, {});
  }

  _applyJoinRes(res) {
    if (!res?.ok) return;
    this.code = res.code;
    this.playerId = res.playerId;
    this.rejoinToken = res.rejoinToken;
    if (res.view) {
      this.latestView = res.view;
      this.views.push(structuredClone(res.view));
    }
  }

  emitAck(event, payload) {
    return new Promise((resolve) => {
      this.socket.emit(event, payload, (res) => resolve(res));
    });
  }

  async _maybeAct(view) {
    if (!this.autoPlay) return;
    if (!view || !view.me) return;
    const me = view.me;
    const phase = view.phase;

    if (phase === PHASES.LOBBY) {
      if (this.autoReady && !me.ready) await this._autoReady();
      return;
    }

    if (phase === PHASES.ROLE_REVEAL) {
      // Confirm role (idempotent on server). Only send it when needed so a
      // state update cannot become a confirm → state → confirm loop.
      if (!me.roleConfirmed) await this.emitAck("role:confirm", {});
      return;
    }

    if (phase === PHASES.NIGHT_MAFIA && me.alive && me.roleId === ROLE_IDS.MAFIA && view.night?.canAct) {
      const my = view.night.mySelection;
      if (my?.locked) return;
      if (!my?.targetId) {
        const target = this._pickMafiaTarget(view);
        if (target) {
          await this.emitAck(CLIENT_EVENTS.NIGHT_SELECT, { targetId: target.id });
        }
      }
      // lock (even if no target, we can't lock without target; engine rejects, so only lock with target)
      const after = this.latestView;
      const myAfter = after?.night?.mySelection;
      if (after?.phase === PHASES.NIGHT_MAFIA && myAfter?.targetId && !myAfter?.locked) {
        await this.emitAck(CLIENT_EVENTS.NIGHT_LOCK, {});
      }
      return;
    }

    if (phase === PHASES.NIGHT_DOCTOR && me.alive && me.roleId === ROLE_IDS.DOCTOR && view.night?.canAct) {
      if (view.night.mySave?.targetId) {
        await this.emitAck(CLIENT_EVENTS.NIGHT_SAVE_LOCK, {});
        return;
      }
      const target = this._pickDoctorTarget(view);
      if (target) {
        await this.emitAck(CLIENT_EVENTS.NIGHT_SAVE, { targetId: target.id });
        const after = this.latestView;
        if (after?.phase === PHASES.NIGHT_DOCTOR && after.night?.mySave?.targetId) {
          await this.emitAck(CLIENT_EVENTS.NIGHT_SAVE_LOCK, {});
        }
      }
      return;
    }

    if (phase === PHASES.VOTE && me.alive && view.vote?.canVote && !view.vote?.hasVoted) {
      const target = this._pickVoteTarget(view);
      // sometimes abstain to exercise path
      if (!target) {
        await this.emitAck(CLIENT_EVENTS.VOTE_CAST, { targetId: null });
      } else {
        await this.emitAck(CLIENT_EVENTS.VOTE_CAST, { targetId: target.id });
      }
    }
  }

  _pickMafiaTarget(view) {
    const meId = view.me.id;
    // Join order (view.players) is stable; targeting the first living non-mafia
    // concentrates kills so games finish quickly in tests.
    return (
      view.players.find(
        (p) => p.alive && p.id !== meId && p.id !== view.night?.partner?.id
      ) || null
    );
  }

  _pickDoctorTarget(view) {
    // Never pick the target that was saved last night (server rule).
    const last = view.night?.lastSaveTargetId || null;
    const alive = view.players.filter((p) => p.alive && p.id !== last);
    if (alive.length === 0) return null;
    alive.sort((a, b) => a.id.localeCompare(b.id));
    return alive[0] || null;
  }

  _pickVoteTarget(view) {
    const meId = view.me.id;
    // Join order is stable; everyone converges on the first living player,
    // so votes rarely tie and test games finish quickly.
    return view.players.find((p) => p.alive && p.id !== meId) || null;
  }
}

export async function waitFor(conditionFn, { timeoutMs = 10000, intervalMs = 25 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = conditionFn();
    if (val) return val;
    await sleep(intervalMs);
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
