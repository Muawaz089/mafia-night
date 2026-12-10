import { afterEach, describe, expect, it } from "vitest";
import { createAppServer } from "../../server/index.js";
import { BotClient, waitFor, sleep } from "../helpers/botClient.js";
import { PHASES, CLIENT_EVENTS } from "../../shared/events.js";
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

describe("narration gating", () => {
  it("blocks mafia and doctor actions until the host finishes each cue", async () => {
    const { url } = await start();
    const clients = Array.from({ length: 6 }, (_, i) => new BotClient({ url, name: `P${i + 1}` }));
    for (const c of clients) c.autoPlay = false;
    clients[0].autoAckNarration = false; // we drive narration manually

    for (const c of clients) await c.connect();
    try {
      const createRes = await clients[0].createRoom({
        edition: "simple",
        settings: { mafiaSecs: 30, doctorSecs: 30, discussionSecs: 30, voteSecs: 30 },
      });
      for (let i = 1; i < clients.length; i++) {
        const res = await clients[i].joinRoom(createRes.code);
        expect(res.ok).toBe(true);
      }
      expect((await clients[0].startGame()).ok).toBe(true);

      await waitFor(() => clients[0].latestView?.phase === PHASES.ROLE_REVEAL, { timeoutMs: 5000 });
      for (const c of clients) {
        const res = await c.emitAck("role:confirm", {});
        expect(res.ok).toBe(true);
      }

      const creator = clients[0];
      await waitFor(() => creator.latestView?.phase === PHASES.NIGHT_MAFIA, { timeoutMs: 5000 });
      expect(creator.latestView.narrationEndsAt).toBeGreaterThan(Date.now());
      expect(creator.latestView.phaseEndsAt).toBeNull();

      const mafia = clients.find((c) => c.latestView?.me?.roleId === ROLE_IDS.MAFIA);
      expect(mafia).toBeTruthy();
      const target = mafia.latestView.players.find(
        (p) => p.alive && p.id !== mafia.playerId && p.id !== mafia.latestView.night?.partner?.id
      );
      expect(target).toBeTruthy();

      const blocked = await mafia.emitAck(CLIENT_EVENTS.NIGHT_SELECT, { targetId: target.id });
      expect(blocked.ok).toBe(false);
      expect(blocked.error.code).toBe("NARRATING");

      // One finished cue is not enough: night_start + mafia_wake must both finish.
      await creator.emitAck(CLIENT_EVENTS.NARRATOR_DONE, { phase: PHASES.NIGHT_MAFIA });
      await sleep(50);
      const stillBlocked = await mafia.emitAck(CLIENT_EVENTS.NIGHT_SELECT, { targetId: target.id });
      expect(stillBlocked.error?.code).toBe("NARRATING");

      await creator.emitAck(CLIENT_EVENTS.NARRATOR_DONE, { phase: PHASES.NIGHT_MAFIA });
      await waitFor(() => creator.latestView?.phaseEndsAt > Date.now(), { timeoutMs: 5000 });
      expect(creator.latestView.narrationEndsAt).toBeNull();

      const selected = await mafia.emitAck(CLIENT_EVENTS.NIGHT_SELECT, { targetId: target.id });
      expect(selected.ok).toBe(true);
      const locked = await mafia.emitAck(CLIENT_EVENTS.NIGHT_LOCK, {});
      expect(locked.ok).toBe(true);

      await waitFor(() => creator.latestView?.phase === PHASES.NIGHT_DOCTOR, { timeoutMs: 5000 });
      expect(creator.latestView.narrationEndsAt).toBeGreaterThan(Date.now());
      expect(creator.latestView.phaseEndsAt).toBeNull();

      const doctor = clients.find((c) => c.latestView?.me?.roleId === ROLE_IDS.DOCTOR);
      expect(doctor).toBeTruthy();
      const doctorId = doctor.playerId;
      const doctorBlocked = await doctor.emitAck(CLIENT_EVENTS.NIGHT_SAVE, { targetId: doctorId });
      expect(doctorBlocked.ok).toBe(false);
      expect(doctorBlocked.error.code).toBe("NARRATING");

      await creator.emitAck(CLIENT_EVENTS.NARRATOR_DONE, { phase: PHASES.NIGHT_DOCTOR });
      await creator.emitAck(CLIENT_EVENTS.NARRATOR_DONE, { phase: PHASES.NIGHT_DOCTOR });
      await waitFor(() => creator.latestView?.phaseEndsAt > Date.now(), { timeoutMs: 5000 });

      const saved = await doctor.emitAck(CLIENT_EVENTS.NIGHT_SAVE, { targetId: doctorId });
      expect(saved.ok).toBe(true);
    } finally {
      for (const c of clients) {
        try { await c.disconnect(); } catch {}
      }
    }
  }, 20_000);

  it("ignores narrator:done from non-creator clients", async () => {
    const { url } = await start();
    const clients = Array.from({ length: 6 }, (_, i) =>
      new BotClient({ url, name: `Q${i + 1}`, autoPlay: false, autoAckNarration: false })
    );
    for (const c of clients) await c.connect();
    try {
      const createRes = await clients[0].createRoom({ edition: "simple" });
      for (let i = 1; i < clients.length; i++) await clients[i].joinRoom(createRes.code);
      await clients[0].startGame();
      await waitFor(() => clients[0].latestView?.phase === PHASES.ROLE_REVEAL, { timeoutMs: 5000 });
      for (const c of clients) await c.emitAck("role:confirm", {});
      await waitFor(() => clients[0].latestView?.phase === PHASES.NIGHT_MAFIA, { timeoutMs: 5000 });

      const before = clients[0].latestView.phaseEndsAt;
      expect(before).toBeNull();
      await clients[1].emitAck(CLIENT_EVENTS.NARRATOR_DONE, { phase: PHASES.NIGHT_MAFIA });
      await clients[1].emitAck(CLIENT_EVENTS.NARRATOR_DONE, { phase: PHASES.NIGHT_MAFIA });
      await sleep(100);
      expect(clients[0].latestView.phaseEndsAt).toBeNull();
    } finally {
      for (const c of clients) {
        try { await c.disconnect(); } catch {}
      }
    }
  }, 20_000);
});
