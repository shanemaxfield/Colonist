// Dump last completed game (initial layout + final position)
//
// How to run:
// 1. Go to chrome://extensions/
// 2. Find "Colonist Game Tracker" → click "service worker"
// 3. Open Console tab, paste this entire file, press Enter
//
// Output: JSON dump of the most recent completed game:
//   - meta (startedAt, endedAt, stateUpdateCount)
//   - initialLayout (mapState, gameSettings, players, etc.)
//   - finalPosition (endState from server)

chrome.storage.local.get('colonist_games', (data) => {
  const games = data.colonist_games ?? [];
  if (games.length === 0) {
    console.log('No completed games. Try dump-latest-game.js — your game may still be in "current game" (e.g. if you closed the tab before the game ended).');
    return;
  }

  const lastGame = games[games.length - 1];
  const dump = {
    meta: {
      startedAt: lastGame.startedAt,
      endedAt: lastGame.endedAt,
      stateUpdateCount: lastGame.stateUpdates?.length ?? 0,
    },
    initialLayout: {
      gameSettings: lastGame.buildGame?.gameSettings,
      mapState: lastGame.buildGame?.mapState,
      playerUserStates: lastGame.buildGame?.playerUserStates,
      playOrder: lastGame.buildGame?.playOrder,
      playerColor: lastGame.buildGame?.playerColor,
      robberState: lastGame.buildGame?.robberState,
      playerStates: lastGame.buildGame?.playerStates,
    },
    finalPosition: lastGame.endState,
  };

  const json = JSON.stringify(dump, null, 2);
  console.log('=== LAST COMPLETED GAME DUMP ===');
  console.log(json);

  // Try to copy to clipboard so you can paste into a file and save as .json
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(json).then(
      () => console.log('[Colonist] Dump copied to clipboard. Paste into a text file and save as .json'),
      () => console.log('[Colonist] Copy failed. Select the JSON above, copy (Cmd/Ctrl+C), then paste into a file and save as .json')
    );
  } else {
    console.log('[Colonist] Select the JSON above, copy (Cmd/Ctrl+C), then paste into a file and save as .json');
  }
});
