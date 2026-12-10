import { EDITIONS } from "./events.js";

/**
 * Default number of Mafia for a room. Hosts can override this in the lobby;
 * this scaling is only used for "Auto" mode.
 */
export function defaultMafiaCount(playerCount) {
  const n = Math.max(0, Number(playerCount) || 0);
  if (n <= 6) return 1;
  if (n <= 10) return 2;
  if (n <= 15) return 3;
  if (n <= 20) return 4;
  if (n <= 25) return 5;
  return 6;
}

/**
 * Legal Mafia count range for the current edition and player count. We keep at
 * least one Doctor, one Grandma in Grandma edition, and (for normal games) one
 * Civilian so the town always has a non-special role in play.
 */
export function mafiaCountBounds(edition, playerCount) {
  const n = Math.max(0, Number(playerCount) || 0);
  const specials = 1 + (edition === EDITIONS.GRANDMA ? 1 : 0);
  const reserveCivilian = n >= 6 ? 1 : 0;
  const max = Math.max(1, n - specials - reserveCivilian);
  return {
    min: 1,
    max,
    auto: Math.min(defaultMafiaCount(n), max),
  };
}

/** Resolve a host setting (0/null/"auto" means Auto) to a legal count. */
export function resolveMafiaCount(edition, playerCount, requested) {
  const bounds = mafiaCountBounds(edition, playerCount);
  const value =
    requested === null || requested === undefined || requested === "" || requested === "auto"
      ? 0
      : Number(requested);
  if (!Number.isFinite(value) || value < 1) return bounds.auto;
  return Math.min(bounds.max, Math.max(bounds.min, Math.floor(value)));
}

/** Full role-count breakdown for one game. */
export function buildRoleCounts(edition, playerCount, requestedMafiaCount) {
  const n = Math.max(0, Number(playerCount) || 0);
  const mafia = resolveMafiaCount(edition, n, requestedMafiaCount);
  const doctor = 1;
  const grandma = edition === EDITIONS.GRANDMA ? 1 : 0;
  const civilian = Math.max(0, n - mafia - doctor - grandma);
  return { mafia, doctor, grandma, civilian };
}
