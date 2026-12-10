import { pathToFileURL } from "node:url";
import { EDITIONS, EVENT_TYPES, PHASES, TEAMS } from "../../shared/events.js";
import { ACTIONS, addPlayer, applyAction, createGame, startGame } from "../../server/engine/game.js";
import { ROLE_IDS, teamOf } from "../../server/engine/roles.js";
import { resolveNight } from "../../server/engine/resolveNight.js";
import { checkWin } from "../../server/engine/winCheck.js";

function pickRandom(arr, rng = Math.random) {
  return arr[Math.floor(rng() * arr.length)];
}

/**
 * Play a single game to completion using the pure engine.
 * Supports optional balance rule overrides for tuning experiments without mutating production rules.
 */
export function simulateSingleGame({
  playerCount,
  edition = EDITIONS.SIMPLE,
  policy = "random", // "random" | "realistic"
  variant = "baseline", // "baseline" | "mafia_at_8" | "mafia_at_8_3rd_at_13" | "two_saves_10" | "no_consec_save"
  rng = Math.random,
  maxRounds = 100,
} = {}) {
  let state = createGame({ code: "SIM", edition }).value;
  for (let i = 0; i < playerCount; i++) {
    state = addPlayer(state, { id: `p${i + 1}`, name: `P${i + 1}` }).value;
  }
  state = startGame(state, { minPlayers: 3, maxPlayers: 30 }).value;

  // Apply experimental role-count overrides if testing a balance variant
  if (variant === "mafia_at_8" || variant === "mafia_at_8_3rd_at_13") {
    state = overrideRoles(state, edition, variant, rng);
  }

  // Confirm all roles to enter Night 1
  for (const p of state.players) {
    state = applyAction(state, { type: ACTIONS.CONFIRM_ROLE, playerId: p.id }).value;
  }

  let lastSavedId = null;
  let doctorSaves = 0;
  let grandmaTriggers = 0;
  let rounds = 0;

  while (state.phase !== PHASES.GAME_OVER) {
    rounds++;
    if (rounds > maxRounds) {
      throw new Error(`Simulation exceeded ${maxRounds} rounds (n=${playerCount}, edition=${edition})`);
    }

    if (state.phase === PHASES.NIGHT_MAFIA) {
      const aliveMafia = state.players.filter((p) => p.alive && p.roleId === ROLE_IDS.MAFIA);
      const nonMafiaAlive = state.players.filter((p) => p.alive && p.roleId !== ROLE_IDS.MAFIA);
      const chosenThisNight = new Set();

      for (const m of aliveMafia) {
        if (state.phase !== PHASES.NIGHT_MAFIA) break;
        let pool = nonMafiaAlive;
        if (variant === "one_kill_shared" && chosenThisNight.size > 0) {
          // Both Mafia agree on the same single kill target
          const sharedId = Array.from(chosenThisNight)[0];
          const sharedTarget = nonMafiaAlive.find((t) => t.id === sharedId);
          if (sharedTarget) {
            state = applyAction(state, { type: ACTIONS.NIGHT_SELECT, playerId: m.id, targetId: sharedTarget.id }).value;
            state = applyAction(state, { type: ACTIONS.NIGHT_LOCK, playerId: m.id }).value;
            continue;
          }
        }
        if (policy === "realistic" && nonMafiaAlive.length > 1) {
          // Coordinated Mafia avoid duplicating the same kill when multiple targets exist
          const unchosen = nonMafiaAlive.filter((t) => !chosenThisNight.has(t.id));
          if (unchosen.length > 0) pool = unchosen;
        }
        const target = pickRandom(pool, rng);
        chosenThisNight.add(target.id);
        state = applyAction(state, { type: ACTIONS.NIGHT_SELECT, playerId: m.id, targetId: target.id }).value;
        state = applyAction(state, { type: ACTIONS.NIGHT_LOCK, playerId: m.id }).value;
      }
    }

    if (state.phase === PHASES.NIGHT_DOCTOR) {
      const doctor = state.players.find((p) => p.alive && p.roleId === ROLE_IDS.DOCTOR);
      if (doctor) {
        let candidates = state.players.filter((p) => p.alive);
        // Production rule: the Doctor cannot save the same person twice in
        // a row.
        if (lastSavedId) {
          candidates = candidates.filter((p) => p.id !== lastSavedId);
        }
        if (candidates.length > 0) {
          const saveTarget = pickRandom(candidates, rng);
          lastSavedId = saveTarget.id;
          if (variant === "two_saves_10" && playerCount >= 10 && candidates.length >= 2) {
            // Experimental 2-save Doctor: resolve night directly with two distinct save targets
            const secondPool = candidates.filter((p) => p.id !== saveTarget.id);
            const secondTarget = pickRandom(secondPool, rng);
            state = resolveTwoSaveNight(state, saveTarget.id, secondTarget.id);
          } else {
            state = applyAction(state, { type: ACTIONS.NIGHT_SAVE, playerId: doctor.id, targetId: saveTarget.id }).value;
            state = applyAction(state, { type: ACTIONS.ADVANCE }).value;
          }
        } else {
          // No legal save (self blocked and no other player alive).
          lastSavedId = null;
          state = applyAction(state, { type: ACTIONS.ADVANCE }).value;
        }
      } else {
        state = applyAction(state, { type: ACTIONS.ADVANCE }).value;
      }
    }

    if (state.phase === PHASES.GAME_OVER) break;

    if (state.phase === PHASES.DAWN) {
      state = applyAction(state, { type: ACTIONS.ADVANCE }).value;
    }

    if (state.phase === PHASES.DISCUSSION) {
      state = applyAction(state, { type: ACTIONS.ADVANCE }).value;
    }

    if (state.phase === PHASES.VOTE) {
      const living = state.players.filter((p) => p.alive);
      for (const voter of living) {
        if (state.phase !== PHASES.VOTE) break;
        let targetId = null;
        if (policy === "realistic") {
          const abstain = rng() < 0.1;
          if (!abstain) {
            const others = living.filter((p) => p.id !== voter.id);
            const pool = voter.roleId === ROLE_IDS.MAFIA
              ? others.filter((p) => p.roleId !== ROLE_IDS.MAFIA)
              : others;
            const finalPool = pool.length > 0 ? pool : others;
            targetId = pickRandom(finalPool, rng).id;
          }
        } else {
          const others = living.filter((p) => p.id !== voter.id);
          // Random bots treat abstain as one extra choice alongside living targets
          const choice = Math.floor(rng() * (others.length + 1));
          targetId = choice === others.length ? null : others[choice].id;
        }
        state = applyAction(state, { type: ACTIONS.VOTE_CAST, playerId: voter.id, targetId }).value;
      }
    }

    if (state.phase === PHASES.VOTE_RESULT) {
      state = applyAction(state, { type: ACTIONS.ADVANCE }).value;
    }
  }

  for (const e of state.log) {
    if (e.type === EVENT_TYPES.ATTACKED_BUT_SAVED) doctorSaves++;
    if (e.type === EVENT_TYPES.MAFIA_REMOVED) grandmaTriggers++;
  }

  return {
    winner: state.winner,
    rounds: state.round,
    doctorSaves,
    grandmaTriggers,
  };
}

function overrideRoles(state, edition, variant, rng) {
  const n = state.players.length;
  let mafia = 1;
  if (variant === "mafia_at_8") mafia = n >= 8 ? 2 : 1;
  if (variant === "mafia_at_8_3rd_at_13") mafia = n >= 13 ? 3 : n >= 8 ? 2 : 1;
  const doctor = 1;
  const grandma = edition === EDITIONS.GRANDMA ? 1 : 0;
  const roles = [];
  for (let i = 0; i < mafia; i++) roles.push(ROLE_IDS.MAFIA);
  for (let i = 0; i < doctor; i++) roles.push(ROLE_IDS.DOCTOR);
  for (let i = 0; i < grandma; i++) roles.push(ROLE_IDS.GRANDMA);
  while (roles.length < n) roles.push(ROLE_IDS.CIVILIAN);
  for (let i = roles.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [roles[i], roles[j]] = [roles[j], roles[i]];
  }
  return {
    ...state,
    players: state.players.map((p, idx) => ({ ...p, roleId: roles[idx] })),
  };
}

function resolveTwoSaveNight(state, save1, save2) {
  // Run standard night resolution with save1, then also protect save2 if attacked
  const res1 = resolveNight({ ...state, night: { ...state.night, save: { doctorId: "doc", targetId: save1 } } });
  const events = [];
  const players = res1.players.map((p) => {
    if (p.id === save2 && !p.alive) {
      return { ...p, alive: true };
    }
    return p;
  });
  for (const e of res1.events) {
    if (e.type === EVENT_TYPES.ELIMINATED && e.playerId === save2) {
      events.push({ type: EVENT_TYPES.ATTACKED_BUT_SAVED, playerId: save2 });
    } else {
      events.push(e);
    }
  }
  if (events.length === 0) events.push({ type: EVENT_TYPES.NOBODY_DIED });
  const stamped = events.map((e) => ({ ...e, round: state.round }));
  let next = { ...state, players, phase: PHASES.DAWN, log: [...state.log, ...stamped] };
  const winner = checkWin(next);
  if (winner) {
    next = {
      ...next,
      phase: PHASES.GAME_OVER,
      winner,
      log: [...next.log, { type: EVENT_TYPES.GAME_OVER, winner, endedAtPhase: "DAWN", round: state.round }],
    };
  }
  return next;
}

export function runBatch({
  gamesPerCount = 1000,
  minPlayers = 6,
  maxPlayers = 15,
  edition = EDITIONS.SIMPLE,
  policy = "random",
  variant = "baseline",
  rng = Math.random,
} = {}) {
  const rows = [];
  for (let n = minPlayers; n <= maxPlayers; n++) {
    let townWins = 0;
    let mafiaWins = 0;
    let totalRounds = 0;
    let totalSaves = 0;
    let totalGrandma = 0;

    for (let g = 0; g < gamesPerCount; g++) {
      const res = simulateSingleGame({ playerCount: n, edition, policy, variant, rng });
      if (res.winner === "TOWN") townWins++;
      else if (res.winner === "MAFIA") mafiaWins++;
      totalRounds += res.rounds;
      totalSaves += res.doctorSaves;
      totalGrandma += res.grandmaTriggers;
    }

    rows.push({
      players: n,
      games: gamesPerCount,
      townWins,
      mafiaWins,
      townWinPct: Number(((townWins / gamesPerCount) * 100).toFixed(1)),
      mafiaWinPct: Number(((mafiaWins / gamesPerCount) * 100).toFixed(1)),
      avgRounds: Number((totalRounds / gamesPerCount).toFixed(2)),
      avgSaves: Number((totalSaves / gamesPerCount).toFixed(2)),
      avgGrandma: Number((totalGrandma / gamesPerCount).toFixed(2)),
    });
  }
  return rows;
}

function formatTable(title, rows) {
  console.log(`\n=== ${title} ===`);
  console.log("Players | Games | Town Win % | Mafia Win % | Avg Rounds | Avg Saves | Avg Grandma");
  console.log("--------+-------+------------+-------------+------------+-----------+------------");
  for (const r of rows) {
    console.log(
      `${String(r.players).padStart(7)} | ${String(r.games).padStart(5)} | ${String(r.townWinPct + "%").padStart(10)} | ${String(r.mafiaWinPct + "%").padStart(11)} | ${String(r.avgRounds).padStart(10)} | ${String(r.avgSaves).padStart(9)} | ${String(r.avgGrandma).padStart(11)}`
    );
  }
}

function parseGamesArg(argv) {
  const arg = argv.find((a) => a.startsWith("--games="));
  const val = arg ? Number(arg.split("=")[1]) : 1000;
  return Number.isFinite(val) && val > 0 ? Math.floor(val) : 1000;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const gamesPerCount = parseGamesArg(process.argv.slice(2));
  const t0 = Date.now();

  formatTable(
    `Simple Edition — Baseline (random bots, ${gamesPerCount} games/count)`,
    runBatch({ gamesPerCount, edition: EDITIONS.SIMPLE, policy: "random", variant: "baseline" })
  );
  formatTable(
    `Grandma Edition — Baseline (random bots, ${gamesPerCount} games/count)`,
    runBatch({ gamesPerCount, edition: EDITIONS.GRANDMA, policy: "random", variant: "baseline" })
  );
  formatTable(
    `Simple Edition — Baseline (realistic Mafia coordination, ${gamesPerCount} games/count)`,
    runBatch({ gamesPerCount, edition: EDITIONS.SIMPLE, policy: "realistic", variant: "baseline" })
  );
  formatTable(
    `Grandma Edition — Baseline (realistic Mafia coordination, ${gamesPerCount} games/count)`,
    runBatch({ gamesPerCount, edition: EDITIONS.GRANDMA, policy: "realistic", variant: "baseline" })
  );
  formatTable(
    `Simple Edition — Variant: 2 Mafia at 8+ (realistic, ${gamesPerCount} games/count)`,
    runBatch({ gamesPerCount, edition: EDITIONS.SIMPLE, policy: "realistic", variant: "mafia_at_8" })
  );
  formatTable(
    `Simple Edition — Variant: 2 Mafia at 8+, 3 at 13+ (realistic, ${gamesPerCount} games/count)`,
    runBatch({ gamesPerCount, edition: EDITIONS.SIMPLE, policy: "realistic", variant: "mafia_at_8_3rd_at_13" })
  );
  formatTable(
    `Simple Edition — Variant: 2 Doctor saves at 10+ (realistic, ${gamesPerCount} games/count)`,
    runBatch({ gamesPerCount, edition: EDITIONS.SIMPLE, policy: "realistic", variant: "two_saves_10" })
  );
  formatTable(
    `Simple Edition — Variant: No consecutive Doctor save (realistic, ${gamesPerCount} games/count)`,
    runBatch({ gamesPerCount, edition: EDITIONS.SIMPLE, policy: "realistic", variant: "no_consec_save" })
  );
  formatTable(
    `Simple Edition — Variant: 1 shared Mafia kill per night (realistic, ${gamesPerCount} games/count)`,
    runBatch({ gamesPerCount, edition: EDITIONS.SIMPLE, policy: "realistic", variant: "one_kill_shared" })
  );

  console.log(`\nCompleted in ${((Date.now() - t0) / 1000).toFixed(2)}s`);
}
