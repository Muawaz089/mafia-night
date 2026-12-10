import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createSocket, emitAck } from "./socket.js";
import { loadSession, saveSession, clearSession } from "./lib/session.js";
import { PHASES, CLIENT_EVENTS, SERVER_EVENTS } from "../../shared/events.js";
import { initAudio, playNarrationCue, stopNarration } from "./audio/narrator.js";
import { Banner, Button, Card } from "./components/ui.jsx";
import { HostControls } from "./components/HostControls.jsx";
import { NarratorWait } from "./components/Timer.jsx";
import { RulesDialog, WinConditionsBar } from "./components/GameRules.jsx";
import TutorialDialog, { hasSeenTutorial } from "./components/Tutorial.jsx";
import useWakeLock from "./hooks/useWakeLock.js";
import HomeScreen from "./screens/HomeScreen.jsx";
import DisplayScreen from "./screens/DisplayScreen.jsx";
import LobbyScreen from "./screens/LobbyScreen.jsx";
import RoleRevealScreen from "./screens/RoleRevealScreen.jsx";
import NightMafiaScreen from "./screens/NightMafiaScreen.jsx";
import NightDoctorScreen from "./screens/NightDoctorScreen.jsx";
import NightSleepingScreen from "./screens/NightSleepingScreen.jsx";
import DawnScreen from "./screens/DawnScreen.jsx";
import DiscussionScreen from "./screens/DiscussionScreen.jsx";
import VoteScreen from "./screens/VoteScreen.jsx";
import VoteResultScreen from "./screens/VoteResultScreen.jsx";
import GameOverScreen from "./screens/GameOverScreen.jsx";
import SpectatorScreen from "./screens/SpectatorScreen.jsx";

function initialDisplayCode() {
  if (typeof window === "undefined") return "";
  try {
    return (new URLSearchParams(window.location.search).get("display") || "")
      .trim()
      .toUpperCase()
      .slice(0, 8);
  } catch {
    return "";
  }
}

export default function App() {
  const socketRef = useRef(null);
  const viewRef = useRef(null);
  const [connected, setConnected] = useState(false);
  const [joining, setJoining] = useState(false);
  const [session, setSession] = useState(() => loadSession());
  const [view, setView] = useState(null);
  const [displayCode] = useState(initialDisplayCode);
  const [displayView, setDisplayView] = useState(null);
  const [displayError, setDisplayError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [rulesOpen, setRulesOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(() => !hasSeenTutorial());

  viewRef.current = view;

  const wakeLockActive =
    !!displayCode ||
    (!!view && view.phase !== PHASES.LOBBY && view.phase !== PHASES.GAME_OVER);
  useWakeLock(wakeLockActive);

  const socket = useMemo(() => {
    const s = createSocket();
    socketRef.current = s;
    return s;
  }, []);

  useEffect(() => {
    function onConnect() {
      setConnected(true);
      setError("");
      if (displayCode) {
        socket.emit(CLIENT_EVENTS.ROOM_WATCH, { code: displayCode }, (res) => {
          if (res?.ok) {
            setDisplayError("");
            if (res.view) setDisplayView(res.view);
          } else {
            setDisplayError(res?.error?.message || "Could not open the display for that room.");
          }
        });
        return;
      }
      const sess = loadSession();
      if (sess?.code && sess?.playerId && sess?.rejoinToken) {
        socket.emit(
          CLIENT_EVENTS.ROOM_REJOIN,
          { code: sess.code, playerId: sess.playerId, rejoinToken: sess.rejoinToken },
          (res) => {
            if (res?.ok) {
              const next = { code: res.code, playerId: res.playerId, rejoinToken: res.rejoinToken, name: sess.name };
              setSession(next);
              saveSession(next);
              if (res.view) setView(res.view);
            } else {
              clearSession();
              setSession(null);
              setView(null);
              setNotice("Previous session expired. Create or join a room.");
            }
          }
        );
      }
    }
    function onDisconnect() {
      setConnected(false);
    }
    function onStateUpdate(nextView) {
      if (displayCode) {
        setDisplayView(nextView);
        setDisplayError("");
        return;
      }
      setView(nextView);
      setError("");
      if (nextView?.phase === PHASES.LOBBY || nextView?.phase === PHASES.GAME_OVER) {
        stopNarration();
      }
    }
    function onServerError(err) {
      if (displayCode) {
        setDisplayError(err?.message || "Server error.");
        return;
      }
      setError(err?.message || "Server error.");
    }
    function onRoomKicked(payload) {
      stopNarration();
      clearSession();
      setSession(null);
      setView(null);
      setError("");
      setNotice(payload?.message || "You were removed from the room.");
    }
    function onNarratorCue(payload) {
      if (displayCode) return;
      const sess = loadSession();
      // Only the creator's device plays (and acknowledges) narration to avoid
      // leaking who acts. The ack unlocks actions for everyone exactly when
      // the voice for this cue finishes.
      if (payload?.cue && sess?.playerId && viewRef.current?.creatorId === sess.playerId) {
        playNarrationCue(payload.cue).then(() => {
          socket.emit(CLIENT_EVENTS.NARRATOR_DONE, { cue: payload.cue, phase: payload.phase });
        });
      }
    }

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on(SERVER_EVENTS.STATE_UPDATE, onStateUpdate);
    socket.on(SERVER_EVENTS.ERROR, onServerError);
    socket.on(SERVER_EVENTS.ROOM_KICKED, onRoomKicked);
    socket.on(SERVER_EVENTS.NARRATOR_CUE, onNarratorCue);
    socket.connect();

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off(SERVER_EVENTS.STATE_UPDATE, onStateUpdate);
      socket.off(SERVER_EVENTS.ERROR, onServerError);
      socket.off(SERVER_EVENTS.ROOM_KICKED, onRoomKicked);
      socket.off(SERVER_EVENTS.NARRATOR_CUE, onNarratorCue);
      socket.disconnect();
    };
  }, [socket, displayCode]);

  const api = useCallback((event, payload) => emitAck(socket, event, payload), [socket]);

  async function handleCreate({ name, edition, profile }) {
    initAudio();
    setJoining(true);
    setError("");
    setNotice("");
    try {
      const res = await api(CLIENT_EVENTS.ROOM_CREATE, { name, edition, profile });
      if (!res?.ok) {
        setError(res?.error?.message || "Could not create room.");
        return;
      }
      const sess = { code: res.code, playerId: res.playerId, rejoinToken: res.rejoinToken, name };
      setSession(sess);
      saveSession(sess);
      if (res.view) setView(res.view);
    } finally {
      setJoining(false);
    }
  }

  async function handleJoin({ name, code, profile }) {
    setJoining(true);
    setError("");
    setNotice("");
    try {
      const res = await api(CLIENT_EVENTS.ROOM_JOIN, { name, code: code.trim().toUpperCase(), profile });
      if (!res?.ok) {
        setError(res?.error?.message || "Could not join room.");
        return;
      }
      const sess = { code: res.code, playerId: res.playerId, rejoinToken: res.rejoinToken, name };
      setSession(sess);
      saveSession(sess);
      if (res.view) setView(res.view);
    } finally {
      setJoining(false);
    }
  }

  function handleLeave() {
    stopNarration();
    clearSession();
    setSession(null);
    setView(null);
    setError("");
    setNotice("Left the room on this device.");
  }

  const screen = pickScreen(view, session);

  if (displayCode) {
    return (
      <DisplayScreen
        view={displayView}
        code={displayCode}
        connected={connected}
        error={displayError}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-4 py-4 sm:px-6 lg:px-8">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/20 text-lg font-black text-indigo-300 ring-1 ring-indigo-500/30">
              M
            </div>
            <div>
              <div className="text-sm font-bold tracking-wide text-slate-100">Mafia Night</div>
              <div className="text-xs text-slate-400">
                {connected ? "Connected" : "Reconnecting..."}
                {session?.code ? ` · Room ${session.code}` : ""}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {view?.me?.name && (
              <span className="text-xs text-slate-400">
                Playing as <span className="font-semibold text-slate-200">{view.me.name}</span>
              </span>
            )}
            <Button variant="ghost" className="min-h-[40px] px-3 py-2 text-sm" onClick={() => setTutorialOpen(true)}>
              How to play
            </Button>
            <Button variant="secondary" className="min-h-[40px] px-3 py-2 text-sm" onClick={() => setRulesOpen(true)}>
              Rules
            </Button>
            {session && (
              <Button variant="ghost" className="min-h-[40px] px-3 py-2 text-sm" onClick={handleLeave}>
                Leave
              </Button>
            )}
          </div>
        </header>

        <WinConditionsBar onOpenRules={() => setRulesOpen(true)} className="mb-4" />
        {view?.narrationEndsAt && (
          <div className="mb-4">
            <NarratorWait view={view} />
          </div>
        )}

        {error && <Banner tone="error" className="mb-4">{error}</Banner>}
        {notice && !error && <Banner tone="info" className="mb-4">{notice}</Banner>}
        {!connected && <Banner tone="warn" className="mb-4">Connection lost. Trying to reconnect...</Banner>}
        {view?.paused && <Banner tone="warn" className="mb-4">Game paused by host. Timers and actions are frozen.</Banner>}
        <HostControls view={view} api={api} />

        <main className="flex flex-1 flex-col">
          {screen === "HOME" && <HomeScreen onCreate={handleCreate} onJoin={handleJoin} busy={joining} />}
          {screen === "LOBBY" && <LobbyScreen view={view} api={api} />}
          {screen === "ROLE_REVEAL" && <RoleRevealScreen view={view} api={api} />}
          {screen === "NIGHT_MAFIA" && <NightMafiaScreen view={view} api={api} />}
          {screen === "NIGHT_DOCTOR" && <NightDoctorScreen view={view} api={api} />}
          {screen === "NIGHT_SLEEPING" && <NightSleepingScreen view={view} />}
          {screen === "DAWN" && <DawnScreen view={view} api={api} />}
          {screen === "DISCUSSION" && <DiscussionScreen view={view} api={api} />}
          {screen === "VOTE" && <VoteScreen view={view} api={api} />}
          {screen === "VOTE_RESULT" && <VoteResultScreen view={view} api={api} />}
          {screen === "GAME_OVER" && <GameOverScreen view={view} api={api} />}
          {screen === "SPECTATOR" && <SpectatorScreen view={view} api={api} />}
          {screen === "LOADING" && (
            <div className="flex flex-1 items-center justify-center">
              <Card className="w-full max-w-md p-8 text-center">
                <div className="text-lg font-semibold text-slate-100">Rejoining room...</div>
                <p className="mt-2 text-sm text-slate-400">Restoring your game session.</p>
              </Card>
            </div>
          )}
        </main>

        <footer className="mt-6 pb-2 text-center text-xs text-slate-500">
          Keep this tab open. If you refresh, you will rejoin automatically.
        </footer>
      </div>

      <RulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)} view={view} />
      <TutorialDialog open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
    </div>
  );
}

function pickScreen(view, session) {
  if (!view) return session ? "LOADING" : "HOME";
  const phase = view.phase;
  const me = view.me;

  if (phase === PHASES.LOBBY) return "LOBBY";
  if (phase === PHASES.ROLE_REVEAL) return "ROLE_REVEAL";

  const nightPhase = phase === PHASES.NIGHT_MAFIA || phase === PHASES.NIGHT_DOCTOR;
  if (nightPhase) {
    if (me && !me.alive) return "SPECTATOR";
    if (view.night?.canAct && me?.alive) {
      if (phase === PHASES.NIGHT_MAFIA) return "NIGHT_MAFIA";
      if (phase === PHASES.NIGHT_DOCTOR) return "NIGHT_DOCTOR";
    }
    return "NIGHT_SLEEPING";
  }

  if (phase === PHASES.DAWN) return me?.alive ? "DAWN" : "SPECTATOR";
  if (phase === PHASES.DISCUSSION) return me?.alive ? "DISCUSSION" : "SPECTATOR";
  if (phase === PHASES.VOTE) return me?.alive ? "VOTE" : "SPECTATOR";
  if (phase === PHASES.VOTE_RESULT) return me?.alive ? "VOTE_RESULT" : "SPECTATOR";
  if (phase === PHASES.GAME_OVER) return "GAME_OVER";
  return "HOME";
}
