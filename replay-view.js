// Draws a replay: board, scoreboard, step controls and event log.
// createReplayView(replay) returns { node, destroy }.

import { hexCenter, cornerPoint, edgePoints, RESOURCES } from "./lib/board.js";
import { scoreboard } from "./lib/replay.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const HEX_FILL = {
  desert: "#d2c690",
  wood: "#1f9a3c",
  brick: "#e2652d",
  sheep: "#8fc021",
  wheat: "#f0b92d",
  ore: "#abacab",
};
const SAND = "#e9c98c";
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

// Mixes a #rrggbb colour toward white (amount > 0) or black (amount < 0).
function shade(hex, amount) {
  const target = amount > 0 ? 255 : 0;
  const mix = Math.abs(amount);
  const part = (i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - mix) + target * mix);
  return "#" + [1, 3, 5].map((i) => part(i).toString(16).padStart(2, "0")).join("");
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

// ---------- Terrain art ----------
// Original drawings. Each scene fits a box about 1.2 wide and 0.7 tall,
// centred on 0,0, and is placed in the upper half of its tile.

function tree(dx, dy, size = 1, dark = false) {
  const edge = { stroke: "#17421c", "stroke-width": 0.02, "stroke-linejoin": "round" };
  const low = dark ? "#236b2b" : "#2c7d33";
  const mid = dark ? "#2c7d33" : "#379140";
  const top = dark ? "#379140" : "#49a94f";
  const at = (x, y) => [dx + x * size, dy + y * size];
  return [
    svg("rect", { x: dx - 0.03 * size, y: dy + 0.15 * size, width: 0.06 * size, height: 0.12 * size, fill: "#6b3f1c", stroke: "#3d2410", "stroke-width": 0.012 }),
    poly([at(-0.19, 0.2), at(0.19, 0.2), at(0, -0.06)], { fill: low, ...edge }),
    poly([at(-0.15, 0.06), at(0.15, 0.06), at(0, -0.18)], { fill: mid, ...edge }),
    poly([at(-0.11, -0.07), at(0.11, -0.07), at(0, -0.3)], { fill: top, ...edge }),
  ];
}

function brickRow(x, y, count) {
  const parts = [];
  for (let i = 0; i < count; i++) {
    const bx = x + i * 0.27;
    parts.push(
      svg("rect", { x: bx, y, width: 0.255, height: 0.15, rx: 0.025, fill: "#f6b189", stroke: "#73290f", "stroke-width": 0.028 }),
      svg("line", { x1: bx + 0.05, y1: y + 0.045, x2: bx + 0.16, y2: y + 0.045, stroke: "#ffe0cb", "stroke-width": 0.024, "stroke-linecap": "round" })
    );
  }
  return parts;
}

function sheepShape(dx, dy, size = 1) {
  const wool = { fill: "#ffffff", stroke: "#5e6f52", "stroke-width": 0.022 };
  const at = (x) => dx + x * size;
  const up = (y) => dy + y * size;
  return [
    svg("rect", { x: at(-0.14), y: up(0.08), width: 0.05 * size, height: 0.15 * size, rx: 0.015, fill: "#34312f" }),
    svg("rect", { x: at(0.05), y: up(0.08), width: 0.05 * size, height: 0.15 * size, rx: 0.015, fill: "#34312f" }),
    ...[[-0.17, 0.0], [-0.08, -0.1], [0.06, -0.1], [0.15, 0.0], [0.0, 0.08], [-0.12, 0.07], [0.1, 0.07]].map(([x, y]) =>
      svg("circle", { cx: at(x), cy: up(y), r: 0.09 * size, ...wool })
    ),
    svg("ellipse", { cx: at(0), cy: up(0), rx: 0.18 * size, ry: 0.1 * size, fill: "#ffffff" }),
    svg("ellipse", { cx: at(0.24), cy: up(-0.05), rx: 0.085 * size, ry: 0.1 * size, fill: "#34312f" }),
    svg("ellipse", { cx: at(0.2), cy: up(-0.14), rx: 0.035 * size, ry: 0.05 * size, fill: "#34312f", transform: `rotate(-35 ${at(0.2)} ${up(-0.14)})` }),
    svg("circle", { cx: at(0.26), cy: up(-0.07), r: 0.016 * size, fill: "#ffffff" }),
  ];
}

function wheatStalk(dx, lean) {
  const parts = [];
  const tipX = dx + lean * 0.5;
  const pivot = `${dx} 0.3`;
  const group = svg("g", { transform: `rotate(${lean * 40} ${pivot})` });
  group.append(svg("line", { x1: dx, y1: 0.3, x2: dx, y2: -0.1, stroke: "#8a5f0e", "stroke-width": 0.028, "stroke-linecap": "round" }));
  for (const y of [0.04, -0.07, -0.18]) {
    for (const side of [-1, 1]) {
      group.append(svg("ellipse", {
        cx: dx + side * 0.048, cy: y, rx: 0.038, ry: 0.066, fill: "#fff0a0", stroke: "#8a5f0e", "stroke-width": 0.016,
        transform: `rotate(${side * 28} ${dx + side * 0.048} ${y})`,
      }));
    }
  }
  group.append(svg("ellipse", { cx: dx, cy: -0.26, rx: 0.038, ry: 0.068, fill: "#fff0a0", stroke: "#8a5f0e", "stroke-width": 0.016 }));
  parts.push(group);
  return parts;
}

function tuft(x, y, colour) {
  return svg("path", {
    d: `M ${x - 0.07} ${y} l 0.035 -0.09 l 0.03 0.06 l 0.035 -0.1 l 0.04 0.13 Z`,
    fill: colour, opacity: 0.55,
  });
}

function pebble(x, y, colour) {
  return svg("ellipse", { cx: x, cy: y, rx: 0.06, ry: 0.035, fill: colour, opacity: 0.6 });
}

const ICONS = {
  wood: () => [tuft(-0.42, 0.26, "#0c5c22"), tuft(0.42, 0.26, "#0c5c22"), ...tree(0, 0.0, 1.25)],
  brick: () => [
    pebble(-0.46, 0.22, "#8d3411"), pebble(0.46, 0.2, "#8d3411"),
    ...brickRow(-0.27, 0.1, 2), ...brickRow(-0.4, -0.06, 3), ...brickRow(-0.27, -0.22, 2),
  ],
  sheep: () => [tuft(-0.46, 0.26, "#4d7d0c"), tuft(0.5, 0.26, "#4d7d0c"), ...sheepShape(-0.03, 0.02, 1.2)],
  wheat: () => [
    tuft(-0.42, 0.28, "#b07d0d"), tuft(0.42, 0.28, "#b07d0d"),
    ...wheatStalk(0, -0.5), ...wheatStalk(0, 0.5), ...wheatStalk(0, 0),
  ],
  ore: () => {
    const rock = (cx, cy, rx, ry) => svg("ellipse", { cx, cy, rx, ry, fill: "#f1f2f3", stroke: "#6d7177", "stroke-width": 0.028 });
    return [
      pebble(-0.46, 0.22, "#6d7177"), pebble(0.46, 0.2, "#6d7177"),
      rock(0.0, -0.12, 0.16, 0.11), rock(-0.17, 0.06, 0.17, 0.115), rock(0.15, 0.08, 0.17, 0.115), rock(0.34, -0.05, 0.085, 0.06),
    ];
  },
  desert: () => {
    const arm = { fill: "none", stroke: "#7f9a52", "stroke-width": 0.085, "stroke-linecap": "round", "stroke-linejoin": "round" };
    const rim = { ...arm, stroke: "#4b6328" };
    const body = ["M 0 0.26 V -0.26", "M 0 0.06 H -0.17 V -0.08", "M 0 -0.02 H 0.17 V -0.17"];
    return [
      pebble(0.42, 0.24, "#8c7d45"), pebble(-0.4, 0.26, "#8c7d45"),
      ...body.map((d, i) => svg("path", { d, ...rim, "stroke-width": i === 0 ? 0.15 : 0.125 })),
      ...body.map((d, i) => svg("path", { d, ...arm, "stroke-width": i === 0 ? 0.11 : 0.085 })),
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
  const out = { x: mid.x / length, y: mid.y / length };
  return { a, b, out, label: { x: mid.x + out.x * 1.12, y: mid.y + out.y * 1.12 } };
}

function pips(number) {
  return 6 - Math.abs(7 - number);
}

// A port marker: a banner showing the resource and rate, standing in a boat.
function portMarker(place) {
  const resource = RESOURCES[place.port.type - 1]; // type 1 is the 3:1 port
  const general = place.port.type === 1 || !resource;
  const { x, y } = place.label;
  const w = 0.27; // half width of the banner
  const top = y - 0.42, split = y - 0.02, bottom = y + 0.3;
  const group = svg("g", {}, svg("title", {}, general ? "3:1 port" : "2:1 " + resource + " port"));
  group.append(
    svg("ellipse", { cx: x, cy: bottom + 0.1, rx: 0.42, ry: 0.1, class: "ripple" }),
    svg("path", { d: `M ${x - 0.4} ${bottom - 0.06} Q ${x} ${bottom + 0.12} ${x + 0.4} ${bottom - 0.06} L ${x + 0.33} ${bottom + 0.1} Q ${x} ${bottom + 0.2} ${x - 0.33} ${bottom + 0.1} Z`, class: "boat" }),
    svg("path", { d: `M ${x - w} ${bottom} V ${top + 0.1} Q ${x - w} ${top} ${x - w + 0.1} ${top} H ${x + w - 0.1} Q ${x + w} ${top} ${x + w} ${top + 0.1} V ${bottom} Z`, class: "banner" }),
    svg("path", { d: `M ${x - w} ${split} V ${top + 0.1} Q ${x - w} ${top} ${x - w + 0.1} ${top} H ${x + w - 0.1} Q ${x + w} ${top} ${x + w} ${top + 0.1} V ${split} Z`, fill: general ? "#2f6fe0" : HEX_FILL[resource], class: "banner-top" }),
    general ? svg("text", { x, y: y - 0.22, class: "port-any" }, "?") : icon(resource, x, y - 0.22, 0.42),
    svg("text", { x, y: y + 0.14, class: "port-text" }, general ? "3:1" : "2:1")
  );
  return group;
}

function buildBoard(map) {
  const hexes = Object.values(map.tileHexStates || {});
  const ports = Object.values(map.portEdgeStates || {}).map((port) => ({ port, ...portPlace(port) }));

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (p, pad) => {
    minX = Math.min(minX, p.x - pad); maxX = Math.max(maxX, p.x + pad);
    minY = Math.min(minY, p.y - pad); maxY = Math.max(maxY, p.y + pad);
  };
  for (const hex of hexes) for (const p of hexOutline(hexCenter(hex), 1.3)) grow(p, 0.1);
  for (const place of ports) grow(place.label, 0.6);

  const root = svg("svg", {
    viewBox: [minX, minY, maxX - minX, maxY - minY].map((n) => n.toFixed(3)).join(" "),
    class: "board",
    role: "img",
    "aria-label": "Game board",
  });

  // A slight lift toward the middle of each tile keeps the flat colours from looking dead.
  const defs = svg("defs", {});
  for (const [name, colour] of Object.entries(HEX_FILL)) {
    defs.append(
      svg("radialGradient", { id: "tile-" + name, cx: "50%", cy: "45%", r: "70%" },
        svg("stop", { offset: "0%", "stop-color": shade(colour, 0.1) }),
        svg("stop", { offset: "100%", "stop-color": colour }))
    );
  }
  root.append(defs);

  // Foam, then beach, then tiles.
  const rounded = { "stroke-linejoin": "round" };
  for (const hex of hexes) root.append(svg("polygon", { points: points(hexOutline(hexCenter(hex), 1.2)), class: "foam", ...rounded }));
  for (const hex of hexes) root.append(svg("polygon", { points: points(hexOutline(hexCenter(hex), 1.1)), fill: SAND, stroke: SAND, "stroke-width": 0.16, ...rounded }));

  // Piers run from each port's two corners out to its boat.
  for (const place of ports) {
    for (const end of [place.a, place.b]) {
      // Stop short of the boat so the pier meets its side.
      const dx = place.label.x - end.x, dy = place.label.y + 0.3 - end.y;
      const reach = 1 - 0.36 / Math.hypot(dx, dy);
      const line = { x1: end.x, y1: end.y, x2: end.x + dx * reach, y2: end.y + dy * reach };
      root.append(svg("line", { ...line, class: "pier-edge" }), svg("line", { ...line, class: "pier" }));
    }
  }

  for (const hex of hexes) {
    const center = hexCenter(hex);
    const resource = RESOURCES[hex.type] in HEX_FILL ? RESOURCES[hex.type] : "desert";
    const colour = HEX_FILL[resource];
    root.append(
      svg("polygon", { points: points(hexOutline(center, 0.975)), fill: `url(#tile-${resource})`, stroke: shade(colour, -0.22), class: "hex-shape" },
        svg("title", {}, resource + (hex.diceNumber ? " " + hex.diceNumber : ""))),
      svg("polygon", { points: points(hexOutline(center, 0.9)), stroke: shade(colour, 0.32), class: "hex-inner" })
    );
    if (!hex.diceNumber) {
      root.append(icon(resource, center.x, center.y - 0.25, 0.8));
      continue;
    }
    root.append(icon(resource, center.x, center.y - 0.43, 0.72));

    const hot = hex.diceNumber === 6 || hex.diceNumber === 8;
    const w = 0.6, hgt = 0.62, tx = center.x - w / 2, ty = center.y + 0.02;
    root.append(
      svg("rect", { x: tx, y: ty + 0.04, width: w, height: hgt, rx: 0.1, class: "token-shadow" }),
      svg("rect", { x: tx, y: ty, width: w, height: hgt, rx: 0.1, class: "token" }),
      svg("text", { x: center.x, y: ty + 0.27, class: "token-text" + (hot ? " hot" : "") }, String(hex.diceNumber))
    );
    const count = pips(hex.diceNumber);
    for (let i = 0; i < count; i++) {
      root.append(svg("circle", { cx: center.x + (i - (count - 1) / 2) * 0.075, cy: ty + 0.52, r: 0.026, class: "pip" + (hot ? " hot" : "") }));
    }
  }

  for (const place of ports) root.append(portMarker(place));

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
    const inset = (from, to) => ({ x: from.x + (to.x - from.x) * 0.12, y: from.y + (to.y - from.y) * 0.12 });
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
    const light = shade(colours.fill, 0.34);
    const dark = shade(colours.fill, -0.28);
    const face = (pairs, fill) =>
      poly(pairs.map(([x, y]) => [(c.x + x).toFixed(3), (c.y + y).toFixed(3)]), { fill, stroke: colours.edge, class: "building" });
    const group = svg("g", {}, svg("title", {}, city ? "City" : "Settlement"));
    if (city) group.setAttribute("transform", `translate(${c.x} ${c.y}) scale(1.14) translate(${-c.x} ${-c.y})`);

    if (city) {
      // A long hall with a taller gabled tower at its right end.
      group.append(
        face([[-0.36, 0.24], [-0.36, 0.0], [0.02, 0.0], [0.02, 0.24]], colours.fill),
        face([[-0.36, 0.0], [-0.25, -0.09], [0.13, -0.09], [0.02, 0.0]], light),
        face([[-0.04, 0.24], [-0.04, -0.17], [0.1, -0.38], [0.24, -0.17], [0.24, 0.24]], colours.fill),
        face([[0.24, 0.24], [0.24, -0.17], [0.37, -0.25], [0.37, 0.15]], dark),
        face([[0.1, -0.38], [0.24, -0.17], [0.37, -0.25], [0.23, -0.46]], light),
        svg("rect", { x: c.x + 0.055, y: c.y + 0.07, width: 0.09, height: 0.17, rx: 0.02, fill: colours.edge }),
        svg("rect", { x: c.x - 0.27, y: c.y + 0.07, width: 0.07, height: 0.08, fill: colours.edge }),
        svg("rect", { x: c.x - 0.14, y: c.y + 0.07, width: 0.07, height: 0.08, fill: colours.edge }),
        svg("rect", { x: c.x + 0.065, y: c.y - 0.13, width: 0.07, height: 0.08, fill: colours.edge })
      );
    } else {
      // A small house: gabled front, side wall and one roof slope.
      group.append(
        face([[-0.22, 0.22], [-0.22, -0.02], [-0.07, -0.25], [0.08, -0.02], [0.08, 0.22]], colours.fill),
        face([[0.08, 0.22], [0.08, -0.02], [0.24, -0.11], [0.24, 0.13]], dark),
        face([[-0.07, -0.25], [0.08, -0.02], [0.24, -0.11], [0.09, -0.34]], light),
        svg("rect", { x: c.x - 0.115, y: c.y + 0.06, width: 0.09, height: 0.16, rx: 0.02, fill: colours.edge })
      );
    }
    layer.append(svg("ellipse", { cx: c.x + 0.02, cy: c.y + 0.23, rx: city ? 0.4 : 0.27, ry: 0.075, class: "piece-shadow" }), group);
  }

  const robberHex = (map.tileHexStates || {})[board.robberTile];
  if (robberHex) {
    const c = hexCenter(robberHex);
    const x = c.x - 0.42, y = c.y - 0.2;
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
