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

// Advance DAWN -> DISCUSSION -> VOTE -> VOTE_RESULT (everyone abstains)
// -> next NIGHT_MAFIA.
function passDayWithAbstentions(game) {
  let g = game;
  if (g.phase === PHASES.DAWN) g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
  if (g.phase === PHASES.DISCUSSION) g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
  for (const p of g.players.filter((p) => p.alive)) {
    g = applyAction(g, { type: ACTIONS.VOTE_CAST, playerId: p.id, targetId: null }).value;
    if (g.phase !== PHASES.VOTE) break;
  }
  if (g.phase === PHASES.VOTE) {
    // still open (some player has not abstained) - force resolve via advance
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
  }
  if (g.phase === PHASES.VOTE_RESULT) {
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value;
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

  it("doctor confirmation resolves the night immediately instead of waiting for the timer", () => {
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const doctor = playersByRole(g, ROLE_IDS.DOCTOR)[0];
    const civ = playersByRole(g, ROLE_IDS.CIVILIAN)[0];

    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civ.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_SAVE, playerId: doctor.id, targetId: civ.id }).value;
    expect(g.phase).toBe(PHASES.NIGHT_DOCTOR);

    g = applyAction(g, { type: ACTIONS.NIGHT_SAVE_LOCK, playerId: doctor.id }).value;
    expect(g.phase).toBe(PHASES.DAWN);
    expect(g.players.find((p) => p.id === civ.id).alive).toBe(true);
    expect(g.log).toContainEqual({ type: EVENT_TYPES.ATTACKED_BUT_SAVED, playerId: civ.id, round: 1 });
  });

  it("only the doctor can finish the doctor phase", () => {
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const civ = playersByRole(g, ROLE_IDS.CIVILIAN)[0];
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civ.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    const r = applyAction(g, { type: ACTIONS.NIGHT_SAVE_LOCK, playerId: mafia.id });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("WRONG_ROLE");
  });

  it("doctor cannot save the target saved last night", () => {
    // Night 1: mafia attacks civs[0]; the doctor saves civs[0].
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const doctor = playersByRole(g, ROLE_IDS.DOCTOR)[0];
    const civs = playersByRole(g, ROLE_IDS.CIVILIAN);
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[0].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_SAVE, playerId: doctor.id, targetId: civs[0].id }).value;
    g = applyAction(g, { type: ACTIONS.ADVANCE }).value; // resolve
    expect(g.players.find((p) => p.id === civs[0].id).alive).toBe(true);
    expect(g.lastSaveTargetId).toBe(civs[0].id);

    // Day passes with abstentions, ending on the next night.
    g = passDayWithAbstentions(g);
    expect(g.phase).toBe(PHASES.NIGHT_MAFIA);

    // Night 2: saving civs[0] again is rejected; saving civs[1] is fine.
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[1].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    const again = applyAction(g, { type: ACTIONS.NIGHT_SAVE, playerId: doctor.id, targetId: civs[0].id });
    expect(again.ok).toBe(false);
    expect(again.error.code).toBe("INVALID_TARGET");
    const other = applyAction(g, { type: ACTIONS.NIGHT_SAVE, playerId: doctor.id, targetId: civs[1].id });
    expect(other.ok).toBe(true);
  });

  it("doctor can save someone else after saving themselves the night before", () => {
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const doctor = playersByRole(g, ROLE_IDS.DOCTOR)[0];
    const civs = playersByRole(g, ROLE_IDS.CIVILIAN);

    // Night 1: mafia attacks civs[0]; the doctor saves themselves.
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[0].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_SAVE, playerId: doctor.id, targetId: doctor.id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_SAVE_LOCK, playerId: doctor.id }).value;
    expect(g.phase).toBe(PHASES.DAWN);
    expect(g.players.find((p) => p.id === doctor.id).alive).toBe(true);
    expect(g.lastSaveTargetId).toBe(doctor.id);

    // Day passes with abstentions, ending on the next night.
    g = passDayWithAbstentions(g);
    expect(g.phase).toBe(PHASES.NIGHT_MAFIA);

    // Night 2: saving the same person (self) is rejected; saving
    // someone else is allowed.
    g = applyAction(g, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId: civs[1].id }).value;
    g = applyAction(g, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
    expect(g.phase).toBe(PHASES.NIGHT_DOCTOR);

    const blocked = applyAction(g, { type: ACTIONS.NIGHT_SAVE, playerId: doctor.id, targetId: doctor.id });
    expect(blocked.ok).toBe(false);
    expect(blocked.error.code).toBe("INVALID_TARGET");

    const other = applyAction(g, { type: ACTIONS.NIGHT_SAVE, playerId: doctor.id, targetId: civs[1].id });
    expect(other.ok).toBe(true);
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

  it("§8.8 parity no longer ends the game: play continues until every town player is eliminated", () => {
    // 6 players: 1 mafia, 1 doctor, 4 civs.
    let g = confirmAll(startedGame(6));
    const mafia = playersByRole(g, ROLE_IDS.MAFIA)[0];
    const doctor = playersByRole(g, ROLE_IDS.DOCTOR)[0];
    const civs = playersByRole(g, ROLE_IDS.CIVILIAN);

    function passDay(game) {
      game = applyAction(game, { type: ACTIONS.ADVANCE }).value; // dawn -> discussion
      game = applyAction(game, { type: ACTIONS.ADVANCE }).value; // discussion -> vote
      for (const p of game.players.filter((p) => p.alive)) {
        game = applyAction(game, { type: ACTIONS.VOTE_CAST, playerId: p.id, targetId: null }).value;
      }
      expect(game.phase).toBe(PHASES.VOTE_RESULT);
      return applyAction(game, { type: ACTIONS.ADVANCE }).value; // vote result -> next night
    }

    function killAtNight(game, targetId) {
      game = applyAction(game, { type: ACTIONS.NIGHT_SELECT, playerId: mafia.id, targetId }).value;
      game = applyAction(game, { type: ACTIONS.NIGHT_LOCK, playerId: mafia.id }).value;
      expect(game.phase).toBe(PHASES.NIGHT_DOCTOR);
      return applyAction(game, { type: ACTIONS.NIGHT_SAVE_LOCK, playerId: doctor.id }).value;
    }

    for (const civ of civs.slice(0, 3)) {
      g = killAtNight(g, civ.id);
      expect(g.phase).toBe(PHASES.DAWN);
      g = passDay(g);
      expect(g.phase).toBe(PHASES.NIGHT_MAFIA);
    }

    // 1 Mafia vs 1 Doctor: parity. The old rules ended the game here; the
    // table now keeps playing, so the Doctor still gets a vote.
    g = killAtNight(g, civs[3].id);
    expect(g.phase).toBe(PHASES.DAWN);
    expect(g.winner).toBe(null);
    expect(g.players.filter((p) => p.alive)).toHaveLength(2);

    g = passDay(g);
    expect(g.phase).toBe(PHASES.NIGHT_MAFIA);

    // With no town members left after this night, Mafia finally wins.
    g = killAtNight(g, doctor.id);
    expect(g.phase).toBe(PHASES.GAME_OVER);
    expect(g.winner).toBe(WINNER.MAFIA);
    expect(g.log.some((e) => e.type === EVENT_TYPES.GAME_OVER && e.endedAtPhase === "DAWN")).toBe(true);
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

  it("treats a repeated role confirmation as a no-op", () => {
    const game = startedGame(6);
    const first = applyAction(game, { type: ACTIONS.CONFIRM_ROLE, playerId: "p1" });
    expect(first.ok).toBe(true);
    expect(first.value).not.toBe(game);

    const second = applyAction(first.value, { type: ACTIONS.CONFIRM_ROLE, playerId: "p1" });
    expect(second.ok).toBe(true);
    expect(second.value).toBe(first.value); // no state change, no rebroadcast
    expect(second.value.phase).toBe(PHASES.ROLE_REVEAL);

    let next = second.value;
    for (const player of next.players.slice(1)) {
      next = applyAction(next, { type: ACTIONS.CONFIRM_ROLE, playerId: player.id }).value;
    }
    expect(next.phase).toBe(PHASES.NIGHT_MAFIA);
  });
});
