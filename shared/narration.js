export const NARRATION_TEXT = Object.freeze({
  night_start: "Night falls. Everyone close your eyes.",
  mafia_wake: "Mafia, wake up and choose your target.",
  mafia_sleep: "Mafia, close your eyes.",
  doctor_wake: "Doctor, wake up and choose someone to save.",
  doctor_sleep: "Doctor, close your eyes.",
  dawn: "Dawn breaks. Everyone wake up.",
  vote_start: "Discussion is over. Cast your secret vote.",
});

/**
 * Generous server-side estimate for how long a sequence of cues takes to speak.
 * Used only as a fallback when the host device cannot confirm cues finished.
 */
export function estimateNarrationMs(cues = []) {
  return cues.reduce((total, cue) => {
    const text = NARRATION_TEXT[cue] || "";
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    return total + Math.max(3500, words * 450 + 2000);
  }, 0);
}
