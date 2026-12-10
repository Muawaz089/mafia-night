import { NARRATION_TEXT } from "../../../shared/narration.js";

export { NARRATION_TEXT };

const ENABLED_KEY = "mafia-night.narration";
const SETTINGS_KEY = "mafia-night.narration.settings";
const DEFAULT_SETTINGS = Object.freeze({ enabled: true, volume: 1, rate: 0.98, voiceName: "" });

let audioUnlocked = false;
let currentAudio = null;
let currentItem = null;
let stopCurrentClip = null;
const queue = [];
let playing = false;
let generation = 0;

function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function getNarrationSettings() {
  let enabled = DEFAULT_SETTINGS.enabled;
  let stored = {};
  try {
    const rawEnabled = localStorage.getItem(ENABLED_KEY);
    if (rawEnabled !== null) enabled = rawEnabled !== "false";
    stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") || {};
  } catch {}
  return {
    enabled,
    volume: clamp(stored.volume ?? DEFAULT_SETTINGS.volume, 0, 1),
    rate: clamp(stored.rate ?? DEFAULT_SETTINGS.rate, 0.5, 1.5),
    voiceName: typeof stored.voiceName === "string" ? stored.voiceName : "",
  };
}

export function setNarrationSettings(patch = {}) {
  const current = getNarrationSettings();
  const next = {
    ...current,
    ...patch,
    volume: clamp(patch.volume ?? current.volume, 0, 1),
    rate: clamp(patch.rate ?? current.rate, 0.5, 1.5),
    voiceName:
      patch.voiceName !== undefined
        ? String(patch.voiceName || "")
        : current.voiceName,
  };
  try {
    localStorage.setItem(ENABLED_KEY, next.enabled ? "true" : "false");
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ volume: next.volume, rate: next.rate, voiceName: next.voiceName })
    );
  } catch {}
  if (!next.enabled) stopNarration();
  return next;
}

export function isNarrationEnabled() {
  return getNarrationSettings().enabled;
}

export function setNarrationEnabled(enabled) {
  setNarrationSettings({ enabled: !!enabled });
}

export function listNarrationVoices() {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  try {
    return window.speechSynthesis
      .getVoices()
      .map((v) => ({ name: v.name, lang: v.lang }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** Unlock browser audio playback and speech synthesis inside a user tap handler. */
export function initAudio() {
  if (typeof window === "undefined") return false;
  audioUnlocked = true;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      // Silent 1-frame buffer unlock for iOS Safari / Chrome autoplay policy
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
      setTimeout(() => ctx.close().catch(() => {}), 250);
    }
  } catch {}
  try {
    if ("speechSynthesis" in window) {
      // Prime voice list on browsers that load voices asynchronously
      window.speechSynthesis.getVoices();
    }
  } catch {}
  return audioUnlocked;
}

export function stopNarration() {
  generation++;
  const pending = queue.splice(0, queue.length);
  const active = currentItem;
  currentItem = null;
  playing = false;
  if (stopCurrentClip) stopCurrentClip();
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    } catch {}
    currentAudio = null;
  }
  try {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  } catch {}
  if (active) active.resolve();
  for (const item of pending) item.resolve();
}

/**
 * Queue a narration cue and resolve when the voice for that cue has finished.
 * Resolves immediately when narration is disabled, so the game never waits.
 */
export function playNarrationCue(cue) {
  if (!cue || !NARRATION_TEXT[cue]) return Promise.resolve();
  if (!isNarrationEnabled()) return Promise.resolve();
  return new Promise((resolve) => {
    queue.push({ cue, resolve });
    if (!playing) drainQueue();
  });
}

async function drainQueue() {
  if (playing) return;
  playing = true;
  const gen = generation;
  try {
    while (queue.length > 0 && gen === generation) {
      const item = queue.shift();
      currentItem = item;
      const playedClip = await tryPlayClip(item.cue);
      if (gen !== generation) {
        item.resolve();
        if (currentItem === item) currentItem = null;
        return;
      }
      if (!playedClip && isNarrationEnabled()) {
        await speakFallback(NARRATION_TEXT[item.cue]);
      }
      item.resolve();
      if (currentItem === item) currentItem = null;
    }
  } finally {
    if (gen === generation) playing = false;
    if (gen !== generation && currentItem) currentItem = null;
  }
}

function tryPlayClip(cue) {
  if (typeof Audio === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const audio = new Audio(`/audio/${cue}.mp3`);
    audio.volume = getNarrationSettings().volume;
    currentAudio = audio;
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      if (currentAudio === audio) currentAudio = null;
      if (stopCurrentClip === stopClip) stopCurrentClip = null;
      audio.onended = null;
      audio.onerror = null;
      resolve(ok);
    };
    const stopClip = () => finish(false);
    stopCurrentClip = stopClip;
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => finish(false));
    }
  });
}

function speakFallback(text) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    try {
      const settings = getNarrationSettings();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "en-US";
      utter.rate = settings.rate;
      utter.volume = settings.volume;
      if (settings.voiceName) {
        const voice = window.speechSynthesis
          .getVoices()
          .find((v) => v.name === settings.voiceName);
        if (voice) utter.voice = voice;
      }
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      // Safety timeout in case a mobile browser never fires onend
      const timeout = setTimeout(done, 7000);
      utter.onend = () => {
        clearTimeout(timeout);
        done();
      };
      utter.onerror = () => {
        clearTimeout(timeout);
        done();
      };
      window.speechSynthesis.speak(utter);
    } catch {
      resolve();
    }
  });
}
