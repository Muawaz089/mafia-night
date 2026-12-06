import { TEAMS } from "../../shared/events.js";
import { teamOf } from "./roles.js";

export const WINNER = Object.freeze({
  TOWN: "TOWN",
  MAFIA: "MAFIA",
});

export function checkWin(game) {
  const alive = game.players.filter((p) => p.alive);
  const mafia = alive.filter((p) => teamOf(p.roleId) === TEAMS.MAFIA).length;
  const others = alive.length - mafia;
  if (mafia === 0) return WINNER.TOWN;
  if (mafia >= others) return WINNER.MAFIA;
  return null;
}
