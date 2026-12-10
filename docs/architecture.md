# Mafia Night — Architecture Document

Version 0.1 · Prepared for ZeroN · 5 December 2026

## 1. Overview

Mafia Night is a real-time multiplayer web app. Phones connect to one Node.js server over
WebSockets. The server owns the game; phones only display what the server sends them
and submit that player's actions. This document covers the technology choices, structure,
data model, protocol and build plan. The rules themselves are defined in the
Requirements Document.

### Design principles

1. Server-authoritative. All rules run on the server. Clients are display and input only.
2. Pure game engine. The rules live in a module with no networking, timers or UI. It takes
   the current state and an action, and returns the new state and events. That makes
   every rule testable.
3. Hidden information is never sent. Each player receives a personalised view of the
   game, so there is nothing secret to find in the browser.
4. Roles are data. Adding a role means adding a definition, not rewriting the game.
5. Simple first. One process, in-memory state, no database.

## 2. Technology decisions

| Layer | Choice | Alternatives considered | Why |
|---|---|---|---|
| Server | Node.js + Express | Python FastAPI, Go | One language on server and client, huge documentation, engine code can be shared |
| Real-time | Socket.IO | Raw WebSocket, Colyseus, Firebase or Supabase Realtime | Rooms, automatic reconnection and acknowledgements are built in. Colyseus is a full game framework but more to learn. Firebase-style setups put logic on clients, which cannot keep roles secret |
| Front end | React + Vite + Tailwind CSS | Plain HTML and JS, Svelte, Unity or Godot | The screen is a function of the game phase, which React models well. Tailwind speeds up mobile layout. Game engines are overkill for a social card game |
| Language | JavaScript first, TypeScript optional | TypeScript from day one | Shared types for state and events catch bugs early, so adopt TypeScript once comfortable |
| State | In-memory Map of rooms + debounced JSON snapshot | Redis, SQLite | Games last minutes. The snapshot restores rooms after a restart without adding a dependency; add Redis for several servers |
| Narration | Pre-recorded clips, browser text-to-speech as fallback | Cloud text-to-speech | Clips sound better, work offline and can use Urdu or Punjabi voices. Browser voices vary by device |
| Testing | Vitest or Jest plus Socket.IO bot clients | Manual testing only | Bots play thousands of games to find crashes and measure balance |
| Hosting | Laptop on the local network first, cloud later | Cloud from the start | Free and fast. Cloud hosts such as Render, Railway or Fly.io can follow (check current free-tier terms) |
| Delivery | Installable PWA | Native apps | No app store, so classmates just open a link. A manifest and service worker allow "Add to Home Screen"; the Screen Wake Lock API keeps devices awake on most modern browsers |

## 3. System overview

```
  Phones (players)                 Shared device (optional)
  React client                     Public display + narration audio
        \                              /
         \    WebSocket (Socket.IO)   /
          v                          v
   +--------------------------------------+
   |  Node.js + Express                   |
   |   Socket.IO gateway (validates)      |
   |   Room manager (join, rejoin)         |
   |   Ready gate + bot controller        |
   |   Timer service                      |
   |   Game engine (pure rules)           |
   |   View projector (per-player state)  |
   +--------------------------------------+
        In-memory rooms + JSON snapshot
        (Redis later, if needed)
```

The shared device is optional. It is a laptop or TV showing public events and playing the
narration. Without it, the room creator's phone plays the narration.

## 4. Project structure

```
mafia-night/
  server/
    index.js            Express and Socket.IO setup
    rooms.js            Room registry, join, rejoin, ready gate, bots, cleanup
    persistence.js      Debounced atomic JSON room snapshot
    timers.js           Server-side phase timers
    views.js            Per-player and public-display state projection
    engine/
      game.js           Phase state machine (pure)
      roles.js          Role definitions (data)
      setup.js          Role distribution by player count
      resolveNight.js   Night resolution pipeline
      winCheck.js       Win conditions
  client/
    src/screens/        One component per phase, plus DisplayScreen
    src/audio/          Narration clips and player
    src/socket.js       Connection and rejoin logic
    public/             PWA manifest, service worker, icons
  shared/
    events.js           Event names and payload shapes
  tests/
    engine/             Rule and edge-case tests
    sim/                Bot simulations
```

## 5. Game state machine

GAME_OVER can be reached from DAWN or VOTE_RESULT, whenever a win condition is
met.

| Phase | What happens | Moves on when |
|---|---|---|
| LOBBY | Players join and ready up; creator sets edition, timers, bots and display link | Every human is ready and the creator starts with 6 to 15 players |
| ROLE_REVEAL | Roles dealt; each phone shows only its own role | Everyone confirmed or timeout |
| NIGHT_MAFIA | Mafia select targets and press Kill | All locked or timer ends |
| NIGHT_DOCTOR | Doctor selects a save (skipped if the Doctor is dead) | Locked or timer ends |
| DAWN | Resolve the night, announce results, win check | Announcements shown |
| DISCUSSION | Face-to-face talk plus living-player day chat, with a timer | Timer ends or creator skips |
| VOTE | Secret votes from living players; day chat stays open | Everyone voted or timer ends |
| VOTE_RESULT | Brief suspense, then totals, elimination, win check | Results shown, then back to NIGHT_MAFIA |
| GAME_OVER | Winner, all roles, night log | Creator restarts or closes the room |

## 6. Data model

```
Game = {
  code, edition,                 // edition: 'simple' | 'grandma'
  phase, round, phaseEndsAt,
  players: [Player],
  night: { kills: [Kill], save: Save | null },
  votes: { [voterId]: targetId | null },
  log: [Event],
  settings: { mafiaSecs, doctorSecs, discussionSecs, voteSecs,
              revealOnElimination, botSpeed }
}
Player = { id, name, roleId, alive, connected, isBot, ready, rejoinToken,
           avatar, color }
Kill   = { mafiaId, targetId | null, locked }
Save   = { doctorId, targetId }
Room = {
  game,
  chat: [ChatMessage],
  standings: { games, townWins, mafiaWins, players: { [id]: Standing } }
}
ChatMessage = { id, at, channel, fromId, fromName, avatar, color, text }
              // channel is assigned by the server: 'public' | 'spectator'
Standing    = { id, name, games, wins, survived }
RoleDef = {
  id,                            // 'mafia' | 'doctor' | 'civilian' |
                                 // 'grandma'
  team,                          // 'mafia' | 'town'
  nightPhase,                    // 'NIGHT_MAFIA' | 'NIGHT_DOCTOR' | null
  count: (edition, n) => number of this role
}
Event = Eliminated | AttackedButSaved | MafiaRemoved | NobodyDied
      | VoteResult | GameOver
```

## 7. Night resolution and win check

```
resolveNight(game):
  events = []
  kills = game.night.kills.filter(k => k.targetId != null)
  // 1. Grandma trap
  for k in kills:
    if roleOf(k.targetId) == 'grandma':
      remove(k.mafiaId); events.push(MafiaRemoved(k.mafiaId))
      kills.remove(k)
  // 2. One attack per unique target
  targets = unique(kills.map(k => k.targetId))
  // 3. Doctor save (simultaneous: counts even if the Doctor is attacked)
  for t in targets:
    if game.night.save && game.night.save.targetId == t:
      events.push(AttackedButSaved(t))
    else:
      eliminate(t); events.push(Eliminated(t))
  if events.isEmpty(): events.push(NobodyDied)
  return events
checkWin(game):
  mafia  = alive players on the mafia team
  others = alive players not on the mafia team
  if mafia == 0:        return TOWN
  if mafia >= others:   return MAFIA
  return null
```

The vote step counts votes per target, ignores abstentions, eliminates the single highest,
and eliminates nobody on a tie. checkWin runs after resolveNight and after each vote.

## 8. Real-time protocol

### Client to server

| Event | Payload | Who | Valid when |
|---|---|---|---|
| room:create | name, profile | anyone | always |
| room:join | code, name, profile | anyone | LOBBY |
| room:rejoin | code, rejoinToken | returning player | any phase |
| room:watch | code | public display | any phase |
| room:ready | ready | living human player | LOBBY |
| room:settings | edition, timers, options | room creator | LOBBY |
| game:start | none | room creator | LOBBY, 6 to 15 players, all humans ready |
| host:add_bot, host:remove_bot, host:fill_bots | varies | room creator | LOBBY |
| profile:update | profile | any player | LOBBY |
| night:select | targetId | living Mafia | NIGHT_MAFIA, not locked |
| night:lock | none | living Mafia | NIGHT_MAFIA |
| night:save | targetId | living Doctor | NIGHT_DOCTOR |
| vote:cast | targetId or null | living player | VOTE |
| chat:send | text | living player | DISCUSSION or VOTE (public channel) |
| chat:send | text | eliminated player | any non-LOBBY phase (spectator channel) |
| narrator:done | cue, phase | room creator | narration active |
| host:pause, host:skip, host:kick | varies | room creator | as appropriate |

### Server to client

| Event | Purpose |
|---|---|
| state:update | The player's personalised view, or the public display view for watchers |
| narrator:cue | Which narration clip the creator's device should play |
| announce | Dawn or vote results to display |
| game:over | Winner, all roles, full log |
| error | Rejected action with a reason code |

### Who sees what (the view projector)

During night, every player who is not currently acting receives the same neutral payload,
so their screens are identical.

Every incoming action is checked for the correct phase, the sender's role, alive status, a
legal target and not already locked. Anything else is rejected.

| Information | Visible to |
|---|---|
| Names, alive or dead, phase, timer, announcements | Everyone |
| Roles of eliminated or removed players | Everyone |
| Own role | That player only |
| Partner Mafia identity, selection and lock state | The two Mafia only |
| Doctor's own selection | The Doctor only |
| Day chat messages | Living players and eliminated spectators |
| Dead chat messages | Eliminated spectators only (never living players, until GAME_OVER) |
| Cross-round standings (games, team wins, per-player wins/survivals) | Everyone |
| Public display view (phase, timer, names, announcements, vote totals, reveal-on-elimination cards) | Display watchers (read-only), never dead chat or hidden roles |
| Other living players' roles, night actions and individual votes | Nobody |

## 9. Timers and reliability

Timers run on the server. Clients show a countdown from a server-supplied end time.
Players store a random rejoin token in the browser. After a refresh or dropped
connection, the client rejoins and the server resends that player's current view.
If the room creator disconnects, creator powers pass to the next connected player.
A disconnected player's night action follows the normal timer rules, so nobody can
stall the game.
Empty or idle rooms are deleted after about 30 minutes.

Room state is snapshotted to `.data/rooms.json` (500 ms debounce, atomic rename,
mode `0600`). On boot the server reloads it and re-arms phase timers; disconnected
humans are restored as disconnected and can rejoin with their token. Persistence is
disabled under `NODE_ENV=test`, can be disabled with `PERSIST_ROOMS=0`, and the path is
configurable with `ROOMS_FILE`.

## 10. Narration and audio

Cues: night_start, mafia_wake, mafia_sleep, doctor_wake, doctor_sleep, dawn.
Audio plays only on the shared device or the room creator's phone. Player phones stay
silent so sound cannot reveal who is acting.
Browsers block autoplay until a tap, so the Start button doubles as the audio unlock.
The narration device can store per-device volume, speaking rate and voice-name settings
in `localStorage`; these are only applied when the browser TTS fallback is used, and
recorded clips use the stored volume. If the Doctor is dead, their cues are skipped.
This leaks nothing because dead roles are public.

## 11. Screens

Home (create or join, avatar picker), Lobby (ready bar, bots, series standings, narration
controls, display link), Role reveal (hold to reveal), Night: Mafia (player list, partner's
selection, Kill), Night: Doctor, Night: Sleeping (neutral dark screen), Dawn announcements,
Discussion (timer, living players and day chat), Vote (chat stays open), Vote result
(suspense then totals), Game over (confetti, roles, log, recap sharing and room standings),
Spectator (eliminated players, public events and dead chat), and a read-only Display screen
for a TV/projector. A first-visit tutorial overlay and a persistent Rules dialog are
available from every screen.

## 12. Security and fairness

The server never sends hidden information, so inspecting network traffic reveals
nothing.
Roles are shuffled with a proper Fisher-Yates shuffle using crypto-grade randomness.
Room codes are short, avoid look-alike characters, and join attempts are rate-limited.
Rejoin tokens are random and unguessable. Rejoining requires the token.
Unknown events and malformed payloads are rejected.
Anti-tell measures: identical neutral screens and brightness for all non-acting players,
no vibration or sounds on phones, and server-assigned chat channels (a client payload
cannot request the dead channel). Chat text is capped, rate-limited and escaped by React
when rendered.

## 13. Hosting and deployment

Mode A: local network. Run the server on a laptop. Phones open its address (or scan a QR
code). Some campus Wi-Fi isolates devices from each other. If that happens, use a phone
as a hotspot for everyone.

Mode B: cloud. Deploy to a Node-capable host that supports WebSockets and HTTPS.
Free tiers may sleep when idle, so the first load can be slow. Configure through
environment variables such as PORT.

## 14. Testing strategy

Unit tests: every edge case in the Requirements Document section 8 is an engine
test.
Simulation: bot players play thousands of random games to confirm the game always
ends and to measure win rates by player count. This is the cheapest balance tool.
Integration tests: Socket.IO test clients run a full room from lobby to game over.
Playtests: at least three real games with classmates.

## 15. Roadmap

1. M0: specification (these documents).
2. M1: game engine with tests, no UI.
3. M2: server, rooms and Socket.IO, with bot clients playing a full game.
4. M3: phone screens for every phase, first playtest with about 6 people.
5. M4: narration, timers, reconnect, room-creator controls, end screen.
6. M5: deploy, class playtest, balance tuning.
7. Later: Jester, Detective and other roles, richer stats, Urdu interface and narration,
   remote voice chat.

## 16. Extensibility

A new role is a new entry in roles.js. If it acts at night, add a night phase entry and a
step in the resolution pipeline. Because resolution is an ordered list of steps, new rules
such as a Bodyguard or a Jester win slot in without touching the rest. Editions are simply
lists of roles plus rule flags.

## 17. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Wi-Fi blocks device-to-device traffic | Phone hotspot, or run in cloud mode |
| Game favors Mafia | Bot simulations and the balance knobs in the Requirements Document |
| Grandma identity leaks | Announce removal without the reason |
| Audio does not play | Start tap unlocks audio; text-to-speech fallback |
| Players peek at screens | Hold-to-reveal role screen |
| Dropped connections | Rejoin tokens and server-side timers |
