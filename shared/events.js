export const PHASES = Object.freeze({
  LOBBY: "LOBBY",
  ROLE_REVEAL: "ROLE_REVEAL",
  NIGHT_MAFIA: "NIGHT_MAFIA",
  NIGHT_DOCTOR: "NIGHT_DOCTOR",
  DAWN: "DAWN",
  DISCUSSION: "DISCUSSION",
  VOTE: "VOTE",
  VOTE_RESULT: "VOTE_RESULT",
  GAME_OVER: "GAME_OVER",
});

export const EDITIONS = Object.freeze({
  SIMPLE: "simple",
  GRANDMA: "grandma",
});

export const TEAMS = Object.freeze({
  MAFIA: "mafia",
  TOWN: "town",
});

export const EVENT_TYPES = Object.freeze({
  ELIMINATED: "Eliminated",
  ATTACKED_BUT_SAVED: "AttackedButSaved",
  MAFIA_REMOVED: "MafiaRemoved",
  NOBODY_DIED: "NobodyDied",
  VOTE_RESULT: "VoteResult",
  GAME_OVER: "GameOver",
});

export const CLIENT_EVENTS = Object.freeze({
  ROOM_CREATE: "room:create",
  ROOM_JOIN: "room:join",
  ROOM_REJOIN: "room:rejoin",
  ROOM_LEAVE: "room:leave",
  ROOM_SETTINGS: "room:settings",
  ROOM_READY: "room:ready",
  ROOM_WATCH: "room:watch",
  PLAYER_PROFILE: "player:profile",
  GAME_START: "game:start",
  ROLE_CONFIRM: "role:confirm",
  NIGHT_SELECT: "night:select",
  NIGHT_LOCK: "night:lock",
  NIGHT_SAVE: "night:save",
  NIGHT_SAVE_LOCK: "night:saveLock",
  VOTE_CAST: "vote:cast",
  CHAT_SEND: "chat:send",
  HOST_PAUSE: "host:pause",
  HOST_SKIP: "host:skip",
  HOST_KICK: "host:kick",
  HOST_RESTART: "host:restart",
  HOST_EXTEND: "host:extend",
  HOST_ADD_BOT: "host:addBot",
  HOST_REMOVE_BOT: "host:removeBot",
  HOST_FILL_BOTS: "host:fillBots",
  NARRATOR_DONE: "narrator:done",
});

export const SERVER_EVENTS = Object.freeze({
  STATE_UPDATE: "state:update",
  NARRATOR_CUE: "narrator:cue",
  ANNOUNCE: "announce",
  GAME_OVER: "game:over",
  ROOM_KICKED: "room:kicked",
  ERROR: "error",
});
