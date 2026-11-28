// The custom dashboards' grid view (package 16, 16.4 and the edit bar of 16.5): a layout's widgets
// placed absolutely on a grid, 4 columns wide and 2 narrow, rows 66 px and gaps 10 px. In edit
// mode it adds the dashed cell guides, each widget's chrome (grip, name, size badge, gear, ×, the
// resize corner), drag to move, the corner to resize, and the keyboard. The widgets' bodies come
// from the caller (`renderWidget`), so this file draws no widget's content.
//
// The view keeps no saved layout. While editing it keeps a draft (and the drag in progress) and
// hands every change to `onChange`; Done, Cancel, Reset, Add widget, a widget's settings and Undo
// are the caller's, through the callbacks. See `DashboardView` for the props.
//
// Mounting it (16.6): keep one `new DashboardView()` on the Alp view, like `this.herdsCanvas`, and
// draw `view.editBar(props)` in the workspace row's place and `view.render(props)` under it, with
// `EditButton(...)` on the workspace row in view mode. Call `view.focus(cx)` from the Edit button's
// handler so the keyboard goes to the dashboard's first widget at once.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { settings, theme } from "herdr";
import { COLUMNS, clampToLimits, fitHeight, move, narrow, readingOrder, remove, resize } from "./dashboard-grid.js";
import {
  DRAG_SLOP,
  WIDE_PX,
  applyNarrowSize,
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
  rowsForHeight,
  sameCells,
  sizeAt,
  tabTarget,
} from "./dashboard-drag.js";
import { FRAME } from "./widget-layout.js";
import { TYPES, widgetName } from "./widget-schema.js";
import { ICONS, IconButton, TextButton, pressOnKey } from "./ui.js";

/** A widget's padding, its title row's height and the gap under it: what `contentHeight` leaves out. */
const PAD_X = 11;
const PAD_Y = 9;
const TITLE_H = 22;
const BODY_GAP = 5;

/** A widget's chrome, in pixels: its padding, title row, the gap under it and its border. */
const CHROME_H = 2 * PAD_Y + TITLE_H + BODY_GAP + 2;

/** A framed widget's padding (widget-layout.js `FRAME.pad`): where the chrome sits over its title row. */
const FRAMED_INSET = FRAME.pad;

/**
 * The room the chrome takes at a framed widget's top right: its own width (the widget leaves it
 * empty in edit mode, widget-layout.js `editRoom`) and its inset, which the title's click target
 * leaves.
 */
const CHROME_W = FRAME.chrome + FRAMED_INSET;

/** How long the size badge flashes when a resize reaches the widget's limit. */
const FLASH_MS = 350;

/**
 * The window's zoom: event positions and `on_size_change` sizes come in window pixels, while an
 * element's sizes are written unzoomed.
 * @returns {number}
 */
const zoom = () => Number(settings().zoom) || 1;

/**
 * A widget type's size limits, as widget-schema gives them.
 * @param {{ type: string }} widget
 * @returns {{ min?: object, max?: object }} The limits; none for an unknown type.
 */
const limitsOf = (widget) => TYPES[widget?.type]?.sizes ?? {};

/**
 * The body a widget shows until the widget renderers (16.2–16.3) exist: its type and size, dim.
 * @param {object} widget The widget.
 * @param {{ w: number, h: number }} size Its size, in cells.
 * @returns {object} The body.
 */
export function PlaceholderBody(widget, { w, h }) {
  const t = theme();
  return v_flex()
    .size_full()
    .justify_center()
    .gap(2)
    .text_size(11.5)
    .text_color(t.dim)
    .child(
      div()
        .truncate()
        .child(TYPES[widget.type]?.label ?? widget.type ?? "Widget"),
    )
    .child(div().text_size(10.5).child(`${w}×${h} cells`));
}

/**
 * The Edit button view mode shows on the workspace row: it turns the shown dashboard's edit mode
 * on.
 * @param {string} id A unique element id.
 * @param {(cx: object) => void} onEdit Called on a click, with the context.
 * @returns {object} The button.
 */
export function EditButton(id, onEdit) {
  return TextButton(id, "Edit", onEdit, {
    icon: ICONS.edit,
    tooltip: "Move, resize, add and remove this dashboard's widgets",
  });
}

/**
 * A button of the edit bar: plain, quiet (no frame) or primary (Done).
 * @param {object} t The theme.
 * @param {string} id A unique element id.
 * @param {string} label The label.
 * @param {(cx: object) => void} press Called on a click, ↵ or Space.
 * @param {"plain" | "quiet" | "primary"} kind How it looks.
 * @param {string} [tooltip]
 * @returns {object} The button.
 */
function BarButton(t, id, label, press, kind, tooltip) {
  return h_flex()
    .id(id)
    .flex_none()
    .h(26)
    .px(10)
    .gap(6)
    .items_center()
    .rounded(7)
    .text_size(12)
    .font_medium()
    .when(kind === "primary", (el) =>
      el
        .font_semibold()
        .bg(t.accent)
        .text_color(t.accent_foreground ?? t.background)
        .hover((style) => style.opacity(0.85))
        .focus((style) => style.opacity(0.85)),
    )
    .when(kind === "plain", (el) =>
      el
        .border_1()
        .border_color(t.border)
        .bg(t.background)
        .text_color(t.foreground)
        .hover((style) => style.bg(t.hover))
        .focus((style) => style.bg(t.hover)),
    )
    .when(kind === "quiet", (el) =>
      el
        .text_color(t.muted)
        .hover((style) => style.bg(t.hover).text_color(t.foreground))
        .focus((style) => style.bg(t.hover).text_color(t.foreground)),
    )
    .cursor_pointer()
    .tab_index(0)
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .on_click((_event, cx) => {
      cx.stop_propagation();
      press(cx);
    })
    .on_key_down(pressOnKey(press))
    .child(label);
}

/**
 * A press kept from reaching the widget under it, so a chrome button doesn't start a drag.
 * @param {object} child The button.
 * @returns {object} The button, wrapped.
 */
const KeepPress = (child) =>
  div()
    .flex_none()
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .child(child);

/**
 * A dashboard's grid, and its edit bar. One instance per dashboard shown, kept across renders
 * (it holds the draft, the drag and the keyboard's place). Every render takes the props afresh:
 *
 * - `layout` (Widget[]): the layout to show: the saved one, or the caller's draft. While editing,
 *   a new array here (Add widget, Undo, Reset, Cancel) replaces the view's draft; the same array
 *   back (the one `onChange` gave) changes nothing.
 * - `editing` (boolean): edit mode.
 * - `renderWidget(widget, { w, h, wide, editing })`: the widget's body at its size in cells
 *   (during a resize, the size being dragged to). It may return an element, or
 *   `{ body, extras }` where `extras` are elements for the right of the title row in view mode
 *   (a filter button, say). In edit mode the body is dimmed and its presses go to the drag, so a
 *   renderer needn't turn its buttons off. Missing: `PlaceholderBody`.
 * - `title` (string), `subtitle` (string, optional): "Editing <title>" and a dim "· <subtitle>"
 *   in the edit bar, e.g. "Overview" and "Herdr core".
 * - `wide` (boolean, optional): whether the tab is wide (4 columns). Missing: the grid's own width
 *   from `on_size_change` against 1000 px. Pass main.js's `wide` so the Overview agrees with it.
 * - `id` (string, optional): the element ids' prefix, unique per dashboard shown. Default "dash".
 * - `hasSettings(widget)` (optional): whether it shows the gear (and ↵ opens settings).
 *   Default: every widget.
 * - `contentHeight(widget, { w, wide })` (optional): the pixels the widget's body needs to show all
 *   its rows, for a double-click on the resize corner. Null or missing: the double-click does
 *   nothing.
 * - `newId` (string, optional): a widget just added, which gets the purple ring.
 * - `framed` (boolean, optional): `renderWidget` draws the whole cell, its frame and title
 *   included (widgets.js does). The view then draws no title row or border of its own: in view
 *   mode the widget alone, in edit mode the widget dimmed with the chrome (grip, size badge, gear,
 *   ×) over its top right corner and the resize corner.
 * - `contentRows(widget, { w, wide })` (optional): the grid rows a widget needs to show all its
 *   rows, for the double-click on the resize corner; it wins over `contentHeight`.
 * - `onTitleClick(id, cx)` (optional, framed): a click on a widget's title in edit mode (a press
 *   that never moved), to rename it.
 * - `renaming` (string, optional) and `renameField(widget)`: the widget being renamed, and the
 *   field drawn over its title (presses on it don't start a drag, and the dashboard's keys leave
 *   it alone).
 * - `undoNote` (string, optional): "Added Milestone" or "Removed Milestone"; the bar shows it with
 *   "· Undo", which calls `onUndo(cx)`.
 * - Callbacks, each with the event's context last:
 *   `onChange(layout, cx)` after every move, resize or removal (the new wide layout);
 *   `onOpenSettings(id, cx)` (gear, or ↵);
 *   `onRemove(id, cx)` after × or ⌫ took it off the draft (`onChange` came first), for the undo
 *   note; `onAddWidget(cx)`; `onReset(cx)` once the bar's confirm says yes; `onCancel(cx)`;
 *   `onDone(layout, cx)` with the draft to save; `onUndo(cx)`.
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
   * Whether the grid has 4 columns.
   * @returns {boolean}
   */
  isWide() {
    return typeof this.props.wide === "boolean" ? this.props.wide : this.width >= WIDE_PX;
  }

  /**
   * The wide layout: the draft while editing, else the layout given.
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
    return this.isWide() ? this.wideLayout() : narrow(this.wideLayout());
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
    const columns = this.isWide() ? COLUMNS.wide : COLUMNS.narrow;
    return cellBox(widget, columnWidth(this.width / zoom(), columns));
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
   * Keeps a new wide draft and tells the caller, when it changed anything.
   * @param {object[]} next The new wide layout.
   * @param {object} cx The context.
   * @returns {boolean} Whether it changed.
   */
  commit(next, cx) {
    const changed = !sameCells(next, this.wideLayout());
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
      columns: this.isWide() ? COLUMNS.wide : COLUMNS.narrow,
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
    const z = zoom();
    drag.offset = { x: rawX / z, y: rawY / z };
    const colWidth = columnWidth(this.width / z, drag.columns);
    const widget = drag.from.find((one) => one.id === drag.id);
    if (!widget) return;
    if (drag.kind === "move") {
      const left = drag.box.left + drag.offset.x;
      const cell = cellAt(left, drag.box.top + drag.offset.y, colWidth, drag.columns, widget.w);
      if (first || cell.x !== drag.cell.x || cell.y !== drag.cell.y) {
        drag.cell = cell;
        drag.preview = move(drag.from, drag.id, cell.x, cell.y, drag.columns);
      }
    } else {
      const limits = limitsIn(limitsOf(widget), drag.columns);
      const asked = sizeAt(drag.box.width + drag.offset.x, drag.box.height + drag.offset.y, colWidth);
      const size = clampToLimits(asked, limits, drag.columns);
      const atLimit = size.w !== asked.w || size.h !== asked.h;
      if (atLimit && !drag.atLimit) this.flashBadge(drag.id, cx);
      drag.atLimit = atLimit;
      if (first || size.w !== drag.size.w || size.h !== drag.size.h) {
        drag.size = size;
        drag.preview = resize(drag.from, drag.id, size.w, size.h, drag.columns, limits);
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
    const wide = this.wideLayout();
    let next = drag.preview;
    if (drag.columns === COLUMNS.narrow) {
      const widget = drag.preview.find((one) => one.id === drag.id);
      next =
        drag.kind === "move"
          ? reorder(wide, drag.id, orderOf(drag.preview).indexOf(drag.id))
          : applyNarrowSize(wide, drag.id, drag.narrowW, widget, limitsOf(widget));
    }
    this.commit(next, cx);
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
    const rows = this.props.contentRows
      ? this.props.contentRows(widget, { w: widget.w, wide })
      : rowsForHeight(this.props.contentHeight?.(widget, { w: widget.w, wide }) + CHROME_H);
    if (!Number.isFinite(rows)) {
      cx.notify();
      return;
    }
    const limits = limitsOf(widget);
    const h = fitHeight(rows, limits);
    const layout = this.wideLayout();
    this.commit(
      wide
        ? resize(layout, widget.id, widget.w, h, COLUMNS.wide, limits)
        : applyNarrowSize(layout, widget.id, widget.w, { w: widget.w, h }, limits),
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
    this.commit(remove(this.wideLayout(), id, COLUMNS.wide), cx);
    if (wasFocused) {
      this.focused = null;
      if (after) this.focus(cx, after);
    }
    this.props.onRemove?.(id, cx);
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
    const layout = this.wideLayout();
    const limits = limitsOf(widget);
    if (this.isWide()) {
      this.commit(
        modifiers.shift ? keyGrow(layout, id, key, COLUMNS.wide, limits) : keyStep(layout, id, key, COLUMNS.wide),
        cx,
      );
    } else if (modifiers.shift) {
      const grown = keyGrow(shown, id, key, COLUMNS.narrow, limits).find((one) => one.id === id);
      this.commit(applyNarrowSize(layout, id, widget.w, grown, limits), cx);
    } else {
      // Narrow only reorders: ↑ and ← make it earlier, ↓ and → later.
      const at = orderOf(layout).indexOf(id);
      this.commit(reorder(layout, id, key === "up" || key === "left" ? at - 1 : at + 1), cx);
    }
  }

  /**
   * The edit bar, in the workspace row's place while editing: "Editing <title> · <subtitle>", the
   * undo note, then Add widget, Reset to default (which asks first), Cancel and Done. Narrow, it
   * takes two lines, says that only the order changes here, and Reset to default is "Reset". Null
   * in view mode.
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
      .text_size(12);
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
        .child(BarButton(t, `${id}-reset-keep`, "Keep editing", keep, "quiet"))
        .child(BarButton(t, `${id}-reset-yes`, "Reset to default", reset, "primary"));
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
            .gap(4)
            .items_center()
            .text_color(t.muted)
            .child(`${props.undoNote} ·`)
            .child(
              div()
                .id(`${id}-undo`)
                .px(3)
                .rounded(4)
                .text_color(t.accent)
                .font_medium()
                .cursor_pointer()
                .tab_index(0)
                .hover((style) => style.bg(t.hover))
                .focus((style) => style.bg(t.hover))
                .on_click((_event, cx) => {
                  cx.stop_propagation();
                  undo(cx);
                })
                .on_key_down(pressOnKey(undo))
                .child("Undo"),
            ),
        ),
      );
    const buttons = h_flex()
      .flex_none()
      .items_center()
      .gap(8)
      .child(
        BarButton(
          t,
          `${id}-add`,
          "+ Add widget",
          (cx) => this.props.onAddWidget?.(cx),
          "plain",
          "Add a widget to this dashboard",
        ),
      )
      .child(
        BarButton(
          t,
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
        BarButton(
          t,
          `${id}-cancel`,
          "Cancel",
          (cx) => this.props.onCancel?.(cx),
          "quiet",
          "Drop every change since Edit",
        ),
      )
      .child(
        BarButton(
          t,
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
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child("Widen the tab to arrange side by side"))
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
    const columns = wide ? COLUMNS.wide : COLUMNS.narrow;
    const colWidth = columnWidth(this.width / zoom(), columns);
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
      return root.children(shown.map((widget) => this.cell(t, id, widget, cellBox(widget, colWidth), { wide })));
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
            .map((widget) => this.cell(t, id, widget, cellBox(widget, colWidth), { wide, editing: true })),
        )
        .when(Boolean(landing), (el) => el.child(this.landing(t, cellBox(landing, colWidth))))
        .when(Boolean(liftedWidget), (el) => {
          const at = { ...drag.box, left: drag.box.left + drag.offset.x, top: drag.box.top + drag.offset.y };
          return el.child(this.cell(t, id, liftedWidget, at, { wide, editing: true, lifted: true }));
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
      .text_size(11)
      .text_color(t.accent)
      .child("drops here");
  }

  /**
   * One widget at its box: its title row (in edit mode with grip, size badge, gear and ×), its
   * body, and in edit mode the resize corner and the purple ring when it's focused, new, lifted
   * or being resized. In edit mode it is a Tab stop with the keyboard's handler.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {object} widget The widget, at its shown cells.
   * @param {{ left: number, top: number, width: number, height: number }} box Where it's drawn.
   * @param {{ wide: boolean, editing?: boolean, lifted?: boolean }} options
   * @returns {object} The widget, absolutely placed.
   */
  cell(t, id, widget, box, { wide, editing = false, lifted = false }) {
    if (this.props.framed) return this.framedCell(t, id, widget, box, { wide, editing, lifted });
    const props = this.props;
    const resizing = this.drag?.moved && this.drag.kind === "resize" && this.drag.id === widget.id;
    const lit = resizing || this.flash === widget.id;
    const ringed = editing && (lifted || resizing || this.focused === widget.id || props.newId === widget.id);
    const size = { w: widget.w, h: widget.h, wide, editing };
    const drawn = props.renderWidget ? props.renderWidget(widget, size) : PlaceholderBody(widget, size);
    const isPart = drawn && typeof drawn === "object" && "body" in drawn;
    const body = isPart ? drawn.body : drawn;
    const extras = isPart ? (drawn.extras ?? []) : [];
    const key = `${id}-w-${widget.id}`;
    const press = (kind) => (event, cx) => this.press(kind, widget, box, event, cx);
    const handle = this.handles.get(widget.id);
    const title = h_flex()
      .flex_none()
      .h(TITLE_H)
      .gap(6)
      .items_center()
      .min_w(0)
      .when(editing, (el) => el.child(div().flex_none().text_size(12).text_color(t.dim).child("⠿")))
      .child(
        div()
          .min_w(0)
          .flex_shrink_1()
          .truncate()
          .text_size(12)
          .font_semibold()
          .text_color(t.foreground)
          .child(widgetName(widget)),
      )
      .child(div().flex_1())
      .when(!editing, (el) => el.children(extras))
      .when(editing, (el) =>
        el
          .child(
            div()
              .flex_none()
              .px(5)
              .rounded(4)
              .text_size(10.5)
              .font_semibold()
              .bg(lit ? t.accent : t.hover)
              .text_color(lit ? (t.accent_foreground ?? t.background) : t.muted)
              .child(`${widget.w}×${widget.h}`),
          )
          .when(props.hasSettings?.(widget) !== false, (el) =>
            el.child(
              KeepPress(
                IconButton(`${key}-gear`, ICONS.settings, (cx) => this.props.onOpenSettings?.(widget.id, cx), {
                  tooltip: "Widget settings",
                }),
              ),
            ),
          )
          .child(
            KeepPress(
              IconButton(`${key}-remove`, ICONS.close, (cx) => this.removeWidget(widget.id, cx), {
                tooltip: "Remove from this dashboard",
              }),
            ),
          ),
      );
    const content = div()
      .relative()
      .flex_1()
      .min_h(0)
      .overflow_hidden()
      .when(!editing, (el) => el.child(body))
      // In edit mode the body is dimmed and inert: a press on it starts the drag and goes no
      // further, so its links and buttons don't react until Done.
      .when(editing, (el) =>
        el
          .child(div().size_full().opacity(0.5).child(body))
          .child(div().absolute().inset_0().on_mouse_down("left", press("move"))),
      );
    const frame = v_flex()
      .id(key)
      .absolute()
      .left(1)
      .top(1)
      .w(box.width)
      .h(box.height)
      .px(PAD_X)
      .py(PAD_Y)
      .gap(BODY_GAP)
      .overflow_hidden()
      .rounded(9)
      .border_1()
      .border_color(ringed ? t.accent : editing ? t.muted : t.border)
      .bg(t.background)
      .when(lifted, (el) => el.shadow_lg().cursor_grabbing())
      .when(editing && !lifted, (el) =>
        el
          .cursor_grab()
          .tab_index(0)
          .when(Boolean(handle), (el) => el.track_focus(handle))
          .focus((style) => style.border_color(t.accent))
          .on_key_down((event, cx) => this.key(event, cx, widget.id))
          .on_mouse_down("left", press("move")),
      )
      .child(title)
      .child(content)
      .when(editing && !lifted, (el) =>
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
            .cursor_nwse_resize()
            .tooltip("Drag to resize · double-click to fit its rows")
            .on_mouse_down("left", press("resize"))
            .child("◢"),
        ),
      );
    // The ring sits a pixel outside the border, so the content doesn't move when it shows; the
    // wrapper is always there, so the widget keeps its place in the tree (and its focus).
    return div()
      .absolute()
      .left(box.left - 1)
      .top(box.top - 1)
      .w(box.width + 2)
      .h(box.height + 2)
      .child(frame)
      .when(ringed, (el) => el.child(div().absolute().inset_0().rounded(10).border_1().border_color(t.accent)));
  }

  /**
   * One widget at its box when the renderer draws the whole cell (`framed`): in view mode the
   * widget alone; in edit mode the widget dimmed and inert, the chrome over its top right corner
   * (grip, size badge, gear, ×), its title as a rename target, the resize corner, and the purple
   * ring when it's focused, new, lifted or being resized. In edit mode it is a Tab stop with the
   * keyboard's handler.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {object} widget The widget, at its shown cells.
   * @param {{ left: number, top: number, width: number, height: number }} box Where it's drawn.
   * @param {{ wide: boolean, editing?: boolean, lifted?: boolean }} options
   * @returns {object} The widget, absolutely placed.
   */
  framedCell(t, id, widget, box, { wide, editing = false, lifted = false }) {
    const props = this.props;
    const size = { w: widget.w, h: widget.h, wide, editing };
    const drawn = props.renderWidget ? props.renderWidget(widget, size) : PlaceholderBody(widget, size);
    const body = drawn && typeof drawn === "object" && "body" in drawn ? drawn.body : drawn;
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
      .top(FRAMED_INSET)
      .right(FRAMED_INSET)
      .w(FRAME.chrome)
      .h(TITLE_H)
      .gap(4)
      .pl(6)
      .items_center()
      .justify_end()
      .rounded(6)
      .bg(t.background)
      .child(div().flex_none().text_size(12).text_color(t.dim).child("⠿"))
      .child(
        div()
          .flex_none()
          .px(5)
          .rounded(4)
          .text_size(10.5)
          .font_semibold()
          .bg(lit ? t.accent : t.hover)
          .text_color(lit ? (t.accent_foreground ?? t.background) : t.muted)
          .child(`${widget.w}×${widget.h}`),
      )
      .when(!lifted && props.hasSettings?.(widget) !== false, (el) =>
        el.child(
          KeepPress(
            IconButton(`${key}-gear`, ICONS.settings, (cx) => this.props.onOpenSettings?.(widget.id, cx), {
              tooltip: "Widget settings",
            }),
          ),
        ),
      )
      .when(!lifted, (el) =>
        el.child(
          KeepPress(
            IconButton(`${key}-remove`, ICONS.close, (cx) => this.removeWidget(widget.id, cx), {
              tooltip: "Remove from this dashboard",
            }),
          ),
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
            .h(FRAMED_INSET * 2 + TITLE_H)
            .tooltip("Drag to move · click to rename")
            .on_mouse_down("left", press("move", true)),
        ),
      )
      .child(chrome)
      .when(Boolean(renaming), (el) =>
        el.child(
          div()
            .absolute()
            .left(FRAMED_INSET - 4)
            .top(FRAMED_INSET - 3)
            .w(Math.max(80, box.width - CHROME_W - FRAMED_INSET))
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
