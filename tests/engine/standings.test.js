import { describe, expect, it } from "vitest";
import { applyGameToStandings, emptyStandings } from "../../server/standings.js";
import { ROLE_IDS } from "../../server/engine/roles.js";

const finished = (winner, players) => ({ winner, players });

describe("room standings", () => {
  it("accumulates games, team wins, and survival across rounds", () => {
    let standings = emptyStandings();

    standings = applyGameToStandings(
      standings,
      finished("TOWN", [
        { id: "m1", name: "M", roleId: ROLE_IDS.MAFIA, alive: false },
        { id: "c1", name: "C", roleId: ROLE_IDS.CIVILIAN, alive: true },
      ])
    );
    expect(standings.games).toBe(1);
    expect(standings.townWins).toBe(1);
    expect(standings.mafiaWins).toBe(0);
    expect(standings.players.c1).toMatchObject({ games: 1, wins: 1, survived: 1 });
    expect(standings.players.m1).toMatchObject({ games: 1, wins: 0, survived: 0 });

    standings = applyGameToStandings(
      standings,
      finished("MAFIA", [
        { id: "m1", name: "M", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "c1", name: "C", roleId: ROLE_IDS.CIVILIAN, alive: false },
      ])
    );
    expect(standings.games).toBe(2);
    expect(standings.townWins).toBe(1);
    expect(standings.mafiaWins).toBe(1);
    expect(standings.players.m1).toMatchObject({ games: 2, wins: 1, survived: 1 });
    expect(standings.players.c1).toMatchObject({ games: 2, wins: 1, survived: 1 });
  });

  it("keeps players who sit out a round and ignores unfinished games", () => {
    let standings = applyGameToStandings(
      emptyStandings(),
      finished("TOWN", [
        { id: "a", name: "A", roleId: ROLE_IDS.CIVILIAN, alive: true },
        { id: "b", name: "B", roleId: ROLE_IDS.CIVILIAN, alive: true },
      ])
    );
    standings = applyGameToStandings(
      standings,
      finished("TOWN", [{ id: "a", name: "A", roleId: ROLE_IDS.CIVILIAN, alive: false }])
    );
    expect(standings.games).toBe(2);
    expect(standings.players.b).toMatchObject({ games: 1, wins: 1 });
    expect(standings.players.a).toMatchObject({ games: 2, wins: 2, survived: 1 });

    const unchanged = applyGameToStandings(standings, { winner: null, players: [] });
    expect(unchanged).toBe(standings);
  });
});
