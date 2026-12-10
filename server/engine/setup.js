import { randomInt } from "node:crypto";
import { EDITIONS, PHASES } from "../../shared/events.js";
import { ROLE_IDS } from "./roles.js";
import { buildRoleCounts } from "../../shared/rules.js";
import { getPlayerLimits, ABSOLUTE_MAX_PLAYERS } from "../config/gameConfig.js";

export function getMinPlayers(env = process.env) {
  return getPlayerLimits(env).min;
}
export function getMaxPlayers(env = process.env) {
  return getPlayerLimits(env).max;
}

// Backward-compatible defaults (release mode)
export const MIN_PLAYERS = 6;
export const MAX_PLAYERS = ABSOLUTE_MAX_PLAYERS;

export function defaultSettings() {
  return {
    mafiaCount: 0, // 0 = Auto (scales with player count)
    mafiaSecs: 45,
    doctorSecs: 30,
    discussionSecs: 120,
    voteSecs: 60,
    revealOnElimination: true,
    botSpeed: "normal", // slow | normal | fast
  };
}

export function createGame({ code, edition = EDITIONS.SIMPLE, settings = {} }) {
  if (!code || typeof code !== "string") {
    return err("INVALID_CODE", "Room code is required.");
  }
  if (!isValidEdition(edition)) {
    return err("INVALID_EDITION", "Edition must be 'simple' or 'grandma'.");
  }
  return ok({
    code,
    edition,
    phase: PHASES.LOBBY,
    round: 0,
    players: [],
    night: emptyNight(),
    lastSaveTargetId: null,
    votes: {},
    log: [],
    settings: { ...defaultSettings(), ...settings },
    roleConfirmations: {},
    winner: null,
  });
}

export function addPlayer(game, { id, name, isBot, connected, avatar, color }) {
  if (game.phase !== PHASES.LOBBY) {
    return err("INVALID_PHASE", "Players can only join during lobby.");
  }
  if (!id || typeof id !== "string") {
    return err("INVALID_PLAYER_ID", "Player id is required.");
  }
  if (!isValidName(name)) {
    return err("INVALID_NAME", "A display name is required.");
  }
  const normalized = normalizeName(name);
  if (game.players.some((p) => normalizeName(p.name) === normalized)) {
    return err("DUPLICATE_NAME", "Display names must be unique within a room.");
  }
  if (game.players.some((p) => p.id === id)) {
    return err("DUPLICATE_PLAYER", "Player already joined.");
  }
  const maxPlayers = getMaxPlayers();
  if (game.players.length >= maxPlayers) {
    return err("ROOM_FULL", "Room is full.");
  }
  const player = {
    id,
    name: name.trim(),
    roleId: null,
    alive: true,
    connected: !!connected,
    isBot: !!isBot,
    ...(avatar ? { avatar } : {}),
    ...(color ? { color } : {}),
  };
  return ok({ ...game, players: [...game.players, player] });
}

export function startGame(game, { rng = defaultRng, minPlayers = getMinPlayers(), maxPlayers = getMaxPlayers() } = {}) {
  if (game.phase !== PHASES.LOBBY) {
    return err("INVALID_PHASE", "Game can only start from lobby.");
  }
  const n = game.players.length;
  if (n < minPlayers || n > maxPlayers) {
    return err(
      "INVALID_PLAYER_COUNT",
      `Game requires ${minPlayers} to ${maxPlayers} players.`
    );
  }
  if (!isValidEdition(game.edition)) {
    return err("INVALID_EDITION", "Edition must be 'simple' or 'grandma'.");
  }
  const roleList = buildRoleList(game.edition, n, game.settings?.mafiaCount);
  const shuffled = shuffle(roleList, rng);
  const players = game.players.map((p, i) => ({
    ...p,
    roleId: shuffled[i],
    alive: true,
  }));
  return ok({
    ...game,
    phase: PHASES.ROLE_REVEAL,
    round: 1,
    players,
    night: emptyNight(),
    lastSaveTargetId: null,
    votes: {},
    log: [],
    roleConfirmations: {},
    winner: null,
  });
}

export function buildRoleList(edition, n, mafiaCount) {
  const counts = buildRoleCounts(edition, n, mafiaCount);
  const list = [];
  for (const roleId of [ROLE_IDS.MAFIA, ROLE_IDS.DOCTOR, ROLE_IDS.GRANDMA, ROLE_IDS.CIVILIAN]) {
    let count = 0;
    if (roleId === ROLE_IDS.MAFIA) count = counts.mafia;
    else if (roleId === ROLE_IDS.DOCTOR) count = counts.doctor;
    else if (roleId === ROLE_IDS.GRANDMA) count = counts.grandma;
    else count = counts.civilian;
    for (let i = 0; i < count; i++) list.push(roleId);
  }
  return list;
}

export function shuffle(array, rng = defaultRng) {
  const a = [...array];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng(i + 1); // 0 <= j <= i
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function defaultRng(maxExclusive) {
  return randomInt(maxExclusive);
}

export function emptyNight() {
  return { kills: [], save: null };
}

export function isValidEdition(edition) {
  return edition === EDITIONS.SIMPLE || edition === EDITIONS.GRANDMA;
}

function isValidName(name) {
  return typeof name === "string" && name.trim().length > 0;
}

export function normalizeName(name) {
  return name.trim().toLowerCase();
}

export function ok(value) {
  return { ok: true, value };
}

export function err(code, message) {
  return { ok: false, error: { code, message } };
}
