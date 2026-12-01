// The custom dashboards' layout model: where each widget sits on the grid, with no UI. A stored
// layout is an array of widgets, each with `x` and `w` in 120ths of the row (`UNITS`) and `y`
// and `h` in rows. Each dashboard picks how many columns its grid has (`COLUMN_CHOICES`: 4, 6,
// 8, 10 or 12; one that never picked has 4, a new one 12), and draws its stored layout in
// whole cells of that count (`toCells`); a narrower tab shows fewer (dashboard-drag.js
// `shownColumns`), each widget at its share of the row (`narrow`). The moves below work in
// cells, on any number of columns; `fromCells` takes their result back into 120ths, leaving a
// widget that didn't move as it was stored, so changing the count and back moves nothing.
// Nothing overlaps. Every function returns new arrays
// and new widget objects and leaves its inputs alone. A layout keeps its widgets in the order it
// was given, so a saved layout doesn't churn: reading order (top to bottom, then left to right) is
// `readingOrder`'s job.
//
// Two ways to change a layout. Packed (the default, and what `pack` and `narrow` always give):
// every widget sits as high as it can, so a gap closes upward. Free (`{ free: true }` on `place`,
// `move`, `resize` and `remove`, as edit mode uses them): a widget stays where it's dropped and
// gaps stay; a widget in the way is pushed down, and anything it then hits is pushed down too.
// `pack` is then the one-off "Tidy up".

/**
 * What a stored widget's `x` and `w` count in: 120ths of the row, so a widget a column or more
 * wide on any of the `COLUMN_CHOICES` is a whole number of them (120 is the least common
 * multiple of 4, 6, 8, 10 and 12).
 */
export const UNITS = 120;

/** The column counts a dashboard can pick. */
export const COLUMN_CHOICES = Object.freeze([4, 6, 8, 10, 12]);

/** The columns of a dashboard that never picked: the 4 every dashboard had before. */
export const DEFAULT_COLUMNS = 4;

/** The columns a new dashboard starts with. */
export const NEW_COLUMNS = 12;

/**
 * A dashboard's column count: its pick when it is one of `COLUMN_CHOICES`, else `DEFAULT_COLUMNS`.
 * @param {unknown} picked The view's `gridColumns`.
 * @returns {number}
 */
export const columnsOf = (picked) => (COLUMN_CHOICES.includes(picked) ? picked : DEFAULT_COLUMNS);

/** The tallest a double-click on the resize handle makes a list. */
const FIT_MAX = 6;

/**
 * A whole number from a stored value, or a fallback when it isn't a finite number.
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
const whole = (value, fallback) => (Number.isFinite(value) ? Math.round(value) : fallback);

/**
 * A number held between two bounds.
 * @param {number} value
 * @param {number} low
 * @param {number} high
 * @returns {number}
 */
const clamp = (value, low, high) => Math.min(Math.max(value, low), high);

/**
 * A copy of a widget with whole-cell coordinates that fit the grid: at least 1×1, no wider than
 * the columns, and inside them.
 * @param {object} widget
 * @param {number} columns
 * @returns {object} A new widget; `widget` is not changed.
 */
function fitted(widget, columns) {
  const w = clamp(whole(widget.w, 1), 1, columns);
  const h = Math.max(1, whole(widget.h, 1));
  const x = clamp(whole(widget.x, 0), 0, columns - w);
  const y = Math.max(0, whole(widget.y, 0));
  return { ...widget, x, y, w, h };
}

/**
 * Whether a widget overlaps any of the others.
 * @param {{ x: number, y: number, w: number, h: number }} widget
 * @param {Array<{ x: number, y: number, w: number, h: number }>} others
 * @returns {boolean}
 */
const hitsAny = (widget, others) => others.some((other) => overlaps(widget, other));

/**
 * The row under the lowest widget: the first row nothing reaches.
 * @param {Array<{ y: number, h: number }>} widgets
 * @returns {number}
 */
const bottomOf = (widgets) => widgets.reduce((bottom, widget) => Math.max(bottom, widget.y + widget.h), 0);

/**
 * The same widgets in reading order: top to bottom, then left to right, ties in the order given.
 * @param {object[]} widgets
 * @returns {object[]} A new array of the same objects.
 */
const sorted = (widgets) =>
  widgets
    .map((widget, index) => ({ widget, index }))
    .sort((a, b) => a.widget.y - b.widget.y || a.widget.x - b.widget.x || a.index - b.index)
    .map(({ widget }) => widget);

/**
 * Whether two widgets share at least one cell. Touching edges don't count.
 * @param {{ x: number, y: number, w: number, h: number }} a
 * @param {{ x: number, y: number, w: number, h: number }} b
 * @returns {boolean}
 */
export function overlaps(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * The widgets in reading order: top to bottom, then left to right. Widgets on the same cell keep
 * the order they were given in.
 * @param {object[]} widgets
 * @returns {object[]} A new array of copies; `widgets` is not changed.
 */
export function readingOrder(widgets) {
  return sorted(widgets).map((widget) => ({ ...widget }));
}

/**
 * A size held inside a widget type's limits and the grid's columns. A minimum wider than the
 * columns gives way to the columns; a maximum below the minimum gives way to the minimum.
 * @param {{ w: number, h: number }} size The size asked for, in cells.
 * @param {{ min?: { w?: number, h?: number }, max?: { w?: number, h?: number } }} [limits] The
 *   type's sizes (widget-schema's `sizes` fits, its `default` is ignored). Missing: 1×1 and up.
 * @param {number} [columns] The grid's columns.
 * @returns {{ w: number, h: number }} A new size, in whole cells.
 */
export function clampToLimits(size, limits = {}, columns = NEW_COLUMNS) {
  const minW = clamp(whole(limits.min?.w, 1), 1, columns);
  const maxW = clamp(whole(limits.max?.w, columns), minW, columns);
  const minH = Math.max(1, whole(limits.min?.h, 1));
  const maxH = Math.max(minH, whole(limits.max?.h, Infinity));
  return { w: clamp(whole(size.w, minW), minW, maxW), h: clamp(whole(size.h, minH), minH, maxH) };
}

/**
 * Every widget kept where it is, as far as the grid allows: a widget wider than the columns is
 * narrowed to them, one past the right edge comes back inside, and widgets that overlap (a
 * hand-edited file) are pushed down, in reading order, until they don't. Gaps stay: what free
 * placement starts from.
 * @param {object[]} widgets
 * @param {number} [columns] The grid's columns.
 * @returns {object[]} New widgets, in the order given; `widgets` is not changed.
 */
export function settle(widgets, columns = NEW_COLUMNS) {
  const items = widgets.map((widget) => fitted(widget, columns));
  const placed = [];
  for (const item of sorted(items)) {
    while (hitsAny(item, placed)) item.y += 1;
    placed.push(item);
  }
  return items;
}

/**
 * The layout a change starts from and ends with: packed, or with `free` settled (gaps kept).
 * @param {object[]} widgets
 * @param {number} columns The grid's columns.
 * @param {boolean} free Whether gaps stay.
 * @returns {object[]} New widgets, in the order given.
 */
const tidied = (widgets, columns, free) => (free ? settle(widgets, columns) : pack(widgets, columns));

/**
 * Every widget moved up as far as it can go, in reading order, so no widget has a gap above it.
 * A widget wider than the columns is narrowed to them, and one past the right edge comes back
 * inside. Widgets that overlap (a hand-edited file) are pushed down until they don't.
 * @param {object[]} widgets
 * @param {number} [columns] The grid's columns.
 * @returns {object[]} New widgets, in the order given; `widgets` is not changed.
 */
export function pack(widgets, columns = NEW_COLUMNS) {
  const items = widgets.map((widget) => fitted(widget, columns));
  const placed = [];
  for (const item of sorted(items)) {
    while (hitsAny(item, placed)) item.y += 1;
    while (item.y > 0 && !hitsAny({ ...item, y: item.y - 1 }, placed)) item.y -= 1;
    placed.push(item);
  }
  return items;
}

/**
 * A layout with one widget added at the first free spot where its size fits, looking top to
 * bottom, then left to right; under everything when no spot fits. Its own `x, y` are ignored.
 * With `free` the others stay where they are, so a new widget can fill a gap they leave.
 * @param {object[]} widgets The layout.
 * @param {object} widget The widget to add, with its `w, h`.
 * @param {number} [columns] The grid's columns.
 * @param {{ free?: boolean }} [options] `free`: keep the gaps (edit mode), else pack.
 * @returns {object[]} The layout with the widget last, packed unless `free`; neither input is
 *   changed.
 */
export function place(widgets, widget, columns = NEW_COLUMNS, { free = false } = {}) {
  const layout = tidied(widgets, columns, free);
  const item = fitted({ ...widget, x: 0, y: 0 }, columns);
  for (let y = 0; y <= bottomOf(layout); y += 1) {
    for (let x = 0; x + item.w <= columns; x += 1) {
      if (!hitsAny({ ...item, x, y }, layout)) return tidied([...layout, { ...item, x, y }], columns, free);
    }
  }
  // Not reached: the row under everything is always free.
  return tidied([...layout, { ...item, y: bottomOf(layout) }], columns, free);
}

/**
 * The others settled around one widget that holds its place: each, in reading order, that
 * overlaps a widget already settled moves down until it doesn't. With `shiftRight`, one in the
 * held widget's way first tries the cells just right of it, if they are free and inside the grid.
 * @param {object[]} others Copies to move; changed in place.
 * @param {object} held The widget that stays put.
 * @param {number} columns The grid's columns.
 * @param {boolean} shiftRight Whether a widget in the way may move right instead of down.
 * @returns {void}
 */
function settleAround(others, held, columns, shiftRight) {
  const settled = [held];
  for (const item of sorted(others)) {
    if (shiftRight && overlaps(item, held)) {
      const right = { ...item, x: held.x + held.w };
      const rest = others.filter((other) => other !== item);
      if (right.x + right.w <= columns && !hitsAny(right, settled) && !hitsAny(right, rest)) item.x = right.x;
    }
    while (hitsAny(item, settled)) item.y += 1;
    settled.push(item);
  }
}

/**
 * A layout with one widget dropped at a cell, as a drag or an arrow key ends. Call it with the
 * layout from before the drag each time the target cell changes, so Esc can put that layout back.
 *
 * Packed (the default): the others close the gap it leaves, then the widget goes to the cell
 * (kept inside the columns). Widgets in its way move just right of it if there's room, otherwise
 * down, and everything packs upward. Moving down, the widget doesn't stop inside one that starts
 * above the cell: it goes under it, so one cell down always passes the widget below.
 *
 * Free (`free`): the widget goes to the cell and stays there, the room it left stays empty, and
 * nothing moves up. A widget in its way is pushed down, and anything that one then hits is
 * pushed down too.
 * @param {object[]} widgets The layout.
 * @param {string} id The widget to move.
 * @param {number} x The target column, where the widget's top-left corner goes.
 * @param {number} y The target row.
 * @param {number} [columns] The grid's columns.
 * @param {{ free?: boolean }} [options] `free`: keep the gaps (edit mode), else pack.
 * @returns {object[]} The new layout, in the order given, packed unless `free`; `widgets` is not
 *   changed. An unknown `id` gives the layout packed (settled with `free`).
 */
export function move(widgets, id, x, y, columns = NEW_COLUMNS, { free = false } = {}) {
  const index = widgets.findIndex((widget) => widget.id === id);
  if (index < 0) return tidied(widgets, columns, free);
  const from = fitted(widgets[index], columns);
  const others = tidied(
    widgets.filter((_, at) => at !== index),
    columns,
    free,
  );
  const item = fitted({ ...from, x, y }, columns);
  if (free) {
    settleAround(others, item, columns, false);
    others.splice(index, 0, item);
    return others;
  }
  if (item.y > from.y) {
    let above = others.filter((other) => overlaps(item, other) && other.y < item.y);
    while (above.length > 0) {
      item.y = bottomOf(above);
      above = others.filter((other) => overlaps(item, other) && other.y < item.y);
    }
  }
  settleAround(others, item, columns, true);
  others.splice(index, 0, item);
  return pack(others, columns);
}

/**
 * A layout with one widget resized from its bottom-right corner. The size is held inside the
 * type's limits and the columns; a widget that would pass the right edge stops at it (or, when
 * its minimum width doesn't fit there, moves left). Growing pushes the neighbours down, and
 * anything they then hit; shrinking lets them pack up, or with `free` leaves the room it gave up
 * empty.
 * @param {object[]} widgets The layout.
 * @param {string} id The widget to resize.
 * @param {number} w The width asked for, in cells.
 * @param {number} h The height asked for, in cells.
 * @param {number} [columns] The grid's columns.
 * @param {{ min?: { w?: number, h?: number }, max?: { w?: number, h?: number } }} [limits] The
 *   widget type's sizes.
 * @param {{ free?: boolean }} [options] `free`: keep the gaps (edit mode), else pack.
 * @returns {object[]} The new layout, in the order given, packed unless `free`; `widgets` is not
 *   changed. An unknown `id` gives the layout packed (settled with `free`).
 */
export function resize(widgets, id, w, h, columns = NEW_COLUMNS, limits = {}, { free = false } = {}) {
  const index = widgets.findIndex((widget) => widget.id === id);
  if (index < 0) return tidied(widgets, columns, free);
  const layout = tidied(widgets, columns, free);
  const item = layout[index];
  const size = clampToLimits({ w, h }, limits, columns);
  const minW = clampToLimits({ w: 1, h: 1 }, limits, columns).w;
  item.w = size.w > columns - item.x ? Math.max(columns - item.x, minW) : size.w;
  item.h = size.h;
  item.x = Math.min(item.x, columns - item.w);
  settleAround(
    layout.filter((_, at) => at !== index),
    item,
    columns,
    false,
  );
  return free ? layout : pack(layout, columns);
}

/**
 * A layout with one widget taken out, and the rest packed up into its room, or with `free` left
 * where they are, its hole kept.
 * @param {object[]} widgets The layout.
 * @param {string} id The widget to remove.
 * @param {number} [columns] The grid's columns.
 * @param {{ free?: boolean }} [options] `free`: keep the gaps (edit mode), else pack.
 * @returns {object[]} The new layout, in the order given, packed unless `free`; `widgets` is not
 *   changed.
 */
export function remove(widgets, id, columns = NEW_COLUMNS, { free = false } = {}) {
  return tidied(
    widgets.filter((widget) => widget.id !== id),
    columns,
    free,
  );
}

/**
 * A width on the wide grid as a narrower grid shows it: the same share of the row, rounded up,
 * never under `minW` cells (the narrowest a card can be read at there) and never over the row.
 * @param {number} w The width on the wide grid, in its cells.
 * @param {number} columns The narrower grid's columns.
 * @param {{ from?: number, minW?: number }} [options] `from`: the wide grid's columns (12);
 *   `minW`: the fewest cells a card takes on the narrower grid (1).
 * @returns {number} The width, in the narrower grid's cells.
 */
export function narrowWidth(w, columns, { from = NEW_COLUMNS, minW = 1 } = {}) {
  const share = Math.ceil((whole(w, 1) * columns) / from - 1e-9);
  return clamp(Math.max(share, minW), 1, columns);
}

/**
 * A width on a narrower grid back on the wide one: the same share of the row, rounded.
 * @param {number} w The width on the narrower grid, in its cells.
 * @param {number} columns The narrower grid's columns.
 * @param {number} [to] The wide grid's columns (12).
 * @returns {number} The width, in the wide grid's cells.
 */
export const wideWidth = (w, columns, to = NEW_COLUMNS) => clamp(Math.round((whole(w, 1) * to) / columns), 1, to);

/**
 * The narrow layout, worked out from the wide one and never stored: the widgets in reading
 * order, each at its share of the narrower row (`narrowWidth`), flowed into its columns left to
 * right and top to bottom (never before the widget ahead of it), then packed. The order set wide
 * is the order shown narrow, as a row of four tiles 3 wide of 12 becomes two rows of two on 4
 * columns (each 1 of 4 is a quarter, so they stay four to a row) or two of 6.
 * @param {object[]} widgets The wide layout.
 * @param {number} [columns] The narrower grid's columns (6).
 * @param {{ from?: number, minW?: number }} [options] As `narrowWidth` takes them.
 * @returns {object[]} New widgets, in the order given; `widgets` is not changed.
 */
export function narrow(widgets, columns = 6, { from = NEW_COLUMNS, minW = 1 } = {}) {
  const items = widgets.map((widget) => fitted(widget, from));
  const placed = [];
  let cursor = { x: 0, y: 0 };
  for (const item of sorted(items)) {
    item.w = narrowWidth(item.w, columns, { from, minW });
    for (let y = cursor.y; ; y += 1) {
      const x = [...Array(columns - item.w + 1).keys()].find(
        (at) => (y > cursor.y || at >= cursor.x) && !hitsAny({ ...item, x: at, y }, placed),
      );
      if (x !== undefined) {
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
 * The height a double-click on the resize handle gives a list: the grid rows its rows need,
 * held inside the type's limits and never over 6.
 * @param {number} rowsNeeded How many grid rows (66 px cells, not list rows) the content needs;
 *   a fraction rounds up.
 * @param {{ min?: { h?: number }, max?: { h?: number } }} [limits] The widget type's sizes.
 * @returns {number} The height, in cells.
 */
export function fitHeight(rowsNeeded, limits = {}) {
  const minH = Math.max(1, whole(limits.min?.h, 1));
  const maxH = Math.max(minH, Math.min(whole(limits.max?.h, FIT_MAX), FIT_MAX));
  return clamp(Number.isFinite(rowsNeeded) ? Math.ceil(rowsNeeded) : minH, minH, maxH);
}

/**
 * A stored layout (`x` and `w` in 120ths) in whole cells of a column count, as the grid draws it:
 * each widget's place and width rounded to the nearest cell (a width at least 1, inside the row),
 * then any two that rounding made overlap settled apart (`settle`: the lower one moves down).
 * Only for drawing and for the moves: the stored layout isn't changed.
 * @param {object[]} widgets The stored layout.
 * @param {number} columns The column count.
 * @returns {object[]} New widgets in cells, in the order given.
 */
export function toCells(widgets, columns) {
  const cells = (widgets ?? []).map((widget) => {
    const w = clamp(Math.round((whole(widget.w, UNITS) * columns) / UNITS), 1, columns);
    const x = clamp(Math.round((whole(widget.x, 0) * columns) / UNITS), 0, columns - w);
    return { ...widget, x, w, y: Math.max(0, whole(widget.y, 0)), h: Math.max(1, whole(widget.h, 1)) };
  });
  return settle(cells, columns);
}

/**
 * A layout in cells, after a move, back in 120ths for storing: a widget whose cells are those it
 * had before the move keeps what was stored for it, so a layout drawn at another column count
 * and not touched stores exactly as it was; any other has its cells as 120ths of the row, or the
 * width `exact` gives it (a width set on a narrower grid, at its share of the row).
 * @param {object[]} next The layout in cells after the move.
 * @param {object[]} before The layout in cells before it (`toCells` of `stored`).
 * @param {object[]} stored The stored layout.
 * @param {number} columns The column count the cells are in.
 * @param {Record<string, number>} [exact] Widths in 120ths, by widget id, to store as they are.
 * @returns {object[]} The stored layout, in `next`'s order.
 */
export function fromCells(next, before, stored, columns, exact = {}) {
  const was = new Map((before ?? []).map((widget) => [widget.id, widget]));
  const kept = new Map((stored ?? []).map((widget) => [widget.id, widget]));
  return next.map((widget) => {
    const old = was.get(widget.id);
    const own = kept.get(widget.id);
    const same = old && own && ["x", "y", "w", "h"].every((key) => old[key] === widget[key]);
    if (same && !Object.hasOwn(exact, widget.id)) return { ...widget, x: own.x, y: own.y, w: own.w, h: own.h };
    const w = Object.hasOwn(exact, widget.id)
      ? clamp(whole(exact[widget.id], 1), 1, UNITS)
      : Math.round((widget.w * UNITS) / columns);
    const x = clamp(Math.round((widget.x * UNITS) / columns), 0, UNITS - w);
    return { ...widget, x, w };
  });
}
