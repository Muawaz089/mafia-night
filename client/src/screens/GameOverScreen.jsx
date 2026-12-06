import React from "react";
import { Badge, Card } from "../components/ui.jsx";

function nameOf(view, id) {
  return view?.players?.find((p) => p.id === id)?.name || "Unknown";
}

function eventLine(view, e) {
  switch (e.type) {
    case "Eliminated":
      return `Eliminated: ${nameOf(view, e.playerId)}${e.cause === "VOTE" ? " (vote)" : ""}`;
    case "AttackedButSaved":
      return `Attacked but saved: ${nameOf(view, e.playerId)}`;
    case "MafiaRemoved":
      return `Mafia removed: ${nameOf(view, e.playerId)}`;
    case "NobodyDied":
      return "Nobody died.";
    case "VoteResult":
      return `Vote: ${e.eliminatedId ? `${nameOf(view, e.eliminatedId)} eliminated` : "no elimination"}`;
    case "GameOver":
      return `Game over: ${e.winner} wins`;
    default:
      return e.type;
  }
}

export default function GameOverScreen({ view }) {
  const winner = view?.winner;
  const townWon = winner === "TOWN";
  const players = [...(view?.players || [])].sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const log = view?.log || [];

  return (
    <div className="flex-1 space-y-6 py-2">
      <Card className={`p-6 sm:p-8 ${townWon ? "border-emerald-800/60 bg-emerald-950/20" : "border-rose-800/60 bg-rose-950/20"}`}>
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-300">Game over</p>
        <h2 className="mt-3 text-4xl font-black text-white sm:text-5xl">
          {townWon ? "Town wins" : winner === "MAFIA" ? "Mafia wins" : "Game over"}
        </h2>
        <p className="mt-3 max-w-2xl text-slate-300">
          {townWon
            ? "All Mafia have been eliminated."
            : "The Mafia have reached parity and control the town."}
        </p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <Card className="p-6 sm:p-8">
          <h3 className="text-lg font-bold text-white">Roles revealed</h3>
          <div className="mt-4 space-y-2">
            {players.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">
                <div>
                  <div className="font-medium text-slate-100">{p.name}{p.id === view?.me?.id ? <span className="text-slate-400"> (you)</span> : ""}</div>
                  <div className="text-xs text-slate-500">{p.alive ? "Survived" : "Eliminated"}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={roleTone(p.roleId)}>{p.roleId}</Badge>
                  <Badge tone={p.alive ? "green" : "slate"}>{p.alive ? "Alive" : "Out"}</Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-6 sm:p-8">
          <h3 className="text-lg font-bold text-white">Game log</h3>
          <div className="mt-4 max-h-[480px] space-y-2 overflow-auto pr-1">
            {log.length === 0 && <div className="text-sm text-slate-400">No events.</div>}
            {log.map((e, i) => (
              <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3 text-sm text-slate-300">
                <span className="mr-2 text-slate-500">{e.round ? `R${e.round}` : "•"}</span>
                {eventLine(view, e)}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

function roleTone(roleId) {
  switch (roleId) {
    case "mafia": return "red";
    case "doctor": return "green";
    case "grandma": return "amber";
    default: return "indigo";
  }
}
