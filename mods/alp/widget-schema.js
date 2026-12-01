// The custom dashboards' widgets, as data: the eight widget types (their sizes, the filters or
// sources they take, what a new one starts on, and their own "Show" options), the presets (the
// Overview's first cards, which the default layouts are made of), and the default layouts. No UI.
//
// A stored widget is `{ id, type, preset?, name?, source?, show?, x, y, w, h }` (see
// `validateWidget`). A list, count or statistics widget's source is usually a saved filter,
// `{ filter: "<id>" }` (filters.js), else a search of its own ("Use only here"); an Action
// process, a Milestone, Today and a Repository list keep a source of their own. The Show options
// are the widget's. A workspace holds only its repository, board and fields, which the presets
// read (the board's statuses, the priority field). A file from before that kept the searches in
// the settings: migrate.js moves them into the widgets, then into filters, when it loads.
//
// The presets are internal now: Add widget offers the eight types, each starting on its
// `defaultFilter` or `defaultSource` (`typeWidget`). The default layouts are still laid out from
// them (`defaultLayout`, each widget on the built-in filter its preset searched, `presetFilter`),
// and migrate.js reads them to move an older file's searches.

import {
  DEFAULT_PRIORITIES,
  DEFAULT_PRIORITY_FIELD,
  DEFAULT_QUERIES,
  DEFAULT_SEARCHES,
  DEFAULT_STATUSES,
  guessRoles,
} from "./defaults.js";

/** The Overview's view id: its layouts are under `dashboards.dashboard`. */
export const OVERVIEW = "dashboard";

/** The scope key of All repos. A workspace's layout is under its name. */
export const ALL_REPOS = "*";

/** How many columns the stored grid has (dashboard-grid.js `COLUMNS.wide`). */
export const GRID_COLUMNS = 12;

/**
 * How many of those columns a quarter of the row is: the sizes below are written in quarters,
 * the 4 columns the grid had before it had 12, so they read as they always have.
 */
const QUARTER = GRID_COLUMNS / 4;

/**
 * The narrowest any widget can be made, in the 12 columns: a sixth of the row. Every type has
 * it, so the person decides when a card is too cramped (dashboard-drag.js `minCells` keeps a
 * card readable on a narrow tab).
 */
export const MIN_WIDTH = 2;

/**
 * A size as `{ w, h }` in grid cells, from one written in quarters of the row.
 * @param {number} w Quarters of the row.
 * @param {number} h Rows.
 * @returns {{ w: number, h: number }} The size, `w` in the 12 columns.
 */
const size = (w, h) => ({ w: w * QUARTER, h });

/**
 * A type's size limits. Its narrowest is `MIN_WIDTH` whatever `min` says of the width.
 * @param {[number, number]} min The smallest `[w, h]`, `w` in quarters.
 * @param {[number, number]} max The largest `[w, h]`, `w` in quarters.
 * @param {[number, number]} fallback The size a Blank widget of the type starts at, `w` in quarters.
 * @returns {{ min: object, max: object, default: object }} The limits, each a `{ w, h }` in the
 *   12 columns.
 */
const sizes = (min, max, fallback) => ({
  min: { w: MIN_WIDTH, h: min[1] },
  max: size(...max),
  default: size(...fallback),
});

/**
 * The eight widget types (config.js's WIDGET_TYPES, in that order), by type: the label Add widget
 * shows (and a widget with no name of its own, no filter and no preset is called), its size
 * limits, the kinds of filter it can draw (`filters`: "prs", "issues", "items", filters.js), the
 * inline source kinds it takes, what a new one starts on (`defaultFilter`, a built-in filter's
 * id, or `defaultSource` for a type that takes no filter; `defaultShow` on top of the Show
 * defaults), and its own "Show" options with their defaults (DashTypes, "Each type's own
 * settings"):
 *
 * - prList: `columns` (review, checks, author, repo, age), `sort` (updated, oldest, created),
 *   `rowAction` ("review" or null), `oldAfterDays` (the age turns orange after it). On a board
 *   filter it lists the board's PRs only.
 * - issueList: `groupBy` (status, milestone, assignee, label, or null), `hideGroups` (null: the
 *   statuses each workspace's board most likely means as not started or done, defaults.js
 *   `guessRoles`), `rows` (faces, pr, type, priority, since: how long a board
 *   item has been in its status), `rowAction` ("start" or null), `statuses` (null: every status;
 *   a list keeps only the open issues in those statuses, in that order, as Team in flight does),
 *   `excludeTypes` (issue types left out; null for none), `sort` (null: the source's order;
 *   "inStatus": the longest in their status first).
 * - count: `wide` (what it lists with room, 2 beside the number at span 2 by 1 row or as many as fit under
 *   it from 2 rows high: "oldest", "newest" or "none"), `redAbove` (a number, or null for never
 *   red). On a board filter it counts the board's items, and lists them by how long each has
 *   been in its status. Its number stands alone: a stored `line` (the words an older card had under it) is
 *   ignored.
 * - statistics: `by` (`{ kind: "field", field }`, `{ kind: "labelPrefix", prefix }`,
 *   `{ kind: "status" }`, `{ kind: "reviewDecision" }`, `{ kind: "assignee" }`, or null for no
 *   breakdown), `values` (the order to show them in; null for the field's own), `order`
 *   ("field" or "count"), `redWhen` (values that turn it red above 0), `chart` (how it draws the
 *   breakdown from 2 rows high: "bars", a bar per value, or "stacked", one stacked bar and a
 *   legend; at 1 row a thin strip either way). A card added from Add widget starts "stacked"
 *   (`defaultShow`); a stored one without `chart` reads "bars", as it drew before.
 * - action: `runs` (how many past runs it fetches for the "Last runs" strip at its bottom edge,
 *   from 2 rows high).
 * - milestone: nothing to show or hide: its bars (Progress, By status, and from 3 rows By type)
 *   are always there. The Show options an older Milestone listed its issues by (`groupBy`,
 *   `closed`, `labels`, `featureTypes`, `priorities`, `holdStatus`) are ignored.
 * - today: `sections` (todos, prs, issues), `done` ("untilTomorrow" or "hide").
 * - repoList: `columns` (issues, prs, checks, pushed, local), `activeOnly`.
 */
export const TYPES = {
  prList: {
    label: "PR list",
    sizes: sizes([2, 2], [4, 6], [2, 3]),
    // A board filter lists the board's PRs that match it; its issues and drafts are left out.
    filters: ["prs", "items"],
    defaultFilter: "reviews",
    sources: ["search", "board"],
    showDefaults: {
      columns: ["review", "checks", "author", "repo", "age"],
      sort: "updated",
      rowAction: "review",
      oldAfterDays: 7,
    },
  },
  issueList: {
    label: "Issue list",
    sizes: sizes([2, 2], [4, 6], [2, 3]),
    filters: ["issues", "items"],
    defaultFilter: "mine",
    sources: ["search", "board"],
    showDefaults: {
      groupBy: "status",
      hideGroups: null,
      rows: ["faces", "pr", "type", "priority"],
      rowAction: "start",
      statuses: null,
      excludeTypes: null,
      sort: null,
    },
  },
  count: {
    label: "Count card",
    sizes: sizes([1, 1], [2, 6], [1, 1]),
    // A board filter counts the board's items that match it.
    filters: ["prs", "issues", "items"],
    defaultFilter: "reviews",
    sources: ["search", "board"],
    showDefaults: { wide: "oldest", redAbove: null },
  },
  statistics: {
    label: "Statistics card",
    sizes: sizes([1, 1], [2, 6], [1, 1]),
    filters: ["prs", "issues", "items"],
    defaultFilter: "mine",
    // A new card starts stacked; a stored one without `chart` keeps its bars (the default).
    defaultShow: { by: { kind: "status" }, chart: "stacked" },
    sources: ["search", "board"],
    showDefaults: { by: null, values: null, order: "field", redWhen: [], chart: "bars" },
  },
  action: {
    label: "Action process",
    sizes: sizes([1, 1], [2, 6], [1, 1]),
    filters: [],
    defaultSource: { kind: "branches" },
    sources: ["workflow", "branches"],
    showDefaults: { runs: 10 },
  },
  milestone: {
    label: "Milestone",
    // Narrow too: under span 2 the dropdown takes the header, the Progress line shortens its words.
    sizes: sizes([1, 2], [4, 6], [2, 3]),
    filters: [],
    // No `pick` is Next, which moves on by itself.
    defaultSource: { kind: "milestone" },
    sources: ["milestone"],
    showDefaults: {},
  },
  today: {
    label: "Today",
    sizes: sizes([2, 2], [4, 4], [4, 2]),
    filters: [],
    defaultSource: { kind: "focus" },
    sources: ["focus"],
    showDefaults: { sections: ["todos", "prs", "issues"], done: "untilTomorrow" },
  },
  repoList: {
    label: "Repository list",
    sizes: sizes([2, 2], [4, 6], [4, 3]),
    filters: [],
    defaultSource: { kind: "repos" },
    sources: ["repos"],
    showDefaults: { columns: ["issues", "prs", "checks", "pushed", "local"], activeOnly: false },
  },
};

/**
 * The board fields a preset reads of a workspace: its statuses and its priority field, the
 * defaults on All repos (where a workspace preset has none until one is picked).
 * @param {object | null | undefined} ws A normalized workspace, or none.
 * @returns {{ statuses: string[], priorityField: string }}
 */
const fieldsOf = (ws) => ({
  statuses: Array.isArray(ws?.statuses) && ws.statuses.length ? ws.statuses : [...DEFAULT_STATUSES],
  priorityField: ws?.priorityField || DEFAULT_PRIORITY_FIELD,
});

/**
 * Where an account search looks: every repo in scope on All repos, the shown workspace on a
 * workspace's Overview (as your lists are narrowed to it today).
 * @param {object | null} ws The shown workspace, or null on All repos.
 * @returns {"workspace" | "all"} The Where.
 */
const accountWhere = (ws) => (ws ? "workspace" : "all");

/**
 * A search source.
 * @param {string} query The search.
 * @param {"workspace" | "all"} where Where it looks.
 * @param {object} [extra] More of the source, such as `labelMatch`.
 * @returns {{ kind: "search", query: string, where: string }} The source.
 */
const search = (query, where, extra = {}) => ({ kind: "search", query, where, ...extra });

/**
 * A workflow source: a workflow file, the branch and events its runs count from, and its checks.
 * @param {{ workflow: string, branch?: string, events?: string[], checks?: Array }} run The workflow.
 * @returns {object} The source.
 */
const workflow = ({ workflow, branch = "main", events = ["schedule"], checks = [] }) => ({
  kind: "workflow",
  workflow,
  branch,
  events: [...events],
  checks: JSON.parse(JSON.stringify(checks)),
});

/**
 * A preset: a type with its source and Show options filled in, and the size it is added at.
 * `source(config, ws)` and `show(config, ws)` take the settings and the workspace the widget
 * reads (null on All repos), for its board's statuses and its priority field; `show` answers
 * the type's defaults with the preset's own on top.
 * @param {object} preset `{ id, type, name, size: [w, h], needs?, source(config, ws),
 *   show?(config, ws) }`; `needs` is "repo" or "board" when a workspace must have one.
 * @returns {object} The preset, as PRESETS lists it.
 */
function preset({ id, type, name, size: [w, h], needs = null, source, show = () => ({}) }) {
  return {
    id,
    type,
    name,
    needs,
    size: size(w, h),
    source,
    show: (config, ws) => ({ ...JSON.parse(JSON.stringify(TYPES[type].showDefaults)), ...show(config, ws) }),
  };
}

/**
 * Every preset, by type: the Overview's first cards (their built-in searches), the two halves Red
 * checks splits into, and the ones package 16 added. Add widget no longer lists them; the default
 * layouts and migrate.js read them (see the file's header).
 */
export const PRESETS = [
  // PR list
  preset({
    id: "reviews",
    type: "prList",
    name: "Waiting for your review",
    size: [2, 3],
    source: (config, ws) => search(DEFAULT_QUERIES.review, accountWhere(ws)),
  }),
  preset({
    id: "myPrs",
    type: "prList",
    name: "Your open PRs",
    size: [2, 3],
    source: (config, ws) => search(DEFAULT_QUERIES.myPrs, accountWhere(ws)),
  }),
  preset({
    id: "openPrs",
    type: "prList",
    name: "Open PRs",
    size: [2, 4],
    needs: "repo",
    source: () => search(DEFAULT_SEARCHES.prs, "workspace"),
  }),
  preset({
    id: "waitingOnCi",
    type: "prList",
    name: "Waiting on CI",
    size: [2, 3],
    source: (config, ws) => search(DEFAULT_SEARCHES.waitingOnCi, accountWhere(ws)),
  }),
  // Issue list
  preset({
    id: "mine",
    type: "issueList",
    name: "Your issues",
    size: [2, 5],
    source: (config, ws) => search(DEFAULT_QUERIES.mine, accountWhere(ws)),
  }),
  preset({
    id: "inFlight",
    type: "issueList",
    name: "Team in flight",
    size: [2, 4],
    needs: "board",
    source: () => ({ kind: "board", filter: DEFAULT_SEARCHES.inFlight }),
    // The board source fetches every status its filter matches; the widget keeps the ones in
    // flight (guessed from the board's status names), the longest in their status first, as the
    // Team in flight card did.
    show: (config, ws) => ({
      rows: ["faces", "pr", "since"],
      statuses: guessRoles(fieldsOf(ws).statuses).inFlight,
      excludeTypes: [],
      sort: "inStatus",
    }),
  }),
  preset({
    id: "unassigned",
    type: "issueList",
    name: "Unassigned in the milestone",
    size: [2, 3],
    needs: "repo",
    source: () => search(DEFAULT_SEARCHES.unassigned, "workspace"),
    show: () => ({ groupBy: null }),
  }),
  // Count card
  preset({
    id: "triage",
    type: "count",
    name: "To triage",
    size: [1, 1],
    needs: "repo",
    source: () => search(DEFAULT_SEARCHES.triage, "workspace"),
  }),
  preset({
    id: "customer",
    type: "count",
    name: "Customer issues",
    size: [1, 1],
    needs: "repo",
    // Counts open issues with any label whose name contains `labelMatch`, ignoring case, as the
    // Customer issues tile does: the labels are looked up first, then searched.
    source: () => search("is:issue is:open", "workspace", { labelMatch: DEFAULT_SEARCHES.customer }),
  }),
  preset({
    id: "yourFailingPrs",
    type: "count",
    name: "Your failing PRs",
    size: [1, 1],
    // Red checks counted your PRs (the Your open PRs search) whose checks fail.
    source: (config, ws) => search(DEFAULT_SEARCHES.failingPrs, accountWhere(ws)),
    show: () => ({ redAbove: 0 }),
  }),
  preset({
    id: "reviewCount",
    type: "count",
    name: "Review requests",
    size: [1, 1],
    source: (config, ws) => search(DEFAULT_QUERIES.review, accountWhere(ws)),
  }),
  preset({
    id: "myPrsCount",
    type: "count",
    name: "Your open PRs",
    size: [1, 1],
    source: (config, ws) => search(DEFAULT_QUERIES.myPrs, accountWhere(ws)),
  }),
  preset({
    id: "mineCount",
    type: "count",
    name: "Assigned issues",
    size: [1, 1],
    source: (config, ws) => search(DEFAULT_QUERIES.mine, accountWhere(ws)),
  }),
  // Statistics card
  preset({
    id: "openBugs",
    type: "statistics",
    name: "Open bugs",
    size: [1, 1],
    needs: "repo",
    source: () => search(DEFAULT_SEARCHES.bugs, "workspace"),
    show: (config, ws) => ({
      by: { kind: "field", field: fieldsOf(ws).priorityField },
      values: [...DEFAULT_PRIORITIES],
    }),
  }),
  preset({
    id: "myPrsByDecision",
    type: "statistics",
    name: "Your PRs by review decision",
    size: [1, 1],
    source: (config, ws) => search(DEFAULT_QUERIES.myPrs, accountWhere(ws)),
    show: () => ({ by: { kind: "reviewDecision" } }),
  }),
  preset({
    id: "mineByStatus",
    type: "statistics",
    name: "Assigned issues by board status",
    size: [1, 1],
    source: (config, ws) => search(DEFAULT_QUERIES.mine, accountWhere(ws)),
    show: () => ({ by: { kind: "status" } }),
  }),
  // Action process
  preset({
    id: "nightly",
    type: "action",
    name: "Last night's run",
    size: [1, 1],
    needs: "repo",
    source: () => workflow({ workflow: "nightly.yml" }),
  }),
  preset({
    id: "redBranches",
    type: "action",
    name: "Red default branches",
    size: [1, 1],
    source: () => ({ kind: "branches" }),
  }),
  preset({
    id: "deploy",
    type: "action",
    name: "Deploy to prod",
    size: [1, 1],
    needs: "repo",
    source: () => workflow({ workflow: "deploy.yml", events: ["push"] }),
  }),
  preset({
    id: "release",
    type: "action",
    name: "Release",
    size: [1, 1],
    needs: "repo",
    source: () => workflow({ workflow: "release.yml", events: ["workflow_dispatch"] }),
  }),
  // Milestone: no `pick` is Next, which moves on by itself.
  preset({
    id: "milestone",
    type: "milestone",
    name: "Milestone",
    size: [2, 3],
    needs: "repo",
    source: () => ({ kind: "milestone" }),
  }),
  preset({
    id: "noMilestone",
    type: "milestone",
    name: "No milestone",
    size: [2, 3],
    needs: "repo",
    source: () => ({ kind: "milestone", pick: "" }),
  }),
  // Today: once per layout, on no default layout.
  preset({ id: "today", type: "today", name: "Today", size: [4, 2], source: () => ({ kind: "focus" }) }),
  // Repository list
  preset({ id: "repos", type: "repoList", name: "Repos", size: [4, 3], source: () => ({ kind: "repos" }) }),
];

/**
 * Whether a value names one of the eight types.
 * @param {unknown} type A stored widget's type.
 * @returns {boolean} True for a type in TYPES.
 */
const isType = (type) => typeof type === "string" && Object.prototype.hasOwnProperty.call(TYPES, type);

/** The presets by id. */
const PRESET_BY_ID = new Map(PRESETS.map((each) => [each.id, each]));

/**
 * A preset by its id.
 * @param {string | undefined} id The preset's id.
 * @returns {object | null} The preset, or null when there is none by that id.
 */
export const presetById = (id) => PRESET_BY_ID.get(id) ?? null;

/**
 * Each preset's built-in filter (filters.js `BUILTIN_FILTERS`): the one whose search its source
 * has. A preset of a type that takes no filter (an Action process, a Milestone, Today, Repos) has
 * none.
 */
const PRESET_FILTERS = Object.freeze({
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
});

/**
 * The built-in filter a preset searched.
 * @param {string | undefined} id The preset's id.
 * @returns {string | null} The filter's id, or null for a preset with a source of its own (or none).
 */
export const presetFilter = (id) =>
  typeof id === "string" && Object.hasOwn(PRESET_FILTERS, id) ? PRESET_FILTERS[id] : null;

/**
 * What a widget is called: the name you gave it, else (with the filters given) the name of the
 * filter it is on, else its preset's name, else its type's label. The name follows the filter
 * until you rename the widget.
 * @param {{ type: string, preset?: string, name?: string, source?: object }} widget The widget.
 * @param {Array<{ id: string, name: string }>} [filters] Every filter (filters.js `allFilters`).
 * @returns {string} The name.
 */
export function widgetName(widget, filters) {
  const own = typeof widget?.name === "string" ? widget.name.trim() : "";
  // A saved filter's id is a `filter` with no `kind` (filters.js `savedFilterId`, which this
  // module can't import: filters.js imports it). An inline board source's `filter` is its text.
  const source = widget?.source;
  const id = source && source.kind === undefined && typeof source.filter === "string" ? source.filter : null;
  const filtered = id && Array.isArray(filters) ? filters.find((each) => each?.id === id)?.name : null;
  return (
    own ||
    filtered ||
    presetById(widget?.preset)?.name ||
    (isType(widget?.type) ? TYPES[widget.type].label : null) ||
    "Widget"
  );
}

/**
 * A new widget of a type, as Add widget adds it: at its default size, not placed yet (`x`, `y`
 * 0, no `id`), on its type's default filter (`{ filter }`) or default source, with the type's
 * `defaultShow` (Statistics: by board status, the stacked chart) when it has one.
 * @param {string} type The widget type.
 * @returns {{ type: string, source: object, show?: object, x: number, y: number, w: number, h: number }}
 *   The widget.
 * @throws {Error} When there is no such type.
 */
export function typeWidget(type) {
  if (!isType(type)) throw new Error(`There is no widget type "${type}".`);
  const spec = TYPES[type];
  const widget = {
    type,
    source: spec.defaultFilter ? { filter: spec.defaultFilter } : JSON.parse(JSON.stringify(spec.defaultSource)),
    x: 0,
    y: 0,
    ...spec.sizes.default,
  };
  if (spec.defaultShow) widget.show = JSON.parse(JSON.stringify(spec.defaultShow));
  return widget;
}

/**
 * A widget's Show options: its type's defaults with the widget's own on top.
 * @param {{ type: string, show?: object }} widget The widget.
 * @returns {object} The options.
 */
export function showOf(widget) {
  return { ...(isType(widget?.type) ? TYPES[widget.type].showDefaults : null), ...widget?.show };
}

/**
 * A widget made from a preset, at its default size and not placed yet (`x`, `y` 0, no `id`):
 * its source and Show options read from the settings.
 * @param {string} id The preset's id.
 * @param {object} config The settings.
 * @param {object | null} ws The workspace it reads, or null on All repos.
 * @returns {{ type: string, preset: string, source: object, show: object, x: number, y: number,
 *   w: number, h: number }} The widget.
 * @throws {Error} When there is no preset by that id.
 */
export function presetWidget(id, config, ws) {
  const found = presetById(id);
  if (!found) throw new Error(`There is no widget preset "${id}".`);
  return {
    type: found.type,
    preset: found.id,
    source: found.source(config, ws),
    show: found.show(config, ws),
    x: 0,
    y: 0,
    ...found.size,
  };
}

/**
 * The key a scope's layout is stored under: "*" for All repos, else the workspace's name.
 * @param {"*" | string | { name: string }} scope All repos, a workspace's name, or the workspace.
 * @returns {string} The key.
 */
export const scopeKey = (scope) => (typeof scope === "string" ? scope : (scope?.name ?? ALL_REPOS));

/**
 * Presets laid out the way the Overview's `cardRows` lays out its cards: each row under the
 * tallest widget of the one above, its widgets sharing the width equally (a widget alone takes
 * the whole row; a number widget is never wider than its type allows), each as tall as its
 * preset. A preset left out (null) leaves its row's others the room, and an empty row goes.
 * Each widget's id is its preset's id, and its source the built-in filter its preset searched
 * (`{ filter }`), or with `inline` the preset's search itself.
 * @param {Array<Array<string | null>>} rows The rows, left first: preset ids, or null for none.
 * @param {object} config The settings.
 * @param {object | null} ws The workspace the widgets read, or null on All repos.
 * @param {boolean} inline Keep each preset's own search instead of its filter.
 * @returns {object[]} The widgets.
 */
function rowsOf(rows, config, ws, inline) {
  const widgets = [];
  let y = 0;
  for (const row of rows.map((ids) => ids.filter(Boolean)).filter((ids) => ids.length)) {
    // The row shared in whole quarters, as the 4-column grid shared it.
    const span = Math.floor(4 / row.length) * QUARTER;
    let x = 0;
    let bottom = y;
    for (const id of row) {
      const widget = presetWidget(id, config, ws);
      const filter = inline ? null : presetFilter(id);
      if (filter) widget.source = { filter };
      const w = Math.min(span, TYPES[widget.type].sizes.max.w);
      widgets.push({ id, ...widget, x, y, w });
      x += w;
      bottom = Math.max(bottom, y + widget.h);
    }
    y = bottom;
  }
  return widgets;
}

/**
 * The Overview's default layout for a scope, what Reset to default puts back. It is the Overview
 * as it was before layouts could be edited, card for card and in the same order, each widget on
 * the built-in filter its preset searched (filters.js), so it shows what the card showed:
 *
 * - All repos: Red default branches | Your failing PRs (the Red checks tile, split), Waiting for
 *   your review, Your open PRs | Your issues, Repos.
 * - A workspace: with a repository, its tiles (Open bugs, To triage, Customer issues, and Last
 *   night's run when `nightly` asks for it), then Milestone | Waiting for your review; with a
 *   board, Team in flight; then Your open PRs | Your issues. Your lists read the workspace.
 * @param {"*" | string | object} scope "*" for All repos, a workspace, or a workspace's name.
 * @param {object} config The settings.
 * @param {{ nightly?: boolean, inline?: boolean }} [options] `nightly`: put Last night's run
 *   after the workspace's tiles (migrate.js does, for a workspace whose settings named a nightly
 *   workflow). `inline`: each widget with its preset's search itself instead of the filter, as
 *   migrate.js fills an older file's searches into them.
 * @returns {object[]} The widgets, placed on the 12-column grid; [] for a workspace name the
 *   settings don't have.
 */
export function defaultLayout(scope, config, { nightly = false, inline = false } = {}) {
  if (scope === ALL_REPOS || scope == null) {
    const rows = [["redBranches", "yourFailingPrs"], ["reviews"], ["myPrs", "mine"], ["repos"]];
    return rowsOf(rows, config, null, inline);
  }
  const ws = typeof scope === "string" ? config?.workspaces?.find((each) => each.name === scope) : scope;
  if (!ws) return [];
  const tiles = ws.repo ? ["openBugs", "triage", "customer", nightly ? "nightly" : null] : [];
  return rowsOf(
    [tiles, [ws.repo ? "milestone" : null, "reviews"], [ws.board ? "inFlight" : null], ["myPrs", "mine"]],
    config,
    ws,
    inline,
  );
}

/**
 * The layout to show for a view and scope: the stored one when it was edited (its widgets of a
 * type this version doesn't know left out, and a second Today too), else the default layout.
 * Only the Overview has a default; another view without a stored layout is empty.
 * @param {object} config The settings, with `dashboards` (normalizeConfig).
 * @param {string} viewId The view, OVERVIEW for the Overview.
 * @param {"*" | string | object} scope "*" for All repos, a workspace, or a workspace's name.
 * @returns {object[]} The widgets.
 */
export function layoutFor(config, viewId, scope) {
  const stored = config?.dashboards?.[viewId]?.[scopeKey(scope)];
  if (!Array.isArray(stored)) return viewId === OVERVIEW ? defaultLayout(scope, config) : [];
  const widgets = [];
  for (const entry of stored) {
    const widget = validateWidget(entry);
    if (widget && canAdd(widgets, widget.type) && !widgets.some((each) => each.id === widget.id)) widgets.push(widget);
  }
  return widgets;
}

/** The characters a new widget id is made of. */
const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

/**
 * A new widget id, short and random ("w7k2"), that no widget in the layout has.
 * @param {Array<{ id: string } | string>} existing The layout's widgets, or their ids.
 * @param {() => number} [random] A source of numbers in [0, 1), Math.random by default.
 * @returns {string} The id.
 */
export function newWidgetId(existing, random = Math.random) {
  const taken = new Set((existing ?? []).map((each) => (typeof each === "string" ? each : each?.id)));
  for (let length = 3; ; length += 1) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      let id = "w";
      for (let i = 0; i < length; i += 1) id += ID_CHARS[Math.floor(random() * ID_CHARS.length)];
      if (!taken.has(id)) return id;
    }
  }
}

/**
 * Whether a value is a plain object, not an array or null.
 * @param {unknown} value Any value.
 * @returns {boolean} True for `{ ... }`.
 */
const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Whether a source's Where is one Alp knows: "workspace", "all", or `{ workspace: name }`.
 * @param {unknown} where The Where, or undefined for none.
 * @returns {boolean} True when it can be kept.
 */
const validWhere = (where) =>
  where === undefined ||
  where === "workspace" ||
  where === "all" ||
  (plain(where) && typeof where.workspace === "string" && where.workspace.length > 0);

/** Whether a source of each kind has the fields that kind needs. */
const SOURCE_CHECKS = {
  search: (source) => typeof source.query === "string" && validWhere(source.where),
  board: (source) => typeof source.filter === "string",
  workflow: (source) => typeof source.workflow === "string" && source.workflow.length > 0,
  branches: () => true,
  milestone: (source) => source.pick === undefined || typeof source.pick === "string",
  focus: () => true,
  repos: () => true,
};

/**
 * A widget's source, when its type takes that kind and it has what the kind needs: a saved
 * filter (`{ filter: id }`) for a type that draws filters, whether the filter is still there or
 * not (sources.js says when it is gone), or an inline source of a kind the type takes.
 * @param {string} type The widget's type.
 * @param {unknown} source The stored source.
 * @returns {object | null} A copy of the source, or null for none (a Blank widget).
 */
function validSource(type, source) {
  if (plain(source) && source.kind === undefined && typeof source.filter === "string") {
    return source.filter && TYPES[type].filters.length ? JSON.parse(JSON.stringify(source)) : null;
  }
  if (!plain(source) || !TYPES[type].sources.includes(source.kind)) return null;
  if (source.workspace !== undefined && typeof source.workspace !== "string") return null;
  return SOURCE_CHECKS[source.kind](source) ? JSON.parse(JSON.stringify(source)) : null;
}

/**
 * A stored widget as Alp draws it, or null when it can't be drawn: not an object, a type this
 * version doesn't know (normalizeDashboards keeps those in the file), or no id. Its cell and size
 * are whole numbers kept within its type's limits and the 12 columns; a name that is empty, a
 * source its type doesn't take (or that lacks what its kind needs) and a Show that isn't an
 * object are left out, so a widget with a bad source is a Blank one.
 * @param {unknown} raw One entry of a stored layout.
 * @returns {object | null} `{ id, type, preset?, name?, source?, show?, x, y, w, h }`, or null.
 */
export function validateWidget(raw) {
  if (!plain(raw) || !isType(raw.type)) return null;
  if (typeof raw.id !== "string" || !raw.id) return null;
  const { min, max } = TYPES[raw.type].sizes;
  const whole = (value, fallback) => (Number.isFinite(value) ? Math.round(value) : fallback);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const w = clamp(whole(raw.w, min.w), min.w, Math.min(max.w, GRID_COLUMNS));
  const h = clamp(whole(raw.h, min.h), min.h, max.h);
  const widget = {
    id: raw.id,
    type: raw.type,
    x: clamp(whole(raw.x, 0), 0, GRID_COLUMNS - w),
    y: Math.max(0, whole(raw.y, 0)),
    w,
    h,
  };
  if (typeof raw.preset === "string" && raw.preset) widget.preset = raw.preset;
  if (typeof raw.name === "string" && raw.name.trim()) widget.name = raw.name.trim();
  const source = validSource(raw.type, raw.source);
  if (source) widget.source = source;
  if (plain(raw.show)) widget.show = JSON.parse(JSON.stringify(raw.show));
  return widget;
}

/**
 * Whether a widget of a type can be added to a layout (D5): any type can be added more than
 * once, except Today, once per layout. A type this version doesn't know can't be added.
 * @param {Array<{ type: string }>} layout The layout's widgets.
 * @param {string} type The type to add.
 * @returns {boolean} True when it can be added.
 */
export function canAdd(layout, type) {
  if (!isType(type)) return false;
  return type !== "today" || !(layout ?? []).some((widget) => widget?.type === "today");
}
