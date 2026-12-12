# Mafia Night

Mobile-friendly multiplayer web version of the Mafia social deduction party game (6–30 players, one shared room, no separate human Host required).

- **Editions**: Simple (Mafia, Doctor, Civilians) and Grandma (adds Grandma).
- **Rules notes**: The Doctor may not save the same person on two consecutive nights; parity no longer ends the game early.
- **Server-authoritative**: Roles, night actions, and individual votes never leave the server to unauthorized clients.
- **Built-in Moderator**: Automatic role dealing, server-side timers, hold-to-reveal cards, shared-device narration cues (with browser text-to-speech fallback), QR code join, and automatic win checks.

- **Ready check and chat**: Every human readies up before game start. Living players can chat during discussion and voting. Eliminated players have their own chat.
- **Public display and room recap**: Open `/?display=CODE` for a silent projector view. The lobby and game-over screen show standings across games.
- **Install and resume**: The PWA can be installed in supported browsers, and the server can restore active rooms from a JSON snapshot.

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
- `npm run dev` also starts a free Cloudflare Quick Tunnel. The lobby then shows a public HTTPS link that works on **any** network — same Wi-Fi, eduroam/campus Wi-Fi (which blocks device-to-device traffic), or mobile data. The first run downloads the tunnel helper (~55 MB) into `tools/`.
- Prefer LAN-only play with no public link? Use `npm run dev:local` instead.
- Production server-only mode (serves the built React app from `client/dist`):
  ```bash
  npm run build
  npm start
  ```
  Open `http://localhost:3000`. Use `npm run start:share` to add the public join link in production mode too.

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
5. If phones cannot open the LAN link (common on **eduroam / campus Wi-Fi**, which isolates devices from each other), use the public join link instead. `npm run dev` shows one automatically; in production run `npm run start:share` after `npm run build`. The public link works from any network, including mobile data.
6. If the QR/link shows the wrong LAN address (VPN, Docker, or a second network adapter), set it explicitly before starting the server:
   ```bash
   LAN_HOST=192.168.1.42 npm start
   ```
   The server prefers real Wi-Fi/Ethernet private addresses over virtual adapters, but `LAN_HOST` always wins.

The lobby also has a **public display** link for a TV or projector.

### Narration Audio Tip
- The host device plays the complete narration. On a phone that joined the room, tap **Enable public voice** to hear dawn and voting announcements. Private night instructions play on the host device.
- Night and vote results are spoken with player names (for example, “The mafia attacked Mia. The doctor saved Mia, so Mia lives.”). The server synthesizes the text, with browser speech and generic recorded clips as fallbacks.
- The lobby's **Test voice** button plays the bundled `dawn` clip and reports whether it used a recorded clip, speech synthesis, or no available voice.
- Recorded clips live in `client/public/audio/`. If a clip is missing, the browser's built-in speech synthesis is used as a fallback (when the device has a speech engine installed).
- The server waits for the host to finish the phase cues before starting action timers. A timeout lets the round proceed if the host disconnects. The host can adjust volume, rate, and the browser fallback voice in the lobby.
- Tapping **Start game** (or **Test voice** in the Lobby) unlocks browser audio.
- The host can choose the Mafia count in the lobby (Auto scales with player count; manual values are clamped to a legal range). The game continues after Mafia parity until one side is completely eliminated.

### Troubleshooting Local Network Play
- **Eduroam, campus, hotel, or guest Wi-Fi**: These networks usually enable **AP/client isolation**, so phones cannot reach the laptop even when the firewall is open. Use the built-in public share link (`npm run dev`, or `npm run build && npm run start:share`) — it works from any network. A **mobile hotspot** is the other reliable option: connect the laptop and players' phones to that hotspot and restart `npm start`.
- **Windows / macOS Firewall**: Allow incoming TCP connections on port `3000`/`5173` (or Node.js) when prompted, or set the Wi-Fi network profile to Private. The public share link bypasses inbound firewall rules entirely.
- **Wrong invite address**: If the lobby shows a `172.x`, `10.x`, or VPN address that phones cannot open, restart with `LAN_HOST=<your real LAN IP>`. You can also open the lobby through the LAN URL instead of `localhost`; then the invite link reuses that exact origin.
- **Dev mode uses port 5173**: With `npm run dev`, share `http://<laptop-ip>:5173/?code=...` (Vite), not port 3000. The QR code handles this automatically.
- **"Client build is missing"**: Run `npm run build` before `npm start`, or use `npm run dev`.
- **Custom port**:
  ```bash
  PORT=8080 npm start
  ```

---

## Mode B: Cloud Deployment (Render, Railway, Fly.io)

Mafia Night uses **WebSockets (Socket.IO)** and runs active rooms on a single Node.js process. The server snapshots rooms to `.data/rooms.json` by default. Use a persistent disk to retain them across deployments.

### Required Configuration
- **Build command**: `npm install && npm run build`
- **Start command**: `npm start`
- **Environment variables**:
  - `PORT`: Provided automatically by most cloud platforms (defaults to `3000`).
  - `LAN_HOST` is only useful for local LAN play; leave it unset in the cloud.
  - `BOTS=0` hides practice bots; by default the host may fill empty seats with bots.
  - Do **not** set `DEV_MODE=1` in production. Rooms then enforce the real 6–30 player limits and manual role tools stay hidden.
  - `ROOMS_FILE` overrides the snapshot path. Set `PERSIST_ROOMS=0` to disable persistence.
- **Scaling**: Keep **1 instance**. The in-memory rooms and snapshot file belong to that process.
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
The suite covers game rules, voting, narration, chat isolation, room persistence, ready checks, and public display privacy. Run `npm run lint` and `npm run build` to match the other CI checks.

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
