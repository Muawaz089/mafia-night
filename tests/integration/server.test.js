import { afterEach, describe, expect, it } from "vitest";
import { createAppServer } from "../../server/index.js";
import { BotClient, waitFor, sleep } from "../helpers/botClient.js";
import { PHASES, CLIENT_EVENTS, SERVER_EVENTS } from "../../shared/events.js";
import { ROLE_IDS } from "../../server/engine/roles.js";

let servers = [];

async function start() {
  const srv = createAppServer({ logger: { log() {}, error() {}, warn() {} } });
  await new Promise((resolve) => srv.httpServer.listen(0, resolve));
  const port = srv.httpServer.address().port;
  servers.push(srv);
  return { ...srv, port, url: `http://127.0.0.1:${port}` };
}

async function stopAll() {
  for (const srv of servers.splice(0)) {
    srv.rooms.stop();
    await new Promise((resolve) => srv.io.close(() => resolve()));
    await new Promise((resolve) => srv.httpServer.close(() => resolve()));
  }
}

afterEach(async () => {
  await stopAll();
});

function makeClients(url, n) {
  return Array.from({ length: n }, (_, i) => new BotClient({ url, name: `P${i + 1}` }));
}

async function connectAll(clients) {
  for (const c of clients) await c.connect();
}

async function closeAll(clients) {
  for (const c of clients) {
    try { await c.disconnect(); } catch {}
  }
}

function collectAllViews(clients) {
  return clients.flatMap((c) => c.views.map((v) => ({ client: c.name, playerId: c.playerId, view: v })));
}

function assertNoHiddenInfoLeaks(clients) {
  const all = collectAllViews(clients);

  // Map real roles by playerId from GAME_OVER view (ground truth)
  const gameOver = all.find((x) => x.view.phase === PHASES.GAME_OVER);
  expect(gameOver, "expected a game over view").toBeTruthy();
  const truth = new Map(gameOver.view.players.map((p) => [p.id, p.roleId]));
  const aliveAt = (view, id) => {
    // determine alive status at that view from truth? not stored. Use view's players.
    const p = view.players.find((pp) => pp.id === id);
    return p ? p.alive : false;
  };

  for (const { client, playerId, view } of all) {
    const me = view.players.find((p) => p.id === playerId) || view.me;
    const myRole = view.me?.roleId ?? truth.get(playerId);

    // 1. No other living player's role is revealed in player list (except self via me; others only when dead or game over)
    for (const p of view.players) {
      if (p.id === playerId) continue;
      if (view.phase === PHASES.GAME_OVER) continue;
      if (p.alive) {
        expect(p.roleId, `${client} saw alive ${p.name}'s role during ${view.phase}`).toBeUndefined();
      } else {
        // dead players' roles are public (allowed)
        expect(typeof p.roleId === "string" || p.roleId === undefined).toBe(true);
        if (p.roleId) expect(p.roleId).toBe(truth.get(p.id));
      }
    }

    // 2. Self role is always known to self once dealt; before start it's null.
    if (view.phase === PHASES.LOBBY) {
      expect(view.me?.roleId == null).toBe(true);
    } else {
      expect(view.me?.roleId).toBe(truth.get(playerId));
    }

    // 3. Night action secrecy
    if (view.phase === PHASES.NIGHT_MAFIA) {
      if (myRole === ROLE_IDS.MAFIA && view.me.alive) {
        // mafia sees own and partner selection only
        expect(view.night.canAct).toBe(true);
        expect(view.night.role).toBe(ROLE_IDS.MAFIA);
        // must not include doctor save
        expect(view.night.mySave).toBeUndefined();
      } else {
        // non-mafia sees neutral payload
        expect(view.night.canAct).toBe(false);
        expect(view.night.mySelection).toBeUndefined();
        expect(view.night.partner).toBeUndefined();
        expect(view.night.mySave).toBeUndefined();
        expect(view.night.role).toBeUndefined();
      }
    }

    if (view.phase === PHASES.NIGHT_DOCTOR) {
      if (myRole === ROLE_IDS.DOCTOR && view.me.alive) {
        expect(view.night.canAct).toBe(true);
        expect(view.night.role).toBe(ROLE_IDS.DOCTOR);
        expect(view.night.mySelection).toBeUndefined();
        expect(view.night.partner).toBeUndefined();
      } else {
        expect(view.night.canAct).toBe(false);
        expect(view.night.mySelection).toBeUndefined();
        expect(view.night.partner).toBeUndefined();
        expect(view.night.mySave).toBeUndefined();
        expect(view.night.role).toBeUndefined();
      }
    }

    // 4. Votes: never reveal individual votes. Only totals on VOTE_RESULT.
    if (view.phase === PHASES.VOTE) {
      expect(view.vote?.totals).toBeUndefined();
      expect(view.vote?.eliminatedId).toBeUndefined();
      // no per-player vote fields
      for (const p of view.players) {
        expect(p.vote).toBeUndefined();
        expect(p.hasVoted).toBeUndefined();
      }
    }
    if (view.phase === PHASES.VOTE_RESULT) {
      expect(view.vote?.totals).toBeTruthy();
      // totals only; no individual mapping
      expect(view.votes).toBeUndefined();
      for (const p of view.players) {
        expect(p.vote).toBeUndefined();
      }
    }

    // 5. No raw night kill selections leaked to non-mafia outside game over
    if (view.phase !== PHASES.GAME_OVER) {
      expect(view.night?.kills).toBeUndefined();
      expect(view.night?.save?.doctorId ? view.me?.roleId === ROLE_IDS.DOCTOR : true).toBe(true);
    }
  }
}

async function playToGameOver(clients, { creatorIndex = 0, edition = "simple", settings = {} } = {}) {
  const creator = clients[creatorIndex];
  const createRes = await creator.createRoom({
    edition,
    settings: { mafiaSecs: 1, doctorSecs: 1, discussionSecs: 1, voteSecs: 1, ...settings },
  });
  expect(createRes.ok).toBe(true);
  const code = createRes.code;

  for (let i = 0; i < clients.length; i++) {
    if (i === creatorIndex) continue;
    const res = await clients[i].joinRoom(code);
    expect(res.ok).toBe(true);
  }

  // creator starts
  const startRes = await creator.startGame();
  expect(startRes.ok).toBe(true);

  // Wait for game over; bots auto-act on state updates. Also nudge discussion/dawn by skipping as creator when needed.
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const done = clients.every((c) => c.latestView?.phase === PHASES.GAME_OVER);
    if (done) return { code };
    // nudge phases that may wait for timer
    const v = creator.latestView;
    if (v && (v.phase === PHASES.DISCUSSION || v.phase === PHASES.DAWN || v.phase === PHASES.VOTE_RESULT || v.phase === PHASES.ROLE_REVEAL)) {
      await creator.skip().catch(() => {});
    }
    await sleep(50);
  }
  const phases = clients.map((c) => `${c.name}:${c.latestView?.phase}`).join(", ");
  throw new Error(`Game did not finish in time: ${phases}`);
}

describe("M2 server integration", () => {
  it("plays a full 6-player game to GAME_OVER (bot clients)", async () => {
    const { url } = await start();
    const clients = makeClients(url, 6);
    await connectAll(clients);
    try {
      await playToGameOver(clients, { edition: "simple" });
      for (const c of clients) {
        expect(c.latestView.phase).toBe(PHASES.GAME_OVER);
        expect(["TOWN", "MAFIA"]).toContain(c.latestView.winner);
        const standings = c.latestView.standings;
        expect(standings).toBeTruthy();
        expect(standings.games).toBe(1);
        expect(standings.townWins + standings.mafiaWins).toBe(1);
        expect(Object.keys(standings.players)).toHaveLength(6);
      }
    } finally {
      await closeAll(clients);
    }
  }, 120_000);

  it("plays a full 15-player game to GAME_OVER (bot clients)", async () => {
    const { url } = await start();
    const clients = makeClients(url, 15);
    await connectAll(clients);
    try {
      await playToGameOver(clients, { edition: "grandma" });
      for (const c of clients) {
        expect(c.latestView.phase).toBe(PHASES.GAME_OVER);
        expect(["TOWN", "MAFIA"]).toContain(c.latestView.winner);
        expect(c.latestView.players).toHaveLength(15);
        // At game over all roles revealed
        expect(c.latestView.players.every((p) => typeof p.roleId === "string")).toBe(true);
      }
    } finally {
      await closeAll(clients);
    }
  }, 120_000);

  it("deals the host-selected Mafia count", async () => {
    const { url } = await start();
    const clients = makeClients(url, 6);
    await connectAll(clients);
    try {
      await playToGameOver(clients, { edition: "simple", settings: { mafiaCount: 3 } });
      const players = clients[0].latestView.players;
      const mafia = players.filter((p) => p.roleId === ROLE_IDS.MAFIA);
      expect(mafia).toHaveLength(3);
      expect(players.filter((p) => p.roleId === ROLE_IDS.DOCTOR)).toHaveLength(1);
      expect(players.filter((p) => p.roleId === ROLE_IDS.CIVILIAN)).toHaveLength(2);
    } finally {
      await closeAll(clients);
    }
  }, 40_000);

  it("never sends hidden information to any client (6-player)", async () => {
    const { url } = await start();
    const clients = makeClients(url, 6);
    await connectAll(clients);
    try {
      await playToGameOver(clients, { edition: "simple" });
      assertNoHiddenInfoLeaks(clients);
    } finally {
      await closeAll(clients);
    }
  }, 120_000);

  it("never sends hidden information to any client (15-player, grandma)", async () => {
    const { url } = await start();
    const clients = makeClients(url, 15);
    await connectAll(clients);
    try {
      await playToGameOver(clients, { edition: "grandma" });
      assertNoHiddenInfoLeaks(clients);
    } finally {
      await closeAll(clients);
    }
  }, 120_000);

  it("supports rejoin with token and restores player view", async () => {
    const { url } = await start();
    const clients = makeClients(url, 6);
    await connectAll(clients);
    try {
      const createRes = await clients[0].createRoom({ edition: "simple", settings: { mafiaSecs: 2, doctorSecs: 2, discussionSecs: 1, voteSecs: 2 } });
      for (let i = 1; i < clients.length; i++) await clients[i].joinRoom(createRes.code);
      await clients[0].startGame();
      await waitFor(() => clients[2].latestView?.phase === PHASES.NIGHT_MAFIA || clients[2].latestView?.phase === PHASES.NIGHT_DOCTOR || clients[2].latestView?.phase === PHASES.DAWN, { timeoutMs: 10000 });

      const beforeId = clients[2].playerId;
      const beforeToken = clients[2].rejoinToken;
      const beforeCode = clients[2].code;
      await clients[2].disconnect();
      await sleep(100);

      // reconnect same bot identity
      clients[2].code = beforeCode;
      clients[2].playerId = beforeId;
      clients[2].rejoinToken = beforeToken;
      await clients[2].connect();
      const rejoinRes = await clients[2].rejoin();
      expect(rejoinRes.ok).toBe(true);
      expect(rejoinRes.view.me.id).toBe(beforeId);
      expect(rejoinRes.view.me.roleId).toBeTruthy();
      // should receive state updates again
      await waitFor(() => clients[2].latestView && clients[2].latestView.me?.id === beforeId, { timeoutMs: 5000 });
    } finally {
      await closeAll(clients);
    }
  }, 120_000);

  it("supports host kick in lobby and notifies kicked socket", async () => {
    const { url } = await start();
    const clients = makeClients(url, 6);
    await connectAll(clients);
    try {
      const createRes = await clients[0].createRoom({ edition: "simple" });
      for (let i = 1; i < clients.length; i++) await clients[i].joinRoom(createRes.code);

      let kickedPayload = null;
      clients[5].socket.on(SERVER_EVENTS.ROOM_KICKED, (p) => { kickedPayload = p; });

      const kickRes = await clients[0].emitAck(CLIENT_EVENTS.HOST_KICK, { playerId: clients[5].playerId });
      expect(kickRes.ok).toBe(true);

      await waitFor(() => kickedPayload !== null, { timeoutMs: 3000 });
      expect(kickedPayload.code).toBe(createRes.code);
      await waitFor(() => clients[0].latestView?.players?.length === 5, { timeoutMs: 3000 });
    } finally {
      await closeAll(clients);
    }
  }, 20_000);

  it("supports host pause/resume, extend discussion timer, and restart to lobby", async () => {
    const { url } = await start();
    const clients = makeClients(url, 6);
    await connectAll(clients);
    try {
      const cues = [];
      clients[0].socket.on(SERVER_EVENTS.NARRATOR_CUE, (p) => cues.push(p.cue));

      const createRes = await clients[0].createRoom({
        edition: "simple",
        settings: { mafiaSecs: 2, doctorSecs: 2, discussionSecs: 10, voteSecs: 2 },
      });
      for (let i = 1; i < clients.length; i++) await clients[i].joinRoom(createRes.code);
      await clients[0].startGame();

      // Wait until DAWN, verify night narration cues, then skip to DISCUSSION
      await waitFor(() => clients[0].latestView?.phase === PHASES.DAWN, { timeoutMs: 10_000 });
      expect(cues).toContain("night_start");
      expect(cues).toContain("mafia_wake");
      expect(cues).toContain("dawn");

      await clients[0].skip();
      await waitFor(() => clients[0].latestView?.phase === PHASES.DISCUSSION, { timeoutMs: 5_000 });

      // Extend discussion timer by 30s
      const beforeEnd = clients[0].latestView.phaseEndsAt;
      const extRes = await clients[0].emitAck(CLIENT_EVENTS.HOST_EXTEND, { seconds: 30 });
      expect(extRes.ok).toBe(true);
      expect(extRes.phaseEndsAt).toBeGreaterThan(beforeEnd + 25_000);

      // Pause then resume preserves remaining time
      const pauseRes = await clients[0].pause();
      expect(pauseRes.ok).toBe(true);
      expect(pauseRes.paused).toBe(true);
      await waitFor(() => clients[1].latestView?.paused === true, { timeoutMs: 3000 });

      await sleep(150);
      const resumeRes = await clients[0].pause();
      expect(resumeRes.ok).toBe(true);
      expect(resumeRes.paused).toBe(false);
      await waitFor(() => clients[1].latestView?.paused === false && clients[1].latestView?.phaseEndsAt > Date.now(), { timeoutMs: 3000 });

      // Host restart returns all players to LOBBY
      const restartRes = await clients[0].emitAck(CLIENT_EVENTS.HOST_RESTART, {});
      expect(restartRes.ok).toBe(true);
      await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.LOBBY), { timeoutMs: 3000 });
      expect(clients[0].latestView.players).toHaveLength(6);
      expect(clients[0].latestView.log).toEqual([]);
    } finally {
      await closeAll(clients);
    }
  }, 25_000);

  it("keeps host controls working for the creator after they are eliminated in-game", async () => {
    const prevDev = process.env.DEV_MODE;
    process.env.DEV_MODE = "1";
    const { url } = await start();
    const clients = makeClients(url, 6);
    await connectAll(clients);
    try {
      const createRes = await clients[0].createRoom({
        edition: "simple",
        settings: { mafiaSecs: 30, doctorSecs: 30, discussionSecs: 30, voteSecs: 5 },
      });
      for (let i = 1; i < clients.length; i++) await clients[i].joinRoom(createRes.code);

      // Creator and P2 are mafia; the doctor dies night 1, so the creator can
      // be voted out on day 1 while the game keeps going (mafia still alive).
      expect((await clients[0].setSettings({ mafiaCount: 2 })).ok).toBe(true);
      const plan = {
        [clients[0].playerId]: "mafia",
        [clients[1].playerId]: "mafia",
        [clients[2].playerId]: "doctor",
        [clients[3].playerId]: "civilian",
        [clients[4].playerId]: "civilian",
        [clients[5].playerId]: "civilian",
      };
      expect((await clients[0].emitAck("dev:setRoles", { assignments: plan })).ok).toBe(true);
      expect((await clients[0].startGame()).ok).toBe(true);

      await waitFor(() => clients[0].latestView?.phase === PHASES.DAWN, { timeoutMs: 15_000 });
      await clients[0].skip();
      await waitFor(() => clients[0].latestView?.phase === PHASES.DISCUSSION, { timeoutMs: 5_000 });
      await clients[0].skip();
      await waitFor(() => clients[0].latestView?.me?.alive === false, { timeoutMs: 10_000 });

      // The creator is dead, but the game is still running and the panel data
      // still marks them as host.
      expect(clients[0].latestView.phase).not.toBe(PHASES.GAME_OVER);
      expect(clients[0].latestView.creatorId).toBe(clients[0].playerId);
      expect(clients[0].latestView.isHost).toBe(true);
      expect(clients[4].latestView.isHost).toBe(false);

      // Non-hosts are still rejected.
      const denied = await clients[4].pause();
      expect(denied.ok).toBe(false);
      expect(denied.error.code).toBe("NOT_CREATOR");

      // Host pause/resume keeps working for the eliminated creator.
      const pauseRes = await clients[0].pause();
      expect(pauseRes.ok).toBe(true);
      expect(pauseRes.paused).toBe(true);
      await waitFor(() => clients[1].latestView?.paused === true, { timeoutMs: 3_000 });
      const resumeRes = await clients[0].pause();
      expect(resumeRes.ok).toBe(true);
      expect(resumeRes.paused).toBe(false);

      // Skip through round 2's night until the next discussion starts.
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        const current = clients[0].latestView;
        if (current?.phase === PHASES.DISCUSSION && current?.round === 2) break;
        if (
          current?.phase === PHASES.VOTE_RESULT ||
          current?.phase === PHASES.NIGHT_MAFIA ||
          current?.phase === PHASES.DAWN
        ) {
          await clients[0].skip().catch(() => {});
        }
        await sleep(50);
      }
      expect(clients[0].latestView?.phase).toBe(PHASES.DISCUSSION);
      const beforeEnd = clients[0].latestView.phaseEndsAt;
      const extRes = await clients[0].emitAck(CLIENT_EVENTS.HOST_EXTEND, { seconds: 30 });
      expect(extRes.ok).toBe(true);
      expect(extRes.phaseEndsAt).toBeGreaterThan(beforeEnd + 25_000);

      // Restart as the dead creator returns the room to the lobby.
      const restartRes = await clients[0].emitAck(CLIENT_EVENTS.HOST_RESTART, {});
      expect(restartRes.ok).toBe(true);
      await waitFor(
        () => clients.every((c) => c.latestView?.phase === PHASES.LOBBY),
        { timeoutMs: 3_000 }
      );
    } finally {
      await closeAll(clients);
      if (prevDev === undefined) delete process.env.DEV_MODE;
      else process.env.DEV_MODE = prevDev;
    }
  }, 30_000);

  it("adds bots with metadata and lets them play their roles", async () => {
    const prevDev = process.env.DEV_MODE;
    process.env.DEV_MODE = "1"; // 3-player rooms for a fast bot test
    const { url } = await start();
    const host = new BotClient({ url, name: "Host" });
    await host.connect();
    try {
      const cues = [];
      host.socket.on(SERVER_EVENTS.NARRATOR_CUE, (p) => cues.push(p));
      const createRes = await host.createRoom({
        edition: "simple",
        settings: { mafiaSecs: 30, doctorSecs: 30, discussionSecs: 5, voteSecs: 5 },
      });
      expect(createRes.ok).toBe(true);

      const bot1 = await host.emitAck("dev:addBot", {});
      const bot2 = await host.emitAck("dev:addBot", {});
      const bot3 = await host.emitAck("dev:addBot", {});
      expect(bot1.ok).toBe(true);
      expect(bot2.ok).toBe(true);
      expect(bot3.ok).toBe(true);
      expect(bot1.playerId).not.toBe(bot2.playerId);

      await waitFor(() => host.latestView?.players?.length === 4, { timeoutMs: 3000 });
      const bots = host.latestView.players.filter((p) => p.isBot);
      expect(bots).toHaveLength(3);
      expect(new Set(bots.map((b) => b.name)).size).toBe(3);
      expect(bots.every((b) => b.connected)).toBe(true);

      // Deterministic roles: Host = civilian, bot1 = mafia, bot2 = doctor,
      // bot3 = civilian. With 4 players a night kill cannot end the game, so
      // the game is guaranteed to reach DAWN.
      const plan = {
        [host.playerId]: "civilian",
        [bot1.playerId]: "mafia",
        [bot2.playerId]: "doctor",
        [bot3.playerId]: "civilian",
      };
      const planRes = await host.emitAck("dev:setRoles", { assignments: plan });
      expect(planRes.ok).toBe(true);

      const startRes = await host.startGame();
      expect(startRes.ok).toBe(true);

      // Bots must confirm roles, pick a kill, lock it, save and confirm the
      // save so dawn arrives without waiting for the 20s/30s timers.
      await waitFor(() => host.latestView?.phase === PHASES.DAWN, { timeoutMs: 10_000 });
      expect(host.latestView.log.some((e) => e.round === 1)).toBe(true);

      // The night result should be spoken by name/event, not just "dawn".
      const report = cues.find((c) => c.cue === "night_report");
      expect(report?.text).toMatch(/The mafia attacked|Nobody died/);
      expect(report?.preferText).toBe(true);
    } finally {
      await host.disconnect();
      if (prevDev === undefined) delete process.env.DEV_MODE;
      else process.env.DEV_MODE = prevDev;
    }
  }, 30_000);

  it("leaving the lobby frees the seat and the display name", async () => {
    const { url } = await start();
    const host = new BotClient({ url, name: "Host" });
    const guest = new BotClient({ url, name: "Guest" });
    const guestAgain = new BotClient({ url, name: "Guest" });
    await connectAll([host, guest, guestAgain]);
    try {
      const createRes = await host.createRoom({ edition: "simple" });
      expect(createRes.ok).toBe(true);
      const joinRes = await guest.joinRoom(createRes.code);
      expect(joinRes.ok).toBe(true);

      const leaveRes = await guest.emitAck(CLIENT_EVENTS.ROOM_LEAVE, {});
      expect(leaveRes.ok).toBe(true);
      await waitFor(() => host.latestView?.players?.length === 1, { timeoutMs: 3000 });

      // A brand-new socket can reuse the name immediately.
      const rejoinRes = await guestAgain.joinRoom(createRes.code);
      expect(rejoinRes.ok).toBe(true);
      expect(rejoinRes.view.players.map((p) => p.name).sort()).toEqual(["Guest", "Host"]);
    } finally {
      await closeAll([host, guest, guestAgain]);
    }
  }, 20_000);

  it("releases a disconnected lobby seat when someone rejoins with the same name", async () => {
    const { url } = await start();
    const host = new BotClient({ url, name: "Host" });
    const guest = new BotClient({ url, name: "Guest" });
    const guestAgain = new BotClient({ url, name: "Guest" });
    await connectAll([host, guest, guestAgain]);
    try {
      const createRes = await host.createRoom({ edition: "simple" });
      const joinRes = await guest.joinRoom(createRes.code);
      expect(joinRes.ok).toBe(true);
      const oldGuestId = guest.playerId;

      // Close the tab (no Leave button): the seat stays reserved for a token
      // rejoin, but a new device with the same display name may reuse it.
      await guest.disconnect();
      await waitFor(
        () => host.latestView?.players?.find((p) => p.name === "Guest")?.connected === false,
        { timeoutMs: 3000 }
      );

      const againRes = await guestAgain.joinRoom(createRes.code);
      expect(againRes.ok).toBe(true);
      expect(againRes.playerId).not.toBe(oldGuestId);
      const guests = host.latestView.players.filter((p) => p.name === "Guest");
      expect(guests).toHaveLength(1);
      expect(guests[0].connected).toBe(true);

      // The replaced seat's old token must not be able to hijack the new one.
      await guest.connect();
      const staleRejoin = await guest.rejoin();
      expect(staleRejoin.ok).toBe(false);
      expect(staleRejoin.error.code).toBe("INVALID_REJOIN");
    } finally {
      await closeAll([host, guest, guestAgain]);
    }
  }, 20_000);

  it("keeps the creator as host when they reconnect quickly", async () => {
    const { url } = await start();
    const clients = makeClients(url, 3);
    await connectAll(clients);
    try {
      const createRes = await clients[0].createRoom({ edition: "simple" });
      await clients[1].joinRoom(createRes.code);
      await clients[2].joinRoom(createRes.code);

      const creatorId = clients[0].playerId;
      const code = clients[0].code;
      const token = clients[0].rejoinToken;
      await clients[0].disconnect();
      await sleep(150);

      clients[0].code = code;
      clients[0].playerId = creatorId;
      clients[0].rejoinToken = token;
      await clients[0].connect();
      const rejoinRes = await clients[0].rejoin();
      expect(rejoinRes.ok).toBe(true);
      await waitFor(() => clients[1].latestView?.creatorId === creatorId, { timeoutMs: 3000 });
      expect(clients[0].latestView.creatorId).toBe(creatorId);
    } finally {
      await closeAll(clients);
    }
  }, 20_000);

  it("hands host controls to a connected human when the creator leaves the lobby", async () => {
    const { url } = await start();
    const host = new BotClient({ url, name: "Host" });
    const guest = new BotClient({ url, name: "Guest" });
    await connectAll([host, guest]);
    try {
      const createRes = await host.createRoom({ edition: "simple" });
      await guest.joinRoom(createRes.code);
      const guestId = guest.playerId;

      const leaveRes = await host.emitAck(CLIENT_EVENTS.ROOM_LEAVE, {});
      expect(leaveRes.ok).toBe(true);
      await waitFor(() => guest.latestView?.creatorId === guestId, { timeoutMs: 3000 });
      expect(guest.latestView.players.map((p) => p.name)).toEqual(["Guest"]);
    } finally {
      await closeAll([host, guest]);
    }
  }, 20_000);
});
