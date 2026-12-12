import React, { useEffect, useRef, useState } from "react";
import { Badge, Banner, Button, Card } from "../components/ui.jsx";
import { Timer } from "../components/Timer.jsx";
import { CLIENT_EVENTS } from "../../../shared/events.js";

const ROLE_INFO = {
  mafia: {
    label: "Mafia",
    art: "🕶️",
    tone: "text-mafia",
    ring: "ring-mafia/40",
    description: "You are on the Mafia team. At night, choose a target with your partner and press Kill.",
  },
  doctor: {
    label: "Doctor",
    art: "🩺",
    tone: "text-town",
    ring: "ring-town/40",
    description: "You are on the Town team. Each night, you may save one living player (including yourself).",
  },
  civilian: {
    label: "Civilian",
    art: "🏠",
    tone: "text-brass-bright",
    ring: "ring-brass/40",
    description: "You are on the Town team. No night action. Use discussion and voting to find the Mafia.",
  },
  grandma: {
    label: "Grandma",
    art: "🧶",
    tone: "text-warn",
    ring: "ring-warn/40",
    description: "You are on the Town team. No night action. Any Mafia who targets you is removed from the game.",
  },
};

export default function RoleRevealScreen({ view, api }) {
  const [revealed, setRevealed] = useState(false);
  const [confirmedLocal, setConfirmedLocal] = useState(false);
  const holdRef = useRef(null);
  const confirmed = confirmedLocal || !!view?.me?.roleConfirmed;
  const roleId = view?.me?.roleId;
  const info = ROLE_INFO[roleId] || { label: roleId || "Unknown", art: "🎭", tone: "text-bone", ring: "ring-line-strong/40", description: "" };

  useEffect(() => {
    function onBlur() {
      setRevealed(false);
    }
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, []);

  async function confirmRole() {
    setConfirmedLocal(true);
    await api(CLIENT_EVENTS.ROLE_CONFIRM, {});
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
              <p className="kicker text-brass-bright">Role reveal</p>
              <h2 className="mt-2 text-3xl font-bold text-bone">Your secret role</h2>
              <p className="mt-2 text-sm text-bone-muted">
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
              className={`role-card relative flex min-h-[240px] w-full max-w-md select-none touch-none items-center justify-center rounded-3xl border px-6 py-10 text-center transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brass ${
                revealed
                  ? `border-line-strong bg-ink-900 ring-4 ${info.ring}`
                  : "role-card-back"
              }`}
              style={{ WebkitUserSelect: "none", userSelect: "none" }}
            >
              {revealed ? (
                <div className="role-card-text">
                  <div className="text-6xl sm:text-7xl" aria-hidden="true">{info.art}</div>
                  <div className="text-xs font-semibold uppercase tracking-[0.25em] text-bone-muted">You are</div>
                  <div className={`mt-4 text-5xl font-bold sm:text-6xl ${info.tone}`}>{info.label}</div>
                  <p className="mx-auto mt-5 max-w-sm text-sm leading-6 text-bone-dim">{info.description}</p>
                </div>
              ) : (
                <div>
                  <div className="role-card-suit" aria-hidden="true">♠</div>
                  <div className="mt-5 text-xl font-bold text-bone">Hold to reveal</div>
                  <p className="mt-2 text-sm text-bone-muted">Mouse, touch, or hold Space / Enter</p>
                </div>
              )}
            </button>
          </div>

          <div className="mt-6 flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
            <div className="text-sm text-bone-muted">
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
