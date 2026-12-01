// Moves the settings a file kept before every widget and view carried its own into those widgets
// and views, then drops them; then moves the searches the widgets and Table views carry into the
// filter library (filters.js). No UI, no Herdr: it takes the parsed file and gives back a new one.
//
// Until then the account kept your lists' searches (`queries`), and each workspace the searches
// and choices its Overview cards and its Board read: `queries` (triage, an old Open PRs), `bugs`
// (the search, the priority field and the priorities), `customer.labelMatch`, `nightly`,
// `inFlight` (its statuses, excluded types and filter), `mineHidden`, `spotlight` (the Milestone's
// labels, feature types and on-hold status, which chose what its issue list showed: the Milestone
// draws bars now, so they go with nothing to carry) and `boardView` (the Board's filter and columns).
// What changes, in this order:
//
//   1. Each scope of the Overview with no saved layout (All repos, each workspace), when one of
//      those keys it reads differs from what the built-in default would give, gets its default
//      layout written out, the searches and choices filled in from those keys: so it looks the
//      same, and from then on it is a saved layout like any other.
//   2. Every saved layout's Team in flight and Issue list widgets that name no statuses or hidden
//      groups of their own get the workspace's (when they differ from the default they would fall
//      back on).
//   3. A workspace's `boardView` goes into the Board views that showed it: each one kept to that
//      workspace, and the starting Board (and any Board view that shows the workspace on show),
//      which takes the first workspace's tuned filter; another workspace tuned differently gets a
//      Board view of its own, kept to it, after the starting Board.
//   4. `bugs.priorityField` becomes the workspace's `priorityField`.
//   5. The old keys go (and an older file's unused `notStarted`).
//
// Then the searches move into filters (F2, `migrateFilters`), once: in a file with no `filters`
// yet, every saved layout's list, count and statistics widget and every Table view whose source
// is a search (or board filter) of its own points at a filter instead. A search equal to one of
// Alp's built-in filters points at that one; any other becomes one of your filters, named after
// its widget ("To triage · Herdr core") or its view, the same search shared by one filter. The
// file then has `filters` (empty when every search was Alp's), which marks the move done, so a
// search kept on a widget afterwards ("Use only here") stays there. Board views keep their filter
// in `boardView`, as the Board reads it, and are left as they are.
//
// A file without any of those keys and searches comes back unchanged, so it runs on every load
// (config.js `normalizeConfig`) and the file is written once, after the first (main.js
// `loadSettings`), the old one kept as settings.json.bak.

import {
  DEFAULT_BOARD_VIEW,
  DEFAULT_PRIORITIES,
  DEFAULT_QUERIES,
  DEFAULT_SEARCHES,
  DEFAULT_STATUSES,
  guessRoles,
} from "./defaults.js";
import { BUILTIN_FILTERS, filterFromSource, normalizeFilters, returnsFor, uniqueFilterName } from "./filters.js";
import { normalizeViews, uniqueName } from "./views.js";
import { UNITS } from "./dashboard-grid.js";
import { ALL_REPOS, OVERVIEW, TYPES, defaultLayout, presetFilter, widgetName } from "./widget-schema.js";

/**
 * The settings key that says the stored layouts' `x` and `w` are in 120ths of the row (`gridUnits:
 * 120`). A file without it has them in the 4 columns every dashboard had before (`migrateGrid`).
 */
export const GRID_KEY = "gridUnits";

/**
 * The key a build that was never released wrote for layouts on 12 columns (`gridColumns: 12`):
 * read, then replaced by `GRID_KEY`.
 */
const TWELVE_KEY = "gridColumns";

/** The keys a workspace no longer has, each moved into widgets or views first. */
export const OLD_WORKSPACE_KEYS = Object.freeze([
  "queries",
  "bugs",
  "customer",
  "nightly",
  "inFlight",
  "mineHidden",
  "spotlight",
  "boardView",
  "notStarted",
]);

/** The keys the account no longer has: your lists' searches, now in the list widgets. */
export const OLD_ACCOUNT_KEYS = Object.freeze(["queries"]);

/** What a workspace's in-flight statuses and hidden statuses were when its file left them out. */
const OLD_IN_FLIGHT = Object.freeze(["In Progress", "In Review"]);
const OLD_MINE_HIDDEN = Object.freeze(["New", "Done"]);

/** The starting Board's id. */
const STARTING_BOARD = "board";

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
 * A list setting: the value when it is a list of strings, else the fallback.
 * @param {unknown} value The stored value.
 * @param {readonly string[]} fallback The default.
 * @returns {string[]} A new list.
 */
const strings = (value, fallback) =>
  Array.isArray(value) && value.every((each) => typeof each === "string") ? [...value] : [...fallback];

/**
 * Whether two lists hold the same strings in the same order.
 * @param {string[]} one A list.
 * @param {readonly string[]} other Another list.
 * @returns {boolean}
 */
const sameList = (one, other) => one.length === other.length && one.every((each, index) => each === other[index]);

/**
 * Whether a parsed file still has a key this module moves: in its account, or in a workspace.
 * @param {object} raw The parsed file, in the workspaces shape.
 * @returns {boolean}
 */
export function needsMigration(raw) {
  if (!plain(raw)) return false;
  if (plain(raw.account) && OLD_ACCOUNT_KEYS.some((key) => key in raw.account)) return true;
  return (Array.isArray(raw.workspaces) ? raw.workspaces : []).some(
    (ws) => plain(ws) && OLD_WORKSPACE_KEYS.some((key) => key in ws),
  );
}

/**
 * One workspace as the old settings read it: every old key filled in from the old defaults, the
 * name made as config.js makes it, and its board's statuses.
 * @param {object} raw The workspace as the file holds it.
 * @returns {object} `{ name, repo, board, statuses, queries, bugs, customer, nightly, inFlight,
 *   mineHidden, boardView }` (`spotlight` is dropped with nothing read from it).
 */
function legacyWorkspace(raw) {
  const repo = typeof raw.repo === "string" && /^[^/\s]+\/[^/\s]+$/.test(raw.repo) ? raw.repo : null;
  const board = raw.board?.owner && Number.isInteger(raw.board?.number) ? raw.board : null;
  const bugs = plain(raw.bugs) ? raw.bugs : {};
  const inFlight = plain(raw.inFlight) ? raw.inFlight : {};
  const boardView = plain(raw.boardView) ? raw.boardView : {};
  const queries = plain(raw.queries) ? raw.queries : {};
  const text = (value, fallback) => (typeof value === "string" ? value : fallback);
  return {
    name: String(raw.name ?? "").trim() || board?.title || repo?.split("/")[1] || "Workspace",
    repo,
    board,
    statuses: strings(raw.statuses, DEFAULT_STATUSES),
    queries: {
      triage: text(queries.triage, DEFAULT_SEARCHES.triage),
      prs: typeof queries.prs === "string" ? queries.prs : null,
    },
    bugs: {
      query: text(bugs.query, DEFAULT_SEARCHES.bugs),
      priorityField: text(bugs.priorityField, null),
      priorities: strings(bugs.priorities, DEFAULT_PRIORITIES),
    },
    customer: { labelMatch: text(raw.customer?.labelMatch, DEFAULT_SEARCHES.customer) },
    nightly: raw.nightly?.workflow ? { branch: "main", events: ["schedule"], checks: [], ...copy(raw.nightly) } : null,
    inFlight: {
      statuses: strings(inFlight.statuses, OLD_IN_FLIGHT),
      excludeTypes: strings(inFlight.excludeTypes, []),
      filter: typeof inFlight.filter === "string" ? inFlight.filter : null,
    },
    mineHidden: strings(raw.mineHidden, OLD_MINE_HIDDEN),
    boardView: {
      query: text(boardView.query, DEFAULT_BOARD_VIEW.query),
      statuses: strings(boardView.statuses, DEFAULT_BOARD_VIEW.statuses),
    },
  };
}

/**
 * Every workspace as the old settings read it, its name made unique as config.js makes it.
 * @param {unknown[]} workspaces The file's workspaces.
 * @returns {Array<object | null>} One per entry, null for an entry that isn't an object.
 */
function legacyWorkspaces(workspaces) {
  const seen = new Set();
  return workspaces.map((raw) => {
    if (!plain(raw)) return null;
    const ws = legacyWorkspace(raw);
    let name = ws.name;
    for (let n = 2; seen.has(name); n += 1) name = `${ws.name} ${n}`;
    seen.add(name);
    return { ...ws, name };
  });
}

/**
 * The account's three searches as the old settings read them.
 * @param {object} account The file's account.
 * @returns {{ review: string, mine: string, myPrs: string }}
 */
function legacyQueries(account) {
  const queries = plain(account?.queries) ? account.queries : {};
  const pick = (key) => (typeof queries[key] === "string" ? queries[key] : DEFAULT_QUERIES[key]);
  return { review: pick("review"), mine: pick("mine"), myPrs: pick("myPrs") };
}

/**
 * The statuses a workspace hid from your issues, when that differs from what Alp now guesses
 * from its board's statuses; null when it is the same (or the workspace has no board, where no
 * issue has a status).
 * @param {object} ws The workspace, from `legacyWorkspace`.
 * @returns {string[] | null}
 */
const tunedHidden = (ws) =>
  ws.board && !sameList(ws.mineHidden, guessRoles(ws.statuses).mineHidden) ? ws.mineHidden : null;

/**
 * Whether a workspace's old keys draw its Overview any differently from the built-in defaults:
 * the keys its repository's widgets read when it has one, and its board's when it has one.
 * @param {object} ws The workspace, from `legacyWorkspace`.
 * @returns {boolean}
 */
function workspaceTuned(ws) {
  const repoTuned =
    ws.queries.triage !== DEFAULT_SEARCHES.triage ||
    (ws.queries.prs !== null && ws.queries.prs !== DEFAULT_SEARCHES.prs) ||
    ws.bugs.query !== DEFAULT_SEARCHES.bugs ||
    !sameList(ws.bugs.priorities, DEFAULT_PRIORITIES) ||
    ws.customer.labelMatch !== DEFAULT_SEARCHES.customer ||
    Boolean(ws.nightly);
  const boardTuned =
    (ws.inFlight.filter !== null && ws.inFlight.filter !== DEFAULT_SEARCHES.inFlight) ||
    !sameList(ws.inFlight.statuses, guessRoles(ws.statuses).inFlight) ||
    ws.inFlight.excludeTypes.length > 0 ||
    tunedHidden(ws) !== null;
  return (Boolean(ws.repo) && repoTuned) || (Boolean(ws.board) && boardTuned);
}

/**
 * The account's searches differ from the built-in ones.
 * @param {{ review: string, mine: string, myPrs: string }} queries From `legacyQueries`.
 * @returns {boolean}
 */
const accountTuned = (queries) => Object.keys(DEFAULT_QUERIES).some((key) => queries[key] !== DEFAULT_QUERIES[key]);

/**
 * A default layout's widget with the old keys' searches and choices in place of the built-in
 * ones, by the preset it came from.
 * @param {object} widget The widget, from `defaultLayout`.
 * @param {object | null} ws The layout's workspace, from `legacyWorkspace`; null on All repos.
 * @param {{ review: string, mine: string, myPrs: string }} queries The account's searches.
 * @returns {object} A new widget.
 */
function withOldSearch(widget, ws, queries) {
  const next = copy(widget);
  const setQuery = (query) => (next.source = { ...next.source, query });
  switch (widget.preset) {
    case "reviews":
    case "reviewCount":
      setQuery(queries.review);
      break;
    case "myPrs":
    case "myPrsCount":
    case "myPrsByDecision":
      setQuery(queries.myPrs);
      break;
    case "yourFailingPrs":
      setQuery(`${queries.myPrs} status:failure`);
      break;
    case "mine":
    case "mineCount":
    case "mineByStatus":
      setQuery(queries.mine);
      break;
    default:
      break;
  }
  if (!ws) return next;
  switch (widget.preset) {
    case "openPrs":
      setQuery(ws.queries.prs ?? DEFAULT_SEARCHES.prs);
      break;
    case "triage":
      setQuery(ws.queries.triage);
      break;
    case "customer":
      next.source = { ...next.source, labelMatch: ws.customer.labelMatch };
      break;
    case "openBugs":
      setQuery(ws.bugs.query);
      next.show = {
        ...next.show,
        by: { kind: "field", field: ws.bugs.priorityField ?? next.show?.by?.field ?? "Priority" },
        values: [...ws.bugs.priorities],
      };
      break;
    case "nightly":
      if (ws.nightly) next.source = nightlySource(ws.nightly);
      break;
    case "inFlight":
      next.source = { ...next.source, filter: ws.inFlight.filter ?? DEFAULT_SEARCHES.inFlight };
      next.show = { ...next.show, statuses: [...ws.inFlight.statuses], excludeTypes: [...ws.inFlight.excludeTypes] };
      break;
    default:
      break;
  }
  return next;
}

/**
 * A workflow source from a workspace's old `nightly` settings.
 * @param {{ workflow: string, branch?: string, events?: string[], checks?: object[] }} nightly The settings.
 * @returns {object} The source.
 */
const nightlySource = (nightly) => ({
  kind: "workflow",
  workflow: nightly.workflow,
  branch: nightly.branch || "main",
  events: [...(nightly.events?.length ? nightly.events : ["schedule"])],
  checks: copy(nightly.checks ?? []),
});

/**
 * The workspace a stored widget reads: the one its source names, else the layout's.
 * @param {object} widget The stored widget.
 * @param {string} key The layout's scope key: "*" or a workspace's name.
 * @param {Map<string, object>} byName The workspaces, from `legacyWorkspace`, by name.
 * @returns {object | null}
 */
function widgetWorkspace(widget, key, byName) {
  const named = widget.source?.workspace ?? widget.source?.where?.workspace;
  const name = typeof named === "string" && named ? named : key === ALL_REPOS ? null : key;
  return name ? (byName.get(name) ?? null) : null;
}

/**
 * Step 2: a stored widget with the workspace's statuses filled into its Show where it names none
 * of its own and the workspace's differ from what it would fall back on: Team in flight's
 * statuses and excluded types, an Issue list's hidden statuses (on All repos, every board's
 * together).
 * @param {object} widget The stored widget.
 * @param {string} key The layout's scope key.
 * @param {Map<string, object>} byName The workspaces, from `legacyWorkspace`, by name.
 * @param {object[]} all The workspaces, from `legacyWorkspace`.
 * @returns {object} The widget, a new one when its Show changed.
 */
function withOldShow(widget, key, byName, all) {
  if (!plain(widget)) return widget;
  const ws = widgetWorkspace(widget, key, byName);
  const own = plain(widget.show) ? widget.show : {};
  const fill = {};
  if (widget.type === "issueList" && widget.preset === "inFlight" && ws?.board) {
    if (own.statuses === undefined && !sameList(ws.inFlight.statuses, guessRoles(ws.statuses).inFlight)) {
      fill.statuses = [...ws.inFlight.statuses];
    }
    if (own.excludeTypes === undefined && ws.inFlight.excludeTypes.length) {
      fill.excludeTypes = [...ws.inFlight.excludeTypes];
    }
  }
  const groupBy = own.groupBy === undefined ? "status" : own.groupBy;
  const keepsStatuses = Array.isArray(own.statuses) || Array.isArray(fill.statuses);
  const hides = own.hideGroups === undefined || own.hideGroups === null;
  if (widget.type === "issueList" && groupBy === "status" && hides && !keepsStatuses) {
    const boards = ws ? [ws] : all.filter((each) => each?.board);
    if (boards.some((each) => tunedHidden(each))) {
      fill.hideGroups = [...new Set(boards.flatMap((each) => each.mineHidden))];
    }
  }
  return Object.keys(fill).length ? { ...widget, show: { ...own, ...fill } } : widget;
}

/**
 * Step 3: the Board views with each workspace's tuned `boardView` laid into them, as the parts
 * (`query`, `statuses`) they didn't have of their own; and for a workspace whose tuned filter the
 * starting Board couldn't take (it took another's), a Board view of its own, kept to it.
 * @param {object[]} views The views (views.js `normalizeViews`).
 * @param {object[]} workspaces The workspaces, from `legacyWorkspace`.
 * @returns {{ views: object[], changed: boolean }}
 */
function withBoardViews(views, workspaces) {
  const tuned = workspaces.filter(
    (ws) =>
      ws?.board && (ws.boardView.query.trim() !== DEFAULT_BOARD_VIEW.query || !sameList(ws.boardView.statuses, [])),
  );
  if (!tuned.length) return { views, changed: false };
  const next = copy(views);
  let changed = false;
  /**
   * Lays a workspace's filter into a view, in the parts the view has none of.
   * @param {object} view The Board view; changed in place.
   * @param {object} ws The workspace.
   * @returns {void}
   */
  const fill = (view, ws) => {
    const own = plain(view.boardView) ? view.boardView : {};
    const merged = { ...own };
    if (typeof own.query !== "string") merged.query = ws.boardView.query;
    if (!Array.isArray(own.statuses)) merged.statuses = [...ws.boardView.statuses];
    if (JSON.stringify(merged) !== JSON.stringify(view.boardView)) {
      view.boardView = merged;
      changed = true;
    }
  };
  const boards = next.filter((view) => view.layout === "board");
  for (const view of boards.filter((each) => each.workspace)) {
    const ws = tuned.find((each) => each.name === view.workspace);
    if (ws) fill(view, ws);
  }
  const roaming = boards.filter((view) => !view.workspace);
  const first = tuned[0];
  for (const view of roaming) fill(view, first);
  // Another workspace tuned its board differently: the starting Board shows the first one's
  // filter now, so it gets a Board view of its own with its filter.
  const starting = next.findIndex((view) => view.id === STARTING_BOARD && view.layout === "board" && !view.workspace);
  if (starting >= 0) {
    const shown = next[starting].boardView;
    const same = (ws) => ws.boardView.query === shown.query && sameList(ws.boardView.statuses, shown.statuses ?? []);
    let at = starting + 1;
    for (const ws of tuned.slice(1)) {
      if (same(ws) || boards.some((view) => view.workspace === ws.name)) continue;
      const ids = new Set(next.map((view) => view.id));
      let n = 1;
      while (ids.has(`board${n}`)) n += 1;
      next.splice(at, 0, {
        id: `board${n}`,
        name: uniqueName(next, `${ws.name} board`),
        layout: "board",
        workspace: ws.name,
        boardView: { query: ws.boardView.query, statuses: [...ws.boardView.statuses] },
      });
      at += 1;
      changed = true;
    }
  }
  return { views: next, changed };
}

/**
 * The parsed file with the old settings moved into widgets and views and then dropped (steps 1
 * to 5 of the file's header). A file without them comes back as it is.
 * @param {object} raw The parsed file, in the workspaces shape (config.js upgrades the one-repo
 *   shape first).
 * @returns {{ raw: object, changed: boolean }} `raw`: a new object when anything changed, else the
 *   one given; `changed`: whether it did.
 */
export function migrateSearches(raw) {
  if (!needsMigration(raw)) return { raw, changed: false };
  const next = copy(raw);
  const rawWorkspaces = Array.isArray(next.workspaces) ? next.workspaces : [];
  const legacy = legacyWorkspaces(rawWorkspaces);
  const workspaces = legacy.filter(Boolean);
  const byName = new Map(workspaces.map((ws) => [ws.name, ws]));
  const queries = legacyQueries(next.account);
  const views = normalizeViews(next.views);
  const dashboards = plain(next.dashboards) ? next.dashboards : {};

  // 1. The Overview's default layouts that the old keys change, written out.
  const overview = views.find((view) => view.id === OVERVIEW && view.layout === "dashboard");
  if (overview) {
    const layouts = plain(dashboards[OVERVIEW]) ? dashboards[OVERVIEW] : {};
    const scopes = overview.switch === false ? [ALL_REPOS] : [ALL_REPOS, ...workspaces.map((ws) => ws.name)];
    const fields = (ws) => ({
      name: ws.name,
      repo: ws.repo,
      board: ws.board,
      statuses: ws.statuses,
      priorityField: ws.bugs.priorityField ?? "Priority",
    });
    const config = { account: {}, workspaces: workspaces.map(fields) };
    for (const key of scopes) {
      if (Array.isArray(layouts[key])) continue;
      const ws = key === ALL_REPOS ? null : byName.get(key);
      const tuned =
        accountTuned(queries) || (ws ? workspaceTuned(ws) : workspaces.some((each) => tunedHidden(each) !== null));
      if (!tuned) continue;
      const scope = ws ? fields(ws) : ALL_REPOS;
      // The presets' searches themselves: the old keys' go into them, and migrateFilters then
      // points each at a filter.
      const widgets = defaultLayout(scope, config, { nightly: Boolean(ws?.nightly), inline: true });
      layouts[key] = widgets.map((widget) => withOldSearch(widget, ws, queries));
    }
    if (Object.keys(layouts).length) dashboards[OVERVIEW] = layouts;
  }

  // 2. Every saved layout's widgets take the statuses and choices they fell back on.
  for (const scopesOfView of Object.values(dashboards)) {
    if (!plain(scopesOfView)) continue;
    for (const [key, widgets] of Object.entries(scopesOfView)) {
      if (Array.isArray(widgets))
        scopesOfView[key] = widgets.map((widget) => withOldShow(widget, key, byName, workspaces));
    }
  }
  if (Object.keys(dashboards).length) next.dashboards = dashboards;

  // 3. The Board's filter goes into the Board views.
  const boarded = withBoardViews(views, workspaces);
  if (boarded.changed) next.views = boarded.views;

  // 4 and 5. The priority field moves to the workspace; the old keys go.
  rawWorkspaces.forEach((ws, index) => {
    if (!plain(ws)) return;
    const field = legacy[index]?.bugs.priorityField;
    if (typeof ws.priorityField !== "string" && typeof field === "string" && field.trim()) {
      ws.priorityField = field.trim();
    }
    for (const key of OLD_WORKSPACE_KEYS) delete ws[key];
  });
  if (plain(next.account)) for (const key of OLD_ACCOUNT_KEYS) delete next.account[key];
  return { raw: next, changed: true };
}

/**
 * The parsed file with its stored layouts in 120ths of the row: in a file without
 * `gridUnits: 120`, every saved widget's `x` and `w` times 30 (they were in 4 columns, a quarter
 * of the row each), or times 10 in one with `gridColumns: 12` (a build that was never released),
 * rows and heights as they are, so every card keeps its place and size; then `gridUnits: 120`
 * (and no `gridColumns`), so it happens once. The layouts are found whatever their view and
 * scope, a widget of a type this Alp doesn't know too. The dashboards keep their column count:
 * one that never picked has 4, as before (dashboard-grid.js `DEFAULT_COLUMNS`).
 * @param {object} raw The parsed file, in the workspaces shape.
 * @returns {{ raw: object, changed: boolean }} `raw`: a new object with `gridUnits: 120` when a
 *   layout moved or the old key went, else the one given (a file with no saved widget gains the
 *   key when a layout is written, config.js); `changed`: whether anything did, so the file is
 *   written once.
 */
export function migrateGrid(raw) {
  if (!plain(raw) || raw[GRID_KEY] === UNITS) return { raw, changed: false };
  const scale = raw[TWELVE_KEY] === 12 ? UNITS / 12 : UNITS / 4;
  let changed = Object.hasOwn(raw, TWELVE_KEY);
  /**
   * One stored widget in 120ths.
   * @param {unknown} entry The stored entry.
   * @returns {unknown} A new widget, or the entry as it is when it has no whole `x` and `w`.
   */
  const widened = (entry) => {
    if (!plain(entry) || !Number.isInteger(entry.x) || !Number.isInteger(entry.w)) return entry;
    changed = true;
    return { ...entry, x: entry.x * scale, w: entry.w * scale };
  };
  const { [TWELVE_KEY]: _twelve, ...rest } = raw;
  const next = { ...rest, [GRID_KEY]: UNITS };
  if (plain(raw.dashboards)) {
    next.dashboards = Object.fromEntries(
      Object.entries(raw.dashboards).map(([viewId, scopes]) => [
        viewId,
        plain(scopes)
          ? Object.fromEntries(
              Object.entries(scopes).map(([key, widgets]) => [
                key,
                Array.isArray(widgets) ? widgets.map(widened) : widgets,
              ]),
            )
          : scopes,
      ]),
    );
  }
  return changed ? { raw: next, changed } : { raw, changed: false };
}

/**
 * Whether a parsed file holds a saved layout with a widget in it.
 * @param {object} raw The parsed file.
 * @returns {boolean}
 */
const hasLayouts = (raw) =>
  plain(raw?.dashboards) &&
  Object.values(raw.dashboards).some(
    (scopes) => plain(scopes) && Object.values(scopes).some((widgets) => Array.isArray(widgets) && widgets.length),
  );

/**
 * The parsed file marked as having its layouts in 120ths (`gridUnits: 120`) when it holds a saved
 * layout, and without the mark when it holds none (there is nothing it would say); never with the
 * old `gridColumns`. For a file whose layouts are in 120ths already, as one about to be written is.
 * @param {object} next The file; changed in place.
 * @returns {object} `next`.
 */
export function markGrid(next) {
  if (hasLayouts(next)) next[GRID_KEY] = UNITS;
  else delete next[GRID_KEY];
  delete next[TWELVE_KEY];
  return next;
}

/**
 * The parsed file with everything an older Alp kept moved: its layouts into 120ths of the row
 * (`migrateGrid`), the old settings into the widgets and views (`migrateSearches`), then the
 * widgets' and Table views' searches into filters (`migrateFilters`). A file with nothing to
 * move comes back as it is; one that moved anything has `gridUnits: 120` when it holds a layout.
 * @param {object} raw The parsed file, in the workspaces shape (config.js upgrades the one-repo
 *   shape first).
 * @returns {{ raw: object, changed: boolean }} `raw`: a new object when anything changed, else the
 *   one given; `changed`: whether it did, so the file is written once.
 */
export function migrateSettings(raw) {
  // The grid first: the layouts the moves below write are in 120ths already.
  const grid = migrateGrid(raw);
  const searches = migrateSearches(grid.raw);
  const filters = migrateFilters(searches.raw);
  const changed = grid.changed || searches.changed || filters.changed;
  // A file the moves wrote layouts into says they are in 120ths.
  const out = changed && filters.raw[GRID_KEY] !== UNITS ? markGrid({ ...filters.raw }) : filters.raw;
  return { raw: out, changed };
}

/**
 * A search or filter in one normal spacing, to compare two.
 * @param {unknown} text The search.
 * @returns {string}
 */
const squash = (text) =>
  String(text ?? "")
    .trim()
    .replace(/\s+/g, " ");

/**
 * Plain data written the same way whatever its keys' order, to compare two values.
 * @param {unknown} value Any JSON data.
 * @returns {string}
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
 * Whether a source is a search or board filter of its own that a widget of this type (or a Table
 * view, "table") could take from a filter instead.
 * @param {unknown} source The stored source.
 * @param {string} type The widget's type, or "table".
 * @returns {boolean}
 */
function inlineSearch(source, type) {
  if (!plain(source) || !returnsFor(type).length) return false;
  if (type !== "table" && !TYPES[type].sources.includes(source.kind)) return false;
  if (source.kind === "search") return typeof source.query === "string" && squash(source.query) !== "";
  if (source.kind === "board") return typeof source.filter === "string";
  return false;
}

/**
 * Every search of its own a file's saved layouts and Table views hold, in the file's order.
 * @param {object} raw The parsed file.
 * @returns {Array<{ type: string, source: object, key: string, label: string, preset: string | null,
 *   set: (source: object) => void }>} Each one, with where it is and how to point it elsewhere.
 */
function inlineSearches(raw) {
  const found = [];
  const dashboards = plain(raw?.dashboards) ? raw.dashboards : {};
  for (const scopes of Object.values(dashboards)) {
    if (!plain(scopes)) continue;
    for (const [key, widgets] of Object.entries(scopes)) {
      if (!Array.isArray(widgets)) continue;
      for (const widget of widgets) {
        if (!plain(widget) || !Object.hasOwn(TYPES, widget.type) || !inlineSearch(widget.source, widget.type)) continue;
        found.push({
          type: widget.type,
          source: widget.source,
          key,
          label: `${widgetName(widget)} · ${key === ALL_REPOS ? "All repos" : key}`,
          preset: typeof widget.preset === "string" ? widget.preset : null,
          set: (source) => (widget.source = source),
        });
      }
    }
  }
  for (const view of Array.isArray(raw?.views) ? raw.views : []) {
    if (!plain(view) || view.layout !== "table" || !inlineSearch(view.source, "table")) continue;
    const name = typeof view.name === "string" && view.name.trim() ? view.name.trim() : "Table";
    found.push({
      type: "table",
      source: view.source,
      key: ALL_REPOS,
      label: name,
      preset: null,
      set: (source) => (view.source = source),
    });
  }
  return found;
}

/**
 * Whether a file's saved layouts or Table views hold a search of their own (config.js marks
 * such a file as moved when it writes one, so the search stays there).
 * @param {object} raw The parsed file.
 * @returns {boolean}
 */
export const hasInlineSearches = (raw) => inlineSearches(raw).length > 0;

/**
 * Where a search looks on a layout, as sources.js reads it: its Where, else the layout's
 * ("all" on All repos, "workspace" on a workspace's); a workspace named that is the layout's own
 * reads as "workspace".
 * @param {unknown} where The source's or filter's Where.
 * @param {string} key The layout's scope key.
 * @returns {unknown}
 */
function whereOn(where, key) {
  const given = where ?? (key === ALL_REPOS ? "all" : "workspace");
  return plain(given) && key !== ALL_REPOS && given.workspace === key ? "workspace" : given;
}

/**
 * The board a board filter reads on a layout: the workspace it names, else the layout's.
 * @param {string | undefined} workspace The workspace it names.
 * @param {string} key The layout's scope key.
 * @returns {string | null}
 */
const boardOn = (workspace, key) => workspace ?? (key === ALL_REPOS ? null : key);

/**
 * A label match as sources.js compares it.
 * @param {unknown} match The `labelMatch`.
 * @returns {string | null}
 */
const labelOf = (match) => (typeof match === "string" ? match.trim().toLowerCase() : null);

/**
 * Whether an inline source finds what a filter finds on a layout.
 * @param {object} source The inline source.
 * @param {object} filter A filter.
 * @param {string} key The layout's scope key.
 * @returns {boolean}
 */
function sameAs(source, filter, key) {
  if (filter.returns === "items") {
    return (
      source.kind === "board" &&
      squash(source.filter) === squash(filter.board.filter) &&
      boardOn(source.workspace, key) === boardOn(filter.board.workspace, key)
    );
  }
  return (
    source.kind === "search" &&
    squash(source.query) === squash(filter.query) &&
    labelOf(source.labelMatch) === labelOf(filter.labelMatch) &&
    canonical(whereOn(source.where, key)) === canonical(whereOn(filter.where, key))
  );
}

/**
 * The built-in filter an inline search equals, if any: the one its preset searched first, then
 * any other its widget can draw.
 * @param {{ type: string, source: object, key: string, preset: string | null }} found The search.
 * @returns {object | null} The built-in.
 */
function builtinFor(found) {
  const takes = returnsFor(found.type);
  const first = presetFilter(found.preset);
  const ordered = [...BUILTIN_FILTERS].sort((a, b) => (b.id === first) - (a.id === first));
  return ordered.find((filter) => takes.includes(filter.returns) && sameAs(found.source, filter, found.key)) ?? null;
}

/**
 * One of your filters made from a tuned search. Where its preset's built-in follows the view (or
 * keeps to the workspace) and the search looks where that would, the filter does the same, so
 * the same search on All repos and on a workspace is one filter.
 * @param {{ type: string, source: object, key: string, label: string, preset: string | null }} found The search.
 * @returns {object} The filter, without an id.
 */
function ownFilter(found) {
  const filter = filterFromSource(found.source, found.label, found.type);
  const base = BUILTIN_FILTERS.find((each) => each.id === presetFilter(found.preset));
  if (!base || base.returns !== filter.returns) return filter;
  if (filter.returns === "items") {
    if (boardOn(filter.board.workspace, found.key) === boardOn(base.board.workspace, found.key)) {
      if (base.board.workspace === undefined) delete filter.board.workspace;
      else filter.board.workspace = base.board.workspace;
    }
  } else if (canonical(whereOn(filter.where, found.key)) === canonical(whereOn(base.where, found.key))) {
    if (base.where === undefined) delete filter.where;
    else filter.where = copy(base.where);
  }
  return filter;
}

/**
 * What makes two filters the same search, whatever they are called.
 * @param {object} filter A filter.
 * @returns {string}
 */
const searchKey = (filter) =>
  canonical({
    returns: filter.returns,
    query: filter.query === undefined ? undefined : squash(filter.query),
    where: filter.where,
    labelMatch: filter.labelMatch === undefined ? undefined : labelOf(filter.labelMatch),
    board: filter.board ? { filter: squash(filter.board.filter), workspace: filter.board.workspace } : undefined,
  });

/**
 * F2: the parsed file with every saved layout's and Table view's search of its own pointing at a
 * filter instead (see the file's header). Runs once: a file that has `filters` already, or holds
 * no such search, comes back as it is.
 * @param {object} raw The parsed file, in the workspaces shape, its old settings moved
 *   (`migrateSearches`).
 * @returns {{ raw: object, changed: boolean }} `raw`: a new object with `filters` when anything
 *   moved, else the one given; `changed`: whether it did.
 */
export function migrateFilters(raw) {
  if (!plain(raw) || Array.isArray(raw.filters) || !hasInlineSearches(raw)) return { raw, changed: false };
  const next = copy(raw);
  const filters = [];
  const byKey = new Map();
  let n = 1;
  for (const found of inlineSearches(next)) {
    const builtin = builtinFor(found);
    if (builtin) {
      found.set({ filter: builtin.id });
      continue;
    }
    const filter = ownFilter(found);
    const key = searchKey(filter);
    let id = byKey.get(key);
    if (!id) {
      id = `f${n}`;
      n += 1;
      filters.push({ id, ...filter, name: uniqueFilterName(filters, filter.name) });
      byKey.set(key, id);
    }
    found.set({ filter: id });
  }
  next.filters = normalizeFilters(filters);
  return { raw: next, changed: true };
}
