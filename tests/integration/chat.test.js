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

function makeClients(url, n) {
  return Array.from(
    { length: n },
    (_, i) => new BotClient({ url, name: `P${i + 1}`, autoPlay: false })
  );
}

async function reachDiscussionWithDeath(clients) {
  const creator = clients[0];
  const createRes = await creator.createRoom({
    edition: "simple",
    settings: { mafiaSecs: 60, doctorSecs: 60, discussionSecs: 60, voteSecs: 60 },
  });
  expect(createRes.ok).toBe(true);
  for (let i = 1; i < clients.length; i++) {
    const res = await clients[i].joinRoom(createRes.code);
    expect(res.ok).toBe(true);
  }
  await creator.startGame();

  await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.ROLE_REVEAL), {
    timeoutMs: 5000,
  });
  for (const c of clients) {
    const res = await c.emitAck("role:confirm", {});
    expect(res.ok).toBe(true);
  }
  await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.NIGHT_MAFIA), {
    timeoutMs: 5000,
  });

  const mafia = clients.find((c) => c.latestView?.me?.roleId === ROLE_IDS.MAFIA);
  expect(mafia).toBeTruthy();
  const target = mafia.latestView.players.find((p) => p.alive && p.id !== mafia.playerId);
  expect(target).toBeTruthy();

  const selectRes = await mafia.emitAck(CLIENT_EVENTS.NIGHT_SELECT, { targetId: target.id });
  expect(selectRes.ok).toBe(true);
  const lockRes = await mafia.emitAck(CLIENT_EVENTS.NIGHT_LOCK, {});
  expect(lockRes.ok).toBe(true);

  await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.NIGHT_DOCTOR), {
    timeoutMs: 5000,
  });
  // Doctor does not save; skip to dawn where the target dies.
  await creator.skip();
  await waitFor(
    () => clients.every((c) => [PHASES.DAWN, PHASES.GAME_OVER].includes(c.latestView?.phase)),
    { timeoutMs: 5000 }
  );
  await creator.skip(); // dawn -> discussion (one death cannot end the game)
  await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.DISCUSSION), {
    timeoutMs: 5000,
  });

  return { targetId: target.id };
}

describe("chat channels", () => {
  it("gives living players day chat and keeps dead chat hidden from them", async () => {
    const { url } = await start();
    const clients = makeClients(url, 6);
    for (const c of clients) await c.connect();
    try {
      const { targetId } = await reachDiscussionWithDeath(clients);

      const living = clients.filter((c) => c.latestView?.me?.alive);
      const dead = clients.find((c) => c.playerId === targetId);
      expect(dead).toBeTruthy();
      expect(dead.latestView?.me?.alive).toBe(false);

      const dayText = "who was too quiet last night?";
      const dayRes = await living[0].sendChat(dayText);
      expect(dayRes.ok).toBe(true);
      expect(dayRes.channel).toBe("public");
      await waitFor(
        () =>
          living.every((c) =>
            (c.latestView?.chat || []).some((m) => m.text === dayText && m.channel === "public")
          ),
        { timeoutMs: 3000 }
      );
      // Eliminated players can still read the public channel.
      expect((dead.latestView?.chat || []).some((m) => m.text === dayText)).toBe(true);

      const deadText = "the quiet one is mafia";
      const deadRes = await dead.sendChat(deadText);
      expect(deadRes.ok).toBe(true);
      expect(deadRes.channel).toBe("spectator");
      await waitFor(() => (dead.latestView?.chat || []).some((m) => m.text === deadText), {
        timeoutMs: 3000,
      });
      await sleep(100);
      for (const c of living) {
        expect((c.latestView?.chat || []).some((m) => m.text === deadText)).toBe(false);
        expect(c.views.every((v) => !(v.chat || []).some((m) => m.text === deadText))).toBe(true);
      }

      const spoof = await living[0].emitAck(CLIENT_EVENTS.CHAT_SEND, {
        text: "pretending to be dead",
        channel: "spectator",
      });
      expect(spoof.ok).toBe(true);
      expect(spoof.channel).toBe("public");
    } finally {
      for (const c of clients) {
        try {
          await c.disconnect();
        } catch {}
      }
    }
  }, 30_000);

  it("rejects chat in the lobby and empty messages", async () => {
    const { url } = await start();
    const clients = makeClients(url, 6);
    for (const c of clients) await c.connect();
    try {
      const createRes = await clients[0].createRoom({ edition: "simple" });
      for (let i = 1; i < clients.length; i++) await clients[i].joinRoom(createRes.code);

      const lobbyRes = await clients[0].sendChat("hello");
      expect(lobbyRes.ok).toBe(false);
      expect(lobbyRes.error.code).toBe("INVALID_PHASE");

      await clients[0].startGame();
      await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.ROLE_REVEAL), {
        timeoutMs: 5000,
      });
      for (const c of clients) await c.emitAck("role:confirm", {});
      await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.NIGHT_MAFIA), {
        timeoutMs: 5000,
      });

      const creator = clients[0];
      await creator.skip(); // mafia -> doctor
      await creator.skip(); // doctor -> dawn
      await creator.skip(); // dawn -> discussion
      await waitFor(() => clients.every((c) => c.latestView?.phase === PHASES.DISCUSSION), {
        timeoutMs: 5000,
      });

      const emptyRes = await clients[0].sendChat("   ");
      expect(emptyRes.ok).toBe(false);
      expect(emptyRes.error.code).toBe("INVALID_MESSAGE");
    } finally {
      for (const c of clients) {
        try {
          await c.disconnect();
        } catch {}
      }
    }
  }, 30_000);
});
