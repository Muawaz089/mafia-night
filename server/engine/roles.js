import { EDITIONS, PHASES, TEAMS } from "../../shared/events.js";

export const ROLE_IDS = Object.freeze({
  MAFIA: "mafia",
  DOCTOR: "doctor",
  CIVILIAN: "civilian",
  GRANDMA: "grandma",
});

export const ROLES = Object.freeze({
  [ROLE_IDS.MAFIA]: Object.freeze({
    id: ROLE_IDS.MAFIA,
    team: TEAMS.MAFIA,
    nightPhase: PHASES.NIGHT_MAFIA,
    // Formula: 1 Mafia for <= 6 players, otherwise 2 (supports dev min 3).
    count: (_edition, n) => (n <= 6 ? 1 : 2),
  }),
  [ROLE_IDS.DOCTOR]: Object.freeze({
    id: ROLE_IDS.DOCTOR,
    team: TEAMS.TOWN,
    nightPhase: PHASES.NIGHT_DOCTOR,
    count: () => 1,
  }),
  [ROLE_IDS.CIVILIAN]: Object.freeze({
    id: ROLE_IDS.CIVILIAN,
    team: TEAMS.TOWN,
    nightPhase: null,
    count: (edition, n) => {
      const mafia = ROLES[ROLE_IDS.MAFIA].count(edition, n);
      const doctor = 1;
      const grandma = edition === EDITIONS.GRANDMA ? 1 : 0;
      return n - mafia - doctor - grandma;
    },
  }),
  [ROLE_IDS.GRANDMA]: Object.freeze({
    id: ROLE_IDS.GRANDMA,
    team: TEAMS.TOWN,
    nightPhase: null,
    count: (edition) => (edition === EDITIONS.GRANDMA ? 1 : 0),
  }),
});

export function roleDef(roleId) {
  return ROLES[roleId];
}

export function teamOf(roleId) {
  const def = ROLES[roleId];
  return def ? def.team : null;
}
