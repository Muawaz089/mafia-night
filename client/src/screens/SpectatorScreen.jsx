import React from "react";
import { Badge, Banner, Card } from "../components/ui.jsx";
import { Timer } from "../components/Timer.jsx";
import Avatar from "../components/Avatar.jsx";
import ChatPanel from "../components/ChatPanel.jsx";

function nameOf(view, id) {
  return view?.players?.find((p) => p.id === id)?.name || "Unknown";
}

function eventText(view, e) {
  switch (e.type) {
    case "Eliminated":
      return `${nameOf(view, e.playerId)} was eliminated.`;
    case "AttackedButSaved":
      return `${nameOf(view, e.playerId)} was attacked but saved by the doctor.`;
    case "MafiaRemoved":
      return `Mafia ${nameOf(view, e.playerId)} was removed from the game.`;
    case "NobodyDied":
      return "Nobody died last night.";
    case "VoteResult":
      return e.eliminatedId ? `${nameOf(view, e.eliminatedId)} was eliminated by vote.` : "Nobody was eliminated by the vote.";
    case "GameOver":
      return `Game over: ${e.winner} wins.`;
    default:
      return e.type;
  }
}

export default function SpectatorScreen({ view, api }) {
  const phase = view?.phase;
  const lastPublic = [...(view?.log || [])].reverse().slice(0, 8).reverse();

  return (
    <div className="grid flex-1 gap-6 lg:grid-cols-[1fr_0.9fr]">
      <Card className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-400">Spectator</p>
            <h2 className="mt-2 text-3xl font-black text-white">You are out</h2>
            <p className="mt-2 text-sm text-slate-400">
              You can watch public game information. You cannot act or vote.
            </p>
          </div>
          <Timer phaseEndsAt={view?.phaseEndsAt} paused={!!view?.paused} />
        </div>

        <Banner tone="info" className="mt-6">
          Current phase: <span className="font-semibold">{phase}</span>
        </Banner>

        <div className="mt-6">
          <div className="text-sm font-semibold text-slate-200">Recent public events</div>
          <div className="mt-3 space-y-2">
            {lastPublic.length === 0 && <div className="text-sm text-slate-400">No events yet.</div>}
            {lastPublic.map((e, i) => (
              <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3 text-sm text-slate-300">
                {eventText(view, e)}
              </div>
            ))}
          </div>
        </div>
      </Card>

      <div className="space-y-6">
        <ChatPanel
          view={view}
          api={api}
          sendChannel="spectator"
          channels={["public", "spectator"]}
        />

        <Card className="p-6 sm:p-8">
          <h3 className="text-lg font-bold text-white">Players</h3>
          <div className="mt-4 space-y-2">
            {(view?.players || []).map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <Avatar player={p} size="sm" className={p.alive ? "" : "opacity-70 grayscale"} />
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-100">{p.name}{p.id === view?.me?.id ? <span className="text-slate-400"> (you)</span> : ""}</div>
                    <div className="text-xs text-slate-500">{p.alive ? "Alive" : `Eliminated · ${p.roleId || "role"}`}</div>
                  </div>
                </div>
                <Badge tone={p.alive ? "green" : "slate"}>{p.alive ? "Alive" : "Out"}</Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
