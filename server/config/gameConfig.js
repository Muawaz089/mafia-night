export function isDevMode(env = process.env) {
  // Dev tools enabled when explicitly requested. "npm run dev" sets DEV_MODE=1 via script.
  // Tests may pass env={DEV_MODE:"1"}.
  return env.DEV_MODE === "1" || env.DEV_MODE === "true";
}

export function getPlayerLimits(env = process.env) {
  if (isDevMode(env)) return { min: 3, max: 15 };
  return { min: 6, max: 15 };
}

export const ABSOLUTE_MAX_PLAYERS = 15;
