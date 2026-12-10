# 🍜 Warung Rush

A fast, 90-second shop-rush game set at an Indonesian night market. Run your own
*warung* (street-food stall): cook, serve the queue before they lose patience,
chain combos, survive **Rush Hour**, then spend your coins on new equipment and
upgrades. Your score is **how many customers you serve in one round**, posted
under your name on a public leaderboard.

## Play

```bash
npm start
```

Then open <http://localhost:8080>. No install step: the server has zero dependencies (Node 18+).

You can also just open `index.html` in a browser. Everything works except the
**public** leaderboard, which needs the server (the game falls back to the
on-device board).

## How it plays

| | |
|---|---|
| 👆 **Cook** | Tap a station (or press `1`–`7`). Keep tapping while it cooks to *stir* and finish faster. |
| 🍽 **Serve** | Tap a station's tray (`Q`–`U`) to hand food to the most impatient customer who wants it, or tap a customer to give them everything that's ready. `Space` serves the most urgent customer. |
| ⏱ **Timer** | 90 seconds per day. The last 20 s are **RUSH HOUR**: customers arrive faster and pay ×1.5. |
| 🔥 **Combo** | Every happy customer in a row adds +4 % coins (up to +100 %). Someone walks out, and the combo resets. |
| 👑 **VIPs** | Less patient, pay ×2.5. |
| 🛠 **Upgrades** | Buy equipment to make new products (Kopi Susu, Mie Ayam, Nasi Goreng, Sate Ayam, Martabak Manis), faster cooking, secret recipes (higher prices), extra stools, bigger display trays, a radio for patience, a promo banner for more customers, a tip jar, and a little helper who auto-cooks. |

`Esc` pauses (the game also pauses when you switch tabs), `M` mutes.

## Storage (IndexedDB)

All progress lives in the browser's IndexedDB (`warung-rush` database):

| Store | What's in it |
|---|---|
| `profile` | Your name, coins, day, upgrades, lifetime stats, settings |
| `scores` | Every round played on this device (the "This device" leaderboard) |
| `cache` | Last copy of the public leaderboard (shown when offline) and any rounds waiting to be uploaded |

If a score can't reach the server, it's queued and uploaded the next time the game can.

## Public leaderboard

`server.js` serves the game and a small JSON API:

- `GET /api/scores` returns the top 50.
- `POST /api/scores` with `{ name, served, coins, combo, day }` returns your rank.

Scores are saved to `data/leaderboard.json`. Names are cleaned (max 16 characters,
no control characters or HTML), values are range-checked, and each IP can submit
once every 10 seconds.

Settings (environment variables): `PORT` (default `8080`), `HOST`, `DATA_FILE`, and
`TRUST_PROXY=1` when running behind a reverse proxy so rate limiting uses
`X-Forwarded-For`.

To host the page somewhere static (GitHub Pages, Netlify…) and the API elsewhere,
set `leaderboardUrl` in `js/config.js` to the full API URL; the server sends CORS
headers. Set it to `""` to turn the public board off.

> Like any browser game, scores are submitted by the client, so a determined
> player could fake one. The server rejects impossible values, but there's no
> anti-cheat beyond that.

## Project layout

```
index.html          screens and layout
css/style.css       all styling and animation
js/config.js        leaderboard URL
js/data.js          products, upgrades, customers, balancing
js/db.js            IndexedDB wrapper (memory fallback in private modes)
js/audio.js         synthesized sound effects and music (Web Audio, no files)
js/leaderboard.js   local + public leaderboard, offline queue
js/game.js          the 90-second round
js/main.js          profile, screens, shop, results, input
server.js           static server + public leaderboard API
test/               server tests (npm test)
```
