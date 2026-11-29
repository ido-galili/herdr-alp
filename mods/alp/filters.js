// The filter library, as data: Alp's 11 built-in filters and the ones you save. A widget, a Table
// view or a Board view can point at one (`source: { filter: "<id>" }`) instead of carrying its
// own search, so editing the filter changes everything that uses it. No UI, no Herdr: every
// function here takes plain settings and gives back new ones, never changing what it was given.
//
// A filter is a search that returns PRs or issues, or a board filter that returns a board's items:
//
//   { id, name, returns: "prs" | "issues", query, where?, labelMatch? }
//   { id, name, returns: "items", board: { filter, workspace? } }
//
// `where` left out follows the view (every repo in scope on All repos, the workspace on a
// workspace's layout), as the account searches always have; "workspace" keeps it to the shown
// workspace, and `{ workspace }` to a named one. `labelMatch` (Customer issues) keeps the issues
// with a label whose name contains it. Tokens work as in any search: `{workspace}`,
// `{milestone}`, `@me`, `milestone:@next` (sources.js `fillTokens`).
//
// settings.json keeps only what differs from Alp's (`filters`): your own filters, and for a
// built-in you edited or removed an entry with `builtin: true` and only the fields that changed
// (`removed: true` for one removed). A field a built-in has and its edit left out is stored as
// null. Settings › GitHub › Filters (filter-editor.js, settings-view.js) is where they are edited.

import { DEFAULT_QUERIES, DEFAULT_SEARCHES } from "./defaults.js";
import { normalizeViews } from "./views.js";
import { ALL_REPOS, OVERVIEW, TYPES, defaultLayout, widgetName } from "./widget-schema.js";

/** What a filter can return, with the words the library lists each kind under. */
export const RETURNS = Object.freeze({ prs: "PRs", issues: "Issues", items: "Board items" });

/** The fields of a built-in filter you can edit; `id` and `returns` stay. */
const EDITABLE = Object.freeze(["name", "query", "where", "labelMatch", "board"]);

/**
 * Alp's built-in filters, in the library's order: PRs, issues, then a board's items. Their ids
 * are stable (widgets and views point at them), and their searches are the ones the Overview's
 * cards have always used (defaults.js), so a widget on one shows what it showed before.
 */
export const BUILTIN_FILTERS = Object.freeze(
  [
    { id: "reviews", name: "Waiting for your review", returns: "prs", query: DEFAULT_QUERIES.review },
    { id: "myPrs", name: "Your open PRs", returns: "prs", query: DEFAULT_QUERIES.myPrs },
    { id: "failingPrs", name: "Your failing PRs", returns: "prs", query: DEFAULT_SEARCHES.failingPrs },
    { id: "waitingOnCi", name: "Waiting on CI", returns: "prs", query: DEFAULT_SEARCHES.waitingOnCi },
    {
      id: "openPrs",
      name: "Open PRs in this workspace",
      returns: "prs",
      query: DEFAULT_SEARCHES.prs,
      where: "workspace",
    },
    { id: "mine", name: "Your issues", returns: "issues", query: DEFAULT_QUERIES.mine },
    { id: "triage", name: "To triage", returns: "issues", query: DEFAULT_SEARCHES.triage, where: "workspace" },
    {
      id: "customer",
      name: "Customer issues",
      returns: "issues",
      query: "is:issue is:open",
      where: "workspace",
      labelMatch: DEFAULT_SEARCHES.customer,
    },
    { id: "openBugs", name: "Open bugs", returns: "issues", query: DEFAULT_SEARCHES.bugs, where: "workspace" },
    {
      id: "unassigned",
      name: "Unassigned in the milestone",
      returns: "issues",
      query: DEFAULT_SEARCHES.unassigned,
      where: "workspace",
    },
    { id: "inFlight", name: "Team in flight", returns: "items", board: { filter: DEFAULT_SEARCHES.inFlight } },
  ].map((filter) => Object.freeze({ ...filter, builtin: true })),
);

/** The built-in filters by id. */
const BUILTIN_BY_ID = new Map(BUILTIN_FILTERS.map((filter) => [filter.id, filter]));

/**
 * What each widget type, a Table view ("table") and a Board view ("board") can draw: the kinds
 * of filter its Filter list offers. Action process, Milestone, Today and Repository list take
 * none: they keep a source of their own.
 */
const TAKES = Object.freeze({
  ...Object.fromEntries(Object.entries(TYPES).map(([type, spec]) => [type, Object.freeze([...(spec.filters ?? [])])])),
  table: Object.freeze(["prs", "issues", "items"]),
  board: Object.freeze(["items"]),
});

/** The characters a new filter id is made of. */
const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

/**
 * A deep copy of plain JSON data.
 * @param {any} value Data that JSON can hold.
 * @returns {any} The copy.
 */
const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/**
 * Whether a value is a plain object, not an array or null.
 * @param {unknown} value Any value.
 * @returns {boolean} True for `{ ... }`.
 */
const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Plain data written the same way whatever its keys' order, undefined left out, to tell
 * whether two values say the same.
 * @param {unknown} value Any JSON data.
 * @returns {string} The canonical text.
 */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (plain(value)) {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * The saved filter a widget's or a view's source points at: its `filter` when it has no `kind`.
 * An inline board source (`{ kind: "board", filter: "<the Board's text>" }`) points at none,
 * even when its text is a filter's id.
 * @param {object | null | undefined} source A widget's or view's source.
 * @returns {string | null} The filter's id, or null for any other source.
 */
export const savedFilterId = (source) =>
  plain(source) && source.kind === undefined && typeof source.filter === "string" && source.filter
    ? source.filter
    : null;

/**
 * Whether a Where is one Alp knows: "workspace", "all", or `{ workspace: name }`.
 * @param {unknown} where The Where.
 * @returns {boolean}
 */
const validWhere = (where) =>
  where === "workspace" ||
  where === "all" ||
  (plain(where) && typeof where.workspace === "string" && where.workspace.length > 0);

/**
 * A board filter's part as a filter keeps it: the filter in the Board's syntax and, when it
 * names one, the workspace whose board it reads.
 * @param {unknown} board The stored `board`.
 * @returns {{ filter: string, workspace?: string } | null} The part, or null when it has no filter.
 */
function boardPart(board) {
  if (!plain(board) || typeof board.filter !== "string") return null;
  const part = { filter: board.filter };
  if (typeof board.workspace === "string" && board.workspace.trim()) part.workspace = board.workspace.trim();
  return part;
}

/**
 * One of your filters, checked: an unknown `returns`, a search filter without a query and a
 * board filter without a filter make it unusable (null); an empty name reads "Filter"; a Where
 * or a `labelMatch` of the wrong shape is left out. Other fields (from a newer Alp) are kept.
 * @param {object} entry The stored filter, with an id.
 * @returns {object | null} A new filter, or null.
 */
function normalizeOwn(entry) {
  const { builtin: _builtin, removed: _removed, edited: _edited, ...rest } = copy(entry);
  if (!Object.hasOwn(RETURNS, rest.returns)) return null;
  const filter = {
    ...rest,
    id: rest.id,
    name: typeof rest.name === "string" && rest.name.trim() ? rest.name.trim() : "Filter",
  };
  if (rest.returns === "items") {
    const board = boardPart(rest.board);
    if (!board) return null;
    filter.board = board;
    delete filter.query;
    delete filter.labelMatch;
  } else {
    if (typeof rest.query !== "string") return null;
    delete filter.board;
    if (typeof rest.labelMatch !== "string") delete filter.labelMatch;
  }
  if (!validWhere(rest.where)) delete filter.where;
  return filter;
}

/**
 * A built-in's stored edit, checked: each editable field of the right shape (null for one the
 * edit left out), `removed` when it was removed. An edit that changes nothing goes.
 * @param {object} entry The stored edit, its id a built-in's.
 * @returns {object | null} `{ id, builtin: true, removed?, ...fields }`, or null.
 */
function normalizeEdit(entry) {
  const base = BUILTIN_BY_ID.get(entry.id);
  const edit = { id: entry.id, builtin: true };
  if (entry.removed === true) edit.removed = true;
  if (typeof entry.name === "string" && entry.name.trim()) edit.name = entry.name.trim();
  if (base.returns === "items") {
    const board = boardPart(entry.board);
    if (board) edit.board = board;
  } else {
    if (typeof entry.query === "string") edit.query = entry.query;
    if (entry.labelMatch === null || typeof entry.labelMatch === "string") edit.labelMatch = entry.labelMatch;
  }
  if (entry.where === null || validWhere(entry.where)) edit.where = copy(entry.where);
  // Fields equal to the built-in's are no edit.
  for (const field of EDITABLE) {
    if (!(field in edit)) continue;
    const now = edit[field] === null ? undefined : edit[field];
    if (canonical(now) === canonical(base[field])) delete edit[field];
  }
  return edit.removed || EDITABLE.some((field) => field in edit) ? edit : null;
}

/**
 * The settings file's `filters`, cleaned: your filters, each checked (one that can't work is
 * dropped), and the edits and removals of built-ins, each with only what differs. An entry
 * without an id, and a second entry with an id already taken, are dropped. An entry for a
 * built-in this Alp doesn't have (from a newer one) is kept as it is.
 * @param {unknown} raw The file's `filters`.
 * @returns {object[]} The stored list; `[]` when there is none. `raw` is not changed.
 */
export function normalizeFilters(raw) {
  if (!Array.isArray(raw)) return [];
  const ids = new Set();
  const stored = [];
  for (const entry of raw) {
    if (!plain(entry) || typeof entry.id !== "string" || !entry.id.trim()) continue;
    const id = entry.id.trim();
    if (ids.has(id)) continue;
    let next = null;
    if (BUILTIN_BY_ID.has(id)) next = normalizeEdit({ ...entry, id });
    else if (entry.builtin === true) next = copy({ ...entry, id });
    else next = normalizeOwn({ ...entry, id });
    if (!next) continue;
    ids.add(id);
    stored.push(next);
  }
  return stored;
}

/**
 * A built-in with its stored edit laid over it.
 * @param {object} base The built-in.
 * @param {object | undefined} edit Its stored edit, if any.
 * @returns {object} A new filter; `edited: true` when an edit changed it.
 */
function applyEdit(base, edit) {
  const filter = copy(base);
  if (!edit) return filter;
  let edited = false;
  for (const field of EDITABLE) {
    if (!(field in edit)) continue;
    edited = true;
    if (edit[field] === null) delete filter[field];
    else filter[field] = copy(edit[field]);
  }
  if (edited) filter.edited = true;
  return filter;
}

/**
 * Every filter there is, in the library's order: Alp's (each with your edit laid over it,
 * `edited: true` then; a removed one left out), then yours in the order you saved them.
 * @param {object[] | null | undefined} stored The stored list (`normalizeFilters`).
 * @returns {object[]} New filters; a built-in has `builtin: true`.
 */
export function allFilters(stored) {
  const list = Array.isArray(stored) ? stored : [];
  const edits = new Map(list.filter((entry) => entry?.builtin).map((entry) => [entry.id, entry]));
  const builtins = BUILTIN_FILTERS.filter((base) => !edits.get(base.id)?.removed).map((base) =>
    applyEdit(base, edits.get(base.id)),
  );
  const own = list.filter((entry) => plain(entry) && !entry.builtin && !BUILTIN_BY_ID.has(entry.id)).map(copy);
  return [...builtins, ...own];
}

/**
 * One filter by its id, as `allFilters` gives it.
 * @param {object[] | null | undefined} stored The stored list.
 * @param {string} id The filter's id.
 * @returns {object | null} The filter, or null when there is none by that id (or it was removed).
 */
export function filterById(stored, id) {
  if (typeof id !== "string" || !id) return null;
  return allFilters(stored).find((filter) => filter.id === id) ?? null;
}

/**
 * The kinds of filter a widget type or a view can draw.
 * @param {string} type A widget type, or "table" / "board" for those views.
 * @returns {readonly string[]} The `returns` it takes; none for a type with a source of its own.
 */
export const returnsFor = (type) => TAKES[type] ?? [];

/**
 * The filters a widget type (or "table", "board") can use, in the library's order.
 * @param {object[] | null | undefined} stored The stored list.
 * @param {string} widgetType The type.
 * @returns {object[]} The filters; none for Action process, Milestone, Today and Repository list.
 */
export function filtersFor(stored, widgetType) {
  const takes = returnsFor(widgetType);
  return allFilters(stored).filter((filter) => takes.includes(filter.returns));
}

/**
 * The built-in filter a new widget of a type starts on (widget-schema.js `TYPES[type].defaultFilter`).
 * @param {string} widgetType The type.
 * @returns {string | null} The filter's id, or null for a type that takes no filter.
 */
export const defaultFilterFor = (widgetType) => TYPES[widgetType]?.defaultFilter ?? null;

/**
 * What a layout scope is called: "All repos" or the workspace's name.
 * @param {string} key The scope key: "*" or a workspace's name.
 * @returns {string}
 */
const scopeName = (key) => (key === ALL_REPOS ? "All repos" : key);

/**
 * Every Dashboard layout a view shows, with its widgets: each scope's stored layout, else (the
 * Overview only) its default layout.
 * @param {object} view A Dashboard view.
 * @param {object} config The settings.
 * @returns {Array<{ key: string, widgets: object[], stored: boolean }>}
 */
function layoutsOf(view, config) {
  const workspaces = Array.isArray(config?.workspaces) ? config.workspaces : [];
  const scopes = view.switch === false ? [ALL_REPOS] : [ALL_REPOS, ...workspaces.map((ws) => ws.name)];
  const stored = plain(config?.dashboards?.[view.id]) ? config.dashboards[view.id] : {};
  return scopes.map((key) => {
    if (Array.isArray(stored[key])) return { key, widgets: stored[key], stored: true };
    const scope = key === ALL_REPOS ? ALL_REPOS : workspaces.find((ws) => ws.name === key);
    const widgets = view.id === OVERVIEW && scope ? defaultLayout(scope, config) : [];
    return { key, widgets, stored: false };
  });
}

/**
 * The views in the settings: the starting ones when it has none.
 * @param {object} config The settings.
 * @returns {object[]}
 */
const viewsOf = (config) => (Array.isArray(config?.views) ? config.views : normalizeViews(config?.views));

/**
 * Everything that uses a filter, across every Dashboard view's layouts (the Overview's default
 * layouts included, for a scope never edited) and every Table and Board view: for the editor's
 * "Used by" list, and so a filter in use isn't removed without a replacement.
 * @param {object} config The settings (`normalizeConfig`): `views`, `dashboards`, `workspaces`, `filters`.
 * @param {string} id The filter's id.
 * @returns {Array<{ kind: "widget" | "view", viewId: string, viewName: string, scope: string | null,
 *   scopeName: string | null, widgetId: string | null, widgetName: string | null, type: string }>}
 *   Each use, a view's widgets in their layout's order; `scope` is the layout's key ("*" or a
 *   workspace's name), null for a Table or Board view, as are `widgetId` and `widgetName`.
 */
export function usedBy(config, id) {
  const uses = [];
  const filters = allFilters(config?.filters);
  for (const view of viewsOf(config)) {
    if (view.layout === "dashboard") {
      for (const { key, widgets } of layoutsOf(view, config)) {
        for (const widget of widgets) {
          if (!plain(widget) || savedFilterId(widget.source) !== id) continue;
          uses.push({
            kind: "widget",
            viewId: view.id,
            viewName: view.name,
            scope: key,
            scopeName: scopeName(key),
            widgetId: widget.id,
            widgetName: widgetName(widget, filters),
            type: widget.type,
          });
        }
      }
    } else if ((view.layout === "table" || view.layout === "board") && savedFilterId(view.source) === id) {
      uses.push({
        kind: "view",
        viewId: view.id,
        viewName: view.name,
        scope: null,
        scopeName: null,
        widgetId: null,
        widgetName: null,
        type: view.layout,
      });
    }
  }
  return uses;
}

/**
 * A name no other of your filters has, in any case: the name itself when it is free, else with
 * " 2", " 3"…
 * @param {object[]} filters The filters to keep it apart from.
 * @param {string} name The name wanted.
 * @param {string} [exceptId] The filter being renamed, whose own name doesn't count.
 * @returns {string} The name.
 */
export function uniqueFilterName(filters, name, exceptId) {
  const wanted = String(name ?? "").trim() || "Filter";
  const taken = new Set(
    (filters ?? []).filter((each) => each?.id !== exceptId).map((each) => String(each?.name ?? "").toLowerCase()),
  );
  if (!taken.has(wanted.toLowerCase())) return wanted;
  let n = 2;
  while (taken.has(`${wanted} ${n}`.toLowerCase())) n += 1;
  return `${wanted} ${n}`;
}

/**
 * A new filter id, short and random ("f7k2"), that no stored filter and no built-in has.
 * @param {object[] | null | undefined} stored The stored list.
 * @param {() => number} [random] A source of numbers in [0, 1), Math.random by default.
 * @returns {string} The id.
 */
export function newFilterId(stored, random = Math.random) {
  const taken = new Set([...BUILTIN_BY_ID.keys(), ...(stored ?? []).map((each) => each?.id)]);
  for (let length = 3; ; length += 1) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      let id = "f";
      for (let i = 0; i < length; i += 1) id += ID_CHARS[Math.floor(random() * ID_CHARS.length)];
      if (!taken.has(id)) return id;
    }
  }
}

/**
 * The stored list with a filter added or changed. A built-in's id stores only what differs from
 * Alp's (`builtin: true`; nothing at all when it is Alp's again), and brings back a removed one;
 * any other is one of yours, checked as `normalizeFilters` does, in its place or at the end. A
 * filter without an id gets a new one (`newFilterId`), so give it one first to know it.
 * @param {object[] | null | undefined} stored The stored list.
 * @param {object} filter The filter: `{ id?, name, returns, query | board, where?, labelMatch? }`.
 * @returns {object[]} A new stored list; `stored` itself when the filter can't be used (a search
 *   without a query, say).
 */
export function saveFilter(stored, filter) {
  const list = Array.isArray(stored) ? stored : [];
  if (!plain(filter)) return list;
  const id = typeof filter.id === "string" && filter.id ? filter.id : newFilterId(list);
  const base = BUILTIN_BY_ID.get(id);
  let entry;
  if (base) {
    const edit = { id, builtin: true };
    for (const field of EDITABLE) {
      if (canonical(filter[field]) === canonical(base[field])) continue;
      edit[field] = filter[field] === undefined ? null : copy(filter[field]);
    }
    entry = normalizeEdit(edit);
  } else {
    entry = normalizeOwn({ ...filter, id });
    if (!entry) return list;
  }
  const at = list.findIndex((each) => each?.id === id);
  if (!entry) return at < 0 ? list : list.filter((_, index) => index !== at);
  if (at < 0) return [...list, entry];
  return list.map((each, index) => (index === at ? entry : each));
}

/**
 * The stored list with a copy of a filter as one of yours, named "<name> (copy)" (made unique)
 * or the name given, after your other filters.
 * @param {object[] | null | undefined} stored The stored list.
 * @param {string} id The filter to copy, Alp's or yours.
 * @param {string} [name] The copy's name.
 * @returns {{ stored: object[], id: string } | null} The new list and the copy's id, or null when
 *   there is no such filter.
 */
export function duplicateFilter(stored, id, name) {
  const original = filterById(stored, id);
  if (!original) return null;
  const { builtin: _builtin, edited: _edited, id: _id, ...fields } = original;
  const newId = newFilterId(stored);
  const own = allFilters(stored).filter((each) => !each.builtin);
  const copyName = uniqueFilterName(own, String(name ?? "").trim() || `${original.name} (copy)`);
  return { stored: saveFilter(stored, { ...fields, id: newId, name: copyName }), id: newId };
}

/**
 * A layout's widgets with every one on a filter moved to another.
 * @param {object[]} widgets The widgets.
 * @param {string} from The filter they leave.
 * @param {string} to The filter they move to.
 * @returns {{ widgets: object[], moved: boolean }}
 */
function moveWidgets(widgets, from, to) {
  let moved = false;
  const next = widgets.map((widget) => {
    if (!plain(widget) || savedFilterId(widget.source) !== from) return widget;
    moved = true;
    return { ...copy(widget), source: { ...copy(widget.source), filter: to } };
  });
  return { widgets: next, moved };
}

/**
 * Removes a filter: Alp's is noted as removed (Restore default filters brings it back), yours
 * goes. While anything uses it, it needs a replacement: every widget and view on it moves to
 * that filter first (a scope of the Overview still on its default layout has that layout written
 * out, the widget moved), which each of them must be able to draw.
 * @param {object} config The settings (`normalizeConfig`): `filters`, `dashboards`, `views`, `workspaces`.
 * @param {string} id The filter to remove.
 * @param {string} [replaceWith] The filter its widgets and views move to.
 * @returns {{ stored: object[], dashboards: Record<string, object> | null, views: object[] | null } | null}
 *   The new stored list, the whole `dashboards` and the views when they changed (null when not:
 *   leave the file's), for config.js `withFiltersDashboardsAndViews`. Null when there is no such
 *   filter, it is in use and no replacement is given, or the replacement is missing, the same
 *   filter, or one something using it can't draw.
 */
export function removeFilter(config, id, replaceWith) {
  const stored = Array.isArray(config?.filters) ? config.filters : [];
  if (!filterById(stored, id)) return null;
  const uses = usedBy(config, id);
  let dashboards = null;
  let views = null;
  if (replaceWith !== undefined && replaceWith !== null) {
    const target = filterById(stored, replaceWith);
    if (!target || replaceWith === id) return null;
    if (uses.some((use) => !returnsFor(use.type).includes(target.returns))) return null;
    // Every stored layout, shown or not, then the Overview's default layouts that use it.
    const next = copy(plain(config?.dashboards) ? config.dashboards : {});
    let moved = false;
    for (const scopes of Object.values(next)) {
      if (!plain(scopes)) continue;
      for (const [key, widgets] of Object.entries(scopes)) {
        if (!Array.isArray(widgets)) continue;
        const result = moveWidgets(widgets, id, replaceWith);
        scopes[key] = result.widgets;
        moved ||= result.moved;
      }
    }
    for (const view of viewsOf(config).filter((each) => each.layout === "dashboard")) {
      for (const layout of layoutsOf(view, config)) {
        if (layout.stored) continue;
        const result = moveWidgets(layout.widgets, id, replaceWith);
        if (!result.moved) continue;
        next[view.id] = { ...next[view.id], [layout.key]: result.widgets };
        moved = true;
      }
    }
    if (moved) dashboards = next;
    const all = viewsOf(config);
    if (all.some((view) => savedFilterId(view.source) === id)) {
      views = all.map((view) =>
        savedFilterId(view.source) === id
          ? { ...copy(view), source: { ...copy(view.source), filter: replaceWith } }
          : view,
      );
    }
  } else if (uses.length) return null;
  const rest = stored.filter((entry) => entry?.id !== id);
  const next = BUILTIN_BY_ID.has(id) ? [...rest, { id, builtin: true, removed: true }] : rest;
  return { stored: next, dashboards, views };
}

/**
 * The stored list with Alp's filters as Alp ships them: each edited one reset, each removed one
 * back. Your filters stay.
 * @param {object[] | null | undefined} stored The stored list.
 * @returns {object[]} A new stored list.
 */
export function restoreDefaultFilters(stored) {
  return (Array.isArray(stored) ? stored : []).filter((entry) => !entry?.builtin).map(copy);
}

/**
 * The inline source a filter stands for, in the shapes sources.js resolves: a search source
 * (`{ kind: "search", query, where?, labelMatch? }`) or a board source (`{ kind: "board",
 * filter, workspace? }`).
 * @param {object} filter A filter, as `allFilters` gives it.
 * @returns {object} The source.
 */
export function inlineSource(filter) {
  if (filter.returns === "items") {
    const source = { kind: "board", filter: filter.board?.filter ?? "" };
    if (filter.board?.workspace) source.workspace = filter.board.workspace;
    return source;
  }
  const source = { kind: "search", query: filter.query ?? "" };
  if (filter.where !== undefined) source.where = copy(filter.where);
  if (typeof filter.labelMatch === "string") source.labelMatch = filter.labelMatch;
  return source;
}

/**
 * A widget's or a view's source as sources.js resolves it: a `{ filter }` source becomes the
 * inline source its filter stands for (`inlineSource`); any other is given back as it is. A
 * filter that is gone (or was removed), or that returns what the widget can't draw, gives why.
 * @param {{ type?: string, layout?: string, source?: object }} widgetOrView A widget, a Table or
 *   Board view, or table-model.js's `tableWidget` of one (type "table").
 * @param {object[] | null | undefined} stored The stored list (`config.filters`).
 * @returns {object | undefined} The source; `{ missing: "filter", message }` when its filter
 *   can't be used; whatever the widget has (undefined, say) when it has no `{ filter }`.
 */
export function sourceOf(widgetOrView, stored) {
  const source = widgetOrView?.source;
  const id = savedFilterId(source);
  if (!id) return source;
  const filter = filterById(stored, id);
  if (!filter) return { missing: "filter", message: "Its filter was removed. Pick another in its settings." };
  const type =
    widgetOrView.type ??
    (widgetOrView.layout === "table" || widgetOrView.layout === "board" ? widgetOrView.layout : null);
  const takes = TAKES[type];
  if (takes && !takes.includes(filter.returns)) {
    const what = TYPES[type]?.label ?? (type === "table" ? "Table view" : "Board view");
    return {
      missing: "filter",
      message: `Its filter returns ${RETURNS[filter.returns].toLowerCase()}, which a ${what} can't show. Pick another in its settings.`,
    };
  }
  return inlineSource(filter);
}

/**
 * A widget or a view with its source as `sourceOf` resolves it, for code that reads the source's
 * fields (`kind`, `query`, `where`, `workspace`, a board's `filter`): on a saved filter, a copy
 * whose source is the filter's inline source (or why it can't be used); any other as it is.
 * @template T
 * @param {T} widgetOrView A widget, a Table or Board view, or a `tableWidget`.
 * @param {object[] | null | undefined} stored The stored list (`config.filters`).
 * @returns {T} The widget or view itself, or a copy with its source resolved.
 */
export function withSourceOf(widgetOrView, stored) {
  if (!savedFilterId(widgetOrView?.source)) return widgetOrView;
  return { ...widgetOrView, source: sourceOf(widgetOrView, stored) };
}

/**
 * Whether a search reads pull requests: it says `is:pr` or `type:pr`.
 * @param {string} query The search.
 * @returns {boolean}
 */
const readsPrs = (query) => /(^|\s)(is|type):pr(\s|$)/i.test(query);

/**
 * A filter of yours from an inline source, for "Save as filter" and the migration: what it
 * returns comes from the widget type when that says (a PR list's are PRs, an Issue list's
 * issues), else from the search (`is:pr` reads PRs), and a board source returns items. It has
 * no id yet: `saveFilter` gives it one.
 * @param {{ kind: string, query?: string, where?: unknown, labelMatch?: string, filter?: string,
 *   workspace?: string }} source A search or board source.
 * @param {string} name The filter's name.
 * @param {string} [type] The widget type it came from, or "table" / "board".
 * @returns {object | null} `{ name, returns, query | board, where?, labelMatch? }`, or null for a
 *   source of another kind.
 */
export function filterFromSource(source, name, type) {
  const label = String(name ?? "").trim() || "Filter";
  if (source?.kind === "board" && typeof source.filter === "string") {
    const board = { filter: source.filter };
    if (typeof source.workspace === "string" && source.workspace) board.workspace = source.workspace;
    return { name: label, returns: "items", board };
  }
  if (source?.kind !== "search" || typeof source.query !== "string") return null;
  const returns =
    type === "prList" ? "prs" : type === "issueList" ? "issues" : readsPrs(source.query) ? "prs" : "issues";
  const filter = { name: label, returns, query: source.query };
  if (validWhere(source.where)) filter.where = copy(source.where);
  if (typeof source.labelMatch === "string") filter.labelMatch = source.labelMatch;
  return filter;
}
