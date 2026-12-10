import React, { useMemo, useState } from "react";
import { Badge, Banner, Button, Card } from "../components/ui.jsx";
import { NarratorWait, Timer, useCountdown } from "../components/Timer.jsx";
import Avatar from "../components/Avatar.jsx";
import { CLIENT_EVENTS } from "../../../shared/events.js";

export default function NightDoctorScreen({ view, api }) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const mySave = view?.night?.mySave?.targetId || null;
  const narration = useCountdown(view?.narrationEndsAt);
  const narrating = !!narration && narration.remainingMs > 0;

  const targets = useMemo(() => (view?.players || []).filter((p) => p.alive), [view]);

  async function save(targetId) {
    if (narrating) return;
    setBusy("save"); setMsg("");
    const res = await api(CLIENT_EVENTS.NIGHT_SAVE, { targetId });
    if (!res?.ok) setMsg(res?.error?.message || "Could not save target.");
    setBusy("");
  }

  const savedName = targets.find((p) => p.id === mySave)?.name || view?.players?.find((p) => p.id === mySave)?.name;

  return (
    <div className="grid flex-1 gap-6 lg:grid-cols-[1fr_0.9fr]">
      <Card className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-emerald-300">Night · Doctor</p>
            <h2 className="mt-2 text-3xl font-black text-white">Choose someone to save</h2>
            <p className="mt-2 text-sm text-slate-400">You may save any living player, including yourself.</p>
          </div>
          <Timer phaseEndsAt={view?.phaseEndsAt} paused={!!view?.paused} />
        </div>

        {narrating && <NarratorWait view={view} className="mt-4" />}

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {targets.map((p) => {
            const selected = p.id === mySave;
            const isSelf = p.id === view?.me?.id;
            return (
              <button
                key={p.id}
                onClick={() => save(p.id)}
                disabled={busy !== "" || narrating}
                className={`flex min-h-[56px] items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 disabled:cursor-not-allowed ${selected ? "border-emerald-400 bg-emerald-950/40 text-white ring-2 ring-emerald-400/30" : "border-slate-800 bg-slate-950/40 text-slate-200 hover:bg-slate-900"}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar player={p} size="sm" />
                  <span className="truncate font-semibold">
                    {p.name}
                    {isSelf && <span className="text-slate-400"> (you)</span>}
                  </span>
                </span>
                {selected && <Badge tone="green">Saved</Badge>}
              </button>
            );
          })}
        </div>

        {msg && <Banner tone="error" className="mt-4">{msg}</Banner>}
      </Card>

      <Card className="p-6 sm:p-8">
        <h3 className="text-lg font-bold text-white">Your choice</h3>
        <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/40 p-4">
          <div className="text-xs uppercase tracking-wide text-slate-500">Current save</div>
          <div className="mt-2 text-xl font-bold text-slate-100">{savedName || "No one selected"}</div>
          <p className="mt-3 text-sm text-slate-400">
            {narrating
              ? "Wait for the narrator before acting."
              : "You can change your choice until the night ends. If you select no one, no save is made."}
          </p>
        </div>
        <Banner tone="info" className="mt-4">
          A successful save is announced at dawn. A wasted save is silent.
        </Banner>
      </Card>
    </div>
  );
}
