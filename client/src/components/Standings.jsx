import React from "react";
import { Badge, Card } from "./ui.jsx";

function sortedRows(standings) {
  return Object.values(standings?.players || {}).sort(
    (a, b) =>
      b.wins - a.wins ||
      b.survived - a.survived ||
      b.games - a.games ||
      String(a.name).localeCompare(String(b.name))
  );
}

export default function StandingsCard({
  standings,
  title = "Room standings",
  compact = false,
  className = "",
}) {
  if (!standings || !standings.games) return null;
  const rows = sortedRows(standings);

  return (
    <Card className={`p-5 sm:p-6 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold text-white">{title}</h3>
          <p className="mt-1 text-xs text-slate-400">
            Accumulated across every round played in this room. A win counts for your team even if you were eliminated.
          </p>
        </div>
        <Badge tone="indigo">
          {standings.games} game{standings.games === 1 ? "" : "s"}
        </Badge>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-emerald-900/60 bg-emerald-950/20 px-3 py-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-emerald-300/80">Town wins</div>
          <div className="mt-0.5 text-2xl font-black text-emerald-300">{standings.townWins}</div>
        </div>
        <div className="rounded-xl border border-rose-900/60 bg-rose-950/20 px-3 py-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-rose-300/80">Mafia wins</div>
          <div className="mt-0.5 text-2xl font-black text-rose-300">{standings.mafiaWins}</div>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="mt-4 max-h-72 overflow-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-3 py-2 font-semibold">Player</th>
                <th className="px-2 py-2 text-center font-semibold">Games</th>
                <th className="px-2 py-2 text-center font-semibold">Wins</th>
                {!compact && <th className="px-2 py-2 text-center font-semibold">Survived</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="border-t border-slate-800/70 text-slate-300">
                  <td className="max-w-[12rem] truncate px-3 py-2">{p.name}</td>
                  <td className="px-2 py-2 text-center">{p.games}</td>
                  <td className="px-2 py-2 text-center font-semibold text-slate-100">{p.wins}</td>
                  {!compact && <td className="px-2 py-2 text-center">{p.survived}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
