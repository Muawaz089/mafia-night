import React, { useEffect, useState } from "react";

export function useCountdown(phaseEndsAt) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!phaseEndsAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [phaseEndsAt]);
  if (!phaseEndsAt) return null;
  const remainingMs = Math.max(0, phaseEndsAt - now);
  return {
    remainingMs,
    remainingSec: Math.ceil(remainingMs / 1000),
    label: formatSec(Math.ceil(remainingMs / 1000)),
  };
}

function formatSec(total) {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function Timer({ phaseEndsAt, paused = false, className = "" }) {
  const t = useCountdown(phaseEndsAt);
  if (paused) {
    return (
      <div className={`inline-flex items-center gap-2 rounded-full border border-amber-700 bg-amber-950/70 px-3 py-1.5 text-sm font-semibold text-amber-200 ${className}`}>
        <span aria-hidden="true">⏸</span>
        <span>Paused</span>
      </div>
    );
  }
  if (!t) return null;
  const urgent = t.remainingSec <= 10;
  return (
    <div className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold tabular-nums ${urgent ? "border-amber-700 bg-amber-950/60 text-amber-200" : "border-slate-700 bg-slate-900/80 text-slate-200"} ${className}`}>
      <span aria-hidden="true">⏱</span>
      <span aria-label={`Time remaining ${t.label}`}>{t.label}</span>
    </div>
  );
}

/** Shows the narrator gate while the host device is still speaking a cue. */
export function NarratorWait({ view, className = "" }) {
  const t = useCountdown(view?.narrationEndsAt);
  if (!t || t.remainingMs <= 0) return null;
  return (
    <div
      role="status"
      className={`inline-flex flex-wrap items-center gap-2 rounded-full border border-indigo-700 bg-indigo-950/70 px-3 py-1.5 text-sm font-semibold text-indigo-200 ${className}`}
    >
      <span aria-hidden="true">🎙</span>
      <span>Narrator speaking — actions unlock in {t.remainingSec}s</span>
    </div>
  );
}
