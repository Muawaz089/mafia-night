import { describe, expect, it } from "vitest";
import { EVENT_TYPES, PHASES } from "../../shared/events.js";
import { ROLE_IDS } from "../../server/engine/roles.js";
import { ACTIONS, applyAction } from "../../server/engine/game.js";

function voteState() {
  return {
    code: "ROOM",
    edition: "simple",
    phase: PHASES.VOTE,
    round: 1,
    players: [
      { id: "m1", name: "M1", roleId: ROLE_IDS.MAFIA, alive: true },
      { id: "d1", name: "D1", roleId: ROLE_IDS.DOCTOR, alive: true },
      { id: "c1", name: "C1", roleId: ROLE_IDS.CIVILIAN, alive: true },
      { id: "c2", name: "C2", roleId: ROLE_IDS.CIVILIAN, alive: true },
    ],
    night: { kills: [], save: null },
    votes: {},
    log: [],
    settings: {},
    roleConfirmations: {},
    winner: null,
  };
}

describe("voting", () => {
  it("a living player can vote for another living player", () => {
    const r = applyAction(voteState(), { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: "m1" });
    expect(r.ok).toBe(true);
    expect(r.value.votes.d1).toBe("m1");
  });

  it("rejects self-vote", () => {
    const r = applyAction(voteState(), { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: "d1" });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("INVALID_TARGET");
  });

  it("self-votes never count toward the tally even if present in state", () => {
    let s = voteState();
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: "m1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c1", targetId: "m1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c2", targetId: "c1" }).value;
    // Simulate a stale/corrupt self-vote entry that bypassed cast validation.
    s = { ...s, votes: { ...s.votes, m1: "m1" } };
    const r = applyAction(s, { type: ACTIONS.ADVANCE });
    expect(r.ok).toBe(true);
    const voteResult = r.value.log.find((e) => e.type === EVENT_TYPES.VOTE_RESULT);
    expect(voteResult.totals).toEqual({ m1: 2, c1: 1 });
    expect(voteResult.eliminatedId).toBe("m1");
  });

  it("allows abstaining (null target)", () => {
    const r = applyAction(voteState(), { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: null });
    expect(r.ok).toBe(true);
    expect(r.value.votes.d1).toBe(null);
  });

  it("rejects votes from dead players", () => {
    const s = voteState();
    s.players.find((p) => p.id === "c2").alive = false;
    const r = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c2", targetId: "m1" });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("NOT_ALIVE");
  });

  it("rejects votes for dead targets", () => {
    const s = voteState();
    s.players.find((p) => p.id === "c2").alive = false;
    const r = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: "c2" });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("INVALID_TARGET");
  });

  it("§8.10 tied vote eliminates nobody and shows totals", () => {
    let s = voteState();
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "m1", targetId: "c1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: "c1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c1", targetId: "m1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c2", targetId: "m1" }).value; // tie 2-2
    expect(s.phase).toBe(PHASES.VOTE_RESULT);
    const voteResult = s.log.find((e) => e.type === EVENT_TYPES.VOTE_RESULT);
    expect(voteResult).toBeTruthy();
    expect(voteResult.totals).toEqual({ c1: 2, m1: 2 });
    expect(voteResult.eliminatedId).toBe(null);
    expect(s.players.every((p) => p.alive)).toBe(true);
  });

  it("§8.10 all abstaining eliminates nobody", () => {
    let s = voteState();
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "m1", targetId: null }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: null }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c1", targetId: null }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c2", targetId: null }).value;
    expect(s.phase).toBe(PHASES.VOTE_RESULT);
    const voteResult = s.log.find((e) => e.type === EVENT_TYPES.VOTE_RESULT);
    expect(voteResult.eliminatedId).toBe(null);
    expect(voteResult.totals).toEqual({});
    expect(s.players.every((p) => p.alive)).toBe(true);
  });

  it("player with most votes is eliminated and card is public (role remains on player)", () => {
    let s = voteState();
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: "m1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c1", targetId: "m1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c2", targetId: "d1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "m1", targetId: "d1" }).value; // tie 2-2
    // resolve as tie; now make clear winner
    s = { ...voteState(), phase: PHASES.VOTE, votes: {} };
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: "m1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c1", targetId: "m1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c2", targetId: "m1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "m1", targetId: "c2" }).value;
    const m1 = s.players.find((p) => p.id === "m1");
    expect(m1.alive).toBe(false);
    expect(m1.roleId).toBe(ROLE_IDS.MAFIA); // card/revealed identity remains on player
    const voteResult = s.log.find((e) => e.type === EVENT_TYPES.VOTE_RESULT);
    expect(voteResult.totals).toEqual({ m1: 3, c2: 1 });
    expect(voteResult.eliminatedId).toBe("m1");
  });

  it("a non-Mafia top target is not eliminated (only Mafia can be voted out)", () => {
    let s = voteState();
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: "c1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c2", targetId: "c1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "m1", targetId: "d1" }).value;
    // c1 has the top count (2) but is a Civilian, so nobody is eliminated.
    expect(s.phase).toBe(PHASES.VOTE);
    const r = applyAction(s, { type: ACTIONS.ADVANCE });
    expect(r.ok).toBe(true);
    const next = r.value;
    expect(next.phase).toBe(PHASES.VOTE_RESULT);
    const voteResult = next.log.find((e) => e.type === EVENT_TYPES.VOTE_RESULT);
    expect(voteResult.eliminatedId).toBe(null);
    expect(next.players.find((p) => p.id === "c1").alive).toBe(true);
  });

  it("only living players are required to vote for completion", () => {
    let s = voteState();
    s.players.find((p) => p.id === "c2").alive = false;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "m1", targetId: "d1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: "m1" }).value;
    expect(s.phase).toBe(PHASES.VOTE); // c1 still hasn't voted
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "c1", targetId: "m1" }).value;
    expect(s.phase).not.toBe(PHASES.VOTE);
  });

  it("timer/advance resolves vote with missing votes treated as abstentions", () => {
    let s = voteState();
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "m1", targetId: "c1" }).value;
    s = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: "c1" }).value;
    // c1, c2 did not vote (disconnect/timeout) -> abstain by absence
    const r = applyAction(s, { type: ACTIONS.ADVANCE });
    expect(r.ok).toBe(true);
    const next = r.value;
    const voteResult = next.log.find((e) => e.type === EVENT_TYPES.VOTE_RESULT);
    expect(voteResult.totals).toEqual({ c1: 2 });
    // Only Mafia players can be voted out, so a top target that is a
    // Civilian means nobody is eliminated.
    expect(voteResult.eliminatedId).toBe(null);
    expect(next.players.find((p) => p.id === "c1").alive).toBe(true);
  });

  it("rejects voting outside VOTE phase", () => {
    const s = { ...voteState(), phase: PHASES.DISCUSSION };
    const r = applyAction(s, { type: ACTIONS.VOTE_CAST, playerId: "d1", targetId: "m1" });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe("INVALID_PHASE");
  });
});
