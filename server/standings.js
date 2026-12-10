import { TEAMS } from "../shared/events.js";
import { ROLES } from "./engine/roles.js";

export function emptyStandings() {
  return { games: 0, townWins: 0, mafiaWins: 0, players: {} };
}

/**
 * Fold a finished game into the room's cross-round standings.
 * Standings hold only public outcome data: games played, team wins and
 * survival counts. Roles are never stored here.
 */
export function applyGameToStandings(standings, game) {
  const base = standings || emptyStandings();
  if (!game?.winner) return base;

  const winnerTeam = game.winner === "TOWN" ? TEAMS.TOWN : TEAMS.MAFIA;
  const players = { ...(base.players || {}) };

  for (const p of game.players || []) {
    if (!p?.id) continue;
    const prev = players[p.id] || {
      id: p.id,
      name: p.name,
      games: 0,
      wins: 0,
      survived: 0,
    };
    const team = ROLES[p.roleId]?.team;
    players[p.id] = {
      ...prev,
      name: p.name || prev.name,
      games: prev.games + 1,
      wins: prev.wins + (team === winnerTeam ? 1 : 0),
      survived: prev.survived + (p.alive ? 1 : 0),
    };
  }

  return {
    games: (base.games || 0) + 1,
    townWins: (base.townWins || 0) + (winnerTeam === TEAMS.TOWN ? 1 : 0),
    mafiaWins: (base.mafiaWins || 0) + (winnerTeam === TEAMS.MAFIA ? 1 : 0),
    players,
  };
}
