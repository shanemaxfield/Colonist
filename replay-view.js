// Draws a replay: board, scoreboard, step controls and event log.
// createReplayView(replay) returns { node, destroy }.

import { hexCenter, cornerPoint, edgePoints, RESOURCES } from "./lib/board.js";
import { scoreboard } from "./lib/replay.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const HEX_FILL = {
  desert: "#d8c690",
  wood: "#3f7d3a",
  brick: "#c0582f",
  sheep: "#a3d16d",
  wheat: "#e6b93c",
  ore: "#8a8f98",
};
// colonist.io player colour numbers. Unlisted numbers get a spare colour.
const PLAYER_FILL = { 1: "#d64541", 2: "#2f7fd9", 3: "#e8892b", 4: "#3a9d5d", 5: "#2b2d33" };
const SPARE_FILLS = ["#8e5bd0", "#1aa3a3", "#c2519c", "#8a6b45"];
const SPEEDS = [["Slow", 1400], ["Normal", 700], ["Fast", 250]];

function playerFill(color) {
  return PLAYER_FILL[color] || SPARE_FILLS[color % SPARE_FILLS.length];
}

function svg(tag, attrs, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs || {})) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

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

const points = (list) => list.map((p) => p.x.toFixed(3) + "," + p.y.toFixed(3)).join(" ");

function elapsed(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

// ---------- Board ----------

function hexOutline(center) {
  const list = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    list.push({ x: center.x + Math.cos(angle), y: center.y + Math.sin(angle) });
  }
  return list;
}

function portPlace(port) {
  const [a, b] = edgePoints(port);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const length = Math.hypot(mid.x, mid.y) || 1;
  return { a, b, label: { x: mid.x + (mid.x / length) * 0.78, y: mid.y + (mid.y / length) * 0.78 } };
}

function buildBoard(map) {
  const hexes = Object.entries(map.tileHexStates || {});
  const ports = Object.values(map.portEdgeStates || {}).map((port) => ({ port, ...portPlace(port) }));

  // Bounds from hex outlines and port labels.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (p, pad) => {
    minX = Math.min(minX, p.x - pad); maxX = Math.max(maxX, p.x + pad);
    minY = Math.min(minY, p.y - pad); maxY = Math.max(maxY, p.y + pad);
  };
  for (const [, hex] of hexes) for (const p of hexOutline(hexCenter(hex))) grow(p, 0.15);
  for (const place of ports) grow(place.label, 0.5);

  const root = svg("svg", {
    viewBox: [minX, minY, maxX - minX, maxY - minY].map((n) => n.toFixed(3)).join(" "),
    class: "board",
    role: "img",
    "aria-label": "Game board",
  });

  for (const place of ports) {
    for (const end of [place.a, place.b]) {
      root.append(svg("line", { x1: place.label.x, y1: place.label.y, x2: end.x, y2: end.y, class: "port-line" }));
    }
  }

  for (const [, hex] of hexes) {
    const center = hexCenter(hex);
    const resource = RESOURCES[hex.type] || "desert";
    root.append(svg("polygon", { points: points(hexOutline(center)), fill: HEX_FILL[resource] || HEX_FILL.desert, class: "hex-shape" }, svg("title", {}, resource + (hex.diceNumber ? " " + hex.diceNumber : ""))));
    if (hex.diceNumber) {
      const hot = hex.diceNumber === 6 || hex.diceNumber === 8;
      root.append(
        svg("circle", { cx: center.x, cy: center.y, r: 0.36, class: "token" }),
        svg("text", { x: center.x, y: center.y, class: "token-text" + (hot ? " hot" : "") }, String(hex.diceNumber))
      );
    }
  }

  for (const place of ports) {
    const resource = RESOURCES[place.port.type - 1]; // type 1 is the 3:1 port
    const general = place.port.type === 1 || !resource;
    root.append(
      svg("circle", { cx: place.label.x, cy: place.label.y, r: 0.36, class: "port", fill: general ? "#f3efe4" : HEX_FILL[resource] },
        svg("title", {}, general ? "3:1 port" : "2:1 " + resource + " port")),
      svg("text", { x: place.label.x, y: place.label.y, class: "port-text" }, general ? "3:1" : "2:1")
    );
  }

  const pieces = svg("g", {});
  root.append(pieces);
  return { root, pieces };
}

function drawPieces(layer, map, step, robberTile) {
  layer.replaceChildren();
  const changedEdges = new Set(step.changed.edges);
  const changedCorners = new Set(step.changed.corners);

  for (const [index, edge] of Object.entries(map.tileEdgeStates || {})) {
    if (edge.owner === undefined) continue;
    const [a, b] = edgePoints(edge);
    const inset = (from, to) => ({ x: from.x + (to.x - from.x) * 0.2, y: from.y + (to.y - from.y) * 0.2 });
    const p = inset(a, b), q = inset(b, a);
    const line = { x1: p.x, y1: p.y, x2: q.x, y2: q.y };
    if (changedEdges.has(Number(index))) layer.append(svg("line", { ...line, class: "new-road" }));
    layer.append(svg("line", { ...line, class: "road-edge" }), svg("line", { ...line, class: "road", stroke: playerFill(edge.owner) }));
  }

  for (const [index, corner] of Object.entries(map.tileCornerStates || {})) {
    if (corner.owner === undefined) continue;
    const c = cornerPoint(corner);
    if (changedCorners.has(Number(index))) layer.append(svg("circle", { cx: c.x, cy: c.y, r: 0.46, class: "new-piece" }));
    const at = (dx, dy) => ({ x: c.x + dx, y: c.y + dy });
    const shape =
      corner.buildingType === 2
        ? [at(-0.3, 0.22), at(-0.3, -0.1), at(-0.12, -0.3), at(0.06, -0.1), at(0.3, -0.1), at(0.3, 0.22)]
        : [at(-0.19, 0.19), at(-0.19, -0.05), at(0, -0.25), at(0.19, -0.05), at(0.19, 0.19)];
    layer.append(
      svg("polygon", { points: points(shape), fill: playerFill(corner.owner), class: "building" },
        svg("title", {}, corner.buildingType === 2 ? "City" : "Settlement"))
    );
  }

  const robberHex = (map.tileHexStates || {})[robberTile];
  if (robberHex) {
    const c = hexCenter(robberHex);
    const x = c.x + 0.5, y = c.y + 0.1;
    layer.append(
      svg("g", { class: "robber" },
        svg("title", {}, "Robber"),
        svg("path", { d: `M ${x - 0.17} ${y + 0.3} Q ${x - 0.2} ${y - 0.12} ${x} ${y - 0.12} Q ${x + 0.2} ${y - 0.12} ${x + 0.17} ${y + 0.3} Z` }),
        svg("circle", { cx: x, cy: y - 0.22, r: 0.13 }))
    );
  }
}

// ---------- View ----------

export function createReplayView(replay) {
  const steps = replay.steps;
  let index = 0;
  let timer = null;
  let delay = SPEEDS[1][1];

  const { root: boardSvg, pieces } = buildBoard(steps[0].state.mapState);

  const scoreBody = h("tbody");
  const info = h("p", { class: "muted note" });
  const hand = h("p", { class: "note" });

  const slider = h("input", { type: "range", min: "0", max: String(steps.length - 1), value: "0", "aria-label": "Step" });
  const position = h("span", { class: "muted position" });
  const playButton = h("button", { type: "button" }, "Play");
  const speed = h("select", { "aria-label": "Speed" }, ...SPEEDS.map(([label, ms]) => h("option", { value: String(ms), selected: ms === delay }, label)));

  const logList = h("ol", { class: "replay-log" });
  const logItems = steps.map((step, i) => {
    const text = step.lines.length ? step.lines.join(" · ") : "Board changed";
    const item = h("li", { onclick: () => go(i) }, h("span", { class: "time" }, elapsed(step.t - steps[0].t)), h("span", {}, text));
    logList.append(item);
    return item;
  });

  function show() {
    const step = steps[index];
    const board = scoreboard(step.state, replay);
    drawPieces(pieces, step.state.mapState, step, board.robberTile);

    scoreBody.replaceChildren();
    for (const row of board.rows) {
      const awards = [row.longestRoad ? "Longest road" : null, row.largestArmy ? "Largest army" : null].filter(Boolean);
      const name = h("td", {},
        h("span", { class: "dot", style: "background:" + playerFill(row.color) }),
        h("span", { class: row.isMe ? "me" : "" }, row.username + (row.isMe ? " (you)" : "")),
        ...awards.map((award) => h("span", { class: "tag" }, award)));
      scoreBody.append(
        h("tr", { class: row.color === board.currentPlayer ? "current" : "" },
          name,
          h("td", { class: "num" }, String(row.points)),
          h("td", { class: "num" }, String(row.cards)),
          h("td", { class: "num" }, String(row.developmentCards)),
          h("td", { class: "num" }, String(row.knightsPlayed)),
          h("td", { class: "num" }, String(row.roadLength)))
      );
    }

    const turnPlayer = board.rows.find((row) => row.color === board.currentPlayer);
    info.textContent =
      "Turn " + board.turn + (turnPlayer ? " · " + turnPlayer.username + " to play" : "") +
      (board.dice ? " · last roll " + board.dice[0] + " + " + board.dice[1] + " = " + (board.dice[0] + board.dice[1]) : "");

    const mine = board.rows.find((row) => row.isMe);
    hand.textContent = mine
      ? "Your hand: " + (Object.entries(mine.hand).filter(([, n]) => n > 0).map(([name, n]) => name + " " + n).join(" · ") || "empty")
      : "";

    slider.value = String(index);
    position.textContent = "Step " + (index + 1) + " of " + steps.length + " · " + elapsed(step.t - steps[0].t);

    for (const item of logList.querySelectorAll(".current")) item.classList.remove("current");
    const item = logItems[index];
    item.classList.add("current");
    // Scroll the log itself, never the page.
    const top = item.offsetTop - logList.offsetTop;
    if (top < logList.scrollTop || top + item.offsetHeight > logList.scrollTop + logList.clientHeight) {
      logList.scrollTop = top - logList.clientHeight / 2 + item.offsetHeight / 2;
    }
  }

  function go(target) {
    index = Math.max(0, Math.min(steps.length - 1, target));
    if (index === steps.length - 1) stop();
    show();
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    playButton.textContent = "Play";
  }

  function play() {
    if (index === steps.length - 1) index = 0;
    playButton.textContent = "Pause";
    clearInterval(timer);
    timer = setInterval(() => go(index + 1), delay);
    show();
  }

  playButton.addEventListener("click", () => (timer ? stop() : play()));
  slider.addEventListener("input", () => { stop(); go(Number(slider.value)); });
  speed.addEventListener("change", () => { delay = Number(speed.value); if (timer) play(); });

  function onKey(event) {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    if (event.key === "ArrowRight") { stop(); go(index + 1); }
    else if (event.key === "ArrowLeft") { stop(); go(index - 1); }
    else if (event.key === " ") { event.preventDefault(); timer ? stop() : play(); }
  }
  document.addEventListener("keydown", onKey);

  const button = (label, title, action) => h("button", { type: "button", title, "aria-label": title, onclick: () => { stop(); action(); } }, label);
  const controls = h("div", { class: "replay-controls" },
    button("⏮", "First step", () => go(0)),
    button("◀", "Previous step", () => go(index - 1)),
    playButton,
    button("▶", "Next step", () => go(index + 1)),
    button("⏭", "Last step", () => go(steps.length - 1)),
    slider, speed, position);

  const scores = h("table", { class: "scores" },
    h("thead", {}, h("tr", {},
      h("th", {}, "Player"),
      h("th", { class: "num", title: "Victory points" }, "VP"),
      h("th", { class: "num", title: "Resource cards in hand" }, "Cards"),
      h("th", { class: "num", title: "Development cards in hand" }, "Dev"),
      h("th", { class: "num", title: "Knights played" }, "Knights"),
      h("th", { class: "num", title: "Longest connected road" }, "Road"))),
    scoreBody);

  const node = h("div", {},
    h("div", { class: "replay-top" },
      h("section", { class: "card board-card" }, boardSvg,
        h("div", { class: "legend" }, ...RESOURCES.slice(1).map((name) =>
          h("span", {}, h("span", { class: "dot", style: "background:" + HEX_FILL[name] }), name)))),
      h("section", { class: "card" }, h("h3", {}, "Scoreboard"), h("div", { class: "table-wrap" }, scores), info, hand,
        h("p", { class: "muted note" }, "Opponents' cards are hidden, so only their counts are shown. Their victory point cards stay hidden until the game ends."))),
    h("section", { class: "card" }, controls, h("p", { class: "muted note" }, "Arrow keys step; space plays and pauses.")),
    h("section", { class: "card" }, h("h3", {}, "Events"), logList));

  show();
  return {
    node,
    destroy() {
      stop();
      document.removeEventListener("keydown", onKey);
    },
  };
}
