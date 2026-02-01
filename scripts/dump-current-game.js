// Dump current in-progress game (initial layout + latest state)
//
// Use this when you're in a game but haven't finished yet.
// Run: chrome://extensions/ → Colonist Game Tracker → service worker → Console
// Paste this file, press Enter.
//
// Output: initialLayout (mapState, etc.) and lastStateUpdate.
// finalPosition will be null until the game ends.

chrome.storage.local.get('colonist_current_game', (data) => {
  const game = data.colonist_current_game;
  if (!game) {
    console.log('No current game. Start a game on colonist.io first.');
    return;
  }

  const dump = {
    meta: {
      startedAt: game.startedAt,
      startedAtReadable: new Date(game.startedAt).toISOString(),
      stateUpdateCount: game.stateUpdates?.length ?? 0,
      resourceEventCount: game.resourceEvents?.length ?? 0,
    },
    initialLayout: {
      gameSettings: game.buildGame?.gameSettings,
      mapState: game.buildGame?.mapState,
      playerUserStates: game.buildGame?.playerUserStates,
      playOrder: game.buildGame?.playOrder,
      playerColor: game.buildGame?.playerColor,
      robberState: game.buildGame?.robberState,
      playerStates: game.buildGame?.playerStates,
    },
    finalPosition: game.endState ?? null,
    lastStateUpdate: game.stateUpdates?.length
      ? game.stateUpdates[game.stateUpdates.length - 1]
      : null,
  };

  console.log('=== CURRENT GAME DUMP ===');
  console.log(JSON.stringify(dump, null, 2));
});
