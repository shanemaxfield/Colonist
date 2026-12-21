// Turns one game's raw event log into a compact summary record.
// Pure functions only, so this runs in the extension and in Node tests.

import { hexesAtCorner, RESOURCES } from "./board.js";

// Bump when the summary shape or logic changes, so cached summaries are rebuilt.
export const SUMMARY_VERSION = 2;

// Message types seen inside colonist.io's game channel.
export const MSG_BUILD_GAME = 4; // full snapshot of the game
export const MSG_STATE_UPDATE = 91; // { diff, timeLeftInState }
export const MSG_RESOURCES = 28; // [{ owner, tileIndex, distributionType, card }]
export const MSG_GAME_END = 45; // { endGameState }

const GAME_CHANNEL = "130";
const FROM_STARTING_SETTLEMENT = 0; // distributionType values in MSG_RESOURCES
const FROM_DICE_ROLL = 1;

// Keys of a player's victory point breakdown at the end of the game.
const VP_LARGEST_ARMY = "3"; // seen in a recorded game
const VP_LONGEST_ROAD = "4"; // assumed to follow largest army; not seen yet

const PRODUCING = RESOURCES.slice(1);

function emptyCounts() {
  const counts = {};
  for (const name of PRODUCING) counts[name] = 0;
  return counts;
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// State updates are partial objects keyed the same way as the full state.
export function applyDiff(target, diff) {
  for (const [key, value] of Object.entries(diff)) {
    if (isPlainObject(value) && isPlainObject(target[key])) {
      applyDiff(target[key], value);
    } else {
      target[key] = clone(value);
    }
  }
  return target;
}

function myCorners(state, me) {
  const corners = (state.mapState && state.mapState.tileCornerStates) || {};
  return Object.keys(corners).filter((index) => corners[index].owner === me);
}

function describeStart(cornerIndexes, state) {
  const map = state.mapState || {};
  const settlements = cornerIndexes.map((index) => ({
    corner: Number(index),
    hexes: hexesAtCorner(map.tileCornerStates[index], map.tileHexStates),
  }));

  const numbers = [];
  const resources = emptyCounts();
  for (const settlement of settlements) {
    for (const hex of settlement.hexes) {
      if (!PRODUCING.includes(hex.resource)) continue;
      numbers.push(hex.number);
      resources[hex.resource] += 1;
    }
  }
  numbers.sort((a, b) => a - b);

  const present = PRODUCING.filter((name) => resources[name] > 0);
  return {
    settlements,
    numbers,
    resources,
    distinctResources: present.length,
    numberPattern: numbers.join("-"),
    resourcePattern: present
      .map((name) => (resources[name] > 1 ? name + " x" + resources[name] : name))
      .join(", "),
  };
}

// events: [{ t, msgType, payload }] in the order they were received.
// Returns null when the log has no full snapshot to start from.
export function summarizeGame(allEvents) {
  // Older recordings also hold lobby and heartbeat messages from other channels.
  const events = allEvents.filter(
    (event) => event.channel === undefined || event.channel === GAME_CHANNEL
  );
  const first = events.find((event) => event.msgType === MSG_BUILD_GAME);
  if (!first) return null;

  const setup = first.payload || {};
  const me = setup.playerColor;
  const state = clone(setup.gameState || setup);

  // Corners I own, in the order I got them. Anything already on the board in
  // the first snapshot has no known order.
  const alreadyBuilt = myCorners(state, me);
  const placements = [...alreadyBuilt];

  const recordedFromStart =
    alreadyBuilt.length === 0 && !(state.currentState && state.currentState.completedTurns > 0);

  const fromRolls = emptyCounts();
  const fromStart = emptyCounts();
  let endGame = null;

  const messageTypes = {};
  for (const event of events) {
    const label = String(event.msgType);
    messageTypes[label] = (messageTypes[label] || 0) + 1;
    if (event === first) continue;

    if (event.msgType === MSG_BUILD_GAME && event.payload) {
      // A reconnect sends a fresh snapshot of the same game.
      const snapshot = clone(event.payload.gameState || event.payload);
      for (const key of Object.keys(state)) delete state[key];
      Object.assign(state, snapshot);
      for (const index of myCorners(state, me)) {
        if (!placements.includes(index)) placements.push(index);
      }
    } else if (event.msgType === MSG_STATE_UPDATE && event.payload && event.payload.diff) {
      const diff = event.payload.diff;
      const cornerDiff = (diff.mapState && diff.mapState.tileCornerStates) || {};
      for (const [index, change] of Object.entries(cornerDiff)) {
        if (change && change.owner === me && !placements.includes(index)) {
          placements.push(index);
        }
      }
      applyDiff(state, diff);
    } else if (event.msgType === MSG_RESOURCES && Array.isArray(event.payload)) {
      for (const gain of event.payload) {
        const name = RESOURCES[gain.card];
        if (gain.owner !== me || !PRODUCING.includes(name)) continue;
        if (gain.distributionType === FROM_DICE_ROLL) fromRolls[name] += 1;
        else if (gain.distributionType === FROM_STARTING_SETTLEMENT) fromStart[name] += 1;
      }
    } else if (event.msgType === MSG_GAME_END && event.payload && event.payload.endGameState) {
      endGame = event.payload.endGameState;
    }
  }

  // Result and awards are only final once the end-of-game message has arrived.
  let result = null;
  if (endGame) {
    const mine = (endGame.players && endGame.players[me]) || {};
    const points = mine.victoryPoints || {};
    const army = (state.mechanicLargestArmyState || {})[me] || {};
    const road = (state.mechanicLongestRoadState || {})[me] || {};
    result = {
      won: mine.winningPlayer === true,
      rank: mine.rank || null,
      largestArmy: army.hasLargestArmy === true || points[VP_LARGEST_ARMY] > 0,
      longestRoad: road.hasLongestRoad === true || points[VP_LONGEST_ROAD] > 0,
      durationMs: endGame.gameDurationInMS || null,
      turns: endGame.totalTurnCount || null,
    };
  }

  // The first two settlements are the starting ones. That is only certain if
  // we did not join with more than two already on the board.
  const startKnown = placements.length >= 2 && alreadyBuilt.length <= 2;
  const settings = setup.gameSettings || {};
  const lastEvent = events[events.length - 1];

  return {
    version: SUMMARY_VERSION,
    settingsId: settings.id || null,
    startedAt: first.t,
    lastEventAt: lastEvent.t,
    me,
    players: (setup.playerUserStates || []).map((player) => ({
      color: player.selectedColor,
      username: player.username,
      isBot: !!player.isBot,
    })),
    playOrder: setup.playOrder || null,
    victoryPointsToWin: settings.victoryPointsToWin || null,
    recordedFromStart,
    start: startKnown ? describeStart(placements.slice(0, 2), state) : null,
    resources: { fromRolls, fromStart },
    result,
    messageTypes,
  };
}
