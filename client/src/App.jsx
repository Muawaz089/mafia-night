import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createSocket, emitAck } from "./socket.js";
import { loadSession, saveSession, clearSession } from "./lib/session.js";
import { isViewHost } from "./lib/host.js";
import { PHASES, CLIENT_EVENTS, SERVER_EVENTS } from "../../shared/events.js";
import { initAudio, isPublicNarrationCue, playNarrationCue, setNarrationEnabled, stopNarration, syncNarration } from "./audio/narrator.js";
import { Banner, Button, Card } from "./components/ui.jsx";
import DeathScreen from "./components/DeathScreen.jsx";
import Snowfall from "./components/Snowfall.jsx";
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

const SNOWFALL_KEY = "mafia-night.snowfall";

function loadSnowfallEnabled() {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(SNOWFALL_KEY) !== "off";
  } catch {
    return true;
  }
}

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
  const viewRef = useRef(null);
  const publicVoiceRef = useRef(false);
  const [connected, setConnected] = useState(false);
  const [joining, setJoining] = useState(false);
  const [session, setSession] = useState(() => loadSession());
  const [restoring, setRestoring] = useState(() => {
    const saved = loadSession();
    return Boolean(saved?.code && saved?.playerId && saved?.rejoinToken);
  });
  const [view, setView] = useState(null);
  const [displayCode] = useState(initialDisplayCode);
  const [displayView, setDisplayView] = useState(null);
  const [displayError, setDisplayError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [rulesOpen, setRulesOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(() => !hasSeenTutorial());
  const [deathOpen, setDeathOpen] = useState(false);
  const lastAliveRef = useRef(null);
  const deathOpenRef = useRef(false);

  const wakeLockActive =
    !!displayCode ||
    (!!view && view.phase !== PHASES.LOBBY && view.phase !== PHASES.GAME_OVER);
  useWakeLock(wakeLockActive);

  const [publicVoice, setPublicVoice] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState("");
  const [snowfallOn, setSnowfallOn] = useState(loadSnowfallEnabled);

  function toggleSnowfall() {
    setSnowfallOn((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SNOWFALL_KEY, next ? "on" : "off");
      } catch {}
      return next;
    });
  }

  const updateView = useCallback((next) => {
    const previous = viewRef.current;
    const wasAlive = previous?.me ? !!previous.me.alive : null;
    const isAlive = next?.me ? !!next.me.alive : null;
    if (wasAlive === true && isAlive === false) deathOpenRef.current = true;
    // While the death screen is up it owns the audio until it finishes.
    if (!deathOpenRef.current) syncNarration(previous, next);
    // Narrator events arrive immediately after state updates, before React renders.
    viewRef.current = next;
    setView(next);
  }, []);
  const dismissDeathScreen = useCallback(() => {
    deathOpenRef.current = false;
    stopNarration();
    setDeathOpen(false);
  }, []);

  useEffect(() => {
    const alive = view?.me ? !!view.me.alive : null;
    if (lastAliveRef.current === true && alive === false) {
      deathOpenRef.current = true;
      setDeathOpen(true);
    } else if (alive === null || view?.phase === PHASES.LOBBY) {
      if (deathOpenRef.current) {
        deathOpenRef.current = false;
        stopNarration();
      }
      setDeathOpen(false);
    }
    lastAliveRef.current = alive;
  }, [view]);

  const socket = useMemo(() => createSocket(), []);

  useEffect(() => {
    let disposed = false;
    let rejoinTimer = null;
    let connectionVersion = 0;

    function clearRejoinTimer() {
      if (rejoinTimer) {
        clearTimeout(rejoinTimer);
        rejoinTimer = null;
      }
    }

    function rejoin(sess) {
      if (disposed || !socket.connected || loadSession() !== sess) return;
      const version = connectionVersion;
      emitAck(socket, CLIENT_EVENTS.ROOM_REJOIN, {
        code: sess.code,
        playerId: sess.playerId,
        rejoinToken: sess.rejoinToken,
      }).then((res) => {
        if (disposed || version !== connectionVersion || loadSession() !== sess) return;
        if (res?.ok) {
          const next = { code: res.code, playerId: res.playerId, rejoinToken: res.rejoinToken, name: sess.name };
          setSession(next);
          saveSession(next);
          if (res.view) updateView(res.view);
          setRestoring(false);
          setError("");
          stripCodeFromUrl();
          return;
        }
        if (res?.error?.code !== "ROOM_NOT_FOUND" && res?.error?.code !== "INVALID_REJOIN") {
          if (socket.connected) {
            setError("Trouble restoring your game session. Retrying...");
            rejoinTimer = setTimeout(() => {
              rejoinTimer = null;
              rejoin(sess);
            }, 1200);
          }
          return;
        }
        clearSession();
        setSession(null);
        updateView(null);
        setRestoring(false);
        setError("");
        setNotice("Previous session expired. Create or join a room.");
      });
    }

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
      const urlCode = codeFromUrl();
      clearRejoinTimer();
      if (sess?.code && urlCode && urlCode !== sess.code) {
        // An invite link for a different room wins over an old saved session.
        // Leave the old room properly so it does not keep a ghost player.
        emitAck(socket, CLIENT_EVENTS.ROOM_LEAVE, {}).catch?.(() => {});
        clearSession();
        setSession(null);
        updateView(null);
        setRestoring(false);
        setNotice(`Join room ${urlCode} to continue.`);
        return;
      }
      if (sess?.code && sess?.playerId && sess?.rejoinToken) {
        setRestoring(true);
        rejoin(sess);
      } else {
        setRestoring(false);
      }
    }
    function onDisconnect() {
      connectionVersion += 1;
      clearRejoinTimer();
      stopNarration();
      setConnected(false);
    }
    function onConnectError(err) {
      setConnected(false);
      setError(err?.message ? `Could not connect: ${err.message}` : "Could not reach the game server. Check that you are on the same network.");
    }
    function onStateUpdate(nextView) {
      if (displayCode) {
        setDisplayView(nextView);
        setDisplayError("");
        return;
      }
      const sess = loadSession();
      if (!sess || nextView?.code !== sess.code || nextView?.me?.id !== sess.playerId) return;
      updateView(nextView);
      setRestoring(false);
      setError("");
    }
    function onServerError(err) {
      if (displayCode) {
        setDisplayError(err?.message || "Server error.");
        return;
      }
      setError(err?.message || "Server error.");
    }
    function onRoomKicked(payload) {
      clearSession();
      setSession(null);
      updateView(null);
      setRestoring(false);
      setError("");
      setNotice(payload?.message || "You were removed from the room.");
    }
    function onNarratorCue(payload) {
      if (displayCode) return;
      const sess = loadSession();
      const current = viewRef.current;
      const isHost = current?.creatorId === sess?.playerId;
      const cueMatches =
        payload?.cue && current && sess?.code === current.code && !current.paused &&
        current.phase === payload.phase && current.round === payload.round;
      if (deathOpenRef.current) {
        // The dead player's device stays silent, but still releases the host
        // narration gate so the rest of the table is not held up.
        if (isHost && cueMatches && payload.gatesPhase) {
          socket.emit(CLIENT_EVENTS.NARRATOR_DONE, {
            cue: payload.cue,
            phase: payload.phase,
            round: payload.round,
          });
        }
        return;
      }
      const publicCue = publicVoiceRef.current && isPublicNarrationCue(payload?.cue);
      if (cueMatches && (isHost || publicCue)) {
        playNarrationCue(payload.cue, {
          text: payload.text,
          fallbackCue: payload.fallbackCue,
          preferText: !!payload.preferText,
        }).then((result) => {
          if (result === "unavailable" && publicVoiceRef.current && !isHost) {
            setVoiceStatus("Voice could not play. Tap Public voice to turn it off and back on.");
          }
          if (isHost && result !== "stopped" && payload.gatesPhase) {
            socket.emit(CLIENT_EVENTS.NARRATOR_DONE, { cue: payload.cue, phase: payload.phase, round: payload.round });
          }
        });
      }
    }

    socket.on("connect", onConnect);
    socket.on("connect_error", onConnectError);
    socket.on("disconnect", onDisconnect);
    socket.on(SERVER_EVENTS.STATE_UPDATE, onStateUpdate);
    socket.on(SERVER_EVENTS.ERROR, onServerError);
    socket.on(SERVER_EVENTS.ROOM_KICKED, onRoomKicked);
    socket.on(SERVER_EVENTS.NARRATOR_CUE, onNarratorCue);
    socket.connect();

    return () => {
      disposed = true;
      clearRejoinTimer();
      socket.off("connect", onConnect);
      socket.off("connect_error", onConnectError);
      socket.off("disconnect", onDisconnect);
      socket.off(SERVER_EVENTS.STATE_UPDATE, onStateUpdate);
      socket.off(SERVER_EVENTS.ERROR, onServerError);
      socket.off(SERVER_EVENTS.ROOM_KICKED, onRoomKicked);
      socket.off(SERVER_EVENTS.NARRATOR_CUE, onNarratorCue);
      socket.disconnect();
      stopNarration();
    };
  }, [socket, updateView, displayCode]);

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
      setRestoring(false);
      saveSession(sess);
      if (res.view) updateView(res.view);
      stripCodeFromUrl();
    } finally {
      setJoining(false);
    }
  }

  async function handleJoin({ name, code, profile }) {
    initAudio();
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
      setRestoring(false);
      saveSession(sess);
      if (res.view) updateView(res.view);
      stripCodeFromUrl();
    } finally {
      setJoining(false);
    }
  }

  function handleLeave() {
    stopNarration();
    publicVoiceRef.current = false;
    setPublicVoice(false);
    setVoiceStatus("");
    // Tell the server first so a lobby seat/name is released immediately.
    emitAck(socket, CLIENT_EVENTS.ROOM_LEAVE, {}).catch?.(() => {});
    clearSession();
    setSession(null);
    setRestoring(false);
    updateView(null);
    setError("");
    setNotice("Left the room on this device.");
  }

  async function togglePublicVoice() {
    const enabled = !publicVoiceRef.current;
    publicVoiceRef.current = enabled;
    setPublicVoice(enabled);
    setVoiceStatus("");
    if (!enabled) {
      stopNarration();
      return;
    }

    setNarrationEnabled(true);
    const unlock = initAudio();
    if (view?.phase === PHASES.LOBBY) {
      const result = await playNarrationCue("dawn");
      if (publicVoiceRef.current && result !== "stopped") {
        setVoiceStatus(result === "unavailable" ? "The test cue was blocked. Check media volume and try again." : "Test cue played. This device will hear public announcements.");
      }
    } else {
      const ready = await unlock;
      if (publicVoiceRef.current) {
        setVoiceStatus(ready ? "This device will hear the next public announcement." : "Playback has not started. Tap Public voice to try again.");
      }
    }
  }

  const screen = pickScreen(view, restoring);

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
    <div className="game-shell min-h-screen text-bone" data-screen={screen.toLowerCase()}>
      {snowfallOn && <Snowfall />}
      <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-4 py-4 sm:px-6 lg:px-8">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="relative">
              <div className="game-monogram" aria-hidden="true">
                M
              </div>
              <svg className="logo-hat" viewBox="0 0 64 44" aria-hidden="true" focusable="false">
                <defs>
                  <linearGradient id="hat-red" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#e04a5e" />
                    <stop offset="1" stopColor="#a82334" />
                  </linearGradient>
                </defs>
                <path d="M8 36 C6 18 22 4 40 6 C52 7 60 16 54 24 C50 29 44 33 40 36 Z" fill="url(#hat-red)" />
                <rect x="3" y="31" width="41" height="12" rx="6" fill="#ffffff" />
                <circle cx="56" cy="20" r="8" fill="#ffffff" />
              </svg>
            </div>
            <div>
              <div className="game-wordmark">Mafia Night</div>
              <div className="text-xs text-bone-muted">
                {connected ? "Connected" : "Reconnecting..."}
                {session?.code ? ` · Room ${session.code}` : ""}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {view?.me?.name && (
              <span className="text-xs text-bone-muted">
                Playing as <span className="font-semibold text-bone">{view.me.name}</span>
              </span>
            )}
            {view?.me && !isViewHost(view, view.me.id) && (
              <Button variant="ghost" size="sm" onClick={togglePublicVoice}
                aria-pressed={publicVoice} title="Play public announcements on this device">
                {publicVoice ? "Public voice on" : "Enable public voice"}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={toggleSnowfall}
              aria-pressed={snowfallOn} aria-label="Toggle snowfall" title="Turn the falling snow on or off"
              className={snowfallOn ? undefined : "opacity-50"}>
              ❄️
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setTutorialOpen(true)}>
              How to play
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setRulesOpen(true)}>
              Rules
            </Button>
            {session && (
              <Button variant="ghost" size="sm" onClick={handleLeave}>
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
        {voiceStatus && view?.me && !isViewHost(view, view.me.id) && <Banner tone="info" className="mb-4">{voiceStatus}</Banner>}
        {!connected && <Banner tone="warn" className="mb-4">Connection lost. Trying to reconnect...</Banner>}
        {view?.paused && <Banner tone="warn" className="mb-4">Game paused by host. Timers and actions are frozen.</Banner>}
        <HostControls view={view} api={api} />

        <main key={screen} className="game-stage flex flex-1 flex-col">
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
                <div className="text-lg font-semibold text-bone">Rejoining room...</div>
                <p className="mt-2 text-sm text-bone-muted">Restoring your game session.</p>
              </Card>
            </div>
          )}
        </main>

        <footer className="mt-6 pb-2 text-center text-xs text-bone-muted">
          Keep this tab open. If you refresh, you will rejoin automatically.
        </footer>
      </div>

      <RulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)} view={view} />
      <TutorialDialog open={tutorialOpen} onClose={() => setTutorialOpen(false)} />
      {deathOpen && <DeathScreen onDone={dismissDeathScreen} />}
    </div>
  );
}

function codeFromUrl() {
  if (typeof window === "undefined") return "";
  try {
    return (new URLSearchParams(window.location.search).get("code") || "").trim().toUpperCase();
  } catch {
    return "";
  }
}

function stripCodeFromUrl() {
  if (typeof window === "undefined" || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("code")) return;
    url.searchParams.delete("code");
    window.history.replaceState(null, "", url.toString());
  } catch {}
}

function pickScreen(view, restoring) {
  if (!view) return restoring ? "LOADING" : "HOME";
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

  if (phase === PHASES.DAWN) return "DAWN";
  if (phase === PHASES.DISCUSSION) return me?.alive ? "DISCUSSION" : "SPECTATOR";
  if (phase === PHASES.VOTE) return me?.alive ? "VOTE" : "SPECTATOR";
  if (phase === PHASES.VOTE_RESULT) return "VOTE_RESULT";
  if (phase === PHASES.GAME_OVER) return "GAME_OVER";
  return "HOME";
}
