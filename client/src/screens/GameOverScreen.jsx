import React, { useMemo, useState } from "react";
import { Badge, Banner, Button, Card } from "../components/ui.jsx";
import StandingsCard from "../components/Standings.jsx";
import { CLIENT_EVENTS } from "../../../shared/events.js";

function nameOf(view, id) {
  return view?.players?.find((p) => p.id === id)?.name || "Unknown";
}

function roleOf(view, id) {
  return view?.players?.find((p) => p.id === id)?.roleId || null;
}

function formatTotals(view, totals = {}) {
  const rows = Object.entries(totals)
    .map(([id, count]) => `${nameOf(view, id)} (${count})`)
    .sort();
  return rows.length > 0 ? rows.join(", ") : "no votes cast";
}

function eventLine(view, e) {
  switch (e.type) {
    case "Eliminated": {
      const role = roleOf(view, e.playerId);
      const suffix = role ? ` [${role}]` : "";
      return e.cause === "VOTE"
        ? `Day vote eliminated ${nameOf(view, e.playerId)}${suffix}.`
        : `Night attack eliminated ${nameOf(view, e.playerId)}${suffix}.`;
    }
    case "AttackedButSaved":
      return `${nameOf(view, e.playerId)} was attacked but saved by the Doctor.`;
    case "MafiaRemoved":
      return `Mafia ${nameOf(view, e.playerId)} was removed after targeting Grandma.`;
    case "NobodyDied":
      return "Nobody died during the night.";
    case "VoteResult":
      return e.eliminatedId
        ? `Vote tally: ${formatTotals(view, e.totals)}.`
        : `Vote tied or abstained (${formatTotals(view, e.totals)}): nobody eliminated.`;
    case "GameOver":
      return `${e.winner === "TOWN" ? "Town" : "Mafia"} won (${e.endedAtPhase === "DAWN" ? "at dawn" : "after vote"}).`;
    default:
      return e.type;
  }
}

function groupLogByRound(log) {
  const groups = new Map();
  let currentRound = 1;
  for (const entry of log) {
    const r = entry.round || currentRound;
    currentRound = r;
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(entry);
  }
  return Array.from(groups.entries()).sort((a, b) => a[0] - b[0]);
}

export default function GameOverScreen({ view, api }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const winner = view?.winner;
  const townWon = winner === "TOWN";
  const isCreator = view?.creatorId && view?.creatorId === view?.me?.id;
  const players = [...(view?.players || [])].sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const log = view?.log || [];
  const rounds = useMemo(() => groupLogByRound(log), [log]);

  async function playAgain() {
    if (!api) return;
    setBusy(true);
    setMsg("");
    const res = await api(CLIENT_EVENTS.HOST_RESTART, {});
    if (!res?.ok) setMsg(res?.error?.message || "Could not restart room.");
    setBusy(false);
  }

  return (
    <div className="flex-1 space-y-6 py-2">
      <Card className={`p-6 sm:p-8 ${townWon ? "border-emerald-800/60 bg-emerald-950/20" : "border-rose-800/60 bg-rose-950/20"}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-300">Game over</p>
            <h2 className="mt-3 text-4xl font-black text-white sm:text-5xl">
              {townWon ? "Town wins" : winner === "MAFIA" ? "Mafia wins" : "Game over"}
            </h2>
            <p className="mt-3 max-w-2xl text-slate-300">
              {townWon
                ? "All Mafia have been eliminated."
                : "The Mafia have reached parity and control the town."}
            </p>
          </div>
          {isCreator && (
            <Button onClick={playAgain} disabled={busy} className="w-full sm:w-auto">
              {busy ? "Returning to lobby..." : "Play again (same room)"}
            </Button>
          )}
        </div>
        {!isCreator && (
          <Banner tone="info" className="mt-5">
            Waiting for the room creator to start another round in this room.
          </Banner>
        )}
        {msg && <Banner tone="error" className="mt-4">{msg}</Banner>}
      </Card>

      <StandingsCard standings={view?.standings} title="Standings across rounds" />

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
          <h3 className="text-lg font-bold text-white">Night-by-night log</h3>
          <div className="mt-4 max-h-[520px] space-y-4 overflow-auto pr-1">
            {rounds.length === 0 && <div className="text-sm text-slate-400">No events.</div>}
            {rounds.map(([roundNum, entries]) => (
              <div key={roundNum} className="rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-indigo-300">
                  Night &amp; Day {roundNum}
                </div>
                <ul className="space-y-1.5 text-sm text-slate-300">
                  {entries.map((e, i) => (
                    <li key={i} className="leading-relaxed">
                      • {eventLine(view, e)}
                    </li>
                  ))}
                </ul>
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
