import React, { useEffect, useState } from "react";
import { Badge, Card } from "../components/ui.jsx";
import { Timer } from "../components/Timer.jsx";
import { OutcomeScene } from "../components/OutcomeScene.jsx";
import { PublicRoster, playerName } from "../components/PublicResults.jsx";
import { VoteTally } from "../components/VoteTally.jsx";

const SUSPENSE_MS = 1400;

export default function VoteResultScreen({ view }) {
  const [revealed, setRevealed] = useState(false);
  const eliminatedId = view?.vote?.eliminatedId;

  useEffect(() => {
    setRevealed(false);
    const timer = setTimeout(() => setRevealed(true), SUSPENSE_MS);
    return () => clearTimeout(timer);
  }, [view?.round, view?.phase]);

  if (!revealed) {
    return (
      <div className="flex flex-1 items-center justify-center py-4">
        <Card className="w-full max-w-2xl p-8 text-center sm:p-12" aria-live="polite">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-violet-300">Vote result</p>
          <h2 className="mt-3 text-3xl font-black text-white sm:text-4xl">
            Counting the votes<span className="animate-pulse">...</span>
          </h2>
          <p className="mt-3 text-sm text-slate-400">The town holds its breath.</p>
          <div className="mt-6 flex justify-center">
            <Timer phaseEndsAt={view?.phaseEndsAt} paused={!!view?.paused} />
          </div>
        </Card>
      </div>
    );
  }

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
      <PublicRoster view={view} />
    </div>
  );
}
