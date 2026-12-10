import React, { useEffect, useState } from "react";
import { Badge, Card } from "../components/ui.jsx";
import { Timer } from "../components/Timer.jsx";

const SUSPENSE_MS = 1400;

function nameOf(view, id) {
  return view?.players?.find((p) => p.id === id)?.name || "Unknown";
}

export default function VoteResultScreen({ view }) {
  const [revealed, setRevealed] = useState(false);
  const totals = view?.vote?.totals || {};
  const eliminatedId = view?.vote?.eliminatedId;
  const rows = Object.entries(totals)
    .map(([playerId, count]) => ({ playerId, name: nameOf(view, playerId), count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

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
    <div className="grid flex-1 gap-6 lg:grid-cols-[1fr_0.9fr]">
      <Card className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-violet-300">Vote result</p>
            <h2 className="mt-2 text-3xl font-black text-white">
              {eliminatedId ? `${nameOf(view, eliminatedId)} was eliminated` : "Nobody was eliminated"}
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              {eliminatedId ? "The player with the most votes is out. Their role is now public." : "The vote was tied or everyone abstained."}
            </p>
          </div>
          <Timer phaseEndsAt={view?.phaseEndsAt} paused={!!view?.paused} />
        </div>

        <div className="mt-6">
          <div className="text-sm font-semibold text-slate-200">Vote totals</div>
          {rows.length === 0 ? (
            <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-4 text-sm text-slate-400">
              No votes were cast.
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              {rows.map((r) => (
                <div key={r.playerId} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span className="font-medium text-slate-100">{r.name}</span>
                    {r.playerId === eliminatedId && <Badge tone="red">Eliminated</Badge>}
                  </div>
                  <div className="text-sm font-semibold text-slate-200">{r.count} vote{r.count === 1 ? "" : "s"}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      <Card className="p-6 sm:p-8">
        <h3 className="text-lg font-bold text-white">Players</h3>
        <div className="mt-4 space-y-2">
          {(view?.players || []).map((p) => (
            <div key={p.id} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">
              <div>
                <div className="font-medium text-slate-100">{p.name}{p.id === view?.me?.id ? <span className="text-slate-400"> (you)</span> : ""}</div>
                <div className="text-xs text-slate-500">{p.alive ? "Alive" : `Eliminated · ${p.roleId || "role"}`}</div>
              </div>
              <Badge tone={p.alive ? "green" : "slate"}>{p.alive ? "Alive" : "Out"}</Badge>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
