import { describe, expect, it } from "vitest";
import { EDITIONS, PHASES } from "../../shared/events.js";
import { ROLE_IDS } from "../../server/engine/roles.js";
import {
  addPlayer,
  buildRoleList,
  createGame,
  startGame,
} from "../../server/engine/setup.js";

function makeGame(playerCount, edition = EDITIONS.SIMPLE) {
  let r = createGame({ code: "ABCD", edition });
  expect(r.ok).toBe(true);
  let game = r.value;
  for (let i = 0; i < playerCount; i++) {
    r = addPlayer(game, { id: `p${i + 1}`, name: `Player ${i + 1}` });
    expect(r.ok).toBe(true);
    game = r.value;
  }
  return game;
}

describe("setup", () => {
  it("creates a game in lobby with a room code and edition", () => {
    const r = createGame({ code: "ROOM", edition: EDITIONS.SIMPLE });
    expect(r.ok).toBe(true);
    expect(r.value.phase).toBe(PHASES.LOBBY);
    expect(r.value.code).toBe("ROOM");
    expect(r.value.edition).toBe(EDITIONS.SIMPLE);
    expect(r.value.players).toEqual([]);
  });

  it("rejects invalid edition", () => {
    const r = createGame({ code: "ROOM", edition: "nope" });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("INVALID_EDITION");
  });

  it("enforces unique display names within a room", () => {
    let game = createGame({ code: "ROOM" }).value;
    game = addPlayer(game, { id: "p1", name: "Alex" }).value;
    const r = addPlayer(game, { id: "p2", name: " alex " });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("DUPLICATE_NAME");
  });

  it("does not allow joining after lobby", () => {
    let game = makeGame(6);
    game = startGame(game, { rng: () => 0 }).value;
    const r = addPlayer(game, { id: "late", name: "Late" });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("INVALID_PHASE");
  });

  it("rejects starting with fewer than 6 players", () => {
    const game = makeGame(5);
    const r = startGame(game, { rng: () => 0 });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("INVALID_PLAYER_COUNT");
  });

  it("supports up to 30 players and rejects the 31st", () => {
    let game = createGame({ code: "ROOM" }).value;
    for (let i = 0; i < 31; i++) {
      const r = addPlayer(game, { id: `p${i}`, name: `P${i}` });
      if (i < 30) {
        expect(r.ok).toBe(true);
        game = r.value;
      } else {
        expect(r.ok).toBe(false);
        expect(r.error.code).toBe("ROOM_FULL");
      }
    }
    expect(game.players).toHaveLength(30);
  });

  it("starts a full 30-player game with valid role counts", () => {
    const game = makeGame(30, EDITIONS.GRANDMA);
    const r = startGame(game, { rng: () => 0 });
    expect(r.ok).toBe(true);
    const roles = r.value.players.map((p) => p.roleId);
    expect(roles.filter((x) => x === ROLE_IDS.MAFIA)).toHaveLength(6);
    expect(roles.filter((x) => x === ROLE_IDS.DOCTOR)).toHaveLength(1);
    expect(roles.filter((x) => x === ROLE_IDS.GRANDMA)).toHaveLength(1);
    expect(roles.filter((x) => x === ROLE_IDS.CIVILIAN)).toHaveLength(22);
  });

  it("builds role list for 6-player simple edition", () => {
    const roles = buildRoleList(EDITIONS.SIMPLE, 6).sort();
    expect(roles).toEqual(
      [ROLE_IDS.MAFIA, ROLE_IDS.DOCTOR, ROLE_IDS.CIVILIAN, ROLE_IDS.CIVILIAN, ROLE_IDS.CIVILIAN, ROLE_IDS.CIVILIAN].sort()
    );
  });

  it("builds role list for 6-player grandma edition", () => {
    const roles = buildRoleList(EDITIONS.GRANDMA, 6).sort();
    expect(roles).toEqual(
      [ROLE_IDS.MAFIA, ROLE_IDS.DOCTOR, ROLE_IDS.GRANDMA, ROLE_IDS.CIVILIAN, ROLE_IDS.CIVILIAN, ROLE_IDS.CIVILIAN].sort()
    );
  });

  it("builds role list for 7-player simple edition (2 Mafia with Auto)", () => {
    const roles = buildRoleList(EDITIONS.SIMPLE, 7);
    expect(roles.filter((r) => r === ROLE_IDS.MAFIA)).toHaveLength(2);
    expect(roles.filter((r) => r === ROLE_IDS.DOCTOR)).toHaveLength(1);
    expect(roles.filter((r) => r === ROLE_IDS.CIVILIAN)).toHaveLength(4);
  });

  it("builds role list for 8-player simple edition (2 mafia)", () => {
    const roles = buildRoleList(EDITIONS.SIMPLE, 8);
    expect(roles.filter((r) => r === ROLE_IDS.MAFIA)).toHaveLength(2);
    expect(roles.filter((r) => r === ROLE_IDS.DOCTOR)).toHaveLength(1);
    expect(roles.filter((r) => r === ROLE_IDS.CIVILIAN)).toHaveLength(5);
  });

  it("builds role list for 10-player grandma edition", () => {
    const roles = buildRoleList(EDITIONS.GRANDMA, 10);
    expect(roles.filter((r) => r === ROLE_IDS.MAFIA)).toHaveLength(2);
    expect(roles.filter((r) => r === ROLE_IDS.DOCTOR)).toHaveLength(1);
    expect(roles.filter((r) => r === ROLE_IDS.GRANDMA)).toHaveLength(1);
    expect(roles.filter((r) => r === ROLE_IDS.CIVILIAN)).toHaveLength(6);
  });

  it("builds role list for 15-player simple edition (3 mafia auto)", () => {
    const roles = buildRoleList(EDITIONS.SIMPLE, 15);
    expect(roles.filter((r) => r === ROLE_IDS.MAFIA)).toHaveLength(3);
    expect(roles.filter((r) => r === ROLE_IDS.DOCTOR)).toHaveLength(1);
    expect(roles.filter((r) => r === ROLE_IDS.CIVILIAN)).toHaveLength(11);
  });

  it("builds role list for 15-player grandma edition (3 mafia auto)", () => {
    const roles = buildRoleList(EDITIONS.GRANDMA, 15);
    expect(roles.filter((r) => r === ROLE_IDS.MAFIA)).toHaveLength(3);
    expect(roles.filter((r) => r === ROLE_IDS.DOCTOR)).toHaveLength(1);
    expect(roles.filter((r) => r === ROLE_IDS.GRANDMA)).toHaveLength(1);
    expect(roles.filter((r) => r === ROLE_IDS.CIVILIAN)).toHaveLength(10);
  });

  it("honours an explicit host mafia count", () => {
    const roles = buildRoleList(EDITIONS.SIMPLE, 20, 5);
    expect(roles.filter((r) => r === ROLE_IDS.MAFIA)).toHaveLength(5);
    expect(roles.filter((r) => r === ROLE_IDS.DOCTOR)).toHaveLength(1);
    expect(roles.filter((r) => r === ROLE_IDS.CIVILIAN)).toHaveLength(14);
  });

  it("clamps an explicit mafia count to a legal range", () => {
    // 6 players simple: max is 4 with doctor + at least one civilian.
    expect(buildRoleList(EDITIONS.SIMPLE, 6, 99).filter((r) => r === ROLE_IDS.MAFIA)).toHaveLength(4);
    expect(buildRoleList(EDITIONS.SIMPLE, 6, -3).filter((r) => r === ROLE_IDS.MAFIA)).toHaveLength(1);
  });

  it("uses the selected mafia count when the game starts", () => {
    let game = createGame({ code: "ROOM", edition: EDITIONS.SIMPLE, settings: { mafiaCount: 4 } }).value;
    for (let i = 0; i < 20; i++) {
      game = addPlayer(game, { id: `p${i}`, name: `P${i}` }).value;
    }
    const started = startGame(game, { rng: () => 0 }).value;
    expect(started.players.filter((p) => p.roleId === ROLE_IDS.MAFIA)).toHaveLength(4);
  });

  it("deals roles randomly on start and moves to role reveal", () => {
    const game = makeGame(6, EDITIONS.SIMPLE);
    const r = startGame(game, { rng: () => 0 }); // deterministic
    expect(r.ok).toBe(true);
    const started = r.value;
    expect(started.phase).toBe(PHASES.ROLE_REVEAL);
    expect(started.round).toBe(1);
    expect(started.players).toHaveLength(6);
    for (const p of started.players) {
      expect(typeof p.roleId).toBe("string");
      expect(p.alive).toBe(true);
    }
    const counts = {};
    for (const p of started.players) counts[p.roleId] = (counts[p.roleId] || 0) + 1;
    expect(counts[ROLE_IDS.MAFIA]).toBe(1);
    expect(counts[ROLE_IDS.DOCTOR]).toBe(1);
    expect(counts[ROLE_IDS.CIVILIAN]).toBe(4);
  });

  it("uses provided rng for shuffling (distribution can vary)", () => {
    const game = makeGame(6, EDITIONS.SIMPLE);
    // rng always 0 means we always swap with index 0 during Fisher-Yates
    const a = startGame(game, { rng: () => 0 }).value.players.map((p) => p.roleId);
    // rng always returns last index (maxExclusive-1) -> identity-like in effect? use custom
    let calls = 0;
    const seq = [0, 0, 0, 0, 0];
    const b = startGame(game, { rng: () => seq[calls++] ?? 0 }).value.players.map((p) => p.roleId);
    expect(a).toHaveLength(6);
    expect(b).toHaveLength(6);
    // At least confirm it's a permutation of the same multiset
    expect([...a].sort()).toEqual([...b].sort());
  });
});
