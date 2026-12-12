import { describe, expect, it } from "vitest";
import { PHASES } from "../../shared/events.js";
import { RoomManager } from "../../server/rooms.js";
import { projectView } from "../../server/views.js";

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

describe("host authorization", () => {
  it("authorizes both the current host and the original room owner", () => {
    const manager = makeManager();
    const room = { creatorId: "current-host", ownerId: "original-owner" };

    expect(manager.isHostPlayer(room, "current-host")).toBe(true);
    expect(manager.isHostPlayer(room, "original-owner")).toBe(true);
    expect(manager.isHostPlayer(room, "guest")).toBe(false);
    expect(manager.isHostPlayer(room, null)).toBe(false);
    expect(manager.isHostPlayer(room, undefined)).toBe(false);

    manager.stop();
  });

  it("marks the owner as host in the player view", () => {
    const game = {
      code: "HOST",
      edition: "simple",
      phase: PHASES.LOBBY,
      round: 0,
      phaseEndsAt: null,
      paused: false,
      settings: {},
      players: [
        { id: "owner", name: "Owner", alive: true, connected: true, roleId: null },
        { id: "host", name: "Host", alive: true, connected: true, roleId: null },
      ],
      log: [],
      creatorId: "host",
    };

    expect(projectView(game, "owner", { ownerId: "owner" }).isHost).toBe(true);
    expect(projectView(game, "host", { ownerId: "owner" }).isHost).toBe(true);
    expect(projectView(game, "owner", { ownerId: null }).isHost).toBe(false);
    expect(projectView(game, null, { ownerId: "owner" }).isHost).toBe(false);
  });
});
