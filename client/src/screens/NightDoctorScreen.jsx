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

  async function finishNight() {
    if (narrating) return;
    setBusy("lock"); setMsg("");
    const res = await api(CLIENT_EVENTS.NIGHT_SAVE_LOCK, {});
    if (!res?.ok) setMsg(res?.error?.message || "Could not finish the night.");
    setBusy("");
  }

  const savedName = targets.find((p) => p.id === mySave)?.name || view?.players?.find((p) => p.id === mySave)?.name;
  const lastSaveTargetId = view?.night?.lastSaveTargetId || null;

  return (
    <div className="grid flex-1 gap-6 lg:grid-cols-[1fr_0.9fr]">
      <Card className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="kicker text-town">Night · Doctor</p>
            <h2 className="mt-2 text-3xl font-bold text-bone">Choose someone to save</h2>
            <p className="mt-2 text-sm text-bone-muted">
              {lastSaveTargetId
                ? "That player was saved last night and cannot be saved again tonight."
                : "You may save any living player, including yourself."}
            </p>
          </div>
          <Timer phaseEndsAt={view?.phaseEndsAt} paused={!!view?.paused} />
        </div>

        {narrating && <NarratorWait view={view} className="mt-4" />}

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {targets.map((p) => {
            const selected = p.id === mySave;
            const isSelf = p.id === view?.me?.id;
            const blocked = p.id === lastSaveTargetId;
            return (
              <button
                key={p.id}
                onClick={() => save(p.id)}
                disabled={busy !== "" || blocked || narrating}
                title={blocked ? "That player was saved last night and cannot be saved again tonight." : undefined}
                className={`flex min-h-[56px] items-center justify-between rounded-xl border px-4 py-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:cursor-not-allowed ${blocked ? "border-line bg-ink-950/20 text-bone-muted opacity-60" : selected ? "border-town bg-town-bg/40 text-bone ring-2 ring-town/30" : "border-line bg-ink-950/40 text-bone hover:bg-ink-900"}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar player={p} size="sm" />
                  <span className="truncate font-semibold">
                    {p.name}
                    {isSelf && <span className="text-bone-muted"> (you)</span>}
                  </span>
                </span>
                {blocked ? (
                  <Badge tone="slate">Unavailable</Badge>
                ) : (
                  selected && <Badge tone="green">Saved</Badge>
                )}
              </button>
            );
          })}
        </div>

        {targets.length === 0 && (
          <Banner tone="warn" className="mt-6">No living players to save.</Banner>
        )}

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button
            variant={mySave ? "primary" : "secondary"}
            className="w-full sm:w-auto"
            onClick={finishNight}
            disabled={busy !== ""}
          >
            {busy === "lock" ? "Ending night..." : mySave ? "Confirm save & continue" : "Skip save & continue"}
          </Button>
          <div className="text-sm text-bone-muted">
            {mySave
              ? `Saving ${savedName}. Confirm when you are ready, or the timer will end the night.`
              : "No one selected. Confirm to end the night without a save."}
          </div>
        </div>

        {msg && <Banner tone="error" className="mt-4">{msg}</Banner>}
      </Card>

      <Card className="p-6 sm:p-8">
        <h3 className="text-lg font-bold text-bone">Your choice</h3>
        <div className="mt-4 rounded-xl border border-line bg-ink-950/40 p-4">
          <div className="kicker text-bone-muted">Current save</div>
          <div className="mt-2 text-xl font-bold text-bone">{savedName || "No one selected"}</div>
          <p className="mt-3 text-sm text-bone-muted">
            {narrating ? "Wait for the narrator before acting." : "Pick a player, then confirm to resolve the night immediately."}
          </p>
        </div>
        <Banner tone="info" className="mt-4">
          A successful save is announced at dawn. If you save the same player the mafia attacked, that player lives. The same player cannot be saved on two consecutive nights.
        </Banner>
      </Card>
    </div>
  );
}
