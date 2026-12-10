import { describe, expect, it } from "vitest";
import { PHASES } from "../../shared/events.js";
import { narratorCuesForTransition } from "../../server/rooms.js";
import { estimateNarrationMs } from "../../shared/narration.js";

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
