// The custom dashboards' grid view, the sums behind it: where a cell sits in pixels, which cell a
// dragged widget's corner is over, the size a resize corner asks for, the keyboard's moves, and
// reordering the wide layout from the narrow one. No UI, so node tests can run it. Pixels here
// are the ones an element is written in (`.left(..)`, `.w(..)`): divide window pixels (event
// positions, `on_size_change`) by the app's zoom before passing them in.

import { COLUMNS, move, narrowWidth, pack, readingOrder, resize, settle, wideWidth } from "./dashboard-grid.js";
import { GRID } from "./widget-layout.js";

/** A grid row's height and the gap between cells, in pixels (widget-layout.js `GRID`). */
export const ROW = GRID.rowPx;
export const GAP = GRID.gapPx;

/**
 * The tab's width from which the grid shows all its 12 columns, in unzoomed pixels: compare
 * ui.js `unzoomed(width)` with it, as main.js does with the header's breakpoints. It is also
 * where the edit pane goes beside the grid instead of over it.
 */
export const WIDE_PX = 960;

/** The tab's width from which a grid narrower than 12 columns shows 6, else 4, in unzoomed pixels. */
export const MID_PX = 640;

/**
 * The narrowest a card is drawn, in unzoomed pixels: on a narrow grid a card takes at least the
 * cells that make it this wide (`minCells`), so none is too thin to read. 12 columns at 960 px
 * make 2 of them about 146 px, the smallest width a card can be given there.
 */
export const MIN_CARD_PX = 140;

/**
 * How many columns the grid shows on a tab this wide: 12 from 960 px (the stored grid), 6 from
 * 640 px, else 4.
 * @param {number} width The tab's width, in unzoomed pixels.
 * @returns {number} 12, 6 or 4.
 */
export const columnsFor = (width) => (width >= WIDE_PX ? COLUMNS.wide : width >= MID_PX ? 6 : 4);

/**
 * The fewest cells a card takes on a grid with columns this wide, so it is at least
 * `MIN_CARD_PX` across: 1 or more, never over the columns.
 * @param {number} colWidth A column's width (`columnWidth`).
 * @param {number} columns The grid's columns.
 * @returns {number} Cells.
 */
export function minCells(colWidth, columns) {
  if (!(colWidth > 0)) return 1;
  return clamp(Math.ceil((MIN_CARD_PX + GAP) / (colWidth + GAP) - 1e-9), 1, columns);
}

/** A press that moves less than this (window pixels) is a click, not a drag, as on the Herds map. */
export const DRAG_SLOP = 4;

/**
 * A number held between two bounds.
 * @param {number} value
 * @param {number} low
 * @param {number} high
 * @returns {number}
 */
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);

/**
 * The row under the lowest widget.
 * @param {Array<{ y: number, h: number }>} widgets
 * @returns {number}
 */
const bottomOf = (widgets) => widgets.reduce((bottom, widget) => Math.max(bottom, widget.y + widget.h), 0);

/**
 * A layout's widget ids in reading order.
 * @param {object[]} widgets
 * @returns {string[]}
 */
export const orderOf = (widgets) => readingOrder(widgets).map((widget) => widget.id);

/**
 * Whether two layouts put the same widgets at the same cells.
 * @param {object[]} a
 * @param {object[]} b
 * @returns {boolean}
 */
export function sameCells(a, b) {
  if (a.length !== b.length) return false;
  const byId = new Map(b.map((widget) => [widget.id, widget]));
  return a.every((widget) => {
    const other = byId.get(widget.id);
    return other && other.x === widget.x && other.y === widget.y && other.w === widget.w && other.h === widget.h;
  });
}

/**
 * How wide one column is when the grid is `width` pixels across.
 * @param {number} width The grid's width, in pixels.
 * @param {number} columns The grid's columns.
 * @returns {number} The column's width, never below 0.
 */
export function columnWidth(width, columns) {
  return Math.max(0, (width - GAP * (columns - 1)) / columns);
}

/**
 * Where a widget's cells are, in pixels from the grid's top-left corner.
 * @param {{ x: number, y: number, w: number, h: number }} cell The widget.
 * @param {number} colWidth A column's width (`columnWidth`).
 * @returns {{ left: number, top: number, width: number, height: number }} The box.
 */
export function cellBox(cell, colWidth) {
  return {
    left: cell.x * (colWidth + GAP),
    top: cell.y * (ROW + GAP),
    width: cell.w * colWidth + (cell.w - 1) * GAP,
    height: cell.h * ROW + (cell.h - 1) * GAP,
  };
}

/**
 * How tall the grid is with these widgets and `spare` empty rows under them.
 * @param {Array<{ y: number, h: number }>} widgets
 * @param {number} [spare] Empty rows to keep under the lowest widget (edit mode keeps one, to
 *   drop into).
 * @returns {number} The height, in pixels.
 */
export function gridHeight(widgets, spare = 0) {
  const rows = bottomOf(widgets) + spare;
  return rows > 0 ? rows * (ROW + GAP) - GAP : 0;
}

/**
 * The rows the grid shows: every row a widget reaches, and `spare` more.
 * @param {Array<{ y: number, h: number }>} widgets
 * @param {number} [spare]
 * @returns {number}
 */
export const rowCount = (widgets, spare = 0) => bottomOf(widgets) + spare;

/**
 * The cell a dragged widget lands on: the one nearest its top-left corner, kept inside the
 * columns for its width and never above the first row.
 * @param {number} left The widget's left edge, in pixels from the grid's.
 * @param {number} top Its top edge.
 * @param {number} colWidth A column's width.
 * @param {number} columns The grid's columns.
 * @param {number} [w] The widget's width, in cells.
 * @returns {{ x: number, y: number }} The cell.
 */
export function cellAt(left, top, colWidth, columns, w = 1) {
  const x = Math.round(left / (colWidth + GAP));
  const y = Math.round(top / (ROW + GAP));
  return { x: clamp(x, 0, Math.max(0, columns - w)), y: Math.max(0, y) };
}

/**
 * The size, in whole cells, nearest a box the resize corner has been dragged to.
 * @param {number} width The box's width, in pixels.
 * @param {number} height Its height.
 * @param {number} colWidth A column's width.
 * @returns {{ w: number, h: number }} At least 1×1; limits are the caller's.
 */
export function sizeAt(width, height, colWidth) {
  return {
    w: Math.max(1, Math.round((width + GAP) / (colWidth + GAP))),
    h: Math.max(1, Math.round((height + GAP) / (ROW + GAP))),
  };
}

/**
 * How many grid rows a widget needs to show `height` pixels: what `fitHeight` takes. A fraction
 * means part of one more row.
 * @param {number} height The widget's whole height (its content and its chrome), in pixels.
 * @returns {number} Grid rows, maybe fractional.
 */
export function rowsForHeight(height) {
  return Math.max(0, (height + GAP) / (ROW + GAP));
}

/**
 * A type's size limits (in the 12 stored columns) as a grid of `columns` allows them: its
 * smallest and largest widths at their share of that row (`narrowWidth`), the smallest never
 * under `minW` cells (`minCells`), the largest never over the row. Heights stay.
 * @param {{ min?: object, max?: object } | undefined} limits The type's sizes.
 * @param {number} columns The grid's columns.
 * @param {number} [minW] The fewest cells a card takes on this grid.
 * @returns {{ min?: object, max?: object }} The limits in this grid's cells.
 */
export function limitsIn(limits = {}, columns = COLUMNS.wide, minW = 1) {
  const min = narrowWidth(limits.min?.w ?? 1, columns, { minW });
  const max = Math.max(min, narrowWidth(limits.max?.w ?? COLUMNS.wide, columns));
  return { ...limits, min: { ...limits.min, w: min }, max: { ...limits.max, w: max } };
}

/** The step each arrow key takes, in cells. */
const STEPS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/**
 * Whether a key is one of the four arrows.
 * @param {string} key A key's name, as `KeyEvent.key` spells it.
 * @returns {boolean}
 */
export const isArrow = (key) => Object.hasOwn(STEPS, key);

/**
 * A layout with one widget moved a cell by an arrow key. When the widget beside it that way is
 * the same size and lines up with it, the two swap; otherwise the widget moves one cell as a
 * drag would (`move`).
 *
 * Packed (the default): what's in the way shifts right if there's room, else down, and one cell
 * that changes nothing (the widget packs back up) goes on to the first cell that does.
 * Free (`free`): the widget moves exactly one cell, into empty room too, and what's in its way is
 * pushed down. To get under the widget below, move that one up: the widget moved always wins.
 * @param {object[]} widgets The layout.
 * @param {string} id The widget to move.
 * @param {"left" | "right" | "up" | "down"} key The arrow.
 * @param {number} [columns] The grid's columns.
 * @param {{ free?: boolean }} [options] `free`: keep the gaps (edit mode), else pack.
 * @returns {object[]} The new layout, packed unless `free`; the input is not changed.
 */
export function keyStep(widgets, id, key, columns = COLUMNS.wide, { free = false } = {}) {
  const me = widgets.find((widget) => widget.id === id);
  const step = STEPS[key];
  const tidy = (layout) => (free ? settle(layout, columns) : pack(layout, columns));
  if (!me || !step) return tidy(widgets);
  const [dx, dy] = step;
  const twin = widgets.find(
    (other) =>
      other.id !== id &&
      other.w === me.w &&
      other.h === me.h &&
      (dx !== 0 ? other.y === me.y && other.x === me.x + dx * me.w : other.x === me.x && other.y === me.y + dy * me.h),
  );
  if (twin) {
    return tidy(
      widgets.map((widget) =>
        widget.id === id
          ? { ...widget, x: twin.x, y: twin.y }
          : widget.id === twin.id
            ? { ...widget, x: me.x, y: me.y }
            : { ...widget },
      ),
    );
  }
  if (free) {
    const x = me.x + dx;
    const y = me.y + dy;
    if (x < 0 || x + me.w > columns || y < 0) return tidy(widgets);
    return move(widgets, id, x, y, columns, { free });
  }
  // One cell can leave the layout as it was: the widget packs back up into the room it left (one
  // cell down past a widget beside it). Then it goes on, a cell at a time, to the first cell that
  // changes something, or stays where it is at the grid's edge.
  const reach = dx !== 0 ? columns : bottomOf(widgets) + 1;
  for (let step = 1; step <= reach; step += 1) {
    const x = me.x + dx * step;
    const y = me.y + dy * step;
    if (x < 0 || x + me.w > columns || y < 0) break;
    const next = move(widgets, id, x, y, columns);
    if (!sameCells(next, widgets)) return next;
  }
  return pack(widgets, columns);
}

/**
 * A layout with one widget grown or shrunk a cell by ⇧ and an arrow: → and ↓ grow it, ← and ↑
 * shrink it, inside its limits.
 * @param {object[]} widgets The layout.
 * @param {string} id The widget to resize.
 * @param {"left" | "right" | "up" | "down"} key The arrow.
 * @param {number} [columns] The grid's columns.
 * @param {{ min?: object, max?: object }} [limits] The widget type's sizes on this grid (`limitsIn` for a narrower one).
 * @param {{ free?: boolean }} [options] `free`: keep the gaps (edit mode), else pack.
 * @returns {object[]} The new layout, packed unless `free`; the input is not changed.
 */
export function keyGrow(widgets, id, key, columns = COLUMNS.wide, limits = {}, { free = false } = {}) {
  const me = widgets.find((widget) => widget.id === id);
  const step = STEPS[key];
  if (!me || !step) return free ? settle(widgets, columns) : pack(widgets, columns);
  // The limits are this grid's own: a narrower grid's caller passes them through `limitsIn`.
  return resize(widgets, id, me.w + step[0], me.h + step[1], columns, limits, { free });
}

/**
 * The widgets flowed into the wide grid in a given order, each at its own size: left to right,
 * top to bottom, never before the one ahead of it, then packed. What a reorder falls back to.
 * @param {object[]} widgets The wide layout.
 * @param {string[]} order Every widget's id, in the order wanted.
 * @param {number} [columns] The grid's columns.
 * @returns {object[]} New widgets, in the layout's own order.
 */
export function flow(widgets, order, columns = COLUMNS.wide) {
  const items = widgets.map((widget) => ({ ...widget, w: clamp(widget.w, 1, columns) }));
  const byId = new Map(items.map((item) => [item.id, item]));
  const placed = [];
  let cursor = { x: 0, y: 0 };
  for (const id of order) {
    const item = byId.get(id);
    if (!item) continue;
    for (let y = cursor.y; ; y += 1) {
      let x = -1;
      for (let at = 0; at + item.w <= columns; at += 1) {
        const free = !placed.some(
          (other) => at < other.x + other.w && other.x < at + item.w && y < other.y + other.h && other.y < y + item.h,
        );
        if (free && (y > cursor.y || at >= cursor.x)) {
          x = at;
          break;
        }
      }
      if (x >= 0) {
        Object.assign(item, { x, y });
        break;
      }
    }
    placed.push(item);
    cursor = { x: item.x + item.w, y: item.y };
  }
  return pack(items, columns);
}

/**
 * The wide layout with one widget put at a new place in the reading order, as dragging or an
 * arrow key does while the tab is narrow (narrow only reorders). It first moves the widget to the
 * cell of the one it now comes before, which keeps the rest of the wide arrangement; when that
 * doesn't give the order asked for, every widget is flowed in that order (`flow`, packed).
 * @param {object[]} widgets The wide layout.
 * @param {string} id The widget to move.
 * @param {number} index Its place in the new reading order, from 0.
 * @param {number} [columns] The wide grid's columns.
 * @param {{ free?: boolean }} [options] `free`: the move keeps the wide layout's gaps (edit
 *   mode), else it packs.
 * @returns {object[]} The new wide layout; the input is not changed.
 */
export function reorder(widgets, id, index, columns = COLUMNS.wide, { free = false } = {}) {
  const tidy = (layout) => (free ? settle(layout, columns) : pack(layout, columns));
  const before = orderOf(widgets);
  if (!before.includes(id)) return tidy(widgets);
  const rest = before.filter((other) => other !== id);
  const at = clamp(Math.round(index), 0, rest.length);
  const wanted = [...rest.slice(0, at), id, ...rest.slice(at)];
  if (wanted.every((other, i) => other === before[i])) return tidy(widgets);
  const next = widgets.find((widget) => widget.id === wanted[at + 1]);
  const others = widgets.filter((widget) => widget.id !== id);
  const tried = next
    ? move(widgets, id, next.x, next.y, columns, { free })
    : move(widgets, id, 0, bottomOf(others), columns, { free });
  const got = orderOf(tried);
  if (got.every((other, i) => other === wanted[i])) return tried;
  return flow(widgets, wanted, columns);
}

/**
 * The wide (12-column) layout after a widget was resized on a narrower grid. Its height carries
 * over as it is. Its width carries over only when it changed, at the same share of the row
 * (`wideWidth`: 2 of 6 is 4 of 12, 1 of 4 is 3 of 12), so a list made taller while narrow keeps
 * its wide width.
 * @param {object[]} widgets The wide layout.
 * @param {string} id The widget resized.
 * @param {number} narrowW Its width on the narrow grid before the resize.
 * @param {{ w: number, h: number }} size Its size on the narrow grid after it.
 * @param {{ min?: object, max?: object }} [limits] The widget type's sizes.
 * @param {{ free?: boolean, columns?: number }} [options] `free`: keep the wide layout's gaps
 *   (edit mode), else pack; `columns`: the narrow grid's columns (6).
 * @returns {object[]} The new wide layout; the input is not changed.
 */
export function applyNarrowSize(widgets, id, narrowW, size, limits = {}, { free = false, columns = 6 } = {}) {
  const me = widgets.find((widget) => widget.id === id);
  if (!me) return free ? settle(widgets, COLUMNS.wide) : pack(widgets, COLUMNS.wide);
  const w = size.w === narrowW ? me.w : wideWidth(size.w, columns);
  return resize(widgets, id, w, size.h, COLUMNS.wide, limits, { free });
}

/**
 * The widget Tab (or ⇧Tab) goes to from `current`, in reading order: the first (or last) when
 * none is focused yet, null past either end so the keyboard can leave the dashboard.
 * @param {object[]} widgets The layout shown.
 * @param {string | null} current The focused widget's id, or null.
 * @param {boolean} back Whether it's ⇧Tab.
 * @returns {string | null} The id to focus, or null.
 */
export function tabTarget(widgets, current, back) {
  const order = orderOf(widgets);
  if (!order.length) return null;
  const at = order.indexOf(current);
  if (at < 0) return back ? order[order.length - 1] : order[0];
  return order[at + (back ? -1 : 1)] ?? null;
}
