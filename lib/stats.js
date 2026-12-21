// Groups per-game summaries into the breakdowns shown on the stats page.
// A "game" here is { key, startedAt, summary, ... }; summary may be null.

export const RESOURCE_NAMES = ["wood", "brick", "sheep", "wheat", "ore"];

// Cards a player collected in one game, from dice rolls and starting settlements.
export function resourcesOf(summary) {
  const counts = {};
  for (const name of RESOURCE_NAMES) {
    const sources = (summary && summary.resources) || { fromRolls: {}, fromStart: {} };
    counts[name] = (sources.fromRolls[name] || 0) + (sources.fromStart[name] || 0);
  }
  return counts;
}

// Win/loss record over a set of games. Unfinished games are not wins or losses.
export function record(games) {
  const finished = games.filter((game) => game.summary && game.summary.result);
  const wins = finished.filter((game) => game.summary.result.won).length;
  return { games: games.length, finished: finished.length, wins, losses: finished.length - wins };
}

const byCount = (a, b) => b.games.length - a.games.length || a.label.localeCompare(b.label);

// Each dimension sorts games into named groups. valueOf returns the group's
// value as a string, or null to leave the game out of that breakdown.
export const DIMENSIONS = [
  {
    id: "distinct",
    title: "Different resources at the start",
    description: "How many of the five resources your two starting settlements touched.",
    excluded: "start not recorded",
    valueOf: (s) => (s.start ? String(s.start.distinctResources) : null),
    label: (value) => value + " of 5",
    sort: (a, b) => Number(b.value) - Number(a.value),
  },
  {
    id: "missing",
    title: "Resources missing at the start",
    description: "Which resources your two starting settlements did not touch.",
    excluded: "start not recorded",
    valueOf: (s) =>
      s.start ? RESOURCE_NAMES.filter((name) => !s.start.resources[name]).join(", ") || "none" : null,
    label: (value) => (value === "none" ? "Nothing missing" : "No " + value),
    sort: byCount,
  },
  {
    id: "numbers",
    title: "Starting numbers",
    description: "The dice numbers on the hexes around your two starting settlements.",
    excluded: "start not recorded",
    valueOf: (s) => (s.start ? s.start.numberPattern : null),
    label: (value) => value,
    sort: byCount,
  },
  {
    id: "start-resources",
    title: "Starting resources",
    description: "The resources on the hexes around your two starting settlements.",
    excluded: "start not recorded",
    valueOf: (s) => (s.start ? s.start.resourcePattern : null),
    label: (value) => value,
    sort: byCount,
  },
  {
    id: "award",
    title: "Award held at the end",
    description: "Whether you finished the game holding longest road, largest army, both or neither.",
    excluded: "not finished",
    valueOf: (s) => {
      if (!s.result) return null;
      if (s.result.longestRoad && s.result.largestArmy) return "both";
      if (s.result.longestRoad) return "road";
      if (s.result.largestArmy) return "army";
      return "neither";
    },
    label: (value) =>
      ({ both: "Both", road: "Longest road", army: "Largest army", neither: "Neither" })[value],
    sort: (a, b) =>
      ["road", "army", "both", "neither"].indexOf(a.value) -
      ["road", "army", "both", "neither"].indexOf(b.value),
  },
  {
    id: "result",
    title: "Results",
    description: "How your recorded games ended.",
    excluded: "",
    valueOf: (s) => (s.result ? (s.result.won ? "won" : "lost") : "unfinished"),
    label: (value) => ({ won: "Won", lost: "Lost", unfinished: "Not finished" })[value],
    sort: (a, b) =>
      ["won", "lost", "unfinished"].indexOf(a.value) - ["won", "lost", "unfinished"].indexOf(b.value),
  },
];

export function findDimension(id) {
  return DIMENSIONS.find((dimension) => dimension.id === id) || null;
}

// Returns { rows, counted, excluded }. Each row is
// { value, label, games, finished, wins, losses } for one group.
export function breakdown(games, dimension) {
  const groups = new Map();
  let excluded = 0;
  for (const game of games) {
    const value = game.summary ? dimension.valueOf(game.summary) : null;
    if (value === null) {
      excluded += 1;
      continue;
    }
    if (!groups.has(value)) groups.set(value, []);
    groups.get(value).push(game);
  }

  const rows = [...groups.entries()].map(([value, members]) => ({
    value,
    label: dimension.label(value),
    ...record(members),
    games: members,
  }));
  rows.sort(dimension.sort);
  return { rows, counted: games.length - excluded, excluded };
}

// Per-resource totals across games: [{ name, total, perGame, best }].
export function resourceTotals(games) {
  return RESOURCE_NAMES.map((name) => {
    const counts = games.map((game) => resourcesOf(game.summary)[name]);
    const total = counts.reduce((sum, n) => sum + n, 0);
    return {
      name,
      total,
      perGame: games.length ? total / games.length : 0,
      best: counts.length ? Math.max(...counts) : 0,
    };
  });
}
