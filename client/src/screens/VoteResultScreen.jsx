import React from "react";
import ChatPanel from "../components/ChatPanel.jsx";
import { Badge, Card } from "../components/ui.jsx";
import { Timer } from "../components/Timer.jsx";
import { OutcomeScene } from "../components/OutcomeScene.jsx";
import { PublicRoster, playerName } from "../components/PublicResults.jsx";
import { VoteTally } from "../components/VoteTally.jsx";

export default function VoteResultScreen({ view, api }) {
  const eliminatedId = view.vote?.eliminatedId;
  return (
    <div className="result-layout">
      <Card className="p-5 sm:p-7">
        <div className="result-heading">
          <div>
            <p className="game-kicker">Day {view.round} · Voting closed</p>
            <h2>The verdict</h2>
          </div>
          <Timer phaseEndsAt={view.phaseEndsAt} paused={view.paused} />
        </div>
        {!view.me?.alive && <Badge className="mb-4">Spectating</Badge>}
        {eliminatedId ? (
          <OutcomeScene kind="caught" title={`${playerName(view, eliminatedId)} was caught`} detail="The town voted out a Mafia player." />
        ) : (
          <OutcomeScene kind="escape" title="The Mafia slip away" detail="Nobody was eliminated by the vote." />
        )}
        <VoteTally players={view.players} totals={view.vote?.totals} eliminatedId={eliminatedId} />
      </Card>
      <div className="space-y-4">
        <PublicRoster view={view} />
        {!view.me?.alive && <ChatPanel view={view} api={api} sendChannel="spectator" />}
      </div>
    </div>
  );
}
