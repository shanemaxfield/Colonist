// Turns one game's raw event log into a compact summary record.
// Pure functions only, so this runs in the extension and in Node tests.

import { cornerPoint, edgePoints, hexesAtCorner, RESOURCES } from "./board.js";

// Bump when the summary shape or logic changes, so cached summaries are rebuilt.
export const SUMMARY_VERSION = 5;

// Message types seen inside colonist.io's game channel.
export const MSG_BUILD_GAME = 4; // full snapshot of the game
export const MSG_STATE_UPDATE = 91; // { diff, timeLeftInState }
export const MSG_RESOURCES = 28; // [{ owner, tileIndex, distributionType, card }]
export const MSG_GAME_END = 45; // { endGameState }

const GAME_CHANNEL = "130";
const FROM_STARTING_SETTLEMENT = 0; // distributionType values in MSG_RESOURCES
const FROM_DICE_ROLL = 1;

// Keys of a player's victory point breakdown at the end of the game.
const VP_LARGEST_ARMY = "3";
const VP_LONGEST_ROAD = "4";

const PRODUCING = RESOURCES.slice(1);

// Development card numbers. 14 and 15 were told apart from recorded games:
// playing 15 is followed by taking two cards from the bank.
export const DEV_CARDS = {
  11: "knight",
  12: "victoryPoint",
  13: "monopoly",
  14: "roadBuilding",
  15: "yearOfPlenty",
};
export const DEV_CARD_NAMES = Object.values(DEV_CARDS);

const LOG_ACHIEVEMENT = 66; // { playerColor, achievementEnum }
const ACHIEVEMENT_LONGEST_ROAD = 0;
const ACHIEVEMENT_LARGEST_ARMY = 1;

function emptyDevCounts() {
  const counts = {};
  for (const name of DEV_CARD_NAMES) counts[name] = 0;
  return counts;
}

// My development cards: those played, and those bought (played plus still in
// hand). My own hand is sent face up, so the types are known.
function describeDevCards(state, me) {
  const mine = ((state.mechanicDevelopmentCardsState || {}).players || {})[me];
  if (!mine) return null;
  const played = emptyDevCounts();
  const bought = emptyDevCounts();
  for (const card of mine.developmentCardsUsed || []) {
    const name = DEV_CARDS[card];
    if (name) { played[name] += 1; bought[name] += 1; }
  }
  for (const card of (mine.developmentCards && mine.developmentCards.cards) || []) {
    const name = DEV_CARDS[card];
    if (name) bought[name] += 1;
  }
  return { bought, played };
}

// Ports I have a settlement or city on: { generic, resources: [names] }.
// A port belongs to the two corners at the ends of its edge.
function describePorts(state, me) {
  const map = state.mapState || {};
  const mine = Object.values(map.tileCornerStates || {})
    .filter((corner) => corner && corner.owner === me)
    .map(cornerPoint);
  const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 0.01;
  let generic = false;
  const resources = [];
  for (const port of Object.values(map.portEdgeStates || {})) {
    if (!edgePoints(port).some((end) => mine.some((corner) => near(corner, end)))) continue;
    if (port.type === 1) generic = true;
    else {
      const name = RESOURCES[port.type - 1];
      if (name && !resources.includes(name)) resources.push(name);
    }
  }
  resources.sort((a, b) => PRODUCING.indexOf(a) - PRODUCING.indexOf(b));
  return { generic, resources };
}

// Where the desert sits: "centre", "inner" (the ring around the centre) or
// "coast" (the outer ring). Null if the board has no single desert.
function describeDesert(state) {
  const deserts = Object.values((state.mapState || {}).tileHexStates || {}).filter((hex) => hex.type === 0);
  if (deserts.length !== 1) return null;
  const { x, y } = deserts[0];
  const distance = (Math.abs(x) + Math.abs(y) + Math.abs(x + y)) / 2;
  return distance === 0 ? "centre" : distance === 1 ? "inner" : "coast";
}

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
    z: map.tileCornerStates[index].z,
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

  // The same information kept per settlement, e.g. "3-6-9+3-4-8" and
  // "wood-brick-ore+sheep-wheat". Order within and between settlements is
  // fixed so that equal starts give equal strings.
  const perSettlement = (describe, order) =>
    settlements
      .map((settlement) =>
        settlement.hexes.filter((hex) => PRODUCING.includes(hex.resource)).map(describe).sort(order).join("-"))
      .sort()
      .join("+");
  const numberShape = perSettlement((hex) => hex.number, (a, b) => a - b);
  const resourceShape = perSettlement((hex) => hex.resource, (a, b) => PRODUCING.indexOf(a) - PRODUCING.indexOf(b));

  return {
    settlements,
    numbers,
    resources,
    distinctResources: present.length,
    numberShape,
    resourceShape,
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

  // Whether I held each award at any point we saw.
  const everHeld = { longestRoad: false, largestArmy: false };
  const noteAwards = () => {
    if (((state.mechanicLongestRoadState || {})[me] || {}).hasLongestRoad === true) everHeld.longestRoad = true;
    if (((state.mechanicLargestArmyState || {})[me] || {}).hasLargestArmy === true) everHeld.largestArmy = true;
  };
  noteAwards();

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
      noteAwards();
    } else if (event.msgType === MSG_STATE_UPDATE && event.payload && event.payload.diff) {
      const diff = event.payload.diff;
      const cornerDiff = (diff.mapState && diff.mapState.tileCornerStates) || {};
      for (const [index, change] of Object.entries(cornerDiff)) {
        if (change && change.owner === me && !placements.includes(index)) {
          placements.push(index);
        }
      }
      applyDiff(state, diff);
      noteAwards();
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

  // The game log also records awards won before we started watching.
  for (const entry of Object.values(state.gameLogState || {})) {
    const text = entry && entry.text;
    if (!text || text.type !== LOG_ACHIEVEMENT || text.playerColor !== me) continue;
    if (text.achievementEnum === ACHIEVEMENT_LONGEST_ROAD) everHeld.longestRoad = true;
    if (text.achievementEnum === ACHIEVEMENT_LARGEST_ARMY) everHeld.largestArmy = true;
  }
  if (result) {
    if (result.longestRoad) everHeld.longestRoad = true;
    if (result.largestArmy) everHeld.largestArmy = true;
  }

  // The first two settlements are the starting ones. That is only certain if
  // we did not join with more than two already on the board.
  const startKnown = placements.length >= 2 && alreadyBuilt.length <= 2;
  const settings = setup.gameSettings || {};
  const lastEvent = events[events.length - 1];

  // "bot" when every opponent is a bot, "ranked" when the game says so,
  // otherwise "casual".
  const opponents = (setup.playerUserStates || []).filter((player) => player.selectedColor !== me);
  const mode =
    opponents.length > 0 && opponents.every((player) => player.isBot)
      ? "bot"
      : (setup.gameDetails || {}).isRanked === true
        ? "ranked"
        : "casual";

  return {
    version: SUMMARY_VERSION,
    settingsId: settings.id || null,
    mode,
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
    everHeld,
    devCards: describeDevCards(state, me),
    ports: describePorts(state, me),
    desert: describeDesert(state),
    messageTypes,
  };
}
