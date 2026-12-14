# Too Many Tabs

An original, online dice-building tactics game for you and your friends, playable in the browser. It keeps full stats for the nerds at the table.

- **Rules enforced, casual undo.** The engine runs every rule. Undo is free until something irreversible happens, such as dice being rolled or a foe being revealed. After that, **Table tweak** lets anyone fix a mistake: adjust health or snags, or move a token. Every tweak is logged and can be undone.
- **Online from the start.** One player creates a room and friends join with a 5-letter code. The server is authoritative, so dice can't desync. Rooms survive server restarts.
- **The Ledger.** Every game is recorded as an event log. It tracks win rates per player, per hero and per player × hero (with confidence intervals), dice luck against expectation, damage, healing, KOs, undo and tweak counts, MVPs and nemeses, and has a play-by-play replay of each game. You can export everything as CSV, JSON or a full database backup.

The heroes and foes in this build are **placeholders**. Make your own in the **Workshop** (linked from the home page): a form-based editor for heroes and foes with live validation, a preview, and JSON export and import. Workshop content is saved in the server's database, so everyone playing on that server can pick it. Anything the engine can't run yet (an effect described in words, or an uncoded placement) saves as a Draft and shows up under "Needs coding" until it's coded. See [`docs/content-guide.md`](docs/content-guide.md) for the vocabulary.

## Run it locally

You need Node 22+.

```bash
npm install
npm run dev
```

Open http://localhost:5173. The Vite dev server proxies `/ws` and `/api` to the game server on port 8787. To play with a friend on the same network, share `http://<your-ip>:5173` and the room code.

### Production build

```bash
npm run build
npm start
```

`npm start` serves everything (client, WebSockets, stats API) from one process on `PORT` (default 8787).

| Env var | Default | What it does |
|---|---|---|
| `PORT` | `8787` | HTTP + WebSocket port |
| `TOOMANYTABS_DB` | `data/toomanytabs.db` | SQLite file for profiles, rooms and stats |
| `TOOMANYTABS_CLIENT` | `dist/client` | Built client to serve |

### Docker

```bash
docker build -t toomanytabs .
docker run -p 8787:8787 -v toomanytabs-data:/data toomanytabs
```

### Home server (Unraid) with deploy.sh

`deploy.sh` builds the image on the server from GitHub `main`, so no image is published anywhere. Set it up once as root:

```bash
cd /mnt/cache/appdata
git clone https://github.com/samgrieve/toomanytabs.git
cd toomanytabs && ./deploy.sh
```

Then open `http://<server-ip>:8787`. To update, run `./deploy.sh` again. To roll back, run `./deploy.sh <commit>`.

Each run:

1. Resets the clone to the latest `main`. If that brought a new `deploy.sh`, it restarts with the new one.
2. Builds `toomanytabs:local` while the old container keeps serving. A failed build leaves the old container running.
3. Swaps containers, and copies the database to `backups/` while it is closed. The last 10 copies are kept.
4. Prunes dangling images and build cache, so the docker vdisk doesn't fill up.
5. Waits for `/api/health`.

The database lives in `data/` next to the script. Both `data/` and `backups/` are git-ignored.

| Env var | Default | What it does |
|---|---|---|
| `HOST_PORT` | `8787` | Port on the server |
| `RUN_AS` | `99:100` | User the container runs as (Unraid's nobody:users) |
| `DATA_DIR` | `./data` | Where the SQLite database lives |
| `KEEP_BACKUPS` | `10` | Database backups to keep |
| `ENV_FILE` | `./.env` | Server settings passed into the container (see the admin zone below) |

Usage: `HOST_PORT=8790 ./deploy.sh`.

### Admin zone

The admin page at `#/admin` (also linked from the Ledger) lists open games and finished games. From there you can:

- **Close** an open game. It's recorded as *abandoned*, which counts as neither a win nor a loss, and its room goes back to the lobby. Games left behind by "back to lobby" show up here as *stuck*.
- **Close room**: closes its game, deletes the room and sends its players home.
- **Delete** finished games. Their events and stats leave the Ledger straight away. A JSON copy of each is written to `data/deleted/` first.

It's off until you set a password. With `deploy.sh`, create `.env` next to the script (it's git-ignored) and deploy again:

```bash
echo 'ADMIN_PASSWORD=pick-something-long' > /mnt/cache/appdata/toomanytabs/.env
./deploy.sh
```

Write the value without quotes, because Docker keeps them as part of the password. Signing in lasts 30 days, and changing the password signs everyone out. After 5 wrong passwords in 10 minutes, sign-in from that address pauses. The **Database backup** download also needs the admin sign-in, because the database holds everyone's profile codes. Elsewhere, set `ADMIN_PASSWORD` as a normal environment variable.

To let friends outside your network join, use Tailscale or a reverse proxy such as SWAG or Nginx Proxy Manager. A reverse proxy must pass WebSockets on `/ws`, because the online rooms use them.

## Playing online with friends

Any small Node host that keeps a **persistent disk** works, such as Fly.io, Railway or Render with a volume, or a home server. The stats database is a single SQLite file, so it must sit on a disk that survives redeploys. Mount it at `/data` with the Dockerfile above. The admin zone has a **Database backup** download.

## Playing solo

Create a room, claim as many heroes as you like and start. Solo games count in the Ledger. **Play offline** runs the engine in your browser with no server. Those games stay out of the Ledger unless you import the save later.

## Keyboard

| Key | Action |
|---|---|
| `Z` / `Shift+Z` | Undo / redo |
| `Space` | Roll the picked dice |
| `E` | End turn |
| `Esc` | Cancel a selection |

## Tests

```bash
npm test
```

The engine tests cover RNG determinism, pathing, initiative, undo locks and exact restores, permissions, and full simulated battles. The recorder tests cover undone events being excluded from stats, player × hero attribution, content hashes and dice-luck maths.

## Layout

```
src/engine/    pure rules engine shared by client and server (seeded RNG, undo checkpoints)
src/content/   typed content schema + placeholder heroes and foes
src/server/    HTTP + WebSocket rooms, SQLite persistence, event recorder, stats API
src/client/    React table, lobby and Ledger
docs/          content write-up guide
```
