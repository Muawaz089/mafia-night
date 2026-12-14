import React, { useMemo, useState } from "react";
import { Badge, Banner, Button, Card } from "../components/ui.jsx";
import StandingsCard from "../components/Standings.jsx";
import Avatar from "../components/Avatar.jsx";
import Confetti from "../components/Confetti.jsx";
import { CLIENT_EVENTS, EVENT_TYPES, PHASES } from "../../../shared/events.js";
import { OutcomeScene } from "../components/OutcomeScene.jsx";
import { NightOutcomes } from "../components/PublicResults.jsx";
import { VoteTally } from "../components/VoteTally.jsx";
import { isViewHost } from "../lib/host.js";

function recapText(view) {
  const winner = view?.winner === "TOWN" ? "Town wins" : "Mafia wins";
  const rounds = view?.round || 1;
  const players = view?.players || [];
  const mafia = players.filter((p) => p.roleId === "mafia").map((p) => p.name).join(", ") || "unknown";
  const survivors = players.filter((p) => p.alive).map((p) => p.name).join(", ") || "none";
  const home = typeof window !== "undefined" ? window.location.origin : "";
  return [
    `Mafia Night — ${winner} in ${rounds} round${rounds === 1 ? "" : "s"}!`,
    `Mafia: ${mafia}`,
    `Survivors: ${survivors}`,
    `Room ${view?.code || ""} · ${home}`,
  ].join("\n");
}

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
        : `Nobody was eliminated by the vote (${formatTotals(view, e.totals)}).`;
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
  const isCreator = isViewHost(view, view?.me?.id);
  const players = [...(view?.players || [])].sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const log = view?.log || [];
  const rounds = useMemo(() => groupLogByRound(log), [log]);
  const ending = log.findLast((event) => event.type === EVENT_TYPES.GAME_OVER);
  const finalVote = ending?.endedAtPhase === PHASES.VOTE
    ? log.findLast((event) => event.type === EVENT_TYPES.VOTE_RESULT && event.round === view.round)
    : null;

  async function playAgain() {
    if (!api) return;
    setBusy(true);
    setMsg("");
    const res = await api(CLIENT_EVENTS.HOST_RESTART, {});
    if (!res?.ok) setMsg(res?.error?.message || "Could not restart room.");
    setBusy(false);
  }

  async function shareRecap() {
    const text = recapText(view);
    try {
      if (navigator.share) {
        await navigator.share({ title: "Mafia Night", text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setMsg("Recap copied to clipboard.");
    } catch (err) {
      if (err?.name !== "AbortError") setMsg("Could not share the recap.");
    }
  }

  return (
    <div className="flex-1 space-y-6 py-2">
      <Confetti active />
      <Card className={`p-6 sm:p-8 ${townWon ? "border-town/60 bg-town-bg/20" : "border-mafia/60 bg-mafia-bg/20"}`}>
        <p className="game-kicker">Game over</p>
        <div className="mt-4 space-y-3">
          <OutcomeScene heading="h2" kind={townWon ? "town" : "escape"} title={townWon ? "Town wins" : "Mafia wins"}
            detail={townWon ? "All Mafia have been eliminated." : "The Mafia took over the town."} />
          {finalVote?.eliminatedId && (
            <OutcomeScene kind="caught" title={`${nameOf(view, finalVote.eliminatedId)} was caught`} detail="The town voted out the last Mafia player." />
          )}
          {ending?.endedAtPhase === PHASES.DAWN && <NightOutcomes view={view} />}
        </div>
        {finalVote && <VoteTally players={players} totals={finalVote.totals} eliminatedId={finalVote.eliminatedId} />}
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          {isCreator && (
            <Button onClick={playAgain} disabled={busy} className="w-full sm:w-auto">
              {busy ? "Returning to lobby..." : "Play again (same room)"}
            </Button>
          )}
          <Button variant="secondary" className="w-full sm:w-auto" onClick={shareRecap}>
            Share recap
          </Button>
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
        <Card className="min-w-0 p-6 sm:p-8">
          <h3 className="text-lg font-bold text-bone">Roles revealed</h3>
          <div className="mt-4 max-h-[60vh] space-y-2 overflow-y-auto pr-1">
            {players.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-ink-950/40 px-4 py-3">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Avatar player={p} size="sm" />
                  <div className="min-w-0">
                    <div className="truncate font-medium text-bone">{p.name}{p.id === view?.me?.id ? <span className="text-bone-muted"> (you)</span> : ""}</div>
                    <div className="text-xs text-bone-muted">{p.alive ? "Survived" : "Eliminated"}</div>
                  </div>
                </div>
                <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
                  <Badge tone={roleTone(p.roleId)}>{p.roleId}</Badge>
                  <Badge tone={p.alive ? "green" : "slate"}>{p.alive ? "Alive" : "Out"}</Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="min-w-0 p-6 sm:p-8">
          <h3 className="text-lg font-bold text-bone">Night-by-night log</h3>
          <div className="mt-4 max-h-[520px] space-y-4 overflow-auto pr-1">
            {rounds.length === 0 && <div className="text-sm text-bone-muted">No events.</div>}
            {rounds.map(([roundNum, entries]) => (
              <div key={roundNum} className="rounded-2xl border border-line bg-ink-950/40 p-4">
                <div className="mb-2 kickerr text-brass-bright">
                  Night &amp; Day {roundNum}
                </div>
                <ul className="space-y-1.5 text-sm text-bone-dim">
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
