const KEY = "mafia-night.session";
let tabSession;

export function loadSession() {
  if (tabSession !== undefined) return tabSession;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || !v.code || !v.playerId || !v.rejoinToken) return null;
    tabSession = v;
    return tabSession;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  tabSession = session;
  try {
    localStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // Private browsing / storage disabled: the game still works for this tab.
  }
}

export function clearSession() {
  tabSession = null;
  try {
    localStorage.removeItem(KEY);
  } catch {}
}
