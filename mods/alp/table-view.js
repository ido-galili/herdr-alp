// The Table layout, drawn: a plain table of a view's rows (V5), like GitHub's table view without
// its extras. The toolbar shows the source's search (read only) and its count, Filter, Columns ▾
// (a checklist: tick to show, drag to reorder) and Save / Discard while the draft differs from
// the saved view. A click on a header sorts by it: up, down, then the source's order. A row works
// like a list widget's: a click opens it on GitHub, and on hover it shows Pin and Claude. Widths
// are fixed by kind and Title takes the rest; on a narrow tab columns drop from the right until
// Title has room. The footer counts the rows and opens the source on GitHub.
//
// The view keeps no saved state: every change goes to `onDraft`, and the caller keeps the draft,
// draws the unsaved dot and saves. See `TableView.render` for the props. The pure part (columns,
// sort, fitting, rows) is table-model.js.

import { div } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { settings, theme } from "herdr";
import { Avatar } from "./board-view.js";
import { filterById, savedFilterId } from "./filters.js";
import { ClaudeButton, checksChip, reReviewChip } from "./my-day.js";
import {
  CELL_PAD,
  COLUMNS,
  columnMenu,
  countWords,
  draftDiffers,
  effectiveTable,
  footerWords,
  moveColumn,
  nextSort,
  sortRows,
  tableRows,
  tableSourceOf,
  tableTotal,
  toggleColumn,
  visibleColumns,
} from "./table-model.js";
import { Chip, Note, ago, openUrl, pressOnKey, shortRepo, statusColor, typeColor, warningColor } from "./ui.js";

/** The layout's icon, as views.js `LAYOUTS` names it. */
export const TABLE_ICON = "mods/alp/view-table.svg";

/** A header's and a row's height, in pixels. */
const HEAD_H = 32;
const ROW_H = 34;

/** A Columns menu row's height, for working out where a dragged row lands. */
const MENU_ROW_H = 28;

/** How far a press moves before a Columns menu row lifts, in pixels (the same rule as widgets). */
const DRAG_SLOP = 4;

/** How wide the table must be for the search field to show the count beside the search, in pixels. */
const ROOMY_FIELD = 640;

/** A face's size in the Assignees column, and how many show. */
const FACE = 18;
const FACES = 3;

/** How long after the Columns menu closed on a press outside a press on its button is ignored. */
const REOPEN_PAUSE = 400;

/**
 * The window's zoom: event positions and `on_size_change` sizes come in window pixels, while an
 * element's sizes are written unzoomed.
 * @returns {number}
 */
const zoom = () => Number(settings().zoom) || 1;

/**
 * A button of the toolbar: plain (framed), quiet (no frame) or primary (Save).
 * @param {object} t The theme.
 * @param {string} id A unique element id.
 * @param {string} label The label.
 * @param {(cx: object) => void} press Called on a click, ↵ or Space.
 * @param {{ kind?: "plain" | "quiet" | "primary", tooltip?: string, lit?: boolean }} [options]
 *   `lit`: drawn in the accent, as while its menu is open.
 * @returns {object} The button.
 */
function Button(t, id, label, press, { kind = "plain", tooltip, lit = false } = {}) {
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
        .border_color(lit ? t.accent : t.border)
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
    .on_click((_event, cx) => {
      cx.stop_propagation();
      press(cx);
    })
    .on_key_down(pressOnKey(press))
    .child(label);
}

/**
 * A dim dash, for a cell with no value.
 * @param {object} t The theme.
 * @returns {object}
 */
const Dash = (t) => div().text_color(t.dim).child("—");

/**
 * A cell's text, cut to its width.
 * @param {string} text The text.
 * @param {string} color Its color.
 * @returns {object}
 */
const CellText = (text, color) => div().min_w(0).truncate().text_color(color).child(text);

/**
 * A priority as a small chip: the most urgent level red, the next orange, the rest plain, as the
 * design's P0 and P1.
 * @param {object} t The theme.
 * @param {object} row The row (`priority`, `priorityRank`).
 * @returns {object}
 */
function PriorityChip(t, row) {
  const rank = row.priorityRank ?? -1;
  const color = rank === 0 ? t.blocked : rank === 1 ? warningColor(t) : t.foreground;
  const fill = rank === 0 || rank === 1 ? `${color}26` : t.hover;
  return h_flex()
    .flex_none()
    .min_w(0)
    .h(18)
    .px(6)
    .items_center()
    .rounded(4)
    .bg(fill)
    .text_size(11)
    .text_color(color)
    .child(div().truncate().child(row.priority));
}

/**
 * A label as a pill.
 * @param {object} t The theme.
 * @param {string} label The label.
 * @returns {object}
 */
const LabelPill = (t, label) =>
  h_flex()
    .flex_none()
    .h(17)
    .px(6)
    .items_center()
    .rounded_full()
    .border_1()
    .border_color(t.border)
    .text_size(10.5)
    .text_color(t.muted)
    .child(label);

/**
 * The plain Table layout. One instance per table shown, kept across renders: it holds the
 * table's measured width, the Columns menu and its drag, and the row under the pointer.
 */
export class TableView {
  /** A table with nothing drawn yet. */
  constructor() {
    // The props of the last render, which the event handlers read.
    this.props = {};
    // The table's width in window pixels, from on_size_change (0 until measured).
    this.measured = 0;
    // The Columns menu: open, when it last closed on a press outside, and the row being dragged
    // `{ id, start, index, to, moved }`.
    this.menuOpen = false;
    this.menuClosedAt = 0;
    this.drag = null;
    // The key of the row under the pointer, which shows its Pin and Claude buttons.
    this.hovered = null;
  }

  /**
   * The table as it stands: the view with the draft over it.
   * @returns {{ source: object | undefined, columns: string[], sort: object | null }}
   */
  current() {
    return effectiveTable(this.props.view, this.props.draft, this.props.config);
  }

  /**
   * Hands a change to the caller as the new draft: the whole table as it would stand, or null
   * once it is the saved view again.
   * @param {{ source?: object, columns?: string[], sort?: object | null }} change What changes.
   * @param {object} cx The context.
   * @returns {void}
   */
  change(change, cx) {
    const next = { ...this.current(), ...change };
    this.props.onDraft?.(draftDiffers(this.props.view, next, this.props.config) ? next : null, cx);
    cx.notify();
  }

  /**
   * Opens or closes the Columns menu from its button. A press that just closed it (outside the
   * menu, on the button) doesn't open it again.
   * @param {object} cx The context.
   * @returns {void}
   */
  toggleMenu(cx) {
    if (!this.menuOpen && Date.now() - this.menuClosedAt < REOPEN_PAUSE) return;
    this.menuOpen = !this.menuOpen;
    this.drag = null;
    cx.notify();
  }

  /**
   * Closes the Columns menu, as a press outside it does.
   * @param {object} cx The context.
   * @returns {void}
   */
  closeMenu(cx) {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this.menuClosedAt = Date.now();
    this.drag = null;
    cx.notify();
  }

  /**
   * A press on a Columns menu row: it may become a drag (a shown column other than Title), or a
   * tick on release.
   * @param {{ id: string, shown: boolean, fixed: boolean }} row The row.
   * @param {number} index Its index among the shown columns, or -1.
   * @param {object} event The mouse-down event.
   * @param {object} cx The context.
   * @returns {void}
   */
  pressColumn(row, index, event, cx) {
    cx.stop_propagation();
    if (row.fixed) return;
    this.drag = { id: row.id, start: event.position, index, to: index, moved: false, shown: row.shown };
    cx.notify();
  }

  /**
   * Follows the pointer while a Columns menu row is pressed: past 4 px it lifts, and the purple
   * line shows where it will go among the shown columns.
   * @param {object} event A window mouse-move event.
   * @param {object} cx The context.
   * @returns {void}
   */
  followColumn(event, cx) {
    const drag = this.drag;
    if (!drag || !drag.shown) return;
    const dy = event.position.y - drag.start.y;
    if (!drag.moved && Math.abs(dy) < DRAG_SLOP) return;
    drag.moved = true;
    const count = this.current().columns.length;
    const to = Math.max(1, Math.min(count - 1, drag.index + Math.round(dy / zoom() / MENU_ROW_H)));
    if (to !== drag.to) {
      drag.to = to;
      cx.notify();
    }
  }

  /**
   * Ends a press on a Columns menu row: a drag moves the column, a press that never moved ticks
   * or unticks it.
   * @param {object} cx The context.
   * @returns {void}
   */
  dropColumn(cx) {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    const { columns } = this.current();
    if (drag.moved) {
      if (drag.to !== drag.index) this.change({ columns: moveColumn(columns, drag.id, drag.to) }, cx);
      else cx.notify();
      return;
    }
    this.change({ columns: toggleColumn(columns, drag.id) }, cx);
  }

  /**
   * The table's width for fitting its columns, in unzoomed pixels: measured, else the `width` prop.
   * @returns {number}
   */
  widthPx() {
    if (this.measured > 0) return this.measured / zoom();
    return Number(this.props.width) || 0;
  }

  /**
   * Draws the table.
   * @param {{
   *   id?: string,
   *   t?: object,
   *   view: { id?: string, source?: object, columns?: string[], sort?: object | null },
   *   draft?: { source?: object, columns?: string[], sort?: object | null } | null,
   *   result?: { data?: any, error?: string } | null,
   *   missing?: { missing: string, message: string } | null,
   *   unsaved?: boolean,
   *   config?: object,
   *   wide?: boolean,
   *   width?: number,
   *   ctx?: object,
   *   onDraft(draft: object | null, cx: object): void,
   *   onSave(cx: object): void,
   *   onDiscard(cx: object): void,
   *   onOpenFilter(cx: object): void,
   * }} props
   *   - `id`: the element ids' prefix, unique per copy of the mod and per table shown ("table").
   *   - `t`: the theme (`theme()` by default).
   *   - `view`: the saved view; `draft`: its unsaved changes (`{ source, columns, sort }`, as
   *     `onDraft` last gave), or null.
   *   - `result`: the loader's result for the table's spec (`resolveSource(tableWidget(view…))`):
   *     `{ data }`, `{ error }` or both; null or undefined while it loads. `missing`: what
   *     `resolveSource` answered instead of a spec, when it can't be fetched.
   *   - `unsaved`: whether Save and Discard show; by default whether the draft differs from the view.
   *   - `config`: the settings, for the order priorities and statuses sort in, and the saved
   *     filters a view on one reads its rows' kind and search from.
   *   - `wide`: whether the tab is wide (taken for the contract; which columns fit is worked out
   *     from the width). `width`: the tab's width in pixels, used until the table has measured its own.
   *   - `ctx`: the widgets' context (widgets.js `WidgetContext`): `pinButton`, `launch`, `prompt`,
   *     `openSettings`, `avatarPath`, `now`.
   *   - `onDraft(draft, cx)`: a column ticked, moved or a sort clicked: the whole table as it now
   *     stands, or null when that is the saved view again. `onSave`, `onDiscard`: the toolbar's
   *     buttons. `onOpenFilter`: Filter (the caller opens the filter dialog on the source, or
   *     the filter editor on a saved filter).
   * @returns {object} The table.
   */
  render(props) {
    this.props = props;
    const t = props.t ?? theme();
    const id = props.id ?? "table";
    const table = this.current();
    const data = props.result?.data;
    const rows = data ? tableRows(data, table.source, props.config) : [];
    const sorted = sortRows(rows, table.sort);
    const unsaved = props.unsaved ?? draftDiffers(props.view, props.draft, props.config);
    const shown = visibleColumns(table.columns, this.widthPx());
    const body = v_flex()
      .id(`${id}-body`)
      .w_full()
      .min_w(0)
      .on_size_change((size, cx) => {
        if (Math.abs(size.width - this.measured) > 1) {
          this.measured = size.width;
          cx.notify();
        }
      });
    let content;
    if (props.missing?.missing) content = Note(props.missing.message, warningColor(t));
    else if (!data && props.result?.error) content = Note(`GitHub: ${props.result.error}`, t.blocked);
    else if (!data) content = Note("Loading from GitHub…");
    else {
      content = v_flex()
        .w_full()
        .min_w(0)
        .when(Boolean(props.result?.error), (el) => el.child(Note(`GitHub: ${props.result.error}`, t.blocked).pb(6)))
        .child(this.header(t, id, shown, table.sort))
        .children(sorted.map((row) => this.row(t, id, row, shown)))
        .when(!sorted.length, (el) => el.child(div().py(10).child(Note("Nothing matches."))));
    }
    return v_flex()
      .id(`${id}-table`)
      .w_full()
      .min_w(0)
      .gap(10)
      .child(this.toolbar(t, id, table, data ? countWords(rows, tableTotal(data)) : null, unsaved))
      .child(body.child(content))
      .when(Boolean(data), (el) => el.child(this.footer(t, id, rows, data)));
  }

  /**
   * The toolbar: the source's search in a read-only field with its count (a saved filter's
   * name before its search), Filter, Columns ▾, and Discard and Save while there are unsaved
   * changes.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {{ source: object | undefined, columns: string[] }} table The table as it stands.
   * @param {string | null} count The rows counted ("23 issues"), or null before they load.
   * @param {boolean} unsaved Whether Save and Discard show.
   * @returns {object}
   */
  toolbar(t, id, table, count, unsaved) {
    const savedId = savedFilterId(table.source);
    const saved = savedId ? filterById(this.props.config?.filters, savedId) : null;
    const source = tableSourceOf(table.source, this.props.config) ?? {};
    const board = source.kind === "board";
    const text = board ? source.filter || "" : source.query || "";
    const tooltip = saved
      ? `The saved filter "${saved.name}" this table's rows come from`
      : board
        ? "The board filter this table's rows come from"
        : "The search this table's rows come from";
    const field = h_flex()
      .id(`${id}-search`)
      .flex_1()
      .min_w(0)
      .h(28)
      .px(10)
      .gap(8)
      .items_center()
      .rounded(7)
      .border_1()
      .border_color(t.border)
      .text_size(11.5)
      .tooltip(tooltip)
      .when(Boolean(saved), (el) =>
        el.child(div().flex_none().max_w(200).truncate().font_medium().text_color(t.muted).child(saved.name)),
      )
      .when(board && Boolean(source.workspace), (el) =>
        el.child(div().flex_none().text_color(t.dim).child(`${source.workspace} board`)),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_color(text ? t.foreground : t.dim)
          .child(text || (board ? "Every item" : source.missing ? "Its filter was removed" : "No search")),
      )
      // A narrow field keeps its room for the search: the footer counts the rows too.
      .when(Boolean(count) && this.widthPx() >= ROOMY_FIELD, (el) =>
        el.child(div().flex_none().text_color(t.dim).child(count)),
      );
    return h_flex()
      .id(`${id}-toolbar`)
      .w_full()
      .min_w(0)
      .gap(8)
      .items_center()
      .child(field)
      .child(
        Button(t, `${id}-filter`, "Filter", (cx) => this.props.onOpenFilter?.(cx), {
          tooltip: saved
            ? "Edit the saved filter: every widget and view on it changes"
            : board
              ? "Change the board filter"
              : "Change the search",
        }),
      )
      .child(this.columnsButton(t, id, table))
      .when(unsaved, (el) =>
        el
          .child(
            Button(t, `${id}-discard`, "Discard", (cx) => this.props.onDiscard?.(cx), {
              kind: "quiet",
              tooltip: "Put back the saved columns, sort and filter",
            }),
          )
          .child(
            Button(t, `${id}-save`, "Save", (cx) => this.props.onSave?.(cx), {
              kind: "primary",
              tooltip: "Save the columns, sort and filter to this view",
            }),
          ),
      );
  }

  /**
   * Columns ▾, and its menu while open.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {{ source: object | undefined, columns: string[] }} table The table as it stands.
   * @returns {object}
   */
  columnsButton(t, id, table) {
    const trigger = Button(t, `${id}-columns`, "Columns ▾", (cx) => this.toggleMenu(cx), {
      lit: this.menuOpen,
      tooltip: this.menuOpen ? undefined : "Choose the columns and their order",
    });
    return Popup.new(`${id}-columns-popup`, trigger)
      .anchor("top_right")
      .when(this.menuOpen, (el) => el.content(this.columnsMenu(t, id, table)));
  }

  /**
   * The Columns menu: a checklist of the columns, the shown ones first in their order (drag to
   * reorder, Title always first), then the others; for a search, the board-only columns, off.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {{ source: object | undefined, columns: string[] }} table The table as it stands.
   * @returns {object}
   */
  columnsMenu(t, id, table) {
    const { rows, boardOnly } = columnMenu(table.columns, table.source, this.props.config);
    const drag = this.drag?.moved ? this.drag : null;
    /** A section heading of the menu. */
    const heading = (text) => div().px(9).pt(6).pb(3).text_size(10.5).font_semibold().text_color(t.dim).child(text);
    /** The purple line where a dragged column will go. */
    const line = () => div().h(2).mx(4).rounded(1).bg(t.accent);
    const items = [];
    rows.forEach((row, index) => {
      const shownIndex = row.shown ? index : -1;
      // The line goes before the row the dragged one will take the place of, or after the last.
      if (drag && drag.to !== drag.index && drag.to < drag.index && index === drag.to) items.push(line());
      items.push(this.menuRow(t, id, row, shownIndex, drag?.id === row.id));
      if (drag && drag.to !== drag.index && drag.to > drag.index && index === drag.to) items.push(line());
    });
    return v_flex()
      .id(`${id}-columns-menu`)
      .mt(4)
      .w(220)
      .p(6)
      .rounded(10)
      .border_1()
      .border_color(t.border)
      .bg(t.popover ?? t.background)
      .shadow_lg()
      .on_mouse_down_out((_event, cx) => this.closeMenu(cx))
      .on_key_down((event, cx) => {
        if (event.key !== "escape") return;
        cx.stop_propagation();
        this.closeMenu(cx);
      })
      .when(Boolean(this.drag), (el) =>
        el
          .on_window_mouse_move((event, cx) => this.followColumn(event, cx))
          .on_window_mouse_up("left", (_event, cx) => this.dropColumn(cx)),
      )
      .when(Boolean(drag), (el) => el.cursor_grabbing())
      .child(heading("SHOW · DRAG TO REORDER"))
      .children(items)
      .when(boardOnly.length > 0, (el) =>
        el
          .child(div().h(1).mx(2).my(5).bg(t.border))
          .child(heading("FROM A BOARD ONLY"))
          .child(
            h_flex()
              .id(`${id}-col-board-only`)
              .h(MENU_ROW_H)
              .px(9)
              .gap(9)
              .items_center()
              .text_size(12)
              .text_color(t.dim)
              .tooltip("Only a table whose rows come from a board has these")
              .child(this.tick(t, false, true))
              .child(boardOnly.map((each) => each.label).join(" · ")),
          ),
      );
  }

  /**
   * A checkbox, ticked or not.
   * @param {object} t The theme.
   * @param {boolean} on Whether it is ticked.
   * @param {boolean} [off] Drawn faded, for a row that can't be ticked.
   * @returns {object}
   */
  tick(t, on, off = false) {
    return div()
      .flex_none()
      .size(13)
      .rounded(3)
      .border_1()
      .border_color(on ? t.accent : t.dim)
      .when(on, (el) => el.bg(t.accent))
      .when(off, (el) => el.opacity(0.4))
      .flex()
      .items_center()
      .justify_center()
      .text_size(10)
      .text_color(t.accent_foreground ?? t.background)
      .child(on ? "✓" : "");
  }

  /**
   * One row of the Columns menu: its tick and name ("always" by Title). A press ticks it on
   * release; a shown column's press that moves drags it.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {{ id: string, label: string, shown: boolean, fixed: boolean }} row The row.
   * @param {number} shownIndex Its index among the shown columns, or -1.
   * @param {boolean} lifted Whether it is being dragged.
   * @returns {object}
   */
  menuRow(t, id, row, shownIndex, lifted) {
    /** Ticks or unticks the column, from the keyboard. */
    const toggle = (cx) => this.change({ columns: toggleColumn(this.current().columns, row.id) }, cx);
    return h_flex()
      .id(`${id}-col-${row.id}`)
      .h(MENU_ROW_H)
      .px(9)
      .gap(9)
      .items_center()
      .rounded(6)
      .text_size(12)
      .text_color(row.shown ? t.foreground : t.muted)
      .when(lifted, (el) => el.bg(t.hover))
      .when(!row.fixed, (el) =>
        el
          .cursor_pointer()
          .tab_index(0)
          .hover((style) => style.bg(t.hover))
          .focus((style) => style.bg(t.hover))
          .on_key_down(pressOnKey(toggle))
          .on_mouse_down("left", (event, cx) => this.pressColumn(row, shownIndex, event, cx)),
      )
      .child(this.tick(t, row.shown))
      .child(div().flex_1().min_w(0).truncate().child(row.label))
      .when(row.fixed, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("always")))
      .when(row.shown && !row.fixed, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("⋮⋮")));
  }

  /**
   * A column's cell box: its fixed width, or for Title the rest.
   * @param {string} column The column id.
   * @returns {object}
   */
  cellBox(column) {
    const width = COLUMNS[column]?.width;
    const box = h_flex().h_full().px(CELL_PAD).gap(4).items_center().overflow_hidden();
    return typeof width === "number" ? box.flex_none().w(width) : box.flex_1().min_w(0);
  }

  /**
   * The header: each column's name, a click sorting by it (up, down, then the source's order),
   * the arrow on the sorted one.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {string[]} columns The columns shown.
   * @param {{ by: string, dir: string } | null} sort The sort.
   * @returns {object}
   */
  header(t, id, columns, sort) {
    return h_flex()
      .id(`${id}-head`)
      .w_full()
      .min_w(0)
      .h(HEAD_H)
      .border_b_1()
      .border_color(t.border)
      .children(
        columns.map((column) => {
          const on = sort?.by === column;
          const next = nextSort(sort, column);
          const label = COLUMNS[column].label;
          const tooltip = !next
            ? "Back to the source's order"
            : next.dir === "asc"
              ? `Sort by ${label}, up`
              : `Sort by ${label}, down`;
          /** Sorts by the column, the next way round. */
          const press = (cx) => this.change({ sort: next }, cx);
          return this.cellBox(column)
            .id(`${id}-head-${column}`)
            .rounded(5)
            .text_size(11.5)
            .font_semibold()
            .text_color(on ? t.foreground : t.muted)
            .cursor_pointer()
            .tab_index(0)
            .hover((style) => style.bg(t.hover))
            .focus((style) => style.bg(t.hover))
            .tooltip(tooltip)
            .on_click((_event, cx) => {
              cx.stop_propagation();
              press(cx);
            })
            .on_key_down(pressOnKey(press))
            .child(div().min_w(0).truncate().child(label))
            .when(on, (el) =>
              el.child(
                div()
                  .flex_none()
                  .text_color(t.accent)
                  .child(sort.dir === "desc" ? "▼" : "▲"),
              ),
            );
        }),
      );
  }

  /**
   * A row's Pin and Claude buttons, as a list widget's rows have them: none for a draft (no number).
   * @param {string} id The ids' prefix.
   * @param {object} row The row.
   * @returns {object[]}
   */
  buttons(id, row) {
    const ctx = this.props.ctx ?? {};
    if (row.number == null || !row.repo) return [];
    const item = { kind: row.kind, repo: row.repo, number: row.number, title: row.title, url: row.url };
    if (row.status) item.status = row.status;
    if (row.reviewDecision) item.reviewDecision = row.reviewDecision;
    const pin = ctx.pinButton?.(id)?.(item) ?? null;
    const claude = ctx.prompt
      ? ClaudeButton(id, item, {
          launch: (each, options) => ctx.launch?.(each, options),
          prompt: (kind) => ctx.prompt?.(kind) ?? "",
          openSettings: (cx) => ctx.openSettings?.(cx, { page: "agents", tab: "claude" }),
        })
      : null;
    return [pin, claude].filter(Boolean);
  }

  /**
   * The Title cell: the number, the title (dim for a draft PR or a closed item), a Draft chip,
   * Re-review and failing checks as the PR list shows them, and on hover the Pin and Claude
   * buttons at its end (the title gives them room).
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {object} row The row.
   * @param {boolean} hovered Whether the pointer is on the row.
   * @returns {object}
   */
  titleCell(t, id, row, hovered) {
    const quiet = row.isDraft || row.state === "CLOSED" || row.state === "MERGED";
    const failing = row.kind === "pr" && (row.checks === "FAILURE" || row.checks === "ERROR");
    const buttons = hovered ? this.buttons(id, row) : [];
    const reReview = row.kind === "pr" ? reReviewChip(row, this.props.ctx?.now ?? Date.now(), id) : null;
    return this.cellBox("title")
      .gap(6)
      .when(row.number != null, (el) =>
        el.child(
          div()
            .flex_none()
            .text_color(t.dim)
            .child(`${row.kind === "pr" ? "PR " : ""}#${row.number}`),
        ),
      )
      .child(CellText(row.title, quiet ? t.dim : t.foreground))
      .when(row.isDraft, (el) => el.child(Chip("Draft", { color: t.dim })))
      .when(reReview != null, (el) => el.child(reReview))
      .when(failing, (el) => el.child(checksChip(t, row, id)))
      .when(buttons.length > 0, (el) => el.child(div().flex_1()).child(h_flex().flex_none().gap(2).children(buttons)));
  }

  /**
   * A column's cell for a row.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {string} column The column id.
   * @param {object} row The row.
   * @returns {object}
   */
  cell(t, id, column, row) {
    const box = this.cellBox(column);
    const ctx = this.props.ctx ?? {};
    const now = ctx.now ?? Date.now();
    /** A time as an age ("3h"), or a dash for none. */
    const time = (at) => (at ? CellText(ago(Math.max(0, now - at)), t.muted) : Dash(t));
    switch (column) {
      case "repo":
        return row.repo
          ? box
              .id(`${id}-${row.key}-repo`)
              .tooltip(row.repo)
              .child(CellText(shortRepo(row.repo), t.muted))
          : box.child(Dash(t));
      case "status":
        return row.status
          ? box
              .gap(6)
              .child(div().flex_none().size(7).rounded_full().bg(statusColor(t, row.status)))
              .child(CellText(row.status, t.muted))
          : box.child(Dash(t));
      case "iteration":
        return box.child(row.iteration ? CellText(row.iteration, t.muted) : Dash(t));
      case "priority":
        return box.child(row.priority ? PriorityChip(t, row) : Dash(t));
      case "assignees": {
        if (!row.assignees.length) return box.child(Dash(t));
        const faces = row.assignees
          .slice(0, FACES)
          .map((login, index) =>
            Avatar(t, { login }, `${id}-${row.key}-face-${index}`, ctx.avatarPath ?? (() => null), FACE).when(
              index > 0,
              (el) => el.ml(-4),
            ),
          );
        const more = row.assignees.length - FACES;
        return box
          .gap(0)
          .children(faces)
          .when(more > 0, (el) => el.child(div().pl(4).text_size(11).text_color(t.dim).child(`+${more}`)));
      }
      case "labels":
        return row.labels.length
          ? box
              .id(`${id}-${row.key}-labels`)
              .tooltip(row.labels.join(", "))
              .children(row.labels.map((label) => LabelPill(t, label)))
          : box;
      case "milestone":
        return box.child(row.milestone ? CellText(row.milestone, t.muted) : Dash(t));
      case "type":
        return box.child(row.type ? Chip(row.type, { color: typeColor(t, row.type) }) : Dash(t));
      case "author":
        return box.child(row.author ? CellText(row.author, t.muted) : Dash(t));
      case "created":
        return box.child(time(row.createdAt));
      case "updated":
        return box.child(time(row.updatedAt));
      case "comments":
        return box.child(
          row.comments != null ? CellText(String(row.comments), row.comments ? t.muted : t.dim) : Dash(t),
        );
      default:
        return box;
    }
  }

  /**
   * One row: its cells, the hover fill and buttons, and a click opening it on GitHub.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {object} row The row.
   * @param {string[]} columns The columns shown.
   * @returns {object}
   */
  row(t, id, row, columns) {
    const hovered = this.hovered === row.key;
    return h_flex()
      .id(`${id}-row-${row.key}`)
      .w_full()
      .min_w(0)
      .h(ROW_H)
      .flex_none()
      .border_b_1()
      .border_color(`${t.border}80`)
      .text_size(12)
      .when(hovered, (el) => el.bg(t.hover))
      .on_hover((over, cx) => {
        if (over) this.hovered = row.key;
        else if (this.hovered === row.key) this.hovered = null;
        cx.notify();
      })
      .when(Boolean(row.url), (el) => el.cursor_pointer().on_click(() => openUrl(row.url)))
      .children(
        columns.map((column) =>
          column === "title" ? this.titleCell(t, id, row, hovered) : this.cell(t, id, column, row),
        ),
      );
  }

  /**
   * The footer: how many rows ("23 issues", "Showing 100 of 240") and Open on GitHub.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {object[]} rows The rows shown.
   * @param {any} data The loaded data.
   * @returns {object}
   */
  footer(t, id, rows, data) {
    const url = data?.url ?? null;
    return h_flex()
      .id(`${id}-footer`)
      .gap(5)
      .items_center()
      .text_size(11.5)
      .text_color(t.dim)
      .child(footerWords(rows, tableTotal(data)))
      .when(Boolean(url), (el) =>
        el.child("·").child(
          div()
            .id(`${id}-open-github`)
            .text_color(t.accent)
            .cursor_pointer()
            .hover((style) => style.underline())
            .on_click((_event, cx) => {
              cx.stop_propagation();
              openUrl(url);
            })
            .child("Open on GitHub"),
        ),
      );
  }
}
