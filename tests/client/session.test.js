import { afterEach, describe, expect, it, vi } from "vitest";

const KEY = "mafia-night.session";
const SAVED = { code: "ABCD", playerId: "p1", rejoinToken: "token", name: "Alex" };

function makeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: vi.fn((key) => (data.has(key) ? data.get(key) : null)),
    setItem: vi.fn((key, value) => data.set(key, String(value))),
    removeItem: vi.fn((key) => data.delete(key)),
    value: (key) => (data.has(key) ? data.get(key) : null),
  };
}

function stubBrowser({ session = {}, local = {}, navigation = "navigate" } = {}) {
  const sessionStorage = makeStorage(session);
  const localStorage = makeStorage(local);
  vi.stubGlobal("window", { sessionStorage, localStorage });
  vi.stubGlobal("performance", { getEntriesByType: () => [{ type: navigation }] });
  return { sessionStorage, localStorage };
}

async function importSession() {
  vi.resetModules();
  return import("../../client/src/lib/session.js");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("per-tab player sessions", () => {
  it("restores a session when the same tab is reloaded", async () => {
    const { sessionStorage } = stubBrowser({
      session: { [KEY]: JSON.stringify(SAVED) },
      navigation: "reload",
    });
    const { loadSession } = await importSession();
    expect(loadSession()).toEqual(SAVED);
    expect(sessionStorage.value(KEY)).toBe(JSON.stringify(SAVED));
  });

  it("restores a session after back/forward navigation", async () => {
    stubBrowser({ session: { [KEY]: JSON.stringify(SAVED) }, navigation: "back_forward" });
    const { loadSession } = await importSession();
    expect(loadSession()).toEqual(SAVED);
  });

  it("ignores and clears a copied session in a newly opened tab", async () => {
    const { sessionStorage } = stubBrowser({
      session: { [KEY]: JSON.stringify(SAVED) },
      navigation: "navigate",
    });
    const { loadSession } = await importSession();
    expect(loadSession()).toBeNull();
    expect(sessionStorage.value(KEY)).toBeNull();
  });

  it("migrates the legacy localStorage session into a reloaded tab", async () => {
    const { sessionStorage, localStorage } = stubBrowser({
      local: { [KEY]: JSON.stringify(SAVED) },
      navigation: "reload",
    });
    const { loadSession } = await importSession();
    expect(loadSession()).toEqual(SAVED);
    expect(sessionStorage.value(KEY)).toBe(JSON.stringify(SAVED));
    expect(localStorage.value(KEY)).toBeNull();
  });

  it("does not claim the legacy localStorage session in a new tab", async () => {
    const { sessionStorage, localStorage } = stubBrowser({
      local: { [KEY]: JSON.stringify(SAVED) },
      navigation: "navigate",
    });
    const { loadSession } = await importSession();
    expect(loadSession()).toBeNull();
    expect(sessionStorage.value(KEY)).toBeNull();
    expect(localStorage.value(KEY)).toBe(JSON.stringify(SAVED));
  });

  it("saves and clears only this tab's session", async () => {
    const { sessionStorage, localStorage } = stubBrowser();
    const { loadSession, saveSession, clearSession } = await importSession();
    expect(loadSession()).toBeNull();
    saveSession(SAVED);
    expect(loadSession()).toEqual(SAVED);
    expect(sessionStorage.value(KEY)).toBe(JSON.stringify(SAVED));
    expect(localStorage.value(KEY)).toBeNull();
    clearSession();
    expect(loadSession()).toBeNull();
    expect(sessionStorage.value(KEY)).toBeNull();
  });
});
