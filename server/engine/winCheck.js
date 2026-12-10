import { TEAMS } from "../../shared/events.js";
import { teamOf } from "./roles.js";

export const WINNER = Object.freeze({
  TOWN: "TOWN",
  MAFIA: "MAFIA",
});

/**
 * The game continues until one side is actually gone. In particular, reaching
 * parity (equal Mafia and Town members) does not end the game: the Town still
 * gets a chance to vote out a Mafia, and the Mafia still needs to eliminate
 * every Town member to win. This keeps the game going as requested by the
 * table, and makes "caught" mean all Mafia have been removed.
 */
export function checkWin(game) {
  const alive = game.players.filter((p) => p.alive);
  const mafia = alive.filter((p) => teamOf(p.roleId) === TEAMS.MAFIA).length;
  const others = alive.length - mafia;
  if (mafia === 0) return WINNER.TOWN;
  if (others === 0) return WINNER.MAFIA;
  return null;
}
