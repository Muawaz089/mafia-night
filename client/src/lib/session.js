const KEY = "mafia-night.session";
let tabSession;
let bootSessionAllowed;

function navigationType() {
  try {
    if (typeof performance === "undefined") return "unknown";
    if (typeof performance.getEntriesByType === "function") {
      const entry = performance.getEntriesByType("navigation")?.[0];
      if (entry?.type) return entry.type;
    }
    const legacy = performance.navigation?.type;
    if (legacy === 0) return "navigate";
    if (legacy === 1) return "reload";
    if (legacy === 2) return "back_forward";
  } catch {}
  return "unknown";
}

function isSameTabLoad() {
  if (bootSessionAllowed !== undefined) return bootSessionAllowed;
  const type = navigationType();
  // Only a genuinely new navigation should abandon an inherited session.
  bootSessionAllowed = type !== "navigate";
  return bootSessionAllowed;
}

function readRawSession() {
  try {
    let raw = window.sessionStorage.getItem(KEY);
    if (!raw && isSameTabLoad()) {
      // Sessions used to live in localStorage, which is shared by every tab.
      // Recover an existing session only when this tab is reloading, so a
      // newly opened or duplicated tab cannot take over another player.
      raw = window.localStorage.getItem(KEY);
      if (raw) {
        window.sessionStorage.setItem(KEY, raw);
        window.localStorage.removeItem(KEY);
      }
    }
    return raw;
  } catch {
    return null;
  }
}

export function loadSession() {
  if (tabSession !== undefined) return tabSession;
  try {
    const raw = readRawSession();
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || !v.code || !v.playerId || !v.rejoinToken) return null;
    if (!isSameTabLoad()) {
      // A brand-new tab inherits a copy of the opener's session. Start that tab
      // fresh instead of hijacking the existing player's socket.
      window.sessionStorage.removeItem(KEY);
      return null;
    }
    tabSession = v;
    return tabSession;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  tabSession = session;
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // Private browsing / storage disabled: the game still works for this tab.
  }
}

export function clearSession() {
  tabSession = null;
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {}
}
