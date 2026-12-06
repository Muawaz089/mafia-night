import { PHASES } from "../shared/events.js";

export class TimerService {
  constructor({ onTimeout }) {
    this.onTimeout = onTimeout;
    this.timers = new Map(); // roomCode -> timeout handle
  }

  schedule(roomCode, phase, settings) {
    this.clear(roomCode);
    const secs = secondsForPhase(phase, settings);
    if (secs == null) return null;
    const endsAt = Date.now() + secs * 1000;
    return this.scheduleAt(roomCode, phase, endsAt);
  }

  scheduleAt(roomCode, phase, endsAt) {
    this.clear(roomCode);
    const ms = Math.max(0, endsAt - Date.now());
    const handle = setTimeout(() => {
      this.timers.delete(roomCode);
      this.onTimeout(roomCode, phase);
    }, ms);
    if (typeof handle.unref === "function") handle.unref();
    this.timers.set(roomCode, { handle, phase, endsAt });
    return endsAt;
  }

  reschedule(roomCode, phase, endsAt) {
    return this.scheduleAt(roomCode, phase, endsAt);
  }

  clear(roomCode) {
    const existing = this.timers.get(roomCode);
    if (existing) {
      clearTimeout(existing.handle);
      this.timers.delete(roomCode);
    }
  }

  getEndsAt(roomCode) {
    const existing = this.timers.get(roomCode);
    return existing ? existing.endsAt : null;
  }

  clearAll() {
    for (const [code] of this.timers) this.clear(code);
  }
}

export function secondsForPhase(phase, settings) {
  switch (phase) {
    case PHASES.ROLE_REVEAL:
      return 20;
    case PHASES.NIGHT_MAFIA:
      return settings?.mafiaSecs ?? 45;
    case PHASES.NIGHT_DOCTOR:
      return settings?.doctorSecs ?? 30;
    case PHASES.DAWN:
      return 8;
    case PHASES.DISCUSSION:
      return settings?.discussionSecs ?? 120;
    case PHASES.VOTE:
      return settings?.voteSecs ?? 45;
    case PHASES.VOTE_RESULT:
      return 8;
    default:
      return null;
  }
}
