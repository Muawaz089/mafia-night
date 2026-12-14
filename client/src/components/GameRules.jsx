import React, { useEffect } from "react";
import { Badge, Button, Card } from "./ui.jsx";
import { buildRoleCounts } from "../../../shared/rules.js";

export const WIN_CONDITIONS = Object.freeze([
  { team: "Town wins", tone: "green", text: "Eliminate every Mafia member." },
  { team: "Mafia wins", tone: "red", text: "Eliminate every non-Mafia player — or win the 1 vs 1 endgame (one Mafia vs one Town)." },
]);

const ROLE_ROWS = [
  {
    id: "mafia",
    team: "Mafia",
    tone: "red",
    summary: "Scales with the table size. The host can choose the count.",
    detail: "Each night every living Mafia picks a target and locks the kill. Mafia cannot target themselves or their partner.",
  },
  {
    id: "doctor",
    team: "Town",
    tone: "green",
    summary: "Exactly 1 per game.",
    detail: "The Doctor may save themselves or another living player. They cannot save the same person two nights in a row.",
  },
  {
    id: "civilian",
    team: "Town",
    tone: "indigo",
    summary: "Fills the remaining seats.",
    detail: "No night action. Use discussion and voting to find the Mafia.",
  },
  {
    id: "grandma",
    team: "Town",
    tone: "amber",
    summary: "Grandma edition only, exactly 1.",
    detail: "No night action. Any Mafia who targets Grandma is removed from the game.",
  },
];

function roleCounts(playerCount, edition, mafiaCount) {
  return playerCount > 0 ? buildRoleCounts(edition, playerCount, mafiaCount) : null;
}

export function WinConditionsBar({ onOpenRules, className = "" }) {
  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-xl border border-line bg-ink-900/70 px-3 py-2 ${className}`}>
      <span className="kicker text-bone-muted">Win conditions</span>
      {WIN_CONDITIONS.map((c) => (
        <span key={c.team} className="flex items-center gap-1.5 text-xs text-bone-dim">
          <Badge tone={c.tone}>{c.team}</Badge>
          <span className="hidden sm:inline">{c.text}</span>
        </span>
      ))}
      <span className="text-xs text-bone-muted sm:hidden">See Rules for details.</span>
      {onOpenRules && (
        <button
          type="button"
          onClick={onOpenRules}
          className="ml-auto rounded-lg border border-line-strong bg-ink-800 px-2.5 py-1 text-xs font-semibold text-bone hover:bg-ink-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
        >
          Full rules
        </button>
      )}
    </div>
  );
}

export function RulesBody({ edition = "simple", playerCount = 0, mafiaCount }) {
  const counts = roleCounts(playerCount, edition, mafiaCount);
  return (
    <div className="space-y-5 text-sm text-bone-dim">
      <section>
        <h4 className="text-sm font-bold text-bone">Winning conditions</h4>
        <ul className="mt-2 space-y-2">
          {WIN_CONDITIONS.map((c) => (
            <li key={c.team} className="flex items-start gap-2 rounded-xl border border-line bg-ink-950/40 px-3 py-2.5">
              <Badge tone={c.tone}>{c.team}</Badge>
              <span>{c.text}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-bone-muted">
          Win checks happen after dawn and after every vote. A tied vote eliminates nobody.
          When only one Mafia and one Town member are left (1 vs 1), the Mafia win immediately.
        </p>
      </section>

      <section>
        <h4 className="text-sm font-bold text-bone">Roles</h4>
        <ul className="mt-2 space-y-2">
          {ROLE_ROWS.filter((r) => r.id !== "grandma" || edition === "grandma").map((r) => (
            <li key={r.id} className="rounded-xl border border-line bg-ink-950/40 px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold capitalize text-bone">{r.id}</span>
                <Badge tone={r.tone}>{r.team}</Badge>
                <span className="text-xs text-bone-muted">{r.summary}</span>
              </div>
              <p className="mt-1.5 text-bone-muted">{r.detail}</p>
            </li>
          ))}
        </ul>
        {counts && (
          <p className="mt-2 text-xs text-bone-muted">
            With {playerCount} {playerCount === 1 ? "player" : "players"} this game has {counts.mafia} Mafia, {counts.doctor} Doctor
            {counts.grandma ? `, ${counts.grandma} Grandma` : ""}, and {counts.civilian} Civilian
            {counts.civilian === 1 ? "" : "s"}.
          </p>
        )}
      </section>

      <section>
        <h4 className="text-sm font-bold text-bone">Night order</h4>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-bone-muted">
          <li>Everyone closes their eyes.</li>
          <li>Mafia wake up, choose targets, and lock their kills.</li>
          <li>Mafia close their eyes.</li>
          <li>Doctor wakes up and may save one living player.</li>
          <li>Doctor closes their eyes, then dawn breaks.</li>
        </ol>
        <p className="mt-2 text-xs text-bone-muted">
          Night actions unlock only after the narrator finishes speaking. The host device plays the voice for the whole room.
        </p>
      </section>

      <section>
        <h4 className="text-sm font-bold text-bone">Day and voting</h4>
        <ul className="mt-2 space-y-1 pl-5 text-bone-muted">
          <li className="list-disc">Discuss face to face and in day chat until the timer ends.</li>
          <li className="list-disc">Every living player casts one secret vote, or abstains.</li>
          <li className="list-disc">You cannot vote for yourself. Individual votes stay secret.</li>
          <li className="list-disc">A Mafia player is eliminated only if they receive the most votes outright.</li>
          <li className="list-disc">Eliminated players cannot act or vote. By default their roles are revealed.</li>
          <li className="list-disc">Eliminated players keep watching and get a private dead chat that living players never see.</li>
        </ul>
      </section>
    </div>
  );
}

export function RulesCard({ edition = "simple", playerCount = 0, mafiaCount, className = "" }) {
  return (
    <Card className={`p-6 sm:p-8 ${className}`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-bold text-bone">Rules &amp; win conditions</h3>
        <Badge tone="indigo">{edition === "grandma" ? "Grandma" : "Simple"}</Badge>
      </div>
      <div className="mt-4">
        <RulesBody edition={edition} playerCount={playerCount} mafiaCount={mafiaCount} />
      </div>
    </Card>
  );
}

export function RulesDialog({ open, onClose, view }) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink-950/80 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Game rules and winning conditions"
    >
      <div className="my-6 w-full max-w-2xl" onClick={(e) => e.stopPropagation()}>
        <Card className="p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="kicker text-brass-bright">Mafia Night</p>
              <h2 className="mt-1 text-2xl font-bold text-bone">Rules &amp; win conditions</h2>
            </div>
            <Button variant="secondary" onClick={onClose} size="sm">
              Close
            </Button>
          </div>
          <div className="mt-6">
            <RulesBody
              edition={view?.edition || "simple"}
              playerCount={view?.players?.length || 0}
              mafiaCount={view?.settings.mafiaCount}
            />
          </div>
        </Card>
      </div>
    </div>
  );
}
