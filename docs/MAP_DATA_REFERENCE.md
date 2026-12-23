# Colonist Map Data Reference

Labeled breakdown of `initialLayout.mapState` (and related) from a real game dump. Use this to recreate the board.

---

## Coordinate systems

- **Tile hexes** use **2D axial**: `(x, y)` only. Example: `"0": { "x": 0, "y": -2 }`.
- **Corners** use `(x, y, z)` where `(x, y)` is a hex and `z` picks one of its corners: `z = 0` is the top corner of that hex, `z = 1` the bottom corner. A top corner also touches hexes `(x, y-1)` and `(x+1, y-1)`; a bottom corner also touches `(x, y+1)` and `(x-1, y+1)`. Checked against a real board (24 corners touch three hexes, 12 touch two, 18 touch one). See `lib/board.js`.
- **Edges** use `(x, y, z)` where `(x, y)` is a hex and `z` picks one of its sides: `z = 0` is the north-west side, `z = 1` the west side, `z = 2` the south-west side. Checked against recorded games: it is the only layout under which every road connects to its owner's settlement or road. See `lib/board.js`.
- **Port types**: `1` is a 3:1 port; `2`-`6` are 2:1 ports for wood, brick, sheep, wheat, ore (the resource number plus one).

---

## tileHexStates (resource hexes)

**19 hexes**, keys `"0"`–`"18"`. Standard Catan layout.

| Field         | Meaning |
|---------------|--------|
| `x`, `y`      | Axial position of the hex center. |
| `type`        | Terrain type (number). See **Terrain type enum** below. |
| `diceNumber`  | Dice number 2–12 on the tile. Use `0` for desert (no number). |

### Terrain type enum

| type | Terrain  | Notes        |
|------|----------|-------------|
| 0    | Desert   | `diceNumber` is 0. |
| 1    | Wood     | Lumber.     |
| 2    | Brick    |             |
| 3    | Sheep    | Wool.       |
| 4    | Wheat    | Grain.      |
| 5    | Ore      |             |

From your dump: tile `"11"` has `type: 5`, `diceNumber: 8` (ore, 8); tile `"1"` has `type: 0`, `diceNumber: 0` (desert).

---

## portEdgeStates (ports)

**9 ports**, keys `"0"`–`"8"`. Each port is an **edge** with `(x, y, z)`.

| Field   | Meaning |
|---------|--------|
| `x`, `y`, `z` | Edge position (cube coords). |
| `type`  | Port trade type (number). See **Port type enum** below. |
| `owner` | Optional; if present, may indicate which player’s port or a special flag. |

### Port type enum

- **1** = 3:1 generic
- **2** = 2:1 wood
- **3** = 2:1 brick
- **4** = 2:1 sheep
- **5** = 2:1 wheat
- **6** = 2:1 ore

`owner` is set once a player has built on the port. Checked against a recorded game: the owner of a type 6 port had a 2:1 bank ratio for ore.

---

## tileCornerStates (settlement/city spots)

**54 corners**, keys `"0"`–`"53"`. Each corner can have a building.

| Field          | Meaning |
|----------------|--------|
| `x`, `y`, `z`  | Corner position (cube). |
| `buildingType` | Omitted = empty. `1` = settlement (from dump). `2` likely = city. |
| `owner`        | Player who owns the building. See **Player/owner IDs** below. |

Empty corners have only `x`, `y`, `z`. Built corners add `buildingType` and `owner`.

---

## tileEdgeStates (road spots)

**72 edges**, keys `"0"`–`"71"`. Each edge can have a road.

| Field   | Meaning |
|---------|--------|
| `x`, `y`, `z` | Edge position (cube). |
| `type`  | Omitted = no road. `1` = road. |
| `owner` | Player who owns the road. |

---

## Player / owner IDs

From `playerUserStates` and `playOrder`:

- **1** = Starfall7 (red)
- **2** = Andrometer11 (white)
- **3** = BiggaBird (orange)
- **5** = Turne9700 (you; `playerColor: 5`)

So in `tileCornerStates` and `tileEdgeStates`, `owner: 1|2|3|5` refers to these players.

---

## robberState

| Field               | Meaning |
|---------------------|--------|
| `locationTileIndex` | Key into `tileHexStates` (e.g. `"11"`) where the robber is. |
| `isActive`          | Whether the robber is on the board. |

---

## initialLayout (other useful fields)

- **gameSettings** – map type, VP to win, etc. `mapSetting: 0` = default map.
- **playOrder** – turn order as player IDs, e.g. `[2, 5, 1, 3]`.
- **playerColor** – your player ID (e.g. 5).
- **playerUserStates** – list of players (username, selectedColor, isBot, etc.).
- **playerStates** – per-player state (resources, VP, etc.) at snapshot time.

---

## Summary for “initial layout” (no pieces)

To draw **only** the board (hexes + numbers + ports, no settlements/roads):

1. **Hexes** – Loop `tileHexStates`; for each entry use `(x,y)` for position, `type` for terrain color, `diceNumber` for the token (skip or gray out if 0).
2. **Ports** – Loop `portEdgeStates`; use `(x,y,z)` to place each port on the correct edge; use `type` for 3:1 vs 2:1 and which resource.
3. **Coordinates** – You’ll need one formula from axial `(x,y)` (and cube `(x,y,z)` for edges/corners) to pixel `(px, py)` for your renderer (e.g. flat-top hex grid).

---

## Summary for “final position”

- **finalPosition** in the dump is `null` (game was in progress). When a game **ends**, the same game object is moved to `colonist_games` with `endState` set; that’s the “final position” snapshot from the server.
- **Current game state** is also encoded in the **last** `stateUpdates[].data.diff` (and earlier diffs). So “final position” = either `lastGame.endState` (completed game) or “replay from initialLayout + apply all stateUpdates” for in-progress.

Use this file as the single reference for how to interpret the dump and map it to your layout renderer.
