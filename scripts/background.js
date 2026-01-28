// Service worker (background script) for the Colonist Game Tracker extension.
// Receives game events from the content script, stores them in chrome.storage.local,
// and optionally forwards them to a Google Sheets webhook.

// ---------- Configuration ----------
// Set your Google Apps Script web app URL here to enable Sheets integration.
const SHEETS_WEBHOOK_URL = ""; // e.g. "https://script.google.com/macros/s/YOUR_ID/exec"

// ---------- Storage keys ----------
const STORAGE_KEY_GAMES = "colonist_games";
const STORAGE_KEY_CURRENT = "colonist_current_game";

// ---------- Logging ----------
const PREFIX = "[Colonist BG]";
function log(...args) {
  console.log(PREFIX, ...args);
}

// ---------- Message handler ----------
chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (!message || !message.type) return;

  log("Received:", message.type);

  switch (message.type) {
    case "BuildGame":
      handleBuildGame(message);
      break;
    case "GameEndState":
      handleGameEnd(message);
      break;
    case "GivePlayerResourcesFromTile":
      handleResourceEvent(message);
      break;
    case "GameStateUpdated":
      handleStateUpdate(message);
      break;
  }
});

// ---------- Event handlers ----------

async function handleBuildGame(message) {
  const gameData = {
    startedAt: message.timestamp,
    buildGame: message.payload,
    resourceEvents: [],
    stateUpdates: [],
    endState: null,
  };

  // Store as current in-progress game
  await chrome.storage.local.set({ [STORAGE_KEY_CURRENT]: gameData });
  log("New game started, initial state saved");

  // Send to Sheets
  sendToSheets({ event: "BuildGame", data: message.payload, timestamp: message.timestamp });
}

async function handleGameEnd(message) {
  const result = await chrome.storage.local.get(STORAGE_KEY_CURRENT);
  const currentGame = result[STORAGE_KEY_CURRENT];

  if (currentGame) {
    currentGame.endState = message.payload;
    currentGame.endedAt = message.timestamp;

    // Move to completed games list
    const gamesResult = await chrome.storage.local.get(STORAGE_KEY_GAMES);
    const games = gamesResult[STORAGE_KEY_GAMES] || [];
    games.push(currentGame);

    // Keep last 50 games to avoid storage limits
    if (games.length > 50) {
      games.splice(0, games.length - 50);
    }

    await chrome.storage.local.set({
      [STORAGE_KEY_GAMES]: games,
      [STORAGE_KEY_CURRENT]: null,
    });

    log("Game ended, saved to completed games. Total stored:", games.length);
  }

  sendToSheets({ event: "GameEndState", data: message.payload, timestamp: message.timestamp });
}

async function handleResourceEvent(message) {
  const result = await chrome.storage.local.get(STORAGE_KEY_CURRENT);
  const currentGame = result[STORAGE_KEY_CURRENT];

  if (currentGame) {
    currentGame.resourceEvents.push({
      data: message.payload,
      timestamp: message.timestamp,
    });

    // Cap resource events to prevent storage bloat
    if (currentGame.resourceEvents.length > 500) {
      currentGame.resourceEvents.splice(0, currentGame.resourceEvents.length - 500);
    }

    await chrome.storage.local.set({ [STORAGE_KEY_CURRENT]: currentGame });
  }
}

async function handleStateUpdate(message) {
  const result = await chrome.storage.local.get(STORAGE_KEY_CURRENT);
  const currentGame = result[STORAGE_KEY_CURRENT];

  if (currentGame) {
    currentGame.stateUpdates.push({
      data: message.payload,
      timestamp: message.timestamp,
    });

    // Cap state updates
    if (currentGame.stateUpdates.length > 500) {
      currentGame.stateUpdates.splice(0, currentGame.stateUpdates.length - 500);
    }

    await chrome.storage.local.set({ [STORAGE_KEY_CURRENT]: currentGame });
  }
}

// ---------- Google Sheets integration ----------

async function sendToSheets(payload) {
  if (!SHEETS_WEBHOOK_URL) return;

  try {
    const response = await fetch(SHEETS_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      log("Sheets webhook error:", response.status, response.statusText);
    } else {
      log("Sent to Sheets:", payload.event);
    }
  } catch (e) {
    log("Sheets webhook fetch failed:", e.message);
  }
}

log("Background service worker started");
