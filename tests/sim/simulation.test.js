import { describe, expect, it } from "vitest";
import { EDITIONS } from "../../shared/events.js";
import { runBatch } from "./simulate.js";

describe("M5 bot simulation", () => {
  it("completes 100 games per player count (6-15) in Simple edition with valid win rates", () => {
    const rows = runBatch({ gamesPerCount: 100, minPlayers: 6, maxPlayers: 15, edition: EDITIONS.SIMPLE });
    expect(rows).toHaveLength(10);
    for (const r of rows) {
      expect(r.townWins + r.mafiaWins).toBe(100);
      expect(r.avgRounds).toBeGreaterThanOrEqual(1);
    }
  });

  it("completes 100 games per player count (6-15) in Grandma edition with grandma triggers", () => {
    const rows = runBatch({ gamesPerCount: 100, minPlayers: 6, maxPlayers: 15, edition: EDITIONS.GRANDMA });
    expect(rows).toHaveLength(10);
    for (const r of rows) {
      expect(r.townWins + r.mafiaWins).toBe(100);
      expect(r.avgGrandma).toBeGreaterThan(0);
    }
  });
});
