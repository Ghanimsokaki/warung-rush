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

Then open <http://localhost:8080>. No install step: the local server has zero dependencies (Node 18+).
(`@vercel/blob` in `package.json` is only used by the Vercel function.)

You can also just open `index.html` in a browser. Everything works except the
**public** leaderboard, which needs the server (the game falls back to the
on-device board).

## How it plays

**Your warung (the hub).** Between days you're in your shop with the sign set to *TUTUP* (closed). Flip it to
**BUKA** (open) to start a 90-second day. The areas:

| Area | What you do there |
|---|---|
| 🖥️ **Computer** | Buy kitchen equipment (each one lets you cook a new product), faster cooking, secret recipes and shop upgrades |
| 🗄️ **Shelf** | Ready-made goods (kerupuk, Teh Kotak, bananas, bread, sweets, ice cream). They **sell out**: buy 📦 cargo crates to restock. Unsold stock stays for the next day |
| 🏭 **Factory** | Design **your own product** (name, look, style) with its own cooking station, and build production lines that make shelf goods for free every night |
| 🏠 **House** | Move from a tent to a sultan's palace. Each house adds +6% coins to every sale and shows on the leaderboard |
| 🧹 **Clean up** | Sweep away trash and spills left from the last day. A dirty warung makes customers impatient and they tip less |
| 🧑‍🍳 **Character** | Your name, face, apron color and hat. You see the warung from above: your character walks around the floor, cooks, carries food and sweeps |
| ⭐ **Levels** | 30 levels. Every customer served is 1 XP, and each level unlocks something (see the level road in-game) |
| 🏆 **Leaderboard** | Public and this-device boards, ranked by customers served in one day |

**During a day:**

| | |
|---|---|
| 👆 **Cook** | Tap a station (`1`–`8`). Keep tapping while it cooks to *stir* it faster. |
| 🍽 **Serve** | Tap a station's tray (`Q`–`I`) or a shelf item (`A`–`H`) to hand it to the most impatient customer who wants it, or tap a customer to give them everything that's ready. `Space` serves the most urgent customer. |
| 📦 **Cargo** | Tap 📦 on a shelf item (`Shift`+`A`–`H`) to order a crate. It costs coins and the 🚚 truck takes a few seconds. |
| 🏁 **Race** | Every day is a race against three rival warungs, a 👻 ghost of your best day and the 🏆 public #1. Finish 1st/2nd/3rd for +25/15/5% coins and bonus XP. |
| 🎲 **Events** | Rain, a food blogger, festival night, a thieving cat, a power cut, a tour bus, happy hour. They unlock as you level up. |
| 🪧 **Close / open** | Tap 🪧 (or `C`) to close for a moment: no new customers come, customers already seated can still be served, cargo arrives instantly, and you can **Deep clean**. Tap *Buka lagi* to reopen. The clock keeps running, and so do your rivals! |
| 🧹 **Cleaning** | Customers leave trash, and cooking sometimes spills. The ✨ meter loses 7 % for each mess. Lower cleanliness means less patience and smaller tips. Tap a mess to clean it (puddles take two taps). Mess carries over to the next day. |
| 🍽️ **Meja Racik (food merge)** | From level 4 a merge table opens. Combine one of each of two foods into a special dish that pays 1.6× the two foods together: 🧋+🍤 Paket Hemat (L4), 🍌+🍤 Pisang Goreng (L6), 🍜+🍘 Mie Kerupuk (L8), ☕+🍞 Roti Kopi (L11), 🍛+🧋 Paket Kenyang (L13), 🍛+🍢 Nasi Goreng Sate (L18), 🥞+🍦 Martabak Es Krim (L24). A recipe shows up once you reach its level and own both foods. Customers start asking for merged dishes; serving them combines the dish for you if the ingredients are ready. Keys: <kbd>Z</kbd> <kbd>X</kbd> <kbd>V</kbd> <kbd>B</kbd> <kbd>N</kbd> <kbd>,</kbd> <kbd>.</kbd>. |
| 🎭 **Special customers** | Characters with a trait drop by as you level up: 👴🏽 Opa Sabar (very patient), 🧒🏻 Anak Sekolah (in a hurry, pays more), 👷🏽‍♂️ Pak Kuli (one food, a big pile), 🧑🏽 Mas Ojol 🛵 (delivery order of three things, pays ×1.5), 🧕🏻 Bu RT (brings two friends), 💁🏻‍♀️ Selebgram Sasa (serve her fast and you go viral: the next 3 customers pay ×3; make her wait and a bad review keeps people away for a bit) and 🧐 Kritikus Kuliner (wants your most expensive dish, pays ×3). Plus 28 new everyday faces and 30 new names. |
| 🛍️ **Tante Borong** | From level 23 a rich auntie visits once a day (twice from level 28). She orders a huge basket: up to 5 different products, several of each. Finish her whole order and it pays ×4, plus 5 bonus XP. Stock the shelf before she arrives! |
| ⏱ **Rush hour** | The last 20 s: customers arrive faster and pay ×1.5. |
| 🔥 **Combo** | Each happy customer in a row adds +4 % coins (up to +100 %). Someone walks out, and it resets. 👑 VIPs pay ×2.5. |

`Esc` pauses, and you can close the warung early from the pause menu (the day still counts). The game
also pauses when you switch tabs. `M` mutes.

**First time?** Your first day starts with a short tutorial: Mbok Darmi 👵🏽 walks you through cooking,
serving, shelf goods, cargo, cleaning, closing and the race while the clock waits. You can skip it or replay it
from *How to play*.

**Coming back:**

| | |
|---|---|
| ⭐ **Stars** | Each day earns 1–3 stars for customers served. The targets grow with your level, and the HUD shows how close you are. |
| 🎁 **Kotak Hoki** | Any day with a star lets you pick one of three lucky boxes: coins, XP, a free crate or a rare 💎 jackpot. The other two are revealed too. 3-star days have better odds. |
| 📋 **Missions** | Three missions at a time (serve, combo, coins, cleaning, VIPs, merged dishes, special customers, race wins, Tante Borong…). Some count across days, some must happen in one day. Each pays coins and XP and is replaced by a new one. |
| 🔥 **Daily gift** | The first visit each day gives a gift that grows for 7 days in a row (day 7 is a big chest with XP). Missing a day restarts the streak. |

**Calm effects** (on by default) turns off screen shake, blinking, wobbling and fast background traffic so the
game is easy on the eyes. Switch to *Lively effects* in the warung menu if you like more motion.

## Storage (IndexedDB)

All progress lives in the browser's IndexedDB (`warung-rush` database):

| Store | What's in it |
|---|---|
| `profile` | Name, character, coins, day, XP and level, house, upgrades, shelf stock, factory, your product, dirt, missions, daily streak, tutorial progress, lifetime stats, settings |
| `scores` | Every round played on this device (the "This device" leaderboard) |
| `cache` | Last copy of the public leaderboard (shown when offline) and any rounds waiting to be uploaded |

If a score can't reach the server, it's queued and uploaded the next time the game can.

## Public leaderboard

There are two ways to host it. Both use the same rules (`lib/scores-core.js`):
names are cleaned (max 16 characters, no control characters or HTML), values are
range-checked, and each IP can submit once every 10 seconds.

- `GET /api/scores` returns the top 50.
- `POST /api/scores` with `{ name, served, coins, combo, day, level, house, face }` returns your rank.

### Deploy on Vercel

1. Import the repository in Vercel. No framework and no build command are needed: the game is static, and
   `api/scores.js` becomes a serverless function.
2. In the project, open **Storage** and create a **Blob** store connected to the project. That sets
   `BLOB_READ_WRITE_TOKEN`. Each score is one small blob under `warung-rush/scores/`; the best 200 are kept.
3. Redeploy. Until storage is connected, the API answers 503 and the game shows the on-device board instead.

Upstash Redis works too (from the Marketplace: `KV_REST_API_URL` / `KV_REST_API_TOKEN`, or
`UPSTASH_REDIS_REST_URL` / `_TOKEN`). When both are set, Redis is used. `LEADERBOARD_KEY` changes the Redis key
(default `warung-rush:scores`).

### Self-host with Node

`npm start` serves the game and the API. Scores are saved to `data/leaderboard.json`. Settings
(environment variables): `PORT` (default `8080`), `HOST`, `DATA_FILE`, and `TRUST_PROXY=1` when running
behind a reverse proxy so rate limiting uses `X-Forwarded-For`.

### Other hosts

To host the page somewhere static (GitHub Pages, Netlify…) and the API elsewhere, set `leaderboardUrl`
in `js/config.js` to the full API URL; both servers send CORS headers. Set it to `""` to turn the public
board off.

> Like any browser game, scores are submitted by the client, so a determined player could fake one. The
> server rejects impossible values, but there's no anti-cheat beyond that.

## Project layout

```
index.html          screens and layout
css/style.css       all styling and animation
js/config.js        leaderboard URL
js/data.js          products, shelf goods, upgrades, events, houses, levels, balancing
js/db.js            IndexedDB wrapper (memory fallback in private modes)
js/audio.js         synthesized sound effects and music (Web Audio, no files)
js/leaderboard.js   local + public leaderboard, offline queue
js/game.js          the 90-second day: customers, stations, shelf, cargo, race, events, character, dirt, tutorial
js/meta.js          stars, missions, lucky box, daily streak
js/main.js          profile, hub and areas, levels, results, input
assets/market.svg   night-market backdrop
api/scores.js       Vercel serverless leaderboard (Vercel Blob or Upstash Redis)
lib/scores-core.js  shared validation and ranking
server.js           Node static server + leaderboard API (JSON file)
vercel.json         Vercel settings
test/               API tests (npm test)
```
