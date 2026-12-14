import { TEAMS } from "../../shared/events.js";
import { teamOf } from "./roles.js";

export const WINNER = Object.freeze({
  TOWN: "TOWN",
  MAFIA: "MAFIA",
});

/**
 * The game continues while both teams still have members. Reaching parity
 * (equal Mafia and Town numbers) does not end the game: at 2 vs 2 the Town
 * still gets a chance to vote out a Mafia. The one exception is the 1 vs 1
 * endgame — a single Mafia against a single Civilian/Doctor/Grandma — which
 * is an automatic Mafia win, since the Town can never break the tie safely
 * and the game would otherwise stall forever.
 */
export function checkWin(game) {
  const alive = game.players.filter((p) => p.alive);
  const mafia = alive.filter((p) => teamOf(p.roleId) === TEAMS.MAFIA).length;
  const others = alive.length - mafia;
  if (mafia === 0) return WINNER.TOWN;
  if (others === 0) return WINNER.MAFIA;
  if (mafia === 1 && others === 1) return WINNER.MAFIA;
  return null;
}
