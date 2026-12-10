import React, { useMemo, useState } from "react";
import { Badge, Banner, Button, Card } from "../components/ui.jsx";
import { NarratorWait, Timer, useCountdown } from "../components/Timer.jsx";
import Avatar from "../components/Avatar.jsx";
import ChatPanel from "../components/ChatPanel.jsx";
import { CLIENT_EVENTS } from "../../../shared/events.js";

export default function VoteScreen({ view, api }) {
  const [selected, setSelected] = useState(undefined); // undefined = not chosen, null = abstain, string = targetId
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const hasVoted = !!view?.vote?.hasVoted;
  const meId = view?.me?.id;
  const narration = useCountdown(view?.narrationEndsAt);
  const narrating = !!narration && narration.remainingMs > 0;

  const targets = useMemo(() => (view?.players || []).filter((p) => p.alive && p.id !== meId), [view, meId]);

  async function submit() {
    if (selected === undefined || narrating) return;
    setBusy(true); setMsg("");
    const res = await api(CLIENT_EVENTS.VOTE_CAST, { targetId: selected });
    if (!res?.ok) setMsg(res?.error?.message || "Could not submit vote.");
    setBusy(false);
  }

  return (
    <div className="grid flex-1 gap-6 lg:grid-cols-[1fr_0.9fr]">
      <Card className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-violet-300">Day · Vote</p>
            <h2 className="mt-2 text-3xl font-black text-white">Cast your vote</h2>
            <p className="mt-2 text-sm text-slate-400">Choose one player to eliminate, or abstain. Your vote is secret.</p>
          </div>
          <Timer phaseEndsAt={view?.phaseEndsAt} paused={!!view?.paused} />
        </div>

        {narrating && <NarratorWait view={view} className="mt-4" />}

        {hasVoted ? (
          <Banner tone="ok" className="mt-6">Vote submitted. Waiting for other players...</Banner>
        ) : (
          <>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {targets.map((p) => {
                const isSelected = selected === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => setSelected(p.id)}
                    disabled={narrating}
                    className={`flex min-h-[56px] items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 disabled:cursor-not-allowed disabled:opacity-60 ${isSelected ? "border-violet-400 bg-violet-950/40 text-white ring-2 ring-violet-400/30" : "border-slate-800 bg-slate-950/40 text-slate-200 hover:bg-slate-900"}`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Avatar player={p} size="sm" />
                      <span className="truncate font-semibold">{p.name}</span>
                    </span>
                    {isSelected && <Badge tone="indigo">Selected</Badge>}
                  </button>
                );
              })}
            </div>

            <div className="mt-4">
              <button
                onClick={() => setSelected(null)}
                disabled={narrating}
                className={`flex min-h-[52px] w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400 disabled:cursor-not-allowed disabled:opacity-60 ${selected === null ? "border-slate-500 bg-slate-800 text-white ring-2 ring-slate-500/30" : "border-slate-800 bg-slate-950/20 text-slate-300 hover:bg-slate-900"}`}
              >
                <span className="font-semibold">Abstain</span>
                {selected === null && <Badge tone="slate">Selected</Badge>}
              </button>
            </div>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button onClick={submit} disabled={selected === undefined || busy || narrating} className="w-full sm:w-auto">
                {busy ? "Submitting..." : "Submit vote"}
              </Button>
              <span className="text-sm text-slate-400">
                {narrating ? "Wait for the narrator before voting." : selected === undefined ? "Pick a player or abstain." : selected === null ? "You are abstaining." : "Ready to submit."}
              </span>
            </div>
            {msg && <Banner tone="error" className="mt-4">{msg}</Banner>}
          </>
        )}
      </Card>

      <div className="space-y-6">
        <Card className="p-6 sm:p-8">
          <h3 className="text-lg font-bold text-white">Voting rules</h3>
          <ul className="mt-4 space-y-3 text-sm text-slate-300">
            <li className="rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">You cannot vote for yourself.</li>
            <li className="rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">Individual votes are never revealed.</li>
            <li className="rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">Only total votes per player are shown after voting.</li>
            <li className="rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">A tie means nobody is eliminated.</li>
            <li className="rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">Day chat stays open while votes are being cast.</li>
          </ul>
        </Card>

        <ChatPanel view={view} api={api} sendChannel="public" channels={["public"]} />
      </div>
    </div>
  );
}
