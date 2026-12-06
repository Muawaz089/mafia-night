import { EVENT_TYPES } from "../../shared/events.js";
import { ROLE_IDS } from "./roles.js";

export function resolveNight(game) {
  const events = [];
  let players = game.players.map((p) => ({ ...p }));
  let kills = (game.night.kills || []).filter((k) => k.targetId != null);

  // 1. Grandma trap: any Mafia who selected Grandma is removed and revealed.
  //    Their kill is discarded. (Both mafia can be removed.)
  const removedMafiaIds = new Set();
  for (const kill of kills) {
    const target = players.find((p) => p.id === kill.targetId);
    if (target && target.roleId === ROLE_IDS.GRANDMA) {
      removedMafiaIds.add(kill.mafiaId);
    }
  }
  for (const mafiaId of removedMafiaIds) {
    const mafia = players.find((p) => p.id === mafiaId);
    if (mafia && mafia.alive) {
      mafia.alive = false;
      events.push({ type: EVENT_TYPES.MAFIA_REMOVED, playerId: mafiaId });
    }
  }
  kills = kills.filter((k) => !removedMafiaIds.has(k.mafiaId));

  // 2. Combine remaining kills: one attack per unique target.
  const targets = [];
  const seenTargets = new Set();
  for (const kill of kills) {
    if (kill.targetId && !seenTargets.has(kill.targetId)) {
      seenTargets.add(kill.targetId);
      targets.push(kill.targetId);
    }
  }

  // 3. Doctor save applies simultaneously (even if Doctor is attacked).
  const saveTargetId = game.night.save ? game.night.save.targetId : null;
  for (const targetId of targets) {
    if (saveTargetId && saveTargetId === targetId) {
      events.push({ type: EVENT_TYPES.ATTACKED_BUT_SAVED, playerId: targetId });
    } else {
      const target = players.find((p) => p.id === targetId);
      if (target && target.alive) {
        target.alive = false;
      }
      events.push({ type: EVENT_TYPES.ELIMINATED, playerId: targetId });
    }
  }

  // 4. A save that matches no attack is silent.
  // 5. If nothing happened, nobody died.
  if (events.length === 0) {
    events.push({ type: EVENT_TYPES.NOBODY_DIED });
  }

  return { players, events };
}
