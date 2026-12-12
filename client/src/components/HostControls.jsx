import React, { useState } from "react";
import { Badge, Button } from "./ui.jsx";
import { CLIENT_EVENTS, PHASES } from "../../../shared/events.js";
import { initAudio, isAudioUnlocked, isNarrationEnabled, setNarrationEnabled } from "../audio/narrator.js";
import { isViewHost } from "../lib/host.js";

export function HostControls({ view, api }) {
  const phase = view?.phase;
  if (!isViewHost(view, view?.me?.id) || !phase || phase === PHASES.LOBBY || phase === PHASES.GAME_OVER) {
    return null;
  }
  return <ActiveHostControls key={view.creatorId} view={view} api={api} />;
}

function ActiveHostControls({ view, api }) {
  const [busy, setBusy] = useState("");
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [narrationOn, setNarrationOn] = useState(() => isNarrationEnabled());
  const [msg, setMsg] = useState("");

  const phase = view.phase;
  const isNarratorDevice = view.creatorId === view.me?.id;
  const voiceReady = narrationOn && isAudioUnlocked();

  async function run(key, event, payload = {}) {
    setBusy(key);
    setMsg("");
    initAudio();
    const res = await api(event, payload);
    if (!res?.ok) setMsg(res?.error?.message || "Action failed.");
    setBusy("");
    if (key === "restart") setConfirmRestart(false);
  }

  async function toggleNarration() {
    if (voiceReady) {
      setNarrationEnabled(false);
      setNarrationOn(false);
      setMsg("");
      return;
    }
    setNarrationEnabled(true);
    setNarrationOn(true);
    const unlocked = await initAudio();
    setMsg(unlocked ? "Narration will play on this device." : "This browser blocked audio. Tap Enable voice to try again.");
  }

  return (
    <div className="host-panel mb-4 rounded-2xl border px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Badge tone="amber">Host controls</Badge>
          {view.paused && <Badge tone="red">Paused</Badge>}
        </div>

        <div className="host-actions flex flex-wrap items-center gap-1.5">
          <Button
            variant="secondary"
            className="min-h-[40px] px-3 py-1.5 text-xs"
            onClick={() => run("pause", CLIENT_EVENTS.HOST_PAUSE)}
            disabled={busy !== ""}
          >
            {view.paused ? "Resume" : "Pause"}
          </Button>

          {phase === PHASES.DISCUSSION && (
            <Button
              variant="secondary"
              className="min-h-[40px] px-3 py-1.5 text-xs"
              onClick={() => run("extend", CLIENT_EVENTS.HOST_EXTEND, { seconds: 30 })}
              disabled={busy !== "" || view.paused}
            >
              +30s
            </Button>
          )}

          <Button
            variant="secondary"
            className="min-h-[40px] px-3 py-1.5 text-xs"
            onClick={() => run("skip", CLIENT_EVENTS.HOST_SKIP)}
            disabled={busy !== "" || view.paused}
          >
            Skip phase
          </Button>

          {isNarratorDevice && (
            <Button
              variant="ghost"
              className="min-h-[40px] px-3 py-1.5 text-xs"
              onClick={toggleNarration}
              title="Toggle narration audio on this host device"
            >
              {voiceReady ? "Mute voice" : "Enable voice"}
            </Button>
          )}

          {!confirmRestart ? (
            <Button
              variant="ghost"
              className="min-h-[40px] px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-950/40"
              onClick={() => setConfirmRestart(true)}
              disabled={busy !== ""}
            >
              Restart
            </Button>
          ) : (
            <div className="flex items-center gap-1.5">
              <Button
                variant="danger"
                className="min-h-[40px] px-3 py-1.5 text-xs"
                onClick={() => run("restart", CLIENT_EVENTS.HOST_RESTART)}
                disabled={busy !== ""}
              >
                Confirm restart
              </Button>
              <Button
                variant="ghost"
                className="min-h-[40px] px-2.5 py-1.5 text-xs"
                onClick={() => setConfirmRestart(false)}
                disabled={busy !== ""}
              >
                Cancel
              </Button>
            </div>
          )}
        </div>
      </div>
      {msg && <p className="mt-2 text-xs text-slate-300" role="status">{msg}</p>}
    </div>
  );
}
