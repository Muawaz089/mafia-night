import React from "react";
import ChatPanel from "../components/ChatPanel.jsx";
import { Badge, Card } from "../components/ui.jsx";
import { Timer } from "../components/Timer.jsx";
import { NightOutcomes, PublicRoster } from "../components/PublicResults.jsx";

export default function DawnScreen({ view, api }) {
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
      </Card>
      <div className="space-y-4">
        <PublicRoster view={view} />
        {!view.me?.alive && <ChatPanel view={view} api={api} sendChannel="spectator" />}
      </div>
    </div>
  );
}
