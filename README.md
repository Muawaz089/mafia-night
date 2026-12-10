# Mafia Night

Mobile-friendly multiplayer web version of the Mafia social deduction party game (6–15 players, one shared room, no separate human Host required).

- **Editions**: Simple (Mafia, Doctor, Civilians) and Grandma (adds Grandma).
- **Server-authoritative**: Roles, night actions, individual votes, and dead-only chat never leave the server to unauthorized clients.
- **Built-in Moderator**: Automatic role dealing, server-side timers, hold-to-reveal cards, shared-device narration cues (with browser text-to-speech fallback), QR code join, and automatic win checks.
- **Table talk**: Living players get a day chat during discussion and voting. Eliminated players keep watching public events and get a private dead chat that is filtered out server-side for everyone still alive.
- **Onboarding & recap**: A first-visit "How to play" guide, always-visible rules and win conditions, avatars, cross-round room standings, a staged vote reveal, and a confetti/shareable recap on game over.
- **Everyone ready**: The creator also plays, so every human (including the creator) must press Ready before the game can start.
- **Public display mode**: Open `/?display=CODE` on a TV or projector for a read-only big-screen view. It shows only public information (never dead chat or hidden roles) and plays no narration; the creator's device still drives narration and pacing.
- **Practice bots**: The creator can add, fill with, or remove bots in the Lobby in any mode (production included). Bots auto-ready, use only public information, and follow a configurable slow/normal/fast speed.
- **Installable PWA**: A web manifest, service worker and icons allow "Add to Home Screen"; the Screen Wake Lock API keeps the room creator's device awake when the browser supports it.
- **Restart-safe rooms**: Active rooms are snapshotted to `.data/rooms.json` (debounced, atomic, `0600`) so a server restart does not drop a game in progress.

---

## Quick Start (Local Development)

### Prerequisites
- Node.js 20+ and npm

### Install & Build
```bash
npm install
npm run build
```

### Run in Development Mode
Starts the backend with `DEV_MODE=1` (enables manual role assignment and `minPlayers = 3` for solo testing; bots are available in every mode) alongside the Vite dev server:

```bash
npm run dev
```

- Open `http://localhost:5173` on your laptop.
- Production server-only mode (serves the built React app from `client/dist`):
  ```bash
  npm run build
  npm start
  ```
  Open `http://localhost:3000`.

---

## Mode A: Running on a Local Network (Classroom / Same Room)

1. Build the client and start the server on your laptop:
   ```bash
   npm run build
   npm start
   ```
2. On startup, the server prints your local network URLs, for example:
   ```text
   Mafia Night server listening on port 3000
   Local network URLs: http://192.168.1.42:3000
   ```
3. Open `http://localhost:3000` (or the LAN URL) on the host laptop/phone and **Create room**.
4. In the Lobby, a **QR code** and invite link are displayed automatically (using your laptop's LAN IP when accessed from `localhost`). Players scan the QR code with their phone cameras or enter the 4-letter room code.
5. Optionally open the **public display link** from the Lobby on a TV/projector (`http://<laptop-ip>:3000/?display=CODE`). It is read-only and receives only public state.

### Narration Audio Tip
- Narration cues (`night_start`, `mafia_wake`, `mafia_sleep`, `doctor_wake`, `doctor_sleep`, `dawn`, `vote_start`) play **only on the room creator's device** so player phones stay silent and don't leak who is acting.
- Night/vote actions stay locked until the voice finishes on the creator's device, so Mafia, Doctor, and voters never act while the narrator is still speaking. The phase timer also starts after the voice, and a server fallback unlocks the game if the host device disconnects.
- Tapping **Start game** (or **Test voice** in the Lobby) unlocks browser audio. If recorded clips (`/audio/<cue>.mp3` in `client/public/audio/`) are absent, the browser's built-in text-to-speech speaks the cues automatically.
- The room creator can adjust narration **volume**, **speaking rate**, and **voice** in the Lobby. These settings are stored on that device only, because it is the device that plays the voice.
- The rules and winning conditions are always shown under the header, on the home screen, and in the lobby; the **Rules** button opens the full list at any time, and **How to play** reopens the guided introduction.

### Chat, Standings, and Tutorial
- **Day chat** is open to living players during Discussion and Voting. Messages are broadcast to everyone alive (and readable by eliminated spectators).
- **Dead chat** is open to eliminated players during the rest of the game. The server tags each message's channel from the sender's alive status; clients cannot choose a channel, so living players never receive dead-chat messages.
- Every finished round updates the room's **standings** (games played, Town/Mafia wins, and per-player wins/survivals). They appear on the game-over screen and in the lobby before the next round.
- The first time a browser opens the app, a four-step **How to play** overlay appears. It can be reopened from the header and is remembered in `localStorage`.

### Troubleshooting Local Network Play
- **Windows / macOS Firewall**: Allow incoming TCP connections on port `3000` (or Node.js) when prompted, or set the Wi-Fi network profile to Private.
- **Campus / Public Wi-Fi blocks device-to-device traffic (AP/Client Isolation)**: If phones cannot reach `http://<laptop-ip>:3000`, turn on a **mobile hotspot** on one phone, connect the laptop and players' phones to that hotspot, and restart `npm start`.
- **Custom port**:
  ```bash
  PORT=8080 npm start
  ```

---

## Mode B: Cloud Deployment (Render, Railway, Fly.io)

Mafia Night uses **WebSockets (Socket.IO)** and keeps active rooms in memory on a single Node.js process, with an optional JSON snapshot in `.data/rooms.json` that restores rooms after a restart. Any Node host that supports HTTPS, WebSockets and a persistent disk works cleanly.

### Required Configuration
- **Build command**: `npm install && npm run build`
- **Start command**: `npm start`
- **Environment variables**:
  - `PORT`: Provided automatically by most cloud platforms (defaults to `3000`).
  - Do **not** set `DEV_MODE=1` in production so rooms enforce the real 6–15 player limits and hide manual role assignment.
  - `ROOMS_FILE` overrides the snapshot path (default `.data/rooms.json`); set `PERSIST_ROOMS=0` to disable persistence. Persistence is off under `NODE_ENV=test`.
- **Scaling**: Keep **1 instance** (single process). The JSON snapshot is single-writer; use Redis only if you later run several instances.
- **Health check endpoint**: `GET /health` returns `{ ok: true, lanIps: [...] }`.

### Platform Quick Guides

#### Render (Web Service)
1. Push this repo to GitHub and create a new **Web Service** pointing to the repository.
2. Runtime: **Node**.
3. Build Command: `npm install && npm run build`
4. Start Command: `npm start`
5. Health Check Path: `/health`
6. Note: Free-tier services sleep after inactivity, so the first page load after idle may take ~30–60 seconds.

#### Railway
1. Create a new project from the GitHub repository.
2. Railway detects `package.json`; set Build Command to `npm install && npm run build` and Start Command to `npm start`.
3. Generate a public domain in Service Settings (`PORT` is injected automatically).

#### Fly.io
1. Install `flyctl` and run `fly launch` (Node app, port `3000`).
2. Ensure `npm run build` runs during image build and `npm start` is the entrypoint.
3. Deploy with `fly deploy`.

---

## Testing & Balance Simulation

### Automated Tests
```bash
npm test
```
Runs unit tests (setup, night resolution, voting, win check, standings, QR code generation, narration cue transitions, simulation sanity) and full Socket.IO integration tests (hidden-information leak checks, chat channel isolation, reconnect/rejoin, host controls, ready gating, public display isolation, non-dev bots, persistence across restarts).

Lint and formatting:

```bash
npm run lint
npm run format
```

### Bot Balance Simulation
Plays thousands of pure-engine games across player counts 6–15 for both Simple and Grandma editions and compares balance tuning variants:

```bash
npm run sim
```

You can adjust the sample size per player count:
```bash
node tests/sim/simulate.js --games=5000
```

---

## Project Structure
- `server/engine/` — Pure game rules (`game.js`, `roles.js`, `setup.js`, `resolveNight.js`, `winCheck.js`)
- `server/` — Express + Socket.IO gateway, room manager, timers, per-player view projector, JSON room persistence
- `client/src/` — React + Vite + Tailwind mobile-first UI, QR generator, Web Audio/TTS narrator, public display screen
- `client/public/` — PWA manifest, service worker and icons
- `shared/events.js` — Shared phase, role, team, and socket event constants
- `tests/` — Engine unit tests, Socket.IO integration tests, and Monte Carlo bot simulation
- `docs/` — [Requirements](docs/requirements.md) and [Architecture](docs/architecture.md)
- `.github/workflows/ci.yml` — Lint, test and build on push/PR
