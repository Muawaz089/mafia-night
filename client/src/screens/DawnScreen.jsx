import React from "react";
import { Badge, Card } from "../components/ui.jsx";
import { NarratorWait, Timer } from "../components/Timer.jsx";
import { NightOutcomes, PublicRoster } from "../components/PublicResults.jsx";

export default function DawnScreen({ view }) {
  return (
    <div className="result-layout">
      <Card className="p-5 sm:p-7">
        <div className="result-heading">
          <div>
            <p className="game-kicker">Night {view.round} · Dawn</p>
            <h2>What happened last night</h2>
          </div>
          <Timer phaseEndsAt={view.phaseEndsAt} paused={view.paused} />
        </div>
        {!view.me?.alive && <Badge className="mb-4">Spectating</Badge>}
        <div className="space-y-3">
          <NightOutcomes view={view} />
        </div>
        <NarratorWait view={view} className="mt-4" />
      </Card>
      <PublicRoster view={view} />
    </div>
  );
}
