// A number widget's tile (Count, Statistics, Action), as sizes: what its label, number and line
// take, and how many 16 px lines fit under them at each height. widgets.js draws the tile with
// these, widget-layout.js's `contentRows` fits a tile's height to its lines, and sources.js asks
// for as many rows as a Count card can show. No imports, so each of them (and `node --test`) can
// read it.

/**
 * A tile's parts, in pixels: its padding, its label, number and line (the three fit one 66 px
 * grid row), and the lines under them from 2 rows high (each `row` high, `rowGap` apart, `moreGap`
 * under the line).
 */
export const TILE = { padX: 10, padY: 6, border: 1, label: 14, value: 26, line: 14, row: 16, rowGap: 2, moreGap: 6 };

/** The most rows a Count card asks for and lists, however tall it is. */
export const TILE_ROWS_MAX = 20;

/** A grid row's height and the gap between rows, in pixels (widget-layout.js `GRID`). */
const GRID_ROW = 66;
const GRID_GAP = 10;

/**
 * How many lines fit under a tile's label, number and line at a height: none at 1 row, where a
 * tile has room for its number alone (a 2-wide tile puts its lines beside it instead).
 * @param {number} h The tile's height, in grid rows.
 * @returns {number} Lines, 0 or more.
 */
export function tileRows(h) {
  const rows = Math.floor(Number(h) || 1);
  if (rows < 2) return 0;
  const cell = rows * GRID_ROW + (rows - 1) * GRID_GAP;
  const top = 2 * TILE.padY + 2 * TILE.border + TILE.label + TILE.value + TILE.line + TILE.moreGap;
  return Math.max(0, Math.floor((cell - top + TILE.rowGap) / (TILE.row + TILE.rowGap)));
}

/**
 * The fewest grid rows a tile needs to show some lines under its number: 1 for none.
 * @param {number} lines How many lines.
 * @returns {number} Grid rows, 1 or more (at most 24).
 */
export function tileHeightFor(lines) {
  if (!(lines > 0)) return 1;
  for (let h = 2; h < 24; h += 1) {
    if (tileRows(h) >= lines) return h;
  }
  return 24;
}
