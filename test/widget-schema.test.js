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
const { WIDGET_TYPES, normalizeConfig, normalizeDashboards, withDashboardLayout } =
  await import("../mods/alp/config.js");
const { DEFAULT_QUERIES } = await import("../mods/alp/defaults.js");
const { sourceOf } = await import("../mods/alp/filters.js");
await import("../mods/alp/config.js");
const {
  ALL_REPOS,
  MIN_WIDTH,
  OVERVIEW,
  PRESETS,
  TYPES,
  canAdd,
  defaultLayout,
  layoutFor,
  newWidgetId,
  presetById,
  presetWidget,
  presetFilter,
  showOf,
  typeWidget,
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
 * Checks a layout follows the grid: within 12 columns, within each type's limits, nothing
 * overlapping, and every widget packed up (on row 0, or with a widget right above it).
 * @param {object[]} layout The widgets.
 * @returns {void}
 * @throws {AssertionError} When it doesn't.
 */
function assertGrid(layout) {
  const covers = (a, x, y) => x >= a.x && x < a.x + a.w && y >= a.y && y < a.y + a.h;
  for (const widget of layout) {
    const { min, max } = TYPES[widget.type].sizes;
    assert.ok(widget.x + widget.w <= 12, `${widget.id} fits in 12 columns`);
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
  // On the 12 columns every type can be made as narrow as a sixth of the row (MIN_WIDTH); the
  // number types grow as tall as a list, and up to half the row.
  for (const type of ["count", "statistics", "action"]) assert.equal(limits(type), "2x1-6x6");
  for (const type of ["prList", "issueList", "repoList", "milestone"]) assert.equal(limits(type), "2x2-12x6");
  assert.equal(limits("today"), "2x2-12x4");
  for (const type of WIDGET_TYPES) assert.equal(TYPES[type].sizes.min.w, MIN_WIDTH, type);
  assert.equal(MIN_WIDTH, 2);
  // The sizes a new widget starts at are today's, on the 12 columns.
  assert.deepEqual(TYPES.today.sizes.default, { w: 12, h: 2 });
  assert.deepEqual(TYPES.prList.sizes.default, { w: 6, h: 3 });
  assert.deepEqual(TYPES.count.sizes.default, { w: 3, h: 1 });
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
    redBranches: [0, 0, 6, 1],
    yourFailingPrs: [6, 0, 6, 1],
    reviews: [0, 1, 12, 3],
    myPrs: [0, 4, 6, 3],
    mine: [6, 4, 6, 5],
    repos: [0, 9, 12, 3],
  });
  // Your lists are on Alp's filters, which follow the view: every repo in scope here. With
  // `inline` (migrate.js) they carry the preset's search, Where and all.
  assert.deepEqual(layout.find((w) => w.id === "reviews").source, { filter: "reviews" });
  const inline = defaultLayout(ALL_REPOS, config, { inline: true });
  assert.equal(inline.find((w) => w.id === "reviews").source.where, "all");
  assert.deepEqual(
    inline.map((w) => [w.id, w.x, w.y, w.w, w.h]),
    layout.map((w) => [w.id, w.x, w.y, w.w, w.h]),
    "the same places",
  );
  // Today is on no default layout.
  assert.ok(!layout.some((w) => w.type === "today"));
});

test("a workspace with a repository, a board and a nightly: its tiles, then the cards in today's order", () => {
  const config = settings();
  const layout = defaultLayout(config.workspaces[0], config, { nightly: true });
  assertGrid(layout);
  assert.deepEqual(rows(layout), DRAWN.repoWithNightly);
  const at = Object.fromEntries(layout.map((w) => [w.id, [w.x, w.y, w.w, w.h]]));
  assert.deepEqual(at, {
    openBugs: [0, 0, 3, 1],
    triage: [3, 0, 3, 1],
    customer: [6, 0, 3, 1],
    nightly: [9, 0, 3, 1],
    milestone: [0, 1, 6, 3],
    reviews: [6, 1, 6, 3],
    inFlight: [0, 4, 12, 4],
    myPrs: [0, 8, 6, 3],
    mine: [6, 8, 6, 5],
  });
  // Your lists are on Alp's filters; inline, they are narrowed to the workspace, as narrowAccount does.
  for (const id of ["reviews", "myPrs", "mine"])
    assert.deepEqual(layout.find((w) => w.id === id).source, { filter: id });
  const inline = defaultLayout(config.workspaces[0], config, { nightly: true, inline: true });
  for (const id of ["reviews", "myPrs", "mine"])
    assert.equal(inline.find((w) => w.id === id).source.where, "workspace");
  // The same layout by the workspace's name; without a nightly asked for, none.
  assert.deepEqual(defaultLayout("Full", config, { nightly: true }), layout);
  assert.ok(!defaultLayout("Full", config).some((w) => w.id === "nightly"));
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
      ["reviews", 12],
      ["inFlight", 12],
      ["myPrs", 6],
      ["mine", 6],
    ],
  );
});

test("narrow follows today's narrow Overview: the widgets in reading order are the cards one under the other", () => {
  const config = settings();
  const readingOrder = (layout) => [...layout].sort((a, b) => a.y - b.y || a.x - b.x).map((w) => w.id);
  assert.deepEqual(readingOrder(defaultLayout(ALL_REPOS, config)), DRAWN.all.flat());
  assert.deepEqual(
    readingOrder(defaultLayout(config.workspaces[0], config, { nightly: true })),
    DRAWN.repoWithNightly.flat(),
  );
  assert.deepEqual(readingOrder(defaultLayout(config.workspaces[2], config)), DRAWN.boardOnly.flat());
});

test("the default layouts' widgets are on Alp's filters, which give the built-in searches", () => {
  const config = settings();
  const all = Object.fromEntries(defaultLayout(ALL_REPOS, config).map((w) => [w.id, w]));
  /** A widget's source as it resolves against these settings' filters. */
  const src = (widget) => sourceOf(widget, config.filters);
  assert.equal(src(all.reviews).query, DEFAULT_QUERIES.review);
  assert.equal(src(all.myPrs).query, DEFAULT_QUERIES.myPrs);
  assert.equal(src(all.mine).query, DEFAULT_QUERIES.mine);
  assert.equal(src(all.yourFailingPrs).query, `${DEFAULT_QUERIES.myPrs} status:failure`);
  const ws = Object.fromEntries(defaultLayout(config.workspaces[0], config, { nightly: true }).map((w) => [w.id, w]));
  assert.equal(src(ws.openBugs).query, "is:issue is:open type:Bug");
  assert.deepEqual(ws.openBugs.show.by, { kind: "field", field: "Priority" });
  assert.deepEqual(ws.openBugs.show.values, ["Blocker", "Critical", "Major", "Minor"]);
  assert.equal(src(ws.triage).query, "is:issue is:open label:triage");
  assert.equal(src(ws.customer).labelMatch, "customer");
  assert.equal(src(ws.inFlight).filter, "milestone:@next");
  // Each preset's own search is its filter's, word for word.
  for (const widget of [...Object.values(all), ...Object.values(ws)]) {
    const id = presetFilter(widget.preset);
    if (!id) continue;
    const own = presetWidget(widget.preset, config, widget.id in all ? null : config.workspaces[0]).source;
    const resolved = src(widget);
    assert.equal(resolved.query ?? resolved.filter, own.query ?? own.filter, widget.id);
    assert.equal(resolved.labelMatch, own.labelMatch, widget.id);
  }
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

test("the presets read the workspace's board statuses and priority field", () => {
  const config = normalizeConfig({
    workspaces: [
      {
        name: "Team",
        repo: "acme/team",
        board: { owner: "acme", number: 3 },
        statuses: ["Backlog", "Doing", "Review", "Done", "On hold"],
        priorityField: "Severity",
      },
    ],
  });
  const ws = config.workspaces[0];
  assert.deepEqual(presetWidget("inFlight", config, ws).show.statuses, ["Doing", "Review"]);
  assert.deepEqual(presetWidget("openBugs", config, ws).show.by, { kind: "field", field: "Severity" });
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
    x: 3,
    y: 2,
    w: 6,
    h: 1,
  };
  assert.deepEqual(validateWidget(full), { ...full, name: "Escalations" });
  // Sizes stay within the type's limits and the 12 columns.
  assert.deepEqual(pick(validateWidget({ id: "a", type: "count", x: 9, y: 0, w: 9, h: 2 })), [6, 0, 6, 2]);
  assert.deepEqual(pick(validateWidget({ id: "a", type: "count", x: 0, y: 0, w: 1, h: 9 })), [0, 0, 2, 6]);
  assert.deepEqual(pick(validateWidget({ id: "a", type: "prList", x: 0, y: 0, w: 2, h: 9 })), [0, 0, 2, 6]);
  assert.deepEqual(pick(validateWidget({ id: "a", type: "prList", x: -1, y: -3, w: 6.4, h: 3 })), [0, 0, 6, 3]);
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
  const plainWidget = validateWidget({ id: "a", type: "today", x: 0, y: 0, w: 12, h: 2, name: " ", show: [1] });
  assert.deepEqual(plainWidget, { id: "a", type: "today", x: 0, y: 0, w: 12, h: 2 });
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
  assert.deepEqual(showOf({ type: "count", show: { redAbove: 3 } }), { wide: "oldest", redAbove: 3 });
  assert.deepEqual(showOf({ type: "repoList" }), TYPES.repoList.showDefaults);
});

test("a new Statistics card starts stacked; a stored one without a chart keeps its bars", () => {
  assert.equal(typeWidget("statistics").show.chart, "stacked");
  assert.equal(showOf(typeWidget("statistics")).chart, "stacked");
  // A card saved before the Chart option, or laid out from a preset, reads "bars", as it drew.
  const stored = validateWidget({ id: "w1", type: "statistics", source: { filter: "mine" }, show: { by: null } });
  assert.equal(stored.show.chart, undefined, "nothing is written into a stored card");
  assert.equal(showOf(stored).chart, "bars");
  assert.equal(showOf(presetWidget("openBugs", { workspaces: [] }, null)).chart, "bars");
  assert.equal(showOf({ type: "statistics", show: { chart: "stacked" } }).chart, "stacked");
});

test("a Count card has no line under its number, and a Milestone no list options", () => {
  assert.equal("line" in TYPES.count.showDefaults, false);
  for (const id of ["triage", "yourFailingPrs", "reviewCount", "mineCount"]) {
    assert.equal("line" in presetWidget(id, { workspaces: [] }, null).show, false, id);
  }
  assert.deepEqual(TYPES.milestone.showDefaults, {});
  assert.deepEqual(TYPES.milestone.sizes.min, { w: 2, h: 2 });
  assert.deepEqual(TYPES.milestone.sizes.default, { w: 6, h: 3 });
  // A stored 2-wide Milestone (a sixth of the row) stays 2 wide.
  assert.equal(validateWidget({ id: "m", type: "milestone", x: 10, y: 0, w: 2, h: 2 }).w, 2);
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
  const layout = [{ id: "a1", type: "repoList", x: 0, y: 0, w: 12, h: 3 }];
  assert.deepEqual(normalizeConfig({ gridColumns: 12, dashboards: { dashboard: { "*": layout } } }).dashboards, {
    dashboard: { "*": layout },
  });
  // A file from before the 12 columns has its layouts in 4: they move onto 12.
  const old = [{ id: "a1", type: "repoList", x: 0, y: 0, w: 4, h: 3 }];
  const oneRepo = normalizeConfig({ repo: "acme/one", dashboards: { dashboard: { one: old } } });
  assert.deepEqual(oneRepo.dashboards, { dashboard: { one: layout } });
  assert.equal(oneRepo.workspaces[0].dashboards, undefined, "not read as a workspace key");
  // The rest of the settings are as before.
  const { dashboards: _dashboards, ...rest } = normalizeConfig({ account: { repos: ["a/b"] } });
  assert.deepEqual(Object.keys(rest), [
    "account",
    "workspaces",
    "files",
    "views",
    "viewsSaved",
    "filters",
    "filtersSaved",
    "toJSON",
  ]);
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
    w: 12,
    h: 2,
  });
  const written = withDashboardLayout(raw, OVERVIEW, "Full", edited);
  assert.equal(written.gridColumns, 12, "a file with a layout says it is on 12 columns");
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
  const unknown = { id: "z1", type: "chart", x: 6, y: 0, w: 6, h: 2, settings: { series: ["a"] } };
  const known = { id: "a1", type: "count", preset: "triage", x: 0, y: 0, w: 3, h: 1 };
  const raw = { gridColumns: 12, dashboards: { dashboard: { "*": [known, unknown] } } };
  const config = normalizeConfig(raw);
  const shown = layoutFor(config, OVERVIEW, ALL_REPOS);
  assert.deepEqual(shown, [known]);
  const moved = shown.map((w) => ({ ...w, x: 3 }));
  const saved = withDashboardLayout(raw, OVERVIEW, ALL_REPOS, moved);
  assert.deepEqual(saved.dashboards.dashboard["*"], [{ ...known, x: 3 }, unknown]);
  assert.deepEqual(normalizeConfig(saved).dashboards.dashboard["*"], [{ ...known, x: 3 }, unknown]);
});

test("layoutFor shows one Today, and another view without a layout is empty", () => {
  const today = (id) => ({ id, type: "today", x: 0, y: 0, w: 12, h: 2 });
  const config = normalizeConfig({ dashboards: { dashboard: { "*": [today("t1"), { ...today("t2"), y: 2 }] } } });
  assert.deepEqual(
    layoutFor(config, OVERVIEW, ALL_REPOS).map((w) => w.id),
    ["t1"],
  );
  assert.deepEqual(layoutFor(config, "my-view", ALL_REPOS), []);
});

test("each type starts on its default filter, or a source of its own", () => {
  const starts = Object.fromEntries(
    Object.keys(TYPES).map((type) => [type, TYPES[type].defaultFilter ?? TYPES[type].defaultSource.kind]),
  );
  assert.deepEqual(starts, {
    prList: "reviews",
    issueList: "mine",
    count: "reviews",
    statistics: "mine",
    action: "branches",
    milestone: "milestone",
    today: "focus",
    repoList: "repos",
  });
  for (const type of ["action", "milestone", "today", "repoList"]) assert.deepEqual(TYPES[type].filters, []);
  const stats = typeWidget("statistics");
  assert.deepEqual(stats, {
    type: "statistics",
    source: { filter: "mine" },
    show: { by: { kind: "status" }, chart: "stacked" },
    x: 0,
    y: 0,
    w: 3,
    h: 1,
  });
  assert.deepEqual(typeWidget("milestone").source, { kind: "milestone" });
  assert.equal(typeWidget("prList").show, undefined);
  assert.throws(() => typeWidget("chart"), /no widget type/);
  // Every type's widget validates as it is.
  for (const type of Object.keys(TYPES)) {
    const widget = { id: "w1", ...typeWidget(type) };
    assert.deepEqual(validateWidget(widget), widget, type);
  }
});

test("validateWidget keeps a filter source on a type that takes filters, and only there", () => {
  const at = { x: 0, y: 0, w: 2, h: 3 };
  assert.deepEqual(validateWidget({ id: "a", type: "prList", source: { filter: "f3k9" }, ...at }).source, {
    filter: "f3k9",
  });
  assert.equal(validateWidget({ id: "a", type: "milestone", source: { filter: "mine" }, ...at }).source, undefined);
  assert.equal(validateWidget({ id: "a", type: "prList", source: { filter: "" }, ...at }).source, undefined);
});

test("a widget on a filter is called by the filter's name until it is renamed", () => {
  const filters = [{ id: "reviews", name: "Reviews for me" }];
  const widget = { type: "count", preset: "reviewCount", source: { filter: "reviews" } };
  assert.equal(widgetName(widget, filters), "Reviews for me");
  assert.equal(widgetName(widget), "Review requests", "without the filters, the preset's name");
  assert.equal(widgetName({ ...widget, name: "Mine" }, filters), "Mine");
  assert.equal(widgetName({ type: "count", source: { filter: "gone" } }, filters), "Count card");
});
