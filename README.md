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

Click the extension's toolbar icon to open it. It currently shows:

- games recorded and finished games won
- all-time resources collected, by type (dice rolls and starting settlements; trades, steals and development cards are not counted)
- win/loss record when you held longest road, largest army, or neither at the end of the game
- most common starting number pattern and resource pattern (from your two starting settlements)
- how many games you started with only 4 different resources
- a list of games, each with **Export** (raw message log as JSON) and **Delete**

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
scripts/
  interceptor.js           — WebSocket patch + MessagePack decoding (page world)
  relay.js                 — Forwards captured messages to the service worker
  background.js            — Service worker: writes messages to IndexedDB
lib/
  db.js                    — IndexedDB storage (games + events)
  board.js                 — Board geometry (which hexes touch a corner)
  summarize.js             — Raw message log -> per-game summary
  stats.js                 — Per-game summaries -> all-time stats
  msgpack.min.js           — Bundled @msgpack/msgpack for browser use
test/                      — Node tests (run against recorded games in test/fixtures)
docs/MAP_DATA_REFERENCE.md — Notes on colonist.io's map data format
board-viewer.html          — Standalone board renderer for the old dump format
```
