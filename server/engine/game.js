import { EDITIONS, EVENT_TYPES, PHASES, TEAMS } from "../../shared/events.js";
import { ROLE_IDS, teamOf } from "./roles.js";
import { addPlayer, createGame, emptyNight, err, ok, startGame } from "./setup.js";
import { resolveNight } from "./resolveNight.js";
import { WINNER, checkWin } from "./winCheck.js";

export { createGame, addPlayer, startGame, WINNER };

export const ACTIONS = Object.freeze({
  CREATE_GAME: "CREATE_GAME",
  ADD_PLAYER: "ADD_PLAYER",
  START_GAME: "START_GAME",
  CONFIRM_ROLE: "CONFIRM_ROLE",
  ADVANCE: "ADVANCE", // server/timer-driven phase advance
  NIGHT_SELECT: "NIGHT_SELECT",
  NIGHT_LOCK: "NIGHT_LOCK",
  NIGHT_SAVE: "NIGHT_SAVE",
  NIGHT_SAVE_LOCK: "NIGHT_SAVE_LOCK",
  VOTE_CAST: "VOTE_CAST",
});

export function applyAction(state, action) {
  if (!action || typeof action.type !== "string") {
    return err("INVALID_ACTION", "Action type is required.");
  }
  switch (action.type) {
    case ACTIONS.CREATE_GAME:
      return createGame(action);
    case ACTIONS.ADD_PLAYER:
      return addPlayer(state, action);
    case ACTIONS.START_GAME:
      return startGame(state, action);
    case ACTIONS.CONFIRM_ROLE:
      return confirmRole(state, action);
    case ACTIONS.ADVANCE:
      return advance(state, action);
    case ACTIONS.NIGHT_SELECT:
      return nightSelect(state, action);
    case ACTIONS.NIGHT_LOCK:
      return nightLock(state, action);
    case ACTIONS.NIGHT_SAVE:
      return nightSave(state, action);
    case ACTIONS.NIGHT_SAVE_LOCK:
      return nightSaveLock(state, action);
    case ACTIONS.VOTE_CAST:
      return voteCast(state, action);
    default:
      return err("UNKNOWN_ACTION", `Unknown action: ${action.type}`);
  }
}

function confirmRole(state, action) {
  if (state.phase !== PHASES.ROLE_REVEAL) {
    return err("INVALID_PHASE", "Role confirmation is only allowed during role reveal.");
  }
  const player = getPlayer(state, action.playerId);
  if (!player) return err("UNKNOWN_PLAYER", "Player not found.");
  // A confirmation is idempotent. Returning the same state tells the room
  // layer to skip rebroadcasting, which prevents confirm/update feedback loops.
  if (state.roleConfirmations?.[player.id]) return ok(state);
  const roleConfirmations = { ...state.roleConfirmations, [player.id]: true };
  let next = { ...state, roleConfirmations };
  if (allPlayersConfirmed(next)) {
    next = startNight(next);
  }
  return ok(next);
}

function allPlayersConfirmed(state) {
  return state.players.length > 0 && state.players.every((p) => state.roleConfirmations[p.id]);
}

function startNight(state) {
  const round = state.round || 1;
  const mafiaIds = alivePlayersWithRole(state, ROLE_IDS.MAFIA).map((p) => p.id);
  const kills = mafiaIds.map((id) => ({ mafiaId: id, targetId: null, locked: false }));
  return {
    ...state,
    phase: PHASES.NIGHT_MAFIA,
    round,
    night: { kills, save: null },
    votes: {},
  };
}

function nightSelect(state, action) {
  if (state.phase !== PHASES.NIGHT_MAFIA) {
    return err("INVALID_PHASE", "Mafia selection is only allowed during mafia night phase.");
  }
  const actor = getPlayer(state, action.playerId);
  if (!actor) return err("UNKNOWN_PLAYER", "Player not found.");
  if (!actor.alive) return err("NOT_ALIVE", "Dead players cannot act.");
  if (actor.roleId !== ROLE_IDS.MAFIA) return err("WRONG_ROLE", "Only Mafia can select a night target.");

  const kill = getKillForMafia(state, actor.id);
  if (!kill) return err("INVALID_ACTOR", "Mafia has no night action slot.");
  if (kill.locked) return err("ACTION_LOCKED", "Kill selection is locked.");

  const target = getPlayer(state, action.targetId);
  if (!target) return err("UNKNOWN_TARGET", "Target not found.");
  if (!target.alive) return err("INVALID_TARGET", "Target must be alive.");
  if (target.id === actor.id) return err("INVALID_TARGET", "Mafia cannot target themselves.");
  if (target.roleId === ROLE_IDS.MAFIA) return err("INVALID_TARGET", "Mafia cannot target their partner.");

  const kills = state.night.kills.map((k) =>
    k.mafiaId === actor.id ? { ...k, targetId: target.id } : k
  );
  let next = { ...state, night: { ...state.night, kills } };
  next = maybeAdvanceAfterMafia(next);
  return ok(next);
}

function nightLock(state, action) {
  if (state.phase !== PHASES.NIGHT_MAFIA) {
    return err("INVALID_PHASE", "Mafia lock is only allowed during mafia night phase.");
  }
  const actor = getPlayer(state, action.playerId);
  if (!actor) return err("UNKNOWN_PLAYER", "Player not found.");
  if (!actor.alive) return err("NOT_ALIVE", "Dead players cannot act.");
  if (actor.roleId !== ROLE_IDS.MAFIA) return err("WRONG_ROLE", "Only Mafia can lock a kill.");

  const kill = getKillForMafia(state, actor.id);
  if (!kill) return err("INVALID_ACTOR", "Mafia has no night action slot.");
  if (!kill.targetId) return err("NO_TARGET", "Select a target before locking.");
  if (kill.locked) return err("ACTION_LOCKED", "Kill selection is already locked.");

  const kills = state.night.kills.map((k) =>
    k.mafiaId === actor.id ? { ...k, locked: true } : k
  );
  let next = { ...state, night: { ...state.night, kills } };
  next = maybeAdvanceAfterMafia(next);
  return ok(next);
}

function maybeAdvanceAfterMafia(state) {
  const aliveMafia = alivePlayersWithRole(state, ROLE_IDS.MAFIA);
  if (aliveMafia.length === 0) {
    // Should not happen in normal play, but keep engine total.
    return advanceFromMafia(state);
  }
  const allLocked = aliveMafia.every((m) => {
    const kill = getKillForMafia(state, m.id);
    return kill && kill.locked;
  });
  if (allLocked) return advanceFromMafia(state);
  return state;
}

function nightSave(state, action) {
  if (state.phase !== PHASES.NIGHT_DOCTOR) {
    return err("INVALID_PHASE", "Doctor save is only allowed during doctor night phase.");
  }
  const actor = getPlayer(state, action.playerId);
  if (!actor) return err("UNKNOWN_PLAYER", "Player not found.");
  if (!actor.alive) return err("NOT_ALIVE", "Dead players cannot act.");
  if (actor.roleId !== ROLE_IDS.DOCTOR) return err("WRONG_ROLE", "Only the Doctor can save.");

  const target = getPlayer(state, action.targetId);
  if (!target) return err("UNKNOWN_TARGET", "Target not found.");
  if (!target.alive) return err("INVALID_TARGET", "Target must be alive.");
  // Without this restriction a Doctor could keep saving the same target
  // forever, votes could stall at a tie, and the game could never reach an
  // ending (e.g. a 1 Mafia vs 1 Doctor endgame).
  if (state.lastSaveTargetId === target.id) {
    return err("INVALID_TARGET", "The Doctor cannot save the same person on two consecutive nights.");
  }

  return ok({
    ...state,
    night: { ...state.night, save: { doctorId: actor.id, targetId: target.id } },
  });
}

/**
 * The Doctor confirms their save (or chooses to finish without one) and the
 * night resolves immediately. Without this, the table has to sit through the
 * rest of the Doctor timer even though the Doctor has already decided.
 */
function nightSaveLock(state, action) {
  if (state.phase !== PHASES.NIGHT_DOCTOR) {
    return err("INVALID_PHASE", "Doctor save can only be locked during doctor night phase.");
  }
  const actor = getPlayer(state, action.playerId);
  if (!actor) return err("UNKNOWN_PLAYER", "Player not found.");
  if (!actor.alive) return err("NOT_ALIVE", "Dead players cannot act.");
  if (actor.roleId !== ROLE_IDS.DOCTOR) return err("WRONG_ROLE", "Only the Doctor can finish the night.");
  return ok(resolveDawn(state));
}

function voteCast(state, action) {
  if (state.phase !== PHASES.VOTE) {
    return err("INVALID_PHASE", "Voting is only allowed during vote phase.");
  }
  const actor = getPlayer(state, action.playerId);
  if (!actor) return err("UNKNOWN_PLAYER", "Player not found.");
  if (!actor.alive) return err("NOT_ALIVE", "Dead players cannot vote.");

  const targetId = action.targetId === undefined ? null : action.targetId;
  if (targetId !== null) {
    const target = getPlayer(state, action.targetId);
    if (!target) return err("UNKNOWN_TARGET", "Target not found.");
    if (!target.alive) return err("INVALID_TARGET", "Target must be alive.");
    if (target.id === actor.id) return err("INVALID_TARGET", "Self-vote is not allowed.");
  }

  const votes = { ...state.votes, [actor.id]: targetId };
  let next = { ...state, votes };
  if (allLivingVoted(next)) {
    next = resolveVote(next);
  }
  return ok(next);
}

function allLivingVoted(state) {
  const living = state.players.filter((p) => p.alive);
  return living.length > 0 && living.every((p) => Object.prototype.hasOwnProperty.call(state.votes, p.id));
}

function resolveVote(state) {
  const livingIds = new Set(state.players.filter((p) => p.alive).map((p) => p.id));
  const totals = {};
  for (const voterId of Object.keys(state.votes)) {
    if (!livingIds.has(voterId)) continue;
    const targetId = state.votes[voterId];
    if (targetId == null) continue;
    // Self-votes never count, even if a stale/corrupt entry bypassed cast
    // validation (voteCast rejects them at the door).
    if (targetId === voterId) continue;
    if (!livingIds.has(targetId)) continue;
    totals[targetId] = (totals[targetId] || 0) + 1;
  }

  // Only Mafia players can be voted out: a non-Mafia top target means the
  // vote passes without eliminating anyone.
  let eliminatedId = null;
  const entries = Object.entries(totals);
  if (entries.length > 0) {
    let max = -1;
    for (const [, count] of entries) if (count > max) max = count;
    const top = entries.filter(([, count]) => count === max).map(([id]) => id);
    if (top.length === 1) {
      const topTarget = state.players.find((p) => p.id === top[0]);
      if (topTarget && topTarget.alive && topTarget.roleId === ROLE_IDS.MAFIA) {
        eliminatedId = top[0];
      }
    }
  }

  let players = state.players.map((p) => ({ ...p }));
  const events = [];
  if (eliminatedId) {
    const target = players.find((p) => p.id === eliminatedId);
    if (target && target.alive) {
      target.alive = false;
      events.push({ type: EVENT_TYPES.ELIMINATED, playerId: eliminatedId, cause: "VOTE", round: state.round });
    }
  }
  events.push({ type: EVENT_TYPES.VOTE_RESULT, totals, eliminatedId, round: state.round });

  let next = {
    ...state,
    players,
    log: [...state.log, ...events],
  };

  const winner = checkWin(next);
  if (winner) {
    return finishGame(next, winner, "VOTE");
  }
  return { ...next, phase: PHASES.VOTE_RESULT };
}

function advance(state) {
  switch (state.phase) {
    case PHASES.ROLE_REVEAL:
      // Timeout/force advance: start night even if not everyone confirmed.
      return ok(startNight(state));
    case PHASES.NIGHT_MAFIA:
      return ok(advanceFromMafia(state));
    case PHASES.NIGHT_DOCTOR:
      return ok(resolveDawn(state));
    case PHASES.DAWN:
      return ok(advanceFromDawn(state));
    case PHASES.DISCUSSION:
      return ok(startVote(state));
    case PHASES.VOTE:
      return ok(resolveVote(state));
    case PHASES.VOTE_RESULT:
      return ok(startNight({ ...state, round: state.round + 1 }));
    default:
      return err("INVALID_PHASE", `Cannot advance from phase ${state.phase}.`);
  }
}

function advanceFromMafia(state) {
  // Timer end: a selected target counts as locked; no selection means no kill.
  // We treat unresolved selections as locked for resolution purposes by simply
  // keeping targetId as-is (null means no kill).
  const kills = (state.night.kills || []).map((k) => ({
    ...k,
    locked: k.targetId ? true : k.locked,
  }));
  const next = { ...state, night: { ...state.night, kills } };

  const doctorAlive = alivePlayersWithRole(next, ROLE_IDS.DOCTOR).length > 0;
  if (!doctorAlive) {
    // Skip doctor phase; leak is acceptable because dead roles are public.
    return resolveDawn(next);
  }
  return { ...next, phase: PHASES.NIGHT_DOCTOR };
}

function resolveDawn(state) {
  const { players, events } = resolveNight(state);
  const lastSaveTargetId = state.night?.save?.targetId ?? null;
  let next = {
    ...state,
    players,
    lastSaveTargetId,
    phase: PHASES.DAWN,
    log: [...state.log, ...stampNightEvents(events, state.round)],
  };
  const winner = checkWin(next);
  if (winner) {
    next = finishGame(next, winner, "DAWN");
  }
  return next;
}

function advanceFromDawn(state) {
  // If a winner was already determined, DAWN should have transitioned to GAME_OVER.
  const winner = checkWin(state);
  if (winner) {
    return finishGame(state, winner, "DAWN");
  }
  return {
    ...state,
    phase: PHASES.DISCUSSION,
  };
}

function startVote(state) {
  const livingIds = state.players.filter((p) => p.alive).map((p) => p.id);
  const votes = {};
  // no prefilled votes; abstain is represented by explicit null when cast or by absence+timeout
  void livingIds;
  return { ...state, phase: PHASES.VOTE, votes };
}

function finishGame(state, winner, endedAtPhase) {
  const gameOverEvent = {
    type: EVENT_TYPES.GAME_OVER,
    winner,
    endedAtPhase,
    round: state.round,
  };
  return {
    ...state,
    phase: PHASES.GAME_OVER,
    winner,
    log: [...state.log, gameOverEvent],
  };
}

function stampNightEvents(events, round) {
  return events.map((e) => ({ ...e, round }));
}

// --- helpers ---

function getPlayer(state, playerId) {
  return state.players.find((p) => p.id === playerId) || null;
}

function getKillForMafia(state, mafiaId) {
  return (state.night.kills || []).find((k) => k.mafiaId === mafiaId) || null;
}

function alivePlayersWithRole(state, roleId) {
  return state.players.filter((p) => p.alive && p.roleId === roleId);
}
