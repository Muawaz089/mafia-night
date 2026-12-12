import { PHASES } from "../../../shared/events.js";

const ENABLED_KEY = "mafia-night.narration";
const SETTINGS_KEY = "mafia-night.narration.settings";
const DEFAULT_SETTINGS = Object.freeze({ enabled: true, volume: 1, rate: 0.98, voiceName: "" });
// A short, silent PCM clip primes the same media element used by the cues.
const SILENT_CLIP = "data:audio/wav;base64,UklGRmQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YUAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA";

export const NARRATION_TEXT = Object.freeze({
  night_start: "Night falls. Everyone close your eyes.",
  mafia_wake: "Mafia, wake up and choose your target.",
  mafia_sleep: "Mafia, close your eyes.",
  doctor_wake: "Doctor, wake up and choose someone to save.",
  doctor_sleep: "Doctor, close your eyes.",
  dawn: "Dawn breaks. Everyone wake up.",
  vote_start: "Discussion is over. Cast your secret vote.",
  // Generic result clips used when neither server speech nor browser speech
  // is available. The dynamic report normally says the real player names.
  night_report_saved: "A player was attacked, but the doctor saved them.",
  night_report_killed: "A player was attacked and eliminated.",
  night_report_nobody: "Nobody died last night.",
  night_report_mafia_caught: "The mafia attacked Grandma, but Grandma caught them. The mafia was removed, and the target lives.",
  vote_report_eliminated: "The town voted to eliminate a player.",
  vote_report_tied: "The vote was tied. Nobody was eliminated.",
  vote_report_no_elimination: "Nobody was eliminated.",
  game_over_town: "All the mafia have been caught. Town wins.",
  game_over_mafia: "The mafia has eliminated the whole town. Mafia wins.",
  you_have_been_killed: "You have been killed.",
});

const PUBLIC_CUES = new Set(["dawn", "vote_start", "night_report", "vote_report"]);

export function isPublicNarrationCue(cue) {
  return PUBLIC_CUES.has(cue);
}

let audioUnlocked = false;
let audioPlayer = null;
let audioContext = null;
let narrationSettings;
let cancelCurrentAudio = null;
let cancelCurrentSpeech = null;
let speechEngineFailedAt = 0;
const queue = [];
let playing = false;
let drainToken = 0;

function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function getNarrationSettings() {
  if (narrationSettings) return narrationSettings;
  let enabled = DEFAULT_SETTINGS.enabled;
  let stored = {};
  try {
    const rawEnabled = window.localStorage.getItem(ENABLED_KEY);
    if (rawEnabled !== null) enabled = rawEnabled !== "false";
    stored = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || "{}") || {};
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
    window.localStorage.setItem(ENABLED_KEY, next.enabled ? "true" : "false");
    window.localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ volume: next.volume, rate: next.rate, voiceName: next.voiceName })
    );
  } catch {}
  narrationSettings = next;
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

export function isAudioUnlocked() {
  return audioUnlocked || audioContext?.state === "running";
}

function getAudioPlayer() {
  if (typeof Audio === "undefined") return null;
  if (!audioPlayer) audioPlayer = new Audio();
  return audioPlayer;
}

/** Prime the narration player directly inside the host's tap handler. */
export async function initAudio() {
  if (typeof window === "undefined") return false;
  // Keep the context alive after the tap, so cues can still play if the
  // phone rejects a later HTMLMediaElement.play() outside a gesture.
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!audioContext && AudioContext) audioContext = new AudioContext();
    if (audioContext && audioContext.state !== "running") audioContext.resume().catch(() => {});
  } catch {}
  if (audioUnlocked || cancelCurrentAudio) return isAudioUnlocked();
  const audio = getAudioPlayer();
  if (!audio) return isAudioUnlocked();
  try {
    window.speechSynthesis?.getVoices();
  } catch {}
  try {
    audio.src = SILENT_CLIP;
    await audio.play();
    audioUnlocked = true;
  } catch {}
  return isAudioUnlocked();
}

export function stopNarration() {
  drainToken += 1;
  const pending = queue.splice(0);
  for (const item of pending) item.resolve?.("stopped");
  playing = false;

  const audioCancel = cancelCurrentAudio;
  cancelCurrentAudio = null;
  audioCancel?.();

  const speechCancel = cancelCurrentSpeech;
  cancelCurrentSpeech = null;
  speechCancel?.();
  try {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  } catch {}
}

export function syncNarration(previous, next) {
  // The public night report can finish as discussion opens.
  const dawnToDiscussion = previous?.phase === PHASES.DAWN && next?.phase === PHASES.DISCUSSION;
  if (
    previous?.code !== next?.code ||
    previous?.creatorId !== next?.creatorId ||
    previous?.round !== next?.round ||
    (previous?.phase !== next?.phase && !dawnToDiscussion) ||
    next?.paused
  ) {
    stopNarration();
  }
}

/**
 * Queue a narration cue. Fixed phase cues play their recorded clip first.
 * Dynamic cues (night/vote reports) set `text` and `preferText` so the server
 * can say player names, with browser speech and a generic clip as fallbacks.
 *
 * Resolves with "clip", "tts", "unavailable" or "stopped" so callers such as
 * the lobby's Test voice button can report what actually happened.
 */
export function playNarrationCue(cue, options = {}) {
  const text = options.text ?? NARRATION_TEXT[cue] ?? "";
  if (!cue && !text) return Promise.resolve("unavailable");
  if (!options.force && !isNarrationEnabled()) return Promise.resolve("unavailable");
  return new Promise((resolve) => {
    queue.push({
      cue: cue || null,
      text,
      fallbackCue: options.fallbackCue || null,
      preferText: !!options.preferText,
      force: !!options.force,
      resolve,
    });
    if (!playing) {
      const token = ++drainToken;
      drainQueue(token);
    }
  });
}

/**
 * Silence every pending cue and announce the local player's death. The death
 * screen owns the audio while it is visible, so this cue plays even when the
 * room narration setting is muted.
 */
export function playDeathCue() {
  stopNarration();
  return playNarrationCue("you_have_been_killed", { force: true });
}

async function drainQueue(token) {
  if (playing) return;
  playing = true;
  try {
    while (queue.length > 0) {
      if (token !== drainToken) break;
      const item = queue.shift();
      let result = "unavailable";
      if (item.force || isNarrationEnabled()) {
        let played = false;

        // Fixed phase cue: prefer the bundled recording.
        if (item.cue && !item.preferText) {
          played = await tryPlayAudio(`/audio/${item.cue}.mp3`, token);
          if (token !== drainToken) {
            item.resolve("stopped");
            break;
          }
          if (played) result = "clip";
        }

        // Dynamic text: server speech first (works on devices with no system
        // voices), then the browser's own speech synthesis.
        if (!played && item.text) {
          const serverSpoke = await tryPlayServerSpeech(item.text, token);
          if (token !== drainToken) {
            item.resolve("stopped");
            break;
          }
          if (serverSpoke) {
            played = true;
            result = "tts";
          } else {
            const spoke = await speakFallback(item.text);
            if (token !== drainToken) {
              item.resolve("stopped");
              break;
            }
            if (spoke) {
              played = true;
              result = "tts";
            }
          }
        }

        // Last resort for a dynamic announcement: a generic recorded clip so
        // the table still hears that something happened.
        if (!played && item.fallbackCue) {
          const fallback = await tryPlayAudio(`/audio/${item.fallbackCue}.mp3`, token);
          if (token !== drainToken) {
            item.resolve("stopped");
            break;
          }
          if (fallback) result = "clip";
        }
      }
      item.resolve(result);
    }
  } finally {
    if (token === drainToken) playing = false;
  }
}

function tryPlayServerSpeech(text, token) {
  if (typeof window === "undefined" || typeof Audio === "undefined") return Promise.resolve(false);
  return tryPlayAudio(`/api/tts?text=${encodeURIComponent(text)}`, token);
}

async function tryPlayAudio(src, token) {
  const result = await tryPlayMedia(src);
  if (result !== true && (result === "blocked" || src.startsWith("/audio/")) &&
    token === drainToken && audioContext?.state === "running") {
    return playAudioBuffer(src, audioContext);
  }
  return result === true;
}

function tryPlayMedia(src) {
  const audio = getAudioPlayer();
  if (!audio) return Promise.resolve(false);
  return new Promise((resolve) => {
    const { volume, rate } = getNarrationSettings();
    audio.volume = volume;
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;
    audio.preload = "auto";
    audio.src = src;
    let settled = false;
    let safetyTimer = null;

    const cancel = () => finish(false);
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(safetyTimer);
      if (cancelCurrentAudio === cancel) cancelCurrentAudio = null;
      audio.onended = null;
      audio.onerror = null;
      audio.onplaying = null;
      if (result !== true) {
        try {
          audio.pause();
          audio.removeAttribute("src");
          audio.load();
        } catch {}
      }
      resolve(result);
    };

    cancelCurrentAudio = cancel;
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    // Fall back quickly when synthesis or loading stalls. Once the audio
    // starts, give longer reports time to finish.
    safetyTimer = setTimeout(() => finish(false), 2500);
    audio.onplaying = () => {
      audioUnlocked = true;
      clearTimeout(safetyTimer);
      audio.onplaying = null;
      safetyTimer = setTimeout(() => finish(false), 30_000);
    };
    const playFailed = (error) => {
      const blocked = error?.name === "NotAllowedError";
      if (!settled && blocked) audioUnlocked = false;
      finish(blocked ? "blocked" : false);
    };
    try {
      audio.play()?.catch(playFailed);
    } catch (error) {
      playFailed(error);
    }
  });
}

function playAudioBuffer(src, context) {
  return new Promise((resolve) => {
    const request = new AbortController();
    let source;
    let gain;
    let settled = false;
    let timer = setTimeout(() => finish(false), 2500);

    function cancel() {
      finish(false);
    }

    function finish(played) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (cancelCurrentAudio === cancel) cancelCurrentAudio = null;
      request.abort();
      if (source) {
        source.onended = null;
        if (!played) {
          try { source.stop(); } catch {}
        }
        source.disconnect();
      }
      gain?.disconnect();
      resolve(played);
    }

    cancelCurrentAudio = cancel;
    (async () => {
      try {
        const response = await fetch(src, { signal: request.signal });
        if (!response.ok) return finish(false);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        if (settled) return;
        if (context.state !== "running") return finish(false);
        source = context.createBufferSource();
        source.buffer = buffer;
        const { volume, rate } = getNarrationSettings();
        source.playbackRate.value = rate;
        gain = context.createGain();
        gain.gain.value = volume;
        gain.connect(context.destination);
        source.connect(gain);
        source.onended = () => finish(true);
        source.start();
        clearTimeout(timer);
        timer = setTimeout(() => finish(false), 30_000);
      } catch {
        finish(false);
      }
    })();
  });
}

function speakFallback(text) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return Promise.resolve(false);
  }
  const synth = window.speechSynthesis;
  const voicesNow = synth.getVoices?.() || [];
  // Remember a recent failure when the device has no speech engine, so a
  // multi-sentence report does not stall for seconds on every sentence.
  if (voicesNow.length === 0 && Date.now() - speechEngineFailedAt < 15_000) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let settled = false;
    let started = false;
    let waitTimer = null;
    let endTimer = null;
    let onVoicesChanged = null;

    const cancel = () => finish(false, true);
    const finish = (ok, cancelled = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(waitTimer);
      clearTimeout(endTimer);
      if (onVoicesChanged) synth.removeEventListener?.("voiceschanged", onVoicesChanged);
      if (cancelCurrentSpeech === cancel) cancelCurrentSpeech = null;
      if (!ok) {
        try {
          synth.cancel();
        } catch {}
        if (!started && !cancelled) speechEngineFailedAt = Date.now();
      }
      resolve(ok);
    };

    const begin = () => {
      if (settled) return;
      clearTimeout(waitTimer);
      waitTimer = null;
      try {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = "en-US";
        const { volume, rate, voiceName } = getNarrationSettings();
        utter.rate = rate;
        utter.volume = volume;
        const voices = synth.getVoices?.() || [];
        const voice =
          voices.find((v) => v.name === voiceName) ||
          voices.find((v) => /^en(-|_)?/i.test(v.lang) && v.localService) ||
          voices.find((v) => /^en/i.test(v.lang));
        if (voice) utter.voice = voice;

        utter.onstart = () => {
          started = true;
          clearTimeout(waitTimer);
          waitTimer = null;
        };
        utter.onend = () => finish(true);
        utter.onerror = () => finish(false);

        synth.speak(utter);
        try {
          synth.resume();
        } catch {}

        // Some browsers report "speaking" but never emit anything (for
        // example when no system speech engine is installed). Fail fast so
        // the Test voice button can explain the problem instead of hanging.
        waitTimer = setTimeout(() => {
          if (!started) finish(false);
        }, 1200);
        endTimer = setTimeout(() => {
          if (started) finish(false);
        }, 30_000);
      } catch {
        finish(false);
      }
    };

    cancelCurrentSpeech = cancel;

    if (voicesNow.length > 0) {
      begin();
      return;
    }

    // Chrome often exposes an empty voice list until "voiceschanged" fires.
    // Give it a brief moment, then try anyway because a few browsers speak
    // with a default voice even when getVoices() is empty.
    onVoicesChanged = () => {
      if (settled) return;
      synth.removeEventListener?.("voiceschanged", onVoicesChanged);
      onVoicesChanged = null;
      begin();
    };
    synth.addEventListener?.("voiceschanged", onVoicesChanged);
    waitTimer = setTimeout(onVoicesChanged, 350);
  });
}
