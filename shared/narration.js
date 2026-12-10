export const NARRATION_TEXT = Object.freeze({
  night_start: "Night falls. Everyone close your eyes.",
  mafia_wake: "Mafia, wake up and choose your target.",
  mafia_sleep: "Mafia, close your eyes.",
  doctor_wake: "Doctor, wake up and choose someone to save.",
  doctor_sleep: "Doctor, close your eyes.",
  dawn: "Dawn breaks. Everyone wake up.",
  vote_start: "Discussion is over. Cast your secret vote.",
  night_report_saved: "A player was attacked, but the doctor saved them.",
  night_report_killed: "A player was attacked and eliminated.",
  night_report_nobody: "Nobody died last night.",
  night_report_mafia_caught: "The mafia attacked Grandma, but Grandma caught them. The mafia was removed, and the target lives.",
  vote_report_eliminated: "The town voted to eliminate a player.",
  vote_report_tied: "The vote was tied. Nobody was eliminated.",
  vote_report_no_elimination: "Nobody was eliminated.",
  game_over_town: "All the mafia have been caught. Town wins.",
  game_over_mafia: "The mafia has eliminated the whole town. Mafia wins.",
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
