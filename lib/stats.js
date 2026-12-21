// Aggregates per-game summaries into all-time stats.

function tally(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value)));
}

export function aggregate(summaries) {
  const withStart = summaries.filter((summary) => summary && summary.start);
  const starts = withStart.map((summary) => summary.start);

  return {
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
