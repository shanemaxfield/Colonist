// Board geometry helpers for colonist.io map data.
//
// Hexes use axial coordinates (x, y). Corners are stored as (x, y, z) where
// (x, y) is a hex and z picks one of its two "own" corners:
//   z = 0  -> top corner of hex (x, y)
//   z = 1  -> bottom corner of hex (x, y)
// Checked against a real board: this gives exactly 24 corners touching three
// hexes, 12 touching two and 18 touching one, as on a standard Catan board.

// Tile types and resource card numbers share this order (checked against a
// recorded game and its on-screen board).
export const RESOURCES = ["desert", "wood", "brick", "sheep", "wheat", "ore"];

export function hexesAtCorner(corner, tileHexStates) {
  const { x, y, z } = corner;
  const candidates =
    z === 0
      ? [[x, y], [x, y - 1], [x + 1, y - 1]]
      : [[x, y], [x, y + 1], [x - 1, y + 1]];

  const byPosition = new Map();
  for (const [index, hex] of Object.entries(tileHexStates || {})) {
    byPosition.set(hex.x + "," + hex.y, { index: Number(index), ...hex });
  }

  // `slot` says where the hex sits around the corner, see CORNER_SLOTS.
  const hexes = [];
  for (const [slot, [hx, hy]] of candidates.entries()) {
    const hex = byPosition.get(hx + "," + hy);
    if (hex) {
      hexes.push({
        index: hex.index,
        slot,
        resource: RESOURCES[hex.type] || "unknown",
        number: hex.diceNumber || 0,
      });
    }
  }
  return hexes;
}

// Where each of a corner's three hexes sits relative to the corner, in hex
// size units, indexed by corner z and then by slot.
export const CORNER_SLOTS = {
  0: [{ x: 0, y: 1 }, { x: -Math.sqrt(3) / 2, y: -0.5 }, { x: Math.sqrt(3) / 2, y: -0.5 }],
  1: [{ x: 0, y: -1 }, { x: Math.sqrt(3) / 2, y: 0.5 }, { x: -Math.sqrt(3) / 2, y: 0.5 }],
};

// ---------- Drawing positions ----------
// All in "hex size" units for pointy-top hexes: a hex is 2 tall and sqrt(3)
// wide. Multiply by a pixel size to draw.

const HALF_WIDTH = Math.sqrt(3) / 2;

export function hexCenter(hex) {
  return { x: Math.sqrt(3) * (hex.x + hex.y / 2), y: 1.5 * hex.y };
}

export function cornerPoint(corner) {
  const center = hexCenter(corner);
  return { x: center.x, y: center.y + (corner.z === 0 ? -1 : 1) };
}

// Edges are stored as (x, y, z): one of three sides of hex (x, y).
//   z = 0 -> north-west side, z = 1 -> west side, z = 2 -> south-west side
// This is the only one of the possible layouts under which every road in the
// recorded games connects to its owner's settlement or road.
export function edgePoints(edge) {
  const c = hexCenter(edge);
  const north = { x: c.x, y: c.y - 1 };
  const northWest = { x: c.x - HALF_WIDTH, y: c.y - 0.5 };
  const southWest = { x: c.x - HALF_WIDTH, y: c.y + 0.5 };
  const south = { x: c.x, y: c.y + 1 };
  if (edge.z === 0) return [northWest, north];
  if (edge.z === 1) return [southWest, northWest];
  return [south, southWest];
}
