export function isDevMode(env = process.env) {
  // Dev tools enabled when explicitly requested. "npm run dev" sets DEV_MODE=1 via script.
  // Tests may pass env={DEV_MODE:"1"}.
  return env.DEV_MODE === "1" || env.DEV_MODE === "true";
}

/**
 * Bots are a regular practice feature: a host can fill empty seats with
 * server-driven players. They follow the exact same rules as humans.
 * Set BOTS=0 in the environment to hide/disable them.
 */
export function areBotsEnabled(env = process.env) {
  return env.BOTS !== "0" && env.BOTS !== "false";
}

export function getPlayerLimits(env = process.env) {
  if (isDevMode(env)) return { min: 3, max: 30 };
  return { min: 6, max: 30 };
}

export const ABSOLUTE_MAX_PLAYERS = 30;
