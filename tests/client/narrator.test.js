import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHASES } from "../../shared/events.js";

const audioDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../client/public/audio");
let narrator;

beforeEach(async () => {
  vi.resetModules();
  narrator = await import("../../client/src/audio/narrator.js");
});

afterEach(() => {
  narrator.stopNarration();
  vi.unstubAllGlobals();
});

describe("narration audio", () => {
  it("ships a recorded clip for every narration cue", () => {
    for (const cue of Object.keys(narrator.NARRATION_TEXT)) {
      const file = path.join(audioDir, `${cue}.mp3`);
      expect(fs.existsSync(file), `${cue}.mp3 should exist`).toBe(true);
      expect(fs.statSync(file).size, `${cue}.mp3 should not be empty`).toBeGreaterThan(1000);
    }
  });

  it("resolves instead of hanging when no audio backend exists", async () => {
    await expect(narrator.playNarrationCue("dawn")).resolves.toBe("unavailable");
  });

  it("ignores unknown cues", async () => {
    await expect(narrator.playNarrationCue("not-a-cue")).resolves.toBe("unavailable");
  });

  it("stops the old clip and clears queued lines when the phase changes", async () => {
    const { players, sources } = mockAudio();
    const night = { code: "ABCD", creatorId: "host", round: 1, phase: PHASES.NIGHT_MAFIA };
    const playing = narrator.playNarrationCue("night_start");
    const queued = narrator.playNarrationCue("mafia_wake");

    narrator.syncNarration(night, { ...night, phase: PHASES.NIGHT_DOCTOR });
    const current = narrator.playNarrationCue("doctor_wake");

    await expect(playing).resolves.toBe("stopped");
    await expect(queued).resolves.toBe("stopped");
    expect(players[0].pause).toHaveBeenCalledOnce();
    expect(sources).toEqual(["/audio/night_start.mp3", "/audio/doctor_wake.mp3"]);
    players[0].onended();
    await expect(current).resolves.toBe("clip");
  });

  it("lets the dawn announcement finish as discussion opens", async () => {
    const { players } = mockAudio();
    const dawn = { code: "ABCD", creatorId: "host", round: 1, phase: PHASES.DAWN };
    const playing = narrator.playNarrationCue("dawn");
    narrator.syncNarration(dawn, { ...dawn, phase: PHASES.DISCUSSION });
    expect(players[0].pause).not.toHaveBeenCalled();
    players[0].onended();
    await expect(playing).resolves.toBe("clip");
  });

  it("stops the current cue when the death announcement starts", async () => {
    const { players, sources } = mockAudio();
    const playing = narrator.playNarrationCue("dawn");
    const death = narrator.playDeathCue();

    await expect(playing).resolves.toBe("stopped");
    expect(sources).toEqual(["/audio/dawn.mp3", "/audio/you_have_been_killed.mp3"]);
    players[0].onended();
    await expect(death).resolves.toBe("clip");
  });

  it("plays the death announcement even when narration is muted", async () => {
    const { players, sources } = mockAudio();
    narrator.setNarrationSettings({ enabled: false });

    const death = narrator.playDeathCue();
    expect(sources).toEqual(["/audio/you_have_been_killed.mp3"]);
    players[0].onended();
    await expect(death).resolves.toBe("clip");
  });

  it("plays game cues on the media element primed by the host's tap", async () => {
    vi.stubGlobal("window", {});
    const { players, sources } = mockAudio();
    await expect(narrator.initAudio()).resolves.toBe(true);

    const playing = narrator.playNarrationCue("dawn");
    expect(players).toHaveLength(1);
    expect(sources).toEqual([expect.stringMatching(/^data:audio\/wav/), "/audio/dawn.mp3"]);
    players[0].onended();
    await expect(playing).resolves.toBe("clip");
  });

  it("uses the unlocked audio context when automatic media playback is blocked", async () => {
    const source = { connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), playbackRate: {} };
    const decode = vi.fn().mockResolvedValue({ duration: 3 });
    vi.stubGlobal("window", {
      AudioContext: class {
        state = "suspended";
        resume() {
          this.state = "running";
          return Promise.resolve();
        }
        decodeAudioData = decode;
        createBufferSource() { return source; }
        createGain() { return { gain: {}, connect: vi.fn(), disconnect: vi.fn() }; }
      },
    });
    const { players } = mockAudio();
    await narrator.initAudio();
    players[0].play = () => Promise.reject(new DOMException("Tap required", "NotAllowedError"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }));

    const playing = narrator.playNarrationCue("dawn");
    await vi.waitFor(() => expect(source.start).toHaveBeenCalledOnce());
    source.onended();
    await expect(playing).resolves.toBe("clip");
  });

  it("keeps private night instructions out of guest narration", () => {
    for (const cue of ["night_start", "mafia_wake", "mafia_sleep", "doctor_wake", "doctor_sleep"]) {
      expect(narrator.isPublicNarrationCue(cue)).toBe(false);
    }
    for (const cue of ["dawn", "vote_start", "night_report", "vote_report"]) {
      expect(narrator.isPublicNarrationCue(cue)).toBe(true);
    }
  });
});

function mockAudio() {
  const players = [];
  const sources = [];
  vi.stubGlobal("Audio", class {
    constructor() {
      this.pause = vi.fn();
      this.removeAttribute = vi.fn();
      this.load = vi.fn();
      players.push(this);
    }

    play() {
      sources.push(this.src);
      return Promise.resolve();
    }
  });
  return { players, sources };
}
