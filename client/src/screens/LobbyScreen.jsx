import React, { useEffect, useMemo, useState } from "react";
import { Badge, Banner, Button, Card, Input, Select } from "../components/ui.jsx";
import { RulesCard } from "../components/GameRules.jsx";
import StandingsCard from "../components/Standings.jsx";
import { QrCode } from "../components/QrCode.jsx";
import { CLIENT_EVENTS } from "../../../shared/events.js";
import {
  getNarrationSettings,
  initAudio,
  listNarrationVoices,
  playNarrationCue,
  setNarrationSettings,
} from "../audio/narrator.js";

const ROLE_OPTIONS_SIMPLE = ["mafia", "doctor", "civilian"];
const ROLE_OPTIONS_GRANDMA = ["mafia", "doctor", "grandma", "civilian"];

function buildJoinUrl(code, lanIps = []) {
  if (typeof window === "undefined") return `?code=${code}`;
  const { protocol, hostname, port, origin } = window.location;
  const isLocal = hostname === "localhost" || hostname === "127.0.0.1";
  const base = isLocal && lanIps.length > 0
    ? `${protocol}//${lanIps[0]}${port ? `:${port}` : ""}`
    : origin;
  return `${base}/?code=${encodeURIComponent(code)}`;
}

export default function LobbyScreen({ view, api }) {
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [assignments, setAssignments] = useState({});
  const [narration, setNarrationState] = useState(() => getNarrationSettings());
  const [voices, setVoices] = useState(() => listNarrationVoices());
  const [editingNameId, setEditingNameId] = useState(null);
  const [editingNameValue, setEditingNameValue] = useState("");

  const settings = view?.settings || {};
  const [timers, setTimers] = useState({
    mafiaSecs: String(settings.mafiaSecs ?? 45),
    doctorSecs: String(settings.doctorSecs ?? 30),
    discussionSecs: String(settings.discussionSecs ?? 120),
    voteSecs: String(settings.voteSecs ?? 45),
  });

  useEffect(() => {
    setTimers({
      mafiaSecs: String(settings.mafiaSecs ?? 45),
      doctorSecs: String(settings.doctorSecs ?? 30),
      discussionSecs: String(settings.discussionSecs ?? 120),
      voteSecs: String(settings.voteSecs ?? 45),
    });
  }, [settings.mafiaSecs, settings.doctorSecs, settings.discussionSecs, settings.voteSecs]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const refresh = () => setVoices(listNarrationVoices());
    refresh();
    window.speechSynthesis.addEventListener?.("voiceschanged", refresh);
    return () => window.speechSynthesis.removeEventListener?.("voiceschanged", refresh);
  }, []);

  const meId = view?.me?.id;
  const isCreator = view?.creatorId === meId;
  const players = view?.players || [];
  const meta = view?.meta || { devMode: false, minPlayers: 6, maxPlayers: 15, lanIps: [] };
  const minPlayers = meta.minPlayers ?? 6;
  const maxPlayers = meta.maxPlayers ?? 15;
  const canStart = players.length >= minPlayers && players.length <= maxPlayers;
  const roleOptions = view?.edition === "grandma" ? ROLE_OPTIONS_GRANDMA : ROLE_OPTIONS_SIMPLE;
  const joinUrl = useMemo(() => buildJoinUrl(view.code, meta.lanIps), [view.code, meta.lanIps]);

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
  async function saveTimers() {
    setBusy("timers"); setMsg("");
    const payload = {
      mafiaSecs: Number(timers.mafiaSecs),
      doctorSecs: Number(timers.doctorSecs),
      discussionSecs: Number(timers.discussionSecs),
      voteSecs: Number(timers.voteSecs),
    };
    const res = await api(CLIENT_EVENTS.ROOM_SETTINGS, { timers: payload });
    if (!res?.ok) setMsg(res?.error?.message || "Could not save timers.");
    else setMsg("Timer settings updated.");
    setBusy("");
  }
  async function start() {
    initAudio();
    setBusy("start"); setMsg("");
    const res = await api(CLIENT_EVENTS.GAME_START, {});
    if (!res?.ok) setMsg(res?.error?.message || "Could not start game.");
    setBusy("");
  }
  async function kick(playerId, name) {
    setBusy(`kick:${playerId}`); setMsg("");
    const res = await api(CLIENT_EVENTS.HOST_KICK, { playerId });
    if (!res?.ok) setMsg(res?.error?.message || `Could not kick ${name}.`);
    setBusy("");
  }
  async function copyCode() {
    try { await navigator.clipboard.writeText(view.code); setMsg("Room code copied."); }
    catch { setMsg(`Room code: ${view.code}`); }
  }
  async function copyLink() {
    try { await navigator.clipboard.writeText(joinUrl); setMsg("Invite link copied."); }
    catch { setMsg(joinUrl); }
  }
  function updateNarration(patch) {
    setNarrationState(setNarrationSettings(patch));
  }
  function toggleNarration() {
    if (!narration.enabled) initAudio();
    updateNarration({ enabled: !narration.enabled });
  }
  function testNarration() {
    initAudio();
    if (!narration.enabled) updateNarration({ enabled: true });
    playNarrationCue("dawn");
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

  function beginRename(p) {
    setEditingNameId(p.id);
    setEditingNameValue(p.name || "");
    setMsg("");
  }

  async function saveRename(playerId) {
    const name = editingNameValue.trim();
    if (!name) { setMsg("Name cannot be empty."); return; }
    setBusy(`rename:${playerId}`); setMsg("");
    const res = await api("dev:renamePlayer", { playerId, name });
    if (!res?.ok) setMsg(res?.error?.message || "Could not rename player.");
    else setEditingNameId(null);
    setBusy("");
  }

  return (
    <div className="grid flex-1 gap-6 lg:grid-cols-[1fr_0.9fr]">
      <Card className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-indigo-300">Lobby</p>
            <h2 className="mt-2 text-3xl font-black text-white">Room {view.code}</h2>
            <p className="mt-2 text-sm text-slate-400">Share this code or scan the QR code to join.</p>
          </div>
          <Button variant="secondary" onClick={copyCode} className="min-h-[44px]">Copy code</Button>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <Stat label="Players" value={`${players.length} / ${maxPlayers}`} />
          <Stat label="Edition" value={view.edition === "grandma" ? "Grandma" : "Simple"} />
          <Stat label="Status" value={canStart ? "Ready to start" : `Need ${minPlayers} players`} />
        </div>

        <div className="mt-6 flex flex-col items-center gap-4 rounded-2xl border border-slate-800 bg-slate-950/40 p-4 sm:flex-row">
          <QrCode value={joinUrl} size={140} className="shrink-0" />
          <div className="min-w-0 flex-1 text-center sm:text-left">
            <div className="text-sm font-semibold text-slate-200">QR join</div>
            <p className="mt-1 break-all text-xs text-slate-400">{joinUrl}</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
              <Button variant="secondary" onClick={copyLink} className="min-h-[40px] px-3 py-1.5 text-xs">
                Copy invite link
              </Button>
            </div>
          </div>
        </div>

        {isCreator ? (
          <div className="mt-6 space-y-4 rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-200">Room settings</div>
              <div className="flex items-center gap-2">
                <Button variant="ghost" onClick={toggleNarration} className="min-h-[36px] px-2.5 py-1 text-xs">
                  {narration.enabled ? "🔊 Narration on" : "🔇 Muted"}
                </Button>
                <Button variant="secondary" onClick={testNarration} className="min-h-[36px] px-2.5 py-1 text-xs">
                  Test voice
                </Button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Narration on this device
              </div>
              <p className="mt-1 text-xs text-slate-500">
                The room creator's device plays the voice. Recorded clips are used when available; otherwise this device's text-to-speech speaks.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
                    <span>Volume</span>
                    <span>{Math.round(narration.volume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={narration.volume}
                    onChange={(e) => updateNarration({ volume: Number(e.target.value) })}
                    className="w-full accent-indigo-400"
                    aria-label="Narration volume"
                  />
                </label>
                <label className="block">
                  <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
                    <span>Speaking rate</span>
                    <span>{narration.rate.toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="1.5"
                    step="0.05"
                    value={narration.rate}
                    onChange={(e) => updateNarration({ rate: Number(e.target.value) })}
                    className="w-full accent-indigo-400"
                    aria-label="Narration speaking rate"
                  />
                </label>
              </div>
              <Select
                label="Voice"
                value={narration.voiceName}
                onChange={(e) => updateNarration({ voiceName: e.target.value })}
                className="mt-3"
              >
                <option value="">Device default</option>
                {voices.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </Select>
            </div>

            <Select label="Edition" value={view.edition} onChange={(e) => updateEdition(e.target.value)} disabled={busy === "settings"}>
              <option value="simple">Simple</option>
              <option value="grandma">Grandma</option>
            </Select>

            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Phase timers (seconds)</div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Input
                  label="Mafia"
                  type="number"
                  min={5}
                  max={600}
                  value={timers.mafiaSecs}
                  onChange={(e) => setTimers((t) => ({ ...t, mafiaSecs: e.target.value }))}
                />
                <Input
                  label="Doctor"
                  type="number"
                  min={5}
                  max={600}
                  value={timers.doctorSecs}
                  onChange={(e) => setTimers((t) => ({ ...t, doctorSecs: e.target.value }))}
                />
                <Input
                  label="Discussion"
                  type="number"
                  min={5}
                  max={600}
                  value={timers.discussionSecs}
                  onChange={(e) => setTimers((t) => ({ ...t, discussionSecs: e.target.value }))}
                />
                <Input
                  label="Vote"
                  type="number"
                  min={5}
                  max={600}
                  value={timers.voteSecs}
                  onChange={(e) => setTimers((t) => ({ ...t, voteSecs: e.target.value }))}
                />
              </div>
              <Button variant="secondary" onClick={saveTimers} disabled={busy !== ""} className="mt-3 min-h-[40px] px-3 py-1.5 text-xs">
                {busy === "timers" ? "Saving..." : "Save timers"}
              </Button>
            </div>

            <Button className="w-full" onClick={start} disabled={!canStart || busy === "start"}>
              {busy === "start" ? "Starting..." : "Start game"}
            </Button>
            {!canStart && <p className="text-sm text-slate-400">You need at least {minPlayers} players to start (max {maxPlayers}).</p>}
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            <Banner tone="info">Waiting for the room creator to start the game.</Banner>
            <div className="grid grid-cols-2 gap-2 text-xs text-slate-400 sm:grid-cols-4">
              <Stat label="Mafia" value={`${settings.mafiaSecs ?? 45}s`} />
              <Stat label="Doctor" value={`${settings.doctorSecs ?? 30}s`} />
              <Stat label="Discussion" value={`${settings.discussionSecs ?? 120}s`} />
              <Stat label="Vote" value={`${settings.voteSecs ?? 45}s`} />
            </div>
          </div>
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
        <StandingsCard standings={view.standings} title="Series so far" compact />

        <RulesCard edition={view.edition} playerCount={players.length} />

        <Card className="p-6 sm:p-8">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-bold text-white">Players</h3>
            <Badge tone="indigo">{players.length} joined</Badge>
          </div>
          <ul className="mt-4 space-y-2">
            {players.map((p) => (
              <li key={p.id} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 text-sm font-bold text-slate-200">
                    {p.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    {isCreator && meta.devMode && editingNameId === p.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          className="w-full max-w-[180px] rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-100"
                          value={editingNameValue}
                          onChange={(e) => setEditingNameValue(e.target.value)}
                          maxLength={24}
                        />
                        <Button variant="secondary" className="min-h-[32px] px-2 py-1 text-xs" onClick={() => saveRename(p.id)} disabled={busy !== ""}>Save</Button>
                        <Button variant="ghost" className="min-h-[32px] px-2 py-1 text-xs" onClick={() => setEditingNameId(null)} disabled={busy !== ""}>Cancel</Button>
                      </div>
                    ) : (
                      <div className="font-medium text-slate-100">
                        <span className="truncate">{p.name}</span>
                        {p.id === meId && <span className="text-slate-400"> (you)</span>}
                        {p.isBot && <span className="text-amber-400"> (bot)</span>}
                      </div>
                    )}
                    <div className="text-xs text-slate-500">{p.connected ? "Connected" : "Disconnected"}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {p.id === view.creatorId && <Badge tone="amber">Creator</Badge>}
                  {isCreator && meta.devMode && editingNameId !== p.id && (
                    <Button
                      variant="ghost"
                      className="min-h-[36px] px-2.5 py-1 text-xs"
                      onClick={() => beginRename(p)}
                      disabled={busy !== ""}
                    >
                      Rename
                    </Button>
                  )}
                  {isCreator && p.id !== meId && (
                    <Button
                      variant="ghost"
                      className="min-h-[36px] px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-950/40"
                      onClick={() => kick(p.id, p.name)}
                      disabled={busy !== ""}
                    >
                      Kick
                    </Button>
                  )}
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
