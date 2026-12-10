import React from "react";
import { Badge, Banner, Button, Card } from "../components/ui.jsx";
import { CLIENT_EVENTS } from "../../../shared/events.js";
import { NarratorWait, Timer } from "../components/Timer.jsx";
import Avatar from "../components/Avatar.jsx";

function playerName(view, id) {
  return view?.players?.find((p) => p.id === id)?.name || "Unknown";
}

function eventText(view, e) {
  switch (e.type) {
    case "Eliminated":
      return { tone: "red", text: `${playerName(view, e.playerId)} was eliminated.` };
    case "AttackedButSaved":
      return { tone: "green", text: `${playerName(view, e.playerId)} was attacked but saved by the doctor.` };
    case "MafiaRemoved":
      return { tone: "amber", text: `Mafia ${playerName(view, e.playerId)} was removed from the game.` };
    case "NobodyDied":
      return { tone: "slate", text: "Nobody died last night." };
    default:
      return null;
  }
}

export default function DawnScreen({ view, api }) {
  const round = view?.round || 1;
  const events = (view?.log || []).filter((e) => e.round === round && ["Eliminated","AttackedButSaved","MafiaRemoved","NobodyDied"].includes(e.type));
  const isCreator = view?.creatorId === view?.me?.id;
  async function skip() { await api(CLIENT_EVENTS.HOST_SKIP, {}); }

  return (
    <div className="grid flex-1 gap-6 lg:grid-cols-[1fr_0.9fr]">
      <Card className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-amber-300">Dawn</p>
            <h2 className="mt-2 text-3xl font-black text-white">What happened last night</h2>
            <p className="mt-2 text-sm text-slate-400">Public announcements for everyone.</p>
          </div>
          <Timer phaseEndsAt={view?.phaseEndsAt} paused={!!view?.paused} />
        </div>

        <div className="mt-4">
          <NarratorWait view={view} />
        </div>

        <div className="mt-6 space-y-3">
          {events.length === 0 && <Banner tone="info">Waiting for dawn results...</Banner>}
          {events.map((e, idx) => {
            const info = eventText(view, e);
            if (!info) return null;
            return (
              <div key={idx} className="rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-base font-medium text-slate-100">{info.text}</p>
                  <Badge tone={info.tone}>{e.type}</Badge>
                </div>
              </div>
            );
          })}
        </div>

        {isCreator && (
          <div className="mt-6">
            <Button variant="secondary" onClick={skip} className="w-full sm:w-auto">Skip timer / phase</Button>
          </div>
        )}
      </Card>

      <Card className="p-6 sm:p-8">
        <h3 className="text-lg font-bold text-white">Players</h3>
        <div className="mt-4 space-y-2">
          {(view?.players || []).map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <Avatar player={p} size="sm" />
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-100">{p.name}{p.id === view?.me?.id ? <span className="text-slate-400"> (you)</span> : ""}</div>
                  <div className="text-xs text-slate-500">{p.alive ? "Alive" : `Eliminated · ${p.roleId || "role revealed"}`}</div>
                </div>
              </div>
              <Badge tone={p.alive ? "green" : "slate"}>{p.alive ? "Alive" : "Out"}</Badge>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
