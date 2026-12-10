import { describe, expect, it } from "vitest";
import { PHASES } from "../../shared/events.js";
import { RoomManager } from "../../server/rooms.js";

function makeManager() {
  const manager = new RoomManager({
    io: { to: () => ({ emit() {} }) },
    logger: { log() {}, warn() {}, error() {} },
  });
  manager.emitState = () => {};
  manager.maybeEmitNarration = () => {};
  manager.scheduleBotActions = () => {};
  return manager;
}

describe("phase timers", () => {
  it("does not reset a running timer for actions inside the same phase", () => {
    const manager = makeManager();
    let scheduled = 0;
    manager.schedulePhase = () => {
      scheduled += 1;
    };
    const room = {
      code: "AAAA",
      paused: false,
      game: { phase: PHASES.NIGHT_DOCTOR, phaseEndsAt: Date.now() + 20_000, settings: {} },
    };

    // Doctor picking a save (or mafia changing a target) stays in-phase.
    manager.afterPhaseChange(room, PHASES.NIGHT_DOCTOR);
    expect(scheduled).toBe(0);

    // Confirming the save moves to dawn and needs a new timer.
    room.game = { ...room.game, phase: PHASES.DAWN };
    manager.afterPhaseChange(room, PHASES.NIGHT_DOCTOR);
    expect(scheduled).toBe(1);

    manager.stop();
  });

  it("schedules a timer when the phase has none yet", () => {
    const manager = makeManager();
    let scheduled = 0;
    manager.schedulePhase = () => {
      scheduled += 1;
    };
    const room = {
      code: "BBBB",
      paused: false,
      game: { phase: PHASES.VOTE, phaseEndsAt: null, settings: {} },
    };

    manager.afterPhaseChange(room, PHASES.VOTE);
    expect(scheduled).toBe(1);

    manager.stop();
  });
});
