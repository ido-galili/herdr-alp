// Tests for migrate.js and its place in config.js's load: node --test test/
//
// config.js imports `home` and `readTextFile` from "herdr", which only exists inside Herdr. A
// resolve hook (registered before the modules load) answers "herdr" with a stub, so the modules
// load as they ship, unchanged.

import { test } from "node:test";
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
const { OLD_ACCOUNT_KEYS, OLD_WORKSPACE_KEYS, migrateSettings, needsMigration } =
  await import("../mods/alp/migrate.js");
const { ALL_REPOS, OVERVIEW, defaultLayout, layoutFor } = await import("../mods/alp/widget-schema.js");
const { boardFor } = await import("../mods/alp/view-state.js");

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
  assert.equal(config.workspaces[1].priorityField, "Priority");

  // All repos: your lists with your searches.
  assert.ok(Array.isArray(config.dashboards[OVERVIEW][ALL_REPOS]));
  const all = byId(layoutFor(config, OVERVIEW, ALL_REPOS));
  assert.equal(all.reviews.source.query, "is:pr review-requested:@me");
  assert.equal(all.myPrs.source.query, "is:pr author:@me");
  assert.equal(all.mine.source.query, "assignee:@me");
  assert.equal(all.yourFailingPrs.source.query, "is:pr author:@me status:failure");
  // Your issues on All repos hid each board's statuses: the tuned board's, together.
  assert.deepEqual(all.mine.show.hideGroups, ["Backlog", "Done", "Parked"]);

  // The tuned workspace: every search and choice in its widgets, Last night's run included.
  const ws = config.workspaces[0];
  const layout = byId(layoutFor(config, OVERVIEW, ws));
  assert.equal(layout.reviews.source.query, "is:pr review-requested:@me");
  assert.equal(layout.triage.source.query, "is:issue label:needs-triage");
  assert.equal(layout.openBugs.source.query, "is:issue type:Defect");
  assert.deepEqual(layout.openBugs.show.by, { kind: "field", field: "Severity" });
  assert.deepEqual(layout.openBugs.show.values, ["S1", "S2"]);
  assert.equal(layout.customer.source.labelMatch, "escalation");
  assert.equal(layout.inFlight.source.filter, "milestone:v2.4");
  assert.deepEqual(layout.inFlight.show.statuses, ["Doing", "Review"]);
  assert.deepEqual(layout.inFlight.show.excludeTypes, ["Epic"]);
  assert.deepEqual(layout.mine.show.hideGroups, ["Backlog", "Done", "Parked"]);
  assert.deepEqual(layout.milestone.show.labels, ["p0"]);
  assert.deepEqual(layout.milestone.show.featureTypes, ["Story"]);
  assert.deepEqual(layout.milestone.show.priorities, ["S1", "S2"]);
  assert.equal(layout.milestone.show.holdStatus, "Parked");
  assert.deepEqual(layout.nightly.source, {
    kind: "workflow",
    workflow: "e2e.yml",
    branch: "develop",
    events: ["schedule", "workflow_dispatch"],
    checks: CHECKS,
  });
  // The untuned workspace reads your searches too, so it is written out as well.
  const plain = byId(layoutFor(config, OVERVIEW, config.workspaces[1]));
  assert.equal(plain.myPrs.source.query, "is:pr author:@me");
  assert.equal(plain.triage.source.query, "is:issue is:open label:triage");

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
  assert.equal(config.viewsSaved, false);
  assert.equal(needsWrite(raw), true, "the old keys still go once");
  // The defaults draw what the old keys drew.
  const layout = byId(layoutFor(config, OVERVIEW, config.workspaces[0]));
  assert.equal(layout.triage.source.query, "is:issue is:open label:triage");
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
  // Its own search and Show stay as they were.
  assert.equal(saved.bugs.source.query, "is:issue label:bug");
  assert.deepEqual(saved.bugs.show.values, ["S1"]);
  // What it read from the workspace is in its Show now.
  assert.deepEqual(saved.team.show, { rows: ["faces"], statuses: ["Doing", "Review"], excludeTypes: ["Epic"] });
  assert.deepEqual(saved.mine.show, { hideGroups: ["Backlog", "Done", "Parked"] });
  assert.deepEqual(saved.ms.show, {
    labels: ["p0"],
    featureTypes: ["Story"],
    priorities: ["S1", "S2"],
    holdStatus: "Parked",
  });
  // A widget of a type this Alp doesn't know is kept as it is.
  assert.deepEqual(saved.w9, { id: "w9", type: "chart", source: { kind: "future" }, x: 2, y: 4, w: 2, h: 2 });
  // The saved scope isn't written over; the others are written out with the old searches.
  assert.equal(config.dashboards.dashboard.Tuned.length, 5);
  assert.equal(byId(config.dashboards.dashboard[ALL_REPOS]).reviews.source.query, "is:pr review-requested:@me");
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
  const layout = byId(defaultLayout(config.workspaces[0], config));
  assert.equal(layout.reviews.source.query, DEFAULT_QUERIES.review);
  assert.equal(layout.triage.source.query, "is:issue is:open label:triage");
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
  assertNoOldKeys(config);
  assert.equal(config.workspaces[0].priorityField, "Urgency");
  assert.deepEqual(config.account.folders, { "acme/solo": "~/code/solo" });
  const layout = byId(layoutFor(config, OVERVIEW, config.workspaces[0]));
  assert.equal(layout.triage.source.query, "label:triage-me");
  assert.equal(layout.reviews.source.query, "is:pr review-requested:@me");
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
