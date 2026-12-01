// The custom dashboards' grid view and its edit bar: a layout's widgets
// placed absolutely on a grid of the dashboard's column count (4 to 12, the `columns` prop),
// fewer on a grid too narrow for them (dashboard-drag.js `shownColumns`), rows 66 px and gaps
// 10 px. The stored layout is in 120ths of the row; the view draws it in whole cells
// (dashboard-grid.js `toCells`) and stores a change back (`fromCells`), so only what moved
// changes. A widget is drawn at its span (widget-layout.js
// `spanOf`), how wide it is on screen, so it lays itself out by that and not by its columns. In edit
// mode it adds the dashed cell guides, each widget's chrome (grip, size badge, gear, ×, the
// resize corner), drag to move, the corner to resize, and the keyboard. The widgets' bodies come
// from the caller (`renderWidget`), so this file draws no widget's content.
//
// The view keeps no saved layout. While editing it keeps a draft (and the drag in progress) and
// hands every change to `onChange`; Done, Cancel, Reset, Add widget, a widget's settings and Undo
// are the caller's, through the callbacks. See `DashboardView` for the props.
//
// Mounting it: keep one `new DashboardView()` on the Alp view, like `this.herdsCanvas`, and
// draw `view.editBar(props)` in the workspace row's place and `view.render(props)` under it, with
// `EditButton(...)` on the workspace row in view mode. Call `view.focus(cx)` from the Edit button's
// handler so the keyboard goes to the dashboard's first widget at once.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme } from "herdr";
import {
  COLUMN_CHOICES,
  UNITS,
  clampToLimits,
  columnsOf,
  fitHeight,
  fromCells,
  move,
  narrow,
  pack,
  readingOrder,
  remove,
  resize,
  toCells,
} from "./dashboard-grid.js";
import {
  DRAG_SLOP,
  applyNarrowSize,
  minCells,
  cellAt,
  cellBox,
  columnWidth,
  gridHeight,
  isArrow,
  keyGrow,
  keyStep,
  limitsIn,
  orderOf,
  reorder,
  rowCount,
  sameCells,
  shownColumns,
  sizeAt,
  tabTarget,
} from "./dashboard-drag.js";
import { FRAME, spanOf } from "./widget-layout.js";
import { TYPES } from "./widget-schema.js";
import { Button, ICONS, Pills, TYPE, unzoomed } from "./ui.js";

/** The height of a widget's title row (widget-layout.js `FRAME.header`), where the chrome sits. */
const TITLE_H = FRAME.header;

/** A widget's padding (widget-layout.js `FRAME.pad`): where the chrome sits over its title row. */
const CHROME_INSET = FRAME.pad;

/**
 * The room the chrome takes at a widget's top right: its own width (the widget leaves it
 * empty in edit mode, widget-layout.js `editRoom`) and its inset, which the title's click target
 * leaves.
 */
const CHROME_W = FRAME.chrome + CHROME_INSET;

/** How long the size badge flashes when a resize reaches the widget's limit. */
const FLASH_MS = 350;

/**
 * Edit mode places widgets freely (dashboard-grid.js): a widget stays where it's dropped, gaps
 * stay, and what's in the way is pushed down. Only Tidy up packs the layout.
 */
const FREE = { free: true };

/**
 * A widget type's size limits, as widget-schema gives them.
 * @param {{ type: string }} widget
 * @returns {{ min?: object, max?: object }} The limits; none for an unknown type.
 */
const limitsOf = (widget) => TYPES[widget?.type]?.sizes ?? {};

/**
 * The Edit button view mode shows on the workspace row: it turns the shown dashboard's edit mode
 * on.
 * @param {string} id A unique element id.
 * @param {(cx: object) => void} onEdit Called on a click, with the context.
 * @returns {object} The button.
 */
export function EditButton(id, onEdit) {
  return Button(id, {
    label: "Edit",
    variant: "text",
    size: "sm",
    icon: ICONS.edit,
    tooltip: "Move, resize, add and remove this dashboard's widgets",
    onPress: onEdit,
  });
}

/**
 * A button of the edit bar (ui.js `Button`, md): plain, quiet (no frame) or primary (Done). A
 * press on it goes no further, so it never reaches the grid.
 * @param {string} id A unique element id.
 * @param {string} label The label.
 * @param {(cx: object) => void} press Called on a click, ↵ or Space.
 * @param {"plain" | "quiet" | "primary"} variant How it looks.
 * @param {string} [tooltip]
 * @returns {object} The button.
 */
const BarButton = (id, label, press, variant, tooltip) =>
  Button(id, { label, variant, tooltip, onPress: press, keepPress: true });

/**
 * A dashboard's grid, and its edit bar. One instance per dashboard shown, kept across renders
 * (it holds the draft, the drag and the keyboard's place). Every render takes the props afresh:
 *
 * - `layout` (Widget[]): the layout to show: the saved one, or the caller's draft. While editing,
 *   a new array here (Add widget, Undo, Reset, Cancel) replaces the view's draft; the same array
 *   back (the one `onChange` gave) changes nothing.
 * - `editing` (boolean): edit mode.
 * - `renderWidget(widget, { w, h, wide, editing })`: the whole widget at its size (during a
 *   resize, the size being dragged to), its frame and title included, as widgets.js draws it:
 *   `w` its span (widget-layout.js `spanOf`, how wide it is on screen in quarters of the row at
 *   the 960 px edge), `h` its rows.
 *   The view draws no frame of its own: in view mode the widget alone, in edit mode the widget
 *   dimmed with the chrome (grip, size badge, gear, ×) over its top right corner and the resize
 *   corner. Its presses go to the drag then, so a renderer needn't turn its buttons off.
 * - `title` (string), `subtitle` (string, optional): "Editing <title>" and a dim "· <subtitle>"
 *   in the edit bar, e.g. "Overview" and "Herdr core".
 * - `columns` (number, optional): the dashboard's column count, 4, 6, 8, 10 or 12 (the view's
 *   `gridColumns`, dashboard-grid.js `columnsOf`). The grid shows fewer when its columns would
 *   be thinner than 70 px (dashboard-drag.js `shownColumns`). In edit mode the bar offers the
 *   five; a pick calls `onColumns(columns, cx)`, and the caller passes it back here.
 * - `wide` (boolean, optional): whether the tab is wide, as main.js has it (the edit pane beside
 *   the grid). The grid's own columns don't follow it.
 * - `id` (string, optional): the element ids' prefix, unique per dashboard shown. Default "dash".
 * - `hasSettings(widget)` (optional): whether it shows the gear (and ↵ opens settings).
 *   Default: every widget.
 * - `newId` (string, optional): a widget just added, which gets the purple ring.
 * - `contentRows(widget, { w, wide })` (optional): the grid rows a widget needs to show all its
 *   rows at its span `w`, for the double-click on the resize corner. Missing: the double-click does nothing.
 * - `onTitleClick(id, cx)` (optional): a click on a widget's title in edit mode (a press
 *   that never moved), to rename it.
 * - `renaming` (string, optional) and `renameField(widget)`: the widget being renamed, and the
 *   field drawn over its title (presses on it don't start a drag, and the dashboard's keys leave
 *   it alone).
 * - `undoNote` (string, optional): "Added Milestone", "Removed Milestone" or "Tidied up"; the bar
 *   shows it with "· Undo", which calls `onUndo(cx)`.
 * - `narrowHint` (string, optional): what the narrow edit bar says in place of "Widen the tab to
 *   arrange side by side", as when the edit pane is what leaves the grid fewer columns.
 * - `onColumns(columns, cx)` (optional): a column count picked in the edit bar.
 * - Callbacks, each with the event's context last:
 *   `onChange(layout, cx)` after every move, resize, removal or Tidy up (the new wide layout);
 *   `onOpenSettings(id, cx)` (gear, or ↵);
 *   `onRemove(id, cx)` after × or ⌫ took it off the draft (`onChange` came first), for the undo
 *   note; `onTidy(cx)` after Tidy up packed the draft (`onChange` came first), likewise;
 *   `onAddWidget(cx)`; `onReset(cx)` once the bar's confirm says yes; `onCancel(cx)`;
 *   `onDone(layout, cx)` with the draft to save; `onUndo(cx)`.
 *
 * Edit mode places widgets freely: a widget stays where it's dropped and gaps stay (what's in its
 * way is pushed down, and so on down), a removed widget leaves its hole, and only Tidy up packs.
 */
export class DashboardView {
  /** A dashboard with nothing drawn yet. */
  constructor() {
    // The props of the last render, which the event handlers read.
    this.props = {};
    // While editing: the wide layout being edited, and the `layout` prop it came from.
    this.draft = null;
    this.source = null;
    this.wasEditing = false;
    // { kind: "move" | "resize", id, start, from, box, moved, cell, size, narrowW, preview,
    // offset, columns, atLimit } while the mouse is down on a widget or its corner.
    this.drag = null;
    // The widget the keyboard is on, and each widget's focus handle by id. A handle can only be
    // made in an event handler, so each is made at the first event after its widget appears; a
    // widget without one yet is still a Tab stop.
    this.focused = null;
    this.handles = new Map();
    // The grid's width, in window pixels, from on_size_change.
    this.width = 0;
    // The widget whose size badge flashes, having hit its limit.
    this.flash = null;
    // The edit bar asking whether to put back the default layout.
    this.confirmReset = false;
  }

  /**
   * Takes this render's props: the draft follows a new `layout`, and leaving edit mode drops the
   * drag and the keyboard's place.
   * @param {object} props The props (see the class).
   * @returns {void}
   */
  sync(props) {
    this.props = props;
    const editing = props.editing === true;
    if (editing && !this.wasEditing) this.source = null;
    if (!editing) {
      this.draft = null;
      this.source = null;
      this.drag = null;
      this.focused = null;
      this.confirmReset = false;
    } else if (props.layout !== this.source) {
      this.source = props.layout;
      this.draft = (props.layout ?? []).map((widget) => ({ ...widget }));
      this.drag = null;
      if (this.focused && !this.draft.some((widget) => widget.id === this.focused)) this.focused = null;
    }
    this.wasEditing = editing;
  }

  /**
   * The dashboard's column count: the `columns` prop, or 4 for one that never picked.
   * @returns {number} 4, 6, 8, 10 or 12.
   */
  chosen() {
    return columnsOf(this.props.columns);
  }

  /**
   * How many columns the grid shows: the dashboard's count, or fewer where its columns would be
   * too thin (`shownColumns`).
   * @returns {number}
   */
  columns() {
    return shownColumns(this.chosen(), unzoomed(this.width));
  }

  /**
   * Whether the grid shows the dashboard's own columns, so its layout is the one shown and moves
   * place freely; else it shows a narrower one worked out from it, where moves reorder.
   * @returns {boolean}
   */
  isWide() {
    return this.columns() >= this.chosen();
  }

  /**
   * The layout in cells of the dashboard's column count, as it is drawn and moved (`toCells`).
   * @returns {object[]}
   */
  cells() {
    return toCells(this.wideLayout(), this.chosen());
  }

  /**
   * A column's width now, in unzoomed pixels.
   * @returns {number}
   */
  colWidth() {
    return columnWidth(unzoomed(this.width), this.columns());
  }

  /**
   * The fewest cells a card takes on the grid now, so it is never too thin to read (`minCells`).
   * @returns {number}
   */
  minW() {
    return minCells(this.colWidth(), this.columns());
  }

  /**
   * A widget's span: how wide it is on screen, in quarters of the row at the 960 px edge
   * (widget-layout.js `spanOf`), from its cells on the grid now.
   * @param {{ x: number, y: number, w: number, h: number }} widget The widget, at its shown cells.
   * @returns {number}
   */
  spanOf(widget) {
    return spanOf(cellBox(widget, this.colWidth()).width);
  }

  /**
   * The stored layout (in 120ths of the row): the draft while editing, else the layout given.
   * @returns {object[]}
   */
  wideLayout() {
    return this.draft ?? this.props.layout ?? [];
  }

  /**
   * The layout as the grid shows it now: wide, or derived narrow; during a drag, its preview.
   * @returns {object[]}
   */
  shown() {
    if (this.drag?.moved) return this.drag.preview;
    const cells = this.cells();
    return this.isWide() ? cells : narrow(cells, this.columns(), { from: this.chosen(), minW: this.minW() });
  }

  /**
   * Where a widget is drawn now, from the grid's top-left corner, in the unzoomed pixels an
   * element's sizes are written in: for the caller to scroll a widget into view.
   * @param {string} id The widget's id.
   * @returns {{ left: number, top: number, width: number, height: number } | null} Its box, or
   *   null when it isn't shown or the grid hasn't been measured yet.
   */
  boxOf(id) {
    const widget = this.shown().find((each) => each.id === id);
    if (!widget || !this.width) return null;
    return cellBox(widget, this.colWidth());
  }

  /**
   * Makes a focus handle for every widget of the layout that has none, and lets go of the
   * handles of widgets that are gone. Only from an event handler: a handle can't be made while
   * rendering.
   * @param {object} cx An event's context.
   * @returns {boolean} Whether it made any.
   */
  ensureHandles(cx) {
    const ids = new Set(this.wideLayout().map((widget) => widget.id));
    for (const [id, handle] of this.handles) {
      if (!ids.has(id)) {
        handle.release();
        this.handles.delete(id);
      }
    }
    let made = false;
    for (const id of ids) {
      if (!this.handles.has(id)) {
        this.handles.set(id, cx.focus_handle());
        made = true;
      }
    }
    return made;
  }

  /**
   * Puts the keyboard on one widget (by default the focused one, else the first in reading
   * order), so the dashboard's keys work at once. For the Edit button's handler and the view's
   * own events.
   * @param {object} cx An event's context.
   * @param {string | null} [id] The widget.
   * @returns {void}
   */
  focus(cx, id = null) {
    const made = this.ensureHandles(cx);
    const target = id ?? this.focused ?? tabTarget(this.wideLayout(), null, false);
    if (!target) return;
    this.focused = target;
    // A new handle is tracked from the next frame on.
    if (made) cx.timer.after(30, () => this.handles.get(target)?.focus());
    else this.handles.get(target)?.focus();
    cx.notify();
  }

  /**
   * Keeps a move's result as the new draft and tells the caller, when it changed anything. The
   * result is in cells of the dashboard's column count; it is stored in 120ths, each widget that
   * didn't move as it was (`fromCells`).
   * @param {object[]} nextCells The layout after the move, in cells of `chosen()`.
   * @param {object} cx The context.
   * @param {Record<string, number>} [exact] Widths to store as they are, in 120ths, by widget id
   *   (one set on a narrower grid, at its share of the row).
   * @returns {boolean} Whether it changed.
   */
  commit(nextCells, cx, exact = {}) {
    const stored = this.wideLayout();
    const next = fromCells(nextCells, this.cells(), stored, this.chosen(), exact);
    const changed = !sameCells(next, stored);
    if (changed) {
      this.draft = next;
      this.props.onChange?.(next, cx);
    }
    cx.notify();
    return changed;
  }

  /**
   * Starts a press on a widget (to move it) or its corner (to resize it). Nothing moves until the
   * pointer has gone 4 px. A double-click on the corner fits a list's height to its rows.
   * @param {"move" | "resize"} kind
   * @param {object} widget The widget pressed, as shown.
   * @param {{ left: number, top: number, width: number, height: number }} box Its box.
   * @param {object} event The mouse-down event.
   * @param {object} cx The context.
   * @param {boolean} [title] Whether the press is on the widget's title, which a click renames.
   * @returns {void}
   */
  press(kind, widget, box, event, cx, title = false) {
    cx.stop_propagation();
    this.focus(cx, widget.id);
    this.confirmReset = false;
    if (kind === "resize" && event.click_count === 2) {
      this.drag = null;
      this.fit(widget, cx);
      return;
    }
    const from = this.shown();
    this.drag = {
      kind,
      id: widget.id,
      start: event.position,
      from,
      box,
      moved: false,
      columns: this.columns(),
      cell: { x: widget.x, y: widget.y },
      size: { w: widget.w, h: widget.h },
      narrowW: widget.w,
      preview: from,
      offset: { x: 0, y: 0 },
      atLimit: false,
      title,
    };
    cx.notify();
  }

  /**
   * Follows the pointer during a drag: the lifted widget moves with it, and the layout under it
   * changes once per cell (each time from the layout before the drag, so Esc can put it back).
   * @param {object} event A window mouse-move event.
   * @param {object} cx The context.
   * @returns {void}
   */
  follow(event, cx) {
    const drag = this.drag;
    if (!drag) return;
    const rawX = event.position.x - drag.start.x;
    const rawY = event.position.y - drag.start.y;
    if (!drag.moved && Math.hypot(rawX, rawY) < DRAG_SLOP) return;
    const first = !drag.moved;
    drag.moved = true;
    drag.offset = { x: unzoomed(rawX), y: unzoomed(rawY) };
    const colWidth = columnWidth(unzoomed(this.width), drag.columns);
    const widget = drag.from.find((one) => one.id === drag.id);
    if (!widget) return;
    // On the dashboard's own columns the widget stays where it's dropped and gaps stay. Narrower
    // only reorders: its preview stays packed, as the narrower layout always is.
    const wideDrag = drag.columns >= this.chosen();
    if (drag.kind === "move") {
      const left = drag.box.left + drag.offset.x;
      const cell = cellAt(left, drag.box.top + drag.offset.y, colWidth, drag.columns, widget.w);
      if (first || cell.x !== drag.cell.x || cell.y !== drag.cell.y) {
        drag.cell = cell;
        drag.preview = move(drag.from, drag.id, cell.x, cell.y, drag.columns, { free: wideDrag });
      }
    } else {
      const limits = limitsIn(limitsOf(widget), drag.columns, this.minW());
      const asked = sizeAt(drag.box.width + drag.offset.x, drag.box.height + drag.offset.y, colWidth);
      const size = clampToLimits(asked, limits, drag.columns);
      const atLimit = size.w !== asked.w || size.h !== asked.h;
      if (atLimit && !drag.atLimit) this.flashBadge(drag.id, cx);
      drag.atLimit = atLimit;
      if (first || size.w !== drag.size.w || size.h !== drag.size.h) {
        drag.size = size;
        drag.preview = resize(drag.from, drag.id, size.w, size.h, drag.columns, limits, { free: wideDrag });
      }
    }
    cx.notify();
  }

  /**
   * Ends a drag on release: the preview becomes the draft (narrow, only the new order or size
   * carries over to the wide layout). A press that never moved changes nothing, except that one
   * on a widget's title asks to rename it (`onTitleClick`).
   * @param {object} cx The context.
   * @returns {void}
   */
  drop(cx) {
    const drag = this.drag;
    this.drag = null;
    if (!drag?.moved) {
      if (drag?.title) this.props.onTitleClick?.(drag.id, cx);
      cx.notify();
      return;
    }
    const chosen = this.chosen();
    const wide = this.cells();
    let next = drag.preview;
    const exact = {};
    if (drag.columns < chosen) {
      const widget = drag.preview.find((one) => one.id === drag.id);
      if (drag.kind === "move") {
        next = reorder(wide, drag.id, orderOf(drag.preview).indexOf(drag.id), chosen, FREE);
      } else {
        next = applyNarrowSize(wide, drag.id, drag.narrowW, widget, limitsIn(limitsOf(widget), chosen), {
          ...FREE,
          columns: drag.columns,
          from: chosen,
        });
        // Its width at its share of the narrower row, exactly (2 of 6 is 40 of 120).
        if (widget.w !== drag.narrowW) exact[drag.id] = Math.round((widget.w * UNITS) / drag.columns);
      }
    }
    this.commit(next, cx, exact);
  }

  /**
   * Flashes a widget's size badge once: a resize reached its limit.
   * @param {string} id The widget.
   * @param {object} cx The context.
   * @returns {void}
   */
  flashBadge(id, cx) {
    this.flash = id;
    cx.timer.after(FLASH_MS, (later) => {
      if (this.flash === id) this.flash = null;
      later.notify();
    });
  }

  /**
   * Fits a widget's height to its content (a double-click on its corner), up to 6 rows.
   * @param {object} widget The widget, as shown.
   * @param {object} cx The context.
   * @returns {void}
   */
  fit(widget, cx) {
    const wide = this.isWide();
    const rows = this.props.contentRows?.(widget, { w: this.spanOf(widget), wide });
    if (!Number.isFinite(rows)) {
      cx.notify();
      return;
    }
    const chosen = this.chosen();
    const limits = limitsIn(limitsOf(widget), chosen);
    const h = fitHeight(rows, limits);
    const layout = this.cells();
    this.commit(
      wide
        ? resize(layout, widget.id, widget.w, h, chosen, limits, FREE)
        : applyNarrowSize(layout, widget.id, widget.w, { w: widget.w, h }, limits, {
            ...FREE,
            columns: this.columns(),
            from: chosen,
          }),
      cx,
    );
  }

  /**
   * Takes a widget off the draft (× or ⌫); the keyboard goes on to the next one.
   * @param {string} id The widget.
   * @param {object} cx The context.
   * @returns {void}
   */
  removeWidget(id, cx) {
    const shown = this.shown();
    const after = tabTarget(shown, id, false) ?? tabTarget(shown, id, true);
    const wasFocused = this.focused === id;
    this.commit(remove(this.cells(), id, this.chosen(), FREE), cx);
    if (wasFocused) {
      this.focused = null;
      if (after) this.focus(cx, after);
    }
    this.props.onRemove?.(id, cx);
  }

  /**
   * Tidy up: packs the draft upward once (`pack`), closing every gap, then tells the caller
   * (`onTidy`, after `onChange`) so the bar's Undo can put the gaps back. An already tidy layout
   * changes nothing and calls neither.
   * @param {object} cx The context.
   * @returns {void}
   */
  tidy(cx) {
    this.confirmReset = false;
    if (this.commit(pack(this.cells(), this.chosen()), cx)) this.props.onTidy?.(cx);
  }

  /**
   * The keyboard in edit mode, on the widget that holds it: arrows move it a cell (narrow:
   * earlier or later in the order), ⇧ and an arrow resizes it, ⌫ or Del removes it, ↵ opens its
   * settings, and Esc cancels a drag, else lets go of the widget. Esc never throws edits away.
   * Tab and ⇧Tab walk the widgets in reading order: each widget is a Tab stop, drawn in that
   * order, and when Tab reaches this handler rather than the window's focus keys, it moves the
   * keyboard itself. A key it doesn't use goes on up.
   * @param {object} event The key-down event.
   * @param {object} cx The context.
   * @param {string} id The widget the keyboard is on.
   * @returns {void}
   */
  key(event, cx, id) {
    // The rename field over a title has the keys while it shows.
    if (this.props.renaming) return;
    const { key, modifiers } = event;
    if (key === "escape") {
      if (this.drag) {
        cx.stop_propagation();
        this.drag = null;
      } else if (this.confirmReset) {
        cx.stop_propagation();
        this.confirmReset = false;
      } else {
        // Lets go of the widget, and goes on up so a panel the caller has open closes too.
        this.focused = null;
      }
      cx.notify();
      return;
    }
    this.focused = id;
    if (this.drag || modifiers.control || modifiers.alt || modifiers.platform) return;
    const shown = this.shown();
    if (key === "tab") {
      const next = tabTarget(shown, id, modifiers.shift);
      // Past either end the keyboard leaves the dashboard as Tab always does.
      if (!next) return;
      cx.stop_propagation();
      this.focus(cx, next);
      return;
    }
    const widget = shown.find((one) => one.id === id);
    if (!widget) return;
    if (key === "enter") {
      if (this.props.hasSettings?.(widget) === false) return;
      cx.stop_propagation();
      this.props.onOpenSettings?.(id, cx);
      return;
    }
    if (key === "backspace" || key === "delete") {
      cx.stop_propagation();
      this.removeWidget(id, cx);
      return;
    }
    if (!isArrow(key)) return;
    cx.stop_propagation();
    const chosen = this.chosen();
    const layout = this.cells();
    const limits = limitsOf(widget);
    if (this.isWide()) {
      this.commit(
        modifiers.shift
          ? keyGrow(layout, id, key, chosen, limitsIn(limits, chosen, this.minW()), FREE)
          : keyStep(layout, id, key, chosen, FREE),
        cx,
      );
    } else if (modifiers.shift) {
      const columns = this.columns();
      const grown = keyGrow(shown, id, key, columns, limitsIn(limits, columns, this.minW())).find(
        (one) => one.id === id,
      );
      const exact = grown.w === widget.w ? {} : { [id]: Math.round((grown.w * UNITS) / columns) };
      this.commit(
        applyNarrowSize(layout, id, widget.w, grown, limitsIn(limits, chosen), { ...FREE, columns, from: chosen }),
        cx,
        exact,
      );
    } else {
      // Narrower only reorders: ↑ and ← make it earlier, ↓ and → later.
      const at = orderOf(layout).indexOf(id);
      this.commit(reorder(layout, id, key === "up" || key === "left" ? at - 1 : at + 1, chosen, FREE), cx);
    }
  }

  /**
   * The edit bar, in the workspace row's place while editing: "Editing <title> · <subtitle>", the
   * undo note, then the dashboard's Columns (4 · 6 · 8 · 10 · 12), Add widget, Tidy up, Reset to
   * default (which asks first), Cancel and Done.
   * Narrow, it takes two lines, says that only the order changes here, leaves out Tidy up (the
   * narrow grid is always packed) and Reset to default is "Reset". Null in view mode.
   * @param {object} props The props (see the class); the same as `render`'s.
   * @returns {object | null} The bar.
   */
  editBar(props) {
    this.sync(props);
    if (!props.editing) return null;
    const t = theme();
    const id = props.id ?? "dash";
    const bar = h_flex()
      .id(`${id}-bar`)
      .w_full()
      .items_center()
      .gap(8)
      .px(8)
      .py(7)
      .rounded(9)
      .bg(`${t.accent}1a`)
      .border_1()
      .border_color(`${t.accent}66`)
      .text_size(TYPE.body);
    if (this.confirmReset) {
      const keep = (cx) => {
        this.confirmReset = false;
        cx.notify();
      };
      const reset = (cx) => {
        this.confirmReset = false;
        this.focused = null;
        this.props.onReset?.(cx);
        cx.notify();
      };
      return bar
        .child(
          div()
            .min_w(0)
            .truncate()
            .text_color(t.foreground)
            .child("Put back the layout Alp ships for this dashboard? Your arrangement here goes."),
        )
        .child(div().flex_1())
        .child(BarButton(`${id}-reset-keep`, "Keep editing", keep, "quiet"))
        .child(BarButton(`${id}-reset-yes`, "Reset to default", reset, "primary"));
    }
    const undo = (cx) => this.props.onUndo?.(cx);
    const wide = this.isWide();
    // What is being edited, then the undo note.
    const what = h_flex()
      .min_w(0)
      .items_center()
      .gap(8)
      .child(
        div()
          .flex_none()
          .font_semibold()
          .text_color(t.foreground)
          .child(`Editing ${props.title ?? "dashboard"}`),
      )
      .when(Boolean(props.subtitle), (el) =>
        el.child(div().min_w(0).truncate().text_color(t.dim).child(`· ${props.subtitle}`)),
      )
      .when(Boolean(props.undoNote), (el) =>
        el.child(
          h_flex()
            .flex_none()
            .gap(2)
            .items_center()
            .text_color(t.muted)
            .child(`${props.undoNote} ·`)
            .child(
              Button(`${id}-undo`, {
                label: "Undo",
                variant: "text",
                size: "sm",
                color: t.accent,
                onPress: undo,
                keepPress: true,
              }),
            ),
        ),
      );
    // The dashboard's column count: the five it can have, the one it has lit.
    const chosen = this.chosen();
    const shownNow = this.columns();
    const columnsPick = h_flex()
      .id(`${id}-columns`)
      .flex_none()
      .items_center()
      .gap(6)
      .tooltip(
        shownNow < chosen
          ? `Its columns: ${shownNow} show while the tab is this narrow`
          : "How many columns this dashboard's grid has: more lets cards be narrower",
      )
      .child(div().text_color(t.dim).child("Columns"))
      .child(
        Pills(
          `${id}-columns-pick`,
          COLUMN_CHOICES.map((count) => ({ value: count, label: String(count) })),
          chosen,
          (count, cx) => {
            if (count !== chosen) this.props.onColumns?.(count, cx);
          },
        ),
      );
    const buttons = h_flex()
      .flex_none()
      .items_center()
      .gap(8)
      .child(columnsPick)
      .child(
        BarButton(
          `${id}-add`,
          "+ Add widget",
          (cx) => this.props.onAddWidget?.(cx),
          "plain",
          "Add a widget to this dashboard",
        ),
      )
      // Tidy up packs the wide layout, which the narrow grid doesn't show (it is always packed).
      .when(wide, (el) =>
        el.child(
          BarButton(
            `${id}-tidy`,
            "Tidy up",
            (cx) => this.tidy(cx),
            "quiet",
            "Close the gaps: move every widget up as far as it goes (Undo puts them back)",
          ),
        ),
      )
      .child(
        BarButton(
          `${id}-reset`,
          wide ? "Reset to default" : "Reset",
          (cx) => {
            this.confirmReset = true;
            cx.notify();
          },
          "quiet",
          "Put back the layout Alp ships (asks first)",
        ),
      )
      .child(
        BarButton(`${id}-cancel`, "Cancel", (cx) => this.props.onCancel?.(cx), "quiet", "Drop every change since Edit"),
      )
      .child(
        BarButton(
          `${id}-done`,
          "Done",
          (cx) => this.props.onDone?.(this.wideLayout(), cx),
          "primary",
          "Save this layout",
        ),
      );
    if (wide) return bar.child(what).child(div().flex_1()).child(buttons);
    // Narrow, the bar takes two lines: what is being edited, then the hint and the buttons. The
    // hint gives way first, so no button is ever cut off.
    return bar
      .flex_col()
      .items_start()
      .gap(6)
      .child(what.w_full())
      .child(
        h_flex()
          .w_full()
          .items_center()
          .gap(8)
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_color(t.dim)
              .child(this.props.narrowHint ?? "Widen the tab to arrange side by side"),
          )
          .child(buttons),
      );
  }

  /**
   * The grid: the widgets placed absolutely; in edit mode, the guides, the chrome, the landing
   * placeholder and the lifted widget during a drag.
   * @param {object} props The props (see the class).
   * @returns {object} The grid.
   */
  render(props) {
    this.sync(props);
    const t = theme();
    const id = props.id ?? "dash";
    const editing = props.editing === true;
    const wide = this.isWide();
    const columns = this.columns();
    const colWidth = this.colWidth();
    const shown = this.shown();
    const drag = this.drag?.moved ? this.drag : null;
    const spare = editing ? 1 : 0;
    const root = div()
      .id(`${id}-grid`)
      .relative()
      .w_full()
      .h(gridHeight(shown, spare))
      .on_size_change((size, cx) => {
        if (Math.abs(size.width - this.width) > 1) {
          this.width = size.width;
          cx.notify();
        }
      });
    if (!editing) {
      return root.children(
        shown.map((widget) => this.cell(t, id, widget, cellBox(widget, colWidth), { wide, columns })),
      );
    }
    const guides = [];
    for (let y = 0; y < rowCount(shown, spare); y += 1) {
      for (let x = 0; x < columns; x += 1) {
        const box = cellBox({ x, y, w: 1, h: 1 }, colWidth);
        guides.push(
          div()
            .absolute()
            .left(box.left)
            .top(box.top)
            .w(box.width)
            .h(box.height)
            .rounded(9)
            .border_1()
            .border_dashed()
            .border_color(t.border),
        );
      }
    }
    const lifted = drag?.kind === "move" ? drag.id : null;
    const landing = lifted ? shown.find((widget) => widget.id === lifted) : null;
    const liftedWidget = lifted ? drag.from.find((widget) => widget.id === lifted) : null;
    return (
      root
        .when(Boolean(this.drag), (el) =>
          el
            .on_window_mouse_move((event, cx) => this.follow(event, cx))
            .on_window_mouse_up("left", (_event, cx) => this.drop(cx)),
        )
        .when(drag?.kind === "move", (el) => el.cursor_grabbing())
        .when(drag?.kind === "resize", (el) => el.cursor_nwse_resize())
        .children(guides)
        // In reading order, which is the Tab order.
        .children(
          readingOrder(shown)
            .filter((widget) => widget.id !== lifted)
            .map((widget) => this.cell(t, id, widget, cellBox(widget, colWidth), { wide, columns, editing: true })),
        )
        .when(Boolean(landing), (el) => el.child(this.landing(t, cellBox(landing, colWidth))))
        .when(Boolean(liftedWidget), (el) => {
          const at = { ...drag.box, left: drag.box.left + drag.offset.x, top: drag.box.top + drag.offset.y };
          return el.child(this.cell(t, id, liftedWidget, at, { wide, columns, editing: true, lifted: true }));
        })
    );
  }

  /**
   * Where a dragged widget will land: a dashed purple cell.
   * @param {object} t The theme.
   * @param {{ left: number, top: number, width: number, height: number }} box
   * @returns {object}
   */
  landing(t, box) {
    return div()
      .absolute()
      .left(box.left)
      .top(box.top)
      .w(box.width)
      .h(box.height)
      .flex()
      .items_center()
      .justify_center()
      .rounded(9)
      .border_2()
      .border_dashed()
      .border_color(t.accent)
      .bg(`${t.accent}14`)
      .text_size(TYPE.small)
      .text_color(t.accent)
      .child("drops here");
  }

  /**
   * One widget at its box, as the renderer draws it: in view mode the widget alone; in edit mode the widget dimmed and inert, the chrome over its top right corner
   * (grip, size badge, gear, ×), its title as a rename target, the resize corner, and the purple
   * ring when it's focused, new, lifted or being resized. In edit mode it is a Tab stop with the
   * keyboard's handler.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {object} widget The widget, at its shown cells.
   * @param {{ left: number, top: number, width: number, height: number }} box Where it's drawn.
   * @param {{ wide: boolean, columns?: number, editing?: boolean, lifted?: boolean }} options `columns`: the grid's, for the size badge.
   * @returns {object} The widget, absolutely placed.
   */
  cell(t, id, widget, box, { wide, columns = this.columns(), editing = false, lifted = false }) {
    const props = this.props;
    // The widget lays itself out by how wide it is on screen (its span), not its columns.
    const size = { w: spanOf(box.width), h: widget.h, wide, editing };
    const body = props.renderWidget?.(widget, size) ?? div();
    if (!editing) {
      return div().absolute().left(box.left).top(box.top).w(box.width).h(box.height).child(body);
    }
    const resizing = this.drag?.moved && this.drag.kind === "resize" && this.drag.id === widget.id;
    const lit = resizing || this.flash === widget.id;
    const ringed = lifted || resizing || this.focused === widget.id || props.newId === widget.id;
    const key = `${id}-w-${widget.id}`;
    const press =
      (kind, title = false) =>
      (event, cx) =>
        this.press(kind, widget, box, event, cx, title);
    const handle = this.handles.get(widget.id);
    const renaming = !lifted && props.renaming === widget.id ? (props.renameField?.(widget) ?? null) : null;
    const chrome = h_flex()
      .absolute()
      .top(CHROME_INSET)
      .right(CHROME_INSET)
      .w(FRAME.chrome)
      .h(TITLE_H)
      .gap(3)
      .pl(4)
      .items_center()
      .justify_end()
      .rounded(6)
      .bg(t.background)
      .child(div().flex_none().text_size(TYPE.body).text_color(t.dim).child("⠿"))
      .child(
        div()
          .flex_none()
          .px(5)
          .rounded(4)
          .text_size(TYPE.small)
          .font_semibold()
          .bg(lit ? t.accent : t.hover)
          .text_color(lit ? (t.accent_foreground ?? t.background) : t.muted)
          // Its width in the grid's columns ("3/10"), then its rows.
          .child(`${widget.w}/${columns}×${widget.h}`),
      )
      .when(!lifted && props.hasSettings?.(widget) !== false, (el) =>
        el.child(
          Button(`${key}-gear`, {
            variant: "icon",
            size: "sm",
            icon: ICONS.settings,
            tooltip: "Widget settings",
            keepPress: true,
            onPress: (cx) => this.props.onOpenSettings?.(widget.id, cx),
          }),
        ),
      )
      .when(!lifted, (el) =>
        el.child(
          Button(`${key}-remove`, {
            variant: "icon",
            size: "sm",
            icon: ICONS.close,
            tooltip: "Remove from this dashboard",
            keepPress: true,
            onPress: (cx) => this.removeWidget(widget.id, cx),
          }),
        ),
      );
    const frame = div()
      .id(key)
      .absolute()
      .left(1)
      .top(1)
      .w(box.width)
      .h(box.height)
      .rounded(10)
      .overflow_hidden()
      // Opaque under the dimmed widget, so the grid's guides don't show through it.
      .bg(t.background)
      .when(lifted, (el) => el.shadow_lg().cursor_grabbing())
      .when(!lifted, (el) =>
        el
          .cursor_grab()
          .tab_index(0)
          .when(Boolean(handle), (el) => el.track_focus(handle))
          .on_key_down((event, cx) => this.key(event, cx, widget.id))
          .on_mouse_down("left", press("move")),
      )
      .child(div().size_full().opacity(0.5).child(body))
      // The body is inert: a press on it starts the drag and goes no further.
      .child(div().absolute().inset_0().on_mouse_down("left", press("move")))
      // A click on the title (a press that never moves) renames the widget.
      .when(!lifted && Boolean(props.onTitleClick), (el) =>
        el.child(
          div()
            .id(`${key}-title`)
            .absolute()
            .left(0)
            .top(0)
            .w(Math.max(40, box.width - CHROME_W))
            .h(CHROME_INSET * 2 + TITLE_H)
            .tooltip("Drag to move · click to rename")
            .on_mouse_down("left", press("move", true)),
        ),
      )
      .child(chrome)
      .when(Boolean(renaming), (el) =>
        el.child(
          div()
            .absolute()
            .left(CHROME_INSET - 4)
            .top(CHROME_INSET - 3)
            .w(Math.max(80, box.width - CHROME_W - CHROME_INSET))
            .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
            .child(renaming),
        ),
      )
      .when(!lifted, (el) =>
        el.child(
          div()
            .id(`${key}-corner`)
            .absolute()
            .right(0)
            .bottom(0)
            .size(16)
            .flex()
            .items_end()
            .justify_end()
            .pr(3)
            .pb(1)
            .text_size(10)
            .text_color(resizing ? t.accent : t.dim)
            .bg(t.background)
            .rounded(4)
            .cursor_nwse_resize()
            .tooltip("Drag to resize · double-click to fit its rows")
            .on_mouse_down("left", press("resize"))
            .child("◢"),
        ),
      );
    return div()
      .absolute()
      .left(box.left - 1)
      .top(box.top - 1)
      .w(box.width + 2)
      .h(box.height + 2)
      .child(frame)
      .when(ringed, (el) => el.child(div().absolute().inset_0().rounded(11).border_2().border_color(t.accent)));
  }
}
