import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { cornerPoint, edgePoints } from "../lib/board.js";
import { applyDiffShared, buildReplay, describeLogEntry, scoreboard } from "../lib/replay.js";

const recorded = JSON.parse(
  readFileSync(new URL("./fixtures/recorded-games.json", import.meta.url))
).games;
const gameNamed = (prefix) => recorded.find((game) => game.key.startsWith(prefix)).events;

const close = (a, b) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;

test("applyDiffShared leaves the old state untouched and shares unchanged branches", () => {
  const before = { a: { b: 1, c: { d: 2 } }, e: { f: 3 } };
  const after = applyDiffShared(before, { a: { b: 5 } });
  assert.deepEqual(before, { a: { b: 1, c: { d: 2 } }, e: { f: 3 } });
  assert.deepEqual(after, { a: { b: 5, c: { d: 2 } }, e: { f: 3 } });
  assert.equal(after.e, before.e);
  assert.equal(after.a.c, before.a.c);
});

test("every road in a full game touches its owner's building or road", () => {
  const replay = buildReplay(gameNamed("brick4235"));
  const map = replay.steps[0].state.mapState;
  const reach = {}; // color -> points that player can build a road from
  let roads = 0;

  for (const step of replay.steps) {
    const now = step.state.mapState;
    for (const index of step.changed.corners) {
      const corner = now.tileCornerStates[index];
      (reach[corner.owner] ||= []).push(cornerPoint(map.tileCornerStates[index]));
    }
    for (const index of step.changed.edges) {
      const owner = now.tileEdgeStates[index].owner;
      const ends = edgePoints(map.tileEdgeStates[index]);
      assert.ok(
        ends.some((end) => (reach[owner] || []).some((point) => close(point, end))),
        "road " + index + " is not connected"
      );
      reach[owner].push(...ends);
      roads += 1;
    }
  }
  assert.equal(roads, 22);
});

test("replay of a full game ends on the real final score", () => {
  const events = gameNamed("brick4235");
  const replay = buildReplay(events);
  const last = replay.steps[replay.steps.length - 1];
  const board = scoreboard(last.state, replay);
  const me = board.rows.find((row) => row.isMe);

  assert.equal(replay.steps[0].lines[0], "Game starts");
  assert.ok(replay.steps.length > 150);
  assert.equal(me.points, 10);
  assert.equal(me.longestRoad, true);
  assert.equal(me.roadLength, 8);
  assert.equal(board.rows.filter((row) => row.largestArmy).length, 1);
  assert.ok(replay.steps.some((step) => step.lines.includes("Me won the game")));

  // Points per player match the game's own end-of-game breakdown.
  const end = events.find((event) => event.msgType === 45).payload.endGameState;
  const worth = { 0: 1, 1: 2, 2: 1, 3: 2, 4: 2 };
  for (const row of board.rows) {
    const expected = Object.entries(end.players[row.color].victoryPoints).reduce(
      (sum, [key, n]) => sum + worth[key] * n,
      0
    );
    // Opponents' hidden victory point cards only show up at the very end.
    if (row.isMe) assert.equal(row.points, expected);
    else assert.ok(row.points <= expected);
  }
});

test("a game joined late says so and still plays to the end", () => {
  const replay = buildReplay(gameNamed("ore8849"));
  assert.equal(replay.steps[0].lines[0], "Recording starts part-way through the game");
  const board = scoreboard(replay.steps[replay.steps.length - 1].state, replay);
  assert.equal(board.rows.find((row) => row.isMe).largestArmy, true);
});

test("describes log entries in plain words", () => {
  const names = { 1: "Ann", 5: "Me" };
  const line = (text) => describeLogEntry({ text }, names);

  assert.equal(line({ type: 10, playerColor: 1, firstDice: 4, secondDice: 3 }), "Ann rolled 7 (4 + 3)");
  assert.equal(line({ type: 5, playerColor: 5, pieceEnum: 3 }), "Me built a city");
  assert.equal(line({ type: 47, playerColor: 1, cardsToBroadcast: [4, 4, 5], distributionType: 1 }), "Ann got wheat ×2, ore");
  assert.equal(line({ type: 116, playerColor: 5, givenCardEnums: [2, 2, 2, 2], receivedCardEnums: [3] }), "Me traded brick ×4 to the bank for sheep");
  assert.equal(line({ type: 11, playerColor: 1, tileInfo: { tileType: 3, diceNumber: 8 } }), "Ann moved the robber to sheep 8");
  assert.equal(line({ type: 66, playerColor: 5, achievementEnum: 0 }), "Me took Longest road");
  assert.equal(line({ type: 44 }), null);
  assert.equal(line({ type: 118, playerColor: 1 }), null);
});

test("returns null without a snapshot", () => {
  assert.equal(buildReplay([{ t: 1, msgType: 91, payload: { diff: {} } }]), null);
});
