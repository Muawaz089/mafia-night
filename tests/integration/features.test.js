import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

async function closeAll(clients) {
  for (const c of clients) {
    try {
      await c.disconnect();
    } catch {}
  }
}

async function joinSix(url, { autoPlay = true, autoReady = true } = {}) {
  const clients = Array.from(
    { length: 6 },
    (_, i) => new BotClient({ url, name: `P${i + 1}`, autoPlay, autoReady })
  );
  for (const c of clients) await c.connect();
  const createRes = await clients[0].createRoom({
    edition: "simple",
    settings: { mafiaSecs: 30, doctorSecs: 30, discussionSecs: 30, voteSecs: 30 },
  });
  expect(createRes.ok).toBe(true);
  for (let i = 1; i < clients.length; i++) {
    expect((await clients[i].joinRoom(createRes.code)).ok).toBe(true);
  }
  return { clients, code: createRes.code };
}

describe("new multiplayer features", () => {
  it("requires every human player to press Ready before the creator can start", async () => {
    const { url } = await start();
    const { clients } = await joinSix(url, { autoPlay: false, autoReady: false });
    try {
      const denied = await clients[0].startGame();
      expect(denied.ok).toBe(false);
      expect(denied.error.code).toBe("NOT_READY");
      expect(denied.error.message).toContain("P1");
      expect(denied.error.message).toContain("P6");

      await clients[1].setReady(true);
      expect((await clients[0].startGame()).error?.code).toBe("NOT_READY");

      for (const c of clients) expect((await c.setReady(true)).ok).toBe(true);
      await waitFor(() => clients.every((c) => c.latestView?.allReady === true), {
        timeoutMs: 3000,
      });
      const started = await clients[0].startGame();
      expect(started.ok).toBe(true);
      await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.ROLE_REVEAL), {
        timeoutMs: 5000,
      });
    } finally {
      await closeAll(clients);
    }
  }, 20_000);

  it("allows chat during voting, keeps dead chat out of public views, and hides it from the display", async () => {
    const { url } = await start();
    const { clients, code } = await joinSix(url, { autoPlay: false });
    const watcher = new BotClient({ url, name: "Display", autoPlay: false });
    await watcher.connect();
    try {
      const watchRes = await watcher.emitAck(CLIENT_EVENTS.ROOM_WATCH, { code });
      expect(watchRes.ok).toBe(true);
      expect(watchRes.view.display).toBe(true);
      expect(watchRes.view.me).toBeNull();

      expect((await clients[0].startGame()).ok).toBe(true);
      await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.ROLE_REVEAL), {
        timeoutMs: 5000,
      });
      for (const c of clients) await c.emitAck("role:confirm", {});
      await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.NIGHT_MAFIA), {
        timeoutMs: 5000,
      });

      const mafia = clients.find((c) => c.latestView?.me?.roleId === ROLE_IDS.MAFIA);
      const killTarget = mafia.latestView.players.find(
        (p) => p.alive && p.id !== mafia.playerId
      );
      expect(killTarget).toBeTruthy();
      expect(
        (await mafia.emitAck(CLIENT_EVENTS.NIGHT_SELECT, { targetId: killTarget.id })).ok
      ).toBe(true);
      expect((await mafia.emitAck(CLIENT_EVENTS.NIGHT_LOCK, {})).ok).toBe(true);

      await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.NIGHT_DOCTOR), {
        timeoutMs: 5000,
      });
      const doctor = clients.find((c) => c.latestView?.me?.roleId === ROLE_IDS.DOCTOR);
      const saveTarget = doctor.latestView.players.find(
        (p) => p.alive && p.id !== killTarget.id
      );
      expect(saveTarget).toBeTruthy();
      expect(
        (await doctor.emitAck(CLIENT_EVENTS.NIGHT_SAVE, { targetId: saveTarget.id })).ok
      ).toBe(true);
      await clients[0].skip();

      await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.DAWN), {
        timeoutMs: 5000,
      });
      expect(
        clients[0].latestView.players.find((p) => p.id === killTarget.id)?.alive
      ).toBe(false);

      await clients[0].skip();
      await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.DISCUSSION), {
        timeoutMs: 5000,
      });
      await clients[0].skip();
      await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.VOTE), {
        timeoutMs: 5000,
      });

      const living = clients.filter((c) => c.latestView?.me?.alive);
      const voteChat = "last words before the vote";
      const chatRes = await living[0].sendChat(voteChat);
      expect(chatRes.ok).toBe(true);
      expect(chatRes.channel).toBe("public");
      await waitFor(
        () =>
          living.every((c) =>
            (c.latestView?.chat || []).some((m) => m.text === voteChat && m.channel === "public")
          ),
        { timeoutMs: 3000 }
      );

      const dead = clients.find((c) => c.playerId === killTarget.id);
      const secret = "dead chat never reaches the display";
      const deadRes = await dead.sendChat(secret);
      expect(deadRes.ok).toBe(true);
      expect(deadRes.channel).toBe("spectator");
      await sleep(150);

      for (const c of living) {
        expect((c.latestView?.chat || []).some((m) => m.text === secret)).toBe(false);
      }
      expect(watcher.latestView?.display).toBe(true);
      expect(watcher.latestView?.me).toBeNull();
      expect((watcher.latestView?.chat || []).some((m) => m.text === secret)).toBe(false);
      expect(watcher.views.every((v) => !(v.chat || []).some((m) => m.text === secret))).toBe(true);
      for (const v of watcher.views) {
        if (!v || v.phase === PHASES.GAME_OVER) continue;
        for (const p of v.players || []) {
          if (p.alive) expect(p.roleId).toBeUndefined();
        }
      }
      for (const c of living) {
        expect(c.views.every((v) => !(v.chat || []).some((m) => m.text === secret))).toBe(true);
      }
    } finally {
      await closeAll([...clients, watcher]);
    }
  }, 40_000);

  it("adds bots in non-dev mode and starts with them auto-ready", async () => {
    const { url } = await start();
    const creator = new BotClient({ url, name: "Host", autoPlay: false });
    await creator.connect();
    try {
      const created = await creator.createRoom({
        edition: "simple",
        settings: { mafiaSecs: 5, doctorSecs: 5, discussionSecs: 5, voteSecs: 5 },
      });
      expect(created.ok).toBe(true);
      for (let i = 0; i < 5; i++) {
        const res = await creator.emitAck(CLIENT_EVENTS.HOST_ADD_BOT, {});
        expect(res.ok).toBe(true);
      }
      await waitFor(
        () => creator.latestView?.players?.length === 6 && creator.latestView?.players?.filter((p) => p.isBot).length === 5,
        { timeoutMs: 3000 }
      );
      const bots = creator.latestView.players.filter((p) => p.isBot);
      expect(bots.every((b) => b.ready === true)).toBe(true);

      const startRes = await creator.startGame();
      expect(startRes.ok).toBe(true);
      await waitFor(() => creator.latestView?.phase === PHASES.ROLE_REVEAL, { timeoutMs: 5000 });

      const removed = await creator.emitAck(CLIENT_EVENTS.HOST_REMOVE_BOT, {});
      expect(removed.ok).toBe(false);
      expect(removed.error.code).toBe("INVALID_PHASE");
    } finally {
      await creator.disconnect();
    }
  }, 20_000);

  it("restores lobby rooms and rejoin tokens after a server restart", async () => {
    const storeFile = path.join(
      os.tmpdir(),
      `mafia-night-rooms-${Date.now()}-${Math.random().toString(16).slice(2)}.json`
    );
    const silent = { log() {}, error() {}, warn() {} };
    let srv = createAppServer({ logger: silent, persist: true, storeFile });
    await new Promise((resolve) => srv.httpServer.listen(0, resolve));
    const url = `http://127.0.0.1:${srv.httpServer.address().port}`;
    const host = new BotClient({ url, name: "Host", autoPlay: false, autoReady: false });
    await host.connect();
    try {
      const created = await host.createRoom({
        edition: "simple",
        settings: { mafiaSecs: 5, doctorSecs: 5, discussionSecs: 5, voteSecs: 5 },
      });
      expect(created.ok).toBe(true);
      expect((await host.emitAck(CLIENT_EVENTS.HOST_ADD_BOT, {})).ok).toBe(true);
      const { code, playerId, rejoinToken } = host;
      await waitFor(() => fs.existsSync(storeFile), { timeoutMs: 3000 });
      await sleep(600);

      srv.rooms.stop();
      await new Promise((resolve) => srv.io.close(() => resolve()));
      await new Promise((resolve) => srv.httpServer.close(() => resolve()));
      await host.disconnect().catch(() => {});

      srv = createAppServer({ logger: silent, persist: true, storeFile });
      await new Promise((resolve) => srv.httpServer.listen(0, resolve));
      servers.push(srv);
      const url2 = `http://127.0.0.1:${srv.httpServer.address().port}`;

      const revived = new BotClient({ url: url2, name: "Host", autoPlay: false, autoReady: false });
      await revived.connect();
      revived.code = code;
      revived.playerId = playerId;
      revived.rejoinToken = rejoinToken;
      const rejoin = await revived.rejoin();
      expect(rejoin.ok).toBe(true);
      expect(rejoin.view.code).toBe(code);
      expect(rejoin.view.phase).toBe(PHASES.LOBBY);
      expect(rejoin.view.players).toHaveLength(2);
      expect(rejoin.view.players.filter((p) => p.isBot)).toHaveLength(1);
      expect(rejoin.view.me.id).toBe(playerId);
      await revived.disconnect();
    } finally {
      try {
        srv.rooms.stop();
        await new Promise((resolve) => srv.io.close(() => resolve()));
        await new Promise((resolve) => srv.httpServer.close(() => resolve()));
      } catch {}
      servers = servers.filter((s) => s !== srv);
      fs.rmSync(storeFile, { force: true });
    }
  }, 25_000);

  it("broadcasts a public-only display view without role or action leakage", async () => {
    const { url } = await start();
    const { clients, code } = await joinSix(url, { autoPlay: false });
    const watcher = new BotClient({ url, name: "Display", autoPlay: false });
    await watcher.connect();
    try {
      const watchRes = await watcher.emitAck(CLIENT_EVENTS.ROOM_WATCH, { code });
      expect(watchRes.ok).toBe(true);
      expect(watchRes.view.allReady).toBe(true);

      await clients[0].setReady(false);
      await waitFor(() => watcher.latestView?.allReady === false, { timeoutMs: 3000 });
      await clients[0].setReady(true);
      await waitFor(() => watcher.latestView?.allReady === true, { timeoutMs: 3000 });

      // Display viewers must not receive host-only narration ACK flows.
      const cues = [];
      watcher.socket.on(SERVER_EVENTS.NARRATOR_CUE, (p) => cues.push(p));
      expect((await clients[0].startGame()).ok).toBe(true);
      await waitFor(() => watcher.latestView?.phase === PHASES.ROLE_REVEAL, { timeoutMs: 5000 });
      expect(cues).toEqual([]);
      expect(watcher.latestView.me).toBeNull();
      expect(watcher.latestView.players.every((p) => p.roleId === undefined)).toBe(true);
    } finally {
      await closeAll([...clients, watcher]);
    }
  }, 25_000);
});
