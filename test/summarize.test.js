import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { hexesAtCorner } from "../lib/board.js";
import { summarizeGame, applyDiff, MSG_BUILD_GAME, MSG_STATE_UPDATE } from "../lib/summarize.js";
import { breakdown, findDimension, record, resourceTotals } from "../lib/stats.js";

const dump = JSON.parse(readFileSync(new URL("../sample-game-dump.json", import.meta.url)));
const layout = dump.initialLayout;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test("corners touch the right number of hexes on a standard board", () => {
  const counts = { 1: 0, 2: 0, 3: 0 };
  for (const corner of Object.values(layout.mapState.tileCornerStates)) {
    counts[hexesAtCorner(corner, layout.mapState.tileHexStates).length] += 1;
  }
  assert.deepEqual(counts, { 1: 18, 2: 12, 3: 24 });
});

test("applyDiff merges nested objects and replaces arrays", () => {
  const state = { a: { b: 1, c: [1, 2] }, d: 4 };
  applyDiff(state, { a: { c: [3] }, e: { f: 1 } });
  assert.deepEqual(state, { a: { b: 1, c: [3] }, d: 4, e: { f: 1 } });
});

test("summarizes a game joined after setup", () => {
  const summary = summarizeGame([
    { t: 1000, msgType: MSG_BUILD_GAME, payload: clone(layout) },
    { t: 2000, msgType: MSG_STATE_UPDATE, payload: dump.lastStateUpdate.data },
  ]);

  assert.equal(summary.me, 5);
  assert.equal(summary.settingsId, "brick9887");
  assert.equal(summary.players.length, 4);
  assert.equal(summary.lastEventAt, 2000);
  assert.deepEqual(summary.start.numbers, [3, 4, 5, 6, 8, 9]);
  assert.deepEqual(summary.start.resources, { wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 2 });
  assert.equal(summary.start.distinctResources, 5);
  assert.equal(summary.start.numberPattern, "3-4-5-6-8-9");
  assert.deepEqual(summary.messageTypes, { 4: 1, 91: 1 });
});

test("takes the first two placements as the start in a game watched from the beginning", () => {
  const empty = clone(layout);
  for (const corner of Object.values(empty.mapState.tileCornerStates)) {
    delete corner.owner;
    delete corner.buildingType;
  }
  const place = (t, index, owner) => ({
    t,
    msgType: MSG_STATE_UPDATE,
    payload: { diff: { mapState: { tileCornerStates: { [index]: { owner, buildingType: 1 } } } } },
  });

  const summary = summarizeGame([
    { t: 1, msgType: MSG_BUILD_GAME, payload: empty },
    place(2, 2, 2),
    place(3, 18, 5), // wheat 4, wheat 8, sheep 3
    place(4, 14, 5), // ore 9, wheat 4, sheep 6
    place(5, 33, 5), // a later settlement, not part of the start
  ]);

  assert.deepEqual(summary.start.settlements.map((s) => s.corner), [18, 14]);
  assert.deepEqual(summary.start.numbers, [3, 4, 4, 6, 8, 9]);
  assert.equal(summary.start.distinctResources, 3);
  assert.equal(summary.start.resourcePattern, "sheep x2, wheat x3, ore");
});

test("does not guess the start when joining with more than two buildings", () => {
  const late = clone(layout);
  late.mapState.tileCornerStates["0"].owner = 5;
  late.mapState.tileCornerStates["0"].buildingType = 1;
  const summary = summarizeGame([{ t: 1, msgType: MSG_BUILD_GAME, payload: late }]);
  assert.equal(summary.start, null);
});

test("returns null without a snapshot", () => {
  assert.equal(summarizeGame([{ t: 1, msgType: MSG_STATE_UPDATE, payload: { diff: {} } }]), null);
});

const recorded = JSON.parse(
  readFileSync(new URL("./fixtures/recorded-games.json", import.meta.url))
).games;
const gameNamed = (prefix) => recorded.find((game) => game.key.startsWith(prefix)).events;

test("real game recorded from the first placement to the end", () => {
  const events = gameNamed("brick4235");
  const summary = summarizeGame(events);

  assert.equal(summary.recordedFromStart, true);
  assert.deepEqual(summary.start.settlements.map((s) => s.corner), [41, 53]);
  // The second settlement's hexes match the starting cards the server gave out.
  assert.deepEqual(summary.start.settlements[1].hexes.map((hex) => hex.index).sort(), [16, 17, 18]);
  assert.equal(summary.start.numberPattern, "5-5-6-9-10-11");
  assert.equal(summary.start.distinctResources, 4);
  assert.deepEqual(summary.resources.fromStart, { wood: 0, brick: 0, sheep: 1, wheat: 1, ore: 1 });
  assert.deepEqual(summary.resources.fromRolls, { wood: 3, brick: 14, sheep: 11, wheat: 19, ore: 13 });
  assert.deepEqual(summary.result, {
    won: true,
    rank: 1,
    largestArmy: false,
    longestRoad: true,
    durationMs: 778914,
    turns: 61,
  });

  // Our count agrees with the game's own end-of-game income figure.
  const end = events.find((event) => event.msgType === 45).payload.endGameState;
  const counted = [summary.resources.fromRolls, summary.resources.fromStart]
    .flatMap((counts) => Object.values(counts))
    .reduce((sum, n) => sum + n, 0);
  assert.equal(counted, end.resourceStats[summary.me].rollingIncome);
});

test("real game joined late and played to the end", () => {
  const summary = summarizeGame(gameNamed("ore8849"));

  assert.equal(summary.recordedFromStart, false);
  assert.equal(summary.start, null);
  assert.deepEqual(summary.resources.fromRolls, { wood: 4, brick: 0, sheep: 6, wheat: 3, ore: 4 });
  assert.deepEqual(summary.result, {
    won: true,
    rank: 1,
    largestArmy: true,
    longestRoad: false,
    durationMs: 837765,
    turns: 45,
  });
});

test("ignores messages from other channels", () => {
  const events = gameNamed("brick4235");
  const noise = { t: 1, channel: "136", msgType: null, payload: { timestamp: 1 } };
  assert.deepEqual(summarizeGame([noise, ...events, noise]), summarizeGame(events));
});

function fakeGame(key, { start, result, wood = 0 }) {
  return {
    key,
    summary: {
      start,
      result,
      resources: { fromRolls: { wood }, fromStart: { wood: start ? 1 : 0 } },
    },
  };
}
const startWith = (distinctResources, numberPattern, missing = []) => ({
  distinctResources,
  numberPattern,
  resourcePattern: "pattern " + distinctResources,
  resources: Object.fromEntries(
    ["wood", "brick", "sheep", "wheat", "ore"].map((name) => [name, missing.includes(name) ? 0 : 1])
  ),
});
const won = (extra = {}) => ({ won: true, longestRoad: false, largestArmy: false, ...extra });
const lost = (extra = {}) => ({ won: false, longestRoad: false, largestArmy: false, ...extra });

const sampleGames = [
  fakeGame("a", { start: startWith(5, "3-4-5"), result: won({ longestRoad: true }), wood: 5 }),
  fakeGame("b", { start: startWith(4, "3-4-5", ["wood"]), result: lost({ longestRoad: true, largestArmy: true }), wood: 2 }),
  fakeGame("c", { start: startWith(4, "6-8", ["ore"]), result: lost() }),
  fakeGame("d", { start: startWith(5, "6-8"), result: null }),
  fakeGame("e", { start: null, result: won({ largestArmy: true }), wood: 3 }),
  { key: "f", summary: null },
];

test("record counts only finished games as wins or losses", () => {
  assert.deepEqual(record(sampleGames), { games: 6, finished: 4, wins: 2, losses: 2 });
});

test("breaks games down by resources at the start", () => {
  const { rows, counted, excluded } = breakdown(sampleGames, findDimension("distinct"));

  assert.equal(counted, 4);
  assert.equal(excluded, 2);
  assert.deepEqual(rows.map((row) => row.label), ["5 of 5", "4 of 5"]);
  assert.deepEqual(rows[0].games.map((game) => game.key), ["a", "d"]);
  assert.deepEqual(
    { finished: rows[1].finished, wins: rows[1].wins, losses: rows[1].losses },
    { finished: 2, wins: 0, losses: 2 }
  );
});

test("breaks games down by missing resource, award and result", () => {
  const labels = (id) =>
    breakdown(sampleGames, findDimension(id)).rows.map((row) => [row.label, row.games.length]);

  assert.deepEqual(labels("missing"), [["Nothing missing", 2], ["No ore", 1], ["No wood", 1]]);
  assert.deepEqual(labels("award"), [["Longest road", 1], ["Largest army", 1], ["Both", 1], ["Neither", 1]]);
  assert.deepEqual(labels("result"), [["Won", 2], ["Lost", 2], ["Not finished", 1]]);
  assert.deepEqual(labels("numbers"), [["3-4-5", 2], ["6-8", 2]]);
});

test("totals resources per type across games", () => {
  const wood = resourceTotals(sampleGames).find((row) => row.name === "wood");
  // rolls 5 + 2 + 0 + 0 + 3, plus one starting card in each of the four games with a start
  assert.deepEqual(wood, { name: "wood", total: 14, perGame: 14 / 6, best: 6 });
});

test("records development cards, ports, desert position and awards ever held", () => {
  const games = JSON.parse(readFileSync(new URL("./fixtures/recorded-games.json", import.meta.url))).games;
  const full = summarizeGame(games.find((game) => game.key.startsWith("brick4235")).events);
  assert.deepEqual(full.devCards.bought, { knight: 2, victoryPoint: 2, monopoly: 1, roadBuilding: 0, yearOfPlenty: 0 });
  assert.deepEqual(full.devCards.played, { knight: 2, victoryPoint: 0, monopoly: 1, roadBuilding: 0, yearOfPlenty: 0 });
  assert.deepEqual(full.ports, { generic: false, resources: ["brick", "sheep"] });
  assert.equal(full.desert, "coast");
  assert.deepEqual(full.everHeld, { longestRoad: true, largestArmy: false });

  const late = summarizeGame(games.find((game) => game.key.startsWith("ore8849")).events);
  assert.deepEqual(late.ports, { generic: false, resources: ["sheep"] });
  assert.equal(late.desert, "inner");
  assert.deepEqual(late.everHeld, { longestRoad: false, largestArmy: true });
});

test("a game missing two resources counts under both in the 'without' breakdown", () => {
  const game = (resources, won) => ({ summary: { start: { resources }, result: { won } } });
  const games = [
    game({ wood: 1, brick: 1, sheep: 1, wheat: 0, ore: 0 }, true),
    game({ wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 0 }, false),
    game({ wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 1 }, true),
  ];
  const { rows } = breakdown(games, findDimension("without"));
  const byValue = Object.fromEntries(rows.map((row) => [row.value, [row.wins, row.losses]]));
  assert.deepEqual(byValue, { wheat: [1, 0], ore: [1, 1], none: [1, 0] });
});

test("groups games by ports, desert and development cards played", () => {
  const dev = (monopoly) => ({ bought: { knight: 0, victoryPoint: 0, monopoly, roadBuilding: 0, yearOfPlenty: 0 }, played: { knight: 0, victoryPoint: 0, monopoly, roadBuilding: 0, yearOfPlenty: 0 } });
  const games = [
    { summary: { ports: { generic: true, resources: ["ore"] }, desert: "centre", devCards: dev(4), result: { won: true } } },
    { summary: { ports: { generic: false, resources: [] }, desert: "coast", devCards: dev(0), result: { won: false } } },
    { summary: { ports: { generic: true, resources: [] }, desert: "coast", devCards: null, result: { won: true } } },
  ];
  const values = (id) => breakdown(games, findDimension(id)).rows.map((row) => row.value + ":" + row.games.length);
  assert.deepEqual(values("ports"), ["generic:1", "both:1", "none:1"]);
  assert.deepEqual(values("desert"), ["centre:1", "coast:2"]);
  assert.deepEqual(values("dev-monopoly"), ["0:1", "3+:1"]);
  assert.equal(breakdown(games, findDimension("dev-monopoly")).excluded, 1);
});

test("keeps the start per settlement, with each hex's place around the corner", () => {
  const games = JSON.parse(readFileSync(new URL("./fixtures/recorded-games.json", import.meta.url))).games;
  const start = summarizeGame(games.find((game) => game.key.startsWith("brick4235")).events).start;
  assert.equal(start.numberShape, "5-6-11+5-9-10");
  assert.equal(start.resourceShape, "brick-wheat-ore+sheep-wheat-ore");
  for (const settlement of start.settlements) {
    assert.ok(settlement.z === 0 || settlement.z === 1);
    assert.deepEqual(settlement.hexes.map((hex) => hex.slot).sort(), [0, 1, 2]);
  }
});

test("labels a game as bot, ranked or casual", () => {
  const snapshot = (players, details) => [{
    t: 1, msgType: MSG_BUILD_GAME,
    payload: { playerColor: 1, gameState: clone(layout), playerUserStates: players, gameDetails: details, gameSettings: {} },
  }];
  const me = { selectedColor: 1, username: "me", isBot: false };
  const bot = (color) => ({ selectedColor: color, username: "b" + color, isBot: true });
  const human = (color) => ({ selectedColor: color, username: "h" + color, isBot: false });
  assert.equal(summarizeGame(snapshot([me, bot(2), bot(3)], { isRanked: false })).mode, "bot");
  assert.equal(summarizeGame(snapshot([me, human(2), bot(3)], { isRanked: false })).mode, "casual");
  assert.equal(summarizeGame(snapshot([me, human(2), human(3)], { isRanked: true })).mode, "ranked");
});
