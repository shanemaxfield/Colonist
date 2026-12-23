// Groups per-game summaries into the breakdowns shown on the stats page.
// A "game" here is { key, startedAt, summary, ... }; summary may be null.

export const RESOURCE_NAMES = ["wood", "brick", "sheep", "wheat", "ore"];

// Development cards, in display order, with their names in summaries.
export const DEV_CARD_LABELS = [
  ["knight", "Knight"],
  ["victoryPoint", "Victory point"],
  ["monopoly", "Monopoly"],
  ["roadBuilding", "Road building"],
  ["yearOfPlenty", "Year of plenty"],
];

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

const inOrder = (order) => (a, b) => order.indexOf(a.value) - order.indexOf(b.value);

// "0", "1", "2" or "3+" for a count.
const bucket = (count) => (count >= 3 ? "3+" : String(count));
const BUCKETS = ["0", "1", "2", "3+"];

// A breakdown by how many of one development card I played (or, for victory
// points, drew) in a game.
function devDimension(id, card, title, verb, description) {
  return {
    id,
    section: "dev",
    title,
    description,
    excluded: "development cards not recorded",
    valueOf: (s) => (s.devCards ? bucket(s.devCards[verb === "drawn" ? "bought" : "played"][card]) : null),
    label: (value) => (value === "0" ? "None " + verb : value + " " + verb),
    sort: inOrder(BUCKETS),
  };
}

// Each dimension sorts games into named groups. valueOf returns the group's
// value as a string, a list of strings when a game belongs to several groups,
// or null to leave the game out of that breakdown. `section` places it on the
// Analytics tab.
export const DIMENSIONS = [
  {
    id: "distinct",
    section: "start",
    title: "Different resources at the start",
    description: "How many of the five resources your two starting settlements touched.",
    excluded: "start not recorded",
    valueOf: (s) => (s.start ? String(s.start.distinctResources) : null),
    label: (value) => value + " of 5",
    sort: (a, b) => Number(b.value) - Number(a.value),
  },
  {
    id: "without",
    section: "start",
    title: "Starting without a resource",
    description: "Games where your two starting settlements did not touch a resource. A game missing two resources counts under both.",
    excluded: "start not recorded",
    valueOf: (s) => {
      if (!s.start) return null;
      const missing = RESOURCE_NAMES.filter((name) => !s.start.resources[name]);
      return missing.length ? missing : ["none"];
    },
    label: (value) => (value === "none" ? "Nothing missing" : "No " + value),
    sort: inOrder([...RESOURCE_NAMES, "none"]),
  },
  {
    id: "missing",
    section: "start",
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
    section: "start",
    title: "Starting numbers",
    description: "The dice numbers around each of your two starting settlements.",
    excluded: "start not recorded",
    valueOf: (s) => (s.start ? s.start.numberShape || s.start.numberPattern : null),
    label: (value) => value.replace("+", " and "),
    sort: byCount,
  },
  {
    id: "start-resources",
    section: "start",
    title: "Starting resources",
    description: "The resources around each of your two starting settlements.",
    excluded: "start not recorded",
    valueOf: (s) => (s.start ? s.start.resourceShape || s.start.resourcePattern : null),
    label: (value) => value.replace("+", " and ").replaceAll("-", ", "),
    sort: byCount,
  },
  {
    id: "ports",
    section: "board",
    title: "Ports you built on",
    description: "Whether you had a settlement or city on a 2:1 port, a 3:1 port, both or neither.",
    excluded: "",
    valueOf: (s) => {
      if (!s.ports) return null;
      const specific = s.ports.resources.length > 0;
      return specific && s.ports.generic ? "both" : specific ? "specific" : s.ports.generic ? "generic" : "none";
    },
    label: (value) => ({ specific: "2:1 port only", generic: "3:1 port only", both: "2:1 and 3:1 ports", none: "No port" })[value],
    sort: inOrder(["specific", "generic", "both", "none"]),
  },
  {
    id: "desert",
    section: "board",
    title: "Where the desert was",
    description: "Whether the desert tile was the centre tile, in the ring around it, or on the coast.",
    excluded: "",
    valueOf: (s) => s.desert || null,
    label: (value) => ({ centre: "Centre tile", inner: "Inner ring", coast: "On the coast" })[value],
    sort: inOrder(["centre", "inner", "coast"]),
  },
  devDimension("dev-monopoly", "monopoly", "Monopoly cards played", "played", "How many Monopoly cards you played in the game."),
  devDimension("dev-knight", "knight", "Knights played", "played", "How many Knights you played in the game."),
  devDimension("dev-plenty", "yearOfPlenty", "Year of plenty cards played", "played", "How many Year of plenty cards you played in the game."),
  devDimension("dev-roads", "roadBuilding", "Road building cards played", "played", "How many Road building cards you played in the game."),
  devDimension("dev-points", "victoryPoint", "Victory point cards drawn", "drawn", "How many Victory point cards you drew in the game."),
  {
    id: "award",
    section: "end",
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
    section: "end",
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
    if (value === null || value === undefined) {
      excluded += 1;
      continue;
    }
    for (const one of Array.isArray(value) ? value : [value]) {
      if (!groups.has(one)) groups.set(one, []);
      groups.get(one).push(game);
    }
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

// Games in which I held each award: { longestRoad: { atEnd, ever }, largestArmy: { atEnd, ever } }.
export function awardTotals(games) {
  const totals = { longestRoad: { atEnd: 0, ever: 0 }, largestArmy: { atEnd: 0, ever: 0 } };
  for (const game of games) {
    const summary = game.summary;
    if (!summary) continue;
    for (const award of Object.keys(totals)) {
      if (summary.result && summary.result[award]) totals[award].atEnd += 1;
      if (summary.everHeld && summary.everHeld[award]) totals[award].ever += 1;
    }
  }
  return totals;
}

// My development cards across games: [{ card, label, bought, played }], plus totals.
export function devCardTotals(games) {
  const rows = DEV_CARD_LABELS.map(([card, label]) => ({ card, label, bought: 0, played: 0 }));
  for (const game of games) {
    const cards = game.summary && game.summary.devCards;
    if (!cards) continue;
    for (const row of rows) {
      row.bought += cards.bought[row.card] || 0;
      row.played += cards.played[row.card] || 0;
    }
  }
  return {
    rows,
    bought: rows.reduce((sum, row) => sum + row.bought, 0),
    played: rows.reduce((sum, row) => sum + row.played, 0),
  };
}
