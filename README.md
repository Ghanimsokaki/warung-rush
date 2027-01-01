# 🍜 Warung Rush

A fast, 90-second shop-rush game set at an Indonesian night market. Run your own
*warung* (street-food stall): cook, serve the queue before they lose patience,
chain combos, survive **Rush Hour**, then spend your coins on new equipment and
upgrades. Your score is **how many customers you serve in one round**. Make an
account and your best day goes on the public leaderboard, one spot per player.

Play in **English or Bahasa Indonesia** (🌐 on the character screen or in the warung menu).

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

**Your warung.** Between days you see the front of your stall. Tap **Open the warung** to start a 90-second day.
The menu has five buttons: **Warung** (home), **Shop** (Computer, Shelf, Factory, Furniture, House), **Goals**
(Trophies, Album, Levels), **Ranking**, and **You** (Character, Account, Settings, Help). What's in them:

| Area | What you do there |
|---|---|
| 🖥️ **Computer** | Buy kitchen equipment (each one lets you cook a new product), faster cooking, secret recipes and shop upgrades. The kitchen fits 8 stoves: switch food ✅ on or ⬜ off the menu here |
| 🗄️ **Shelf** | Ready-made goods (kerupuk, Teh Kotak, bananas, bread, sweets, ice cream). They **sell out**: buy 📦 cargo crates to restock. Unsold stock stays for the next day |
| 🏭 **Factory** | Invent **up to 6 dishes of your own** (name, emoji, style: quick snack, hearty meal or party batch). Each new kitchen slot opens at level 6, 9, 12, 16, 20 and 25. From level 13, build production lines that make shelf goods for free every night |
| 🛋️ **Furniture** (Toko Perabot) | Buy **decor** (plants, lanterns, a sofa, an aquarium, a disco ball… each adds *cozy* points: +1 % customer patience per point, up to 30 %) and **kitchen tools** (big kettle, chef knife, service bell, rice cooker…, each with its own bonus). Tap **🛠️ Arrange** to drag everything anywhere in your warung, move it again, or put it away. Things only work while they're placed |
| 🏠 **House** | Move from a tent to a sultan's palace. Each house adds +6% coins to every sale and shows on the leaderboard |
| 🧹 **Clean up** | Sweep away trash and spills left from the last day. A dirty warung makes customers impatient and they tip less |
| 🧑‍🍳 **Character** | Your name, face, apron color and hat. Your character walks behind the counter, cooks, carries food and sweeps |
| ⭐ **Levels** | 30 levels. Every customer served is 1 XP, and each level unlocks something (see the level road in-game). After level 30, every 120 XP earns a 🌟 **Juragan star** and a chest of coins |
| 🏅 **Trophies** | 12 big goals (customers served, days played, combos, race wins, stars, coins, perfect serves, VIPs, merged dishes, cleaning…), each with 🥉 🥈 🥇 💎 medals. Reach a medal and tap **Claim!** for coins and XP |
| 🎂 **Age** | Asked once after the language (change it any time in Settings). Five groups, 5–7 to 18+, set customer patience (×1.6 down to ×0.88), how often customers come, order size (little chefs get at most 2 different things, rarely doubles) and when the break reminder shows (20 to 60 minutes). In co-op the host's age sets the pace; in versus each player keeps their own, so a kid can race a parent. Kept on this device only: it is never uploaded |
| 📖 **Album** | Stickers to collect: every food, shelf good, merged dish, special customer and event. You get one the first time it happens, with coins after the day, and a big bonus for every full page |

**Three ways to play.** Under the sign:

| Mode | How it works |
|---|---|
| 🏪 **Normal** | Your own warung, your own upgrades: the classic 90-second day (same as flipping the sign) |
| 🤝 **Co-op** (2–5 players) | Everyone runs **one big warung** together: 6, 8, 10 or 12 stools in two rows, customers come faster for every friend, and a bigger kitchen (6 foods, 5 shelf goods, 5 merged dishes). Each player has their own chef in the same kitchen. The team races the rival warungs; the results show who served the most, and everyone takes coins and XP home |
| ⚔️ **Versus** (1 vs 1) | Two warungs **side by side**, the same kitchen for both. A bar above the warung shows both players' money and customers live. After 90 seconds, the **most money** wins (customers break a tie); the winner gets a bonus |

Make a room and share its 4-letter code (or the invite link, `?room=CODE`), or type a friend's code to join.
Everyone plays with the same borrowed kitchen, so upgrades don't decide the match; the coins and XP you take home
are scaled to your own level. Online matches don't count as days, don't pause, and don't post to the leaderboard.

How it connects: [Supabase Realtime](https://supabase.com/docs/guides/realtime) is the meeting point (rooms,
who's in, and the WebRTC handshake). Gameplay then goes **peer-to-peer** over WebRTC data channels, with the host
in the middle: in Co-op the host runs the day and sends what everyone should see about 8 times a second, and
guests send their taps to the host. Where a direct link can't be made (some mobile and school networks), messages
go through Supabase instead. The Supabase library (`js/supabase.min.js`) only loads when you open a room. Only
names, faces and levels are shared. To test the relay path, run `localStorage.setItem('wr-relay', '1')`.
| 🏆 **Leaderboard** | Public and this-device boards, ranked by customers served in one day. The public board keeps each player's best day only |
| 🔐 **Account** | Name + password. Gets you your spot on the public board and saves your warung online after every day, so you can log in on another device and keep playing |

**During a day:**

| | |
|---|---|
| 👆 **Cook** | Tap a station (`1`–`8`). Keep tapping while it cooks to *stir* it faster. |
| ⏳ **Patience** | The bar under each customer shows the **seconds** they will still wait (about 26 s for one item, more for bigger orders). It turns green → yellow → red; when it runs out they walk out. A clean, cozy warung makes them wait longer. |
| 🍽 **Serve** | Tap a station's tray (`Q`–`I`) or a shelf item (`A`–`H`) to hand it to the most impatient customer who wants it, or tap a customer to give them everything that's ready. `Space` serves the most urgent customer. |
| 📦 **Cargo** | Tap 📦 on a shelf item (`Shift`+`A`–`H`) to order a crate. It costs coins and the 🚚 truck takes a few seconds. |
| 🏁 **Race** | Every day is a race against three rival warungs, a 👻 ghost of your best day and the 🏆 public #1. Finish 1st/2nd/3rd for +25/15/5% coins and bonus XP. |
| 🎲 **Events** | Rain, a food blogger, festival night, a thieving cat, a power cut, a tour bus, happy hour. They unlock as you level up. |
| 🪧 **Close / open** | Tap 🪧 (or `C`) to close for a moment: no new customers come, customers already seated can still be served, cargo arrives instantly, and you can **Deep clean**. Tap *Buka lagi* to reopen. The clock keeps running, and so do your rivals! |
| 🧹 **Cleaning** | Customers leave trash, and cooking sometimes spills. The ✨ meter loses 7 % for each mess. Lower cleanliness means less patience and smaller tips. Tap a mess to clean it (puddles take two taps). Mess carries over to the next day. |
| 🍽️ **Meja Racik (food merge)** | From level 4 a merge table opens. Combine one of each of two foods into a special dish that pays 1.6× the two foods together: 🧋+🍤 Paket Hemat (L4), 🍌+🍤 Pisang Goreng (L6), 🍜+🍘 Mie Kerupuk (L8), ☕+🍞 Roti Kopi (L11), 🍛+🧋 Paket Kenyang (L13), 🍛+🍢 Nasi Goreng Sate (L18), 🥞+🍦 Martabak Es Krim (L24). A recipe shows up once you reach its level and own both foods. Customers start asking for merged dishes; serving them combines the dish for you if the ingredients are ready. Keys: <kbd>Z</kbd> <kbd>X</kbd> <kbd>V</kbd> <kbd>B</kbd> <kbd>N</kbd> <kbd>,</kbd> <kbd>.</kbd>. |
| 🎭 **Special customers** | Characters with a trait drop by as you level up: 👴🏽 Opa Sabar (very patient), 🧒🏻 Anak Sekolah (in a hurry, pays more), 👷🏽‍♂️ Pak Kuli (one food, a big pile), 🧑🏽 Mas Ojol 🛵 (delivery order of three things, pays ×1.5), 🧕🏻 Bu RT (brings two friends), 💁🏻‍♀️ Selebgram Sasa (serve her fast and you go viral: the next 3 customers pay ×3; make her wait and a bad review keeps people away for a bit) and 🧐 Kritikus Kuliner (wants your most expensive dish, pays ×3). Later: 🧑🏻‍🎓 Mahasiswa (one cheap thing, very patient, pays a bit less), 👮🏽 Pak Polisi (every waiting customer gets more patience), 🦸🏻 Anak Superhero (pays up to ×3 for a big combo), 💃🏽 Biduan Dangdut (10-second party: customers come faster and pay +25%), 🧑🏽‍🚒 Pak Pemadam (cleans up to 3 messes), 👰🏻 Pengantin Baru (wedding order, ×2.2 and +3 combo), 🧑🏼 Turis 📷 (wants your newest food, pays ×2) and 👨🏽‍🌾 Pak Tani (refills your shelf). Plus 28 new everyday faces and 30 new names. |
| 🛍️ **Tante Borong** | From level 23 a rich auntie visits once a day (twice from level 28). She orders a huge basket: up to 5 different products, several of each. Finish her whole order and it pays ×4, plus 5 bonus XP. Stock the shelf before she arrives! |
| ⏱ **Rush hour** | The last 20 s: customers arrive faster and pay ×1.5. |
| 🔥 **Combo** | Each happy customer in a row adds +4 % coins (up to +100 %). Every 5 in a row (*Mantap! Hebat! Luar Biasa!…*) pays bonus coins, and from 10 the kitchen glows. Someone walks out, and it resets. 👑 VIPs pay ×2.5. |

`Esc` pauses, and you can close the warung early from the pause menu (the day still counts). The game
also pauses when you switch tabs. `M` mutes.

**First time?** You pick your language first (English or Bahasa Indonesia), then make your character. Your first
day starts with a short tutorial: Mbok Darmi 👵🏽 shows you how to cook, serve and clean while the clock waits.
You can skip it, and replay it any time with **🎓 Tutorial** on the main screen or in *How to play*.

After that she keeps helping: a **tour of the warung** after your first day, a short explanation the **first time you
open each area**, and a tip (the game pauses) the first time something new happens during a day: a VIP, a special
customer, Tante Borong, an event, the Meja Racik, rush hour, a sold-out shelf, a customer walking out. On level up,
every unlock says how to use it, with a **Go ➜** button that takes you there. *How to play → Show all tips again*
brings them all back.

**Coming back:**

| | |
|---|---|
| ⭐ **Stars** | Each day earns 1–3 stars for customers served. The targets grow with your level, and the HUD shows how close you are. |
| 🎁 **Kotak Hoki** | Any day with a star lets you pick one of three lucky boxes: coins, XP, a free crate or a rare 💎 jackpot. The other two are revealed too. 3-star days have better odds. |
| 📋 **Missions** | Three missions at a time (serve, combo, coins, cleaning, VIPs, merged dishes, special customers, race wins, Tante Borong…). Some count across days, some must happen in one day. Each pays coins and XP and is replaced by a new one. |
| 🔥 **Daily gift** | The first visit each day gives a gift that grows for 7 days in a row (day 7 is a big chest with XP). Missing a day restarts the streak. |
| 💧 **Breaks** | After 40 minutes of play, the results screen gently suggests a short break (and again every 40 minutes). There are no ads and nothing to buy with real money. |

**Calm effects** (on by default) turns off screen shake, blinking, wobbling and fast background traffic so the
game is easy on the eyes. Switch to *Lively effects* in the warung menu if you like more motion.

## Storage (IndexedDB)

All progress lives in the browser's IndexedDB (`warung-rush` database):

| Store | What's in it |
|---|---|
| `profile` | Name, character, coins, day, XP and level, house, upgrades, shelf stock, factory, your own dishes and menu, furniture and where it stands, dirt, missions, daily streak, tutorial and tips seen, lifetime stats, settings, your login (if any) |
| `scores` | Every round played on this device (the "This device" leaderboard) |
| `cache` | Last copy of the public leaderboard (shown when offline) and any rounds waiting to be uploaded |

If a score can't reach the server, it's queued and uploaded the next time the game can. The language choice is
kept in `localStorage` (`wr-lang`).

## Accounts and the public leaderboard

There are two ways to host it. Both use the same code (`lib/api-core.js`, rules in `lib/scores-core.js`).

- `POST /api/account` with `{ action: "signup" | "login", name, password }` returns a login token. Names are
  3–16 letters/numbers and unique (case-insensitive); passwords need 6+ characters and are stored as salted
  scrypt hashes. With the token (`Authorization: Bearer …`): `{ action: "save", save }` stores the warung online,
  `GET /api/account` loads it, `{ action: "password", password, newPassword }` changes the password. Sign-ups and
  logins are rate limited.
- `GET /api/scores` returns the top 50.
- `POST /api/scores` (with the token) and `{ served, coins, combo, day, level, house, face }` submits a day. The
  name comes from the account, and only each account's **best** day is kept, so nobody appears twice. Values
  are range-checked, and each account can submit once every 10 seconds.

Login tokens are signed with `AUTH_SECRET` if set; otherwise with a key derived from the storage token (Vercel)
or a random key saved in `data/secret.key` (Node).

**Admins.** The account `ghanim` (any letter case) is the admin. Set `ADMIN_ACCOUNTS="name1,name2"` on the server
to change that list. A logged-in admin sees **🛡️ Admin panel** on the account screen, with four tabs:

- **📊 Stats**: analytics built from every account's cloud save. It shows players, new and active players,
  days played, customers served, coins, levels, languages and sign-ups over the last 14 days. Guests who never
  log in are not counted.
- **🏆 Board**: remove a day, ban or unban a player, put a player at **#1**, or send them a gift. Bans block
  leaderboard posts only; the player's account and save are never touched.
- **🎁 Give**: send coins and XP with an optional message to any player, the admin included. The gift waits on the
  account and is added the next time that player opens the game logged in. This tab can also set any player's
  leaderboard score, up to 999 customers.
- **🧪 Test**: free coins, set your level, unlock food and goods, max shop upgrades, fill the shelf, clean up. **Test
  mode** keeps your own days off the public leaderboard.

The API actions are `admin-board`, `admin-stats`, `admin-remove { uid }`, `admin-ban { uid | name }`,
`admin-unban { uid }`, `admin-gift { name, coins, xp, note }` and `admin-setscore { name, served, coins }`. They
are sent to `POST /api/account` with an admin's token. Players collect gifts with `claim-gifts { ids }`.

### Deploy on Vercel

1. Import the repository in Vercel. No framework and no build command are needed: the game is static, and
   `api/scores.js` becomes a serverless function.
2. In the project, open **Storage** and create a **Blob** store connected to the project. That sets
   `BLOB_READ_WRITE_TOKEN`. Each board entry is one small blob under `warung-rush/board/` (best 200 kept), and
   each account one blob under `warung-rush/users/`.
3. Redeploy. Until storage is connected, the API answers 503 and the game shows the on-device board instead.

Upstash Redis works too (from the Marketplace: `KV_REST_API_URL` / `KV_REST_API_TOKEN`, or
`UPSTASH_REDIS_REST_URL` / `_TOKEN`). When both are set, Redis is used. `LEADERBOARD_KEY` changes the Redis key
prefix (default `warung-rush`).

### Self-host with Node

`npm start` serves the game and the API. Accounts and scores are saved to `data/leaderboard.json`. Settings
(environment variables): `PORT` (default `8080`), `HOST`, `DATA_FILE`, `AUTH_SECRET`, and `TRUST_PROXY=1` when running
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
css/base.css        colours, fonts, buttons, messages, Mbok Darmi's speech bubble
css/play.css        the day: top bar, street, customers, counter, kitchen (one screen on every size)
css/pages.css       home, menu, pages, windows, results
css/admin.css       the admin panel

The day
js/engine.js        the 90-second day as a pure simulation: no page code, reports events, unit-tested
js/stage.js         draws a day and turns its events into pictures, words and sound
js/sparks.js        flying coins, stars, confetti and rain on one canvas
js/lesson.js        the first-day lesson and first-time explanations
js/netplay.js       one day shared online: co-op snapshots and guest taps, versus scores
js/game.js          runs a day: simulation + stage + lesson + online, keyboard, clean-up mode

Pictures
js/icons.js         original SVG art for food, tools, places and icons, keyed by emoji
js/art.js           people with live expressions, your chef, and the emoji-to-picture swap
js/scene.js         the night street and the front of your warung

Everything around it
js/ui.js            screens, menu, page tabs, toasts, questions, first-visit tips
js/profile.js       your save: loading older versions, saving, the online copy
js/shop.js          computer, shelf, factory, furniture, house, buying
js/goals.js         missions, levels, trophies, album, lucky box, daily gift
js/account.js       log in, sign up, leaderboard page
js/admin.js         admin panel
js/main.js          first visit, home, starting and ending a day, results, character, settings, keys
js/multi.js         Co-op and Versus: lobby, the shared kitchen, rewards
js/net.js           online rooms: Supabase Realtime lobby + WebRTC peer-to-peer links, relay fallback
js/data.js          products, upgrades, events, houses, levels, furniture, ages, balancing
js/meta.js          stars, missions, lucky box, daily streak (pure functions)
js/collect.js       trophies, sticker album, Juragan stars (pure functions)
js/coach.js         Mbok Darmi's speech bubble and spotlight
js/decor.js         furniture in the warung and the drag-and-drop Arrange mode
js/audio.js         synthesized sound effects and music (Web Audio, no files)
js/db.js            IndexedDB wrapper (memory fallback in private modes)
js/leaderboard.js   local + public leaderboard, offline queue, account requests
js/i18n.js          language setting; js/i18n-id.js is the Bahasa Indonesia dictionary
js/config.js        leaderboard URL
js/supabase.min.js  supabase-js (MIT), loaded only when a room is opened
assets/fonts/       Lilita One and Baloo 2 (SIL Open Font License)

Servers
api/scores.js       Vercel function: leaderboard
api/account.js      Vercel function: sign up, log in, online save
lib/api-core.js     accounts, tokens and leaderboard logic shared by both hosts
lib/stores.js       storage: JSON file, Upstash Redis or Vercel Blob
lib/vercel-http.js  request handling for the Vercel functions
lib/scores-core.js  score validation and ranking
server.js           Node static server + API (JSON file)
vercel.json         Vercel settings
test/               engine, data and API tests (npm test)
```
