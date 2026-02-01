// Clear the current in-progress game so the next BuildGame is guaranteed fresh.
//
// Run in: chrome://extensions/ → Colonist Game Tracker → "service worker" → Console
//
// After running:
// 1. Reload the colonist.io tab (or open a new game).
// 2. When the new game loads, BuildGame will be the first event and you'll only have that game's data.

chrome.storage.local.remove("colonist_current_game", function () {
  console.log("[Colonist] Current game cleared. Next game you start/join will be stored as fresh data.");
});
