import { describe, expect, it } from "vitest";
import { EDITIONS, EVENT_TYPES, PHASES } from "../../shared/events.js";
import { ROLE_IDS } from "../../server/engine/roles.js";
import {
  ACTIONS,
  WINNER,
  addPlayer,
  applyAction,
  createGame,
  startGame,
} from "../../server/engine/game.js";

function startedGame(playerCount = 6, edition = EDITIONS.SIMPLE) {
  let game = createGame({ code: "ROOM", edition }).value;
  for (let i = 0; i < playerCount; i++) {
    game = addPlayer(game, { id: `p${i + 1}`, name: `P${i + 1}` }).value;
  }
  // deterministic shuffle: rng always 0
  return startGame(game, { rng: () => 0 }).value;
}

function roleOf(game, id) {
  return game.players.find((p) => p.id === id).roleId;
}

function playersByRole(game, roleId) {
  return game.players.filter((p) => p.roleId === roleId);
}

function livingByRole(game, roleId) {
  return game.players.filter((p) => p.alive && p.roleId === roleId);
}

function confirmAll(game) {
  let g = game;
  for (const p of g.players) {
    const r = applyAction(g, { type: ACTIONS.CONFIRM_ROLE, playerId: p.id });
    expect(r.ok).toBe(true);
    g = r.value;
  }
  return g;
}

describe("game flow / state machine", () => {
  it("starts in role reveal then moves to night after all confirmations", () => {
    let g = startedGame(6);
    expect(g.phase).toBe(PHASES.ROLE_REVEAL);
    g = confirmAll(g);
    expect(g.phase).toBe(PHASES.NIGHT_MAFIA);
    expect(g.round).toBe(1);
  });

  it("mafia cannot target self or partner", () => {
    let g = confirmAll(startedGame(8, EDITIONS.SIMPLE)); // 2 mafia
    const mafia = playersByRole(g, ROLE_IDS.MAFIA);
    expect(mafia).toHaveLength(2);

    const self = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia[0].id, targetId: mafia[0].id });
    expect(self.ok).toBe(false);
    expect(self.error.code).toBe("INVALID_TARGET");

    const partner = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia[0].id, targetId: mafia[1].id });
    expect(partner.ok).toBe(false);
    expect(partner.error.code).toBe("INVALID_TARGET");
  });

  it("mafia selection can change until locked", () => {
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const civs = playersByRole(g, ROLE_IDS.CIVILIAN);
    let r = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[0].id });
    expect(r.ok).toBe(true);
    g = r.value;
    r = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[1].id });
    expect(r.ok).toBe(true);
    g = r.value;
    const kill = g.night.kills.find((k) => k.mafiaId === mafia.id);
    expect(kill.targetId).toBe(civs[1].id);
    expect(kill.locked).toBe(false);
  });

  it("mafia cannot change selection after lock", () => {
    let g = confirmAll(startedGame(8, EDITIONS.SIMPLE)); // 2 mafia so phase stays in NIGHT_MAFIA
    const mafia = playersByRole(g, ROLE_IDS.MAFIA);
    const civs = playersByRole(g, ROLE_IDS.CIVILIAN);
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia[0].id, targetId: civs[0].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia[0].id }).value;
    // mafia[1] has not locked, so phase is still NIGHT_MAFIA
    expect(g.phase).toBe(PHASES.NIGHT_MAFIA);
    const r = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia[0].id, targetId: civs[1].id });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("ACTION_LOCKED");
  });

  it("lock requires a selected target", () => {
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const r = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("NO_TARGET");
  });

  it("selected but unlocked at timeout counts as locked (kill happens)", () => {
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const target = playersByRole(g, ROLE_IDS.CIVILIAN)[0];
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: target.id }).value;
    // timeout / advance without lock
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
    expect(g.phase).toBe(PHASES.NIGHT_DOCTOR);
    // doctor skips by advancing
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // resolve dawn
    expect(g.phase === PHASES.DAWN || g.phase === PHASES.GAME_OVER).toBe(true);
    const dead = g.players.find((p) => p.id === target.id);
    expect(dead.alive).toBe(false);
    expect(g.log).toContainEqual(expect.objectContaining({ type: EVENT_TYPES.ELIMINATED, playerId: target.id }));
  });

  it("no selection at mafia timeout means no kill", () => {
    let g = confirmAll(startedGame(6));
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // mafia timeout, no selection
    expect(g.phase).toBe(PHASES.NIGHT_DOCTOR);
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // doctor timeout/no save
    const nobody = g.log.find((e) => e.type === EVENT_TYPES.NOBODY_DIED);
    expect(nobody).toBeTruthy();
  });

  it("doctor can save anyone including self; no selection means no save", () => {
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const doctor = playersByRole(g, ROLE_IDS.DOCTOR)[0];
    const civ = playersByRole(g, ROLE_IDS.CIVILIAN)[0];
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civ.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value; // -> NIGHT_DOCTOR
    expect(g.phase).toBe(PHASES.NIGHT_DOCTOR);

    // self save is legal
    const selfSave = applyAction(g, { type: ACTIONS.NIGHT_SAVE, playerId: doctor.id, targetId: doctor.id });
    expect(selfSave.ok).toBe(true);

    // but do no save this time (timeout) -> civ dies
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
    expect(g.players.find((p) => p.id === civ.id).alive).toBe(false);
  });

  it("doctor can save same person on consecutive nights", () => {
    // build a controlled game where doctor survives and same target can be saved twice
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const doctor = playersByRole(g, ROLE_IDS.DOCTOR)[0];
    const civs = playersByRole(g, ROLE_IDS.CIVILIAN);
    // night 1: mafia attacks civ0, doctor saves civ0
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[0].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_SAVE, playerId: doctor.id, targetId: civs[0].id }).value;
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // resolve
    expect(g.players.find((p) => p.id === civs[0].id).alive).toBe(true);

    // proceed to next night
    if (g.phase === PHASES.DAWN) g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // discussion
    if (g.phase === PHASES.DISCUSSION) g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // vote
    // everyone abstains
    for (const p of g.players.filter((p) => p.alive)) {
      const r = applyAction(g, { type: ACTIONS.VOTE_CAST, playerId: p.id, targetId: null });
      g = r.value;
    }
    // after tie/abstain -> VOTE_RESULT then advance to night
    expect(g.phase).toBe(PHASES.VOTE_RESULT);
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
    expect(g.phase).toBe(PHASES.NIGHT_MAFIA);
    // night 2: save same person again
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[0].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    const save2 = applyAction(g, { type: ACTIONS.NIGHT_SAVE, playerId: doctor.id, targetId: civs[0].id });
    expect(save2.ok).toBe(true);
  });

  it("§8.6 doctor is dead: doctor phase is skipped", () => {
    // Craft state: doctor already dead going into night.
    let g = confirmAll(startedGame(6));
    // Kill doctor during a night: mafia targets doctor, doctor doesn't save self
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const doctor = playersByRole(g, ROLE_IDS.DOCTOR)[0];
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: doctor.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    expect(g.phase).toBe(PHASES.NIGHT_DOCTOR);
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // doctor no-save/timeout
    expect(g.players.find((p) => p.id === doctor.id).alive).toBe(false);

    // move to next night
    if (g.phase === PHASES.DAWN) g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
    if (g.phase === PHASES.DISCUSSION) g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
    for (const p of g.players.filter((p) => p.alive)) {
      g = applyAction(g, { type: ACTIONS.VOTE_CAST, playerId: p.id, targetId: null }).value;
    }
    if (g.phase === PHASES.VOTE_RESULT) g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
    expect(g.phase).toBe(PHASES.NIGHT_MAFIA);

    // now mafia acts; after mafia lock/timeout it should skip doctor phase
    const mafiaAlive = livingByRole(g, ROLE_IDS.MAFIA)[0];
    const target = g.players.find((p) => p.alive && p.roleId === ROLE_IDS.CIVILIAN);
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafiaAlive.id, targetId: target.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafiaAlive.id }).value;
    // Should have skipped NIGHT_DOCTOR and resolved to DAWN (or GAME_OVER)
    expect(g.phase).not.toBe(PHASES.NIGHT_DOCTOR);
    expect([PHASES.DAWN, PHASES.GAME_OVER]).toContain(g.phase);
  });

  it("§8.8 mafia reach parity at dawn: game ends before discussion", () => {
    // 6 players: 1 mafia, 1 doctor, 4 civs. Kill civs until 1v1 at dawn.
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const doctor = playersByRole(g, ROLE_IDS.DOCTOR)[0];
    const civs = playersByRole(g, ROLE_IDS.CIVILIAN);

    // Night 1: kill civ0
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[0].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // doctor no save -> dawn
    // 1 mafia, 1 doc, 3 civs alive = 4 others vs 1 mafia, no win
    expect(g.phase).toBe(PHASES.DAWN);
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // discussion
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // vote

    // vote out nobody (abstain) - still no parity
    for (const p of g.players.filter((p) => p.alive)) {
      g = applyAction(g, { type: ACTIONS.VOTE_CAST, playerId: p.id, targetId: null }).value;
    }
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // next night

    // Night 2: kill civ1
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[1].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
    if (g.phase === PHASES.DAWN) { g = applyAction(g, { type: ACTIONS.ADVANCE }).value; g = applyAction(g, { type: ACTIONS.ADVANCE }).value; }
    for (const p of g.players.filter((p) => p.alive)) {
      if (g.phase === PHASES.VOTE) g = applyAction(g, { type: ACTIONS.VOTE_CAST, playerId: p.id, targetId: null }).value;
    }
    if (g.phase === PHASES.VOTE_RESULT) g = applyAction(g, { type: ACTIONS.ADVANCE }).value;

    // Night 3: kill civ2 -> leaves mafia + doctor + civ3 = 1 vs 2 (no). need one more.
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[2].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
    if (g.phase === PHASES.DAWN) { g = applyAction(g, { type: ACTIONS.ADVANCE }).value; g = applyAction(g, { type: ACTIONS.ADVANCE }).value; }
    for (const p of g.players.filter((p) => p.alive)) {
      if (g.phase === PHASES.VOTE) g = applyAction(g, { type: ACTIONS.VOTE_CAST, playerId: p.id, targetId: null }).value;
    }
    if (g.phase === PHASES.VOTE_RESULT) g = applyAction(g, { type: ACTIONS.ADVANCE }).value;

    // Night 4: kill civ3 -> leaves mafia + doctor = 1 vs 1 => mafia wins at dawn
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[3].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // doctor no save, resolve dawn

    expect(g.phase).toBe(PHASES.GAME_OVER);
    expect(g.winner).toBe(WINNER.MAFIA);
    expect(g.log.some((e) => e.type === EVENT_TYPES.GAME_OVER && e.endedAtPhase === "DAWN")).toBe(true);
    // ensure we did NOT go to discussion
    // (phase is GAME_OVER so discussion never happened after this dawn)
  });

  it("win is checked after every vote (town can win by voting out mafia)", () => {
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    // get to vote quickly
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // mafia timeout (no kill)
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // doctor timeout -> dawn
    expect(g.phase).toBe(PHASES.DAWN);
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // discussion
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // vote
    // everyone votes mafia
    for (const p of g.players.filter((p) => p.alive)) {
      const target = p.id === mafia.id ? g.players.find((x) => x.alive && x.id !== mafia.id).id : mafia.id;
      g = applyAction(g, { type: ACTIONS.VOTE_CAST, playerId: p.id, targetId: target }).value;
    }
    expect(g.phase).toBe(PHASES.GAME_OVER);
    expect(g.winner).toBe(WINNER.TOWN);
    expect(g.log.some((e) => e.type === EVENT_TYPES.GAME_OVER && e.endedAtPhase === "VOTE")).toBe(true);
  });

  it("§8.2 (engine flow) both mafia pick grandma -> both removed -> town wins at dawn", () => {
    let g = confirmAll(startedGame(8, EDITIONS.GRANDMA)); // 2 mafia, 1 doctor, 1 grandma, 4 civs
    const mafias = playersByRole(g, ROLE_IDS.MAFIA);
    const grandma = playersByRole(g, ROLE_IDS.GRANDMA)[0];
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafias[0].id, targetId: grandma.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafias[1].id, targetId: grandma.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafias[0].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafias[1].id }).value; // locks trigger advance
    // doctor phase then resolve (doctor alive)
    if (g.phase === PHASES.NIGHT_DOCTOR) {
      g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
    }
    expect(g.phase).toBe(PHASES.GAME_OVER);
    expect(g.winner).toBe(WINNER.TOWN);
    expect(g.players.find((p) => p.id === mafias[0].id).alive).toBe(false);
    expect(g.players.find((p) => p.id === mafias[1].id).alive).toBe(false);
  });

  it("§8.9 (engine-side) disconnected/missing player does not block: timeout resolves night", () => {
    let g = confirmAll(startedGame(6));
    // no actions at all from mafia or doctor (simulating disconnect) - advance resolves
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // mafia timeout
    expect(g.phase).toBe(PHASES.NIGHT_DOCTOR);
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // doctor timeout
    expect([PHASES.DAWN, PHASES.GAME_OVER]).toContain(g.phase);
    // game progressed without the disconnected player's action
    expect(g.log.some((e) => e.type === EVENT_TYPES.NOBODY_DIED)).toBe(true);
  });

  it("dead players cannot perform night actions or votes", () => {
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const civ = playersByRole(g, ROLE_IDS.CIVILIAN)[0];
    // kill civ
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civ.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // doctor timeout -> dawn
    expect(g.players.find((p) => p.id === civ.id).alive).toBe(false);
    if (g.phase === PHASES.DAWN) g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
    if (g.phase === PHASES.DISCUSSION) g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
    const r = applyAction(g, { type: ACTIONS.VOTE_CAST, playerId: civ.id, targetId: mafia.id });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("NOT_ALIVE");
  });

  it("full 6-player simple game can complete with no manual host intervention beyond advances", () => {
    let g = confirmAll(startedGame(6, EDITIONS.SIMPLE));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const doctor = playersByRole(g, ROLE_IDS.DOCTOR)[0];
    const civs = playersByRole(g, ROLE_IDS.CIVILIAN);

    // Night 1: kill civ0, doctor saves civ1 (wasted) -> civ0 dies
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[0].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_SAVE, playerId: doctor.id, targetId: civs[1].id }).value;
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
    expect(g.phase).toBe(PHASES.DAWN);
    expect(g.players.find((p) => p.id === civs[0].id).alive).toBe(false);

    // Day 1: discuss then vote out mafia
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // DISCUSSION
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // VOTE
    for (const p of g.players.filter((p) => p.alive)) {
      const target = p.id === mafia.id ? doctor.id : mafia.id;
      g = applyAction(g, { type: ACTIONS.VOTE_CAST, playerId: p.id, targetId: target }).value;
    }
    expect(g.phase).toBe(PHASES.GAME_OVER);
    expect(g.winner).toBe(WINNER.TOWN);
  });
});
