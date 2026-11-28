// Tests for widget-schema.js and the dashboards part of config.js: node --test test/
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

const { DEFAULT_QUERIES, WIDGET_TYPES, normalizeConfig, normalizeDashboards, withDashboardLayout } =
  await import("../mods/alp/config.js");
const {
  ALL_REPOS,
  OVERVIEW,
  PRESETS,
  TYPES,
  canAdd,
  defaultLayout,
  layoutFor,
  newWidgetId,
  presetById,
  presetWidget,
  showOf,
  validateWidget,
  widgetName,
} = await import("../mods/alp/widget-schema.js");

/**
 * The settings the tests use: one workspace of each kind.
 * @param {object} [extra] More of the file.
 * @returns {object} The normalized settings.
 */
function settings(extra = {}) {
  return normalizeConfig({
    workspaces: [
      {
        name: "Full",
        repo: "acme/full",
        board: { owner: "acme", number: 1 },
        nightly: { workflow: "nightly.yml" },
      },
      { name: "Repo only", repo: "acme/repo" },
      { name: "Board only", board: { owner: "acme", number: 2 } },
    ],
    ...extra,
  });
}

/**
 * A layout's widgets as rows: the ids sharing a `y`, left to right, top row first.
 * @param {object[]} layout The widgets.
 * @returns {string[][]} The rows.
 */
function rows(layout) {
  const byY = new Map();
  for (const widget of [...layout].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (!byY.has(widget.y)) byY.set(widget.y, []);
    byY.get(widget.y).push(widget.id);
  }
  return [...byY.values()];
}

/**
 * Checks a layout follows the grid: within 4 columns, within each type's limits, nothing
 * overlapping, and every widget packed up (on row 0, or with a widget right above it).
 * @param {object[]} layout The widgets.
 * @returns {void}
 * @throws {AssertionError} When it doesn't.
 */
function assertGrid(layout) {
  const covers = (a, x, y) => x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h;
  for (const widget of layout) {
    const { min, max } = TYPES[widget.type].sizes;
    assert.ok(widget.x + widget.w <= 4, `${widget.id} fits in 4 columns`);
    assert.ok(widget.w >= min.w && widget.w <= max.w && widget.h >= min.h && widget.h <= max.h, `${widget.id} size`);
    for (const other of layout) {
      if (other === widget) continue;
      const overlap =
        widget.x < other.x + other.w &&
        other.x < widget.x + widget.w &&
        widget.y < other.y + other.h &&
        other.y < widget.y + widget.h;
      assert.ok(!overlap, `${widget.id} overlaps ${other.id}`);
    }
    if (widget.y > 0) {
      const columns = Array.from({ length: widget.w }, (_, i) => widget.x + i);
      const held = columns.some((x) => layout.some((other) => other !== widget && covers(other, x, widget.y - 1)));
      assert.ok(held, `${widget.id} is packed up`);
    }
  }
}

// What `dashboard()` in main.js draws today, row by row (`cardRows`, or the tile row), with the
// cards it leaves out removed: All repos is the Red checks tile (now its two halves), Waiting for
// your review, Your open PRs | Your issues, Repos. A workspace is its tiles (with a repository),
// Milestone (with a repository) | Waiting for your review, Team in flight (with a board), then
// Your open PRs | Your issues. A tile row is four across.
const DRAWN = {
  all: [["redBranches", "yourFailingPrs"], ["reviews"], ["myPrs", "mine"], ["repos"]],
  repoWithNightly: [
    ["openBugs", "triage", "customer", "nightly"],
    ["milestone", "reviews"],
    ["inFlight"],
    ["myPrs", "mine"],
  ],
  repoWithoutNightly: [
    ["openBugs", "triage", "customer"],
    ["milestone", "reviews"],
    ["myPrs", "mine"],
  ],
  boardOnly: [["reviews"], ["inFlight"], ["myPrs", "mine"]],
};

test("TYPES describes the eight WIDGET_TYPES, with their size limits", () => {
  assert.deepEqual(Object.keys(TYPES), WIDGET_TYPES);
  const limits = (type) => {
    const { min, max } = TYPES[type].sizes;
    return `${min.w}x${min.h}-${max.w}x${max.h}`;
  };
  // The number types grow as tall as a list; their widths stay 1 or 2.
  for (const type of ["count", "statistics", "action"]) assert.equal(limits(type), "1x1-2x6");
  for (const type of ["prList", "issueList", "repoList", "milestone"]) assert.equal(limits(type), "2x2-4x6");
  assert.equal(limits("today"), "2x2-4x4");
  assert.deepEqual(TYPES.today.sizes.default, { w: 4, h: 2 });
});

test("every preset is of a known type, takes its type's source, and fits its type's sizes", () => {
  const config = settings();
  const ids = new Set();
  for (const each of PRESETS) {
    assert.ok(!ids.has(each.id), `${each.id} is unique`);
    ids.add(each.id);
    const { min, max } = TYPES[each.type].sizes;
    assert.ok(each.size.w >= min.w && each.size.w <= max.w && each.size.h >= min.h && each.size.h <= max.h, each.id);
    for (const ws of [null, config.workspaces[0]]) {
      const widget = presetWidget(each.id, config, ws);
      assert.ok(TYPES[each.type].sources.includes(widget.source.kind), `${each.id} source kind`);
      assert.deepEqual(validateWidget({ id: "w1", ...widget }), { id: "w1", ...widget }, `${each.id} validates`);
    }
  }
  assert.equal(presetById("yourFailingPrs").type, "count");
  assert.deepEqual(presetWidget("redBranches", config, null).source, { kind: "branches" });
  assert.equal(presetById("redBranches").type, "action");
  assert.throws(() => presetWidget("nope", config, null), /no widget preset/);
});

test("All repos: the default layout is today's Overview", () => {
  const config = settings();
  const layout = defaultLayout(ALL_REPOS, config);
  assertGrid(layout);
  assert.deepEqual(rows(layout), DRAWN.all);
  const at = Object.fromEntries(layout.map((w) => [w.id, [w.x, w.y, w.w, w.h]]));
  assert.deepEqual(at, {
    redBranches: [0, 0, 2, 1],
    yourFailingPrs: [2, 0, 2, 1],
    reviews: [0, 1, 4, 3],
    myPrs: [0, 4, 2, 3],
    mine: [2, 4, 2, 5],
    repos: [0, 9, 4, 3],
  });
  // Your lists read every repo in scope, as the account searches do.
  assert.equal(layout.find((w) => w.id === "reviews").source.where, "all");
  // Today is on no default layout.
  assert.ok(!layout.some((w) => w.type === "today"));
});

test("a workspace with a repository, a board and a nightly: its tiles, then the cards in today's order", () => {
  const config = settings();
  const layout = defaultLayout(config.workspaces[0], config);
  assertGrid(layout);
  assert.deepEqual(rows(layout), DRAWN.repoWithNightly);
  const at = Object.fromEntries(layout.map((w) => [w.id, [w.x, w.y, w.w, w.h]]));
  assert.deepEqual(at, {
    openBugs: [0, 0, 1, 1],
    triage: [1, 0, 1, 1],
    customer: [2, 0, 1, 1],
    nightly: [3, 0, 1, 1],
    milestone: [0, 1, 2, 3],
    reviews: [2, 1, 2, 3],
    inFlight: [0, 4, 4, 4],
    myPrs: [0, 8, 2, 3],
    mine: [2, 8, 2, 5],
  });
  // Your lists are narrowed to the workspace, as narrowAccount does.
  for (const id of ["reviews", "myPrs", "mine"])
    assert.equal(layout.find((w) => w.id === id).source.where, "workspace");
  // The same layout by the workspace's name.
  assert.deepEqual(defaultLayout("Full", config), layout);
  assert.deepEqual(defaultLayout("Not a workspace", config), []);
});

test("a workspace with a repository and no nightly gets no Last night's run, and no board no Team in flight", () => {
  const config = settings();
  const layout = defaultLayout(config.workspaces[1], config);
  assertGrid(layout);
  assert.deepEqual(rows(layout), DRAWN.repoWithoutNightly);
  assert.ok(!layout.some((w) => w.type === "action"));
  assert.ok(!layout.some((w) => w.id === "openPrs"), "no Open PRs card: dashboard() draws none");
});

test("a board-only workspace: your lists and Team in flight, no tiles and no Milestone", () => {
  const config = settings();
  const layout = defaultLayout(config.workspaces[2], config);
  assertGrid(layout);
  assert.deepEqual(rows(layout), DRAWN.boardOnly);
  assert.deepEqual(
    layout.map((w) => [w.id, w.w]),
    [
      ["reviews", 4],
      ["inFlight", 4],
      ["myPrs", 2],
      ["mine", 2],
    ],
  );
});

test("narrow follows today's narrow Overview: the widgets in reading order are the cards one under the other", () => {
  const config = settings();
  const readingOrder = (layout) => [...layout].sort((a, b) => a.y - b.y || a.x - b.x).map((w) => w.id);
  assert.deepEqual(readingOrder(defaultLayout(ALL_REPOS, config)), DRAWN.all.flat());
  assert.deepEqual(readingOrder(defaultLayout(config.workspaces[0], config)), DRAWN.repoWithNightly.flat());
  assert.deepEqual(readingOrder(defaultLayout(config.workspaces[2], config)), DRAWN.boardOnly.flat());
});

test("untuned settings give the cards' default searches", () => {
  const config = settings();
  const all = Object.fromEntries(defaultLayout(ALL_REPOS, config).map((w) => [w.id, w]));
  assert.equal(all.reviews.source.query, DEFAULT_QUERIES.review);
  assert.equal(all.myPrs.source.query, DEFAULT_QUERIES.myPrs);
  assert.equal(all.mine.source.query, DEFAULT_QUERIES.mine);
  assert.equal(all.yourFailingPrs.source.query, `${DEFAULT_QUERIES.myPrs} status:failure`);
  const ws = Object.fromEntries(defaultLayout(config.workspaces[0], config).map((w) => [w.id, w]));
  assert.equal(ws.openBugs.source.query, "is:issue is:open type:Bug");
  assert.equal(ws.triage.source.query, "is:issue is:open label:triage");
  assert.equal(ws.customer.source.labelMatch, "customer");
  assert.equal(ws.inFlight.source.filter, "milestone:@next");
  assert.deepEqual(ws.inFlight.show.statuses, ["In Progress", "In Review"]);
  assert.deepEqual(ws.inFlight.show.excludeTypes, []);
  assert.equal(ws.inFlight.show.sort, "inStatus");
  assert.ok(ws.inFlight.show.rows.includes("since"));
  assert.deepEqual(ws.nightly.source, {
    kind: "workflow",
    workflow: "nightly.yml",
    branch: "main",
    events: ["schedule"],
    checks: [],
  });
  assert.deepEqual(ws.milestone.source, { kind: "milestone" });
  assert.equal(presetWidget("openPrs", config, config.workspaces[0]).source.query, "is:pr is:open");
});

test("tuned old settings keys fill in the presets' sources", () => {
  const checks = [{ name: "Unit tests", job: "Build", step: "Unit Tests" }];
  const config = normalizeConfig({
    account: { queries: { review: "is:pr review-requested:@me", myPrs: "is:pr author:@me", mine: "assignee:@me" } },
    workspaces: [
      {
        name: "Tuned",
        repo: "acme/tuned",
        board: { owner: "acme", number: 3 },
        queries: { triage: "is:issue label:needs-triage", prs: "is:pr is:open draft:false" },
        bugs: { query: "is:issue type:Defect", priorityField: "Severity", priorities: ["S1", "S2"] },
        customer: { labelMatch: "escalation" },
        inFlight: { filter: "milestone:v2.4", statuses: ["Doing", "Review"], excludeTypes: ["Epic"] },
        nightly: { workflow: "e2e.yml", branch: "develop", events: ["schedule", "workflow_dispatch"], checks },
      },
    ],
  });
  const all = Object.fromEntries(defaultLayout(ALL_REPOS, config).map((w) => [w.id, w]));
  assert.equal(all.reviews.source.query, "is:pr review-requested:@me");
  assert.equal(all.myPrs.source.query, "is:pr author:@me");
  assert.equal(all.mine.source.query, "assignee:@me");
  assert.equal(all.yourFailingPrs.source.query, "is:pr author:@me status:failure");
  const ws = config.workspaces[0];
  const layout = Object.fromEntries(defaultLayout(ws, config).map((w) => [w.id, w]));
  assert.equal(layout.reviews.source.query, "is:pr review-requested:@me");
  assert.equal(layout.triage.source.query, "is:issue label:needs-triage");
  assert.equal(layout.openBugs.source.query, "is:issue type:Defect");
  assert.deepEqual(layout.openBugs.show.by, { kind: "field", field: "Severity" });
  assert.deepEqual(layout.openBugs.show.values, ["S1", "S2"]);
  assert.equal(layout.customer.source.labelMatch, "escalation");
  assert.equal(layout.inFlight.source.filter, "milestone:v2.4");
  assert.deepEqual(layout.inFlight.show.statuses, ["Doing", "Review"]);
  assert.deepEqual(layout.inFlight.show.excludeTypes, ["Epic"]);
  assert.notEqual(layout.inFlight.show.statuses, ws.inFlight.statuses, "the statuses are copied");
  assert.deepEqual(layout.nightly.source, {
    kind: "workflow",
    workflow: "e2e.yml",
    branch: "develop",
    events: ["schedule", "workflow_dispatch"],
    checks,
  });
  assert.notEqual(layout.nightly.source.checks, ws.nightly.checks, "the checks are copied");
  assert.equal(presetWidget("openPrs", config, ws).source.query, "is:pr is:open draft:false");
});

test("validateWidget keeps what a widget needs and leaves out what it can't use", () => {
  assert.equal(validateWidget(null), null);
  assert.equal(validateWidget([]), null);
  assert.equal(validateWidget({ id: "a", type: "chart", x: 0, y: 0, w: 1, h: 1 }), null, "unknown type");
  assert.equal(validateWidget({ id: "a", type: "toString", x: 0, y: 0, w: 1, h: 1 }), null, "not an own type");
  assert.equal(validateWidget({ type: "count", x: 0, y: 0, w: 1, h: 1 }), null, "no id");
  assert.equal(validateWidget({ id: "", type: "count", x: 0, y: 0, w: 1, h: 1 }), null, "empty id");
  const full = {
    id: "w7k2",
    type: "count",
    preset: "triage",
    name: "  Escalations ",
    source: { kind: "search", query: "is:issue", where: { workspace: "Herdr core" } },
    show: { redAbove: 0 },
    x: 1,
    y: 2,
    w: 2,
    h: 1,
  };
  assert.deepEqual(validateWidget(full), { ...full, name: "Escalations" });
  // Sizes stay within the type's limits and the 4 columns.
  assert.deepEqual(pick(validateWidget({ id: "a", type: "count", x: 3, y: 0, w: 3, h: 2 })), [2, 0, 2, 2]);
  assert.deepEqual(pick(validateWidget({ id: "a", type: "count", x: 0, y: 0, w: 1, h: 9 })), [0, 0, 1, 6]);
  assert.deepEqual(pick(validateWidget({ id: "a", type: "prList", x: 0, y: 0, w: 1, h: 9 })), [0, 0, 2, 6]);
  assert.deepEqual(pick(validateWidget({ id: "a", type: "prList", x: -1, y: -3, w: 2.4, h: 3 })), [0, 0, 2, 3]);
  // A source the type doesn't take, or one missing what its kind needs, leaves a Blank widget.
  const blank = (source) => validateWidget({ id: "a", type: "prList", x: 0, y: 0, w: 2, h: 3, source });
  assert.equal(blank({ kind: "workflow", workflow: "x.yml" }).source, undefined);
  assert.equal(blank({ kind: "search" }).source, undefined);
  assert.equal(blank({ kind: "search", query: "is:pr", where: "everywhere" }).source, undefined);
  assert.equal(blank({ kind: "search", query: "is:pr", where: { workspace: "" } }).source, undefined);
  assert.equal(blank("is:pr").source, undefined);
  assert.deepEqual(blank({ kind: "search", query: "is:pr", where: "all" }).source, {
    kind: "search",
    query: "is:pr",
    where: "all",
  });
  // An empty name and a Show that isn't an object are left out.
  const plainWidget = validateWidget({ id: "a", type: "today", x: 0, y: 0, w: 4, h: 2, name: " ", show: [1] });
  assert.deepEqual(plainWidget, { id: "a", type: "today", x: 0, y: 0, w: 4, h: 2 });
});

/**
 * A widget's cell and size.
 * @param {{ x: number, y: number, w: number, h: number }} widget The widget.
 * @returns {number[]} `[x, y, w, h]`.
 */
function pick(widget) {
  return [widget.x, widget.y, widget.w, widget.h];
}

test("canAdd allows a second widget of every type except Today", () => {
  for (const type of WIDGET_TYPES) {
    const layout = [{ id: "a", type, x: 0, y: 0, ...TYPES[type].sizes.default }];
    assert.equal(canAdd([], type), true, `a first ${type}`);
    assert.equal(canAdd(layout, type), type !== "today", `a second ${type}`);
  }
  assert.equal(canAdd([], "chart"), false);
});

test("widgetName: the name given, else the preset's, else the type's label", () => {
  assert.equal(widgetName({ type: "count", preset: "customer", name: "Escalations" }), "Escalations");
  assert.equal(widgetName({ type: "count", preset: "customer" }), "Customer issues");
  assert.equal(widgetName({ type: "count", preset: "customer", name: "  " }), "Customer issues");
  assert.equal(widgetName({ type: "count" }), "Count card");
  assert.equal(widgetName({ type: "count", preset: "gone" }), "Count card");
  assert.equal(widgetName({ type: "chart" }), "Widget");
});

test("showOf puts a widget's own Show options over its type's defaults", () => {
  assert.deepEqual(showOf({ type: "count", show: { redAbove: 3 } }), { line: null, wide: "oldest", redAbove: 3 });
  assert.deepEqual(showOf({ type: "repoList" }), TYPES.repoList.showDefaults);
});

test("newWidgetId is short and new to the layout", () => {
  const id = newWidgetId([]);
  assert.match(id, /^w[a-z0-9]{3}$/);
  // A source that always gives the same id moves on to a longer one once that id is taken.
  const zero = () => 0;
  assert.equal(newWidgetId([], zero), "waaa");
  assert.equal(newWidgetId([{ id: "waaa" }], zero), "waaaa");
  assert.equal(newWidgetId(["waaa", "waaaa"], zero), "waaaaa");
  const ids = [];
  for (let i = 0; i < 200; i += 1) ids.push(newWidgetId(ids));
  assert.equal(new Set(ids).size, 200);
});

test("normalizeDashboards keeps the shape and unknown widgets, and drops what is malformed", () => {
  const unknown = { id: "z1", type: "chart", x: 0, y: 3, w: 2, h: 2, settings: { series: ["a"] } };
  const good = { id: "a1", type: "count", preset: "triage", x: 0, y: 0, w: 1, h: 1 };
  const raw = {
    dashboard: {
      "*": [
        good,
        unknown,
        { ...good }, // a second a1
        null,
        "a1",
        { id: "b", type: "count", x: -1, y: 0, w: 1, h: 1 },
        { id: "c", type: "count", x: 0, y: 0, w: 0, h: 1 },
        { id: "d", x: 0, y: 0, w: 1, h: 1 },
        { id: "e", type: "count", x: 0.5, y: 0, w: 1, h: 1 },
      ],
      "Herdr core": [],
      Broken: { id: "x" },
    },
    table: "not a view",
    empty: {},
  };
  const before = JSON.parse(JSON.stringify(raw));
  const dashboards = normalizeDashboards(raw);
  assert.deepEqual(dashboards, { dashboard: { "*": [good, unknown], "Herdr core": [] } });
  assert.deepEqual(raw, before, "raw is not changed");
  assert.notEqual(dashboards.dashboard["*"][1], unknown, "entries are copies");
  for (const junk of [undefined, null, [], "x", 3]) assert.deepEqual(normalizeDashboards(junk), {});
});

test("normalizeConfig: dashboards default to {} and are carried, in either file shape", () => {
  assert.deepEqual(normalizeConfig({}).dashboards, {});
  const layout = [{ id: "a1", type: "repoList", x: 0, y: 0, w: 4, h: 3 }];
  assert.deepEqual(normalizeConfig({ dashboards: { dashboard: { "*": layout } } }).dashboards, {
    dashboard: { "*": layout },
  });
  const oneRepo = normalizeConfig({ repo: "acme/one", dashboards: { dashboard: { one: layout } } });
  assert.deepEqual(oneRepo.dashboards, { dashboard: { one: layout } });
  assert.equal(oneRepo.workspaces[0].dashboards, undefined, "not read as a workspace key");
  // The rest of the settings are as before.
  const { dashboards: _dashboards, ...rest } = normalizeConfig({ account: { repos: ["a/b"] } });
  assert.deepEqual(Object.keys(rest), ["account", "workspaces", "files", "views", "viewsSaved", "toJSON"]);
});

test("withDashboardLayout writes a layout that layoutFor reads back, and null goes back to the default", () => {
  const config = settings();
  const ws = config.workspaces[0];
  const raw = { $schema: "x", account: { repos: "all" }, workspaces: [{ name: "Full", repo: "acme/full" }] };
  const edited = defaultLayout(ws, config).filter((w) => w.id !== "customer");
  edited.push({
    id: newWidgetId(edited),
    type: "today",
    preset: "today",
    source: { kind: "focus" },
    x: 0,
    y: 13,
    w: 4,
    h: 2,
  });
  const written = withDashboardLayout(raw, OVERVIEW, "Full", edited);
  assert.equal(raw.dashboards, undefined, "raw is not changed");
  assert.equal(written.$schema, "x");
  assert.deepEqual(written.account, raw.account);
  const read = normalizeConfig(written);
  assert.deepEqual(layoutFor(read, OVERVIEW, "Full"), edited);
  assert.deepEqual(layoutFor({ ...config, dashboards: read.dashboards }, OVERVIEW, ws), edited);
  // Other scopes keep their defaults.
  assert.deepEqual(layoutFor(read, OVERVIEW, ALL_REPOS), defaultLayout(ALL_REPOS, read));
  // A second layout sits beside the first.
  const both = withDashboardLayout(written, OVERVIEW, ALL_REPOS, []);
  assert.deepEqual(Object.keys(both.dashboards.dashboard), ["Full", "*"]);
  assert.deepEqual(layoutFor(normalizeConfig(both), OVERVIEW, ALL_REPOS), [], "an emptied layout stays empty");
  // Null removes a layout, then the view, then dashboards.
  const one = withDashboardLayout(both, OVERVIEW, "Full", null);
  assert.deepEqual(Object.keys(one.dashboards.dashboard), ["*"]);
  const none = withDashboardLayout(one, OVERVIEW, ALL_REPOS, null);
  assert.equal("dashboards" in none, false);
  assert.deepEqual(layoutFor(normalizeConfig(none), OVERVIEW, ws), defaultLayout(ws, config));
  assert.deepEqual(withDashboardLayout({}, OVERVIEW, ALL_REPOS, null), {});
});

test("a widget of an unknown type survives a save, and layoutFor leaves it out", () => {
  const unknown = { id: "z1", type: "chart", x: 2, y: 0, w: 2, h: 2, settings: { series: ["a"] } };
  const known = { id: "a1", type: "count", preset: "triage", x: 0, y: 0, w: 1, h: 1 };
  const raw = { dashboards: { dashboard: { "*": [known, unknown] } } };
  const config = normalizeConfig(raw);
  const shown = layoutFor(config, OVERVIEW, ALL_REPOS);
  assert.deepEqual(shown, [known]);
  const moved = shown.map((w) => ({ ...w, x: 1 }));
  const saved = withDashboardLayout(raw, OVERVIEW, ALL_REPOS, moved);
  assert.deepEqual(saved.dashboards.dashboard["*"], [{ ...known, x: 1 }, unknown]);
  assert.deepEqual(normalizeConfig(saved).dashboards.dashboard["*"], [{ ...known, x: 1 }, unknown]);
});

test("layoutFor shows one Today, and another view without a layout is empty", () => {
  const today = (id) => ({ id, type: "today", x: 0, y: 0, w: 4, h: 2 });
  const config = normalizeConfig({ dashboards: { dashboard: { "*": [today("t1"), { ...today("t2"), y: 2 }] } } });
  assert.deepEqual(
    layoutFor(config, OVERVIEW, ALL_REPOS).map((w) => w.id),
    ["t1"],
  );
  assert.deepEqual(layoutFor(config, "my-view", ALL_REPOS), []);
});
