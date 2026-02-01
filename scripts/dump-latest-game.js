// Dump the latest game we have: current in-progress OR last completed.
//
// Use this when you just finished a game but "No completed games" — the game
// might still be in current (e.g. you closed the tab before GameEndState was saved).
//
// Run: chrome://extensions/ → Colonist Game Tracker → service worker → Console
// Paste this file, press Enter.

function doDump(dump, label) {
  const json = JSON.stringify(dump, null, 2);
  console.log('=== ' + label + ' ===');
  console.log(json);
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(json).then(
      () => console.log('[Colonist] Dump copied to clipboard. Paste into a file and save as .json'),
      () => console.log('[Colonist] Select the JSON above and copy (Cmd/Ctrl+C), then save as .json')
    );
  } else {
    console.log('[Colonist] Select the JSON above, copy, then paste into a file and save as .json');
  }
}

chrome.storage.local.get(['colonist_current_game', 'colonist_games'], (data) => {
  const current = data.colonist_current_game;
  const games = data.colonist_games ?? [];

  if (current && current.buildGame && current.buildGame.mapState) {
    const dump = {
      meta: {
        startedAt: current.startedAt,
        startedAtReadable: new Date(current.startedAt).toISOString(),
        stateUpdateCount: current.stateUpdates?.length ?? 0,
        resourceEventCount: current.resourceEvents?.length ?? 0,
        source: 'current_game',
      },
      initialLayout: {
        gameSettings: current.buildGame.gameSettings,
        mapState: current.buildGame.mapState,
        playerUserStates: current.buildGame.playerUserStates,
        playOrder: current.buildGame.playOrder,
        playerColor: current.buildGame.playerColor,
        robberState: current.buildGame.robberState,
        playerStates: current.buildGame.playerStates,
      },
      finalPosition: current.endState ?? null,
      lastStateUpdate: current.stateUpdates?.length
        ? current.stateUpdates[current.stateUpdates.length - 1]
        : null,
    };
    doDump(dump, 'LATEST GAME (current in-progress)');
    return;
  }

  if (games.length > 0) {
    const lastGame = games[games.length - 1];
    const dump = {
      meta: {
        startedAt: lastGame.startedAt,
        endedAt: lastGame.endedAt,
        stateUpdateCount: lastGame.stateUpdates?.length ?? 0,
        source: 'completed_games',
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
    doDump(dump, 'LATEST GAME (last completed)');
    return;
  }

  console.log('No game data found (no current game and no completed games).');
});
