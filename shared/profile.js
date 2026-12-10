export const AVATARS = Object.freeze([
  "🕵️",
  "🦊",
  "🐺",
  "🐱",
  "🐸",
  "🦉",
  "🎩",
  "👻",
  "🧛",
  "🧙",
  "🧟",
  "🦝",
  "🐯",
  "🦁",
  "🐼",
  "🐨",
  "🦄",
  "🐙",
  "🦈",
  "🐲",
]);

export const PROFILE_COLORS = Object.freeze([
  "rose",
  "amber",
  "emerald",
  "sky",
  "violet",
  "orange",
  "teal",
  "indigo",
]);

function hashString(value) {
  let hash = 0;
  const str = String(value || "");
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function sanitizeAvatar(value) {
  return AVATARS.includes(value) ? value : null;
}

export function sanitizeColor(value) {
  return PROFILE_COLORS.includes(value) ? value : null;
}

export function defaultAvatar(seed) {
  return AVATARS[hashString(seed) % AVATARS.length];
}

export function defaultColor(seed) {
  return PROFILE_COLORS[hashString(seed) % PROFILE_COLORS.length];
}

/** Validate a client-supplied profile and fill missing pieces deterministically. */
export function sanitizeProfile(profile, seed = "") {
  const source = profile && typeof profile === "object" ? profile : {};
  const avatar = sanitizeAvatar(source.avatar) || defaultAvatar(seed);
  const color = sanitizeColor(source.color) || defaultColor(`${seed}:${avatar}`);
  return { avatar, color };
}
