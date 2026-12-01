// Tests for migrate.js and its place in config.js's load: node --test test/
//
// config.js imports `home` and `readTextFile` from "herdr", which only exists inside Herdr. A
// resolve hook (registered before the modules load) answers "herdr" with a stub, so the modules
// load as they ship, unchanged.

import { describe, it, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const HERDR_STUB = "export const home = () => '/home/test'; export const readTextFile = async () => null;";
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "herdr") {
      return { url: `data:text/javascript,${encodeURIComponent(HERDR_STUB)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { needsWrite, normalizeConfig } = await import("../mods/alp/config.js");
const { DEFAULT_QUERIES } = await import("../mods/alp/defaults.js");
const { OLD_ACCOUNT_KEYS, OLD_WORKSPACE_KEYS, markGrid, migrateFilters, migrateGrid, migrateSettings, needsMigration } =
  await import("../mods/alp/migrate.js");
const { ALL_REPOS, OVERVIEW, defaultLayout, layoutFor } = await import("../mods/alp/widget-schema.js");
const { boardFor } = await import("../mods/alp/view-state.js");
const { filterById, sourceOf } = await import("../mods/alp/filters.js");

/** A deep copy of plain JSON data. */
const copy = (value) => JSON.parse(JSON.stringify(value));

/**
 * The settings as the file holds them after a load, written and read back.
 * @param {object} raw The parsed file.
 * @returns {object} The file's contents after the first write.
 */
const written = (raw) => JSON.parse(JSON.stringify(normalizeConfig(raw)));

/**
 * A layout's widgets by id.
 * @param {object[]} layout The widgets.
 * @returns {Record<string, object>}
 */
const byId = (layout) => Object.fromEntries(layout.map((widget) => [widget.id, widget]));

/**
 * Asserts no workspace and no account in the settings holds a key the migration drops.
 * @param {object} settings The settings, or the file.
 * @returns {void}
 * @throws {AssertionError} When one is left.
 */
function assertNoOldKeys(settings) {
  for (const key of OLD_ACCOUNT_KEYS) assert.equal(key in (settings.account ?? {}), false, `account.${key}`);
  for (const ws of settings.workspaces ?? []) {
    for (const key of OLD_WORKSPACE_KEYS) assert.equal(key in ws, false, `${ws.name}.${key}`);
  }
}

/** Nightly checks as a tuned file holds them. */
const CHECKS = [{ name: "Unit tests", job: "Build", step: "Unit Tests" }];

/**
 * A file with every old key tuned: the account's searches, and a workspace with a repository and
 * a board that changed each of its searches and choices, beside one left alone.
 * @returns {object} The parsed file.
 */
function tunedFile() {
  return {
    account: {
      repos: "all",
      queries: { review: "is:pr review-requested:@me", myPrs: "is:pr author:@me", mine: "assignee:@me" },
      folders: { "acme/tuned": "~/code/tuned" },
    },
    workspaces: [
      {
        name: "Tuned",
        repo: "acme/tuned",
        board: { owner: "acme", number: 3, statusField: "Stage", iterationField: "Sprint" },
        statuses: ["Backlog", "Doing", "Review", "Done", "Parked"],
        notStarted: ["Backlog"],
        queries: { triage: "is:issue label:needs-triage", prs: "is:pr is:open draft:false" },
        bugs: { query: "is:issue type:Defect", priorityField: "Severity", priorities: ["S1", "S2"] },
        customer: { labelMatch: "escalation" },
        inFlight: { filter: "milestone:v2.4", statuses: ["Doing", "Review"], excludeTypes: ["Epic"] },
        mineHidden: ["Backlog", "Done", "Parked"],
        spotlight: { milestones: 3, labels: ["p0"], featureTypes: ["Story"], holdStatus: "Parked" },
        boardView: { query: "type:Bug", statuses: ["Doing", "Review"] },
        nightly: { workflow: "e2e.yml", branch: "develop", events: ["schedule", "workflow_dispatch"], checks: CHECKS },
      },
      { name: "Plain", repo: "acme/plain" },
    ],
  };
}

/**
 * A file the old Settings wrote with nothing tuned: every old key at its default, as it filled
 * them in.
 * @returns {object} The parsed file.
 */
function untunedFile() {
  const defaults = {
    statuses: ["New", "Todo", "In Progress", "In Review", "Done"],
    inFlight: { statuses: ["In Progress", "In Review"], excludeTypes: [] },
    mineHidden: ["New", "Done"],
    queries: { triage: "is:issue is:open label:triage" },
    bugs: {
      query: "is:issue is:open type:Bug",
      priorityField: "Priority",
      priorities: ["Blocker", "Critical", "Major", "Minor"],
    },
    spotlight: { milestones: 2, labels: [], featureTypes: ["Epic", "Story", "Improvement"], holdStatus: "On Hold" },
    customer: { labelMatch: "customer" },
    boardView: { query: "iteration:@current", statuses: [] },
    nightly: null,
  };
  return {
    account: { repos: "all", exclude: [], archived: false, folders: {}, queries: { ...DEFAULT_QUERIES } },
    workspaces: [
      { name: "Web", repo: "acme/web", board: { owner: "acme", number: 1 }, ...copy(defaults) },
      { name: "Docs", repo: "acme/docs", board: null, ...copy(defaults) },
    ],
  };
}

test("a file with every key tuned keeps what it showed: the Overview's layouts are written out with them", () => {
  const raw = tunedFile();
  const config = normalizeConfig(raw);
  assertNoOldKeys(config);
  assert.equal(config.workspaces[0].priorityField, "Severity");
  /** A widget's source as it resolves against these settings' filters. */
  const src = (widget) => sourceOf(widget, config.filters);
  assert.equal(config.workspaces[1].priorityField, "Priority");

  // All repos: your lists with your searches.
  assert.ok(Array.isArray(config.dashboards[OVERVIEW][ALL_REPOS]));
  const all = byId(layoutFor(config, OVERVIEW, ALL_REPOS));
  assert.equal(src(all.reviews).query, "is:pr review-requested:@me");
  assert.equal(src(all.myPrs).query, "is:pr author:@me");
  assert.equal(src(all.mine).query, "assignee:@me");
  assert.equal(src(all.yourFailingPrs).query, "is:pr author:@me status:failure");
  // Your issues on All repos hid each board's statuses: the tuned board's, together.
  assert.deepEqual(all.mine.show.hideGroups, ["Backlog", "Done", "Parked"]);

  // The tuned workspace: every search and choice in its widgets, Last night's run included.
  const ws = config.workspaces[0];
  const layout = byId(layoutFor(config, OVERVIEW, ws));
  assert.equal(src(layout.reviews).query, "is:pr review-requested:@me");
  assert.equal(src(layout.triage).query, "is:issue label:needs-triage");
  assert.equal(src(layout.openBugs).query, "is:issue type:Defect");
  assert.deepEqual(layout.openBugs.show.by, { kind: "field", field: "Severity" });
  assert.deepEqual(layout.openBugs.show.values, ["S1", "S2"]);
  assert.equal(src(layout.customer).labelMatch, "escalation");
  assert.equal(src(layout.inFlight).filter, "milestone:v2.4");
  assert.deepEqual(layout.inFlight.show.statuses, ["Doing", "Review"]);
  assert.deepEqual(layout.inFlight.show.excludeTypes, ["Epic"]);
  assert.deepEqual(layout.mine.show.hideGroups, ["Backlog", "Done", "Parked"]);
  // The Milestone draws bars now: the choices its issue list read go with nothing to carry.
  assert.deepEqual(layout.milestone.show, {});
  assert.deepEqual(layout.nightly.source, {
    kind: "workflow",
    workflow: "e2e.yml",
    branch: "develop",
    events: ["schedule", "workflow_dispatch"],
    checks: CHECKS,
  });
  // The untuned workspace reads your searches too, so it is written out as well.
  const plain = byId(layoutFor(config, OVERVIEW, config.workspaces[1]));
  assert.equal(src(plain.myPrs).query, "is:pr author:@me");
  assert.equal(src(plain.triage).query, "is:issue is:open label:triage");

  // The Board's filter is the starting Board's now, and what it shows is the same.
  const board = config.views.find((view) => view.id === "board");
  assert.deepEqual(board.boardView, { query: "type:Bug", statuses: ["Doing", "Review"] });
  assert.equal(config.viewsSaved, true);
  const target = boardFor(board, config, "Tuned");
  assert.equal(target.ws.boardView.query, "type:Bug");
  assert.deepEqual(target.ws.boardView.statuses, ["Doing", "Review"]);

  // The account keeps its scope and folders; the board its fields.
  assert.deepEqual(config.account.folders, { "acme/tuned": "~/code/tuned" });
  assert.deepEqual(ws.board, { owner: "acme", number: 3, statusField: "Stage", iterationField: "Sprint" });
  assert.deepEqual(ws.statuses, ["Backlog", "Doing", "Review", "Done", "Parked"]);
  assert.equal(needsWrite(raw), true);
  assert.deepEqual(raw, tunedFile(), "the file given is not changed");
});

test("a file with nothing tuned loses its old keys and writes no layouts or views", () => {
  const raw = untunedFile();
  const config = normalizeConfig(raw);
  assertNoOldKeys(config);
  assert.deepEqual(config.dashboards, {});
  /** A widget's source as it resolves against these settings' filters. */
  const src = (widget) => sourceOf(widget, config.filters);
  assert.equal(config.viewsSaved, false);
  assert.equal(needsWrite(raw), true, "the old keys still go once");
  // The defaults draw what the old keys drew.
  const layout = byId(layoutFor(config, OVERVIEW, config.workspaces[0]));
  assert.equal(src(layout.triage).query, "is:issue is:open label:triage");
  assert.deepEqual(layout.inFlight.show.statuses, ["In Progress", "In Review"]);
  assert.equal(layout.mine.show.hideGroups, null);
  assert.deepEqual(boardFor(config.views[1], config, "Web").ws.boardView, {
    query: "iteration:@current",
    statuses: [],
  });
});

test("a file without any old key comes back as it is, and needs no write", () => {
  const raw = { account: { repos: "all" }, workspaces: [{ name: "Web", repo: "acme/web", priorityField: "Priority" }] };
  assert.equal(needsMigration(raw), false);
  assert.equal(migrateSettings(raw).raw, raw);
  assert.equal(migrateSettings(raw).changed, false);
  assert.equal(needsWrite(raw), false);
  assert.equal(needsWrite({}), false);
});

test("migration is idempotent: the file written once loads the same and needs no second write", () => {
  for (const raw of [tunedFile(), untunedFile(), package16File()]) {
    const once = written(raw);
    assert.equal(needsWrite(once), false);
    assert.deepEqual(written(once), once);
    const { raw: again, changed } = migrateSettings(migrateSettings(raw).raw);
    assert.equal(changed, false);
    assert.deepEqual(again, migrateSettings(raw).raw);
  }
});

/**
 * A file package 16 wrote: an edited Overview layout for one workspace (its widgets carrying
 * their sources, a Team in flight saved before its Show had statuses, a Your issues and a
 * Milestone that name none of their own), a view with a Board of its own, and the old keys.
 * @returns {object} The parsed file.
 */
function package16File() {
  const tuned = tunedFile();
  return {
    ...tuned,
    dashboards: {
      dashboard: {
        Tuned: [
          {
            id: "bugs",
            type: "statistics",
            preset: "openBugs",
            source: { kind: "search", query: "is:issue label:bug", where: "workspace" },
            show: { by: { kind: "field", field: "Severity" }, values: ["S1"] },
            x: 0,
            y: 0,
            w: 2,
            h: 1,
          },
          {
            id: "team",
            type: "issueList",
            preset: "inFlight",
            source: { kind: "board", filter: "milestone:@next" },
            show: { rows: ["faces"] },
            x: 2,
            y: 0,
            w: 2,
            h: 4,
          },
          {
            id: "mine",
            type: "issueList",
            preset: "mine",
            source: { kind: "search", query: "assignee:@me", where: "workspace" },
            x: 0,
            y: 1,
            w: 2,
            h: 3,
          },
          { id: "ms", type: "milestone", preset: "milestone", source: { kind: "milestone" }, x: 0, y: 4, w: 2, h: 3 },
          { id: "w9", type: "chart", source: { kind: "future" }, x: 2, y: 4, w: 2, h: 2 },
        ],
      },
    },
    views: [
      { id: "dashboard", name: "Overview", layout: "dashboard", switch: true },
      { id: "board", name: "Board", layout: "board" },
      { id: "herds", name: "Herds", layout: "herds" },
      { id: "v1", name: "Tuned bugs", layout: "board", workspace: "Tuned", boardView: { query: "type:Bug label:p0" } },
    ],
  };
}

test("a file package 16 wrote keeps its saved layout's sources and gets the statuses it fell back on", () => {
  const config = normalizeConfig(package16File());
  assertNoOldKeys(config);
  const saved = byId(config.dashboards.dashboard.Tuned);
  /** A widget's source as it resolves against these settings' filters. */
  const src = (widget) => sourceOf(widget, config.filters);
  // Its own search and Show stay as they were.
  assert.equal(src(saved.bugs).query, "is:issue label:bug");
  assert.deepEqual(saved.bugs.show.values, ["S1"]);
  // What it read from the workspace is in its Show now.
  assert.deepEqual(saved.team.show, { rows: ["faces"], statuses: ["Doing", "Review"], excludeTypes: ["Epic"] });
  assert.deepEqual(saved.mine.show, { hideGroups: ["Backlog", "Done", "Parked"] });
  // A Milestone gets nothing: its list's choices went with the list.
  assert.equal(saved.ms.show, undefined);
  // A widget of a type this Alp doesn't know is kept as it is, moved into 120ths of the row.
  assert.deepEqual(saved.w9, { id: "w9", type: "chart", source: { kind: "future" }, x: 60, y: 4, w: 60, h: 2 });
  // The saved scope isn't written over; the others are written out with the old searches.
  assert.equal(config.dashboards.dashboard.Tuned.length, 5);
  assert.equal(src(byId(config.dashboards.dashboard[ALL_REPOS]).reviews).query, "is:pr review-requested:@me");
  // The Board view kept to the workspace takes the columns it didn't have; the starting one both.
  const views = Object.fromEntries(config.views.map((view) => [view.id, view]));
  assert.deepEqual(views.v1.boardView, { query: "type:Bug label:p0", statuses: ["Doing", "Review"] });
  assert.deepEqual(views.board.boardView, { query: "type:Bug", statuses: ["Doing", "Review"] });
});

test("a Board view with a filter of its own keeps it; another workspace tuned differently gets its own Board view", () => {
  const raw = {
    workspaces: [
      { name: "A", board: { owner: "o", number: 1 }, boardView: { query: "type:Bug", statuses: [] } },
      { name: "B", board: { owner: "o", number: 2 }, boardView: { query: "", statuses: ["Todo"] } },
      { name: "C", board: { owner: "o", number: 3 }, boardView: { query: "iteration:@current", statuses: [] } },
    ],
    views: [
      { id: "dashboard", name: "Overview", layout: "dashboard", switch: true },
      { id: "board", name: "Board", layout: "board" },
      { id: "mine", name: "Mine", layout: "board", boardView: { query: "assignee:@me", statuses: [] } },
    ],
  };
  const config = normalizeConfig(raw);
  assert.deepEqual(
    config.views.map((view) => [view.id, view.name, view.workspace ?? null, view.boardView ?? null]),
    [
      ["dashboard", "Overview", null, null],
      ["board", "Board", null, { query: "type:Bug", statuses: [] }],
      ["board1", "B board", "B", { query: "", statuses: ["Todo"] }],
      ["mine", "Mine", null, { query: "assignee:@me", statuses: [] }],
    ],
  );
  // B's own Board view shows what the starting Board showed on B.
  assert.deepEqual(boardFor(config.views[2], config, "A").ws.boardView, { query: "", statuses: ["Todo"] });
  // A file whose starting Board was deleted moves no filter: nothing showed it.
  const without = normalizeConfig({ ...raw, views: [raw.views[0]] });
  assert.deepEqual(without.views, [raw.views[0]]);
});

test("the default layouts after migration use the built-in searches, not the removed keys", () => {
  const config = normalizeConfig({ workspaces: [{ name: "W", repo: "a/w" }] });
  /** A widget's source as it resolves against these settings' filters. */
  const src = (widget) => sourceOf(widget, config.filters);
  const layout = byId(defaultLayout(config.workspaces[0], config));
  assert.equal(src(layout.reviews).query, DEFAULT_QUERIES.review);
  assert.equal(src(layout.triage).query, "is:issue is:open label:triage");
  assert.ok(!("nightly" in layout), "no nightly without one asked for");
});

test("a one-repo file is read as one workspace, its searches moved into the Overview", () => {
  const config = normalizeConfig({
    repo: "acme/solo",
    project: { owner: "acme", number: 9 },
    queries: { triage: "label:triage-me", review: "is:pr review-requested:@me" },
    bugs: { priorityField: "Urgency" },
    launch: { folder: "~/code/solo" },
  });
  /** A widget's source as it resolves against these settings' filters. */
  const src = (widget) => sourceOf(widget, config.filters);
  assertNoOldKeys(config);
  assert.equal(config.workspaces[0].priorityField, "Urgency");
  assert.deepEqual(config.account.folders, { "acme/solo": "~/code/solo" });
  const layout = byId(layoutFor(config, OVERVIEW, config.workspaces[0]));
  assert.equal(src(layout.triage).query, "label:triage-me");
  assert.equal(src(layout.reviews).query, "is:pr review-requested:@me");
});

test("an Overview deleted, or kept to one layout, writes out only what it has", () => {
  const raw = tunedFile();
  const gone = normalizeConfig({ ...raw, views: [{ id: "board", name: "Board", layout: "board" }] });
  assert.equal(gone.dashboards.dashboard, undefined);
  const one = normalizeConfig({
    ...raw,
    views: [{ id: "dashboard", name: "Overview", layout: "dashboard", switch: false }],
  });
  assert.deepEqual(Object.keys(one.dashboards.dashboard), [ALL_REPOS]);
});

// --- F2: the widgets' and Table views' searches move into filters --------------------------------

/**
 * A widget with a search of its own, placed.
 * @param {string} id The widget's id.
 * @param {string} type Its type.
 * @param {object} source Its source.
 * @param {object} [more] More of the widget: `preset`, `name`, `show`.
 * @returns {object} The widget.
 */
const own = (id, type, source, more = {}) => ({ id, type, source, x: 0, y: 0, w: 2, h: 3, ...more });

/**
 * A search source.
 * @param {string} query The search.
 * @param {string} [where] Its Where.
 * @returns {object} The source.
 */
const search = (query, where) => ({ kind: "search", query, ...(where ? { where } : {}) });

/**
 * A file package 18 wrote (no old keys left): layouts whose widgets carry their own searches,
 * some Alp's built-in ones and some tuned, beside a Milestone and a widget of an unknown type, a
 * Table view on a tuned search and one on Your issues, and a Board view with its own filter.
 * @returns {object} The parsed file.
 */
function package18File() {
  return {
    account: { repos: "all" },
    workspaces: [
      { name: "Herdr core", repo: "acme/core", board: { owner: "acme", number: 1 } },
      { name: "Website", repo: "acme/web" },
    ],
    dashboards: {
      dashboard: {
        "*": [
          own("reviews", "prList", search(DEFAULT_QUERIES.review, "all"), { preset: "reviews" }),
          own("asks", "count", search(DEFAULT_QUERIES.review, "all"), {
            preset: "reviewCount",
            show: { line: "on you" },
          }),
          own("infra", "count", search("is:pr is:open label:infra", "all"), { name: "Infra" }),
          own("myPrs", "prList", search("is:pr author:@me", "all"), { preset: "myPrs" }),
        ],
        "Herdr core": [
          own("triage", "count", search("is:issue is:open label:needs-triage", "workspace"), { preset: "triage" }),
          own("myPrs", "prList", search("is:pr author:@me", "workspace"), { preset: "myPrs" }),
          own(
            "team",
            "issueList",
            { kind: "board", filter: "milestone:v2.4" },
            { preset: "inFlight", show: { rows: ["faces"] } },
          ),
          own("bugs", "statistics", search("is:issue is:open type:Bug", "workspace"), {
            preset: "openBugs",
            show: { by: { kind: "field", field: "Severity" } },
          }),
          own("ms", "milestone", { kind: "milestone" }, { preset: "milestone" }),
          { id: "w9", type: "chart", source: { kind: "search", query: "x" }, x: 2, y: 4, w: 2, h: 2 },
        ],
        Website: [own("triage", "count", search("is:issue   is:open label:needs-triage"), { preset: "triage" })],
      },
    },
    views: [
      { id: "dashboard", name: "Overview", layout: "dashboard", switch: true },
      { id: "board", name: "Board", layout: "board", boardView: { query: "type:Bug" } },
      { id: "t1", name: "Bugs table", layout: "table", source: search("is:issue is:open type:Bug") },
      { id: "t2", name: "Mine", layout: "table", source: search(DEFAULT_QUERIES.mine) },
    ],
  };
}

test("F2: searches equal to Alp's point at Alp's filters; tuned ones become your filters, named after their widget", () => {
  const raw = package18File();
  assert.equal(needsWrite(raw), true);
  const config = normalizeConfig(raw);
  const all = byId(config.dashboards.dashboard[ALL_REPOS]);
  const core = byId(config.dashboards.dashboard["Herdr core"]);
  const web = byId(config.dashboards.dashboard.Website);
  // Alp's: by its preset's filter, or any other with the same search.
  assert.deepEqual(all.reviews.source, { filter: "reviews" });
  assert.deepEqual(all.asks.source, { filter: "reviews" });
  assert.deepEqual(all.asks.show, { line: "on you" }, "Show stays on the widget");
  assert.equal(all.asks.preset, "reviewCount");
  assert.deepEqual(core.bugs.source, { filter: "openBugs" });
  assert.deepEqual(core.bugs.show, { by: { kind: "field", field: "Severity" } });
  // Tuned: yours, named after the widget and its layout; the same search shares one.
  assert.deepEqual(config.filters, [
    { id: "f1", name: "Infra · All repos", returns: "prs", query: "is:pr is:open label:infra", where: "all" },
    { id: "f2", name: "Your open PRs · All repos", returns: "prs", query: "is:pr author:@me" },
    {
      id: "f3",
      name: "To triage · Herdr core",
      returns: "issues",
      query: "is:issue is:open label:needs-triage",
      where: "workspace",
    },
    { id: "f4", name: "Team in flight · Herdr core", returns: "items", board: { filter: "milestone:v2.4" } },
    { id: "f5", name: "Bugs table", returns: "issues", query: "is:issue is:open type:Bug" },
  ]);
  assert.deepEqual(all.infra.source, { filter: "f1" });
  assert.deepEqual(all.myPrs.source, { filter: "f2" });
  assert.deepEqual(core.myPrs.source, { filter: "f2" }, "follows the view, as Your open PRs does");
  assert.deepEqual(core.triage.source, { filter: "f3" });
  assert.deepEqual(web.triage.source, { filter: "f3" }, "the same search, however spaced");
  assert.deepEqual(core.team.source, { filter: "f4" });
  assert.deepEqual(core.team.show, { rows: ["faces"] });
  // What has a source of its own, or a type this Alp doesn't know, is left as it is.
  assert.deepEqual(core.ms.source, { kind: "milestone" });
  assert.deepEqual(core.w9.source, { kind: "search", query: "x" });
  // Table views: a tuned search is yours, named after the view; Your issues is Alp's.
  const views = Object.fromEntries(config.views.map((view) => [view.id, view]));
  assert.deepEqual(views.t1.source, { filter: "f5" });
  assert.deepEqual(views.t2.source, { filter: "mine" });
  // A Board view keeps its filter where the Board reads it.
  assert.deepEqual(views.board.boardView, { query: "type:Bug" });
  assert.equal(views.board.source, undefined);
  // Every widget resolves to the search it had, so it shows what it showed.
  /** A widget's source as it resolves against these settings' filters. */
  const src = (widget) => sourceOf(widget, config.filters);
  assert.equal(src(core.triage).query, "is:issue is:open label:needs-triage");
  assert.equal(src(core.team).filter, "milestone:v2.4");
  assert.equal(src(all.reviews).query, DEFAULT_QUERIES.review);
  // Written once: the file has `filters` now.
  assert.deepEqual(written(raw).filters, config.filters);
  assert.deepEqual(raw, package18File(), "the file given is not changed");
});

test("F2: a file whose searches are all Alp's points them at Alp's filters and writes an empty list", () => {
  const raw = {
    workspaces: [{ name: "W", repo: "a/w" }],
    dashboards: { dashboard: { W: [own("t", "count", search("is:issue is:open label:triage", "workspace"))] } },
  };
  const config = normalizeConfig(raw);
  assert.deepEqual(config.dashboards.dashboard.W[0].source, { filter: "triage" });
  assert.deepEqual(config.filters, []);
  assert.equal(needsWrite(raw), true);
  assert.deepEqual(written(raw).filters, [], "the move is marked done");
});

test("F2: a file with no search of a widget's own comes back as it is and needs no write", () => {
  const onFilters = [own("ms", "milestone", { kind: "milestone" }), own("p", "prList", { filter: "reviews" })];
  for (const raw of [
    { workspaces: [{ name: "W", repo: "a/w" }] },
    { gridUnits: 120, dashboards: { dashboard: { "*": onFilters } } },
    {
      views: [
        { id: "t", name: "T", layout: "table" },
        { id: "b", name: "B", layout: "board", boardView: { query: "x" } },
      ],
    },
  ]) {
    assert.deepEqual(migrateFilters(raw), { raw, changed: false });
    assert.equal(needsWrite(raw), false);
    assert.equal("filters" in written(raw), false);
  }
  // A file with `filters` already had its move: a search on a widget stays there ("Use only here").
  const kept = { filters: [], dashboards: { dashboard: { "*": [own("x", "count", search("is:pr label:x", "all"))] } } };
  assert.equal(migrateFilters(kept).changed, false);
  assert.deepEqual(normalizeConfig(kept).dashboards.dashboard["*"][0].source, search("is:pr label:x", "all"));
});

test("F2 after package 18: a tuned file's searches end up as filters, and the defaults as Alp's", () => {
  const config = normalizeConfig(tunedFile());
  const all = byId(config.dashboards.dashboard[ALL_REPOS]);
  const tuned = byId(config.dashboards.dashboard.Tuned);
  const plain = byId(config.dashboards.dashboard.Plain);
  // The account's tuned searches: one filter each, on All repos and on every workspace alike.
  assert.equal(filterById(config.filters, all.reviews.source.filter).name, "Waiting for your review · All repos");
  assert.equal(tuned.reviews.source.filter, all.reviews.source.filter);
  assert.equal(plain.reviews.source.filter, all.reviews.source.filter);
  assert.equal(plain.mine.source.filter, all.mine.source.filter);
  // The tuned workspace's searches are its own filters; the untuned workspace's are Alp's.
  for (const id of ["triage", "openBugs", "customer", "inFlight"]) {
    assert.match(filterById(config.filters, tuned[id].source.filter).name, / · Tuned$/, id);
  }
  assert.equal(filterById(config.filters, tuned.customer.source.filter).labelMatch, "escalation");
  assert.deepEqual(plain.triage.source, { filter: "triage" });
  assert.deepEqual(plain.openBugs.source, { filter: "openBugs" });
  assert.deepEqual(plain.customer.source, { filter: "customer" });
  assert.equal(tuned.nightly.source.kind, "workflow", "Action process keeps its own source");
  assert.deepEqual(
    config.filters.map((filter) => filter.name),
    [
      "Your failing PRs · All repos",
      "Waiting for your review · All repos",
      "Your open PRs · All repos",
      "Your issues · All repos",
      "Open bugs · Tuned",
      "To triage · Tuned",
      "Customer issues · Tuned",
      "Team in flight · Tuned",
    ],
  );
  // An untuned file writes no layouts, so no filters either.
  assert.equal("filters" in written(untunedFile()), false);
});

test("F2 runs once: a second run changes nothing, and a search kept on a widget afterwards stays", () => {
  for (const raw of [package18File(), tunedFile(), package16File()]) {
    const once = migrateSettings(raw);
    assert.equal(once.changed, true);
    const twice = migrateSettings(once.raw);
    assert.equal(twice.changed, false);
    assert.equal(twice.raw, once.raw);
    const file = written(raw);
    assert.equal(needsWrite(file), false);
    assert.deepEqual(written(file), file);
    // Use only here: a search of its own, saved after the move, isn't moved again.
    const extra = own("own", "count", search("is:pr label:x", "all"), { y: 30 });
    const layout = [...(file.dashboards.dashboard[ALL_REPOS] ?? []), extra];
    const dashboard = { ...file.dashboards.dashboard, [ALL_REPOS]: layout };
    const edited = { ...file, dashboards: { ...file.dashboards, dashboard } };
    assert.equal(needsWrite(edited), false);
    assert.deepEqual(byId(normalizeConfig(edited).dashboards.dashboard[ALL_REPOS]).own.source, extra.source);
  }
});

describe("layouts in 120ths of the row", () => {
  /** A saved layout on the 4 columns, as a released file has it. */
  const OLD = [
    { id: "a", type: "count", x: 0, y: 0, w: 1, h: 1 },
    { id: "b", type: "prList", x: 1, y: 0, w: 3, h: 3 },
    { id: "c", type: "repoList", x: 0, y: 3, w: 4, h: 2 },
    { id: "z", type: "chart", x: 2, y: 5, w: 2, h: 1, settings: { a: 1 } },
  ];
  /** The same in 120ths. */
  const UNITS = [
    ["a", 0, 0, 30, 1],
    ["b", 30, 0, 90, 3],
    ["c", 0, 3, 120, 2],
    ["z", 60, 5, 60, 1],
  ];
  const places = (layout) => layout.map(({ id, x, y, w, h }) => [id, x, y, w, h]);

  it("moves a file without the mark: x and w times 30, rows as they are", () => {
    const raw = { workspaces: [], dashboards: { dashboard: { "*": OLD }, v1: { Core: [OLD[0]] } } };
    const before = copy(raw);
    const { raw: moved, changed } = migrateGrid(raw);
    assert.equal(changed, true);
    assert.deepEqual(raw, before, "the file given is not changed");
    assert.equal(moved.gridUnits, 120);
    assert.deepEqual(places(moved.dashboards.dashboard["*"]), UNITS);
    assert.deepEqual(moved.dashboards.v1.Core[0], { ...OLD[0], w: 30 });
    assert.deepEqual(moved.dashboards.dashboard["*"][3].settings, { a: 1 }, "an unknown type keeps its fields");
  });

  it("moves a file a 12-column build wrote (gridColumns: 12): times 10, and drops that key", () => {
    const twelve = OLD.map((one) => ({ ...one, x: one.x * 3, w: one.w * 3 }));
    const { raw: moved, changed } = migrateGrid({ gridColumns: 12, dashboards: { dashboard: { "*": twelve } } });
    assert.equal(changed, true);
    assert.equal("gridColumns" in moved, false);
    assert.equal(moved.gridUnits, 120);
    assert.deepEqual(places(moved.dashboards.dashboard["*"]), UNITS);
  });

  it("moves once: a file with the mark, or with no saved widget, stays as it is", () => {
    const once = migrateGrid({ dashboards: { dashboard: { "*": OLD } } }).raw;
    assert.deepEqual(migrateGrid(once), { raw: once, changed: false });
    const empty = { workspaces: [] };
    assert.deepEqual(migrateGrid(empty), { raw: empty, changed: false });
    assert.equal(needsWrite(empty), false);
  });

  it("reads an older file's layouts with every card in its place, and writes it once", () => {
    const raw = { workspaces: [{ name: "Core", repo: "acme/core" }], dashboards: { dashboard: { Core: OLD } } };
    assert.equal(needsWrite(raw), true);
    const config = normalizeConfig(raw);
    assert.deepEqual(
      places(layoutFor(config, OVERVIEW, "Core")),
      UNITS.filter(([id]) => id !== "z"),
    );
    // Its view never picked a column count: it has 4, so it looks as it did.
    assert.equal(config.views.find((view) => view.id === "dashboard").gridColumns, undefined);
    const file = written(raw);
    assert.equal(file.gridUnits, 120);
    assert.equal(needsWrite(file), false);
    assert.deepEqual(normalizeConfig(file).dashboards, config.dashboards);
  });

  it("marks a file with a layout, and only such a file, never with the old key", () => {
    assert.equal(markGrid({ dashboards: { d: { "*": [OLD[0]] } } }).gridUnits, 120);
    assert.equal("gridUnits" in markGrid({ gridUnits: 120, dashboards: { d: { "*": [] } } }), false);
    assert.equal("gridColumns" in markGrid({ gridColumns: 12, dashboards: { d: { "*": [OLD[0]] } } }), false);
    assert.equal("gridUnits" in markGrid({}), false);
  });

  it("writes the default layouts an older file's searches fill in, in 120ths, and says so", () => {
    const raw = {
      workspaces: [{ name: "Core", repo: "acme/core", queries: { triage: "is:issue label:triage-me" } }],
    };
    const { raw: moved, changed } = migrateSettings(raw);
    assert.equal(changed, true);
    assert.equal(moved.gridUnits, 120);
    // Its tiles are a quarter of the row each, its Milestone half: 30 and 60 of 120.
    assert.deepEqual(moved.dashboards.dashboard.Core.map(({ id, x, w }) => [id, x, w]).slice(0, 4), [
      ["openBugs", 0, 30],
      ["triage", 30, 30],
      ["customer", 60, 30],
      ["milestone", 0, 60],
    ]);
    assert.deepEqual(normalizeConfig(moved).dashboards.dashboard.Core, normalizeConfig(raw).dashboards.dashboard.Core);
  });
});
