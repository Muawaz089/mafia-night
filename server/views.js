import { PHASES, EVENT_TYPES } from "../shared/events.js";
import { ROLE_IDS } from "./engine/roles.js";

export function buildPublicPlayer(player, { revealOnElimination = true, readyIds = null } = {}) {
  const pub = {
    id: player.id,
    name: player.name,
    alive: player.alive,
    connected: !!player.connected,
  };
  if (player.avatar) pub.avatar = player.avatar;
  if (player.color) pub.color = player.color;
  if (player.isBot) pub.isBot = true;
  if (readyIds) pub.ready = !!(player.isBot || readyIds.has(player.id));
  if (!player.alive && revealOnElimination) {
    pub.roleId = player.roleId; // eliminated/removed roles are public by default (FR-16, 4.8)
  }
  return pub;
}

export function projectView(
  game,
  playerId,
  { ownerId = null, chat = [], hostNotes = "", standings = null, readyIds = null, display = false } = {}
) {
  const self = game.players.find((p) => p.id === playerId) || null;
  const revealOnElimination = game.settings?.revealOnElimination !== false;
  const isCreator = !!playerId && game.creatorId === playerId;
  const isHost = !!playerId && (isCreator || ownerId === playerId);
  const view = {
    selfPlayerId: playerId,
    code: game.code,
    edition: game.edition,
    phase: game.phase,
    round: game.round,
    phaseEndsAt: game.phaseEndsAt || null,
    serverNow: Date.now(),
    paused: !!game.paused,
    settings: { ...game.settings },
    players: game.players.map((p) =>
      buildPublicPlayer(p, { revealOnElimination, readyIds })
    ),
    me: self
      ? {
          id: self.id,
          name: self.name,
          alive: self.alive,
          connected: !!self.connected,
          roleId: self.roleId,
          roleConfirmed: !!game.roleConfirmations?.[self.id],
          avatar: self.avatar || null,
          color: self.color || null,
          ready: !!(readyIds && readyIds.has(self.id)),
        }
      : null,
    creatorId: game.creatorId || null,
    ownerId: ownerId || game.creatorId || null,
    isHost,
    display: !!display,
    allReady: !!readyIds && game.players.every((p) => p.isBot || readyIds.has(p.id)),
    log: visibleLog(game, self),
    chat: visibleChat(chat, self, game),
    standings: standings ? cloneStandings(standings) : null,
  };
  if (isCreator) view.hostNotes = String(hostNotes || "");

  view.night = projectNight(game, self);
  view.vote = projectVote(game, self);

  if (game.phase === PHASES.GAME_OVER) {
    view.winner = game.winner || null;
    // Reveal all roles at game over (FR-18)
    view.players = game.players.map((p) => ({
      id: p.id,
      name: p.name,
      alive: p.alive,
      connected: !!p.connected,
      roleId: p.roleId,
      ...(p.avatar ? { avatar: p.avatar } : {}),
      ...(p.color ? { color: p.color } : {}),
      ...(p.isBot ? { isBot: true } : {}),
    }));
    view.log = game.log || [];
  }

  return view;
}

function projectNight(game, self) {
  if (!self) return { canAct: false };
  const phase = game.phase;

  if (phase === PHASES.NIGHT_MAFIA) {
    if (self.alive && self.roleId === ROLE_IDS.MAFIA) {
      const myKill = (game.night.kills || []).find((k) => k.mafiaId === self.id) || null;
      const partner = game.players.find(
        (p) => p.id !== self.id && p.roleId === ROLE_IDS.MAFIA
      );
      const partnerKill = partner
        ? (game.night.kills || []).find((k) => k.mafiaId === partner.id) || null
        : null;
      return {
        canAct: true,
        role: ROLE_IDS.MAFIA,
        mySelection: myKill
          ? { targetId: myKill.targetId, locked: !!myKill.locked }
          : null,
        partner: partner
          ? {
              id: partner.id,
              name: partner.name,
              alive: partner.alive,
              avatar: partner.avatar || null,
              color: partner.color || null,
              selection: partnerKill
                ? { targetId: partnerKill.targetId, locked: !!partnerKill.locked }
                : null,
            }
          : null,
      };
    }
    return { canAct: false, waiting: "NIGHT_MAFIA" };
  }

  if (phase === PHASES.NIGHT_DOCTOR) {
    if (self.alive && self.roleId === ROLE_IDS.DOCTOR) {
      const save = game.night.save;
      return {
        canAct: true,
        role: ROLE_IDS.DOCTOR,
        mySave: save && save.doctorId === self.id ? { targetId: save.targetId } : null,
        // The Doctor's own last save target, needed to enforce the
        // no-repeat-save rule. Only sent to the Doctor.
        lastSaveTargetId: game.lastSaveTargetId || null,
      };
    }
    // Non-acting players see identical neutral payload
    return { canAct: false, waiting: "NIGHT_DOCTOR" };
  }

  return { canAct: false };
}

function projectVote(game, self) {
  if (game.phase !== PHASES.VOTE && game.phase !== PHASES.VOTE_RESULT) {
    return null;
  }
  const out = {
    canVote: game.phase === PHASES.VOTE && !!self && self.alive,
    hasVoted:
      !!self && Object.prototype.hasOwnProperty.call(game.votes || {}, self.id),
  };

  if (game.phase === PHASES.VOTE) {
    out.votedCount = Object.keys(game.votes || {}).length;
    out.totalVoters = game.players.filter((p) => p.alive).length;
  }

  // Never reveal individual votes. Only totals are shown after resolution.
  if (game.phase === PHASES.VOTE_RESULT) {
    const lastVoteResult = [...(game.log || [])]
      .reverse()
      .find((e) => e.type === EVENT_TYPES.VOTE_RESULT);
    out.totals = lastVoteResult ? lastVoteResult.totals : {};
    out.eliminatedId = lastVoteResult ? lastVoteResult.eliminatedId : null;
  }
  return out;
}

function visibleLog(game, self) {
  // Log contains public events (eliminations, saves, vote totals/result, game over).
  // It never contains individual vote choices or hidden night selections.
  // All entries in engine log are public by design; still filter defensively.
  return (game.log || []).map((e) => ({ ...e }));
}

function cloneStandings(standings) {
  return {
    games: standings.games || 0,
    townWins: standings.townWins || 0,
    mafiaWins: standings.mafiaWins || 0,
    players: Object.fromEntries(
      Object.entries(standings.players || {}).map(([id, p]) => [id, { ...p }])
    ),
  };
}

function visibleChat(chat, self, game) {
  const isGameOver = game.phase === PHASES.GAME_OVER;
  const canSeeSpectator = isGameOver || !self?.alive;
  const byId = new Map((game.players || []).map((p) => [p.id, p]));
  return (chat || [])
    .filter((m) => m && (m.channel === "public" || (m.channel === "spectator" && canSeeSpectator)))
    .slice(-60)
    .map((m) => {
      const from = byId.get(m.fromId);
      return {
        id: m.id,
        at: m.at,
        channel: m.channel,
        fromId: m.fromId,
        fromName: m.fromName,
        text: m.text,
        avatar: from?.avatar || null,
        color: from?.color || null,
      };
    });
}
