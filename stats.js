// Stats page: reads recorded games from IndexedDB, summarizes any that are new
// or have grown, and renders all-time stats.

import { listGames, getEvents, saveSummary, deleteGame, importGame } from "./lib/db.js";
import { summarizeGame, SUMMARY_VERSION } from "./lib/summarize.js";
import { aggregate } from "./lib/stats.js";

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function download(filename, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  const link = el("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportGames(games, filename) {
  const out = [];
  for (const game of games) {
    out.push({
      key: game.key,
      settingsId: game.settingsId,
      startedAt: game.startedAt,
      lastEventAt: game.lastEventAt,
      events: (await getEvents(game.key)).filter((event) => event.channel === "130"),
    });
  }
  download(filename, { exportedAt: Date.now(), games: out });
}

async function loadGames() {
  const games = await listGames();
  for (const game of games) {
    const fresh =
      game.summary &&
      game.summary.version === SUMMARY_VERSION &&
      game.summaryEventCount === game.eventCount;
    if (!fresh) {
      game.summary = summarizeGame(await getEvents(game.key));
      await saveSummary(game.key, game.summary, game.eventCount);
    }
  }
  return games;
}

function renderList(id, entries, describe) {
  const list = document.getElementById(id);
  list.replaceChildren();
  if (entries.length === 0) {
    list.append(el("li", "No data yet", "muted"));
    return;
  }
  for (const entry of entries.slice(0, 6)) {
    const row = el("li", undefined, "row");
    row.append(el("span", describe(entry.value)));
    row.append(el("span", entry.count === 1 ? "1 game" : entry.count + " games", "count"));
    list.append(row);
  }
}

function renderResources(stats) {
  const list = document.getElementById("resources");
  list.replaceChildren();
  const most = Math.max(1, ...Object.values(stats.resources));
  for (const [name, count] of Object.entries(stats.resources)) {
    const row = el("li", undefined, "row");
    const bar = el("span", undefined, "bar");
    const fill = el("span");
    fill.style.width = (count / most) * 100 + "%";
    bar.append(fill);
    row.append(el("span", name, "label"), bar, el("span", String(count), "count"));
    list.append(row);
  }
  const total = el("li", undefined, "row");
  total.append(el("span", "Total"), el("span", String(stats.resourcesTotal), "count"));
  list.append(total);
}

function renderAwards(stats) {
  const rows = [
    ["Longest road", stats.withLongestRoad],
    ["Largest army", stats.withLargestArmy],
    ["Neither", stats.withNeither],
  ];
  const list = document.getElementById("awards");
  list.replaceChildren();
  for (const [label, record] of rows) {
    const row = el("li", undefined, "row");
    const text = record.games === 0 ? "No games" : record.wins + " won, " + record.losses + " lost";
    row.append(el("span", label), el("span", text, "count"));
    list.append(row);
  }
}

function renderTiles(stats) {
  const tiles = [
    ["Games recorded", stats.games],
    ["Finished games won", stats.results.wins + " of " + stats.results.games],
    ["Starts with only 4 resources", stats.fourResourceStarts],
  ];
  const container = document.getElementById("tiles");
  container.replaceChildren();
  for (const [label, value] of tiles) {
    const tile = el("div", undefined, "tile");
    tile.append(el("div", String(value), "value"), el("div", label, "muted"));
    container.append(tile);
  }
}

function renderGames(games) {
  const body = document.getElementById("games");
  body.replaceChildren();
  document.getElementById("empty").hidden = games.length > 0;

  for (const game of games) {
    const summary = game.summary;
    const row = el("tr");
    row.append(el("td", new Date(game.startedAt).toLocaleString()));
    row.append(el("td", game.settingsId || "-"));

    const players = el("td");
    const list = (summary && summary.players) || [];
    list.forEach((player, index) => {
      if (index > 0) players.append(", ");
      players.append(el("span", player.username, player.color === summary.me ? "me" : ""));
    });
    if (list.length === 0) players.textContent = "-";
    row.append(players);

    const start = summary && summary.start;
    row.append(el("td", start ? start.numberPattern : "Unknown"));
    row.append(el("td", start ? start.resourcePattern : "Unknown"));
    const result = summary && summary.result;
    row.append(el("td", result ? (result.won ? "Won" : "Lost") : "Not finished"));
    row.append(el("td", String(game.eventCount)));

    const actions = el("td", undefined, "actions");
    const exportButton = el("button", "Export", "small");
    exportButton.addEventListener("click", () =>
      exportGames([game], "colonist-game-" + game.key + ".json")
    );
    const deleteButton = el("button", "Delete", "small");
    deleteButton.addEventListener("click", async () => {
      if (!confirm("Delete this game and everything recorded for it?")) return;
      await deleteGame(game.key);
      const importFile = document.getElementById("importFile");
document.getElementById("importButton").addEventListener("click", () => importFile.click());
importFile.addEventListener("change", async () => {
  const file = importFile.files[0];
  importFile.value = "";
  if (!file) return;

  const status = document.getElementById("importStatus");
  status.hidden = false;
  try {
    const data = JSON.parse(await file.text());
    if (!data || !Array.isArray(data.games)) throw new Error("not a tracker export");
    let added = 0;
    let skipped = 0;
    for (const game of data.games) {
      if (!game || !game.key || !Array.isArray(game.events)) throw new Error("not a tracker export");
      if (await importGame(game)) added += 1;
      else skipped += 1;
    }
    status.textContent =
      "Imported " + added + (added === 1 ? " game" : " games") +
      (skipped ? "; skipped " + skipped + " already recorded." : ".");
    await refresh();
  } catch (error) {
    status.textContent = "Could not import that file: " + error.message + ".";
  }
});

refresh();
    });
    actions.append(exportButton, " ", deleteButton);
    row.append(actions);
    body.append(row);
  }
}

let currentGames = [];

async function refresh() {
  currentGames = await loadGames();
  const stats = aggregate(currentGames.map((game) => game.summary).filter(Boolean));
  stats.games = currentGames.length;

  renderTiles(stats);
  renderResources(stats);
  renderAwards(stats);
  renderList("numberPatterns", stats.numberPatterns, (value) => value);
  renderList("resourcePatterns", stats.resourcePatterns, (value) => value);
  renderList("distinctResources", stats.distinctResources, (value) => value + " of 5");
  renderGames(currentGames);
}

document.getElementById("exportAll").addEventListener("click", () =>
  exportGames(currentGames, "colonist-tracker-export.json")
);

const importFile = document.getElementById("importFile");
document.getElementById("importButton").addEventListener("click", () => importFile.click());
importFile.addEventListener("change", async () => {
  const file = importFile.files[0];
  importFile.value = "";
  if (!file) return;

  const status = document.getElementById("importStatus");
  status.hidden = false;
  try {
    const data = JSON.parse(await file.text());
    if (!data || !Array.isArray(data.games)) throw new Error("not a tracker export");
    let added = 0;
    let skipped = 0;
    for (const game of data.games) {
      if (!game || !game.key || !Array.isArray(game.events)) throw new Error("not a tracker export");
      if (await importGame(game)) added += 1;
      else skipped += 1;
    }
    status.textContent =
      "Imported " + added + (added === 1 ? " game" : " games") +
      (skipped ? "; skipped " + skipped + " already recorded." : ".");
    await refresh();
  } catch (error) {
    status.textContent = "Could not import that file: " + error.message + ".";
  }
});

refresh();
