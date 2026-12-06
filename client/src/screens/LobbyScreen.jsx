import React, { useMemo, useState } from "react";
import { Badge, Banner, Button, Card, Select } from "../components/ui.jsx";
import { CLIENT_EVENTS } from "../../../shared/events.js";

const ROLE_OPTIONS_SIMPLE = ["mafia", "doctor", "civilian"];
const ROLE_OPTIONS_GRANDMA = ["mafia", "doctor", "grandma", "civilian"];

export default function LobbyScreen({ view, api }) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [assignments, setAssignments] = useState({});
  const meId = view?.me?.id;
  const isCreator = view?.creatorId === meId;
  const players = view?.players || [];
  const meta = view?.meta || { devMode: false, minPlayers: 6, maxPlayers: 15 };
  const minPlayers = meta.minPlayers ?? 6;
  const maxPlayers = meta.maxPlayers ?? 15;
  const canStart = players.length >= minPlayers && players.length <= maxPlayers;
  const roleOptions = view?.edition === "grandma" ? ROLE_OPTIONS_GRANDMA : ROLE_OPTIONS_SIMPLE;

  const defaults = useMemo(() => defaultAssignments(players, view?.edition), [players, view?.edition]);
  const effectiveAssignments = { ...defaults, ...assignments };
  for (const k of Object.keys(effectiveAssignments)) {
    if (!players.find((p) => p.id === k)) delete effectiveAssignments[k];
  }

  async function updateEdition(edition) {
    setBusy("settings"); setMsg("");
    const res = await api(CLIENT_EVENTS.ROOM_SETTINGS, { edition });
    if (!res?.ok) setMsg(res?.error?.message || "Could not update settings.");
    setAssignments({});
    setBusy("");
  }
  async function start() {
    setBusy("start"); setMsg("");
    const res = await api(CLIENT_EVENTS.GAME_START, {});
    if (!res?.ok) setMsg(res?.error?.message || "Could not start game.");
    setBusy("");
  }
  async function copyCode() {
    try { await navigator.clipboard.writeText(view.code); setMsg("Room code copied."); }
    catch { setMsg(`Room code: ${view.code}`); }
  }
  async function addBot() {
    setBusy("bot"); setMsg("");
    const res = await api("dev:addBot", {});
    if (!res?.ok) setMsg(res?.error?.message || "Could not add bot.");
    setBusy("");
  }
  async function removeBot() {
    setBusy("bot"); setMsg("");
    const res = await api("dev:removeBot", {});
    if (!res?.ok) setMsg(res?.error?.message || "Could not remove bot.");
    setBusy("");
  }
  async function fillBots() {
    setBusy("bot"); setMsg("");
    const res = await api("dev:fillBots", { count: minPlayers });
    if (!res?.ok) setMsg(res?.error?.message || "Could not add bots.");
    setBusy("");
  }
  async function applyRolePlan() {
    setBusy("roles"); setMsg("");
    const res = await api("dev:setRoles", { assignments: effectiveAssignments });
    if (!res?.ok) setMsg(res?.error?.message || "Could not set roles.");
    else setMsg("Manual role plan saved for next start.");
    setBusy("");
  }
  async function clearRolePlan() {
    setBusy("roles"); setMsg("");
    const res = await api("dev:clearRoles", {});
    if (!res?.ok) setMsg(res?.error?.message || "Could not clear roles.");
    else { setAssignments({}); setMsg("Manual role plan cleared."); }
    setBusy("");
  }

  return (
    <div className="grid flex-1 gap-6 lg:grid-cols-[1fr_0.9fr]">
      <Card className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-indigo-300">Lobby</p>
            <h2 className="mt-2 text-3xl font-black text-white">Room {view.code}</h2>
            <p className="mt-2 text-sm text-slate-400">Share this code so others can join on their device.</p>
          </div>
          <Button variant="secondary" onClick={copyCode} className="min-h-[44px]">Copy code</Button>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <Stat label="Players" value={`${players.length} / ${maxPlayers}`} />
          <Stat label="Edition" value={view.edition === "grandma" ? "Grandma" : "Simple"} />
          <Stat label="Status" value={canStart ? "Ready to start" : `Need ${minPlayers} players`} />
        </div>

        {isCreator ? (
          <div className="mt-6 space-y-4 rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
            <div className="text-sm font-semibold text-slate-200">Room settings</div>
            <Select label="Edition" value={view.edition} onChange={(e) => updateEdition(e.target.value)} disabled={busy === "settings"}>
              <option value="simple">Simple</option>
              <option value="grandma">Grandma</option>
            </Select>
            <Button className="w-full" onClick={start} disabled={!canStart || busy === "start"}>
              {busy === "start" ? "Starting..." : "Start game"}
            </Button>
            {!canStart && <p className="text-sm text-slate-400">You need at least {minPlayers} players to start (max {maxPlayers}).</p>}
          </div>
        ) : (
          <Banner tone="info" className="mt-6">Waiting for the room creator to start the game.</Banner>
        )}

        {isCreator && meta.devMode && (
          <div className="mt-6 space-y-4 rounded-2xl border border-amber-800/60 bg-amber-950/20 p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm font-semibold text-amber-200">Dev tools</div>
              <Badge tone="amber">DEV</Badge>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button variant="secondary" onClick={addBot} disabled={busy !== ""} className="w-full sm:w-auto">Add bot</Button>
              <Button variant="secondary" onClick={removeBot} disabled={busy !== ""} className="w-full sm:w-auto">Remove bot</Button>
              <Button variant="secondary" onClick={fillBots} disabled={busy !== ""} className="w-full sm:w-auto">Fill to {minPlayers}</Button>
            </div>
            <p className="text-xs text-amber-200/80">Bots make legal random moves. Dev tools are server-locked to DEV_MODE.</p>
          </div>
        )}

        {msg && <p className="mt-4 text-sm text-slate-300">{msg}</p>}
      </Card>

      <div className="space-y-6">
        <Card className="p-6 sm:p-8">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-bold text-white">Players</h3>
            <Badge tone="indigo">{players.length} joined</Badge>
          </div>
          <ul className="mt-4 space-y-2">
            {players.map((p) => (
              <li key={p.id} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-800 text-sm font-bold text-slate-200">
                    {p.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <div className="font-medium text-slate-100">
                      {p.name}
                      {p.id === meId && <span className="text-slate-400"> (you)</span>}
                      {p.isBot && <span className="text-amber-400"> (bot)</span>}
                    </div>
                    <div className="text-xs text-slate-500">{p.connected ? "Connected" : "Disconnected"}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {p.id === view.creatorId && <Badge tone="amber">Creator</Badge>}
                  <span className={`h-2.5 w-2.5 rounded-full ${p.connected ? "bg-emerald-400" : "bg-slate-600"}`} aria-label={p.connected ? "Connected" : "Disconnected"} />
                </div>
              </li>
            ))}
          </ul>
        </Card>

        {isCreator && meta.devMode && players.length > 0 && (
          <Card className="p-6 sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold text-white">Manual role assignment</h3>
              <Badge tone="amber">DEV</Badge>
            </div>
            <p className="mt-2 text-sm text-slate-400">Set exact roles for the next game start (useful for repeating scenarios).</p>
            <div className="mt-4 space-y-2">
              {players.map((p) => (
                <label key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/40 px-3 py-2">
                  <span className="text-sm text-slate-200">{p.name}{p.isBot ? " (bot)" : ""}</span>
                  <select
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
                    value={effectiveAssignments[p.id] || "civilian"}
                    onChange={(e) => setAssignments((prev) => ({ ...prev, [p.id]: e.target.value }))}
                  >
                    {roleOptions.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <Button variant="secondary" onClick={applyRolePlan} disabled={busy !== ""}>Save role plan</Button>
              <Button variant="ghost" onClick={clearRolePlan} disabled={busy !== ""}>Clear plan</Button>
            </div>
            <p className="mt-3 text-xs text-slate-500">Counts must match the formula for {players.length} players ({view?.edition} edition).</p>
          </Card>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-base font-semibold text-slate-100">{value}</div>
    </div>
  );
}

function defaultAssignments(players, edition) {
  const n = players.length;
  const mafia = n <= 6 ? 1 : 2;
  const doctor = 1;
  const grandma = edition === "grandma" ? 1 : 0;
  const roles = [];
  for (let i = 0; i < mafia; i++) roles.push("mafia");
  for (let i = 0; i < doctor; i++) roles.push("doctor");
  for (let i = 0; i < grandma; i++) roles.push("grandma");
  while (roles.length < n) roles.push("civilian");
  const out = {};
  players.forEach((p, i) => { out[p.id] = roles[i] || "civilian"; });
  return out;
}
