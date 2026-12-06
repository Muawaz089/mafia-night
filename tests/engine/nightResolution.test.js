import { describe, expect, it } from "vitest";
import { EVENT_TYPES } from "../../shared/events.js";
import { ROLE_IDS } from "../../server/engine/roles.js";
import { resolveNight } from "../../server/engine/resolveNight.js";

function baseGame(overrides = {}) {
  return {
    players: [
      { id: "m1", name: "Mafia1", roleId: ROLE_IDS.MAFIA, alive: true },
      { id: "d1", name: "Doctor", roleId: ROLE_IDS.DOCTOR, alive: true },
      { id: "c1", name: "Civil1", roleId: ROLE_IDS.CIVILIAN, alive: true },
      { id: "c2", name: "Civil2", roleId: ROLE_IDS.CIVILIAN, alive: true },
      { id: "c3", name: "Civil3", roleId: ROLE_IDS.CIVILIAN, alive: true },
      { id: "c4", name: "Civil4", roleId: ROLE_IDS.CIVILIAN, alive: true },
    ],
    night: { kills: [{ mafiaId: "m1", targetId: null, locked: false }], save: null },
    ...overrides,
  };
}

function findPlayer(players, id) {
  return players.find((p) => p.id === id);
}

describe("night resolution", () => {
  it("§8.1 both Mafia pick the same person: one attack, one death", () => {
    const game = baseGame({
      players: [
        { id: "m1", name: "M1", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "m2", name: "M2", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "d1", name: "Doc", roleId: ROLE_IDS.DOCTOR, alive: true },
        { id: "c1", name: "C1", roleId: ROLE_IDS.CIVILIAN, alive: true },
        { id: "c2", name: "C2", roleId: ROLE_IDS.CIVILIAN, alive: true },
        { id: "c3", name: "C3", roleId: ROLE_IDS.CIVILIAN, alive: true },
      ],
      night: {
        kills: [
          { mafiaId: "m1", targetId: "c1", locked: true },
          { mafiaId: "m2", targetId: "c1", locked: true },
        ],
        save: null,
      },
    });
    const { players, events } = resolveNight(game);
    expect(findPlayer(players, "c1").alive).toBe(false);
    expect(events.filter((e) => e.type === EVENT_TYPES.ELIMINATED)).toHaveLength(1);
    expect(events).toContainEqual({ type: EVENT_TYPES.ELIMINATED, playerId: "c1" });
  });

  it("§8.1 both Mafia pick the same person and doctor saves: one 'attacked but saved'", () => {
    const game = baseGame({
      players: [
        { id: "m1", name: "M1", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "m2", name: "M2", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "d1", name: "Doc", roleId: ROLE_IDS.DOCTOR, alive: true },
        { id: "c1", name: "C1", roleId: ROLE_IDS.CIVILIAN, alive: true },
        { id: "c2", name: "C2", roleId: ROLE_IDS.CIVILIAN, alive: true },
        { id: "c3", name: "C3", roleId: ROLE_IDS.CIVILIAN, alive: true },
      ],
      night: {
        kills: [
          { mafiaId: "m1", targetId: "c1", locked: true },
          { mafiaId: "m2", targetId: "c1", locked: true },
        ],
        save: { doctorId: "d1", targetId: "c1" },
      },
    });
    const { players, events } = resolveNight(game);
    expect(findPlayer(players, "c1").alive).toBe(true);
    expect(events.filter((e) => e.type === EVENT_TYPES.ATTACKED_BUT_SAVED)).toHaveLength(1);
    expect(events.filter((e) => e.type === EVENT_TYPES.ELIMINATED)).toHaveLength(0);
  });

  it("§8.2 both Mafia pick the Grandma: both are removed", () => {
    const game = baseGame({
      players: [
        { id: "m1", name: "M1", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "m2", name: "M2", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "d1", name: "Doc", roleId: ROLE_IDS.DOCTOR, alive: true },
        { id: "g1", name: "Gran", roleId: ROLE_IDS.GRANDMA, alive: true },
        { id: "c1", name: "C1", roleId: ROLE_IDS.CIVILIAN, alive: true },
        { id: "c2", name: "C2", roleId: ROLE_IDS.CIVILIAN, alive: true },
      ],
      night: {
        kills: [
          { mafiaId: "m1", targetId: "g1", locked: true },
          { mafiaId: "m2", targetId: "g1", locked: true },
        ],
        save: null,
      },
    });
    const { players, events } = resolveNight(game);
    expect(findPlayer(players, "m1").alive).toBe(false);
    expect(findPlayer(players, "m2").alive).toBe(false);
    expect(findPlayer(players, "g1").alive).toBe(true);
    expect(events.filter((e) => e.type === EVENT_TYPES.MAFIA_REMOVED)).toHaveLength(2);
    expect(events).not.toContainEqual(expect.objectContaining({ type: EVENT_TYPES.ELIMINATED, playerId: "g1" }));
  });

  it("§8.3 Mafia targets Grandma and partner attacks someone else: attacker removed, partner's attack resolves", () => {
    const game = baseGame({
      players: [
        { id: "m1", name: "M1", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "m2", name: "M2", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "d1", name: "Doc", roleId: ROLE_IDS.DOCTOR, alive: true },
        { id: "g1", name: "Gran", roleId: ROLE_IDS.GRANDMA, alive: true },
        { id: "c1", name: "C1", roleId: ROLE_IDS.CIVILIAN, alive: true },
        { id: "c2", name: "C2", roleId: ROLE_IDS.CIVILIAN, alive: true },
      ],
      night: {
        kills: [
          { mafiaId: "m1", targetId: "g1", locked: true },
          { mafiaId: "m2", targetId: "c1", locked: true },
        ],
        save: null,
      },
    });
    const { players, events } = resolveNight(game);
    expect(findPlayer(players, "m1").alive).toBe(false); // removed by grandma trap
    expect(findPlayer(players, "m2").alive).toBe(true);
    expect(findPlayer(players, "c1").alive).toBe(false); // partner's kill still happens
    expect(events).toContainEqual({ type: EVENT_TYPES.MAFIA_REMOVED, playerId: "m1" });
    expect(events).toContainEqual({ type: EVENT_TYPES.ELIMINATED, playerId: "c1" });
  });

  it("§8.4 Doctor is attacked and saves themselves: Doctor survives", () => {
    const game = baseGame({
      night: {
        kills: [{ mafiaId: "m1", targetId: "d1", locked: true }],
        save: { doctorId: "d1", targetId: "d1" },
      },
    });
    const { players, events } = resolveNight(game);
    expect(findPlayer(players, "d1").alive).toBe(true);
    expect(events).toContainEqual({ type: EVENT_TYPES.ATTACKED_BUT_SAVED, playerId: "d1" });
    expect(events.find((e) => e.type === EVENT_TYPES.ELIMINATED && e.playerId === "d1")).toBeUndefined();
  });

  it("§8.5 Doctor is attacked, not saved, but saved someone else: save still applies", () => {
    const game = baseGame({
      players: [
        { id: "m1", name: "M1", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "m2", name: "M2", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "d1", name: "Doc", roleId: ROLE_IDS.DOCTOR, alive: true },
        { id: "c1", name: "C1", roleId: ROLE_IDS.CIVILIAN, alive: true },
        { id: "c2", name: "C2", roleId: ROLE_IDS.CIVILIAN, alive: true },
        { id: "c3", name: "C3", roleId: ROLE_IDS.CIVILIAN, alive: true },
      ],
      night: {
        kills: [
          { mafiaId: "m1", targetId: "d1", locked: true },
          { mafiaId: "m2", targetId: "c1", locked: true },
        ],
        save: { doctorId: "d1", targetId: "c1" },
      },
    });
    const { players, events } = resolveNight(game);
    expect(findPlayer(players, "d1").alive).toBe(false); // doctor dies
    expect(findPlayer(players, "c1").alive).toBe(true); // saved target survives
    expect(events).toContainEqual({ type: EVENT_TYPES.ELIMINATED, playerId: "d1" });
    expect(events).toContainEqual({ type: EVENT_TYPES.ATTACKED_BUT_SAVED, playerId: "c1" });
  });

  it("§8.7 nobody attacked: 'Nobody died last night'", () => {
    const game = baseGame({
      night: { kills: [{ mafiaId: "m1", targetId: null, locked: false }], save: null },
    });
    const { players, events } = resolveNight(game);
    expect(events).toEqual([{ type: EVENT_TYPES.NOBODY_DIED }]);
    expect(players.every((p) => p.alive)).toBe(true);
  });

  it("§8.7 all attacks are saved: no elimination, 'attacked but saved' announced", () => {
    const game = baseGame({
      night: {
        kills: [{ mafiaId: "m1", targetId: "c1", locked: true }],
        save: { doctorId: "d1", targetId: "c1" },
      },
    });
    const { players, events } = resolveNight(game);
    expect(findPlayer(players, "c1").alive).toBe(true);
    expect(events).toContainEqual({ type: EVENT_TYPES.ATTACKED_BUT_SAVED, playerId: "c1" });
    expect(events.find((e) => e.type === EVENT_TYPES.ELIMINATED)).toBeUndefined();
    expect(events.find((e) => e.type === EVENT_TYPES.NOBODY_DIED)).toBeUndefined();
  });

  it("a wasted save (no matching attack) is silent", () => {
    const game = baseGame({
      night: {
        kills: [{ mafiaId: "m1", targetId: "c1", locked: true }],
        save: { doctorId: "d1", targetId: "c2" },
      },
    });
    const { players, events } = resolveNight(game);
    expect(findPlayer(players, "c1").alive).toBe(false);
    expect(findPlayer(players, "c2").alive).toBe(true);
    expect(events).toContainEqual({ type: EVENT_TYPES.ELIMINATED, playerId: "c1" });
    expect(events.find((e) => e.type === EVENT_TYPES.ATTACKED_BUT_SAVED)).toBeUndefined();
  });

  it("two mafia kill two different targets (2 kills per night)", () => {
    const game = baseGame({
      players: [
        { id: "m1", name: "M1", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "m2", name: "M2", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "d1", name: "Doc", roleId: ROLE_IDS.DOCTOR, alive: true },
        { id: "c1", name: "C1", roleId: ROLE_IDS.CIVILIAN, alive: true },
        { id: "c2", name: "C2", roleId: ROLE_IDS.CIVILIAN, alive: true },
        { id: "c3", name: "C3", roleId: ROLE_IDS.CIVILIAN, alive: true },
      ],
      night: {
        kills: [
          { mafiaId: "m1", targetId: "c1", locked: true },
          { mafiaId: "m2", targetId: "c2", locked: true },
        ],
        save: null,
      },
    });
    const { players, events } = resolveNight(game);
    expect(findPlayer(players, "c1").alive).toBe(false);
    expect(findPlayer(players, "c2").alive).toBe(false);
    expect(events.filter((e) => e.type === EVENT_TYPES.ELIMINATED)).toHaveLength(2);
  });

  it("grandma trap discards that mafia's kill but not partner's (separate targets)", () => {
    // already covered by §8.3 but explicit: only trapper removed
    const game = baseGame({
      players: [
        { id: "m1", name: "M1", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "m2", name: "M2", roleId: ROLE_IDS.MAFIA, alive: true },
        { id: "d1", name: "Doc", roleId: ROLE_IDS.DOCTOR, alive: true },
        { id: "g1", name: "Gran", roleId: ROLE_IDS.GRANDMA, alive: true },
        { id: "c1", name: "C1", roleId: ROLE_IDS.CIVILIAN, alive: true },
        { id: "c2", name: "C2", roleId: ROLE_IDS.CIVILIAN, alive: true },
      ],
      night: {
        kills: [
          { mafiaId: "m1", targetId: "g1", locked: true },
          { mafiaId: "m2", targetId: "c1", locked: true },
        ],
        save: { doctorId: "d1", targetId: "c1" },
      },
    });
    const { players, events } = resolveNight(game);
    expect(findPlayer(players, "m1").alive).toBe(false);
    expect(findPlayer(players, "c1").alive).toBe(true); // partner's kill was saved
    expect(events).toContainEqual({ type: EVENT_TYPES.MAFIA_REMOVED, playerId: "m1" });
    expect(events).toContainEqual({ type: EVENT_TYPES.ATTACKED_BUT_SAVED, playerId: "c1" });
  });
});
