// The saved-filter editor (DashFilters, "Editing a saved filter"): one filter of the library,
// Alp's or yours, edited in one place. Its name; its search, with the chips and the raw GitHub
// search (or, for a board's items, the workspace and the Board's filter) and Where; the widgets
// and views that use it ("Used by 3 widgets: Overview › Herdr core › Escalations …"); then Remove
// (which asks "Replace in N widgets with…" first when it is in use), "Reset to Alp's" for an
// edited one of Alp's, Duplicate and edit, Cancel, and Save, which says how many widgets it
// updates. Alp's filters are edited in place, like yours.
//
// It works out the new stored list with filters.js and hands it over; the caller writes it (at
// once, as the filter dialog does) and gives the editor what was written (`takeFilters`). It
// opens from a widget's settings ("Edit filter", in the edit pane, with a back arrow to them),
// over a view as a card (a Table view's Filter on a saved filter, and View settings' Edit
// filter, with a back arrow to them), from Settings › GitHub › Filters (drawn as a card in the
// page), and on + New filter there.
//
// Mounting it: keep one `FilterEditor` while it is open, draw `render(props)`, and call
// `release(cx)` when it closes. Its text fields are made in the constructor when that runs in
// an event handler, else at its first layout, as the widget settings panel's are.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState } from "gpui-base";
import { theme } from "herdr";
import { duplicateFilter, filterById, newFilterId, removeFilter, saveFilter, usedBy } from "./filters.js";
import {
  RETURNS_LABELS,
  chipType,
  isEdited,
  replaceChoices,
  saveLabel,
  usedByRows,
  usedLabel,
  withStored,
} from "./filter-picker.js";
import { toggleTerm } from "./search-terms.js";
import { ICONS, IconButton, TYPE, Toggle } from "./ui.js";
import { searchChips, workspaceChoices } from "./widget-edit.js";
import { Button, Field, FilterTrigger, PanelFrame, Pills, Section, TextField, releaseLater } from "./widget-panels.js";

/** A deep copy of plain JSON data. */
const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** The editor's text fields. */
const FIELD_KEYS = ["name", "query", "labelMatch", "boardFilter"];

/** Their placeholders. */
const PLACEHOLDERS = {
  name: "Name it, such as Escalations",
  query: "A GitHub search, such as is:issue is:open label:bug",
  labelMatch: "Part of a label's name, such as customer",
  boardFilter: "In the Board's syntax, such as milestone:@next",
};

/** The search a new filter of each kind starts with. */
const NEW_QUERIES = { prs: "is:pr is:open", issues: "is:issue is:open", items: "" };

/**
 * A filter as the editor edits it: only the fields a filter has.
 * @param {object} filter The filter.
 * @returns {object}
 */
function draftOf(filter) {
  const draft = { id: filter.id, name: filter.name ?? "", returns: filter.returns ?? "issues" };
  if (draft.returns === "items") draft.board = copy(filter.board ?? { filter: "" });
  else draft.query = filter.query ?? "";
  if (filter.where !== undefined) draft.where = copy(filter.where);
  if (typeof filter.labelMatch === "string") draft.labelMatch = filter.labelMatch;
  return draft;
}

/**
 * The saved-filter editor. Keep one while it is open.
 */
export class FilterEditor {
  /**
   * Starts editing one filter, or a new one.
   * @param {string | null} id The filter, or null for a new one.
   * @param {{ stored: object[], config: object, returns?: "prs" | "issues" | "items", removing?: boolean,
   *   from?: { viewId: string, scope: string | null, widgetId: string | null } | null }} options The stored
   *   filters and the settings (for Used by and the workspaces); for a new filter, its kind;
   *   `removing` opens at Remove's replace step; `from` names the widget it was opened from
   *   (`{ viewId, scope, widgetId }`), or a Table or Board view (`scope` and `widgetId` null):
   *   "this one" in Used by.
   */
  constructor(id, { stored, config, returns = "issues", removing = false, from = null } = {}) {
    this.stored = stored ?? [];
    this.config = config ?? {};
    this.isNew = !id;
    this.from = from;
    const filter = id ? filterById(this.stored, id) : null;
    /** The filter's id; null until a new one is saved. */
    this.id = filter?.id ?? null;
    /** Whether it is one of Alp's (by its id). */
    this.builtin = Boolean(filter?.builtin);
    this.draft = filter ? draftOf(filter) : draftOf({ name: "", returns, query: NEW_QUERIES[returns] });
    this.start = JSON.stringify(this.draft);
    /** Remove's replace step: shown, and the filter picked to replace it. */
    this.removing = removing;
    this.replaceWith = null;
    /** The dropdown open: "replace", "workspace", or null. */
    this.open = null;
    /** A line over the footer: `{ text, error? }` or null. */
    this.message = null;
    /** The text fields by key, once made. */
    this.inputs = null;
    try {
      this.ensureInputs(null);
    } catch {
      // Made in a render: the editor's first layout makes them.
    }
  }

  /**
   * Whether the filter it edits is gone (removed meanwhile, in another copy).
   * @returns {boolean}
   */
  gone() {
    return !this.isNew && !filterById(this.stored, this.id);
  }

  /**
   * Takes the stored filters and the settings after a write, so Used by and the names are current.
   * @param {object[]} stored The stored filters.
   * @param {object} [config] The settings.
   * @returns {void}
   */
  takeFilters(stored, config) {
    this.stored = stored ?? [];
    if (config) this.config = config;
  }

  /**
   * What a text field shows from the draft.
   * @param {string} key The field's key.
   * @returns {string}
   */
  display(key) {
    switch (key) {
      case "name":
        return this.draft.name ?? "";
      case "query":
        return this.draft.query ?? "";
      case "labelMatch":
        return this.draft.labelMatch ?? "";
      case "boardFilter":
        return this.draft.board?.filter ?? "";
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
    this.message = null;
    if (key === "name") this.draft.name = text;
    else if (key === "query") this.draft.query = text;
    else if (key === "labelMatch") this.draft.labelMatch = text;
    else if (key === "boardFilter") this.draft.board = { ...this.draft.board, filter: text };
  }

  /**
   * Makes the text fields, once.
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
      inputs[key] = state;
    }
    this.inputs = inputs;
    cx?.notify();
  }

  /**
   * Sets every text field from the draft, after a change that isn't typing.
   * @returns {void}
   */
  syncInputs() {
    if (!this.inputs) return;
    for (const key of FIELD_KEYS) {
      const want = this.display(key);
      try {
        if (this.inputs[key].value() !== want) this.inputs[key].set_value(want);
      } catch {
        this.inputs = null;
        return;
      }
    }
  }

  /**
   * Lets go of the text fields once the editor closes.
   * @param {object | null} cx The event's context, for its timer.
   * @returns {void}
   */
  release(cx) {
    releaseLater(Object.values(this.inputs ?? {}), cx);
    this.inputs = null;
  }

  /**
   * A text field of the editor.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {string} key The field's key.
   * @param {{ highlight?: boolean }} [options]
   * @returns {object}
   */
  text(t, id, key, { highlight = false } = {}) {
    return TextField(t, `${id}-in-${key}`, this.inputs?.[key] ?? null, {
      text: this.display(key),
      placeholder: PLACEHOLDERS[key],
      highlight,
      onMount: (cx) => this.ensureInputs(cx),
      onStale: () => {
        this.inputs = null;
      },
    });
  }

  /**
   * The filter as Save would store it.
   * @returns {object}
   */
  filter() {
    const draft = copy(this.draft);
    draft.name = String(draft.name ?? "").trim();
    if (draft.returns === "items") {
      draft.board = { ...draft.board, filter: String(draft.board?.filter ?? "").trim() };
      if (!draft.board.workspace) delete draft.board.workspace;
    } else draft.query = String(draft.query ?? "").trim();
    if (typeof draft.labelMatch === "string") draft.labelMatch = draft.labelMatch.trim();
    if (this.builtin) draft.builtin = true;
    return draft;
  }

  /**
   * Why Save can't run yet, or null.
   * @returns {string | null}
   */
  problem() {
    const filter = this.filter();
    if (!filter.name) return "A filter needs a name";
    if (filter.returns !== "items" && !filter.query) return "A filter needs a search";
    return null;
  }

  /**
   * The widgets and views that use the filter.
   * @returns {object[]} `usedBy`'s answer; empty for a new filter.
   */
  uses() {
    return this.id ? usedBy(withStored(this.config, this.stored), this.id) : [];
  }

  /**
   * Save: the filter stored (a new one gets its id), handed to `onSave`.
   * @param {(stored: object[], id: string, cx: object) => void} onSave Writes it.
   * @param {object} cx The context.
   * @returns {void}
   */
  save(onSave, cx) {
    const problem = this.problem();
    if (problem) {
      this.message = { text: problem, error: true };
      cx.notify();
      return;
    }
    const id = this.id ?? newFilterId(this.stored);
    const stored = saveFilter(this.stored, { ...this.filter(), id });
    this.stored = stored;
    this.id = id;
    this.isNew = false;
    this.start = JSON.stringify(this.draft);
    onSave?.(stored, id, cx);
  }

  /**
   * Duplicate and edit: a copy of the filter as one of yours, with the edits made here, named
   * "<name> (copy)" unless renamed here. The editor goes on with the copy; `onDuplicate` writes it
   * and moves only the widget the editor was opened from onto it.
   * @param {(stored: object[], id: string, cx: object) => void} onDuplicate Writes the copy.
   * @param {object} cx The context.
   * @returns {void}
   */
  duplicate(onDuplicate, cx) {
    if (!this.id) return;
    const original = filterById(this.stored, this.id);
    const typed = this.filter().name;
    const made = duplicateFilter(this.stored, this.id, typed && typed !== original?.name ? typed : undefined);
    if (!made) return;
    const name = filterById(made.stored, made.id)?.name ?? `${original?.name} (copy)`;
    const { builtin: _builtin, ...edits } = this.filter();
    const stored = saveFilter(made.stored, { ...edits, id: made.id, name });
    this.stored = stored;
    this.id = made.id;
    this.builtin = false;
    this.draft = draftOf(filterById(stored, made.id) ?? { ...edits, name });
    this.start = JSON.stringify(this.draft);
    this.removing = false;
    this.message = { text: `Made "${name}". Edit it here; the others stay on the original.` };
    this.syncInputs();
    onDuplicate?.(stored, made.id, cx);
  }

  /**
   * Remove: at once when nothing uses the filter, else (on the replace step, with a filter
   * picked) moving the widgets and views that use it first (filters.js `removeFilter`).
   * @param {(result: { stored: object[], dashboards: object, views: object[] }, cx: object) => void} onRemove
   *   Writes the filters, layouts and views.
   * @param {object} cx The context.
   * @returns {void}
   */
  remove(onRemove, cx) {
    if (!this.id) return;
    const settings = withStored(this.config, this.stored);
    const used = this.uses().length;
    if (used && !this.removing) {
      this.removing = true;
      cx.notify();
      return;
    }
    if (used && !this.replaceWith) {
      this.message = { text: "Pick the filter they move to first.", error: true };
      cx.notify();
      return;
    }
    const result = removeFilter(settings, this.id, used ? this.replaceWith : undefined);
    if (!result) {
      this.message = { text: "It is still in use: pick the filter they move to.", error: true };
      cx.notify();
      return;
    }
    onRemove?.(result, cx);
  }

  /**
   * Reset to Alp's: drops this built-in's stored edit, so it is as Alp ships it again.
   * @param {(stored: object[], id: string, cx: object) => void} onSave Writes the filters.
   * @param {object} cx The context.
   * @returns {void}
   */
  reset(onSave, cx) {
    const stored = this.stored.filter((entry) => !(entry?.id === this.id && entry.builtin && !entry.removed));
    this.stored = stored;
    const filter = filterById(stored, this.id);
    if (filter) this.draft = draftOf(filter);
    this.start = JSON.stringify(this.draft);
    this.syncInputs();
    onSave?.(stored, this.id, cx);
  }

  /**
   * The search part: the chips and the raw search (or "Label contains" for a label match), or for
   * a board's items the workspace and the Board's filter.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @returns {object[]}
   */
  searchFields(t, id) {
    const draft = this.draft;
    if (draft.returns === "items") {
      const names = workspaceChoices(this.config, "board");
      const current = draft.board?.workspace ?? null;
      return [
        Field(
          t,
          "Board",
          names.length
            ? Pills(
                t,
                `${id}-board-ws`,
                [
                  { value: null, label: "The shown workspace's", tooltip: "The board of the workspace on show" },
                  ...names.map((name) => ({ value: name, label: name })),
                ],
                current,
                (value, cx) => {
                  const board = { ...draft.board };
                  if (value) board.workspace = value;
                  else delete board.workspace;
                  this.draft.board = board;
                  cx.notify();
                },
              )
            : div().text_size(TYPE.small).text_color(t.dim).child("No workspace has a board yet."),
        ),
        Field(t, "Filter", this.text(t, id, "boardFilter"), {
          hint: "In the Board's syntax: milestone:@next, no:milestone, assignee:@me, status:…",
        }),
      ];
    }
    if (typeof draft.labelMatch === "string") {
      return [
        Field(t, "Search", this.text(t, id, "query")),
        Field(t, "Label contains", this.text(t, id, "labelMatch"), {
          hint: "Open issues with a label whose name has this in it, looked up when it runs.",
        }),
      ];
    }
    const query = draft.query ?? "";
    const chips = searchChips(chipType(draft.returns), query);
    return [
      Field(
        t,
        "Search",
        v_flex()
          .w_full()
          .gap(6)
          .child(
            h_flex()
              .flex_wrap()
              .gap(2)
              .children(
                chips.map((chip, index) =>
                  Toggle(
                    `${id}-chip-${index}`,
                    chip.label,
                    chip.on,
                    (cx) => {
                      this.draft.query = toggleTerm(this.draft.query ?? "", chip.term);
                      this.syncInputs();
                      cx.notify();
                    },
                    chip.term,
                  ),
                ),
              ),
          )
          .child(this.text(t, id, "query", { highlight: !query.trim() })),
        { hint: "Chips and the raw GitHub search, as in the filter dialog. Tokens: {workspace}, {milestone}, @me." },
      ),
    ];
  }

  /**
   * Where the search looks: following the view (left out), every repo, the shown workspace, or a
   * named one.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @returns {object | null} The field; none for a board's items.
   */
  whereField(t, id) {
    if (this.draft.returns === "items") return null;
    const where = this.draft.where;
    const named = where && typeof where === "object" ? where.workspace : null;
    const names = workspaceChoices(this.config, "search");
    const current = where === undefined ? "view" : named ? "named" : where;
    const pills = Pills(
      t,
      `${id}-where`,
      [
        {
          value: "view",
          label: "Follows the view",
          tooltip: "Every repo on All repos, the workspace on a workspace's view",
        },
        { value: "all", label: "Every repo", tooltip: "Every repo in scope" },
        { value: "workspace", label: "This workspace", tooltip: "The workspace on show; nothing on All repos" },
        { value: "named", label: `${named ?? "A workspace"} ▾`, tooltip: "One workspace, wherever it shows" },
      ],
      current,
      (value, cx) => {
        if (value === "named") this.open = this.open === "workspace" ? null : "workspace";
        else {
          this.open = null;
          if (value === "view") delete this.draft.where;
          else this.draft.where = value;
        }
        cx.notify();
      },
    );
    const list =
      this.open === "workspace"
        ? v_flex()
            .w_full()
            .p(4)
            .gap(1)
            .rounded(6)
            .border_1()
            .border_color(t.border)
            .bg(t.background)
            .when(!names.length, (el) =>
              el.child(div().px(6).py(4).text_size(TYPE.small).text_color(t.dim).child("No workspaces yet.")),
            )
            .children(
              names.map((name, index) =>
                h_flex()
                  .id(`${id}-where-ws-${index}`)
                  .h(24)
                  .px(6)
                  .items_center()
                  .rounded(5)
                  .text_size(TYPE.body)
                  .text_color(name === named ? t.accent : t.foreground)
                  .cursor_pointer()
                  .hover((style) => style.bg(t.hover))
                  .on_click((_event, cx) => {
                    cx.stop_propagation();
                    this.open = null;
                    this.draft.where = { workspace: name };
                    cx.notify();
                  })
                  .child(name),
              ),
            )
        : null;
    return Field(
      t,
      "Where",
      v_flex()
        .w_full()
        .gap(4)
        .child(pills)
        .when(Boolean(list), (el) => el.child(list)),
    );
  }

  /**
   * "Used by N widgets": each widget and view on the filter, by view, workspace and name, with
   * what it is; and what Save does to them.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @returns {object}
   */
  usedByField(t, id) {
    const entries = this.uses();
    const rows = usedByRows(this.config, entries, this.stored);
    const count = rows.length;
    return v_flex()
      .w_full()
      .gap(4)
      .child(
        div()
          .text_size(TYPE.small)
          .font_medium()
          .text_color(t.muted)
          .child(count ? `${usedLabel(count)}:` : this.isNew ? "Not used yet" : "Not used"),
      )
      .when(count > 0, (el) =>
        el.child(
          v_flex()
            .w_full()
            .p(4)
            .gap(1)
            .rounded(6)
            .border_1()
            .border_color(t.border)
            .bg(t.canvas)
            .children(
              rows.map((row, index) => {
                const entry = entries[index];
                const here =
                  Boolean(this.from) &&
                  entry?.widgetId === this.from.widgetId &&
                  entry?.viewId === this.from.viewId &&
                  entry?.scope === this.from.scope;
                return h_flex()
                  .id(`${id}-used-${index}`)
                  .h(24)
                  .px(6)
                  .gap(8)
                  .items_center()
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .truncate()
                      .text_size(TYPE.small)
                      .text_color(t.foreground)
                      .child(here ? `${row.line} · this one` : row.line),
                  )
                  .child(div().flex_none().text_size(TYPE.small).text_color(t.dim).child(row.kind));
              }),
            ),
        ),
      )
      .when(count > 1, (el) =>
        el.child(
          div()
            .text_size(TYPE.small)
            .text_color(t.dim)
            .child(`Saving changes all ${count}. To change only one, use Duplicate and edit.`),
        ),
      );
  }

  /**
   * Remove's replace step: "<name> is used by N widgets", "Replace in N widgets with" and a
   * picker of the filters that return the same kind, then Cancel and Replace and remove.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {(result: object, cx: object) => void} onRemove Writes the result.
   * @returns {object}
   */
  replaceBox(t, id, onRemove) {
    const count = this.uses().length;
    const choices = replaceChoices(this.stored, this.id);
    const picked = choices.find((filter) => filter.id === this.replaceWith) ?? null;
    const open = this.open === "replace";
    const list = open
      ? v_flex()
          .w_full()
          .p(4)
          .gap(1)
          .rounded(6)
          .border_1()
          .border_color(t.border)
          .bg(t.background)
          .when(!choices.length, (el) =>
            el.child(
              div().px(6).py(4).text_size(TYPE.small).text_color(t.dim).child("No other filter returns the same kind."),
            ),
          )
          .children(
            choices.map((filter) =>
              h_flex()
                .id(`${id}-rep-${filter.id}`)
                .h(24)
                .px(6)
                .gap(6)
                .items_center()
                .rounded(5)
                .text_size(TYPE.body)
                .text_color(filter.id === this.replaceWith ? t.accent : t.foreground)
                .cursor_pointer()
                .hover((style) => style.bg(t.hover))
                .on_click((_event, cx) => {
                  cx.stop_propagation();
                  this.replaceWith = filter.id;
                  this.open = null;
                  this.message = null;
                  cx.notify();
                })
                .child(
                  div()
                    .flex_none()
                    .w(11)
                    .when(Boolean(filter.builtin), (el) => el.child(svg(ICONS.lock).size(10).text_color(t.dim))),
                )
                .child(div().flex_1().min_w(0).truncate().child(filter.name)),
            ),
          )
      : null;
    return v_flex()
      .id(`${id}-replace`)
      .w_full()
      .p(10)
      .gap(8)
      .rounded(8)
      .border_1()
      .border_color(t.blocked)
      .bg(t.background)
      .child(
        div()
          .text_size(TYPE.body)
          .font_semibold()
          .text_color(t.foreground)
          .child(`${this.draft.name || "This filter"} is used by ${count} ${count === 1 ? "widget" : "widgets"}`),
      )
      .child(
        div()
          .text_size(TYPE.small)
          .text_color(t.dim)
          .child(
            `It can't be removed while they use it. Move ${count === 1 ? "it" : "them"} to another ${RETURNS_LABELS[this.draft.returns] ?? ""} filter first.`,
          ),
      )
      .child(
        Field(
          t,
          `Replace in ${count} ${count === 1 ? "widget" : "widgets"} with`,
          v_flex()
            .w_full()
            .gap(4)
            .child(
              h_flex().child(
                FilterTrigger(t, `${id}-rep-trigger`, {
                  label: picked?.name ?? "Pick a filter",
                  open,
                  locked: Boolean(picked?.builtin),
                  dim: !picked,
                  highlight: !picked,
                  onToggle: (cx) => {
                    this.open = open ? null : "replace";
                    cx.notify();
                  },
                }),
              ),
            )
            .when(Boolean(list), (el) => el.child(list)),
        ),
      )
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .child(div().flex_1())
          .child(
            Button(t, `${id}-rep-cancel`, "Cancel", (cx) => {
              this.removing = false;
              this.replaceWith = null;
              this.open = null;
              cx.notify();
            }),
          )
          .child(
            Button(t, `${id}-rep-go`, "Replace and remove", (cx) => this.remove(onRemove, cx), {
              kind: "primary",
              tooltip: picked
                ? `Move the ${count === 1 ? "widget" : "widgets"} to ${picked.name}, then remove this filter`
                : "Pick the filter they move to first",
            }),
          ),
      );
  }

  /**
   * Draws the editor: its header (Edit filter, whose and what kind, ×), Name, the kind (a new
   * filter only), the search, Where, Used by, Remove's replace step when it is on, and the footer:
   * Remove, Reset to Alp's (an edited one of Alp's), Duplicate and edit, Cancel and Save.
   * @param {{ id: string, t?: object, frame?: "pane" | "card", back?: string, onCancel(cx: object): void,
   *   onSave?(stored: object[], id: string, cx: object): void, onDuplicate?(stored: object[], id: string, cx: object): void,
   *   onRemove?(result: { stored: object[], dashboards: object, views: object[] }, cx: object): void }} props
   *   `frame`: "pane" fills the edit pane and scrolls its body (from a widget's settings, with
   *   `back` naming them); "card" is as tall as its fields, for Settings' page. `onSave` gets the
   *   new stored list and the filter's id (Save, Reset to Alp's); `onDuplicate` the list with the
   *   copy and the copy's id; `onRemove` what `removeFilter` gave.
   * @returns {object} The editor.
   */
  render({ id, t = theme(), frame = "pane", back, onCancel, onSave, onDuplicate, onRemove }) {
    const draft = this.draft;
    const kind = RETURNS_LABELS[draft.returns] ?? draft.returns;
    const whose = this.isNew ? "New" : this.builtin ? "Alp's" : "Yours";
    const edited = this.builtin && isEdited(this.stored, this.id);
    const count = this.uses().length;
    const changed = JSON.stringify(draft) !== this.start;
    const header = h_flex()
      .w_full()
      .gap(8)
      .items_start()
      .when(Boolean(back), (el) =>
        el.child(
          IconButton(`${id}-back`, null, (cx) => onCancel?.(cx), {
            mark: div().text_size(14).child("←"),
            tooltip: `Back to ${back}, without saving (Esc)`,
            label: "Back",
          }),
        ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .child(
            div()
              .text_size(TYPE.heading)
              .font_semibold()
              .text_color(t.foreground)
              .child(this.isNew ? "New filter" : "Edit filter"),
          )
          .child(
            h_flex()
              .gap(5)
              .items_center()
              .text_size(TYPE.small)
              .text_color(t.dim)
              .when(this.builtin, (el) => el.child(svg(ICONS.lock).size(10).flex_none()))
              .child(`${whose} · ${kind}${edited ? " · edited" : ""}`),
          ),
      )
      .child(
        IconButton(`${id}-close`, ICONS.close, (cx) => onCancel?.(cx), {
          tooltip: "Close without saving (Esc)",
          label: "Close",
        }),
      );
    const body = [];
    if (this.gone()) {
      body.push(div().text_size(TYPE.body).text_color(t.dim).child("This filter was removed meanwhile."));
    } else {
      // Remove's replace step goes first, where it is seen.
      if (this.removing) body.push(this.replaceBox(t, id, onRemove));
      body.push(Field(t, "Name", this.text(t, id, "name", { highlight: this.isNew && !draft.name.trim() })));
      if (this.isNew) {
        body.push(
          Field(
            t,
            "Returns",
            Pills(
              t,
              `${id}-returns`,
              [
                { value: "prs", label: "PRs" },
                { value: "issues", label: "Issues" },
                { value: "items", label: "Board items", tooltip: "A workspace's board, in the Board's syntax" },
              ],
              draft.returns,
              (value, cx) => {
                this.draft = draftOf({ name: this.draft.name, returns: value, query: NEW_QUERIES[value] });
                this.syncInputs();
                cx.notify();
              },
            ),
            { hint: "Which widgets and views can pick it: PR lists see PR filters, a Board view board items." },
          ),
        );
      }
      body.push(Section(t, "Search", [...this.searchFields(t, id), this.whereField(t, id)]));
      body.push(this.usedByField(t, id));
    }
    if (this.message) {
      body.push(
        div()
          .text_size(TYPE.small)
          .text_color(this.message.error ? t.blocked : t.done)
          .child(this.message.text),
      );
    }
    const footer = v_flex()
      .w_full()
      .gap(6)
      .child(
        h_flex()
          .w_full()
          .gap(6)
          .items_center()
          .when(!this.isNew && !this.gone(), (el) =>
            el.child(
              h_flex()
                .id(`${id}-remove`)
                .flex_none()
                .h(24)
                .px(6)
                .items_center()
                .rounded(6)
                .text_size(TYPE.small)
                .text_color(t.blocked)
                .cursor_pointer()
                .hover((style) => style.bg(t.hover))
                .tooltip(count ? `Used by ${count}: asks for a replacement first` : "Remove it now")
                .on_click((_event, cx) => {
                  cx.stop_propagation();
                  this.remove(onRemove, cx);
                })
                .child("Remove"),
            ),
          )
          .when(edited, (el) =>
            el.child(
              Button(t, `${id}-reset`, "Reset to Alp's", (cx) => this.reset(onSave, cx), {
                kind: "quiet",
                tooltip: "Put this filter back as Alp ships it",
              }),
            ),
          )
          .child(div().flex_1())
          .when(!this.isNew && !this.gone(), (el) =>
            el.child(
              Button(t, `${id}-dup`, "Duplicate and edit", (cx) => this.duplicate(onDuplicate, cx), {
                kind: "quiet",
                tooltip: this.from
                  ? `A copy of your own, with this ${this.from.widgetId ? "widget" : "view"} moved onto it; the others stay`
                  : "A copy of your own; nothing moves onto it",
              }),
            ),
          ),
      )
      .child(
        h_flex()
          .w_full()
          .gap(6)
          .items_center()
          .child(div().flex_1())
          .child(Button(t, `${id}-cancel`, "Cancel", (cx) => onCancel?.(cx)))
          .child(
            Button(t, `${id}-save`, this.isNew ? "Save filter" : saveLabel(count), (cx) => this.save(onSave, cx), {
              kind: "primary",
              tooltip: this.problem() ?? (changed ? "Save the filter" : "Nothing changed yet"),
            }),
          ),
      );
    const escape = (event, cx) => {
      if (event.key !== "escape") return;
      cx.stop_propagation();
      if (this.open) {
        this.open = null;
        cx.notify();
      } else onCancel?.(cx);
    };
    if (frame === "card") {
      return v_flex()
        .id(id)
        .w_full()
        .max_w(640)
        .rounded(10)
        .border_1()
        .border_color(t.border)
        .bg(t.background)
        .on_size_change((_size, cx) => this.ensureInputs(cx))
        .on_key_down(escape)
        .child(div().px(14).pt(12).pb(10).border_b_1().border_color(t.border).child(header))
        .child(v_flex().px(14).py(12).gap(14).children(body))
        .child(div().px(14).py(10).border_t_1().border_color(t.border).child(footer));
    }
    return PanelFrame(t, id, header, body, footer)
      .on_size_change((_size, cx) => this.ensureInputs(cx))
      .on_key_down(escape);
  }
}
