// Aggregates per-game summaries into all-time stats.

function tally(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value)));
}

const RESOURCE_NAMES = ["wood", "brick", "sheep", "wheat", "ore"];

function record(games) {
  const wins = games.filter((result) => result.won).length;
  return { games: games.length, wins, losses: games.length - wins };
}

export function aggregate(summaries) {
  const withStart = summaries.filter((summary) => summary && summary.start);
  const starts = withStart.map((summary) => summary.start);

  const resources = {};
  for (const name of RESOURCE_NAMES) resources[name] = 0;
  for (const summary of summaries) {
    if (!summary || !summary.resources) continue;
    for (const name of RESOURCE_NAMES) {
      resources[name] +=
        (summary.resources.fromRolls[name] || 0) + (summary.resources.fromStart[name] || 0);
    }
  }

  const results = summaries.filter((s) => s && s.result).map((s) => s.result);

  return {
    resources,
    resourcesTotal: RESOURCE_NAMES.reduce((sum, name) => sum + resources[name], 0),
    results: record(results),
    withLongestRoad: record(results.filter((result) => result.longestRoad)),
    withLargestArmy: record(results.filter((result) => result.largestArmy)),
    withNeither: record(results.filter((result) => !result.longestRoad && !result.largestArmy)),
    games: summaries.length,
    gamesWithStart: withStart.length,
    numberPatterns: tally(starts.map((start) => start.numberPattern)),
    resourcePatterns: tally(starts.map((start) => start.resourcePattern)),
    distinctResources: tally(starts.map((start) => start.distinctResources)).sort(
      (a, b) => b.value - a.value
    ),
    fourResourceStarts: starts.filter((start) => start.distinctResources === 4).length,
  };
}
