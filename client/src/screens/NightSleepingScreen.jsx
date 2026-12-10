import React from "react";
import { Timer } from "../components/Timer.jsx";

export default function NightSleepingScreen({ view }) {
  return (
    <div className="flex flex-1 items-center justify-center py-4">
      <section className="night-stage">
        <div className="night-stage-moon" aria-hidden="true" />
        <div className="night-stage-copy">
          <p className="game-kicker">Night {view.round}</p>
          <h2>Eyes closed</h2>
          <p>Set your screen down and listen for the next cue.</p>
          <Timer phaseEndsAt={view.phaseEndsAt} paused={view.paused} />
        </div>
      </section>
    </div>
  );
}
