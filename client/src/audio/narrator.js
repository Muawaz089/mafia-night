const ENABLED_KEY = "mafia-night.narration";

export const NARRATION_TEXT = Object.freeze({
  night_start: "Night falls. Everyone close your eyes.",
  mafia_wake: "Mafia, wake up and choose your target.",
  mafia_sleep: "Mafia, close your eyes.",
  doctor_wake: "Doctor, wake up and choose someone to save.",
  doctor_sleep: "Doctor, close your eyes.",
  dawn: "Dawn breaks. Everyone wake up.",
  vote_start: "Discussion is over. Cast your secret vote.",
});

let audioUnlocked = false;
let currentAudio = null;
const queue = [];
let playing = false;

export function isNarrationEnabled() {
  try {
    const val = localStorage.getItem(ENABLED_KEY);
    return val !== "false";
  } catch {
    return true;
  }
}

export function setNarrationEnabled(enabled) {
  try {
    localStorage.setItem(ENABLED_KEY, enabled ? "true" : "false");
  } catch {}
  if (!enabled) stopNarration();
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
  queue.length = 0;
  playing = false;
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
}

/** Queue a narration cue; tries recorded clip first and falls back to TTS. */
export function playNarrationCue(cue) {
  if (!cue || !NARRATION_TEXT[cue]) return;
  if (!isNarrationEnabled()) return;
  queue.push(cue);
  if (!playing) drainQueue();
}

async function drainQueue() {
  if (playing) return;
  playing = true;
  try {
    while (queue.length > 0) {
      const cue = queue.shift();
      if (!isNarrationEnabled()) break;
      const playedClip = await tryPlayClip(cue);
      if (!playedClip && isNarrationEnabled()) {
        await speakFallback(NARRATION_TEXT[cue]);
      }
    }
  } finally {
    playing = false;
  }
}

function tryPlayClip(cue) {
  if (typeof Audio === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const audio = new Audio(`/audio/${cue}.mp3`);
    currentAudio = audio;
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      if (currentAudio === audio) currentAudio = null;
      audio.onended = null;
      audio.onerror = null;
      resolve(ok);
    };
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
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "en-US";
      utter.rate = 0.98;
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
