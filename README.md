# Colonist Game Tracker — Chrome Extension

Records your games on [colonist.io](https://colonist.io) and shows personal stats. Everything is stored locally in the browser; nothing is sent anywhere.

## How It Works

1. **interceptor.js** runs in the page at `document_start`, patches `WebSocket` before colonist.io connects, and decodes the MessagePack messages.
2. **relay.js** forwards each message of the current game to the extension's service worker.
3. **background.js** writes every message to IndexedDB, in order, with no cap on game length.
4. **stats.html** turns each game's message log into a summary and shows all-time stats.

Game messages arrive on channel `130` as `{ id: "130", data: { type, payload } }`. Every message on that channel is stored; these types are used so far:

| Type | Meaning |
|---|---|
| `4` | Full snapshot: board layout, players, settings |
| `91` | State update: a partial `diff` of the game state |
| `28` | Resources handed out: `[{ owner, tileIndex, distributionType, card }]` (`distributionType` 0 = starting settlement, 1 = dice roll) |
| `45` | Game over: `endGameState` with each player's rank, win flag and victory points |

## Installation (Developer Mode)

1. Clone this repo
2. Open `chrome://extensions/` in Chrome
3. Enable **Developer mode** (top-right toggle)
4. Click **Load unpacked** and select this project folder
5. Open [colonist.io](https://colonist.io) and play a game

After updating the code, click the reload icon on the extension card and refresh any open colonist.io tab.

## Stats page

Click the extension's toolbar icon to open it. The dashboard is a set of widgets, and each one can be clicked to drill down:

**widget → breakdown → games in one group → a single game**

For example: *Different resources at the start* → *5 of 5* → the games where you started on all five resources → one of those games. Every breakdown shows games, wins, losses and win rate per group. The browser's back button and the breadcrumb trail both work.

Widgets:

- **Resources collected**: totals, average per game and best game per resource; click a resource to rank games by it. Counts dice rolls and starting settlements, not trades, steals or development cards.
- **Different resources at the start**: how many of the five resources your two starting settlements touched.
- **Resources missing at the start**: which resources they did not touch.
- **Starting numbers** and **Starting resources**: the patterns around your two starting settlements.
- **Award held at the end**: longest road, largest army, both or neither.
- **Results**: won, lost, not finished.

A game page shows the result, award, length, starting settlements, resources collected and players, with **Export** (raw message log as JSON) and **Delete**.

### Replay

The stats page has two tabs. **Overview** shows the base totals: games, won and lost, resources collected, awards held (at the end and at any point) and your development cards drawn and played by type. **Analytics** shows win rates by how you started (resources missing, starting numbers), by the board (ports you built on, where the desert was) and by development cards played. Every card opens the games behind it.

**Watch replay** on a game page steps through the game: an illustrated board (terrain tiles, number tokens, ports, robber, roads, settlements and cities), a panel per player (victory points, cards, development cards, knights, road length, awards), the last roll, your hand as cards, and an event log. The artwork is drawn for this project; none of it is taken from colonist.io. Step with the buttons, the slider, the arrow keys, or by clicking a log line; space plays and pauses. Pieces placed in the current step are highlighted.

Opponents' cards are hidden by the server, so only their counts are shown; your own hand is shown in full. A game joined part-way replays from the point recording began.

To add a widget, add an entry to `DIMENSIONS` in `lib/stats.js`; the breakdown, group and dashboard views are generated from it.

**Export all data** downloads every recorded game. **Import data** loads an export file back in, skipping games that are already recorded; use the pair to back up your data or move it to another browser.

A game only counts as won or lost once its end screen has been reached. Games joined part-way (for example after a page reload that missed the start) only include resources from that point on, and their start shows as "Unknown" if you already had more than two buildings.

## Verify It Works

1. Open DevTools on colonist.io (`F12`)
2. In the **Console**, look for `[Colonist Tracker] WebSocket interceptor installed`
3. Start a game — you should see `[Colonist Tracker] Tracking game ...`
4. Open the stats page; the game is listed with a growing message count

For a log of every captured message, run this in the colonist.io console and reload:

```js
localStorage.setItem("colonistTrackerDebug", "1");
```

## Tests

```bash
npm test
```

## Project Structure

```
manifest.json              — Chrome extension manifest (V3)
stats.html, stats.js       — Stats page
replay-view.js             — Replay board, controls and event log
scripts/
  interceptor.js           — WebSocket patch + MessagePack decoding (page world)
  relay.js                 — Forwards captured messages to the service worker
  background.js            — Service worker: writes messages to IndexedDB
lib/
  db.js                    — IndexedDB storage (games + events)
  board.js                 — Board geometry (which hexes touch a corner)
  summarize.js             — Raw message log -> per-game summary
  replay.js                — Raw message log -> replay steps and scoreboard
  stats.js                 — Per-game summaries -> all-time stats
  msgpack.min.js           — Bundled @msgpack/msgpack for browser use
test/                      — Node tests (run against recorded games in test/fixtures)
docs/MAP_DATA_REFERENCE.md — Notes on colonist.io's map data format
board-viewer.html          — Standalone board renderer for the old dump format
```
