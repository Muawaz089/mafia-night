import React from "react";
import { Card } from "../components/ui.jsx";
import { NarratorWait, Timer } from "../components/Timer.jsx";

export default function NightSleepingScreen({ view }) {
  const isNight = view?.phase === "NIGHT_MAFIA" || view?.phase === "NIGHT_DOCTOR";
  return (
    <div className="flex flex-1 items-center justify-center py-4">
      <div className="w-full max-w-3xl">
        <Card className="border-slate-800 bg-slate-950/90 p-8 sm:p-12">
          <div className="flex flex-col items-center text-center">
            <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-slate-900 ring-1 ring-slate-800">
              <span className="text-4xl" aria-hidden="true">🌙</span>
            </div>
            <p className="text-sm font-semibold uppercase tracking-[0.25em] text-slate-400">Night</p>
            <h2 className="mt-3 text-4xl font-black text-slate-100 sm:text-5xl">Eyes closed</h2>
            <p className="mt-4 max-w-md text-base leading-7 text-slate-400">
              {isNight
                ? "Keep your screen down and stay quiet. Someone else is taking their turn."
                : "Wait for the next phase."}
            </p>
            <div className="mt-8">
              <Timer phaseEndsAt={view?.phaseEndsAt} paused={!!view?.paused} />
            </div>
            <div className="mt-4">
              <NarratorWait view={view} />
            </div>
            <div className="mt-10 w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
              <div className="text-xs uppercase tracking-wide text-slate-500">Tip</div>
              <p className="mt-2 text-sm text-slate-400">
                Everyone who is not acting sees this same screen.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
