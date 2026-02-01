# Colonist Game Tracker — Chrome Extension

Intercepts WebSocket data from [colonist.io](https://colonist.io) to capture game data for analysis.

## How It Works

1. **inject.js** (content script) injects the interceptor into the page at `document_start`
2. **interceptor.js** patches `WebSocket` before colonist.io connects, decodes MessagePack messages, and fires `CustomEvent`s back to the content script
3. **inject.js** forwards those events to the background service worker via `chrome.runtime.sendMessage`
4. **background.js** stores game data in `chrome.storage.local` and optionally POSTs to a Google Sheets webhook

### Tracked Events

| Event | Description |
|---|---|
| `BuildGame` | Full board layout, players, settings at game start |
| `GameEndState` | Game outcome |
| `GivePlayerResourcesFromTile` | Resource production per dice roll |
| `GameStateUpdated` | Ongoing state changes |

## Installation (Developer Mode)

1. Clone this repo
2. Open `chrome://extensions/` in Chrome
3. Enable **Developer mode** (top-right toggle)
4. Click **Load unpacked** and select this project folder
5. Navigate to [colonist.io](https://colonist.io) and start a game

## Collecting fresh data

To make sure you're only collecting data from a **new** game:

1. **Clear current game**  
   Open `chrome://extensions/` → find **Colonist Game Tracker** → click **"service worker"** (link opens the extension console). In that console, paste and run the contents of `scripts/clear-current-game.js`, or run:
   ```js
   chrome.storage.local.remove("colonist_current_game", () => console.log("Current game cleared."));
   ```
2. **Start or join a new game**  
   Reload colonist.io (or open a new match). When the game loads, the first event is `BuildGame`, and that becomes the only data in `colonist_current_game`.
3. **Optional check**  
   After the game has started, run `scripts/dump-current-game.js` in the service worker console and confirm `meta.startedAtReadable` and `initialLayout.gameSettings.id` match the game you just joined.

## Verify It Works

1. Open DevTools on colonist.io (`F12`)
2. In the **Console**, look for `[Colonist Tracker] WebSocket interceptor installed`
3. Start a game — you should see `[Colonist Tracker] Event: BuildGame ...` in the console
4. To inspect stored data: in the DevTools console on the extension's service worker, run:
   ```js
   chrome.storage.local.get(null, data => console.log(data));
   ```

## Google Sheets Integration (Optional)

1. Open [Google Apps Script](https://script.google.com)
2. Create a new project, paste the contents of `scripts/google-apps-script.js`
3. Deploy as **Web App** (Execute as: Me, Access: Anyone)
4. Copy the web app URL
5. Paste it into `scripts/background.js` as the `SHEETS_WEBHOOK_URL` value
6. Reload the extension

## Project Structure

```
manifest.json              — Chrome extension manifest (V3)
scripts/
  inject.js                — Content script, injects interceptor into page
  interceptor.js           — WebSocket monkey-patch + MessagePack decoder
  background.js            — Service worker: storage + Sheets webhook
  clear-current-game.js    — Run in service worker console to clear current game (fresh data)
  dump-current-game.js     — Run in service worker console to dump in-progress game JSON
  dump-last-game.js        — Run in service worker console to dump last completed game
  google-apps-script.js    — Google Apps Script code (deploy separately)
lib/
  msgpack.min.js           — Bundled @msgpack/msgpack for browser use
```
