// The New view panel and View settings (DashViews, task 17.4): a card with a view's Name; its
// Layout, four cards (Dashboard, Board, Table, Herds), in New view only; Start from (Blank, or a
// copy of a view of the same layout), in New view only; then the layout's own fields:
//   Dashboard  a workspace switch (a layout per workspace, like the Overview) or one layout
//   Board      which workspace's board (or the shown one), and its filter: one of the saved board
//              filters (Settings › GitHub › Filters), the workspace's own, or one of its own
//   Table      its rows from a saved filter (PRs, issues or a board's items), or a GitHub search
//              or a workspace's board of its own
//   Herds      Map or Cards, and all spaces or the ones picked
// and Create view (or Save) and Cancel. It edits a draft; nothing is handed over until Create or
// Save, and only through the callbacks (view-bar-model.js works out the draft).
//
// Mounting it (main.js does): make a `ViewPanel` when New view or View settings… is pressed and
// keep it until Create, Save or Cancel, then call `release(cx)`. Draw `render(props)` where it
// should sit (over the view, centred, is how the design shows it): it is as wide as it is given,
// up to 720 px. Filter… calls `onOpenFilter(start, cx)` with what the filter dialog should edit
// (`filterStart`); hand what the dialog saved back through `takeFilter(filter)`. The Filter field's
// picker lists the saved filters the layout can use, and + New filter… edits one in place: on
// Create or Save, "Save as filter" hands the new stored list to `onSaveFilters(stored, cx)` to be
// written, and the view points at it; "Use only here" keeps the search on the view. "Edit filter"
// beside the picker calls `onEditFilter(id, cx)`: open filter-editor.js's `FilterEditor` (it
// writes the filter, for every widget and view on it), and hand what it saved back through
// `takeFilters`, and the filter a Duplicate and edit made through `pickFilter`.
//
// Text fields: Herdr makes a text field's state only in an event handler, never in `render`. The
// panel makes its fields in the constructor when that runs in a handler (a click on New view),
// else at its first layout (`on_size_change`), showing a frame for one frame. Give `id` a prefix
// unique to the copy of the mod.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, Popup } from "gpui-base";
import { spaces as herdrSpaces, theme } from "herdr";
import { filterFromSource, newFilterId, saveFilter } from "./filters.js";
import { pickerGroups, savedFilterId, sourceLabel } from "./filter-picker.js";
import { ICONS, IconButton, Toggle, pressOnKey, warningColor } from "./ui.js";
import { FilterMenu, FilterTrigger, SaveChoice } from "./widget-panels.js";
import {
  LAYOUT_INFO,
  LAYOUT_ORDER,
  boardWorkspaces,
  copyChoices,
  draftProblem,
  draftView,
  filterStart,
  newDraft,
  settingsDraft,
  startFrom,
  tableSource,
  uniqueName,
  withFilter,
  withLayout,
  withRowsFrom,
} from "./view-bar-model.js";

/** How wide the panel grows. */
const PANEL_MAX_W = 720;

/** The text fields, and the placeholder each shows. */
const FIELD_KEYS = ["name", "boardQuery", "tableQuery", "tableFilter", "find", "filterName"];
const PLACEHOLDERS = {
  name: "Name the view",
  boardQuery: "The workspace's own filter",
  tableQuery: "is:issue is:open",
  tableFilter: "Every item on the board",
  find: "Find a filter",
  filterName: "Name it, such as Support table",
};

/**
 * A small button: plain (a frame), quiet (none) or primary (the accent), as the widget panels
 * draw theirs.
 * @param {object} t The theme.
 * @param {string} id A unique element id.
 * @param {string} label The label.
 * @param {(cx: object) => void} press Called on a click, ↵ or Space.
 * @param {{ kind?: "plain" | "quiet" | "primary", tooltip?: string, disabled?: boolean }} [options]
 * @returns {object} The button.
 */
function Button(t, id, label, press, { kind = "plain", tooltip, disabled = false } = {}) {
  const run = (cx) => {
    cx.stop_propagation();
    if (!disabled) press(cx);
  };
  return h_flex()
    .id(id)
    .flex_none()
    .h(26)
    .px(kind === "quiet" ? 8 : 11)
    .gap(5)
    .items_center()
    .rounded(7)
    .text_size(12)
    .font_medium()
    .tab_index(0)
    .when(!disabled, (el) => el.cursor_pointer())
    .when(disabled, (el) => el.opacity(0.5))
    .when(kind === "primary", (el) =>
      el
        .font_semibold()
        .bg(t.accent)
        .text_color(t.accent_foreground ?? t.background)
        .when(!disabled, (on) => on.hover((style) => style.opacity(0.85)).focus((style) => style.opacity(0.85))),
    )
    .when(kind === "plain", (el) =>
      el
        .border_1()
        .border_color(t.border)
        .bg(t.background)
        .text_color(t.foreground)
        .hover((style) => style.bg(t.hover))
        .focus((style) => style.border_color(t.accent)),
    )
    .when(kind === "quiet", (el) =>
      el
        .text_color(t.muted)
        .hover((style) => style.bg(t.hover).text_color(t.foreground))
        .focus((style) => style.bg(t.hover)),
    )
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .on_click((_event, cx) => run(cx))
    .on_key_down(pressOnKey(run))
    .child(label);
}

/**
 * A labelled part of the form: the label, the control, and a hint under it.
 * @param {object} t The theme.
 * @param {string} label The label.
 * @param {object} control The control.
 * @param {{ hint?: string | null, hintColor?: string }} [options]
 * @returns {object} The field.
 */
function Field(t, label, control, { hint, hintColor } = {}) {
  return v_flex()
    .w_full()
    .min_w(0)
    .gap(5)
    .child(div().text_size(11.5).font_medium().text_color(t.muted).child(label))
    .child(control)
    .when(Boolean(hint), (el) =>
      el.child(
        div()
          .text_size(11)
          .text_color(hintColor ?? t.dim)
          .child(hint),
      ),
    );
}

/**
 * A row of pills, one picked, wrapping when it must.
 * @param {object} t The theme.
 * @param {string} id A unique element id prefix.
 * @param {{ value: any, label: string, tooltip?: string }[]} options The pills.
 * @param {any} current The picked value.
 * @param {(value: any, cx: object) => void} onPick Called with the pill's value.
 * @returns {object} The row.
 */
function Pills(t, id, options, current, onPick) {
  return h_flex()
    .flex_wrap()
    .gap(4)
    .children(
      options.map((option, index) => {
        const on = option.value === current;
        return h_flex()
          .id(`${id}-${index}`)
          .flex_none()
          .h(24)
          .px(9)
          .items_center()
          .rounded(6)
          .border_1()
          .border_color(on ? t.accent : t.border)
          .bg(on ? t.selected : t.background)
          .text_size(11.5)
          .text_color(on ? t.foreground : t.dim)
          .cursor_pointer()
          .hover((style) => style.text_color(t.foreground))
          .tab_index(0)
          .on_key_down(pressOnKey((cx) => onPick(option.value, cx)))
          .when(Boolean(option.tooltip), (el) => el.tooltip(option.tooltip))
          .on_click((_event, cx) => {
            cx.stop_propagation();
            onPick(option.value, cx);
          })
          .child(option.label);
      }),
    );
}

/**
 * One part of a segmented control: as wide as its share, the picked one raised.
 * @param {object} t The theme.
 * @param {string} id A unique element id.
 * @param {string} label The label.
 * @param {boolean} on Whether it is picked.
 * @param {(cx: object) => void} press Called on a click, ↵ or Space.
 * @param {{ tooltip?: string | null, dim?: boolean }} [options] `dim` draws it as unavailable.
 * @returns {object} The segment.
 */
function Segment(t, id, label, on, press, { tooltip, dim = false } = {}) {
  return h_flex()
    .id(id)
    .flex_1()
    .min_w(0)
    .h(26)
    .px(10)
    .items_center()
    .justify_center()
    .rounded(6)
    .text_size(11.5)
    .bg(on ? t.selected : t.canvas)
    .text_color(on ? t.foreground : dim ? t.dim : t.muted)
    .when(on, (el) => el.font_medium())
    .cursor_pointer()
    .hover((style) => style.text_color(t.foreground))
    .focus((style) => style.text_color(t.foreground))
    .tab_index(0)
    .on_key_down(pressOnKey(press))
    .on_click((_event, cx) => {
      cx.stop_propagation();
      press(cx);
    })
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .child(div().min_w(0).truncate().child(label));
}

/**
 * A segmented control's frame around its segments, full width.
 * @param {object} t The theme.
 * @param {object[]} segments The segments.
 * @returns {object} The control.
 */
const Segments = (t, segments) =>
  h_flex().w_full().gap(2).p(2).rounded(8).border_1().border_color(t.border).bg(t.canvas).children(segments);

/**
 * A segmented control: one of a few options, side by side.
 * @param {object} t The theme.
 * @param {string} id A unique element id prefix.
 * @param {{ value: string, label: string, tooltip?: string }[]} options The options.
 * @param {string} value The picked option.
 * @param {(value: string, cx: object) => void} onPick Called with a newly picked option.
 * @returns {object} The control.
 */
function Choice(t, id, options, value, onPick) {
  return Segments(
    t,
    options.map((option) =>
      Segment(
        t,
        `${id}-${option.value}`,
        option.label,
        option.value === value,
        (cx) => {
          if (option.value !== value) onPick(option.value, cx);
        },
        { tooltip: option.tooltip },
      ),
    ),
  );
}

/**
 * A small picture of a layout, for its card: a grid, columns, rows or nodes.
 * @param {object} t The theme.
 * @param {string} layout The layout.
 * @returns {object} The picture.
 */
function Sketch(t, layout) {
  const block = () => div().rounded(2).bg(t.border);
  const frame = div().h(48).p(4).rounded(5).border_1().border_color(t.border).bg(t.canvas);
  switch (layout) {
    case "dashboard":
      return frame.child(
        v_flex()
          .size_full()
          .gap(3)
          .child(
            h_flex()
              .h(11)
              .gap(3)
              .children([0, 1, 2].map(() => block().flex_1().h_full())),
          )
          .child(h_flex().flex_1().gap(3).child(block().flex_1().h_full()).child(block().flex_1().h_full())),
      );
    case "board":
      return frame.child(
        h_flex()
          .size_full()
          .gap(3)
          .items_start()
          .children([38, 22, 30, 15].map((h) => block().flex_1().h(h))),
      );
    case "table":
      return frame.child(
        v_flex()
          .size_full()
          .gap(3)
          .child(block().h(6).bg(t.muted).opacity(0.5))
          .children([0, 1, 2, 3].map(() => block().h(5))),
      );
    default:
      return frame.child(
        h_flex()
          .size_full()
          .items_center()
          .justify_around()
          .children([0, 1, 2].map(() => block().w(16).h(14).rounded(4))),
      );
  }
}

/**
 * The New view panel, and View settings: the same panel for a view that exists, without Layout
 * and Start from. Keep one while it is open.
 */
export class ViewPanel {
  /**
   * Starts a draft: a blank Dashboard for New view, a copy of the view for View settings.
   * @param {{ mode?: "new" | "settings", view?: object | null, views?: object[], config?: object | null,
   *   spaces?: { id: string, name: string }[] | null, filters?: object[] }} options `views` are every
   *   view (Start from's copies, the name's clash check); `config` the settings (the workspaces
   *   with a board); `spaces` the spaces Herds can pick from (Herdr's own when missing, as the
   *   demo gives its made-up ones); `filters` the stored saved filters (the settings' by default).
   */
  constructor({ mode = "new", view = null, views = [], config = null, spaces = null, filters } = {}) {
    this.mode = mode === "settings" && view ? "settings" : "new";
    this.view = view;
    this.views = views;
    this.config = config;
    this.spaces = spaces;
    this.draft = this.mode === "settings" ? settingsDraft(view) : newDraft();
    /** The stored saved filters, for the Filter picker. */
    this.stored = filters ?? config?.filters ?? [];
    /** The Filter picker open, and its Find text. */
    this.filterOpen = false;
    this.find = "";
    /** New filter… under way: `{ mode: "save" | "here" }`, its search the draft's own; else null. */
    this.making = null;
    /** The name Save as filter gives the new filter. */
    this.newName = "";
    /** Whether Start from's list of views to copy is open. */
    this.copyOpen = false;
    /** When a press outside closed that list. */
    this.copyClosedAt = 0;
    /** The props of the last render, for the fields' Enter. */
    this.handlers = {};
    /** The text fields by key, once made (see `ensureInputs`). */
    this.inputs = null;
    try {
      this.ensureInputs(null);
    } catch {
      // Made in a render: the panel's first layout makes them.
    }
  }

  /**
   * What a text field shows from the draft.
   * @param {string} key The field's key.
   * @returns {string}
   */
  display(key) {
    const draft = this.draft;
    const source = tableSource(draft);
    switch (key) {
      case "name":
        return draft.name ?? "";
      case "boardQuery":
        return draft.boardView?.query ?? "";
      case "tableQuery":
        return source.kind === "search" ? (source.query ?? "") : "";
      case "tableFilter":
        return source.kind === "board" ? (source.filter ?? "") : "";
      case "find":
        return this.find;
      case "filterName":
        return this.newName;
      default:
        return "";
    }
  }

  /**
   * Takes what a text field holds into the draft.
   * @param {string} key The field's key.
   * @param {string} text The field's text.
   * @returns {void}
   */
  fromInput(key, text) {
    if (text === this.display(key)) return;
    const draft = this.draft;
    if (key === "name") this.draft = { ...draft, name: text };
    else if (key === "find") this.find = text;
    else if (key === "filterName") this.newName = text;
    else if (key === "boardQuery" && draft.layout === "board") this.draft = withFilter(draft, { query: text });
    else if (key === "tableQuery" && tableSource(draft).kind === "search")
      this.draft = withFilter(draft, { query: text });
    else if (key === "tableFilter" && tableSource(draft).kind === "board")
      this.draft = withFilter(draft, { query: text });
  }

  /**
   * Makes the text fields, once: in the constructor when it runs in an event handler, else at
   * the panel's first layout. New view's Name takes the keyboard.
   * @param {object | null} cx The event's context, to redraw; null in the constructor.
   * @returns {void}
   * @throws {Error} When Herdr refuses to make a field here (in a render).
   */
  ensureInputs(cx) {
    if (this.inputs) return;
    const inputs = {};
    for (const key of FIELD_KEYS) {
      const state = InputState.new({ placeholder: PLACEHOLDERS[key], value: this.display(key) });
      state.on("change", (_event, cx) => {
        this.fromInput(key, state.value());
        cx.notify();
      });
      state.on("submit", (_event, cx) => this.submit(cx));
      inputs[key] = state;
    }
    this.inputs = inputs;
    // New view's Name takes the keyboard once the panel is laid out (`focusName`).
    if (this.mode === "new") this.wantFocus = true;
    cx?.notify();
  }

  /**
   * Puts the keyboard on New view's Name, once, after the panel's first layout; and again a
   * moment later, once the field is drawn.
   * @param {object} cx The layout event's context.
   * @returns {void}
   */
  focusName(cx) {
    const inputs = this.inputs;
    if (!this.wantFocus || !inputs) return;
    this.wantFocus = false;
    const focus = () => {
      try {
        if (this.inputs === inputs) inputs.name.focus();
      } catch {
        // Freed meanwhile.
      }
    };
    focus();
    // Kept: a dropped task wouldn't fire.
    this.focusTask = cx?.timer?.after?.(60, focus);
  }

  /**
   * Sets every text field from the draft, after a change that isn't typing (a layout, Rows
   * from, Start from, the filter dialog).
   * @returns {void}
   */
  syncInputs() {
    if (!this.inputs) return;
    for (const key of FIELD_KEYS) {
      const want = this.display(key);
      try {
        if (this.inputs[key].value() !== want) this.inputs[key].set_value(want);
      } catch {
        // Freed: the next layout makes them again.
        this.inputs = null;
        return;
      }
    }
  }

  /**
   * Lets go of the text fields once the panel closes: they are freed a moment later, once the
   * frame that still draws them is gone.
   * @param {object | null} cx The event's context, for its timer.
   * @returns {void}
   */
  release(cx) {
    const states = Object.values(this.inputs ?? {});
    this.inputs = null;
    const free = () => {
      for (const state of states) {
        try {
          state.release();
        } catch {
          // Already freed.
        }
      }
    };
    this.releaseTask = cx?.timer?.after?.(1000, free);
  }

  /**
   * Takes a filter the filter dialog saved for this draft (`onOpenFilter`): a Board's search and
   * columns, or a table's search or board filter.
   * @param {{ query: string, statuses?: string[] }} filter What the dialog saved.
   * @returns {void}
   */
  takeFilter(filter) {
    this.draft = withFilter(this.draft, filter);
    this.syncInputs();
  }

  /**
   * Takes the stored saved filters after a write (the filter editor's, or another copy's), so the
   * Filter picker and its names are current.
   * @param {object[]} stored The stored filters.
   * @returns {void}
   */
  takeFilters(stored) {
    this.stored = stored ?? [];
  }

  /**
   * The view as Create or Save would hand it over.
   * @returns {object} The view (with its id in View settings).
   */
  result() {
    const view = draftView(this.draft);
    return this.mode === "settings" ? { ...view, id: this.view.id, layout: this.view.layout } : view;
  }

  /**
   * Why Create or Save can't run yet, or null.
   * @returns {string | null}
   */
  problem() {
    if (this.making?.mode === "save" && !this.newName.trim()) return "Name the new filter, or use it only here";
    return draftProblem(this.draft, this.config);
  }

  /**
   * The layout's source as the Filter field shows it: a saved filter, one of the view's own, or
   * (a Board view with neither) the workspace's own filter.
   * @returns {{ label: string, kind: string, filter?: object }}
   */
  filterLabel() {
    const draft = this.draft;
    if (draft.layout === "board") {
      if (savedFilterId(draft.source)) return sourceLabel(draft.source, this.stored);
      if (String(draft.boardView?.query ?? "").trim()) return { label: "Own filter", kind: "own" };
      return { label: "The workspace's own", kind: "default" };
    }
    return sourceLabel(tableSource(draft), this.stored);
  }

  /**
   * Points the draft at a saved filter, from the picker.
   * @param {string} id The filter.
   * @returns {void}
   */
  pickFilter(id) {
    const draft = { ...this.draft, source: { filter: id } };
    // A Board view keeps the filter's board text in `boardView.query` too, which the Board reads.
    if (draft.layout === "board") {
      const saved = sourceLabel(draft.source, this.stored).filter;
      draft.boardView = { ...draft.boardView, query: saved?.board?.filter ?? "" };
    }
    this.draft = draft;
    this.making = null;
    this.filterOpen = false;
    this.find = "";
    this.syncInputs();
  }

  /**
   * New filter…, or a Board view back on the workspace's own: the draft gets a search (or board
   * filter) of its own, from the saved filter it had when it had one.
   * @param {boolean} making Whether Save as filter is picked (New filter…).
   * @returns {void}
   */
  ownSource(making) {
    const draft = { ...this.draft };
    const saved = savedFilterId(draft.source) ? sourceLabel(draft.source, this.stored).filter : null;
    if (draft.layout === "board") {
      delete draft.source;
      const query = saved?.board?.filter ?? draft.boardView?.query ?? "";
      draft.boardView = { ...draft.boardView, query };
    } else if (saved) {
      draft.source =
        saved.returns === "items"
          ? {
              kind: "board",
              ...(saved.board?.workspace ? { workspace: saved.board.workspace } : {}),
              filter: saved.board?.filter ?? "",
            }
          : { kind: "search", query: saved.query ?? "" };
    } else if (!draft.source || savedFilterId(draft.source))
      draft.source = { kind: "search", query: "is:issue is:open" };
    this.draft = draft;
    this.making = making ? { mode: "save" } : null;
    this.newName = "";
    this.filterOpen = false;
    this.find = "";
    this.syncInputs();
  }

  /**
   * Save as filter, as Create or Save runs it: the view's own search becomes one of your filters,
   * handed to `onSaveFilters`, and the view points at it.
   * @param {object} cx The context.
   * @returns {void}
   */
  commitNewFilter(cx) {
    const draft = this.draft;
    const inline =
      draft.layout === "board"
        ? {
            kind: "board",
            ...(draft.workspace ? { workspace: draft.workspace } : {}),
            filter: draft.boardView?.query ?? "",
          }
        : tableSource(draft);
    const base = filterFromSource(inline, this.newName.trim(), draft.layout);
    if (!base) return;
    const id = base.id ?? newFilterId(this.stored);
    const stored = saveFilter(this.stored, { ...base, id });
    this.stored = stored;
    this.making = null;
    this.pickFilter(id);
    this.handlers.onSaveFilters?.(stored, cx);
  }

  /**
   * Create or Save: hands the view over when nothing is missing.
   * @param {object} cx The context.
   * @returns {void}
   */
  submit(cx) {
    if (this.problem()) return cx.notify();
    if (this.making?.mode === "save") this.commitNewFilter(cx);
    const view = this.result();
    if (this.mode === "settings") this.handlers.onSave?.(view, cx);
    else {
      const from = this.draft.layout === "dashboard" ? this.draft.copyFrom : null;
      this.handlers.onCreate?.(view, from ? { copyLayoutsFrom: from } : {}, cx);
    }
  }

  /**
   * Changes the draft and redraws, setting the fields from it.
   * @param {object} draft The new draft.
   * @param {object} cx The context.
   * @returns {void}
   */
  change(draft, cx) {
    this.draft = draft;
    this.syncInputs();
    cx.notify();
  }

  /**
   * A text field, as Settings draws them; before its state is made, the same frame with its
   * text, which makes the states at its first layout.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {string} key The field's key.
   * @param {{ mono?: boolean, highlight?: boolean }} [options] `mono` for a search.
   * @returns {object} The field.
   */
  text(t, id, key, { mono = false, highlight = false } = {}) {
    const frame = (el) =>
      el
        .h(30)
        .px(10)
        .rounded(7)
        .border_1()
        .border_color(highlight ? t.accent : t.input)
        .bg(t.background)
        .text_size(mono ? 11.5 : 12)
        .text_color(t.foreground)
        .when(mono, (on) => on.font_family("JetBrains Mono"));
    const state = this.inputs?.[key];
    if (state) {
      try {
        return div()
          .id(`${id}-${key}`)
          .flex_1()
          .min_w(0)
          .child(frame(Input.new(state)));
      } catch {
        this.inputs = null;
      }
    }
    const shown = this.display(key);
    return frame(h_flex().id(`${id}-${key}-wait`).flex_1().min_w(0).items_center())
      .on_size_change((_size, cx) => this.ensureInputs(cx))
      .child(
        div()
          .min_w(0)
          .truncate()
          .text_color(shown ? t.foreground : t.dim)
          .child(shown || PLACEHOLDERS[key]),
      );
  }

  /**
   * A search field with Filter… after it, which opens the filter dialog on the draft's filter.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {string} key The field's key.
   * @returns {object} The row.
   */
  searchRow(t, id, key) {
    return h_flex()
      .w_full()
      .gap(6)
      .items_center()
      .child(this.text(t, id, key, { mono: true }))
      .child(
        Button(
          t,
          `${id}-${key}-filter`,
          "Filter…",
          (cx) => {
            const start = filterStart(this.draft);
            if (start) this.handlers.onOpenFilter?.(start, cx);
          },
          { tooltip: "Edit it in the filter dialog, with its chips and a count" },
        ),
      );
  }

  /**
   * The Filter field (DashFilters): a dropdown of the saved filters the layout can use (a Board
   * view: board filters; a Table view: PRs, issues and board items), "The workspace's own" for a
   * Board view, and + New filter…; under it, for a source of the view's own, `own` (its search or
   * board filter fields), then Save as filter or Use only here while New filter… is under way.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {object[]} own The fields of the view's own source.
   * @returns {object[]} The fields.
   */
  filterFields(t, id, own) {
    const draft = this.draft;
    const label = this.filterLabel();
    const making = Boolean(this.making);
    const board = draft.layout === "board";
    const toggle = (cx) => {
      this.filterOpen = !this.filterOpen;
      this.find = "";
      this.syncInputs();
      cx.notify();
    };
    const menu = this.filterOpen
      ? FilterMenu(t, `${id}-fm`, {
          groups: pickerGroups({
            stored: this.stored,
            type: board ? "board" : "table",
            config: this.config,
            query: this.find,
            current: savedFilterId(draft.source),
          }),
          find: this.text(t, id, "find"),
          onPick: (filterId, cx) => {
            this.pickFilter(filterId);
            cx.notify();
          },
          onNew: (cx) => {
            this.ownSource(true);
            cx.notify();
          },
        })
      : null;
    const editable = label.kind === "filter" && !making && Boolean(this.handlers.onEditFilter);
    const fields = [
      Field(
        t,
        board ? "Filter" : "Rows from",
        v_flex()
          .w_full()
          .gap(4)
          .child(
            h_flex()
              .w_full()
              .gap(6)
              .items_center()
              .child(
                FilterTrigger(t, `${id}-filter`, {
                  label: making ? "New filter" : label.label,
                  open: this.filterOpen,
                  onToggle: toggle,
                  locked: Boolean(label.filter?.builtin) && !making,
                  dim: label.kind === "gone",
                  highlight: label.kind === "gone" || making,
                }),
              )
              .when(editable, (el) =>
                el.child(
                  Button(
                    t,
                    `${id}-edit-filter`,
                    "Edit filter",
                    (cx) => this.handlers.onEditFilter(label.filter.id, cx),
                    { kind: "quiet", tooltip: "Edit this filter: every widget and view on it changes" },
                  ),
                ),
              )
              .when(board && label.kind !== "default", (el) =>
                el.child(
                  Button(
                    t,
                    `${id}-ws-own`,
                    "The workspace's own",
                    (cx) => {
                      const next = { ...this.draft };
                      delete next.source;
                      if (next.boardView) {
                        const { query: _query, ...rest } = next.boardView;
                        next.boardView = rest;
                      }
                      this.making = null;
                      this.change(next, cx);
                    },
                    { kind: "quiet", tooltip: "The workspace's board as it is, with no filter of the view's" },
                  ),
                ),
              ),
          )
          .when(Boolean(menu), (el) => el.child(menu)),
        {
          hint:
            label.kind === "gone"
              ? "Pick a filter: the one this view had was removed."
              : editable
                ? "A saved filter: Edit filter changes it for every widget and view on it."
                : label.kind === "filter" && !making
                  ? "A saved filter: Settings › GitHub › Filters edits it, for every widget and view on it."
                  : null,
        },
      ),
    ];
    if (making || label.kind === "own") {
      fields.push(...own);
      if (making) {
        fields.push(
          SaveChoice(t, `${id}-keep`, {
            mode: this.making.mode,
            onMode: (mode, cx) => {
              this.making = { mode };
              cx.notify();
            },
            nameField: this.text(t, id, "filterName", { highlight: !this.newName.trim() }),
            here: "Stays on this view, as its search does today.",
          }),
        );
      } else {
        fields.push(
          h_flex().child(
            Button(
              t,
              `${id}-save-as`,
              "Save as filter…",
              (cx) => {
                this.making = { mode: "save" };
                this.newName = "";
                this.syncInputs();
                cx.notify();
              },
              { kind: "quiet", tooltip: "Keep this search in Your filters, for any widget or view" },
            ),
          ),
        );
      }
    }
    return fields;
  }

  /**
   * The four layout cards: a picture, the name and a line each; the picked one in the accent.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @returns {object} The cards.
   */
  layoutCards(t, id) {
    return h_flex()
      .w_full()
      .flex_wrap()
      .items_stretch()
      .gap(10)
      .children(
        LAYOUT_ORDER.map((layout) => {
          const info = LAYOUT_INFO[layout];
          const on = this.draft.layout === layout;
          const pick = (cx) => this.change(withLayout(this.draft, layout), cx);
          return v_flex()
            .id(`${id}-layout-${layout}`)
            .flex_1()
            .min_w(130)
            .p(10)
            .gap(7)
            .rounded(9)
            .border_1()
            .border_color(on ? t.accent : t.border)
            .bg(on ? t.selected : t.background)
            .cursor_pointer()
            .hover((style) => style.border_color(on ? t.accent : t.input))
            .focus((style) => style.border_color(t.accent))
            .tab_index(0)
            .on_key_down(pressOnKey(pick))
            .on_click((_event, cx) => pick(cx))
            .child(
              h_flex()
                .gap(6)
                .items_center()
                .child(
                  svg(info.icon)
                    .size(13)
                    .flex_none()
                    .text_color(on ? t.accent : t.muted),
                )
                .child(div().text_size(12.5).font_semibold().text_color(t.foreground).child(info.label))
                .when(Boolean(info.tag), (el) =>
                  el.child(
                    div()
                      .px(5)
                      .rounded(4)
                      .bg(t.accent)
                      .text_size(9.5)
                      .font_bold()
                      .text_color(t.accent_foreground ?? t.background)
                      .child(info.tag),
                  ),
                ),
            )
            .child(Sketch(t, layout))
            .child(div().text_size(11).text_color(t.dim).child(info.blurb));
        }),
      );
  }

  /**
   * Start from: Blank, or a copy of a view of the same layout, picked from a list.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @returns {object} The field.
   */
  startFromField(t, id) {
    const choices = copyChoices(this.views, this.draft.layout);
    const from = choices.find((view) => view.id === this.draft.copyFrom) ?? null;
    const label = LAYOUT_INFO[this.draft.layout].label;
    const copy = Segment(
      t,
      `${id}-from-copy`,
      from ? `Copy of ${from.name} ▾` : "Copy of a view ▾",
      Boolean(from),
      (cx) => {
        if (!choices.length) return;
        const justClosed = Date.now() - this.copyClosedAt < 400;
        this.copyOpen = !this.copyOpen && !justClosed;
        cx.notify();
      },
      { tooltip: choices.length ? null : `No other ${label} view to copy yet`, dim: !choices.length },
    );
    const list = v_flex()
      .id(`${id}-from-list`)
      .mt(4)
      .min_w(220)
      .p(4)
      .gap(2)
      .rounded(8)
      .border_1()
      .border_color(t.border)
      .bg(t.background)
      .shadow_lg()
      .on_mouse_down_out((_event, cx) => {
        this.copyOpen = false;
        this.copyClosedAt = Date.now();
        cx.notify();
      })
      .children(
        choices.map((view) =>
          h_flex()
            .id(`${id}-from-${view.id}`)
            .h(26)
            .px(8)
            .gap(8)
            .items_center()
            .rounded(5)
            .text_size(12)
            .text_color(view.id === this.draft.copyFrom ? t.accent : t.foreground)
            .cursor_pointer()
            .hover((style) => style.bg(t.hover))
            .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
            .on_click((_event, cx) => {
              cx.stop_propagation();
              this.copyOpen = false;
              this.change(startFrom(this.draft, view), cx);
            })
            .child(svg(LAYOUT_INFO[view.layout].icon).size(13).flex_none().text_color(t.muted))
            .child(div().min_w(0).truncate().child(view.name)),
        ),
      );
    const hint =
      this.draft.layout === "dashboard"
        ? from
          ? `Starts with a copy of ${from.name}'s widgets`
          : "Opens in edit mode with Add widget open"
        : from
          ? `Starts with ${from.name}'s settings below`
          : null;
    return Field(
      t,
      "Start from",
      Segments(t, [
        Segment(t, `${id}-from-blank`, "Blank", !from, (cx) => this.change(startFrom(this.draft, null), cx)),
        Popup.new(`${id}-from-popup`, copy)
          .flex_1()
          .min_w(0)
          .anchor("top_left")
          .when(this.copyOpen, (el) => el.content(list)),
      ]),
      { hint },
    );
  }

  /**
   * The workspace a Board view (or a table's board rows) reads: a pill per workspace with a
   * board, and for a Board view "The shown one" (the workspace the switch shows).
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {string | undefined} current The workspace picked.
   * @param {(name: string | null, cx: object) => void} onPick Called with the name, null for the shown one.
   * @param {{ shown?: boolean }} [options] Whether "The shown one" is offered.
   * @returns {object} The control.
   */
  workspacePills(t, id, current, onPick, { shown = false } = {}) {
    const names = boardWorkspaces(this.config);
    if (!names.length) {
      return div()
        .text_size(11.5)
        .text_color(t.dim)
        .child(
          shown ? "No workspace has a board yet: it shows the shown workspace's." : "No workspace has a board yet.",
        );
    }
    const options = [
      ...(shown ? [{ value: null, label: "The shown one", tooltip: "The workspace the switch shows" }] : []),
      ...names.map((name) => ({ value: name, label: name })),
    ];
    return Pills(t, `${id}-ws`, options, current ?? null, onPick);
  }

  /**
   * The layout's own fields.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @returns {object[]} The fields.
   */
  layoutFields(t, id) {
    const draft = this.draft;
    switch (draft.layout) {
      case "dashboard":
        return [
          Field(
            t,
            "Workspace switch",
            Choice(
              t,
              `${id}-switch`,
              [
                { value: "on", label: "A layout per workspace" },
                { value: "off", label: "One layout" },
              ],
              draft.switch === false ? "off" : "on",
              (value, cx) => this.change({ ...draft, switch: value === "on" }, cx),
            ),
            {
              hint:
                draft.switch === false
                  ? "One layout across all repos, with no workspace switch."
                  : "The workspace switch shows, and each workspace keeps its own layout, like the Overview.",
            },
          ),
        ];
      case "board": {
        const statuses = draft.boardView?.statuses ?? [];
        return [
          Field(
            t,
            "Workspace",
            this.workspacePills(
              t,
              id,
              draft.workspace,
              (name, cx) => {
                const next = { ...draft };
                if (name) next.workspace = name;
                else delete next.workspace;
                this.change(next, cx);
              },
              { shown: true },
            ),
          ),
          ...this.filterFields(t, id, [
            Field(t, "Its own filter", this.searchRow(t, id, "boardQuery"), {
              hint: statuses.length
                ? `Columns: ${statuses.join(", ")}`
                : "Columns and people: the workspace's. Filter… picks them.",
            }),
          ]),
        ];
      }
      case "table": {
        const source = tableSource(draft);
        const own = [
          Field(
            t,
            "Its own rows",
            Choice(
              t,
              `${id}-rows`,
              [
                { value: "search", label: "A GitHub search" },
                { value: "board", label: "A workspace's board" },
              ],
              source.kind,
              (kind, cx) => this.change(withRowsFrom(draft, kind, this.config), cx),
            ),
          ),
        ];
        if (source.kind === "search") {
          own.push(Field(t, "Search", this.searchRow(t, id, "tableQuery"), { hint: "The first 100 rows show." }));
        } else if (source.kind === "board") {
          own.push(
            Field(
              t,
              "Workspace",
              this.workspacePills(t, id, source.workspace, (name, cx) =>
                this.change({ ...draft, source: { ...source, workspace: name } }, cx),
              ),
            ),
            Field(t, "Board filter", this.searchRow(t, id, "tableFilter")),
          );
        }
        return this.filterFields(t, id, own);
      }
      case "herds": {
        const herds = draft.herds ?? { mode: "map", spaces: "all" };
        const set = (patch, cx) => this.change({ ...draft, herds: { ...herds, ...patch } }, cx);
        const list = this.spaceNames();
        const picked = Array.isArray(herds.spaces) ? herds.spaces : null;
        return [
          Field(
            t,
            "Show",
            Choice(
              t,
              `${id}-mode`,
              [
                { value: "map", label: "Map" },
                { value: "cards", label: "Cards" },
              ],
              herds.mode === "cards" ? "cards" : "map",
              (mode, cx) => set({ mode }, cx),
            ),
          ),
          Field(
            t,
            "Spaces",
            v_flex()
              .gap(6)
              .child(
                Choice(
                  t,
                  `${id}-spaces`,
                  [
                    { value: "all", label: "All spaces" },
                    { value: "pick", label: "The ones I pick" },
                  ],
                  picked ? "pick" : "all",
                  (value, cx) => set({ spaces: value === "all" ? "all" : list.slice(0, 1) }, cx),
                ),
              )
              .when(Boolean(picked), (el) =>
                el.child(
                  list.length
                    ? h_flex()
                        .flex_wrap()
                        .gap(2)
                        .children(
                          list.map((name, index) =>
                            Toggle(`${id}-space-${index}`, name, picked.includes(name), (cx) =>
                              set(
                                {
                                  spaces: picked.includes(name)
                                    ? picked.filter((each) => each !== name)
                                    : list.filter((each) => each === name || picked.includes(each)),
                                },
                                cx,
                              ),
                            ),
                          ),
                        )
                    : div().text_size(11.5).text_color(t.dim).child("No spaces open."),
                ),
              ),
          ),
        ];
      }
      default:
        return [];
    }
  }

  /**
   * The spaces Herds can pick from, by name: the ones given, else Herdr's, and any the draft
   * names that aren't open now.
   * @returns {string[]}
   */
  spaceNames() {
    let open = [];
    try {
      open = (this.spaces ?? herdrSpaces() ?? []).map((space) => space.name);
    } catch {
      open = [];
    }
    const picked = Array.isArray(this.draft.herds?.spaces) ? this.draft.herds.spaces : [];
    return [...new Set([...open, ...picked])];
  }

  /**
   * The panel: its title and ×, Name, Layout and Start from (New view), the layout's fields,
   * and Cancel and Create view (or Save).
   * @param {{ id: string, t?: object, onCreate(view: object, options: { copyLayoutsFrom?: string }, cx: object): void,
   *   onSave(view: object, cx: object): void, onCancel(cx: object): void,
   *   onOpenFilter(start: object, cx: object): void, onSaveFilters?(stored: object[], cx: object): void,
   *   onEditFilter?(filterId: string, cx: object): void }} props
   *   `onSaveFilters` writes the saved filters when Save as filter made one. `onEditFilter` opens
   *   the filter editor on the saved filter picked (Edit filter shows only with it). `id` prefixes every element id
   *   (give it the copy's own id). `onCreate` gets a view without an id (the views model gives it
   *   one and makes its name unique), and `copyLayoutsFrom` when a Dashboard starts as a copy, so
   *   its layouts are copied too. `onSave` gets the whole view, its id kept. `onOpenFilter` gets
   *   `filterStart`'s `{ kind, workspace?, query, statuses? }`; hand the dialog's Save back
   *   through `takeFilter`.
   * @returns {object} The panel.
   */
  render(props) {
    this.handlers = props;
    const { id = "view-panel", t = theme() } = props;
    const isNew = this.mode === "new";
    const problem = this.problem();
    const clash = uniqueName(this.views, this.draft.name, this.view?.id);
    const nameHint =
      clash && clash !== String(this.draft.name ?? "").trim()
        ? `Another view has this name: it will be "${clash}".`
        : null;
    const cancel = (cx) => {
      if (this.copyOpen || this.filterOpen) {
        this.copyOpen = false;
        this.filterOpen = false;
        cx.notify();
      } else props.onCancel?.(cx);
    };
    const info = LAYOUT_INFO[this.draft.layout] ?? LAYOUT_INFO.dashboard;
    const header = h_flex()
      .w_full()
      .gap(8)
      .items_center()
      .child(
        div()
          .text_size(13.5)
          .font_semibold()
          .text_color(t.foreground)
          .child(isNew ? "New view" : "View settings"),
      )
      .when(!isNew, (el) =>
        el.child(
          h_flex()
            .gap(5)
            .items_center()
            .text_size(11.5)
            .text_color(t.dim)
            .child(svg(info.icon).size(12).flex_none())
            .child(`${info.label} view`),
        ),
      )
      .child(div().flex_1())
      .child(
        IconButton(`${id}-close`, ICONS.close, (cx) => props.onCancel?.(cx), {
          tooltip: "Cancel (Esc)",
          label: "Close",
        }),
      );
    const footer = h_flex()
      .w_full()
      .gap(8)
      .items_center()
      .when(Boolean(problem), (el) => el.child(div().text_size(11.5).text_color(warningColor(t)).child(problem)))
      .child(div().flex_1())
      .child(Button(t, `${id}-cancel`, "Cancel", (cx) => props.onCancel?.(cx), { kind: "quiet" }))
      .child(
        Button(t, `${id}-submit`, isNew ? "Create view" : "Save", (cx) => this.submit(cx), {
          kind: "primary",
          disabled: Boolean(problem),
          tooltip: problem ?? (isNew ? "Add it after the last view" : "Save the view's settings"),
        }),
      );
    // As tall as its fields: the caller scrolls it when the tab is shorter.
    return v_flex()
      .id(`${id}-panel`)
      .w_full()
      .max_w(PANEL_MAX_W)
      .rounded(12)
      .border_1()
      .border_color(t.border)
      .bg(t.background)
      .shadow_lg()
      .text_size(12)
      .text_color(t.muted)
      .on_size_change((_size, cx) => {
        this.ensureInputs(cx);
        this.focusName(cx);
      })
      .on_key_down((event, cx) => {
        if (event.key !== "escape") return;
        cx.stop_propagation();
        cancel(cx);
      })
      .child(div().flex_none().px(16).pt(14).pb(4).child(header))
      .child(
        v_flex()
          .id(`${id}-body`)
          .px(16)
          .py(8)
          .gap(12)
          .child(Field(t, "Name", this.text(t, id, "name", { highlight: isNew }), { hint: nameHint }))
          .when(isNew, (el) => el.child(Field(t, "Layout", this.layoutCards(t, id))))
          .when(isNew, (el) => el.child(this.startFromField(t, id)))
          .children(this.layoutFields(t, id)),
      )
      .child(div().flex_none().px(16).pt(4).pb(14).child(footer));
  }
}
