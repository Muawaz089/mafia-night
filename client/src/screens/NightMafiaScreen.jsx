import React, { useMemo, useState } from "react";
import { Badge, Banner, Button, Card } from "../components/ui.jsx";
import { NarratorWait, Timer, useCountdown } from "../components/Timer.jsx";
import Avatar from "../components/Avatar.jsx";
import { CLIENT_EVENTS } from "../../../shared/events.js";

export default function NightMafiaScreen({ view, api }) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const meId = view?.me?.id;
  const mySelection = view?.night?.mySelection;
  const partner = view?.night?.partner;
  const locked = !!mySelection?.locked;
  const selectedId = mySelection?.targetId || null;
  const narration = useCountdown(view?.narrationEndsAt);
  const narrating = !!narration && narration.remainingMs > 0;

  const targets = useMemo(() => {
    return (view?.players || []).filter((p) => p.alive && p.id !== meId && p.id !== partner?.id);
  }, [view, meId, partner]);

  async function select(targetId) {
    if (locked || narrating) return;
    setBusy("select"); setMsg("");
    const res = await api(CLIENT_EVENTS.NIGHT_SELECT, { targetId });
    if (!res?.ok) setMsg(res?.error?.message || "Could not select target.");
    setBusy("");
  }

  async function lockKill() {
    if (narrating) return;
    setBusy("lock"); setMsg("");
    const res = await api(CLIENT_EVENTS.NIGHT_LOCK, {});
    if (!res?.ok) setMsg(res?.error?.message || "Could not lock kill.");
    setBusy("");
  }

  const selectedName = targets.find((p) => p.id === selectedId)?.name;

  return (
    <div className="grid flex-1 gap-6 lg:grid-cols-[1fr_0.9fr]">
      <Card className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-rose-300">Night · Mafia</p>
            <h2 className="mt-2 text-3xl font-black text-white">Choose a target</h2>
            <p className="mt-2 text-sm text-slate-400">Select a living player, then press Kill to lock it in.</p>
          </div>
          <Timer phaseEndsAt={view?.phaseEndsAt} paused={!!view?.paused} />
        </div>

        {narrating && <NarratorWait view={view} className="mt-4" />}

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {targets.map((p) => {
            const selected = p.id === selectedId;
            return (
              <button
                key={p.id}
                onClick={() => select(p.id)}
                disabled={locked || busy !== "" || narrating}
                className={`flex min-h-[56px] items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 disabled:cursor-not-allowed ${selected ? "border-rose-400 bg-rose-950/40 text-white ring-2 ring-rose-400/30" : "border-slate-800 bg-slate-950/40 text-slate-200 hover:bg-slate-900"} ${locked ? "opacity-80" : ""}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar player={p} size="sm" />
                  <span className="truncate font-semibold">{p.name}</span>
                </span>
                {selected && <Badge tone="red">{locked ? "Locked" : "Selected"}</Badge>}
              </button>
            );
          })}
        </div>

        {targets.length === 0 && (
          <Banner tone="warn" className="mt-6">No valid targets available.</Banner>
        )}

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button
            variant="danger"
            className="w-full sm:w-auto"
            onClick={lockKill}
            disabled={!selectedId || locked || busy !== "" || narrating}
          >
            {locked ? "Kill locked" : busy === "lock" ? "Locking..." : "Kill"}
          </Button>
          <div className="text-sm text-slate-400">
            {narrating
              ? "Wait for the narrator before acting."
              : locked
                ? `Locked on ${selectedName || "target"}.`
                : selectedId
                  ? `Selected: ${selectedName}. You can change until you lock.`
                  : "No target selected."}
          </div>
        </div>

        {msg && <Banner tone="error" className="mt-4">{msg}</Banner>}
      </Card>

      <Card className="p-6 sm:p-8">
        <h3 className="text-lg font-bold text-white">Your Mafia partner</h3>
        {partner ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <Avatar player={partner} size="sm" />
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-100">{partner.name}</div>
                    <div className="text-xs text-slate-500">{partner.alive ? "Alive" : "Eliminated"}</div>
                  </div>
                </div>
                <Badge tone={partner.alive ? "green" : "slate"}>{partner.alive ? "Partner" : "Down"}</Badge>
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
              <div className="text-xs uppercase tracking-wide text-slate-500">Partner selection</div>
              <div className="mt-2 text-base font-semibold text-slate-100">
                {partner.selection?.targetId
                  ? (view.players.find((p) => p.id === partner.selection.targetId)?.name || "Unknown")
                  : "No selection yet"}
              </div>
              <div className="mt-2">
                {partner.selection?.targetId ? (
                  <Badge tone={partner.selection.locked ? "red" : "amber"}>
                    {partner.selection.locked ? "Locked" : "Not locked"}
                  </Badge>
                ) : (
                  <Badge tone="slate">Waiting</Badge>
                )}
              </div>
            </div>
            <p className="text-sm text-slate-400">
              You can see your partner's current choice. Both kills resolve at dawn.
            </p>
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-400">No partner in this game.</p>
        )}
      </Card>
    </div>
  );
}
