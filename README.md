# Kakahoot — Live P2P Quiz with QR Code & TURN Server

LINK : https://cyran02bergerac.github.io/kakahoot/


A static single-file Kahoot-style quiz app (`index.html`) designed for **GitHub Pages**, paired with a self-hosted **TURN server** (`turn/`) so **Android and iPhone** devices can connect reliably across Wi-Fi, 4G/5G, and strict NATs.

## How the 3-step quiz works

1. **Lobby** — Host creates a room (and can edit quiz questions in-browser, with a 5-question sample included). Students scan the QR code or enter the 6-character code. Host clicks **Start Quiz**.
2. **Question** — The question and 4 colored choices appear on every student's phone (the correct answer is kept private on the host). The host tracks live responses (`X / Y answered`) and automatically advances as soon as **everyone** has responded (with a **Show Leaderboard Now** button to skip AFK players).
3. **Leaderboard** — Shows the answer breakdown bar chart, personal feedback (`+500` to `+1,000` pts with speed bonus), and ranked scores. Host clicks **Next Question** until the final question, then **Finish & Show Podium** (with **Play Again** to reuse the same room & QR code).

## Importing Quizzes with Photos, GIFs & Videos

Hosts can click **Import .zip / .json** (on the home screen, lobby, or inside the Quiz Editor) or attach files per question and click **Export .zip** (or **Sample .zip** for a ready-to-edit template).

Expected `.zip` layout:

```text
my-quiz.zip
├── quiz.json
└── media/
    ├── planet.jpg
    ├── reaction.gif
    └── clip.mp4
```

Example `quiz.json`:

```json
{
  "questions": [
    {
      "question": "Which planet is this?",
      "options": ["Venus", "Mars", "Jupiter", "Saturn"],
      "correctIndex": 1,
      "media": "media/planet.jpg"
    }
  ]
}
```

### Media Display Modes (selectable in the Host Lobby)
- **Multi (All phones)** *(default)*: sends photos & GIFs directly to every student over WebRTC (chunked & preloaded in the background). Local videos stay on the host's screen with a notice on student phones to avoid overloading mobile/TURN bandwidth.
- **Host only**: keeps all photos, GIFs, and videos on the host's screen (ideal for videos or presenting on a projector).

## Why a separate TURN server is required

GitHub Pages only hosts static files (HTML/CSS/JS) over HTTPS — it cannot run a backend or relay UDP/TCP traffic.

- **Same Wi-Fi / open NAT:** Works immediately using public STUN servers.
- **Android ↔ iPhone on cellular (4G/5G) or strict Wi-Fi:** Requires a **TURN server** running on a server with a public IPv4 address (e.g. a small Linux VPS).

Signaling (exchanging WebRTC offers/answers) uses PeerJS Cloud by default, and can be pointed to your own PeerJS server in the settings modal.

## Project Structure

```text
.
├── index.html                  # Self-contained GitHub Pages frontend (no build step)
├── README.md
└── turn/
    ├── .env.example            # Configuration template
    ├── docker-compose.yml      # coturn (TURN/STUN) + ephemeral token server
    ├── docker-compose.tls.yml  # Optional TURNS (TLS) override for strict mobile networks
    └── token-server.js         # Zero-dependency Node API issuing short-lived TURN credentials
```

## 1. Deploy the Frontend to GitHub Pages

1. Push this repository to GitHub.
2. Go to **Settings → Pages** and set **Source** to **Deploy from a branch** (`main` / `/ (root)`).
3. Open your GitHub Pages HTTPS URL (`https://<username>.github.io/<repo>/`).

> Once your TURN server is live (step 2), paste its HTTPS token endpoint into `DEFAULT_CONFIG.turnCredentialsUrl` near the top of the `<script>` in `index.html` and push. Because the endpoint only returns short-lived credentials, it is safe to include in a public repo — and friends scanning the QR code won't have to configure anything.

## 2. Deploy the Self-Hosted TURN Server (Linux VPS)

Any small Linux VPS with Docker and a public IPv4 works (e.g. Hetzner, Oracle Cloud Free Tier, DigitalOcean). Point a DNS `A` record (e.g. `turn.example.com`) to the VPS public IP.

### Open Firewall Ports

| Port | Protocol | Purpose |
| --- | --- | --- |
| `3478` | UDP + TCP | STUN / TURN |
| `5349` | TCP | TURNS (TLS — optional, recommended for mobile) |
| `49152–65535` | UDP | Relayed media/data ports |
| `443` | TCP | HTTPS reverse proxy for `token-server` |

### Configure & Start

Copy the `turn/` folder to your VPS, then run:

```bash
cd turn
cp .env.example .env
```

Edit `.env`:
- `TURN_DOMAIN` — your DNS hostname (e.g. `turn.example.com`)
- `PUBLIC_IP` — your VPS public IPv4 (`curl -4 ifconfig.me`)
- `TURN_SECRET` — generate with `openssl rand -hex 32`
- `ALLOWED_ORIGIN` — your GitHub Pages origin (e.g. `https://<username>.github.io`)

Start the containers:

```bash
docker compose up -d
```

### Expose the Token Server over HTTPS

Browsers block `http://` requests from a GitHub Pages `https://` site. Put `127.0.0.1:8080` behind an HTTPS reverse proxy such as **Caddy**:

```caddyfile
turn.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

Test it:

```bash
curl https://turn.example.com/health
curl https://turn.example.com/turn-credentials
```

### (Recommended) Enable TURNS (TLS on port 5349)

Some mobile carriers and corporate Wi-Fi networks block UDP and plain TURN. With a Let's Encrypt certificate in `/etc/letsencrypt/live/<TURN_DOMAIN>/`:

1. Set `TURN_TLS_ENABLED=true` in `turn/.env`.
2. Start with the TLS override:
   ```bash
   docker compose -f docker-compose.yml -f docker-compose.tls.yml up -d
   ```

## 3. Connect & Test

1. Open your GitHub Pages URL and click **TURN: Not set** (top-right).
2. Enter your token URL (`https://turn.example.com/turn-credentials`) or paste it into `DEFAULT_CONFIG.turnCredentialsUrl` in `index.html`.
3. Click **Test ICE / TURN Connectivity** — confirm `TURN (relay)` shows `✓ OK`.
4. (Optional) Enable **Force TURN relay only** to test the relay even when both phones are on the same Wi-Fi.
5. Create a room on one device, scan the QR code (or type the 6-character code) on the other, and use **Ping Host** or the chat box to verify the connection. Each participant shows a **P2P** (direct) or **TURN** (relayed) badge.

## Alternative: Managed TURN

If you don't want to manage a VPS, you can use a hosted TURN provider (such as **Cloudflare Calls TURN** or **Metered Open Relay**) and enter its credentials URL or static TURN URLs in the **TURN & Network Settings** modal.
