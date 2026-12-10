import fs from "node:fs";
import path from "node:path";

const DEFAULT_FILE = path.resolve(process.cwd(), ".data", "rooms.json");

export function isPersistenceEnabled() {
  if (process.env.NODE_ENV === "test") return false;
  if (process.env.PERSIST_ROOMS === "0" || process.env.PERSIST_ROOMS === "false") return false;
  if (process.env.PERSIST_ROOMS === "1" || process.env.PERSIST_ROOMS === "true") return true;
  return true;
}

export function createRoomStore({
  file = process.env.ROOMS_FILE || DEFAULT_FILE,
  logger = console,
  enabled = isPersistenceEnabled(),
} = {}) {
  let timer = null;
  let pending = null;

  function writeNow(rooms) {
    if (!enabled) return;
    try {
      const snapshot = {
        version: 1,
        savedAt: new Date().toISOString(),
        rooms: [...rooms.values()].map(serializeRoom),
      };
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(snapshot), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch (err) {
      logger.error?.("Could not persist rooms:", err?.message || err);
    }
  }

  function scheduleSave(rooms) {
    if (!enabled) return;
    pending = rooms;
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      if (pending) {
        writeNow(pending);
        pending = null;
      }
    }, 500);
    if (typeof timer.unref === "function") timer.unref();
  }

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (pending) {
      writeNow(pending);
      pending = null;
    }
  }

  function load() {
    if (!enabled) return [];
    try {
      if (!fs.existsSync(file)) return [];
      const raw = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!raw || raw.version !== 1 || !Array.isArray(raw.rooms)) return [];
      return raw.rooms;
    } catch (err) {
      logger.error?.("Could not load persisted rooms:", err?.message || err);
      return [];
    }
  }

  return { enabled, scheduleSave, flush, load, file };
}

export function serializeRoom(room) {
  return {
    code: room.code,
    game: room.game,
    creatorId: room.creatorId,
    ownerId: room.ownerId,
    tokens: [...(room.tokens || new Map()).entries()],
    chat: (room.chat || []).slice(-100),
    standings: room.standings,
    ready: [...(room.ready || [])],
    bots: [...(room.bots || [])],
    hostNotes: room.hostNotes || "",
  };
}
