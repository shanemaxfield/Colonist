// Draws a replay: board, scoreboard, step controls and event log.
// createReplayView(replay) returns { node, destroy }.

import { hexCenter, cornerPoint, edgePoints, RESOURCES } from "./lib/board.js";
import { scoreboard } from "./lib/replay.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const HEX_FILL = {
  desert: "#e9d7a0",
  wood: "#4f9f43",
  brick: "#dc7440",
  sheep: "#a5d961",
  wheat: "#f3c531",
  ore: "#a3acb6",
};
const SAND = "#f4e3b5";
// colonist.io player colour numbers. Unlisted numbers get a spare colour.
const PLAYER_PAINT = {
  1: { fill: "#e03a30", edge: "#7d1712" },
  2: { fill: "#2f86e6", edge: "#0f3f7d" },
  3: { fill: "#f28c28", edge: "#8a4708" },
  4: { fill: "#3fae5a", edge: "#1c5e2d" },
  5: { fill: "#474b55", edge: "#101216" },
};
const SPARE_PAINT = [
  { fill: "#8e5bd0", edge: "#40227a" },
  { fill: "#1aa3a3", edge: "#0b5252" },
  { fill: "#c2519c", edge: "#6b1f52" },
  { fill: "#8a6b45", edge: "#46331c" },
];
const SPEEDS = [["Slow", 1400], ["Normal", 700], ["Fast", 250]];

function paint(color) {
  return PLAYER_PAINT[color] || SPARE_PAINT[color % SPARE_PAINT.length];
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
const poly = (pairs, attrs) => svg("polygon", { points: pairs.map(([x, y]) => x + "," + y).join(" "), ...attrs });

function elapsed(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

// ---------- Terrain icons ----------
// Original drawings, each fitting roughly a 0.8 x 0.6 box centred on 0,0.

function tree(dx, dy) {
  const edge = { stroke: "#1f5324", "stroke-width": 0.022, "stroke-linejoin": "round" };
  return [
    svg("rect", { x: dx - 0.035, y: dy + 0.16, width: 0.07, height: 0.13, fill: "#7a4a21" }),
    poly([[dx - 0.19, dy + 0.2], [dx + 0.19, dy + 0.2], [dx, dy - 0.1]], { fill: "#2c7d33", ...edge }),
    poly([[dx - 0.14, dy + 0.03], [dx + 0.14, dy + 0.03], [dx, dy - 0.25]], { fill: "#3d9a44", ...edge }),
  ];
}

const ICONS = {
  wood: () => [...tree(-0.27, 0.04), ...tree(0.27, 0.04), ...tree(0, -0.04)],
  brick: () =>
    [[-0.31, 0.03], [0.03, 0.03], [-0.14, -0.17]].map(([x, y]) =>
      svg("rect", { x, y, width: 0.28, height: 0.17, rx: 0.03, fill: "#f4ad80", stroke: "#7d2f12", "stroke-width": 0.03 })
    ),
  sheep: () => {
    const wool = { fill: "#ffffff", stroke: "#6f7f60", "stroke-width": 0.025 };
    return [
      svg("rect", { x: -0.15, y: 0.1, width: 0.055, height: 0.15, fill: "#3b3b3b" }),
      svg("rect", { x: 0.06, y: 0.1, width: 0.055, height: 0.15, fill: "#3b3b3b" }),
      ...[[-0.17, 0.0], [-0.07, -0.1], [0.07, -0.1], [0.16, 0.0], [0.0, 0.08], [-0.12, 0.08], [0.1, 0.08]].map(([cx, cy]) =>
        svg("circle", { cx, cy, r: 0.095, ...wool })
      ),
      svg("ellipse", { cx: 0, cy: 0, rx: 0.19, ry: 0.11, fill: "#ffffff" }),
      svg("ellipse", { cx: 0.25, cy: -0.05, rx: 0.085, ry: 0.1, fill: "#3b3b3b" }),
    ];
  },
  wheat: () => {
    const parts = [];
    for (const dx of [-0.2, 0, 0.2]) {
      parts.push(svg("line", { x1: dx, y1: 0.28, x2: dx, y2: -0.12, stroke: "#8f6410", "stroke-width": 0.03, "stroke-linecap": "round" }));
      for (const y of [0.02, -0.09, -0.2]) {
        for (const side of [-1, 1]) {
          parts.push(svg("ellipse", {
            cx: dx + side * 0.05, cy: y, rx: 0.04, ry: 0.065, fill: "#fff3ad", stroke: "#8f6410", "stroke-width": 0.016,
            transform: `rotate(${side * 28} ${dx + side * 0.05} ${y})`,
          }));
        }
      }
      parts.push(svg("ellipse", { cx: dx, cy: -0.27, rx: 0.04, ry: 0.065, fill: "#fff3ad", stroke: "#8f6410", "stroke-width": 0.016 }));
    }
    return parts;
  },
  ore: () => {
    const edge = { stroke: "#434b54", "stroke-width": 0.028, "stroke-linejoin": "round" };
    return [
      poly([[-0.32, 0.22], [-0.22, -0.08], [-0.02, -0.24], [0.14, -0.06], [0.2, 0.22]], { fill: "#d3dae1", ...edge }),
      poly([[-0.22, -0.08], [-0.02, -0.24], [-0.04, 0.02]], { fill: "#eef2f6", ...edge }),
      poly([[0.04, 0.22], [0.13, 0.02], [0.29, 0.0], [0.36, 0.22]], { fill: "#e6ebf0", ...edge }),
    ];
  },
  desert: () => {
    const arm = { fill: "none", stroke: "#4f9a4a", "stroke-width": 0.085, "stroke-linecap": "round", "stroke-linejoin": "round" };
    return [
      svg("path", { d: "M 0 0.28 V -0.24", ...arm, "stroke-width": 0.11 }),
      svg("path", { d: "M 0 0.08 H -0.17 V -0.06", ...arm }),
      svg("path", { d: "M 0 0.0 H 0.17 V -0.15", ...arm }),
    ];
  },
};

function icon(name, x, y, scale) {
  const group = svg("g", { transform: `translate(${x.toFixed(3)} ${y.toFixed(3)}) scale(${scale})` });
  group.append(...(ICONS[name] || ICONS.desert)());
  return group;
}

// A small standalone picture of a resource, for cards outside the board.
function iconPicture(name) {
  return svg("svg", { viewBox: "-0.45 -0.36 0.9 0.72", class: "res-icon", "aria-hidden": "true" }, icon(name, 0, 0, 1));
}

// ---------- Board ----------

function hexOutline(center, scale = 1) {
  const list = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    list.push({ x: center.x + Math.cos(angle) * scale, y: center.y + Math.sin(angle) * scale });
  }
  return list;
}

function portPlace(port) {
  const [a, b] = edgePoints(port);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const length = Math.hypot(mid.x, mid.y) || 1;
  return { a, b, label: { x: mid.x + (mid.x / length) * 0.95, y: mid.y + (mid.y / length) * 0.95 } };
}

function pips(number) {
  return 6 - Math.abs(7 - number);
}

function buildBoard(map) {
  const hexes = Object.values(map.tileHexStates || {});
  const ports = Object.values(map.portEdgeStates || {}).map((port) => ({ port, ...portPlace(port) }));

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (p, pad) => {
    minX = Math.min(minX, p.x - pad); maxX = Math.max(maxX, p.x + pad);
    minY = Math.min(minY, p.y - pad); maxY = Math.max(maxY, p.y + pad);
  };
  for (const hex of hexes) for (const p of hexOutline(hexCenter(hex), 1.36)) grow(p, 0.1);
  for (const place of ports) grow(place.label, 0.5);

  const root = svg("svg", {
    viewBox: [minX, minY, maxX - minX, maxY - minY].map((n) => n.toFixed(3)).join(" "),
    class: "board",
    role: "img",
    "aria-label": "Game board",
  });

  // Shallows, then beach, then tiles.
  for (const hex of hexes) root.append(svg("polygon", { points: points(hexOutline(hexCenter(hex), 1.36)), class: "shallows" }));
  for (const hex of hexes) root.append(svg("polygon", { points: points(hexOutline(hexCenter(hex), 1.2)), fill: SAND, stroke: SAND, "stroke-width": 0.08, "stroke-linejoin": "round" }));

  // Piers under the port badges.
  for (const place of ports) {
    for (const end of [place.a, place.b]) {
      const line = { x1: place.label.x, y1: place.label.y, x2: end.x, y2: end.y };
      root.append(svg("line", { ...line, class: "pier-edge" }), svg("line", { ...line, class: "pier" }));
    }
  }

  for (const hex of hexes) {
    const center = hexCenter(hex);
    const resource = RESOURCES[hex.type] || "desert";
    root.append(
      svg("polygon", { points: points(hexOutline(center, 0.95)), fill: HEX_FILL[resource] || HEX_FILL.desert, class: "hex-shape" },
        svg("title", {}, resource + (hex.diceNumber ? " " + hex.diceNumber : ""))),
      svg("polygon", { points: points(hexOutline(center, 0.86)), class: "hex-inner" })
    );
    if (!hex.diceNumber) {
      root.append(icon(resource, center.x, center.y, 0.95));
      continue;
    }
    root.append(icon(resource, center.x, center.y - 0.36, 0.78));
    const hot = hex.diceNumber === 6 || hex.diceNumber === 8;
    const tokenY = center.y + 0.3;
    root.append(
      svg("circle", { cx: center.x, cy: tokenY + 0.03, r: 0.31, class: "token-shadow" }),
      svg("circle", { cx: center.x, cy: tokenY, r: 0.31, class: "token" }),
      svg("text", { x: center.x, y: tokenY - 0.05, class: "token-text" + (hot ? " hot" : "") }, String(hex.diceNumber))
    );
    const count = pips(hex.diceNumber);
    for (let i = 0; i < count; i++) {
      root.append(svg("circle", { cx: center.x + (i - (count - 1) / 2) * 0.062, cy: tokenY + 0.17, r: 0.022, class: "pip" + (hot ? " hot" : "") }));
    }
  }

  for (const place of ports) {
    const resource = RESOURCES[place.port.type - 1]; // type 1 is the 3:1 port
    const general = place.port.type === 1 || !resource;
    const { x, y } = place.label;
    root.append(
      svg("circle", { cx: x, cy: y + 0.03, r: 0.37, class: "token-shadow" }),
      svg("circle", { cx: x, cy: y, r: 0.37, class: "port" }, svg("title", {}, general ? "3:1 port" : "2:1 " + resource + " port")),
      general ? svg("text", { x, y: y - 0.1, class: "port-any" }, "?") : icon(resource, x, y - 0.1, 0.5),
      svg("text", { x, y: y + 0.2, class: "port-text" }, general ? "3:1" : "2:1")
    );
  }

  const pieces = svg("g", {});
  root.append(pieces);
  return { root, pieces };
}

const DIE_PIPS = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

function die(value, x, y) {
  const size = 0.62;
  const group = svg("g", { class: "die" }, svg("rect", { x, y, width: size, height: size, rx: 0.12 }));
  for (const [dx, dy] of DIE_PIPS[value] || []) {
    group.append(svg("circle", { cx: x + size / 2 + dx * 0.17, cy: y + size / 2 + dy * 0.17, r: 0.058 }));
  }
  return group;
}

function drawPieces(layer, map, step, board) {
  layer.replaceChildren();
  const changedEdges = new Set(step.changed.edges);
  const changedCorners = new Set(step.changed.corners);

  for (const [index, edge] of Object.entries(map.tileEdgeStates || {})) {
    if (edge.owner === undefined) continue;
    const [a, b] = edgePoints(edge);
    const inset = (from, to) => ({ x: from.x + (to.x - from.x) * 0.2, y: from.y + (to.y - from.y) * 0.2 });
    const p = inset(a, b), q = inset(b, a);
    const line = { x1: p.x, y1: p.y, x2: q.x, y2: q.y };
    const colours = paint(edge.owner);
    if (changedEdges.has(Number(index))) layer.append(svg("line", { ...line, class: "new-road" }));
    layer.append(
      svg("line", { ...line, class: "road-edge", stroke: colours.edge }),
      svg("line", { ...line, class: "road", stroke: colours.fill })
    );
  }

  for (const [index, corner] of Object.entries(map.tileCornerStates || {})) {
    if (corner.owner === undefined) continue;
    const c = cornerPoint(corner);
    const colours = paint(corner.owner);
    const city = corner.buildingType === 2;
    if (changedCorners.has(Number(index))) layer.append(svg("circle", { cx: c.x, cy: c.y, r: 0.5, class: "new-piece" }));
    const shape = city
      ? [[-0.31, 0.22], [-0.31, -0.1], [-0.14, -0.32], [0.03, -0.1], [0.03, -0.03], [0.31, -0.03], [0.31, 0.22]]
      : [[-0.2, 0.2], [-0.2, -0.05], [0, -0.27], [0.2, -0.05], [0.2, 0.2]];
    const roof = city ? [[-0.31, -0.1], [-0.14, -0.32], [0.03, -0.1]] : [[-0.2, -0.05], [0, -0.27], [0.2, -0.05]];
    const move = (pairs) => pairs.map(([x, y]) => [(c.x + x).toFixed(3), (c.y + y).toFixed(3)]);
    layer.append(
      svg("ellipse", { cx: c.x, cy: c.y + 0.21, rx: city ? 0.33 : 0.23, ry: 0.07, class: "piece-shadow" }),
      svg("g", {},
        svg("title", {}, city ? "City" : "Settlement"),
        poly(move(shape), { fill: colours.fill, stroke: colours.edge, class: "building" }),
        svg("polyline", { points: move(roof).map((pair) => pair.join(",")).join(" "), class: "roof" }))
    );
  }

  const robberHex = (map.tileHexStates || {})[board.robberTile];
  if (robberHex) {
    const c = hexCenter(robberHex);
    const x = c.x, y = c.y - 0.3;
    layer.append(
      svg("g", { class: "robber" },
        svg("title", {}, "Robber"),
        svg("ellipse", { cx: x, cy: y + 0.3, rx: 0.2, ry: 0.06, class: "piece-shadow" }),
        svg("path", { d: `M ${x - 0.17} ${y + 0.3} Q ${x - 0.22} ${y - 0.12} ${x} ${y - 0.12} Q ${x + 0.22} ${y - 0.12} ${x + 0.17} ${y + 0.3} Z` }),
        svg("circle", { cx: x, cy: y - 0.2, r: 0.14 }))
    );
  }

}

function dicePicture(dice) {
  return svg("svg", { viewBox: "0 0 1.5 0.72", class: "dice", role: "img", "aria-label": "Last roll " + dice[0] + " and " + dice[1] },
    die(dice[0], 0.05, 0.05), die(dice[1], 0.83, 0.05));
}

// ---------- View ----------

export function createReplayView(replay) {
  const steps = replay.steps;
  let index = 0;
  let timer = null;
  let delay = SPEEDS[1][1];

  const { root: boardSvg, pieces } = buildBoard(steps[0].state.mapState);

  const playerBar = h("div", { class: "players" });
  const info = h("p", { class: "muted note" });
  const hand = h("div", { class: "hand" });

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

  function stat(label, value, title) {
    return h("div", { class: "stat", title }, h("span", { class: "stat-value" }, String(value)), h("span", { class: "stat-label" }, label));
  }

  function show() {
    const step = steps[index];
    const board = scoreboard(step.state, replay);
    drawPieces(pieces, step.state.mapState, step, board);

    playerBar.replaceChildren();
    for (const row of board.rows) {
      const colours = paint(row.color);
      const awards = [row.longestRoad ? "Longest road" : null, row.largestArmy ? "Largest army" : null].filter(Boolean);
      playerBar.append(
        h("div", { class: "player" + (row.color === board.currentPlayer ? " current" : "") },
          h("div", { class: "player-name", style: "background:" + colours.fill + ";border-color:" + colours.edge },
            h("span", { class: "points", title: "Victory points" }, String(row.points)),
            h("span", { class: "name" }, row.username + (row.isMe ? " (you)" : ""))),
          h("div", { class: "player-stats" },
            stat("Cards", row.cards, "Resource cards in hand"),
            stat("Dev", row.developmentCards, "Development cards in hand"),
            stat("Knights", row.knightsPlayed, "Knights played"),
            stat("Road", row.roadLength, "Longest connected road")),
          h("div", { class: "player-awards" }, ...awards.map((award) => h("span", { class: "tag" }, award))))
      );
    }

    const turnPlayer = board.rows.find((row) => row.color === board.currentPlayer);
    info.textContent = "Turn " + board.turn + (turnPlayer ? " · " + turnPlayer.username + " to play" : "");

    hand.replaceChildren();
    if (board.dice) hand.append(dicePicture(board.dice));
    const mine = board.rows.find((row) => row.isMe);
    if (mine) {
      hand.append(h("span", { class: "hand-label" }, "Your hand"));
      for (const [name, count] of Object.entries(mine.hand)) {
        hand.append(
          h("div", { class: "res-card" + (count ? "" : " empty"), style: "background:" + HEX_FILL[name], title: name },
            iconPicture(name), h("span", { class: "res-count" }, String(count)))
        );
      }
      hand.append(h("div", { class: "res-card dev" + (mine.developmentCards ? "" : " empty"), title: "Development cards" },
        h("span", { class: "dev-mark" }, "Dev"), h("span", { class: "res-count" }, String(mine.developmentCards))));
    }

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

  const node = h("div", { class: "replay" },
    playerBar,
    h("div", { class: "replay-top" },
      h("section", { class: "board-card" }, boardSvg, hand),
      h("section", { class: "card events-card" }, h("h3", {}, "Events"), info, logList)),
    h("section", { class: "card" }, controls,
      h("p", { class: "muted note" }, "Arrow keys step; space plays and pauses. Opponents' cards are hidden, so only their counts are shown.")));

  show();
  return {
    node,
    destroy() {
      stop();
      document.removeEventListener("keydown", onKey);
    },
  };
}
