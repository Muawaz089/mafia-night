import { describe, expect, it } from "vitest";
import { EDITIONS } from "../../shared/events.js";
import {
  buildRoleCounts,
  defaultMafiaCount,
  mafiaCountBounds,
  resolveMafiaCount,
} from "../../shared/rules.js";

describe("mafia count rules", () => {
  it("scales the auto count with player count up to 30", () => {
    expect(defaultMafiaCount(6)).toBe(1);
    expect(defaultMafiaCount(7)).toBe(2);
    expect(defaultMafiaCount(10)).toBe(2);
    expect(defaultMafiaCount(11)).toBe(3);
    expect(defaultMafiaCount(15)).toBe(3);
    expect(defaultMafiaCount(16)).toBe(4);
    expect(defaultMafiaCount(20)).toBe(4);
    expect(defaultMafiaCount(21)).toBe(5);
    expect(defaultMafiaCount(26)).toBe(6);
    expect(defaultMafiaCount(30)).toBe(6);
  });

  it("reserves a doctor and a civilian in the max count", () => {
    expect(mafiaCountBounds(EDITIONS.SIMPLE, 6).max).toBe(4);
    expect(mafiaCountBounds(EDITIONS.GRANDMA, 6).max).toBe(3);
    expect(mafiaCountBounds(EDITIONS.SIMPLE, 30).max).toBe(28);
  });

  it("resolves auto and clamps requested counts", () => {
    expect(resolveMafiaCount(EDITIONS.SIMPLE, 10, 0)).toBe(2);
    expect(resolveMafiaCount(EDITIONS.SIMPLE, 10, "auto")).toBe(2);
    expect(resolveMafiaCount(EDITIONS.SIMPLE, 10, 4)).toBe(4);
    expect(resolveMafiaCount(EDITIONS.SIMPLE, 10, 99)).toBe(8);
    expect(resolveMafiaCount(EDITIONS.SIMPLE, 10, -1)).toBe(2);
  });

  it("always allocates exactly the player count", () => {
    for (let n = 3; n <= 30; n++) {
      for (const edition of [EDITIONS.SIMPLE, EDITIONS.GRANDMA]) {
        const counts = buildRoleCounts(edition, n, 0);
        expect(counts.mafia + counts.doctor + counts.grandma + counts.civilian).toBe(n);
        expect(counts.mafia).toBeGreaterThanOrEqual(1);
        expect(counts.doctor).toBe(1);
        expect(counts.grandma).toBe(edition === EDITIONS.GRANDMA ? 1 : 0);
        expect(counts.civilian).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
