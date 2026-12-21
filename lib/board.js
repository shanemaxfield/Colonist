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

  const hexes = [];
  for (const [hx, hy] of candidates) {
    const hex = byPosition.get(hx + "," + hy);
    if (hex) {
      hexes.push({
        index: hex.index,
        resource: RESOURCES[hex.type] || "unknown",
        number: hex.diceNumber || 0,
      });
    }
  }
  return hexes;
}
