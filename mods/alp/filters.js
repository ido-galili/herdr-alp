// STUB of package 19 part A's filter library, so part B's UI loads on its own branch. It has the
// contract's exports with small, plain implementations; part A's mods/alp/filters.js replaces
// this file whole at merge. Nothing here is the real resolution or migration.
//
// A filter: `{ id, name, returns: "prs" | "issues" | "items", query?, board?: { workspace?, filter },
// where?, builtin?, removed?, labelMatch? }`. The stored list holds only your filters and Alp's
// edited or removed ones (`{ id, builtin: true, ...changed }`, `{ id, builtin: true, removed: true }`).

import { DEFAULT_QUERIES, DEFAULT_SEARCHES } from "./defaults.js";

/** A deep copy of plain JSON data. */
const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** Alp's eleven filters, in display order. */
export const BUILTIN_FILTERS = [
  { id: "reviews", name: "Waiting for your review", returns: "prs", query: DEFAULT_QUERIES.review },
  { id: "myPrs", name: "Your open PRs", returns: "prs", query: DEFAULT_QUERIES.myPrs },
  { id: "failingPrs", name: "Your failing PRs", returns: "prs", query: `${DEFAULT_QUERIES.myPrs} status:failure` },
  {
    id: "waitingOnCi",
    name: "Waiting on CI",
    returns: "prs",
    query: "is:pr is:open author:@me status:pending sort:updated-desc",
  },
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
    labelMatch: DEFAULT_SEARCHES.customer,
    where: "workspace",
  },
  { id: "openBugs", name: "Open bugs", returns: "issues", query: DEFAULT_SEARCHES.bugs, where: "workspace" },
  {
    id: "unassigned",
    name: "Unassigned in the milestone",
    returns: "issues",
    query: "is:issue is:open no:assignee milestone:{milestone}",
    where: "workspace",
  },
  { id: "inFlight", name: "Team in flight", returns: "items", board: { filter: DEFAULT_SEARCHES.inFlight } },
];

/** Which filter kinds each widget type (and "table", "board" for views) can draw. */
const TAKES = {
  prList: ["prs"],
  issueList: ["issues", "items"],
  count: ["prs", "issues"],
  statistics: ["prs", "issues", "items"],
  table: ["prs", "issues", "items"],
  board: ["items"],
};

/** Each type's starting filter. */
const DEFAULTS = { prList: "reviews", issueList: "mine", count: "reviews", statistics: "mine" };

/** The built-in a preset widget stands for (the stub counts them as using it). */
const PRESET_FILTERS = {
  reviews: "reviews",
  reviewCount: "reviews",
  myPrs: "myPrs",
  myPrsCount: "myPrs",
  myPrsByDecision: "myPrs",
  yourFailingPrs: "failingPrs",
  waitingOnCi: "waitingOnCi",
  openPrs: "openPrs",
  mine: "mine",
  mineCount: "mine",
  mineByStatus: "mine",
  triage: "triage",
  customer: "customer",
  openBugs: "openBugs",
  unassigned: "unassigned",
  inFlight: "inFlight",
};

/**
 * The stored list, cleaned: entries with an id, and user filters with a name and a kind.
 * @param {unknown} raw The file's `filters`.
 * @returns {object[]}
 */
export function normalizeFilters(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry) => entry && typeof entry === "object" && typeof entry.id === "string").map(copy);
}

/**
 * Every filter to show: Alp's with your edits, less the removed ones, then yours.
 * @param {object[]} stored The stored list.
 * @returns {object[]}
 */
export function allFilters(stored) {
  const list = normalizeFilters(stored);
  const byId = new Map(list.map((entry) => [entry.id, entry]));
  const builtins = BUILTIN_FILTERS.flatMap((filter) => {
    const edit = byId.get(filter.id);
    if (edit?.removed) return [];
    const { builtin: _b, ...changes } = edit ?? {};
    return [{ ...copy(filter), ...changes, builtin: true }];
  });
  const ids = new Set(BUILTIN_FILTERS.map((filter) => filter.id));
  return [...builtins, ...list.filter((entry) => !ids.has(entry.id) && !entry.builtin)];
}

/**
 * One filter by id.
 * @param {object[]} stored The stored list.
 * @param {string} id The filter.
 * @returns {object | null}
 */
export const filterById = (stored, id) => allFilters(stored).find((filter) => filter.id === id) ?? null;

/**
 * The filters a widget type (or "table", "board") can use.
 * @param {object[]} stored The stored list.
 * @param {string} widgetType The type.
 * @returns {object[]}
 */
export function filtersFor(stored, widgetType) {
  const takes = TAKES[widgetType] ?? [];
  return allFilters(stored).filter((filter) => takes.includes(filter.returns));
}

/**
 * A type's starting filter.
 * @param {string} widgetType The type.
 * @returns {string | null}
 */
export const defaultFilterFor = (widgetType) => DEFAULTS[widgetType] ?? null;

/**
 * Which filter a widget or view uses: its `{ filter }`, or (stub only) its preset's built-in.
 * @param {object} item A widget or a view.
 * @returns {string | null}
 */
const filterOf = (item) => item?.source?.filter ?? PRESET_FILTERS[item?.preset] ?? null;

/**
 * Every widget and view that uses a filter.
 * @param {object} config The settings, with `dashboards`, `views` and `filters`.
 * @param {string} id The filter.
 * @returns {{ viewId: string, viewName: string, scope: string | null, widgetId: string | null, widgetName: string | null }[]}
 */
export function usedBy(config, id) {
  const found = [];
  const views = config?.views ?? [];
  for (const [viewId, scopes] of Object.entries(config?.dashboards ?? {})) {
    const viewName = views.find((view) => view.id === viewId)?.name ?? (viewId === "dashboard" ? "Overview" : viewId);
    for (const [scope, widgets] of Object.entries(scopes ?? {})) {
      for (const widget of Array.isArray(widgets) ? widgets : []) {
        if (filterOf(widget) === id) {
          found.push({ viewId, viewName, scope, widgetId: widget.id, widgetName: widget.name ?? null });
        }
      }
    }
  }
  for (const view of views) {
    if (view.source?.filter === id) {
      found.push({ viewId: view.id, viewName: view.name, scope: null, widgetId: null, widgetName: null });
    }
  }
  return found;
}

/**
 * A new id no filter has.
 * @param {object[]} stored The stored list.
 * @returns {string}
 */
export function newFilterId(stored) {
  const taken = new Set([...BUILTIN_FILTERS, ...normalizeFilters(stored)].map((filter) => filter.id));
  for (let n = 1; ; n += 1) if (!taken.has(`f${n}`)) return `f${n}`;
}

/**
 * Adds or updates a filter: a built-in's edit keeps only the fields that differ.
 * @param {object[]} stored The stored list.
 * @param {object} filter The filter, with its id.
 * @returns {object[]} The new list.
 */
export function saveFilter(stored, filter) {
  const list = normalizeFilters(stored);
  const base = BUILTIN_FILTERS.find((each) => each.id === filter.id);
  let entry = copy(filter);
  if (base) {
    entry = { id: base.id, builtin: true };
    for (const key of ["name", "query", "board", "where", "labelMatch"]) {
      if (JSON.stringify(filter[key]) !== JSON.stringify(base[key]) && filter[key] !== undefined)
        entry[key] = copy(filter[key]);
    }
    if (Object.keys(entry).length === 2) return list.filter((each) => each.id !== base.id);
  } else delete entry.builtin;
  const at = list.findIndex((each) => each.id === filter.id);
  if (at < 0) return [...list, entry];
  return list.map((each, index) => (index === at ? entry : each));
}

/**
 * A copy of a filter as one of yours.
 * @param {object[]} stored The stored list.
 * @param {string} id The filter.
 * @param {string} [name] The copy's name; "<name> (copy)" by default.
 * @returns {{ stored: object[], id: string } | null}
 */
export function duplicateFilter(stored, id, name) {
  const filter = filterById(stored, id);
  if (!filter) return null;
  const next = { ...copy(filter), id: newFilterId(stored), name: name ?? `${filter.name} (copy)` };
  delete next.builtin;
  return { stored: [...normalizeFilters(stored), next], id: next.id };
}

/**
 * Removes a filter, moving the widgets and views on it to another first.
 * @param {object} config The settings, with `filters`, `dashboards` and `views`.
 * @param {string} id The filter.
 * @param {string} [replaceWith] The filter they move to.
 * @returns {{ stored: object[], dashboards: object, views: object[] } | null} Null when it is in
 *   use and no replacement is given.
 */
export function removeFilter(config, id, replaceWith) {
  if (usedBy(config, id).length && !replaceWith) return null;
  const move = (item) =>
    filterOf(item) === id ? { ...item, preset: undefined, source: { filter: replaceWith } } : item;
  const dashboards = {};
  for (const [viewId, scopes] of Object.entries(config?.dashboards ?? {})) {
    dashboards[viewId] = {};
    for (const [scope, widgets] of Object.entries(scopes ?? {})) {
      dashboards[viewId][scope] = Array.isArray(widgets) ? widgets.map(move).map((each) => copy(each)) : widgets;
    }
  }
  const views = (config?.views ?? []).map((view) => (view.source?.filter === id ? move(view) : view));
  const list = normalizeFilters(config?.filters).filter((each) => each.id !== id);
  const stored = BUILTIN_FILTERS.some((each) => each.id === id)
    ? [...list, { id, builtin: true, removed: true }]
    : list;
  return { stored, dashboards, views };
}

/**
 * Alp's filters back as they ship: edits and removals dropped.
 * @param {object[]} stored The stored list.
 * @returns {object[]}
 */
export function restoreDefaultFilters(stored) {
  return normalizeFilters(stored).filter((each) => !each.builtin);
}

/**
 * A widget's or view's source with `{ filter }` resolved to the inline shape.
 * @param {{ source?: object }} widgetOrView The widget or view.
 * @param {object[]} stored The stored list.
 * @returns {object | null}
 */
export function sourceOf(widgetOrView, stored) {
  const source = widgetOrView?.source;
  if (!source?.filter) return source ?? null;
  const filter = filterById(stored, source.filter);
  if (!filter) return null;
  if (filter.returns === "items") return { kind: "board", ...copy(filter.board ?? { filter: "" }) };
  const inline = { kind: "search", query: filter.query ?? "" };
  if (filter.where) inline.where = copy(filter.where);
  if (typeof filter.labelMatch === "string") inline.labelMatch = filter.labelMatch;
  return inline;
}

/**
 * A filter of yours made from an inline source ("Save as filter").
 * @param {object} source The inline source.
 * @param {string} name Its name.
 * @returns {object} The filter, without an id.
 */
export function filterFromSource(source, name) {
  if (source?.kind === "board") {
    const board = { filter: source.filter ?? "" };
    if (source.workspace) board.workspace = source.workspace;
    return { name, returns: "items", board };
  }
  const query = source?.query ?? "";
  const filter = { name, returns: /(^|\s)is:pr(\s|$)/.test(query) ? "prs" : "issues", query };
  if (source?.where) filter.where = copy(source.where);
  if (typeof source?.labelMatch === "string") filter.labelMatch = source.labelMatch;
  return filter;
}
