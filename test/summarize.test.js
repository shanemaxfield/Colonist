import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { hexesAtCorner } from "../lib/board.js";
import { summarizeGame, applyDiff, MSG_BUILD_GAME, MSG_STATE_UPDATE } from "../lib/summarize.js";
import { aggregate } from "../lib/stats.js";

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
  assert.deepEqual(summary.start.resources, { wood: 1, brick: 1, wheat: 1, sheep: 1, ore: 2 });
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
    place(3, 18, 5), // sheep 4, sheep 8, wheat 3
    place(4, 14, 5), // ore 9, sheep 4, wheat 6
    place(5, 33, 5), // a later settlement, not part of the start
  ]);

  assert.deepEqual(summary.start.settlements.map((s) => s.corner), [18, 14]);
  assert.deepEqual(summary.start.numbers, [3, 4, 4, 6, 8, 9]);
  assert.equal(summary.start.distinctResources, 3);
  assert.equal(summary.start.resourcePattern, "wheat x2, sheep x3, ore");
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

test("aggregates starting patterns across games", () => {
  const start = (numberPattern, resourcePattern, distinctResources) => ({
    start: { numberPattern, resourcePattern, distinctResources },
  });
  const stats = aggregate([
    start("3-4-5", "wood, brick", 5),
    start("3-4-5", "wood, ore", 4),
    start("6-8", "wood, ore", 4),
    { start: null },
  ]);

  assert.equal(stats.games, 4);
  assert.equal(stats.gamesWithStart, 3);
  assert.equal(stats.fourResourceStarts, 2);
  assert.deepEqual(stats.numberPatterns[0], { value: "3-4-5", count: 2 });
  assert.deepEqual(stats.resourcePatterns[0], { value: "wood, ore", count: 2 });
});
