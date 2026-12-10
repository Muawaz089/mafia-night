# Mafia Night

Mobile-friendly multiplayer web version of the Mafia social deduction party game (6–30 players, one shared room, no separate human Host required).

- **Editions**: Simple (Mafia, Doctor, Civilians) and Grandma (adds Grandma).
- **Rules notes**: The Doctor may not save the same person on two consecutive nights; parity no longer ends the game early.
- **Server-authoritative**: Roles, night actions, individual votes, and dead-only chat never leave the server to unauthorized clients.
- **Built-in Moderator**: Automatic role dealing, server-side timers, hold-to-reveal cards, shared-device narration cues (with browser text-to-speech fallback), QR code join, and automatic win checks.
- **Table talk**: Living players get a day chat during discussion. Eliminated players keep watching public events and get a private dead chat that is filtered out server-side for everyone still alive.
- **Onboarding & recap**: A first-visit "How to play" guide, always-visible rules and win conditions, cross-round room standings, and a staged vote reveal.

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
Starts the backend with `DEV_MODE=1` (adds manual role assignment and `minPlayers = 3` for solo testing) alongside the Vite dev server:

```bash
npm run dev
```

- Open `http://localhost:5173` on your laptop.
- The invite QR/link automatically uses the laptop's LAN address, so phones can scan it directly.
- Production server-only mode (serves the built React app from `client/dist`):
  ```bash
  npm run build
  npm start
  ```
  Open `http://localhost:3000`.

### Practice Bots
The creator can add server-driven bots in the Lobby in **every mode**. Bots follow the same rules and make random legal moves, so a small group (or one person) can fill the remaining seats. Bots never receive hidden information.

- `BOTS=0 npm start` disables bots.
- `DEV_MODE=1` additionally allows manual role assignment and lowers the minimum to 3 players.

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
5. If the QR/link shows the wrong address (VPN, Docker, or a second network adapter), set it explicitly before starting the server:
   ```bash
   LAN_HOST=192.168.1.42 npm start
   ```
   The server prefers real Wi-Fi/Ethernet private addresses over virtual adapters, but `LAN_HOST` always wins.

### Narration Audio Tip
- The host device plays the complete narration. On a phone that joined the room, tap **Enable public voice** to hear dawn and voting announcements. Private night instructions play on the host device.
- Night and vote results are spoken with player names (for example, “The mafia attacked Mia. The doctor saved Mia, so Mia lives.”). The server synthesizes the text, with browser speech and generic recorded clips as fallbacks.
- The lobby's **Test voice** button plays the bundled `dawn` clip and reports whether it used a recorded clip, speech synthesis, or no available voice.
- Recorded clips live in `client/public/audio/`. If a clip is missing, the browser's built-in speech synthesis is used as a fallback (when the device has a speech engine installed).
- Tapping **Start game** (or **Test voice** in the Lobby) unlocks browser audio.
- The host can choose the Mafia count in the lobby (Auto scales with player count; manual values are clamped to a legal range). The game continues after Mafia parity until one side is completely eliminated.
- Private narration cues (`night_start`, `mafia_wake`, `mafia_sleep`, `doctor_wake`, `doctor_sleep`) play **only on the room creator's device** so player phones stay silent and don't leak who is acting. Public dawn and voting announcements can be enabled on joined devices.
- Night/vote actions stay locked until the voice finishes on the creator's device, so Mafia, Doctor, and voters never act while the narrator is still speaking. The phase timer also starts after the voice, and a server fallback unlocks the game if the host device disconnects.
- Tapping **Start game** (or **Test voice** in the Lobby) unlocks browser audio. If recorded clips (`/audio/<cue>.mp3` in `client/public/audio/`) are absent, the browser's built-in text-to-speech speaks the cues automatically.
- The room creator can adjust narration **volume**, **speaking rate**, and **voice** in the Lobby. These settings are stored on that device only, because it is the device that plays the voice.
- The rules and winning conditions are always shown under the header, on the home screen, and in the lobby; the **Rules** button opens the full list at any time, and **How to play** reopens the guided introduction.

### Chat, Standings, and Tutorial
- **Day chat** is open to living players during the Discussion phase. Messages are broadcast to everyone alive (and readable by eliminated spectators).
- **Dead chat** is open to eliminated players during the rest of the game. The server tags each message's channel from the sender's alive status; clients cannot choose a channel, so living players never receive dead-chat messages.
- Every finished round updates the room's **standings** (games played, Town/Mafia wins, and per-player wins/survivals). They appear on the game-over screen and in the lobby before the next round.
- The first time a browser opens the app, a four-step **How to play** overlay appears. It can be reopened from the header and is remembered in `localStorage`.

### Troubleshooting Local Network Play
- **Windows / macOS Firewall**: Allow incoming TCP connections on port `3000` (or Node.js) when prompted, or set the Wi-Fi network profile to Private.
- **Campus / Public Wi-Fi blocks device-to-device traffic (AP/Client Isolation)**: If phones cannot reach `http://<laptop-ip>:3000`, turn on a **mobile hotspot** on one phone, connect the laptop and players' phones to that hotspot, and restart `npm start`.
- **Wrong invite address**: If the lobby shows a `172.x`, `10.x`, or VPN address that phones cannot open, restart with `LAN_HOST=<your real LAN IP>`. You can also open the lobby through the LAN URL instead of `localhost`; then the invite link reuses that exact origin.
- **Dev mode uses port 5173**: With `npm run dev`, share `http://<laptop-ip>:5173/?code=...` (Vite), not port 3000. The QR code handles this automatically.
- **"Client build is missing"**: Run `npm run build` before `npm start`, or use `npm run dev`.
- **Custom port**:
  ```bash
  PORT=8080 npm start
  ```

---

## Mode B: Cloud Deployment (Render, Railway, Fly.io)

Mafia Night uses **WebSockets (Socket.IO)** and stores active rooms **in memory** on a single Node.js process. Any Node host that supports HTTPS and WebSockets works cleanly.

### Required Configuration
- **Build command**: `npm install && npm run build`
- **Start command**: `npm start`
- **Environment variables**:
  - `PORT`: Provided automatically by most cloud platforms (defaults to `3000`).
  - `LAN_HOST` is only useful for local LAN play; leave it unset in the cloud.
  - `BOTS=0` hides practice bots; by default the host may fill empty seats with bots.
  - Do **not** set `DEV_MODE=1` in production. Rooms then enforce the real 6–30 player limits and manual role tools stay hidden.
- **Scaling**: Keep **1 instance** (single process), because room state is held in memory (`Map`).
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
Runs unit tests (setup, night resolution, voting, win check, standings, QR code generation, narration cue transitions, simulation sanity) and full Socket.IO integration tests (hidden-information leak checks, chat channel isolation, reconnect/rejoin, host controls).

### Bot Balance Simulation
Plays thousands of pure-engine games across player counts 6–30 for both Simple and Grandma editions and compares balance tuning variants:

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
- `server/` — Express + Socket.IO gateway, room manager, timers, per-player view projector
- `client/src/` — React + Vite + Tailwind mobile-first UI, QR generator, Web Audio/TTS narrator
- `shared/events.js` — Shared phase, role, team, and socket event constants
- `tests/` — Engine unit tests, Socket.IO integration tests, and Monte Carlo bot simulation
- `docs/` — [Requirements](docs/requirements.md) and [Architecture](docs/architecture.md)
