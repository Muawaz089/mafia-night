import { describe, expect, it } from "vitest";
import { ROLE_IDS } from "../../server/engine/roles.js";
import { checkWin, WINNER } from "../../server/engine/winCheck.js";

function g(players) {
  return { players };
}

describe("winCheck", () => {
  it("town wins when no mafia remain", () => {
    const game = g([
      { id: "d1", roleId: ROLE_IDS.DOCTOR, alive: true },
      { id: "c1", roleId: ROLE_IDS.CIVILIAN, alive: true },
      { id: "m1", roleId: ROLE_IDS.MAFIA, alive: false },
    ]);
    expect(checkWin(game)).toBe(WINNER.TOWN);
  });

  it("mafia wins immediately at 1 vs 1 parity", () => {
    const game = g([
      { id: "m1", roleId: ROLE_IDS.MAFIA, alive: true },
      { id: "c1", roleId: ROLE_IDS.CIVILIAN, alive: true },
      { id: "d1", roleId: ROLE_IDS.DOCTOR, alive: false },
    ]);
    expect(checkWin(game)).toBe(WINNER.MAFIA);
  });

  it("mafia wins immediately in a 1 vs 1 against the doctor", () => {
    const game = g([
      { id: "m1", roleId: ROLE_IDS.MAFIA, alive: true },
      { id: "d1", roleId: ROLE_IDS.DOCTOR, alive: true },
      { id: "c1", roleId: ROLE_IDS.CIVILIAN, alive: false },
    ]);
    expect(checkWin(game)).toBe(WINNER.MAFIA);
  });

  it("continues at 2 vs 2 parity until every town member is eliminated", () => {
    const game = g([
      { id: "m1", roleId: ROLE_IDS.MAFIA, alive: true },
      { id: "m2", roleId: ROLE_IDS.MAFIA, alive: true },
      { id: "c1", roleId: ROLE_IDS.CIVILIAN, alive: true },
      { id: "d1", roleId: ROLE_IDS.DOCTOR, alive: true },
    ]);
    expect(checkWin(game)).toBe(null);
  });

  it("mafia wins when no town members remain", () => {
    const game = g([
      { id: "m1", roleId: ROLE_IDS.MAFIA, alive: true },
      { id: "m2", roleId: ROLE_IDS.MAFIA, alive: true },
      { id: "c1", roleId: ROLE_IDS.CIVILIAN, alive: false },
    ]);
    expect(checkWin(game)).toBe(WINNER.MAFIA);
  });

  it("no winner when town still has living players", () => {
    const game = g([
      { id: "m1", roleId: ROLE_IDS.MAFIA, alive: true },
      { id: "c1", roleId: ROLE_IDS.CIVILIAN, alive: true },
      { id: "c2", roleId: ROLE_IDS.CIVILIAN, alive: true },
      { id: "d1", roleId: ROLE_IDS.DOCTOR, alive: true },
    ]);
    expect(checkWin(game)).toBe(null);
  });

  it("grandma counts as town; a 1 vs 1 against grandma is a mafia win", () => {
    const game = g([
      { id: "m1", roleId: ROLE_IDS.MAFIA, alive: true },
      { id: "g1", roleId: ROLE_IDS.GRANDMA, alive: true },
    ]);
    expect(checkWin(game)).toBe(WINNER.MAFIA);
  });
});
