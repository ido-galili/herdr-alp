// What the saved-filter UI works out, as data: the Filter picker's groups for a widget type or a
// view (Alp's filters, each with a lock and "edited", then yours, each with "Used by N widgets"),
// a widget's name while it follows its filter, the "Used by" list's lines, the Save button's
// words, the filters a removed one can be replaced with, and Settings › GitHub › Filters' rows.
// No UI: widget-panels.js, filter-editor.js, view-panel.js and settings-view.js draw it, and
// `node --test` tests it. The library itself is filters.js.

import { allFilters, filterById, filtersFor, usedBy } from "./filters.js";
import { TYPES, widgetName } from "./widget-schema.js";

/** What each kind of filter returns, as its chip says it. */
export const RETURNS_LABELS = { prs: "PRs", issues: "Issues", items: "Board" };

/** The layouts a view can use a filter on, as the Used by list names them. */
const VIEW_KINDS = { table: "Table view", board: "Board view" };

/**
 * Text folded for matching: lower case, spaces squeezed.
 * @param {string} text Any text.
 * @returns {string}
 */
const folded = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * Whether every word of a search is in a text.
 * @param {string} query The search.
 * @param {string} text The text.
 * @returns {boolean}
 */
const matches = (query, text) =>
  folded(query)
    .split(" ")
    .filter(Boolean)
    .every((word) => folded(text).includes(word));

/**
 * The saved filter a source points at: its `filter` when it has no `kind`. An inline board source
 * (`{ kind: "board", filter: "<the Board's text>" }`) points at none.
 * @param {object | null | undefined} source A widget's or view's source.
 * @returns {string | null} The filter's id.
 */
export const savedFilterId = (source) =>
  source &&
  typeof source === "object" &&
  source.kind === undefined &&
  typeof source.filter === "string" &&
  source.filter
    ? source.filter
    : null;

/**
 * The settings with a stored filter list in place, as `usedBy` and `removeFilter` read them.
 * @param {object} config The settings.
 * @param {object[]} stored The stored filters.
 * @returns {object}
 */
export const withStored = (config, stored) => ({ ...config, filters: stored ?? config?.filters ?? [] });

/**
 * Whether a widget type picks its source from the filter library: the four that show a search
 * or a board's items. Action process, Milestone, Today and Repository list keep their own.
 * @param {string} type The widget's type (or "table", "board" for a view).
 * @returns {boolean}
 */
export const takesFilter = (type) =>
  type === "table" || type === "board" || ["prList", "issueList", "count", "statistics"].includes(type);

/**
 * Whether one of Alp's filters has been edited: the stored list keeps its changed fields.
 * @param {object[]} stored The stored filters.
 * @param {string} id The filter.
 * @returns {boolean}
 */
export const isEdited = (stored, id) =>
  (stored ?? []).some((entry) => entry?.id === id && entry.builtin && !entry.removed);

/**
 * "Used by N widgets", "Used by 1 widget" or "Not used".
 * @param {number} count How many widgets and views use it.
 * @returns {string}
 */
export const usedLabel = (count) => (count ? `Used by ${count} ${count === 1 ? "widget" : "widgets"}` : "Not used");

/**
 * The filter editor's Save: "Save · updates N widgets" when others use it, else "Save".
 * @param {number} count How many widgets and views use the filter.
 * @returns {string}
 */
export const saveLabel = (count) => (count ? `Save · updates ${count} ${count === 1 ? "widget" : "widgets"}` : "Save");

/**
 * The Filter picker's groups for a widget type or a view: Alp's filters, then yours, each only
 * the kinds the type can draw ("Alp's filters · PRs, Issues" for a Count card), narrowed by the
 * Find field. An empty group is left out.
 * @param {{ stored: object[], type: string, config: object, query?: string, current?: string | null }} options
 *   `type` is a widget type, or "table" or "board" for a view; `current` the filter picked now.
 * @returns {{ key: "builtin" | "yours", label: string, rows: { id: string, name: string, returns: string,
 *   locked: boolean, edited: boolean, used: number, usedLabel: string, current: boolean }[] }[]}
 */
export function pickerGroups({ stored, type, config, query = "", current = null }) {
  const all = filtersFor(stored, type);
  const kinds = [...new Set(all.map((filter) => filter.returns))].map((kind) => RETURNS_LABELS[kind]).join(", ");
  const settings = withStored(config, stored);
  const row = (filter) => {
    const used = usedBy(settings, filter.id).length;
    return {
      id: filter.id,
      name: filter.name,
      returns: filter.returns,
      locked: Boolean(filter.builtin),
      edited: Boolean(filter.builtin) && isEdited(stored, filter.id),
      used,
      usedLabel: usedLabel(used),
      current: filter.id === current,
    };
  };
  const found = all.filter((filter) => !query || matches(query, `${filter.name} ${RETURNS_LABELS[filter.returns]}`));
  const groups = [
    { key: "builtin", label: `Alp's filters · ${kinds}`, rows: found.filter((filter) => filter.builtin).map(row) },
    { key: "yours", label: `Your filters · ${kinds}`, rows: found.filter((filter) => !filter.builtin).map(row) },
  ];
  return groups.filter((group) => group.rows.length);
}

/**
 * The name a widget is called by in its settings: its own when renamed, else its filter's while
 * it follows one, else its preset's or its type's (widget-schema.js `widgetName`).
 * @param {{ type: string, name?: string, source?: { filter?: string } }} widget The widget.
 * @param {object[]} stored The stored filters.
 * @returns {string}
 */
export function followedName(widget, stored) {
  const own = typeof widget?.name === "string" ? widget.name.trim() : "";
  if (own) return own;
  return fallbackName(widget, stored);
}

/**
 * The name a widget goes back to when its name is cleared: its filter's, else its preset's or its
 * type's.
 * @param {{ type: string, preset?: string, source?: { filter?: string } }} widget The widget.
 * @param {object[]} stored The stored filters.
 * @returns {string}
 */
export function fallbackName(widget, stored) {
  const id = savedFilterId(widget?.source);
  const filter = id ? filterById(stored, id) : null;
  if (filter) return filter.name;
  const { name: _name, ...rest } = widget ?? {};
  return widgetName(rest, allFilters(stored));
}

/**
 * What a source is, as the Filter field shows it: the filter's name, "Own search" for a search
 * kept on the widget, "Own board filter" for a board filter kept on it, or null when there is
 * none (or its filter is gone).
 * @param {object | undefined} source The widget's or view's source.
 * @param {object[]} stored The stored filters.
 * @returns {{ label: string, kind: "filter" | "own" | "gone" | "none", filter?: object }}
 */
export function sourceLabel(source, stored) {
  if (savedFilterId(source)) {
    const filter = filterById(stored, source.filter);
    return filter ? { label: filter.name, kind: "filter", filter } : { label: "Pick a filter", kind: "gone" };
  }
  if (source?.kind === "search") return { label: "Own search", kind: "own" };
  if (source?.kind === "board") return { label: "Own board filter", kind: "own" };
  return { label: "Pick a filter", kind: "none" };
}

/**
 * Where one use of a filter is, as the editor's Used by list says it: "Overview › Herdr core ›
 * Escalations" for a widget (All repos for "*"), the view's name for a Table or Board view, with
 * what it is on the right ("Count card", "Table view").
 * @param {object} config The settings, with `dashboards` and `views`.
 * @param {{ viewId: string, viewName: string, scope: string | null, widgetId: string | null,
 *   widgetName: string | null }[]} entries `usedBy`'s answer.
 * @param {object[]} stored The stored filters.
 * @returns {{ key: string, line: string, kind: string }[]}
 */
export function usedByRows(config, entries, stored) {
  return (entries ?? []).map((entry) => {
    if (!entry.widgetId) {
      const view = (config?.views ?? []).find((each) => each.id === entry.viewId);
      return { key: entry.viewId, line: entry.viewName, kind: VIEW_KINDS[view?.layout] ?? "View" };
    }
    const widget = (config?.dashboards?.[entry.viewId]?.[entry.scope] ?? []).find(
      (each) => each?.id === entry.widgetId,
    );
    const name = entry.widgetName || (widget ? followedName(widget, stored) : entry.widgetId);
    const scope = entry.scopeName ?? (!entry.scope || entry.scope === "*" ? "All repos" : entry.scope);
    return {
      key: `${entry.viewId}/${entry.scope}/${entry.widgetId}`,
      line: `${entry.viewName} › ${scope} › ${name}`,
      kind: TYPES[entry.type ?? widget?.type]?.label ?? "Widget",
    };
  });
}

/**
 * The filters a removed one's widgets can move to: those that return the same kind, but not it.
 * @param {object[]} stored The stored filters.
 * @param {string} id The filter being removed.
 * @returns {object[]}
 */
export function replaceChoices(stored, id) {
  const filter = filterById(stored, id);
  if (!filter) return [];
  return allFilters(stored).filter((each) => each.id !== id && each.returns === filter.returns);
}

/**
 * Settings › GitHub › Filters' two lists: Alp's filters, then yours, each row with what it returns,
 * its name, whether it is edited, and how many use it, narrowed by Find a filter.
 * @param {object[]} stored The stored filters.
 * @param {object} config The settings, for Used by.
 * @param {string} [query] Find a filter's text.
 * @returns {{ builtin: object[], yours: object[], removed: number, edited: number }} `removed`
 *   and `edited` count Alp's filters Restore default filters would bring back or reset.
 */
export function settingsRows(stored, config, query = "") {
  const settings = withStored(config, stored);
  const rows = allFilters(stored)
    .filter((filter) => !query || matches(query, `${filter.name} ${RETURNS_LABELS[filter.returns]}`))
    .map((filter) => {
      const used = usedBy(settings, filter.id).length;
      return {
        id: filter.id,
        name: filter.name,
        returns: filter.returns,
        returnsLabel: RETURNS_LABELS[filter.returns] ?? filter.returns,
        builtin: Boolean(filter.builtin),
        edited: Boolean(filter.builtin) && isEdited(stored, filter.id),
        used,
        usedLabel: usedLabel(used),
      };
    });
  const list = stored ?? [];
  return {
    builtin: rows.filter((row) => row.builtin),
    yours: rows.filter((row) => !row.builtin),
    removed: list.filter((entry) => entry?.builtin && entry.removed).length,
    edited: list.filter((entry) => entry?.builtin && !entry.removed).length,
  };
}

/**
 * The widget type whose chips a filter's search shows: a PR list's for PRs, an issue list's for
 * issues and a board's items.
 * @param {"prs" | "issues" | "items"} returns What the filter returns.
 * @returns {string}
 */
export const chipType = (returns) => (returns === "prs" ? "prList" : "issueList");
