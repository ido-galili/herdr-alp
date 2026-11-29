// A number widget's tile (Count, Statistics, Action), as sizes: what its label, number and line
// take, and how many 16 px lines fit under them at each height. widgets.js draws the tile with
// these, widget-layout.js's `contentRows` fits a tile's height to its lines, and sources.js asks
// for as many rows as a Count card can show. It imports nothing but the grid's sizes from
// widget-layout.js (no UI), so each of them (and `node --test`) can read it.
//
// Every part is a box of a fixed height whose line is as tall as the box (ui.js `lined`), so a
// one-row tile adds up exactly: 5 + 1 + label 16 + number 22 + line 16 + 1 + 5 = 66, a grid row.
// A Count card has no line: its label and its 30 px number (36 high) take the same room or less.

import { GRID } from "./widget-layout.js";

/**
 * A tile's parts, in pixels: its padding and border, its label, number and line (the three fill
 * one 66 px grid row's inside), a Count card's bigger number (`count`, in place of the number and
 * the line), the lines under them from 2 rows high (each `row` high, `rowGap` apart, `moreGap`
 * under the line), and an Action process's "Last runs" at the bottom edge (`runs`: a 1 px rule, 7
 * over its 16 px title, 4, then the 10 px strip).
 */
export const TILE = {
  padX: 10,
  padY: 5,
  border: 1,
  label: 16,
  value: 22,
  line: 16,
  count: 36,
  row: 16,
  rowGap: 2,
  moreGap: 6,
  runs: 38,
};

/** The most rows a Count card asks for and lists, however tall it is. */
export const TILE_ROWS_MAX = 20;

/**
 * The height inside a tile `rows` grid rows high: the cell less its padding and border.
 * @param {number} rows Grid rows, 1 or more.
 * @returns {number} Pixels.
 */
export function tileInside(rows) {
  const h = Math.max(1, Math.floor(Number(rows) || 1));
  return h * GRID.rowPx + (h - 1) * GRID.gapPx - 2 * TILE.padY - 2 * TILE.border;
}

/**
 * How many lines fit under a tile's label, number and line at a height: none at 1 row, where a
 * tile has room for its number alone (a 2-wide tile puts its lines beside it instead).
 * @param {number} h The tile's height, in grid rows.
 * @returns {number} Lines, 0 or more.
 */
export function tileRows(h) {
  const rows = Math.floor(Number(h) || 1);
  if (rows < 2) return 0;
  const top = TILE.label + TILE.value + TILE.line + TILE.moreGap;
  return Math.max(0, Math.floor((tileInside(rows) - top + TILE.rowGap) / (TILE.row + TILE.rowGap)));
}

/**
 * How many of `tileRows`' lines an Action process's "Last runs" takes at the tile's bottom edge.
 * @returns {number} Lines.
 */
export const runsLines = () => Math.ceil((TILE.runs + TILE.rowGap) / (TILE.row + TILE.rowGap));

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
