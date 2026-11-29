// Tests for mods/alp/filters.js, the filter library, and its part of config.js: node --test test/
//
// config.js imports `home` and `readTextFile` from "herdr", which only exists inside Herdr. A
// resolve hook (registered before the modules load) answers "herdr" with a stub, so the modules
// load as they ship, unchanged. filters.js itself imports nothing of Herdr's.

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

const { normalizeConfig, withFilters, withFiltersDashboardsAndViews, withDashboardLayout } =
  await import("../mods/alp/config.js");
const { DEFAULT_QUERIES, DEFAULT_SEARCHES } = await import("../mods/alp/defaults.js");
const {
  BUILTIN_FILTERS,
  allFilters,
  defaultFilterFor,
  duplicateFilter,
  filterById,
  filterFromSource,
  filtersFor,
  newFilterId,
  normalizeFilters,
  removeFilter,
  restoreDefaultFilters,
  saveFilter,
  savedFilterId,
  sourceOf,
  uniqueFilterName,
  usedBy,
  withSourceOf,
} = await import("../mods/alp/filters.js");
const { ALL_REPOS, OVERVIEW, defaultLayout, layoutFor, presetFilter, presetWidget, widgetName } =
  await import("../mods/alp/widget-schema.js");

/** The built-in ids, in the library's order. */
const BUILTIN_IDS = [
  "reviews",
  "myPrs",
  "failingPrs",
  "waitingOnCi",
  "openPrs",
  "mine",
  "triage",
  "customer",
  "openBugs",
  "unassigned",
  "inFlight",
];

/** One of your filters, as the file holds it. */
const ESCALATIONS = {
  id: "f3k9",
  name: "Escalations",
  returns: "issues",
  query: "is:issue is:open label:customer-escalation",
  where: "workspace",
};

/**
 * A widget on a filter, placed.
 * @param {string} id The widget's id.
 * @param {string} type Its type.
 * @param {string} filter The filter's id.
 * @param {object} [more] More of the widget.
 * @returns {object} The widget.
 */
const on = (id, type, filter, more = {}) => ({ id, type, source: { filter }, x: 0, y: 0, w: 2, h: 3, ...more });

/**
 * Settings with one workspace (a repository and a board), a stored Overview layout for it, a
 * Dashboard view of its own, a Table view and a Board view, as a file this Alp wrote.
 * @param {object[]} [filters] The stored filters.
 * @returns {object} The normalized settings.
 */
function settings(filters = [ESCALATIONS]) {
  return normalizeConfig({
    workspaces: [{ name: "Herdr core", repo: "acme/core", board: { owner: "acme", number: 1 } }],
    views: [
      { id: "dashboard", name: "Overview", layout: "dashboard", switch: true },
      { id: "support", name: "Support", layout: "dashboard", switch: false },
      { id: "rows", name: "Support table", layout: "table", source: { filter: "f3k9" } },
      { id: "board", name: "Board", layout: "board", source: { filter: "inFlight" } },
    ],
    dashboards: {
      dashboard: {
        "Herdr core": [
          on("esc", "count", "f3k9", { name: "Escalations here", w: 1, h: 1 }),
          on("rev", "prList", "reviews"),
        ],
      },
      support: { "*": [on("heat", "issueList", "f3k9", { name: "Customer heat" })] },
    },
    filters,
  });
}

test("Alp's 11 filters are listed in order, with today's built-in searches", () => {
  const all = allFilters([]);
  assert.deepEqual(
    all.map((filter) => filter.id),
    BUILTIN_IDS,
  );
  assert.deepEqual(
    BUILTIN_FILTERS.map((filter) => filter.id),
    BUILTIN_IDS,
  );
  assert.ok(all.every((filter) => filter.builtin === true && !filter.edited));
  const byId = Object.fromEntries(all.map((filter) => [filter.id, filter]));
  assert.equal(byId.reviews.query, DEFAULT_QUERIES.review);
  assert.equal(byId.myPrs.query, DEFAULT_QUERIES.myPrs);
  assert.equal(byId.mine.query, DEFAULT_QUERIES.mine);
  assert.equal(byId.failingPrs.query, `${DEFAULT_QUERIES.myPrs} status:failure`);
  assert.equal(byId.triage.query, DEFAULT_SEARCHES.triage);
  assert.equal(byId.customer.labelMatch, "customer");
  assert.deepEqual(byId.inFlight.board, { filter: "milestone:@next" });
  assert.equal(byId.reviews.where, undefined, "your lists follow the view");
  assert.equal(byId.triage.where, "workspace");
  // Each one's search is its presets', word for word, so nothing shown changes.
  const config = normalizeConfig({ workspaces: [{ name: "W", repo: "a/w", board: { owner: "a", number: 1 } }] });
  for (const preset of ["reviews", "reviewCount", "myPrsByDecision", "yourFailingPrs", "waitingOnCi", "openPrs"]) {
    const own = presetWidget(preset, config, config.workspaces[0]).source;
    assert.equal(byId[presetFilter(preset)].query, own.query, preset);
  }
  for (const preset of ["mine", "mineCount", "triage", "customer", "openBugs", "unassigned", "inFlight"]) {
    const own = presetWidget(preset, config, config.workspaces[0]).source;
    const resolved = sourceOf(
      { type: presetWidget(preset, config, null).type, source: { filter: presetFilter(preset) } },
      [],
    );
    assert.equal(resolved.query ?? resolved.filter, own.query ?? own.filter, preset);
    assert.equal(resolved.labelMatch, own.labelMatch, preset);
    assert.equal(resolved.where ?? "workspace", own.where ?? "workspace", preset);
  }
});

test("a built-in edited stores only what changed, and editing it back stores nothing", () => {
  const triage = filterById([], "triage");
  const stored = saveFilter([], { ...triage, query: "is:issue is:open label:needs-triage" });
  assert.deepEqual(stored, [{ id: "triage", builtin: true, query: "is:issue is:open label:needs-triage" }]);
  const edited = filterById(stored, "triage");
  assert.equal(edited.query, "is:issue is:open label:needs-triage");
  assert.equal(edited.name, "To triage");
  assert.equal(edited.where, "workspace");
  assert.equal(edited.edited, true);
  assert.equal(edited.builtin, true);
  // The same place in the library.
  assert.deepEqual(
    allFilters(stored).map((filter) => filter.id),
    BUILTIN_IDS,
  );
  // Renamed too, and back.
  const renamed = saveFilter(stored, { ...edited, name: "Needs triage" });
  assert.deepEqual(renamed, [
    { id: "triage", builtin: true, name: "Needs triage", query: "is:issue is:open label:needs-triage" },
  ]);
  assert.deepEqual(saveFilter(renamed, triage), []);
  // A field left out is stored as null: the edit follows the view instead of the workspace.
  const { where: _where, ...anywhere } = triage;
  const roaming = saveFilter([], anywhere);
  assert.deepEqual(roaming, [{ id: "triage", builtin: true, where: null }]);
  assert.equal("where" in filterById(roaming, "triage"), false);
  // The file's list reads back the same.
  assert.deepEqual(normalizeFilters(JSON.parse(JSON.stringify(renamed))), renamed);
  assert.deepEqual(normalizeFilters([{ id: "triage", builtin: true, query: DEFAULT_SEARCHES.triage }]), []);
});

test("a built-in removed leaves the library, and Restore default filters brings it back and resets edits", () => {
  const config = normalizeConfig({ filters: [] });
  // On All repos alone, nothing uses To triage.
  assert.deepEqual(usedBy(config, "triage"), []);
  const removed = removeFilter(config, "triage");
  assert.deepEqual(removed, {
    stored: [{ id: "triage", builtin: true, removed: true }],
    dashboards: null,
    views: null,
  });
  assert.equal(filterById(removed.stored, "triage"), null);
  assert.ok(!allFilters(removed.stored).some((filter) => filter.id === "triage"));
  const edited = saveFilter(removed.stored, { ...filterById([], "reviews"), name: "Reviews" });
  const mine = saveFilter(edited, ESCALATIONS);
  const restored = restoreDefaultFilters(mine);
  assert.deepEqual(restored, [ESCALATIONS], "your filters stay");
  assert.deepEqual(
    allFilters(restored).map((filter) => filter.id),
    [...BUILTIN_IDS, "f3k9"],
  );
  assert.equal(filterById(restored, "reviews").name, "Waiting for your review");
  // Saving a removed built-in brings it back too.
  assert.deepEqual(saveFilter(removed.stored, filterById([], "triage")), []);
});

test("your filters are added, saved in place, checked, and duplicated", () => {
  const added = saveFilter([], ESCALATIONS);
  assert.deepEqual(added, [ESCALATIONS]);
  assert.deepEqual(
    allFilters(added).map((filter) => filter.id),
    [...BUILTIN_IDS, "f3k9"],
    "after Alp's",
  );
  const changed = saveFilter(added, { ...ESCALATIONS, query: "is:issue label:esc" });
  assert.equal(changed.length, 1);
  assert.equal(changed[0].query, "is:issue label:esc");
  // Without an id, it gets one; one that can't work changes nothing.
  const fresh = saveFilter(added, { name: "Stale PRs", returns: "prs", query: "is:pr is:open updated:<@today-14d" });
  assert.equal(fresh.length, 2);
  assert.match(fresh[1].id, /^f[a-z0-9]{3}$/);
  assert.equal(saveFilter(added, { id: "x", name: "No query", returns: "issues" }), added);
  assert.equal(saveFilter(added, { id: "x", name: "Odd", returns: "commits", query: "x" }), added);
  // A Where or label match of the wrong shape is left out; an empty name reads "Filter".
  assert.deepEqual(
    saveFilter([], { id: "f1", name: " ", returns: "issues", query: "q", where: "nowhere", labelMatch: 3 }),
    [{ id: "f1", name: "Filter", returns: "issues", query: "q" }],
  );
  // A board filter keeps its board part only.
  assert.deepEqual(
    saveFilter([], {
      id: "f2",
      name: "Bugs",
      returns: "items",
      board: { filter: "type:Bug", workspace: "W" },
      query: "x",
    }),
    [{ id: "f2", name: "Bugs", returns: "items", board: { filter: "type:Bug", workspace: "W" } }],
  );

  // Duplicate: yours or Alp's, as one of yours, "(copy)" made unique.
  const one = duplicateFilter(added, "f3k9");
  assert.equal(one.stored.length, 2);
  const copied = filterById(one.stored, one.id);
  assert.deepEqual({ ...copied, id: "x" }, { ...ESCALATIONS, id: "x", name: "Escalations (copy)" });
  const two = duplicateFilter(one.stored, "f3k9");
  assert.equal(filterById(two.stored, two.id).name, "Escalations (copy) 2");
  const ofAlp = duplicateFilter([], "reviews", "Core reviews");
  const theirs = filterById(ofAlp.stored, ofAlp.id);
  assert.equal(theirs.builtin, undefined);
  assert.equal(theirs.name, "Core reviews");
  assert.equal(theirs.query, DEFAULT_QUERIES.review);
  assert.equal(duplicateFilter([], "nope"), null);
});

test("normalizeFilters drops what can't be used and keeps a newer Alp's built-ins", () => {
  const raw = [
    ESCALATIONS,
    { ...ESCALATIONS, name: "Second f3k9" },
    null,
    "f1",
    { name: "No id", returns: "prs", query: "q" },
    { id: "reviews", builtin: true, removed: true, query: "ignored with it" },
    { id: "future", builtin: true, removed: true },
    { id: "own", name: "Board", returns: "items", board: { filter: "" } },
  ];
  const before = JSON.parse(JSON.stringify(raw));
  const stored = normalizeFilters(raw);
  assert.deepEqual(
    stored.map((entry) => entry.id),
    ["f3k9", "reviews", "future", "own"],
  );
  assert.equal(stored[1].removed, true);
  assert.deepEqual(raw, before, "raw is not changed");
  assert.deepEqual(normalizeFilters("junk"), []);
  assert.deepEqual(
    allFilters(stored).map((filter) => filter.id),
    [...BUILTIN_IDS.filter((id) => id !== "reviews"), "f3k9", "own"],
  );
});

test("usedBy lists every widget and view on a filter, across dashboards and views", () => {
  const config = settings();
  assert.deepEqual(usedBy(config, "f3k9"), [
    {
      kind: "widget",
      viewId: "dashboard",
      viewName: "Overview",
      scope: "Herdr core",
      scopeName: "Herdr core",
      widgetId: "esc",
      widgetName: "Escalations here",
      type: "count",
    },
    {
      kind: "widget",
      viewId: "support",
      viewName: "Support",
      scope: ALL_REPOS,
      scopeName: "All repos",
      widgetId: "heat",
      widgetName: "Customer heat",
      type: "issueList",
    },
    {
      kind: "view",
      viewId: "rows",
      viewName: "Support table",
      scope: null,
      scopeName: null,
      widgetId: null,
      widgetName: null,
      type: "table",
    },
  ]);
  // The Overview's default layouts count too: All repos is never edited here.
  const reviews = usedBy(config, "reviews");
  assert.deepEqual(
    reviews.map((use) => [use.viewId, use.scope, use.widgetId, use.widgetName]),
    [
      ["dashboard", ALL_REPOS, "reviews", "Waiting for your review"],
      ["dashboard", "Herdr core", "rev", "Waiting for your review"],
    ],
  );
  assert.deepEqual(
    usedBy(config, "inFlight").map((use) => use.viewId),
    ["board"],
  );
  assert.deepEqual(usedBy(config, "waitingOnCi"), []);
});

test("removeFilter refuses while in use, and replaces correctly", () => {
  const config = settings();
  assert.equal(removeFilter(config, "f3k9"), null, "in use, no replacement");
  assert.equal(removeFilter(config, "f3k9", "f3k9"), null, "not itself");
  assert.equal(removeFilter(config, "f3k9", "gone"), null, "the replacement must be there");
  assert.equal(removeFilter(config, "f3k9", "reviews"), null, "an Issue list can't draw PRs");
  assert.equal(removeFilter(config, "nope", "mine"), null);

  const result = removeFilter(config, "f3k9", "customer");
  assert.deepEqual(result.stored, []);
  assert.deepEqual(result.dashboards.dashboard["Herdr core"][0].source, { filter: "customer" });
  assert.deepEqual(result.dashboards.dashboard["Herdr core"][1].source, { filter: "reviews" }, "others stay");
  assert.equal(result.dashboards.dashboard["Herdr core"][0].name, "Escalations here", "and keep the rest");
  assert.deepEqual(result.dashboards.support["*"][0].source, { filter: "customer" });
  assert.equal(result.dashboards.dashboard[ALL_REPOS], undefined, "a default layout not using it stays default");
  assert.deepEqual(result.views[2].source, { filter: "customer" });
  assert.equal(result.views[3], config.views[3], "views not on it are the same");
  assert.deepEqual(config.views[2].source, { filter: "f3k9" }, "config is not changed");

  // Alp's filter, used by a default layout: that layout is written out, its widget moved.
  const own = saveFilter(config.filters, { id: "f9", name: "Core reviews", returns: "prs", query: "is:pr is:open" });
  const builtin = removeFilter({ ...config, filters: own }, "reviews", "f9");
  assert.deepEqual(builtin.stored.at(-1), { id: "reviews", builtin: true, removed: true });
  const allRepos = builtin.dashboards.dashboard[ALL_REPOS];
  assert.deepEqual(
    allRepos.map((widget) => widget.id),
    defaultLayout(ALL_REPOS, config).map((widget) => widget.id),
  );
  assert.deepEqual(allRepos.find((widget) => widget.id === "reviews").source, { filter: "f9" });
  assert.deepEqual(builtin.dashboards.dashboard["Herdr core"][1].source, { filter: "f9" });
  assert.equal(builtin.views, null, "no view was on it");

  // The combined writer writes all three; the reloaded settings point at the replacement.
  const file = { workspaces: config.workspaces, views: config.views, dashboards: config.dashboards, filters: own };
  const next = withFiltersDashboardsAndViews(file, {
    filters: builtin.stored,
    dashboards: builtin.dashboards,
    views: builtin.views,
  });
  const reloaded = normalizeConfig(next);
  assert.equal(filterById(reloaded.filters, "reviews"), null);
  assert.deepEqual(usedBy(reloaded, "reviews"), []);
  assert.equal(usedBy(reloaded, "f9").length, 2);
  assert.deepEqual(layoutFor(reloaded, OVERVIEW, ALL_REPOS).find((w) => w.id === "reviews").source, { filter: "f9" });
  assert.deepEqual(next.views, config.views, "views left as the file had them");
});

test("filtersFor offers each type only what it can draw, and each type has its default", () => {
  const stored = [ESCALATIONS, { id: "f2", name: "Stale PRs", returns: "prs", query: "is:pr" }];
  /** The ids of the filters a type is offered. */
  const ids = (type) => filtersFor(stored, type).map((filter) => filter.id);
  assert.deepEqual(ids("prList"), ["reviews", "myPrs", "failingPrs", "waitingOnCi", "openPrs", "f2"]);
  assert.deepEqual(ids("issueList"), ["mine", "triage", "customer", "openBugs", "unassigned", "inFlight", "f3k9"]);
  assert.deepEqual(ids("count"), [...BUILTIN_IDS.filter((id) => id !== "inFlight"), "f3k9", "f2"]);
  assert.deepEqual(ids("statistics"), [...BUILTIN_IDS, "f3k9", "f2"]);
  assert.deepEqual(ids("table"), [...BUILTIN_IDS, "f3k9", "f2"]);
  assert.deepEqual(ids("board"), ["inFlight"]);
  for (const type of ["action", "milestone", "today", "repoList", "chart"]) assert.deepEqual(ids(type), []);
  assert.equal(defaultFilterFor("prList"), "reviews");
  assert.equal(defaultFilterFor("issueList"), "mine");
  assert.equal(defaultFilterFor("count"), "reviews");
  assert.equal(defaultFilterFor("statistics"), "mine");
  for (const type of ["action", "milestone", "today", "repoList"]) assert.equal(defaultFilterFor(type), null);
});

test("sourceOf resolves a filter to the inline source, and says when it can't", () => {
  assert.deepEqual(sourceOf({ type: "prList", source: { filter: "reviews" } }, []), {
    kind: "search",
    query: DEFAULT_QUERIES.review,
  });
  assert.deepEqual(sourceOf({ type: "count", source: { filter: "customer" } }, []), {
    kind: "search",
    query: "is:issue is:open",
    where: "workspace",
    labelMatch: "customer",
  });
  assert.deepEqual(sourceOf({ type: "issueList", source: { filter: "inFlight" } }, []), {
    kind: "board",
    filter: "milestone:@next",
  });
  assert.deepEqual(sourceOf({ layout: "table", source: { filter: "f3k9" } }, [ESCALATIONS]), {
    kind: "search",
    query: ESCALATIONS.query,
    where: "workspace",
  });
  // An edit is what it resolves to.
  const edited = saveFilter([], { ...filterById([], "reviews"), query: "is:pr review-requested:@me" });
  assert.equal(sourceOf({ type: "prList", source: { filter: "reviews" } }, edited).query, "is:pr review-requested:@me");
  // Removed, missing, or what the widget can't draw.
  const gone = { missing: "filter", message: "Its filter was removed. Pick another in its settings." };
  assert.deepEqual(sourceOf({ type: "prList", source: { filter: "f3k9" } }, []), gone);
  assert.deepEqual(
    sourceOf({ type: "prList", source: { filter: "reviews" } }, [{ id: "reviews", builtin: true, removed: true }]),
    gone,
  );
  const wrong = sourceOf({ type: "prList", source: { filter: "mine" } }, []);
  assert.equal(wrong.missing, "filter");
  assert.match(wrong.message, /issues, which a PR list can't show/);
  assert.equal(sourceOf({ layout: "board", source: { filter: "reviews" } }, []).missing, "filter");
  // Any other source as it is.
  const inline = { type: "count", source: { kind: "search", query: "is:pr" } };
  assert.equal(sourceOf(inline, []), inline.source);
  assert.equal(sourceOf({ type: "count" }, []), undefined);
  // withSourceOf: a copy with the source resolved, or the widget itself.
  const widget = { id: "w", type: "issueList", name: "Mine", source: { filter: "f3k9" } };
  const resolved = withSourceOf(widget, [ESCALATIONS]);
  assert.notEqual(resolved, widget);
  assert.deepEqual(resolved, { ...widget, source: sourceOf(widget, [ESCALATIONS]) });
  assert.deepEqual(widget.source, { filter: "f3k9" }, "the widget is not changed");
  assert.equal(withSourceOf(inline, []), inline);
  const board = { type: "issueList", source: { kind: "board", filter: "f3k9" } };
  assert.equal(withSourceOf(board, [ESCALATIONS]), board);
  assert.equal(withSourceOf(widget, []).source.missing, "filter");
});

test("an inline board filter whose text is a filter's id is no saved filter", () => {
  // A Board filter can read "inFlight" or "f3k9": with a `kind`, `filter` is that text.
  const board = (filter) => ({ kind: "board", workspace: "Herdr core", filter });
  assert.equal(savedFilterId({ filter: "f3k9" }), "f3k9");
  assert.equal(savedFilterId(board("f3k9")), null);
  assert.equal(savedFilterId({ kind: "search", query: "is:pr", filter: "reviews" }), null);
  assert.equal(savedFilterId({ filter: "" }), null);
  assert.equal(savedFilterId(null), null);
  assert.equal(savedFilterId(undefined), null);

  const config = settings();
  config.dashboards.dashboard["Herdr core"].push({
    id: "own",
    type: "issueList",
    source: board("f3k9"),
    x: 0,
    y: 3,
    w: 2,
    h: 3,
  });
  config.views.push({ id: "own-rows", name: "Own rows", layout: "table", source: board("inFlight") });
  const widget = config.dashboards.dashboard["Herdr core"].at(-1);
  assert.equal(sourceOf(widget, config.filters), widget.source, "resolved as it is");
  assert.equal(widgetName(widget, allFilters(config.filters)), "Issue list", "not the filter's name");
  assert.equal(widgetName({ type: "count", source: { filter: "f3k9" } }, allFilters(config.filters)), "Escalations");
  assert.ok(!usedBy(config, "f3k9").some((use) => use.widgetId === "own"));
  assert.ok(!usedBy(config, "inFlight").some((use) => use.viewId === "own-rows"));

  // Removing the filter moves only the widgets and views on it: the inline ones keep their text.
  const result = removeFilter(config, "f3k9", "customer");
  assert.deepEqual(result.dashboards.dashboard["Herdr core"].at(-1).source, board("f3k9"));
  assert.deepEqual(result.views.find((view) => view.id === "own-rows").source, board("inFlight"));
  const own = saveFilter(config.filters, {
    id: "f9",
    name: "Later",
    returns: "items",
    board: { filter: "no:milestone" },
  });
  const moved = removeFilter({ ...config, filters: own }, "inFlight", "f9");
  assert.deepEqual(moved.views.find((view) => view.id === "board").source, { filter: "f9" });
  assert.deepEqual(moved.views.find((view) => view.id === "own-rows").source, board("inFlight"));
});

test("a renamed filter's name is made unique, its own name aside", () => {
  const all = allFilters([ESCALATIONS, { id: "f2", name: "Escalations 2", returns: "issues", query: "is:issue" }]);
  assert.equal(uniqueFilterName(all, "Support", "f2"), "Support");
  assert.equal(uniqueFilterName(all, "escalations", "mine"), "escalations 3", "in any case, past the 2 taken");
  assert.equal(uniqueFilterName(all, "Escalations", "f2"), "Escalations 2", "f2's own name is free to it");
  assert.equal(uniqueFilterName(all, "Escalations", "f3k9"), "Escalations", "its own name is free");
  assert.equal(uniqueFilterName(all, "Your issues", "f2"), "Your issues 2", "Alp's names count too");
  assert.equal(uniqueFilterName(all, "  ", "f2"), "Filter");
});

test("newFilterId and filterFromSource", () => {
  assert.match(newFilterId([]), /^f[a-z0-9]{3}$/);
  /** A source of numbers that always gives 0. */
  const zero = () => 0;
  assert.equal(newFilterId([], zero), "faaa");
  assert.equal(newFilterId([{ id: "faaa" }], zero), "faaaa");
  assert.ok(!BUILTIN_IDS.includes(newFilterId([])));
  assert.deepEqual(filterFromSource({ kind: "search", query: "is:pr label:infra", where: "all" }, "Infra"), {
    name: "Infra",
    returns: "prs",
    query: "is:pr label:infra",
    where: "all",
  });
  assert.equal(filterFromSource({ kind: "search", query: "label:x" }, "X").returns, "issues");
  assert.equal(filterFromSource({ kind: "search", query: "label:x" }, "X", "prList").returns, "prs");
  assert.deepEqual(filterFromSource({ kind: "board", filter: "type:Bug", workspace: "W" }, "Bugs"), {
    name: "Bugs",
    returns: "items",
    board: { filter: "type:Bug", workspace: "W" },
  });
  assert.equal(filterFromSource({ kind: "workflow", workflow: "x.yml" }, "X"), null);
  // Saved, it is one of yours.
  const saved = saveFilter([], { id: "f1", ...filterFromSource({ kind: "search", query: "is:pr" }, "PRs") });
  assert.deepEqual(saved, [{ id: "f1", name: "PRs", returns: "prs", query: "is:pr" }]);
});

test("config.js: filters are read, written only when there are any or the file had them", () => {
  const none = normalizeConfig({});
  assert.deepEqual(none.filters, []);
  assert.equal(none.filtersSaved, false);
  assert.equal("filters" in JSON.parse(JSON.stringify(none)), false);
  const some = normalizeConfig({ filters: [ESCALATIONS] });
  assert.deepEqual(JSON.parse(JSON.stringify(some)).filters, [ESCALATIONS]);
  // A file with an empty list keeps it: it marks the searches' move into filters done.
  const empty = normalizeConfig({ filters: [] });
  assert.equal(empty.filtersSaved, true);
  assert.deepEqual(JSON.parse(JSON.stringify(empty)).filters, []);
  assert.equal("filtersSaved" in JSON.parse(JSON.stringify(empty)), false);
  // A draft that gains filters writes them.
  const draft = JSON.parse(JSON.stringify(none));
  draft.filters = [ESCALATIONS];
  assert.deepEqual(JSON.parse(JSON.stringify(normalizeConfig(draft))).filters, [ESCALATIONS]);

  const raw = { $schema: "x", workspaces: [] };
  assert.deepEqual(withFilters(raw, [ESCALATIONS]), { ...raw, filters: [ESCALATIONS] });
  assert.deepEqual(withFilters(raw, []), { ...raw, filters: [] });
  assert.equal("filters" in raw, false, "raw is not changed");
  // Nothing given leaves the file as it is.
  assert.deepEqual(withFiltersDashboardsAndViews(raw, {}), raw);
});

test("a widget's own search written to a file marks the move done, so it stays on the widget", () => {
  const own = {
    id: "w1",
    type: "count",
    source: { kind: "search", query: "is:pr label:infra", where: "all" },
    x: 0,
    y: 0,
    w: 1,
    h: 1,
  };
  const next = withDashboardLayout({ workspaces: [] }, OVERVIEW, ALL_REPOS, [own]);
  assert.deepEqual(next.filters, []);
  assert.deepEqual(normalizeConfig(next).dashboards.dashboard[ALL_REPOS][0].source, own.source);
  // A layout of filters only needs no mark.
  const onFilters = withDashboardLayout({}, OVERVIEW, ALL_REPOS, [on("w2", "prList", "reviews")]);
  assert.equal("filters" in onFilters, false);
});
