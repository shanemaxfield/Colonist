// Stats page. A small hash-routed app over the recorded games:
//
//   #/                         dashboard of widgets
//   #/d/<dimension>            breakdown for one widget
//   #/d/<dimension>/<value>    games in one group of that breakdown
//   #/resources                resources collected, per type
//   #/resources/<name>         games ranked by one resource
//   #/games                    every recorded game
//   #/game/<key>               one game
//   #/game/<key>/replay        step-through replay of one game

import { listGames, getEvents, saveSummary, deleteGame, importGame } from "./lib/db.js";
import { summarizeGame, SUMMARY_VERSION } from "./lib/summarize.js";
import { buildReplay } from "./lib/replay.js";
import { createReplayView, HEX_FILL, icon, iconPicture, svg } from "./replay-view.js";
import { CORNER_SLOTS } from "./lib/board.js";
import {
  DIMENSIONS,
  RESOURCE_NAMES,
  awardTotals,
  breakdown,
  devCardTotals,
  findDimension,
  record,
  resourcesOf,
  resourceTotals,
} from "./lib/stats.js";

// ---------- Small DOM helpers ----------

function h(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name === "class") node.className = value;
    else if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

function href(...parts) {
  return "#/" + parts.map(encodeURIComponent).join("/");
}

function plural(count, word) {
  return count + " " + word + (count === 1 ? "" : "s");
}

function winRate(rec) {
  return rec.finished ? Math.round((rec.wins / rec.finished) * 100) + "%" : "–";
}

// `tone` is a resource name (or "sea") that picks the bar's colour.
function bar(fraction, tone) {
  const fill = h("span");
  fill.style.width = Math.max(0, Math.min(1, fraction)) * 100 + "%";
  return h("span", { class: "bar" + (tone ? " tone-" + tone : "") }, fill);
}

function resultPill(summary) {
  const kind = !summary || !summary.result ? "open" : summary.result.won ? "won" : "lost";
  return h("span", { class: "pill " + kind }, resultText(summary));
}

// A resource name with a small hex in its colour.
function resourceLabel(name) {
  return h("span", { class: "cap" }, h("span", { class: "dot tone-" + name }), name);
}

// ---------- Picture labels ----------
// Group values are shown as pictures; the plain wording stays as a tooltip
// and screen-reader label.

// One resource as a small coloured tile. `missing` strikes it out.
function resourceTile(name, missing) {
  return h("span", { class: "rtile tone-" + name + (missing ? " missing" : ""), title: (missing ? "No " : "") + name }, iconPicture(name));
}

// A dice-number token with its probability dots, as on the board.
function numberToken(number) {
  const hot = number === 6 || number === 8;
  const dots = h("span", { class: "dots" });
  for (let i = 0; i < 6 - Math.abs(7 - number); i++) dots.append(h("i"));
  return h("span", { class: "ntoken" + (hot ? " hot" : ""), title: String(number) }, h("b", {}, String(number)), dots);
}

function awardIcon(kind) {
  const road = kind === "road";
  return svg("svg", { viewBox: "0 0 24 24", class: "award-icon " + kind, "aria-hidden": "true" },
    road
      ? svg("path", { d: "M3 19 L10 8 L14 14 L21 4", fill: "none", "stroke-width": 4, "stroke-linecap": "round", "stroke-linejoin": "round" })
      : svg("path", { d: "M19 3 L21 5 L11 15 L9 13 Z M7 12 L12 17 M6 18 L9 15 M5 19 L6 18", "stroke-width": 2.4, "stroke-linecap": "round", "stroke-linejoin": "round" }));
}

// ---------- Starting settlement clusters ----------
// A settlement is drawn as the hexes around its corner, laid out as on the
// board, with a dot where the settlement stands.

const HOT = "#c5161d";

function hexPoints(cx, cy, r) {
  const list = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    list.push((cx + Math.cos(angle) * r).toFixed(3) + "," + (cy + Math.sin(angle) * r).toFixed(3));
  }
  return list.join(" ");
}

// cells: [{ x, y, resource?, number? }] around the corner at 0,0.
// show: "numbers", "resources" or "both".
function cluster(cells, show, title) {
  const ys = cells.map((cell) => cell.y);
  const top = Math.min(-0.25, ...ys) - 1.08, bottom = Math.max(0.25, ...ys) + 1.08;
  const root = svg("svg", { viewBox: `-1.85 ${top} 3.7 ${bottom - top}`, class: "cluster", role: "img", "aria-label": title }, svg("title", {}, title));
  for (const cell of cells) {
    const coloured = show !== "numbers" && cell.resource;
    const fill = coloured ? HEX_FILL[cell.resource] || HEX_FILL.desert : "#f1eee2";
    root.append(svg("polygon", { points: hexPoints(cell.x, cell.y, 0.94), fill, class: "cluster-hex" }));
    const hot = cell.number === 6 || cell.number === 8;
    if (show === "resources") {
      if (cell.resource) root.append(icon(cell.resource, cell.x, cell.y, 1.25));
    } else if (show === "numbers") {
      if (cell.number) root.append(svg("text", { x: cell.x, y: cell.y, class: "cluster-num", fill: hot ? HOT : "#0f3d1d" }, String(cell.number)));
    } else {
      if (cell.resource) root.append(icon(cell.resource, cell.x, cell.y - 0.36, 0.8));
      if (cell.number) {
        root.append(
          svg("rect", { x: cell.x - 0.42, y: cell.y + 0.02, width: 0.84, height: 0.62, rx: 0.14, class: "cluster-token" }),
          svg("text", { x: cell.x, y: cell.y + 0.34, class: "cluster-num small", fill: hot ? HOT : "#0f3d1d" }, String(cell.number)));
      }
    }
  }
  root.append(svg("circle", { cx: 0, cy: 0, r: 0.22, class: "cluster-spot" }));
  return root;
}

// One recorded settlement, in its real orientation on the board.
function settlementCluster(settlement, show) {
  const slots = CORNER_SLOTS[settlement.z] || CORNER_SLOTS[1];
  const cells = settlement.hexes.map((hex, i) => ({ ...slots[hex.slot ?? i], resource: hex.resource, number: hex.number }));
  const title = settlement.hexes.map((hex) => hex.resource + (hex.number ? " " + hex.number : "")).join(", ");
  return cluster(cells, show, title);
}

// The two starting settlements of a game side by side.
function startClusters(start, show) {
  return h("span", { class: "clusters" }, ...start.settlements.map((settlement) => settlementCluster(settlement, show)));
}

// A group value such as "3-6-9+3-4-8" or "wood-brick-ore+sheep-wheat".
// Games in one group can differ in orientation, so this uses a standard
// layout: one hex on top, two below.
function shapeClusters(value, show, label) {
  const standard = [{ x: 0, y: -1 }, { x: -Math.sqrt(3) / 2, y: 0.5 }, { x: Math.sqrt(3) / 2, y: 0.5 }];
  const groups = value.split("+").map((part) => part.split("-").filter(Boolean));
  return h("span", { class: "clusters", title: label },
    ...groups.map((items) =>
      cluster(items.map((item, i) => ({ ...standard[i % 3], ...(show === "numbers" ? { number: Number(item) } : { resource: item }) })), show, items.join(", "))));
}

const pictures = (label, ...nodes) => h("span", { class: "pics", role: "img", "aria-label": label }, ...nodes);

// "brick, sheep, wheat x2" -> ["brick", "sheep", "wheat", "wheat"]
function expandResources(pattern) {
  const list = [];
  for (const part of pattern.split(", ")) {
    const [name, times] = part.split(" x");
    for (let i = 0; i < (Number(times) || 1); i++) list.push(name);
  }
  return list.filter((name) => RESOURCE_NAMES.includes(name));
}

// The picture for one group of a dimension, or its plain label if it has none.
function groupPicture(dimensionId, value, label) {
  if (dimensionId === "distinct") {
    const count = Number(value);
    const pips = RESOURCE_NAMES.map((_, i) => h("span", { class: "pip-hex" + (i < count ? " on" : "") }));
    return pictures(label, ...pips, h("span", { class: "pic-text" }, label));
  }
  if (dimensionId === "without" && value !== "none") return pictures(label, resourceTile(value, true), h("span", { class: "pic-text" }, label));
  if (dimensionId === "missing") {
    if (value === "none") return pictures(label, h("span", { class: "pic-text" }, "✓ All five"));
    return pictures(label, ...value.split(", ").map((name) => resourceTile(name, true)), h("span", { class: "pic-text" }, label));
  }
  if (dimensionId === "numbers" && value) {
    return value.includes("+") ? shapeClusters(value, "numbers", label) : pictures(label, ...value.split("-").map((n) => numberToken(Number(n))));
  }
  if (dimensionId === "start-resources" && value) {
    return value.includes("+") ? shapeClusters(value, "resources", label) : pictures(label, ...expandResources(value).map((name) => resourceTile(name)));
  }
  if (dimensionId === "award") {
    const icons = value === "both" ? [awardIcon("road"), awardIcon("army")] : value === "road" || value === "army" ? [awardIcon(value)] : [];
    return pictures(label, ...icons, h("span", { class: "pic-text" }, label));
  }
  if (dimensionId === "result") return h("span", { class: "pill " + ({ won: "won", lost: "lost" }[value] || "open") }, label);
  return label;
}

// Ribbon colours for the dashboard widgets, in order.
const WIDGET_TONES = ["wood", "brick", "ore", "sheep", "sea", "wheat"];

function formatDuration(ms) {
  if (!ms) return "–";
  const minutes = Math.round(ms / 60000);
  return minutes < 60 ? minutes + " min" : Math.floor(minutes / 60) + " h " + (minutes % 60) + " min";
}

// "Dec 23" over "12:22 AM", with the year added for other years.
// Icons for the awards held when the game ended, or a dash.
function awardCell(result) {
  const held = [];
  if (result && result.longestRoad) held.push(["road", "Longest road"]);
  if (result && result.largestArmy) held.push(["army", "Largest army"]);
  if (held.length === 0) return h("span", { class: "muted" }, "–");
  const label = held.map(([, name]) => name).join(" and ");
  return h("span", { class: "pics", role: "img", "aria-label": label, title: label }, ...held.map(([kind]) => awardIcon(kind)));
}

// A small tag saying whether the game was against bots, casual or ranked.
function modeTag(summary) {
  const mode = summary && summary.mode;
  const label = { bot: "Bot", casual: "Casual", ranked: "Ranked" }[mode];
  return label ? h("span", { class: "mode " + mode }, label) : h("span", { class: "muted" }, "–");
}

function startedCell(time) {
  const date = new Date(time);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  const day = date.toLocaleDateString(undefined, sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
  const clock = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return h("span", { class: "when", title: date.toLocaleString() }, h("b", {}, day), h("small", {}, clock));
}

function resultText(summary) {
  if (!summary || !summary.result) return "Not finished";
  return summary.result.won ? "Won" : "Lost";
}

function awardText(result) {
  if (result.longestRoad && result.largestArmy) return "Longest road and largest army";
  if (result.longestRoad) return "Longest road";
  if (result.largestArmy) return "Largest army";
  return "None";
}

// ---------- Data ----------

let games = [];

async function loadGames() {
  const list = await listGames();
  for (const game of list) {
    const fresh =
      game.summary &&
      game.summary.version === SUMMARY_VERSION &&
      game.summaryEventCount === game.eventCount;
    if (!fresh) {
      game.summary = summarizeGame(await getEvents(game.key));
      await saveSummary(game.key, game.summary, game.eventCount);
    }
  }
  return list;
}

function download(filename, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  const link = h("a", { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportGames(list, filename) {
  const out = [];
  for (const game of list) {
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

// ---------- Shared pieces ----------

// A table row that navigates when clicked anywhere; the first cell holds the
// real link so it also works from the keyboard.
function linkRow(target, firstCell, ...cells) {
  const row = h("tr", { class: "link", onclick: () => (location.hash = target) });
  row.append(h("td", {}, h("a", { href: target }, firstCell)), ...cells);
  return row;
}

function gamesTable(list, extra) {
  if (list.length === 0) return h("p", { class: "muted" }, "No games here yet.");

  const head = h("tr", {}, h("th", {}, "Type"), h("th", {}, "Started"), h("th", {}, "Length"));
  if (extra) head.append(h("th", { class: "num" }, extra.title));
  head.append(h("th", {}, "Starting settlements"), h("th", {}, "Award"), h("th", {}, "Result"));

  const body = h("tbody");
  for (const game of list) {
    const summary = game.summary;
    const start = summary && summary.start;
    const result = summary && summary.result;
    const cells = [h("td", { class: "nowrap" }, result ? formatDuration(result.durationMs) : "–")];
    if (extra) cells.push(h("td", { class: "num" }, String(extra.value(game))));
    cells.push(
      h("td", {}, start ? startClusters(start, "both") : h("span", { class: "muted" }, "Not recorded")),
      h("td", {}, awardCell(result)),
      h("td", {}, resultPill(summary))
    );
    const target = href("game", game.key);
    const row = h("tr", { class: "link", onclick: () => (location.hash = target) });
    row.append(h("td", {}, modeTag(summary)), h("td", {}, h("a", { href: target }, startedCell(game.startedAt))), ...cells);
    body.append(row);
  }
  return h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, head), body));
}

function pageHead(title, description) {
  return h(
    "div",
    { class: "page-head" },
    h("h2", {}, title),
    description ? h("p", { class: "muted" }, description) : null
  );
}

function recordLine(list) {
  const rec = record(list);
  if (rec.finished === 0) return plural(rec.games, "game") + ", none finished yet";
  return (
    plural(rec.games, "game") + " · " + rec.wins + " won, " + rec.losses + " lost · " +
    winRate(rec) + " win rate"
  );
}

// ---------- Views ----------
// Each view returns { crumbs: [[label, href]...], content: Node }.

function tabs(active) {
  const tab = (id, label, target) =>
    h("a", { class: "tab" + (active === id ? " active" : ""), href: target, "aria-current": active === id ? "page" : null }, label);
  return h("nav", { class: "tabs", "aria-label": "Sections" }, tab("overview", "Overview", "#/"), tab("analytics", "Analytics", href("analytics")));
}

// All-time totals with a switch between resources, awards and development cards.
let totalsTab = "resources"; // remembered while the page stays open

function totalsWidget() {
  const mini = (headings, rows) =>
    h("table", { class: "mini" },
      h("thead", {}, h("tr", {}, h("th", {}, ""), ...headings.map((text) => h("th", { class: "num" }, text)))),
      h("tbody", {}, ...rows));

  const panels = {
    resources: () => {
      const totals = resourceTotals(games);
      const most = Math.max(1, ...totals.map((row) => row.total));
      const sum = totals.reduce((total, row) => total + row.total, 0);
      const list = h("ul");
      for (const row of totals) {
        list.append(h("li", { class: "row" }, h("span", { class: "label" }, resourceLabel(row.name)), bar(row.total / most, row.name), h("span", { class: "count" }, String(row.total))));
      }
      list.append(h("li", { class: "row total" }, h("span", {}, "Total"), h("span", { class: "count" }, String(sum))));
      return [list, h("a", { class: "more", href: href("resources") }, "View breakdown")];
    },
    awards: () => {
      const awards = awardTotals(games);
      const row = (kind, label, counts) =>
        h("tr", {}, h("td", {}, h("span", { class: "pics" }, awardIcon(kind), h("span", { class: "pic-text" }, label))),
          h("td", { class: "num" }, String(counts.atEnd)), h("td", { class: "num" }, String(counts.ever)));
      return [
        mini(["At end", "Ever"], [row("road", "Longest road", awards.longestRoad), row("army", "Largest army", awards.largestArmy)]),
        h("p", { class: "muted note" }, "Games in which you held the award when the game ended, and at any point."),
        h("a", { class: "more", href: href("d", "award") }, "View breakdown"),
      ];
    },
    dev: () => {
      const dev = devCardTotals(games);
      const rows = dev.rows.map((row) =>
        h("tr", {}, h("td", {}, row.label), h("td", { class: "num" }, String(row.bought)), h("td", { class: "num" }, row.card === "victoryPoint" ? "–" : String(row.played))));
      rows.push(h("tr", { class: "total" }, h("td", {}, "Total"), h("td", { class: "num" }, String(dev.bought)), h("td", { class: "num" }, String(dev.played))));
      return [
        mini(["Drawn", "Played"], rows),
        h("p", { class: "muted note" }, "Your own cards. Victory point cards are never played."),
        h("a", { class: "more", href: href("analytics") }, "Win rates in Analytics"),
      ];
    },
  };
  const labels = [["resources", "Resources"], ["awards", "Awards"], ["dev", "Dev cards"]];

  const body = h("div", { class: "totals-body" });
  const switcher = h("div", { class: "switch", role: "tablist", "aria-label": "Totals" });
  const buttons = labels.map(([id, label]) => {
    const button = h("button", { type: "button", role: "tab", onclick: () => show(id) }, label);
    switcher.append(button);
    return [id, button];
  });
  function show(id) {
    totalsTab = panels[id] ? id : "resources";
    for (const [name, button] of buttons) {
      button.classList.toggle("on", name === totalsTab);
      button.setAttribute("aria-selected", String(name === totalsTab));
    }
    body.replaceChildren(...panels[totalsTab]());
  }
  show(totalsTab);
  return h("section", { class: "card tone-sea totals" }, h("h3", {}, "All-time totals"), switcher, body);
}

// Overview: the base totals.
function overviewView() {
  const overall = record(games);
  const tile = (target, value, label, tone, mark) =>
    h("a", { class: "card tile tone-" + tone, href: target },
      h("span", { class: "badge", "aria-hidden": "true" }, mark),
      h("div", {}, h("div", { class: "value" }, value), h("div", { class: "muted" }, label)));

  const tiles = h(
    "div",
    { class: "tiles" },
    tile(href("games"), String(games.length), "Games recorded", "sea", "#"),
    tile(href("d", "result"), overall.wins + " – " + overall.losses, "Won – lost", "wheat", "★"),
    tile(href("d", "result"), winRate(overall), "Win rate, finished games", "wood", "%")
  );

  const widgets = h("div", { class: "widgets fixed" }, totalsWidget());

  const recent = h(
    "section",
    { class: "card" },
    h("h3", {}, "Recent games"),
    games.length
      ? gamesTable(games.slice(0, 5))
      : h("p", { class: "muted" }, "No games recorded yet. Play a game on colonist.io with the extension enabled, then reload this page."),
    games.length > 5 ? h("p", { class: "note" }, h("a", { href: href("games") }, "All " + games.length + " games")) : null
  );

  return { crumbs: [], content: h("div", {}, tabs("overview"), tiles, widgets, recent) };
}

// Analytics: how results vary with the start, the board and the cards played.
const ANALYTICS_SECTIONS = [
  ["start", "Your start"],
  ["board", "The board"],
  ["dev", "Development cards"],
  ["end", "How games ended"],
];

function analyticsView() {
  const content = h("div", {}, tabs("analytics"));
  let tone = 0;
  for (const [section, title] of ANALYTICS_SECTIONS) {
    const widgets = h("div", { class: "widgets" });
    for (const dimension of DIMENSIONS.filter((candidate) => candidate.section === section)) {
      const { rows } = breakdown(games, dimension);
      const list = h("ul");
      if (rows.length === 0) list.append(h("li", { class: "muted" }, "No data yet"));
      for (const row of rows.slice(0, 5)) {
        list.append(
          h("li", { class: "row" },
            h("span", {}, groupPicture(dimension.id, row.value, row.label)),
            h("span", { class: "count", title: row.wins + " won, " + row.losses + " lost" },
              dimension.id === "result" ? plural(row.games.length, "game") : row.wins + "–" + row.losses + " · " + winRate(row)))
        );
      }
      const more = rows.length > 5 ? "View all " + rows.length : "View breakdown";
      widgets.append(
        h("a", { class: "card tone-" + WIDGET_TONES[tone++ % WIDGET_TONES.length], href: href("d", dimension.id) }, h("h3", {}, dimension.title), list, h("span", { class: "more" }, more))
      );
    }
    content.append(h("h2", { class: "section-title" }, title), widgets);
  }
  content.append(h("p", { class: "muted note" }, "Each row shows won–lost and win rate for finished games. With few games in a row, the percentage means little."));
  return { crumbs: [], content };
}

function dimensionView(dimension) {
  const { rows, counted, excluded } = breakdown(games, dimension);
  const most = Math.max(1, ...rows.map((row) => row.games.length));

  const body = h("tbody");
  for (const row of rows) {
    body.append(
      linkRow(
        href("d", dimension.id, row.value),
        groupPicture(dimension.id, row.value, row.label),
        h("td", { class: "bar-cell" }, bar(row.games.length / most)),
        h("td", { class: "num" }, String(row.games.length)),
        h("td", { class: "num" }, String(row.wins)),
        h("td", { class: "num" }, String(row.losses)),
        h("td", { class: "num" }, winRate(row))
      )
    );
  }
  const table = h(
    "div",
    { class: "table-wrap" },
    h(
      "table",
      {},
      h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, ""), h("th", { class: "num" }, "Games"), h("th", { class: "num" }, "Won"), h("th", { class: "num" }, "Lost"), h("th", { class: "num" }, "Win rate"))),
      body
    )
  );

  let note = plural(counted, "game") + " counted.";
  if (excluded) note += " " + plural(excluded, "game") + " left out (" + dimension.excluded + ").";
  note += " Win rate covers finished games only.";

  return {
    crumbs: [["Analytics", href("analytics")], [dimension.title, null]],
    content: h(
      "div",
      {},
      pageHead(dimension.title, dimension.description),
      h("section", { class: "card" }, rows.length ? table : h("p", { class: "muted" }, "No data yet."), h("p", { class: "muted note" }, note))
    ),
  };
}

function groupView(dimension, value) {
  const row = breakdown(games, dimension).rows.find((candidate) => candidate.value === value);
  const label = row ? row.label : dimension.label(value) || value;
  const list = row ? row.games : [];
  return {
    crumbs: [["Analytics", href("analytics")], [dimension.title, href("d", dimension.id)], [label, null]],
    content: h(
      "div",
      {},
      pageHead(dimension.title, recordLine(list)),
      h("p", { class: "group-pic" }, groupPicture(dimension.id, value, label)),
      h("section", { class: "card" }, gamesTable(list))
    ),
  };
}

function resourcesView() {
  const totals = resourceTotals(games);
  const most = Math.max(1, ...totals.map((row) => row.total));
  const body = h("tbody");
  for (const row of totals) {
    body.append(
      linkRow(
        href("resources", row.name),
        resourceLabel(row.name),
        h("td", { class: "bar-cell" }, bar(row.total / most, row.name)),
        h("td", { class: "num" }, String(row.total)),
        h("td", { class: "num" }, row.perGame.toFixed(1)),
        h("td", { class: "num" }, String(row.best))
      )
    );
  }
  const sum = totals.reduce((total, row) => total + row.total, 0);
  return {
    crumbs: [["Resources collected", null]],
    content: h(
      "div",
      {},
      pageHead("Resources collected", sum + " cards across " + plural(games.length, "game") + "."),
      h(
        "section",
        { class: "card" },
        h(
          "div",
          { class: "table-wrap" },
          h(
            "table",
            {},
            h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, ""), h("th", { class: "num" }, "Total"), h("th", { class: "num" }, "Per game"), h("th", { class: "num" }, "Best game"))),
            body
          )
        ),
        h("p", { class: "muted note" }, "From dice rolls and starting settlements. Trades, steals and development cards are not counted. Games joined part-way only count from that point.")
      )
    ),
  };
}

function resourceView(name) {
  const ranked = games
    .slice()
    .sort((a, b) => resourcesOf(b.summary)[name] - resourcesOf(a.summary)[name]);
  const title = name[0].toUpperCase() + name.slice(1);
  return {
    crumbs: [["Resources collected", href("resources")], [title, null]],
    content: h(
      "div",
      {},
      pageHead(title + " collected", "Games ranked by " + name + " collected."),
      h("section", { class: "card" }, gamesTable(ranked, { title, value: (game) => resourcesOf(game.summary)[name] }))
    ),
  };
}

function allGamesView() {
  return {
    crumbs: [["All games", null]],
    content: h("div", {}, pageHead("All games", recordLine(games)), h("section", { class: "card" }, gamesTable(games))),
  };
}

function gameView(game) {
  const summary = game.summary;
  const title = "Game " + (game.settingsId || game.key);
  const started = new Date(game.startedAt).toLocaleString();

  const actions = h(
    "div",
    { class: "buttons" },
    h("button", { type: "button", onclick: () => exportGames([game], "colonist-game-" + game.key + ".json") }, "Export"),
    h("button", {
      type: "button",
      onclick: async () => {
        if (!confirm("Delete this game and everything recorded for it?")) return;
        await deleteGame(game.key);
        games = await loadGames();
        location.hash = href("games");
      },
    }, "Delete")
  );
  const footer = h("section", { class: "card" }, h("p", { class: "muted", style: "margin-bottom:0.75rem" }, plural(game.eventCount, "message") + " recorded."), actions);

  if (!summary) {
    return {
      crumbs: [["All games", href("games")], [title, null]],
      content: h("div", {}, pageHead(title, started), h("section", { class: "card" }, h("p", { class: "muted" }, "This recording has no full snapshot of the game, so it cannot be summarized.")), footer),
    };
  }

  const result = summary.result;
  const tile = (value, label) =>
    h("div", { class: "card tile small" }, h("div", {}, h("div", { class: "value" }, value), h("div", { class: "muted" }, label)));
  const tiles = h(
    "div",
    { class: "tiles" },
    tile(resultPill(summary), result && result.rank ? "Finished in place " + result.rank : "Result"),
    tile(result ? awardText(result) : "–", "Award held at the end"),
    tile(result ? formatDuration(result.durationMs) : "–", result && result.turns ? result.turns + " turns" : "Length")
  );

  // Starting settlements
  const startCard = h("section", { class: "card" }, h("h3", {}, "Starting settlements"));
  if (summary.start) {
    const pair = h("div", { class: "clusters big" });
    summary.start.settlements.forEach((settlement, index) => {
      pair.append(h("figure", {}, settlementCluster(settlement, "both"), h("figcaption", { class: "muted" }, index === 0 ? "First" : "Second")));
    });
    startCard.append(pair);
    startCard.append(h("p", { class: "muted note" }, summary.start.distinctResources + " of 5 resources"));
  } else {
    startCard.append(h("p", { class: "muted" }, "Not recorded: tracking began after the opening placements."));
  }

  // Resources this game
  const counts = resourcesOf(summary);
  const most = Math.max(1, ...Object.values(counts));
  const list = h("ul");
  let total = 0;
  for (const name of RESOURCE_NAMES) {
    total += counts[name];
    list.append(h("li", { class: "row" }, h("span", { class: "label" }, resourceLabel(name)), bar(counts[name] / most, name), h("span", { class: "count" }, String(counts[name]))));
  }
  list.append(h("li", { class: "row" }, h("span", {}, "Total"), h("span", { class: "count" }, String(total))));
  const resourceCard = h("section", { class: "card" }, h("h3", {}, "Resources collected"), list);
  if (!summary.recordedFromStart) {
    resourceCard.append(h("p", { class: "muted note" }, "Tracking began part-way through, so earlier cards are not counted."));
  }

  const players = h("ul");
  for (const player of summary.players) {
    const isMe = player.color === summary.me;
    players.append(
      h("li", { class: "row" }, h("span", { class: isMe ? "me" : "" }, player.username + (isMe ? " (you)" : "")), h("span", { class: "count" }, player.isBot ? "Bot" : "Player"))
    );
  }

  return {
    crumbs: [["All games", href("games")], [title, null]],
    content: h(
      "div",
      {},
      pageHead(title, started),
      h("p", { style: "margin-top:0.75rem" }, h("a", { class: "button", href: href("game", game.key, "replay") }, "Watch replay")),
      tiles,
      h("div", { class: "columns" }, startCard, resourceCard),
      h("section", { class: "card" }, h("h3", {}, "Players"), players),
      footer
    ),
  };
}

function replayView(game) {
  const title = "Game " + (game.settingsId || game.key);
  const holder = h("div", {}, h("p", { class: "muted", style: "margin-top:1rem" }, "Loading replay…"));
  let view = null;
  let left = false;

  getEvents(game.key).then((events) => {
    if (left) return;
    const replay = buildReplay(events);
    if (!replay) {
      holder.replaceChildren(h("p", { class: "muted", style: "margin-top:1rem" }, "This recording has no full snapshot of the game, so it cannot be replayed."));
      return;
    }
    view = createReplayView(replay);
    holder.replaceChildren(view.node);
  });

  return {
    crumbs: [["All games", href("games")], [title, href("game", game.key)], ["Replay", null]],
    content: h("div", {}, pageHead("Replay: " + title, new Date(game.startedAt).toLocaleString()), holder),
    leave() {
      left = true;
      if (view) view.destroy();
    },
  };
}

function notFoundView() {
  return {
    crumbs: [["Not found", null]],
    content: h("div", {}, pageHead("Nothing here", "That page or game does not exist."), h("p", { class: "note" }, h("a", { href: "#/" }, "Back to the dashboard"))),
  };
}

// ---------- Router ----------

function resolve() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return overviewView();
  if (parts[0] === "analytics" && parts.length === 1) return analyticsView();

  if (parts[0] === "d" && parts.length <= 3) {
    const dimension = findDimension(parts[1]);
    if (!dimension) return notFoundView();
    return parts.length === 3 ? groupView(dimension, parts[2]) : dimensionView(dimension);
  }
  if (parts[0] === "resources" && parts.length === 1) return resourcesView();
  if (parts[0] === "resources" && RESOURCE_NAMES.includes(parts[1])) return resourceView(parts[1]);
  if (parts[0] === "games" && parts.length === 1) return allGamesView();
  if (parts[0] === "game" && parts.length <= 3) {
    const game = games.find((candidate) => candidate.key === parts[1]);
    if (!game || (parts.length === 3 && parts[2] !== "replay")) return notFoundView();
    return parts.length === 3 ? replayView(game) : gameView(game);
  }
  return notFoundView();
}

let leaveCurrent = null; // cleanup for the view being replaced

function draw() {
  if (leaveCurrent) leaveCurrent();
  const { crumbs, content, leave } = resolve();
  leaveCurrent = leave || null;

  const trail = document.getElementById("crumbs");
  trail.replaceChildren();
  if (crumbs.length) {
    trail.append(h("a", { href: "#/" }, "Overview"));
    for (const [label, target] of crumbs) {
      trail.append(h("span", { class: "sep" }, "›"), target ? h("a", { href: target }, label) : h("span", {}, label));
    }
  }
  document.getElementById("view").replaceChildren(content);
  window.scrollTo(0, 0);
}

function render() {
  if (!document.startViewTransition) return draw();
  // A second navigation can interrupt the animation; the page still updates.
  const transition = document.startViewTransition(draw);
  transition.ready.catch(() => {});
  transition.finished.catch(() => {});
}

window.addEventListener("hashchange", () => {
  document.getElementById("importStatus").hidden = true;
  render();
});

// ---------- Import / export ----------

document.getElementById("exportAll").addEventListener("click", () =>
  exportGames(games, "colonist-tracker-export.json")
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
    games = await loadGames();
    draw();
  } catch (error) {
    status.textContent = "Could not import that file: " + error.message + ".";
  }
});

// ---------- Start ----------

games = await loadGames();
draw();
