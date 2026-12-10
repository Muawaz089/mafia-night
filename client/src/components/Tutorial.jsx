import React, { useEffect, useState } from "react";
import { Badge, Button, Card } from "./ui.jsx";

const TUTORIAL_KEY = "mafia-night.tutorialSeen";

const STEPS = [
  {
    title: "One room, secret roles",
    tag: "Setup",
    body: [
      "Everyone joins the same room with the code or QR link. The server deals roles privately to each phone.",
      "Most players are Townsfolk or the Doctor. One or two are Mafia, depending on the player count. The Grandma edition adds one Grandma.",
      "Your role stays on your own screen. Never show it to another player.",
    ],
  },
  {
    title: "Night: close your eyes",
    tag: "Night",
    body: [
      "The host device narrates the night. Mafia wake first, pick a target, and lock the kill.",
      "Then the Doctor wakes and may save one living player, including themselves.",
      "Everyone else sees an identical waiting screen, so no one can tell who is acting. Actions unlock only after the narrator finishes.",
    ],
  },
  {
    title: "Day: discuss, then vote",
    tag: "Day",
    body: [
      "Dawn announces what happened. Then everyone talks face to face and in the day chat to find the Mafia.",
      "Each living player casts one secret vote, or abstains. The player with the most votes is eliminated; a tie means nobody is out.",
      "Individual votes stay secret. Only the final totals are shown.",
    ],
  },
  {
    title: "Win together, watch after death",
    tag: "Win",
    body: [
      "Town wins when every Mafia is gone. Mafia wins when living Mafia equal or outnumber everyone else.",
      "Eliminated players cannot act or vote, but they keep watching public information and get a private dead chat that living players never see.",
      "The room creator can pause, extend, or skip phases. The Rules button shows role counts and win conditions at any time.",
    ],
  },
];

export function hasSeenTutorial() {
  try {
    return localStorage.getItem(TUTORIAL_KEY) === "true";
  } catch {
    return false;
  }
}

export function markTutorialSeen() {
  try {
    localStorage.setItem(TUTORIAL_KEY, "true");
  } catch {}
}

export default function TutorialDialog({ open, onClose }) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e) {
      if (e.key === "Escape") {
        markTutorialSeen();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  function finish() {
    markTutorialSeen();
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/85 p-4"
      onClick={finish}
      role="dialog"
      aria-modal="true"
      aria-label="How to play Mafia Night"
    >
      <div className="my-6 w-full max-w-2xl" onClick={(e) => e.stopPropagation()}>
        <Card className="p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">
                How to play
              </p>
              <h2 className="mt-1 text-2xl font-black text-white">Mafia Night in 4 steps</h2>
            </div>
            <Badge tone="indigo">
              {step + 1} / {STEPS.length}
            </Badge>
          </div>

          <div className="mt-5 flex gap-1.5" aria-hidden="true">
            {STEPS.map((s, i) => (
              <button
                key={s.tag}
                type="button"
                onClick={() => setStep(i)}
                className={`h-1.5 flex-1 rounded-full transition ${
                  i <= step ? "bg-indigo-400" : "bg-slate-800"
                }`}
                aria-label={`Step ${i + 1}: ${s.title}`}
              />
            ))}
          </div>

          <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-950/50 p-5">
            <Badge tone="slate">{current.tag}</Badge>
            <h3 className="mt-3 text-xl font-bold text-white">{current.title}</h3>
            <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-300">
              {current.body.map((line) => (
                <li key={line} className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <Button variant="ghost" onClick={finish} className="min-h-[44px] px-3 py-2 text-sm">
              Skip guide
            </Button>
            <div className="flex gap-2">
              {step > 0 && (
                <Button
                  variant="secondary"
                  onClick={() => setStep((s) => Math.max(0, s - 1))}
                  className="min-h-[44px] px-4 py-2 text-sm"
                >
                  Back
                </Button>
              )}
              <Button
                onClick={() => (isLast ? finish() : setStep((s) => s + 1))}
                className="min-h-[44px] px-4 py-2 text-sm"
              >
                {isLast ? "Got it" : "Next"}
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
