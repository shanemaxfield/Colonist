// Turns one game's raw event log into a list of steps that can be played back.
// Pure functions only, so this runs in the extension and in Node tests.

import { RESOURCES } from "./board.js";
import { MSG_BUILD_GAME, MSG_STATE_UPDATE } from "./summarize.js";

const GAME_CHANNEL = "130";

// Numbers used in game log entries.
const PIECES = { 0: "road", 2: "settlement", 3: "city" };
const DEV_CARDS = { 11: "a Knight", 12: "a Victory Point card", 13: "Monopoly" };
const AWARDS = { 0: "Longest road", 1: "Largest army" };

// Victory point breakdown keys and what each is worth.
const POINT_VALUES = { 0: 1, 1: 2, 2: 1, 3: 2, 4: 2 }; // settlement, city, VP card, army, road

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Like applyDiff, but returns a new state that shares every unchanged branch
// with the old one, so keeping a state per step stays cheap.
export function applyDiffShared(state, diff) {
  const next = { ...state };
  for (const [key, value] of Object.entries(diff)) {
    next[key] =
      isPlainObject(value) && isPlainObject(state[key]) ? applyDiffShared(state[key], value) : value;
  }
  return next;
}

function cardList(cards) {
  const counts = new Map();
  for (const card of cards || []) {
    const name = RESOURCES[card] || "card";
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  if (counts.size === 0) return "nothing";
  return [...counts.entries()].map(([name, n]) => (n > 1 ? name + " ×" + n : name)).join(", ");
}

function tileName(info) {
  if (!info) return "a tile";
  const resource = RESOURCES[info.tileType] || "tile";
  return info.diceNumber ? resource + " " + info.diceNumber : resource;
}

// One line of text for a game log entry, or null for entries not shown.
export function describeLogEntry(entry, names) {
  const text = (entry && entry.text) || {};
  const who = (color) => names[color] || "Someone";
  const player = who(text.playerColor);

  switch (text.type) {
    case 0:
      return player + " reconnected";
    case 22:
      return player + " disconnected";
    case 1:
      return player + " bought a development card";
    case 4:
      return PIECES[text.pieceEnum] ? player + " placed a " + PIECES[text.pieceEnum] : null;
    case 5:
      return PIECES[text.pieceEnum] ? player + " built a " + PIECES[text.pieceEnum] : null;
    case 10:
      return (
        player + " rolled " + (text.firstDice + text.secondDice) +
        " (" + text.firstDice + " + " + text.secondDice + ")"
      );
    case 11:
      return player + " moved the robber to " + tileName(text.tileInfo);
    case 14:
      return "You stole " + cardList(text.cardEnums) + " from " + player;
    case 15:
      return player + " stole " + cardList(text.cardEnums) + " from you";
    case 16:
      return who(text.playerColorThief) + " stole a card from " + who(text.playerColorVictim);
    case 20:
      return player + " played " + (DEV_CARDS[text.cardEnum] || "a development card");
    case 45:
      return player + " won the game";
    case 47:
      return text.distributionType === 0
        ? player + " received starting resources: " + cardList(text.cardsToBroadcast)
        : player + " got " + cardList(text.cardsToBroadcast);
    case 49:
      return "The robber blocked " + tileName(text.tileInfo);
    case 55:
      return player + " discarded " + cardList(text.cardEnums);
    case 66:
      return AWARDS[text.achievementEnum] ? player + " took " + AWARDS[text.achievementEnum] : null;
    case 86:
      return player + " took " + text.amountStolen + " " + (RESOURCES[text.cardEnum] || "cards") + " with Monopoly";
    case 115:
      return (
        player + " traded " + cardList(text.givenCardEnums) + " to " +
        who(text.acceptingPlayerColor) + " for " + cardList(text.receivedCardEnums)
      );
    case 116:
      return (
        player + " traded " + cardList(text.givenCardEnums) + " to the bank for " +
        cardList(text.receivedCardEnums)
      );
    default:
      return null; // separators, trade offers and kinds not decoded yet
  }
}

// events: one game's messages in the order received.
// Returns null without a snapshot, otherwise
//   { me, players: [{ color, username, isBot }], steps: [{ t, state, lines, changed }] }
// where state is the full game state after the step, lines describe what
// happened, and changed lists the corner and edge indexes built in that step.
export function buildReplay(allEvents) {
  const events = allEvents.filter(
    (event) => event.channel === undefined || event.channel === GAME_CHANNEL
  );
  const first = events.find((event) => event.msgType === MSG_BUILD_GAME);
  if (!first) return null;

  const setup = first.payload || {};
  const players = (setup.playerUserStates || []).map((player) => ({
    color: player.selectedColor,
    username: player.username,
    isBot: !!player.isBot,
  }));
  const order = setup.playOrder || players.map((player) => player.color);
  players.sort((a, b) => order.indexOf(a.color) - order.indexOf(b.color));
  const names = {};
  for (const player of players) names[player.color] = player.username;

  let state = setup.gameState || setup;
  const turnsBefore = (state.currentState && state.currentState.completedTurns) || 0;
  const steps = [
    {
      t: first.t,
      state,
      lines: [turnsBefore > 0 ? "Recording starts part-way through the game" : "Game starts"],
      changed: { corners: [], edges: [] },
    },
  ];

  for (const event of events) {
    if (event === first) continue;

    if (event.msgType === MSG_BUILD_GAME && event.payload) {
      state = event.payload.gameState || event.payload;
      steps.push({ t: event.t, state, lines: ["Rejoined the game"], changed: { corners: [], edges: [] } });
      continue;
    }
    if (event.msgType !== MSG_STATE_UPDATE || !event.payload || !event.payload.diff) continue;

    const diff = event.payload.diff;
    state = applyDiffShared(state, diff);

    const lines = Object.keys(diff.gameLogState || {})
      .sort((a, b) => a - b)
      .map((index) => describeLogEntry(diff.gameLogState[index], names))
      .filter(Boolean);
    const map = diff.mapState || {};
    const changed = {
      corners: Object.keys(map.tileCornerStates || {}).map(Number),
      edges: Object.keys(map.tileEdgeStates || {}).map(Number),
    };
    const visible =
      lines.length > 0 || changed.corners.length > 0 || changed.edges.length > 0 || !!diff.mechanicRobberState;

    if (visible) {
      steps.push({ t: event.t, state, lines, changed });
    } else {
      // Quiet updates (timers, card counts) belong to the step already shown.
      steps[steps.length - 1].state = state;
    }
  }

  return { me: setup.playerColor, players, steps };
}

// What the scoreboard shows for a state: one row per player, plus shared info.
export function scoreboard(state, replay) {
  const rows = replay.players.map((player) => {
    const color = player.color;
    const playerState = (state.playerStates || {})[color] || {};
    const breakdown = playerState.victoryPointsState || {};
    let points = 0;
    for (const [key, count] of Object.entries(breakdown)) points += (POINT_VALUES[key] || 0) * count;

    const dev = ((state.mechanicDevelopmentCardsState || {}).players || {})[color] || {};
    const road = (state.mechanicLongestRoadState || {})[color] || {};
    const army = (state.mechanicLargestArmyState || {})[color] || {};
    const cards = (playerState.resourceCards && playerState.resourceCards.cards) || [];

    const row = {
      color,
      username: player.username,
      isMe: color === replay.me,
      points,
      cards: cards.length,
      developmentCards: ((dev.developmentCards && dev.developmentCards.cards) || []).length,
      knightsPlayed: (dev.developmentCardsUsed || []).filter((card) => card === 11).length,
      roadLength: road.longestRoad || 0,
      longestRoad: road.hasLongestRoad === true,
      largestArmy: army.hasLargestArmy === true,
    };
    if (row.isMe) {
      row.hand = {};
      for (const name of RESOURCES.slice(1)) row.hand[name] = 0;
      for (const card of cards) if (RESOURCES[card] in row.hand) row.hand[RESOURCES[card]] += 1;
    }
    return row;
  });

  const current = state.currentState || {};
  const dice = state.diceState || {};
  return {
    rows,
    turn: (current.completedTurns || 0) + 1,
    currentPlayer: (current.currentTurnPlayerColors || [])[0],
    dice: dice.diceThrown ? [dice.dice1, dice.dice2] : null,
    robberTile: (state.mechanicRobberState || {}).locationTileIndex,
  };
}
