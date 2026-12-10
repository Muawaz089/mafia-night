import React from "react";
import { PHASES } from "../../../shared/events.js";
import Avatar from "../components/Avatar.jsx";
import Confetti from "../components/Confetti.jsx";
import { useCountdown } from "../components/Timer.jsx";

const ROLE_LABEL = {
  mafia: "Mafia",
  doctor: "Doctor",
  civilian: "Civilian",
  grandma: "Grandma",
};

const PHASE_LABEL = {
  [PHASES.LOBBY]: "Lobby",
  [PHASES.ROLE_REVEAL]: "Role reveal",
  [PHASES.NIGHT_MAFIA]: "Night",
  [PHASES.NIGHT_DOCTOR]: "Night",
  [PHASES.DAWN]: "Dawn",
  [PHASES.DISCUSSION]: "Discussion",
  [PHASES.VOTE]: "Vote",
  [PHASES.VOTE_RESULT]: "Vote result",
  [PHASES.GAME_OVER]: "Game over",
};

function nameOf(view, id) {
  return view?.players?.find((p) => p.id === id)?.name || "Unknown";
}

function eventText(view, e) {
  switch (e.type) {
    case "Eliminated":
      return `${nameOf(view, e.playerId)} was eliminated.`;
    case "AttackedButSaved":
      return `${nameOf(view, e.playerId)} was attacked but saved by the Doctor.`;
    case "MafiaRemoved":
      return `Mafia ${nameOf(view, e.playerId)} was removed from the game.`;
    case "NobodyDied":
      return "Nobody died last night.";
    case "VoteResult":
      return e.eliminatedId
        ? `${nameOf(view, e.eliminatedId)} was eliminated by vote.`
        : "The vote tied — nobody was eliminated.";
    case "GameOver":
      return `${e.winner === "TOWN" ? "Town" : "Mafia"} won the game.`;
    default:
      return e.type;
  }
}

function TimerBadge({ view }) {
  const t = useCountdown(view?.phaseEndsAt);
  const narration = useCountdown(view?.narrationEndsAt);
  if (narration && narration.remainingMs > 0) {
    return (
      <div className="rounded-2xl border border-indigo-500/30 bg-indigo-950/40 px-6 py-3 text-lg font-semibold text-indigo-200">
        Narrator speaking...
      </div>
    );
  }
  if (view?.paused) {
    return (
      <div className="rounded-2xl border border-warn/40 bg-warn-bg px-6 py-3 text-lg font-semibold text-warn">
        Paused
      </div>
    );
  }
  if (!t) return null;
  return (
    <div
      className={`rounded-2xl border px-6 py-3 text-3xl font-black tabular-nums ${
        t.remainingSec <= 10
          ? "border-mafia/60 bg-mafia-bg text-mafia"
          : "border-line bg-ink-900/80 text-brass-bright"
      }`}
      aria-label={`Time remaining ${t.label}`}
    >
      {t.label}
    </div>
  );
}

function PlayerGrid({ view, big = false }) {
  const players = [...(view?.players || [])].sort((a, b) => {
    if (a.alive !== b.alive) return a.alive ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return (
    <div className={`grid gap-3 ${big ? "sm:grid-cols-3 xl:grid-cols-5" : "sm:grid-cols-2 xl:grid-cols-3"}`}>
      {players.map((p) => (
        <div
          key={p.id}
          className={`flex items-center gap-3 rounded-2xl border px-4 py-3 transition ${
            p.alive
              ? "border-line bg-ink-900/70"
              : "border-line/50 bg-ink-950/40 opacity-60"
          }`}
        >
          <Avatar player={p} size={big ? "lg" : "md"} className={p.alive ? "" : "grayscale"} />
          <div className="min-w-0">
            <div className="truncate text-lg font-semibold text-bone">
              {p.name}
              {p.isBot && <span className="ml-1 text-xs font-medium text-brass/80">bot</span>}
            </div>
            <div className="text-xs uppercase tracking-wide text-bone-muted">
              {p.alive ? "Alive" : p.roleId ? ROLE_LABEL[p.roleId] || p.roleId : "Eliminated"}
            </div>
          </div>
          {view?.phase === PHASES.LOBBY && (
            <span className={`ml-auto text-xs font-semibold ${p.ready ? "text-town" : "text-bone-muted"}`}>
              {p.ready ? "Ready" : "Waiting"}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function VoteResult({ view }) {
  const rows = Object.entries(view?.vote?.totals || {})
    .map(([id, count]) => ({ id, name: nameOf(view, id), count }))
    .sort((a, b) => b.count - a.count);
  const max = rows.reduce((m, r) => Math.max(m, r.count), 1);
  return (
    <div className="space-y-3">
      {rows.length === 0 && <p className="text-xl text-bone-dim">No votes were cast.</p>}
      {rows.map((r) => (
        <div key={r.id} className="flex items-center gap-4">
          <div className="w-48 truncate text-xl font-semibold text-bone">{r.name}</div>
          <div className="h-6 flex-1 overflow-hidden rounded-full bg-ink-800">
            <div
              className="h-full rounded-full bg-brass transition-all duration-700"
              style={{ width: `${Math.max(6, (r.count / max) * 100)}%` }}
            />
          </div>
          <div className="w-20 text-right text-xl font-bold tabular-nums text-brass-bright">
            {r.count} vote{r.count === 1 ? "" : "s"}
          </div>
        </div>
      ))}
      {view?.vote?.eliminatedId && (
        <p className="pt-2 text-2xl font-bold text-mafia">
          {nameOf(view, view.vote.eliminatedId)} is out.
        </p>
      )}
    </div>
  );
}

function ChatFeed({ view }) {
  const messages = (view?.chat || []).filter((m) => m.channel === "public").slice(-5);
  if (messages.length === 0) return null;
  return (
    <div className="space-y-2">
      {messages.map((m) => (
        <div key={m.id} className="rounded-xl border border-line/60 bg-ink-950/50 px-4 py-2 text-base text-bone-dim">
          <span className="font-semibold text-brass">{m.fromName}: </span>
          {m.text}
        </div>
      ))}
    </div>
  );
}

export default function DisplayScreen({ view, code, connected, error }) {
  if (!view) {
    return (
      <div className="app-shell flex min-h-screen items-center justify-center px-6 text-center">
        <div>
          <div className="font-display text-5xl font-bold text-brass">Mafia Night</div>
          <p className="mt-4 text-lg text-bone-dim">
            {error || (connected ? `Joining display for room ${code}...` : "Connecting...")}
          </p>
          {!connected && <p className="mt-2 text-sm text-bone-muted">Reconnecting automatically.</p>}
        </div>
      </div>
    );
  }

  const phase = view.phase;
  const isNight = phase === PHASES.NIGHT_MAFIA || phase === PHASES.NIGHT_DOCTOR;
  const round = view.round || 1;
  const recentEvents = [...(view.log || [])].reverse().slice(0, 5).reverse();
  const roundEvents = (view.log || []).filter(
    (e) => e.round === round && ["Eliminated", "AttackedButSaved", "MafiaRemoved", "NobodyDied"].includes(e.type)
  );
  const winnerLabel = view.winner === "TOWN" ? "Town wins" : view.winner === "MAFIA" ? "Mafia wins" : "Game over";

  return (
    <div className="app-shell min-h-screen text-bone">
      <Confetti active={phase === PHASES.GAME_OVER} />
      <div className="mx-auto flex min-h-screen w-full max-w-[1600px] flex-col px-6 py-6 sm:px-10">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-line/70 pb-5">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-brass/40 bg-brass/10 font-display text-3xl font-bold text-brass">
              M
            </div>
            <div>
              <div className="font-display text-3xl font-bold tracking-wide text-bone">Mafia Night</div>
              <div className="text-sm text-bone-muted">
                Room <span className="font-mono text-brass">{view.code || code}</span>
                {view.edition === "grandma" ? " · Grandma edition" : " · Simple edition"}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-sm uppercase tracking-[0.2em] text-bone-muted">
                {PHASE_LABEL[phase] || phase}
                {phase !== PHASES.LOBBY && phase !== PHASES.GAME_OVER ? ` · Round ${round}` : ""}
              </div>
              <div className="text-lg font-semibold text-bone-dim">
                {(view.players || []).filter((p) => p.alive).length} alive · {(view.players || []).length} total
              </div>
            </div>
            <TimerBadge view={view} />
          </div>
        </header>

        <main className="display-enter grid flex-1 gap-8 py-8 lg:grid-cols-[1.35fr_0.65fr]">
          <section className="space-y-6">
            {phase === PHASES.LOBBY && (
              <div className="rounded-3xl border border-line bg-ink-900/70 p-8 text-center">
                <div className="text-sm uppercase tracking-[0.3em] text-bone-muted">Join this room</div>
                <div className="mt-3 font-mono text-7xl font-black tracking-[0.25em] text-brass">{view.code}</div>
                <p className="mt-4 text-xl text-bone-dim">
                  Open the invite link or enter this code on your phone.
                </p>
                <p className="mt-2 text-base text-bone-muted">
                  {(view.players || []).filter((p) => p.ready).length}/{(view.players || []).length} ready
                  {" · "}
                  {view.allReady ? "Everyone is ready!" : "Press Ready on your phone."}
                </p>
              </div>
            )}

            {phase === PHASES.ROLE_REVEAL && (
              <div className="rounded-3xl border border-line bg-ink-900/70 p-10 text-center">
                <div className="text-6xl">🕯️</div>
                <h1 className="mt-5 font-display text-4xl font-bold text-bone">Roles are being revealed</h1>
                <p className="mt-3 text-xl text-bone-dim">Check your phone privately. Do not show your screen.</p>
              </div>
            )}

            {isNight && (
              <div className="rounded-3xl border border-line bg-ink-900/70 p-10 text-center">
                <div className="text-7xl">🌙</div>
                <h1 className="mt-5 font-display text-5xl font-bold text-bone">The town sleeps</h1>
                <p className="mt-3 text-xl text-bone-dim">
                  {phase === PHASES.NIGHT_MAFIA
                    ? "Mafia, wake up and choose your target."
                    : "Doctor, wake up and choose someone to save."}
                </p>
                <p className="mt-2 text-base text-bone-muted">Phones are private. Wait for dawn.</p>
              </div>
            )}

            {phase === PHASES.DAWN && (
              <div className="rounded-3xl border border-line bg-ink-900/70 p-8">
                <div className="text-sm uppercase tracking-[0.3em] text-bone-muted">Dawn · Round {round}</div>
                <h1 className="mt-2 font-display text-4xl font-bold text-bone">What happened last night</h1>
                <div className="mt-6 space-y-3">
                  {roundEvents.length === 0 && <p className="text-xl text-bone-dim">The town is waking up...</p>}
                  {roundEvents.map((e, i) => (
                    <div key={i} className="rounded-2xl border border-line bg-ink-950/50 px-6 py-4 text-2xl font-semibold text-bone">
                      {eventText(view, e)}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {phase === PHASES.DISCUSSION && (
              <div className="space-y-6">
                <div className="rounded-3xl border border-line bg-ink-900/70 p-8">
                  <div className="text-sm uppercase tracking-[0.3em] text-bone-muted">Day · Round {round}</div>
                  <h1 className="mt-2 font-display text-5xl font-bold text-bone">Discuss</h1>
                  <p className="mt-3 text-xl text-bone-dim">Talk face to face. Who do you trust?</p>
                </div>
                <ChatFeed view={view} />
              </div>
            )}

            {phase === PHASES.VOTE && (
              <div className="rounded-3xl border border-line bg-ink-900/70 p-10 text-center">
                <div className="text-7xl">🗳️</div>
                <h1 className="mt-5 font-display text-5xl font-bold text-bone">The town is voting</h1>
                <p className="mt-3 text-xl text-bone-dim">Votes are secret. Choose on your phone.</p>
              </div>
            )}

            {phase === PHASES.VOTE_RESULT && (
              <div className="rounded-3xl border border-line bg-ink-900/70 p-8">
                <div className="text-sm uppercase tracking-[0.3em] text-bone-muted">Vote result</div>
                <h1 className="mt-2 font-display text-4xl font-bold text-bone">The votes are in</h1>
                <div className="mt-6">
                  <VoteResult view={view} />
                </div>
              </div>
            )}

            {phase === PHASES.GAME_OVER && (
              <div
                className={`rounded-3xl border p-10 text-center ${
                  view.winner === "TOWN"
                    ? "border-town/50 bg-town-bg"
                    : "border-mafia/50 bg-mafia-bg"
                }`}
              >
                <div className="text-sm uppercase tracking-[0.3em] text-bone-muted">Game over</div>
                <h1 className="mt-3 font-display text-7xl font-black text-bone">{winnerLabel}</h1>
                <p className="mt-3 text-xl text-bone-dim">
                  {view.winner === "TOWN"
                    ? "Every Mafia has been eliminated."
                    : "The Mafia control the town."}
                </p>
              </div>
            )}

            <PlayerGrid view={view} big />
          </section>

          <aside className="space-y-6">
            {phase === PHASES.GAME_OVER ? (
              <div className="rounded-3xl border border-line bg-ink-900/70 p-6">
                <h2 className="font-display text-2xl font-bold text-brass">All roles</h2>
                <div className="mt-4 max-h-[420px] space-y-2 overflow-auto pr-1">
                  {[...(view.players || [])]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((p) => (
                      <div key={p.id} className="flex items-center gap-3 rounded-xl border border-line/70 bg-ink-950/40 px-3 py-2">
                        <Avatar player={p} size="sm" />
                        <span className="min-w-0 flex-1 truncate font-semibold text-bone">{p.name}</span>
                        <span className="text-sm font-semibold uppercase tracking-wide text-bone-muted">
                          {ROLE_LABEL[p.roleId] || p.roleId}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            ) : (
              <div className="rounded-3xl border border-line bg-ink-900/70 p-6">
                <h2 className="font-display text-2xl font-bold text-brass">Public log</h2>
                <div className="mt-4 space-y-2">
                  {recentEvents.length === 0 && <p className="text-base text-bone-muted">No events yet.</p>}
                  {recentEvents.map((e, i) => (
                    <div key={i} className="rounded-xl border border-line/60 bg-ink-950/40 px-4 py-2.5 text-base text-bone-dim">
                      {eventText(view, e)}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {view.standings && view.standings.games > 0 && (
              <div className="rounded-3xl border border-line bg-ink-900/70 p-6">
                <h2 className="font-display text-2xl font-bold text-brass">Series standings</h2>
                <p className="mt-1 text-sm text-bone-muted">
                  {view.standings.games} game{view.standings.games === 1 ? "" : "s"} · Town {view.standings.townWins} · Mafia{" "}
                  {view.standings.mafiaWins}
                </p>
                <div className="mt-4 space-y-2">
                  {Object.values(view.standings.players || {})
                    .sort((a, b) => b.wins - a.wins || b.survived - a.survived || a.name.localeCompare(b.name))
                    .slice(0, 8)
                    .map((p) => (
                      <div key={p.id} className="flex items-center justify-between text-sm text-bone-dim">
                        <span className="truncate">{p.name}</span>
                        <span className="font-mono text-bone">
                          {p.wins}W · {p.survived}S
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}

            <div className="rounded-3xl border border-line/60 bg-ink-950/30 p-5 text-sm text-bone-muted">
              <div className="font-semibold text-bone-dim">How to watch</div>
              <p className="mt-1">
                Keep this tab on a laptop or TV. Phones stay silent; public events and the timer appear here.
              </p>
              <p className="mt-2 font-mono text-xs">?display={view.code || code}</p>
            </div>
          </aside>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-4 text-xs text-bone-muted">
          <span>Mafia Night · Public display</span>
          <span>{connected ? "Connected" : "Reconnecting..."}</span>
        </footer>
      </div>
    </div>
  );
}
