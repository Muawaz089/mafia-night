import React, { useState } from "react";
import { Badge, Banner, Button, Card } from "../components/ui.jsx";
import { Timer } from "../components/Timer.jsx";
import Avatar from "../components/Avatar.jsx";
import ChatPanel from "../components/ChatPanel.jsx";
import { isViewHost } from "../lib/host.js";
import { CLIENT_EVENTS } from "../../../shared/events.js";

export default function DiscussionScreen({ view, api }) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const isCreator = isViewHost(view, view?.me?.id);
  const living = (view?.players || []).filter((p) => p.alive);
  const eliminated = (view?.players || []).filter((p) => !p.alive);

  async function doSkip() {
    setBusy("skip"); setMsg("");
    const res = await api(CLIENT_EVENTS.HOST_SKIP, {});
    if (!res?.ok) setMsg(res?.error?.message || "Could not skip phase.");
    setBusy("");
  }
  async function doPause() {
    setBusy("pause"); setMsg("");
    const res = await api(CLIENT_EVENTS.HOST_PAUSE, {});
    if (!res?.ok) setMsg(res?.error?.message || "Could not pause.");
    setBusy("");
  }
  async function doExtend() {
    setBusy("extend"); setMsg("");
    const res = await api(CLIENT_EVENTS.HOST_EXTEND, { seconds: 30 });
    if (!res?.ok) setMsg(res?.error?.message || "Could not extend timer.");
    setBusy("");
  }

  return (
    <div className="grid flex-1 gap-6 lg:grid-cols-[1fr_0.9fr]">
      <Card className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-sky-300">Day · Discussion</p>
            <h2 className="mt-2 text-3xl font-black text-white">Discuss</h2>
            <p className="mt-2 text-sm text-slate-400">Talk face to face. Share suspicions, defend yourself, and get ready to vote.</p>
          </div>
          <Timer phaseEndsAt={view?.phaseEndsAt} paused={!!view?.paused} />
        </div>

        <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-950/40 p-5">
          <div className="text-sm font-semibold text-slate-200">Discussion tips</div>
          <ul className="mt-3 space-y-2 text-sm text-slate-400">
            <li>Who was quiet or suspicious last night?</li>
            <li>What does the dawn announcement tell you?</li>
            <li>Voting is secret. Abstaining is allowed.</li>
          </ul>
        </div>

        {isCreator && (
          <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
            <div className="text-sm font-semibold text-slate-200">Host controls</div>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row">
              <Button variant="secondary" onClick={doPause} disabled={busy !== ""} className="w-full sm:w-auto">
                {busy === "pause" ? "..." : view?.paused ? "Resume" : "Pause"}
              </Button>
              <Button variant="secondary" onClick={doExtend} disabled={busy !== "" || !!view?.paused} className="w-full sm:w-auto">
                {busy === "extend" ? "..." : "+30s"}
              </Button>
              <Button variant="primary" onClick={doSkip} disabled={busy !== "" || !!view?.paused} className="w-full sm:w-auto">
                {busy === "skip" ? "Skipping..." : "Skip to vote"}
              </Button>
            </div>
            {msg && <p className="mt-3 text-sm text-rose-300">{msg}</p>}
          </div>
        )}
        {!isCreator && <Banner tone="info" className="mt-6">The room creator can skip to voting when everyone is ready.</Banner>}
      </Card>

      <div className="space-y-6">
        <ChatPanel view={view} api={api} sendChannel="public" channels={["public"]} />

        <Card className="p-6 sm:p-8">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-bold text-white">Living players</h3>
            <Badge tone="green">{living.length} alive</Badge>
          </div>
          <ul className="mt-4 space-y-2">
            {living.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar player={p} size="sm" />
                  <span className="truncate font-medium text-slate-100">{p.name}{p.id === view?.me?.id ? <span className="text-slate-400"> (you)</span> : ""}</span>
                </span>
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" aria-label="Alive" />
              </li>
            ))}
          </ul>
          {eliminated.length > 0 && (
            <>
              <div className="mt-6 text-sm font-semibold text-slate-300">Eliminated</div>
              <ul className="mt-2 space-y-2">
                {eliminated.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-950/20 px-4 py-2.5 text-slate-400">
                    <span className="flex min-w-0 items-center gap-2">
                      <Avatar player={p} size="sm" className="opacity-70 grayscale" />
                      <span className="truncate">{p.name}</span>
                    </span>
                    <span className="text-xs">{p.roleId}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
