import React, { useEffect, useRef, useState } from "react";
import { Badge, Banner, Button, Card } from "../components/ui.jsx";
import { Timer } from "../components/Timer.jsx";

const ROLE_INFO = {
  mafia: {
    label: "Mafia",
    art: "🕶️",
    tone: "text-rose-300",
    ring: "ring-rose-500/40",
    description: "You are on the Mafia team. At night, choose a target with your partner and press Kill.",
  },
  doctor: {
    label: "Doctor",
    art: "🩺",
    tone: "text-emerald-300",
    ring: "ring-emerald-500/40",
    description: "You are on the Town team. Each night, you may save one living player (including yourself).",
  },
  civilian: {
    label: "Civilian",
    art: "🏠",
    tone: "text-sky-300",
    ring: "ring-sky-500/40",
    description: "You are on the Town team. No night action. Use discussion and voting to find the Mafia.",
  },
  grandma: {
    label: "Grandma",
    art: "🧶",
    tone: "text-amber-300",
    ring: "ring-amber-500/40",
    description: "You are on the Town team. No night action. Any Mafia who targets you is removed from the game.",
  },
};

export default function RoleRevealScreen({ view, api }) {
  const [revealed, setRevealed] = useState(false);
  const [confirmedLocal, setConfirmedLocal] = useState(false);
  const holdRef = useRef(null);
  const confirmed = confirmedLocal || !!view?.me?.roleConfirmed;
  const roleId = view?.me?.roleId;
  const info = ROLE_INFO[roleId] || { label: roleId || "Unknown", art: "🎭", tone: "text-slate-200", ring: "ring-slate-500/40", description: "" };

  useEffect(() => {
    function onBlur() {
      setRevealed(false);
    }
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, []);

  async function confirmRole() {
    setConfirmedLocal(true);
    await api("role:confirm", {});
  }

  function onPointerDown(e) {
    e.preventDefault();
    setRevealed(true);
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {}
  }
  function onPointerEnd(e) {
    e.preventDefault();
    setRevealed(false);
  }
  function onKeyDown(e) {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      setRevealed(true);
    }
  }
  function onKeyUp(e) {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      setRevealed(false);
    }
  }

  return (
    <div className="flex flex-1 items-center justify-center py-4">
      <div className="w-full max-w-2xl">
        <Card className="p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-indigo-300">Role reveal</p>
              <h2 className="mt-2 text-3xl font-black text-white">Your secret role</h2>
              <p className="mt-2 text-sm text-slate-400">
                Hold to reveal. Release to hide. Keep your screen private.
              </p>
            </div>
            <Timer phaseEndsAt={view?.phaseEndsAt} paused={!!view?.paused} />
          </div>

          <div className="mt-8 flex justify-center">
            <button
              ref={holdRef}
              type="button"
              aria-label="Hold to reveal your role. Release to hide."
              aria-pressed={revealed}
              onPointerDown={onPointerDown}
              onPointerUp={onPointerEnd}
              onPointerLeave={onPointerEnd}
              onPointerCancel={onPointerEnd}
              onKeyDown={onKeyDown}
              onKeyUp={onKeyUp}
              onContextMenu={(e) => e.preventDefault()}
              className={`relative flex min-h-[240px] w-full max-w-md select-none touch-none items-center justify-center rounded-3xl border px-6 py-10 text-center transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-400 ${
                revealed
                  ? `border-slate-600 bg-slate-900 ring-4 ${info.ring}`
                  : "border-slate-800 bg-slate-950/80 hover:bg-slate-900"
              }`}
              style={{ WebkitUserSelect: "none", userSelect: "none" }}
            >
              {revealed ? (
                <div>
                  <div className="text-6xl sm:text-7xl" aria-hidden="true">{info.art}</div>
                  <div className="mt-4 text-xs font-semibold uppercase tracking-[0.25em] text-slate-400">You are</div>
                  <div className={`mt-2 text-5xl font-black sm:text-6xl ${info.tone}`}>{info.label}</div>
                  <p className="mx-auto mt-5 max-w-sm text-sm leading-6 text-slate-300">{info.description}</p>
                </div>
              ) : (
                <div>
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-800 text-2xl text-slate-300">
                    👁
                  </div>
                  <div className="mt-5 text-xl font-bold text-slate-100">Hold to reveal</div>
                  <p className="mt-2 text-sm text-slate-400">Mouse, touch, or hold Space / Enter</p>
                </div>
              )}
            </button>
          </div>

          <div className="mt-6 flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
            <div className="text-sm text-slate-400">
              {confirmed ? "Role confirmed. Waiting for others..." : "Confirm once you've seen your role."}
            </div>
            <Button onClick={confirmRole} disabled={confirmed} className="w-full sm:w-auto">
              {confirmed ? "Confirmed" : "I’ve seen my role"}
            </Button>
          </div>

          <Banner tone="warn" className="mt-6">
            Don't show this screen to other players.
          </Banner>
        </Card>
      </div>
    </div>
  );
}
