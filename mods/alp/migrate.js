// Moves the settings a file kept before every widget and view carried its own into those widgets
// and views, then drops them. No UI, no Herdr: it takes the parsed file and gives back a new one.
//
// Until then the account kept your lists' searches (`queries`), and each workspace the searches
// and choices its Overview cards and its Board read: `queries` (triage, an old Open PRs), `bugs`
// (the search, the priority field and the priorities), `customer.labelMatch`, `nightly`,
// `inFlight` (its statuses, excluded types and filter), `mineHidden`, `spotlight` (the Milestone's
// labels, feature types and on-hold status) and `boardView` (the Board's filter and columns).
// What changes, in this order:
//
//   1. Each scope of the Overview with no saved layout (All repos, each workspace), when one of
//      those keys it reads differs from what the built-in default would give, gets its default
//      layout written out, the searches and choices filled in from those keys: so it looks the
//      same, and from then on it is a saved layout like any other.
//   2. Every saved layout's Team in flight, Issue list and Milestone widgets that name no
//      statuses, hidden groups or Milestone choices of their own get the workspace's (when they
//      differ from the default they would fall back on).
//   3. A workspace's `boardView` goes into the Board views that showed it: each one kept to that
//      workspace, and the starting Board (and any Board view that shows the workspace on show),
//      which takes the first workspace's tuned filter; another workspace tuned differently gets a
//      Board view of its own, kept to it, after the starting Board.
//   4. `bugs.priorityField` becomes the workspace's `priorityField`.
//   5. The old keys go (and an older file's unused `notStarted`).
//
// A file without any of those keys comes back unchanged, so it runs on every load (config.js
// `normalizeConfig`) and the file is written once, after the first (main.js `loadSettings`).

import {
  DEFAULT_BOARD_VIEW,
  DEFAULT_FEATURE_TYPES,
  DEFAULT_PRIORITIES,
  DEFAULT_QUERIES,
  DEFAULT_SEARCHES,
  DEFAULT_STATUSES,
  guessRoles,
} from "./defaults.js";
import { normalizeViews, uniqueName } from "./views.js";
import { ALL_REPOS, OVERVIEW, defaultLayout } from "./widget-schema.js";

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
 *   mineHidden, spotlight, boardView }`.
 */
function legacyWorkspace(raw) {
  const repo = typeof raw.repo === "string" && /^[^/\s]+\/[^/\s]+$/.test(raw.repo) ? raw.repo : null;
  const board = raw.board?.owner && Number.isInteger(raw.board?.number) ? raw.board : null;
  const bugs = plain(raw.bugs) ? raw.bugs : {};
  const inFlight = plain(raw.inFlight) ? raw.inFlight : {};
  const spotlight = plain(raw.spotlight) ? raw.spotlight : {};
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
    spotlight: {
      labels: strings(spotlight.labels, []),
      featureTypes: strings(spotlight.featureTypes, DEFAULT_FEATURE_TYPES),
      holdStatus: text(spotlight.holdStatus, "On Hold"),
    },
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
 * The Milestone choices a workspace tuned, each only when it differs from the default a
 * Milestone widget falls back on.
 * @param {object} ws The workspace, from `legacyWorkspace`.
 * @returns {{ labels?: string[], featureTypes?: string[], priorities?: string[], holdStatus?: string }}
 */
function tunedMilestone(ws) {
  const tuned = {};
  if (ws.spotlight.labels.length) tuned.labels = ws.spotlight.labels;
  if (!sameList(ws.spotlight.featureTypes, DEFAULT_FEATURE_TYPES)) tuned.featureTypes = ws.spotlight.featureTypes;
  if (!sameList(ws.bugs.priorities, DEFAULT_PRIORITIES)) tuned.priorities = ws.bugs.priorities;
  if (ws.board && ws.spotlight.holdStatus !== guessRoles(ws.statuses).holdStatus) {
    tuned.holdStatus = ws.spotlight.holdStatus;
  }
  return tuned;
}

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
    Boolean(ws.nightly) ||
    Object.keys(tunedMilestone(ws)).length > 0;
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
    case "milestone":
      next.show = { ...next.show, ...copy(tunedMilestone(ws)) };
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
 * Step 2: a stored widget with the workspace's statuses and Milestone choices filled into its
 * Show where it names none of its own and the workspace's differ from what it would fall back on:
 * Team in flight's statuses and excluded types, an Issue list's hidden statuses (on All repos,
 * every board's together), a Milestone's labels, feature types, priorities and on-hold status.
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
  if (widget.type === "milestone" && ws?.repo) {
    for (const [name, value] of Object.entries(tunedMilestone(ws))) {
      if (own[name] === undefined || own[name] === null) fill[name] = copy(value);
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
 * The parsed file with the old settings moved into widgets and views and then dropped (see the
 * file's header for the steps). A file without them comes back as it is.
 * @param {object} raw The parsed file, in the workspaces shape (config.js upgrades the one-repo
 *   shape first).
 * @returns {{ raw: object, changed: boolean }} `raw`: a new object when anything changed, else the
 *   one given; `changed`: whether it did, so the file is written once.
 */
export function migrateSettings(raw) {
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
      const widgets = defaultLayout(scope, config, { nightly: Boolean(ws?.nightly) });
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
