import React, { useState } from "react";
import { Badge, Button } from "./ui.jsx";
import { CLIENT_EVENTS, PHASES } from "../../../shared/events.js";
import { initAudio, isNarrationEnabled, setNarrationEnabled } from "../audio/narrator.js";

export function HostControls({ view, api }) {
  const [busy, setBusy] = useState("");
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [narrationOn, setNarrationOn] = useState(() => isNarrationEnabled());
  const [msg, setMsg] = useState("");

  const isCreator = view?.creatorId && view?.creatorId === view?.me?.id;
  const phase = view?.phase;
  const isActiveGame =
    phase && phase !== PHASES.LOBBY && phase !== PHASES.GAME_OVER;

  if (!isCreator || !isActiveGame) return null;

  async function run(key, event, payload = {}) {
    setBusy(key);
    setMsg("");
    initAudio();
    const res = await api(event, payload);
    if (!res?.ok) setMsg(res?.error?.message || "Action failed.");
    setBusy("");
    if (key === "restart") setConfirmRestart(false);
  }

  function toggleNarration() {
    const next = !narrationOn;
    if (next) initAudio();
    setNarrationEnabled(next);
    setNarrationOn(next);
  }

  return (
    <div className="mb-4 rounded-2xl border border-slate-800 bg-slate-900/90 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Badge tone="amber">Host controls</Badge>
          {view.paused && <Badge tone="red">Paused</Badge>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

          <Button
            variant="ghost"
            className="min-h-[40px] px-3 py-1.5 text-xs"
            onClick={toggleNarration}
            title="Toggle narration audio on this host device"
          >
            {narrationOn ? "🔊 Narration on" : "🔇 Narration muted"}
          </Button>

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
      {msg && <p className="mt-2 text-xs text-rose-300">{msg}</p>}
    </div>
  );
}
