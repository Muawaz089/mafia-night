import { describe, expect, it } from "vitest";
import { EVENT_TYPES, PHASES } from "../../shared/events.js";
import { estimateNarrationMs } from "../../shared/narration.js";
import { ROLE_IDS } from "../../server/engine/roles.js";
import {
  buildNarrationReport,
  narratorCuesForTransition,
  splitForSpeech,
} from "../../server/rooms.js";

describe("narratorCuesForTransition", () => {
  it("emits no cues when phase does not change (e.g. night:select)", () => {
    expect(narratorCuesForTransition(PHASES.NIGHT_MAFIA, PHASES.NIGHT_MAFIA)).toEqual([]);
    expect(narratorCuesForTransition(PHASES.VOTE, PHASES.VOTE)).toEqual([]);
  });

  it("emits night_start and mafia_wake when entering NIGHT_MAFIA", () => {
    expect(narratorCuesForTransition(PHASES.ROLE_REVEAL, PHASES.NIGHT_MAFIA)).toEqual([
      "night_start",
      "mafia_wake",
    ]);
    expect(narratorCuesForTransition(PHASES.VOTE_RESULT, PHASES.NIGHT_MAFIA)).toEqual([
      "night_start",
      "mafia_wake",
    ]);
  });

  it("emits mafia_sleep and doctor_wake when transitioning to NIGHT_DOCTOR", () => {
    expect(narratorCuesForTransition(PHASES.NIGHT_MAFIA, PHASES.NIGHT_DOCTOR)).toEqual([
      "mafia_sleep",
      "doctor_wake",
    ]);
  });

  it("skips doctor cues and emits mafia_sleep + dawn when Doctor is dead", () => {
    expect(narratorCuesForTransition(PHASES.NIGHT_MAFIA, PHASES.DAWN)).toEqual([
      "mafia_sleep",
      "dawn",
    ]);
  });

  it("emits doctor_sleep and dawn when transitioning from NIGHT_DOCTOR to DAWN or GAME_OVER", () => {
    expect(narratorCuesForTransition(PHASES.NIGHT_DOCTOR, PHASES.DAWN)).toEqual([
      "doctor_sleep",
      "dawn",
    ]);
    expect(narratorCuesForTransition(PHASES.NIGHT_DOCTOR, PHASES.GAME_OVER)).toEqual([
      "doctor_sleep",
      "dawn",
    ]);
  });

  it("emits vote_start when transitioning from DISCUSSION to VOTE", () => {
    expect(narratorCuesForTransition(PHASES.DISCUSSION, PHASES.VOTE)).toEqual(["vote_start"]);
  });
});

function nightGame({ phase = PHASES.DAWN, round = 2, winner = null, players, night, log }) {
  return { phase, round, winner, players, night, log };
}

describe("buildNarrationReport", () => {
  const players = [
    { id: "m1", name: "Viper", roleId: ROLE_IDS.MAFIA, alive: true },
    { id: "d1", name: "Doc", roleId: ROLE_IDS.DOCTOR, alive: true },
    { id: "c1", name: "Mia", roleId: ROLE_IDS.CIVILIAN, alive: true },
    { id: "c2", name: "Sam", roleId: ROLE_IDS.CIVILIAN, alive: false },
    { id: "g1", name: "Gran", roleId: ROLE_IDS.GRANDMA, alive: true },
  ];

  it("names the attacked player, the doctor save and the survivor", () => {
    const game = nightGame({
      players,
      night: { kills: [{ mafiaId: "m1", targetId: "c1" }], save: { doctorId: "d1", targetId: "c1" } },
      log: [
        { type: EVENT_TYPES.ATTACKED_BUT_SAVED, playerId: "c1", round: 2 },
        { type: EVENT_TYPES.ELIMINATED, playerId: "c2", round: 2 },
      ],
    });
    const report = buildNarrationReport(game, PHASES.NIGHT_DOCTOR);
    const text = report.texts.join(" ");
    expect(text).toContain("The mafia attacked Mia.");
    expect(text).toContain("The doctor saved Mia, so Mia lives.");
    expect(text).toContain("The mafia attacked Sam, and Sam was eliminated.");
    expect(report.fallbackCue).toBe("night_report_killed");
  });

  it("names the Grandma target when a mafia is caught and the target lives", () => {
    const game = nightGame({
      round: 1,
      players: players.map((p) => (p.id === "m1" ? { ...p, alive: false } : p)),
      night: { kills: [{ mafiaId: "m1", targetId: "g1" }], save: null },
      log: [{ type: EVENT_TYPES.MAFIA_REMOVED, playerId: "m1", round: 1 }],
    });
    const report = buildNarrationReport(game, PHASES.NIGHT_MAFIA);
    const text = report.texts.join(" ");
    expect(text).toContain("attacking Grandma Gran");
    expect(text).toContain("Gran lives because Grandma caught the mafia.");
    expect(report.fallbackCue).toBe("night_report_mafia_caught");
  });

  it("announces a quiet night by name", () => {
    const game = nightGame({
      round: 1,
      players,
      night: { kills: [], save: null },
      log: [{ type: EVENT_TYPES.NOBODY_DIED, round: 1 }],
    });
    expect(buildNarrationReport(game, PHASES.NIGHT_MAFIA).texts.join(" ")).toContain(
      "Nobody died last night."
    );
  });

  it("announces the vote result and the eliminated role", () => {
    const game = nightGame({
      phase: PHASES.VOTE_RESULT,
      round: 3,
      players: players.map((p) => (p.id === "m1" ? { ...p, alive: false } : p)),
      night: { kills: [], save: null },
      log: [
        {
          type: EVENT_TYPES.VOTE_RESULT,
          totals: { m1: 4 },
          eliminatedId: "m1",
          round: 3,
        },
      ],
    });
    const report = buildNarrationReport(game, PHASES.VOTE);
    expect(report.texts.join(" ")).toBe("The town voted out Viper. Viper was Mafia.");
  });

  it("appends the win reason when the night or vote ends the game", () => {
    const game = nightGame({
      phase: PHASES.GAME_OVER,
      round: 4,
      winner: "TOWN",
      players: players.map((p) => (p.id === "m1" ? { ...p, alive: false } : p)),
      night: { kills: [], save: null },
      log: [
        { type: EVENT_TYPES.NOBODY_DIED, round: 4 },
        { type: EVENT_TYPES.GAME_OVER, winner: "TOWN", round: 4 },
      ],
    });
    const text = buildNarrationReport(game, PHASES.NIGHT_DOCTOR).texts.join(" ");
    expect(text).toContain("All the mafia have been caught. Town wins.");
  });

  it("splits long announcements into speakable chunks", () => {
    const chunks = splitForSpeech("A".repeat(180) + ". " + "B".repeat(180) + ".");
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 190)).toBe(true);
  });
});

describe("estimateNarrationMs", () => {
  it("returns 0 for an empty cue list", () => {
    expect(estimateNarrationMs([])).toBe(0);
    expect(estimateNarrationMs()).toBe(0);
  });

  it("returns a positive fallback duration per cue and sums cues", () => {
    const one = estimateNarrationMs(["dawn"]);
    const two = estimateNarrationMs(["mafia_sleep", "dawn"]);
    expect(one).toBeGreaterThan(0);
    expect(two).toBeGreaterThan(one);
  });
});
