// Tests for views.js and the views part of config.js: node --test test/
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

const { normalizeConfig, withViews, withViewsAndDashboards, withWorkspaceRenames } =
  await import("../mods/alp/config.js");
const {
  LAYOUTS,
  STARTING_VIEWS,
  addView,
  deleteView,
  duplicateView,
  isUnsaved,
  missingStartingViews,
  moveView,
  newViewId,
  normalizeViews,
  renameView,
  restoreDefaultViews,
  uniqueName,
  undoDelete,
  updateView,
  viewNamed,
} = await import("../mods/alp/views.js");

/**
 * A stored widget, the smallest a layout keeps.
 * @param {string} id Its id.
 * @returns {object} The widget.
 */
const widget = (id) => ({ id, type: "count", x: 0, y: 0, w: 30, h: 1 });

/** The starting views plus a Table and a Board view, as a settings file would hold them. */
const SAVED = [
  { id: "dashboard", name: "Overview", layout: "dashboard", switch: true },
  { id: "board", name: "Board", layout: "board" },
  { id: "herds", name: "Herds", layout: "herds" },
  {
    id: "t3m9",
    name: "Bugs table",
    layout: "table",
    source: { kind: "search", query: "is:issue is:open type:Bug" },
    columns: ["title", "repo", "priority"],
    sort: { by: "priority", dir: "asc" },
  },
  { id: "v7k2", name: "Bugs board", layout: "board", workspace: "Herdr core", boardView: { query: "type:Bug" } },
];

/**
 * The ids of some views, in order.
 * @param {object[]} views The views.
 * @returns {string[]} Their ids.
 */
const ids = (views) => views.map((view) => view.id);

/**
 * A source of numbers that gives the same ones each run, for ids.
 * @param {number[]} values The numbers, in [0, 1), given in turn and then again.
 * @returns {() => number} The source.
 */
function numbers(values) {
  let at = 0;
  return () => values[at++ % values.length];
}

// --- normalizeViews ---------------------------------------------------------------------------

test("without views Alp has the three starting views", () => {
  for (const raw of [undefined, null, "views", 3, {}, []]) {
    assert.deepEqual(normalizeViews(raw), STARTING_VIEWS, `for ${JSON.stringify(raw)}`);
  }
  assert.deepEqual(ids(STARTING_VIEWS), ["dashboard", "board", "herds"]);
  assert.deepEqual(
    STARTING_VIEWS.map((view) => view.name),
    ["Overview", "Board", "Herds"],
  );
  const views = normalizeViews(undefined);
  views[0].name = "Changed";
  assert.equal(STARTING_VIEWS[0].name, "Overview", "the defaults are copies");
});

test("LAYOUTS lists the four layouts in order, each with its label and icon", () => {
  assert.deepEqual(Object.keys(LAYOUTS), ["dashboard", "board", "table", "herds"]);
  assert.deepEqual(
    Object.values(LAYOUTS).map((layout) => layout.icon),
    ["view-overview.svg", "view-board.svg", "view-table.svg", "view-herds.svg"],
  );
  assert.equal(LAYOUTS.table.label, "Table");
});

test("saved views are kept as they are, in order", () => {
  const views = normalizeViews(SAVED);
  assert.deepEqual(views, SAVED);
  assert.notEqual(views[3], SAVED[3], "new objects");
  assert.notEqual(views[3].source, SAVED[3].source);
});

test("malformed views are dropped, and nothing left is the starting views", () => {
  const views = normalizeViews([null, "board", 3, [], { id: "x", name: "No layout" }, { layout: "grid" }, SAVED[1]]);
  assert.deepEqual(views, [SAVED[1]]);
  assert.deepEqual(normalizeViews([null, { layout: "nope" }]), STARTING_VIEWS, "at least one view");
});

test("fields of the wrong shape are left out; fields Alp doesn't know are kept", () => {
  const [table, board, herds, dashboard] = normalizeViews([
    {
      id: "t",
      name: "T",
      layout: "table",
      source: { kind: "search" },
      columns: ["repo", "title", 3, "repo", ""],
      sort: { by: "repo", dir: "up" },
      future: { keep: true },
    },
    { id: "b", name: "B", layout: "board", workspace: " ", boardView: { query: 3, statuses: ["Todo", 1] } },
    { id: "h", name: "H", layout: "herds", herds: { mode: "grid", spaces: ["one"] } },
    { id: "d", name: "D", layout: "dashboard", switch: "no" },
  ]);
  assert.deepEqual(table, { id: "t", name: "T", layout: "table", columns: ["title", "repo"], future: { keep: true } });
  assert.deepEqual(board, { id: "b", name: "B", layout: "board", boardView: {} });
  assert.deepEqual(herds, { id: "h", name: "H", layout: "herds", herds: { spaces: ["one"] } });
  assert.equal(dashboard.switch, true, "a dashboard's switch is true unless false");
  assert.equal(normalizeViews([{ id: "d", name: "D", layout: "dashboard", switch: false }])[0].switch, false);
  const sorted = normalizeViews([
    { id: "t", name: "T", layout: "table", sort: null, source: { kind: "board", workspace: "W", filter: "" } },
  ])[0];
  assert.equal(sorted.sort, null, "no sort is kept");
  assert.deepEqual(sorted.source, { kind: "board", workspace: "W", filter: "" });
});

test("ids are unique, the same on every read, and never 'settings'", () => {
  const raw = [
    { name: "A", layout: "board" },
    { id: "board", name: "B", layout: "board" },
    { id: "board", name: "C", layout: "board" },
    { id: "settings", name: "D", layout: "herds" },
    { id: "  ", name: "E", layout: "table" },
  ];
  const views = normalizeViews(raw);
  assert.deepEqual(ids(views), ["view-1", "board", "board-2", "view-2", "view-3"]);
  assert.deepEqual(ids(normalizeViews(raw)), ids(views), "the same each time");
  assert.equal(new Set(ids(views)).size, views.length);
});

test("names are unique in any case and never empty", () => {
  const views = normalizeViews([
    { id: "a", name: "Bugs", layout: "board" },
    { id: "b", name: "bugs", layout: "board" },
    { id: "c", name: " Bugs ", layout: "table" },
    { id: "d", name: "", layout: "table" },
    { id: "dashboard", layout: "dashboard" },
    { id: "e", name: 3, layout: "herds" },
  ]);
  assert.deepEqual(
    views.map((view) => view.name),
    ["Bugs", "bugs 2", "Bugs 3", "Table", "Overview", "Herds"],
  );
});

test("uniqueName counts on from a name's own number", () => {
  const views = normalizeViews(SAVED);
  assert.equal(uniqueName(views, "Releases"), "Releases");
  assert.equal(uniqueName(views, "board"), "board 2");
  assert.equal(uniqueName([...views, { id: "x", name: "Board 2" }], "Board"), "Board 3");
  assert.equal(uniqueName([...views, { id: "x", name: "Board 2" }], "Board 2"), "Board 3");
  assert.equal(uniqueName(views, "Board", "board"), "Board", "its own name doesn't count");
  assert.equal(uniqueName(views, "  "), "View");
});

test("newViewId is short, random and free", () => {
  const id = newViewId(SAVED);
  assert.match(id, /^v[a-z0-9]{3}$/);
  // The first try ("vaaa") is taken, so the next one is used.
  assert.equal(newViewId([{ id: "vaaa" }], numbers([0, 0, 0, 0.99, 0.99, 0.99])), "v999");
  assert.equal(newViewId(["vaaa"], numbers([0, 0, 0, 0.99, 0.99, 0.99])), "v999", "ids as strings");
});

// --- viewNamed ---------------------------------------------------------------------------------

test("viewNamed finds old tab names, ids and names", () => {
  const views = normalizeViews(SAVED);
  assert.equal(viewNamed(views, "dashboard").id, "dashboard");
  assert.equal(viewNamed(views, "overview").id, "dashboard");
  assert.equal(viewNamed(views, "Overview").id, "dashboard");
  assert.equal(viewNamed(views, "today").id, "dashboard");
  assert.equal(viewNamed(views, "board").id, "board");
  assert.equal(viewNamed(views, "herds").id, "herds");
  assert.equal(viewNamed(views, "settings"), null, "Settings is not a view");
  assert.equal(viewNamed(views, "Settings"), null);
  assert.equal(viewNamed(views, "t3m9").id, "t3m9");
  assert.equal(viewNamed(views, "bugs TABLE").id, "t3m9");
  assert.equal(viewNamed(views, " Bugs board ").id, "v7k2");
  assert.equal(viewNamed(views, "nope"), null);
  for (const name of [undefined, null, 3, "", "  "]) assert.equal(viewNamed(views, name), null);
});

test("viewNamed: an id wins over a name, a name over an old tab's name", () => {
  const views = normalizeViews([
    { id: "x", name: "board", layout: "table" },
    { id: "board", name: "Mine", layout: "board" },
    { id: "y", name: "Today", layout: "table" },
    { id: "dashboard", name: "Home", layout: "dashboard" },
  ]);
  assert.equal(viewNamed(views, "board").id, "board");
  assert.equal(viewNamed(views, "today").id, "y");
  assert.equal(viewNamed(views, "overview").id, "dashboard");
});

test("viewNamed: a deleted starting view's name opens the first view with its layout", () => {
  const views = normalizeViews([
    { id: "t", name: "Bugs", layout: "table" },
    { id: "d2", name: "Release", layout: "dashboard" },
    { id: "b2", name: "Bugs board", layout: "board" },
  ]);
  assert.equal(viewNamed(views, "today").id, "d2");
  assert.equal(viewNamed(views, "overview").id, "d2");
  assert.equal(viewNamed(views, "board").id, "b2");
  assert.equal(viewNamed(views, "herds"), null);
});

// --- rename, move, duplicate, delete, undo -------------------------------------------------------

test("renameView trims and makes the name unique; empty changes nothing", () => {
  const views = normalizeViews(SAVED);
  const renamed = renameView(views, "t3m9", "  Release  ");
  assert.equal(renamed[3].name, "Release");
  assert.equal(views[3].name, "Bugs table", "views is not changed");
  assert.equal(renameView(views, "t3m9", "board")[3].name, "board 2");
  assert.equal(renameView(views, "board", "BOARD")[1].name, "BOARD", "a view can change its own name's case");
  assert.equal(renameView(views, "t3m9", "   "), views);
  assert.equal(renameView(views, "t3m9", "Bugs table"), views);
  assert.equal(renameView(views, "nope", "X"), views);
});

test("moveView puts a view at a place, clamped to the list", () => {
  const views = normalizeViews(SAVED);
  assert.deepEqual(ids(moveView(views, "t3m9", 0)), ["t3m9", "dashboard", "board", "herds", "v7k2"]);
  assert.deepEqual(ids(moveView(views, "dashboard", 2)), ["board", "herds", "dashboard", "t3m9", "v7k2"]);
  assert.deepEqual(ids(moveView(views, "dashboard", 99)), ["board", "herds", "t3m9", "v7k2", "dashboard"]);
  assert.deepEqual(ids(moveView(views, "v7k2", -3)), ["v7k2", "dashboard", "board", "herds", "t3m9"]);
  assert.equal(moveView(views, "board", 1), views);
  assert.equal(moveView(views, "nope", 0), views);
  assert.deepEqual(ids(views), ids(SAVED), "views is not changed");
});

test("duplicateView places a copy after the view and copies its layouts", () => {
  const views = normalizeViews(SAVED);
  const dashboards = { dashboard: { "*": [widget("a")], Web: [widget("b")] }, other: { "*": [] } };
  const result = duplicateView(views, "dashboard", dashboards);
  const copy = result.views[1];
  assert.equal(copy.id, result.id);
  assert.match(copy.id, /^v[a-z0-9]{3,}$/);
  assert.equal(copy.name, "Overview copy");
  assert.equal(copy.layout, "dashboard");
  assert.equal(copy.switch, true);
  assert.equal(result.views.length, views.length + 1);
  assert.deepEqual(result.dashboards[copy.id], dashboards.dashboard);
  assert.notEqual(result.dashboards[copy.id], dashboards.dashboard, "a copy, not the same layouts");
  assert.deepEqual(result.dashboards.dashboard, dashboards.dashboard);
  assert.deepEqual(Object.keys(dashboards), ["dashboard", "other"], "dashboards is not changed");

  const again = duplicateView(result.views, "dashboard", result.dashboards);
  assert.equal(again.views[1].name, "Overview copy 2");

  const table = duplicateView(views, "t3m9", {});
  assert.deepEqual({ ...table.views[4], id: "t3m9", name: "Bugs table" }, views[3]);
  assert.notEqual(table.views[4].source, views[3].source);
  assert.deepEqual(table.dashboards, {}, "nothing to copy");
  assert.equal(duplicateView(views, "nope", {}), null);
});

test("deleteView drops the view and its layouts; Undo puts both back", () => {
  const views = normalizeViews(SAVED);
  const dashboards = { dashboard: { "*": [widget("a")] }, other: { "*": [] } };
  const deleted = deleteView(views, "dashboard", dashboards);
  assert.deepEqual(ids(deleted.views), ["board", "herds", "t3m9", "v7k2"]);
  assert.deepEqual(deleted.dashboards, { other: { "*": [] } });
  assert.deepEqual(deleted.undo, { view: views[0], index: 0, layouts: dashboards.dashboard });
  assert.equal(views.length, 5, "views is not changed");
  assert.ok(dashboards.dashboard, "dashboards is not changed");

  const back = undoDelete(deleted.views, deleted.dashboards, deleted.undo);
  assert.deepEqual(back.views, views);
  assert.deepEqual(back.dashboards, dashboards);

  const noLayouts = deleteView(views, "t3m9", dashboards);
  assert.equal(noLayouts.undo.layouts, null);
  assert.equal(noLayouts.undo.index, 3);
  assert.deepEqual(undoDelete(noLayouts.views, noLayouts.dashboards, noLayouts.undo).dashboards, dashboards);
  assert.deepEqual(ids(undoDelete(noLayouts.views, noLayouts.dashboards, noLayouts.undo).views), ids(views));
});

test("the last view can't be deleted", () => {
  const one = normalizeViews([SAVED[3]]);
  assert.equal(deleteView(one, "t3m9", {}), null);
  assert.equal(deleteView(normalizeViews(SAVED), "nope", {}), null);
  // Deleting every view but one, one at a time, stops at one.
  let views = normalizeViews(SAVED);
  for (const id of ids(SAVED)) views = deleteView(views, id, {})?.views ?? views;
  assert.equal(views.length, 1);
});

test("Undo after a view took the deleted one's name or id", () => {
  const views = normalizeViews(SAVED);
  const deleted = deleteView(views, "t3m9", { t3m9: { "*": [widget("a")] } });
  const since = addView(deleted.views, { id: "t3m9", name: "Bugs table", layout: "herds" });
  const back = undoDelete(since, deleted.dashboards, deleted.undo);
  const restored = back.views[3];
  assert.notEqual(restored.id, "t3m9");
  assert.equal(restored.name, "Bugs table 2");
  assert.deepEqual(back.dashboards[restored.id], { "*": [widget("a")] });
  // A place past the end now is the end.
  const last = deleteView(views, "v7k2", {});
  const shorter = deleteView(last.views, "herds", {}).views;
  assert.equal(undoDelete(shorter, {}, last.undo).views.at(-1).id, "v7k2");
});

// --- add, update -------------------------------------------------------------------------------

test("addView appends a view with an id and a unique name", () => {
  const views = normalizeViews(SAVED);
  const added = addView(views, { name: "Bugs table", layout: "table", columns: ["repo"] });
  const view = added.at(-1);
  assert.match(view.id, /^v[a-z0-9]{3,}$/);
  assert.equal(view.name, "Bugs table 2");
  assert.deepEqual(view.columns, ["title", "repo"]);
  assert.equal(addView(views, { layout: "herds" }).at(-1).name, "Herds 2", "the layout's label when unnamed");
  assert.notEqual(addView(views, { id: "board", layout: "board" }).at(-1).id, "board", "a taken id is replaced");
  assert.equal(addView(views, { id: "mine", layout: "board" }).at(-1).id, "mine");
  assert.equal(views.length, 5, "views is not changed");
  assert.throws(() => addView(views, { name: "X", layout: "grid" }), /layout/);
  assert.throws(() => addView(views, null), /layout/);
});

test("updateView patches a view, removing fields set to undefined", () => {
  const views = normalizeViews(SAVED);
  const patched = updateView(views, "v7k2", { boardView: { query: "type:Story", statuses: ["Todo"] }, id: "other" });
  assert.equal(patched[4].id, "v7k2", "the id stays");
  assert.deepEqual(patched[4].boardView, { query: "type:Story", statuses: ["Todo"] });
  assert.equal(views[4].boardView.query, "type:Bug", "views is not changed");
  assert.equal("boardView" in updateView(views, "v7k2", { boardView: undefined })[4], false);
  assert.equal(updateView(views, "v7k2", { name: "Board" })[4].name, "Board 2");
  assert.equal(updateView(views, "v7k2", { name: "" })[4].name, "Bugs board");
  assert.equal(updateView(views, "v7k2", { layout: "grid" }), views);
  assert.equal(updateView(views, "nope", { name: "X" }), views);
  assert.deepEqual(updateView(views, "t3m9", { columns: ["labels"] })[3].columns, ["title", "labels"]);
});

// --- restore default views -----------------------------------------------------------------------

test("missingStartingViews lists the deleted starting views with their defaults", () => {
  assert.deepEqual(missingStartingViews(normalizeViews(SAVED)), []);
  const views = normalizeViews([{ id: "herds", name: "My herds", layout: "herds" }, SAVED[3]]);
  assert.deepEqual(missingStartingViews(views), [STARTING_VIEWS[0], STARTING_VIEWS[1]]);
});

test("restoreDefaultViews adds the missing starting views back at their old place", () => {
  const all = normalizeViews(SAVED);
  assert.equal(restoreDefaultViews(all), all, "nothing missing, nothing changes");

  const noOverview = deleteView(all, "dashboard", {}).views;
  assert.deepEqual(restoreDefaultViews(noOverview), all);

  const noBoard = deleteView(all, "board", {}).views;
  assert.deepEqual(ids(restoreDefaultViews(noBoard)), ids(all));

  const noHerds = deleteView(all, "herds", {}).views;
  assert.deepEqual(ids(restoreDefaultViews(noHerds)), ids(all));

  const onlyTable = normalizeViews([SAVED[3]]);
  assert.deepEqual(ids(restoreDefaultViews(onlyTable)), ["dashboard", "board", "herds", "t3m9"]);

  const onlyDashboard = normalizeViews([{ id: "dashboard", name: "Home", layout: "dashboard", switch: false }]);
  const restored = restoreDefaultViews(onlyDashboard);
  assert.deepEqual(restored, [onlyDashboard[0], STARTING_VIEWS[1], STARTING_VIEWS[2]], "other views stay as they are");

  const clash = normalizeViews([{ id: "x", name: "Board", layout: "table" }]);
  assert.deepEqual(
    restoreDefaultViews(clash).map((view) => view.name),
    ["Overview", "Board 2", "Herds", "Board"],
  );
});

// --- isUnsaved ---------------------------------------------------------------------------------

test("isUnsaved: a Board view's filter", () => {
  const [, board, , , custom] = normalizeViews(SAVED);
  assert.equal(isUnsaved(board, null), false);
  assert.equal(isUnsaved(board, {}), false);
  assert.equal(isUnsaved(board, { boardView: null }), false, "no override either way");
  assert.equal(isUnsaved(board, { boardView: { query: "type:Bug" } }), true);
  assert.equal(isUnsaved(custom, { boardView: { query: "type:Bug" } }), false);
  assert.equal(isUnsaved(custom, { boardView: { query: "type:Bug", statuses: ["Todo"] } }), true);
  assert.equal(isUnsaved(custom, { boardView: { query: "type:Story" } }), true);
});

test("isUnsaved: a Table view's columns, sort and rows", () => {
  const table = normalizeViews(SAVED)[3];
  assert.equal(isUnsaved(table, { columns: ["title", "repo", "priority"] }), false);
  assert.equal(isUnsaved(table, { columns: ["title", "priority", "repo"] }), true, "column order counts");
  assert.equal(isUnsaved(table, { sort: { dir: "asc", by: "priority" } }), false, "key order doesn't");
  assert.equal(isUnsaved(table, { sort: { by: "priority", dir: "desc" } }), true);
  assert.equal(isUnsaved(table, { sort: null }), true);
  assert.equal(isUnsaved(table, { source: { kind: "search", query: "is:issue is:open type:Bug" } }), false);
  assert.equal(isUnsaved(table, { source: { kind: "search", query: "is:issue" } }), true);
  const plain = normalizeViews([{ id: "t", name: "T", layout: "table" }])[0];
  assert.equal(isUnsaved(plain, { sort: null, columns: undefined }), false);
  assert.equal(isUnsaved(plain, { sort: { by: "repo", dir: "asc" } }), true);
});

test("isUnsaved: Dashboard and Herds views are never unsaved", () => {
  const [dashboard, , herds] = normalizeViews(SAVED);
  assert.equal(isUnsaved(dashboard, { columns: ["title"], switch: false }), false);
  assert.equal(isUnsaved(herds, { herds: { mode: "cards" } }), false);
  assert.equal(isUnsaved(null, { columns: ["title"] }), false);
});

// --- config.js ---------------------------------------------------------------------------------

test("normalizeConfig gives the views and whether the file has them", () => {
  const none = normalizeConfig({});
  assert.deepEqual(none.views, STARTING_VIEWS);
  assert.equal(none.viewsSaved, false);
  // A file this Alp wrote (`filters` there: the searches' move is done) keeps its Table's search.
  const saved = normalizeConfig({ views: SAVED, filters: [] });
  assert.deepEqual(saved.views, SAVED);
  assert.equal(saved.viewsSaved, true);
  assert.equal(normalizeConfig({ views: "junk" }).viewsSaved, false);
  // The one-repo shape keeps `views` and `filters` at the top level, not in its workspace.
  const oneRepo = normalizeConfig({ repo: "o/r", views: SAVED, filters: [] });
  assert.deepEqual(oneRepo.views, SAVED);
  assert.equal("views" in oneRepo.workspaces[0], false);
  assert.equal("filters" in oneRepo.workspaces[0], false);
  // An older file's Table search moves into a filter of yours, named after the view.
  const older = normalizeConfig({ views: SAVED });
  assert.deepEqual(older.views[3].source, { filter: "f1" });
  assert.deepEqual(older.filters, [
    { id: "f1", name: "Bugs table", returns: "issues", query: "is:issue is:open type:Bug" },
  ]);
});

test("a Settings save of a file without views doesn't write them", () => {
  // The Settings form edits a JSON copy of the settings and saves normalizeConfig(draft).
  const loaded = normalizeConfig({ workspaces: [{ name: "Web", repo: "o/web" }] });
  const draft = JSON.parse(JSON.stringify(loaded));
  assert.equal("views" in draft, false);
  assert.equal("viewsSaved" in draft, false);
  draft.workspaces[0].name = "Website";
  const settings = withWorkspaceRenames(normalizeConfig(draft), draft.workspaces);
  assert.equal(settings.viewsSaved, false);
  assert.deepEqual(settings.views, STARTING_VIEWS, "the views are still there to read");
  const written = JSON.parse(JSON.stringify(settings));
  assert.deepEqual(Object.keys(written), ["account", "workspaces", "files", "dashboards"]);
  // A copy made with a spread writes the same way.
  assert.equal("views" in JSON.parse(JSON.stringify({ ...settings, dashboards: {} })), false);
});

test("a Settings save of a file with views keeps them, and a draft's views are saved", () => {
  const loaded = normalizeConfig({ views: SAVED, dashboards: { t3m9: { "*": [widget("a")] } }, filters: [] });
  const draft = JSON.parse(JSON.stringify(loaded));
  assert.deepEqual(draft.views, SAVED);
  assert.equal("viewsSaved" in draft, false);
  const written = JSON.parse(JSON.stringify(normalizeConfig(draft)));
  assert.deepEqual(written.views, SAVED);
  assert.equal("viewsSaved" in written, false);
  assert.deepEqual(normalizeConfig(written).views, SAVED, "the round trip keeps them");

  const fresh = JSON.parse(JSON.stringify(normalizeConfig({})));
  fresh.views = restoreDefaultViews(renameView(normalizeViews(fresh.views), "board", "Team board"));
  const changed = normalizeConfig(fresh);
  assert.equal(changed.viewsSaved, true);
  assert.equal(JSON.parse(JSON.stringify(changed)).views[1].name, "Team board");
});

test("withViews writes or removes the views, leaving the rest of the file", () => {
  const raw = { account: { repos: "all" }, dashboards: { dashboard: { "*": [] } }, filters: [] };
  const next = withViews(raw, SAVED);
  assert.deepEqual(next, { ...raw, views: SAVED });
  assert.notEqual(next.views, SAVED);
  assert.equal("views" in raw, false, "raw is not changed");
  assert.deepEqual(withViews(next, null), raw);
  // A Table view's own search, written to a file without `filters`, marks the move into
  // filters done, so the next load leaves it on the view.
  assert.deepEqual(withViews(null, SAVED), { views: SAVED, filters: [] });
  assert.deepEqual(normalizeConfig(withViews(null, SAVED)).views, SAVED);
  assert.deepEqual(withViews(null, STARTING_VIEWS), { views: STARTING_VIEWS }, "no search, no mark");
  const oneRepo = withViews({ repo: "o/r" }, SAVED);
  assert.deepEqual(normalizeConfig(oneRepo).views, SAVED);
});

test("withViewsAndDashboards writes a delete (and its Undo) in one go", () => {
  const raw = {
    account: {},
    views: SAVED,
    gridUnits: 120,
    dashboards: { t3m9: { "*": [widget("a")] }, dashboard: { "*": [] } },
    filters: [],
  };
  const config = normalizeConfig(raw);
  const deleted = deleteView(config.views, "t3m9", config.dashboards);
  const next = withViewsAndDashboards(raw, deleted.views, deleted.dashboards);
  assert.deepEqual(ids(next.views), ["dashboard", "board", "herds", "v7k2"]);
  assert.deepEqual(next.dashboards, { dashboard: { "*": [] } });
  assert.ok(raw.dashboards.t3m9, "raw is not changed");

  const undone = undoDelete(deleted.views, deleted.dashboards, deleted.undo);
  assert.deepEqual(withViewsAndDashboards(next, undone.views, undone.dashboards), raw);

  const empty = withViewsAndDashboards({ dashboards: { x: { "*": [] } } }, SAVED, {});
  assert.equal("dashboards" in empty, false, "no layouts left removes the key");
  const kept = withViewsAndDashboards({ dashboards: { x: { "*": [] } } }, null, null);
  assert.deepEqual(kept, { dashboards: { x: { "*": [] } } }, "null leaves the layouts");
});

test("a Dashboard view keeps the column count it picked, one of 4, 6, 8, 10 or 12", () => {
  const dash = (gridColumns) => normalizeViews([{ id: "d", name: "D", layout: "dashboard", gridColumns }])[0];
  for (const count of [4, 6, 8, 10, 12]) assert.equal(dash(count).gridColumns, count);
  for (const junk of [3, 7, "12", null]) assert.equal("gridColumns" in dash(junk), false, String(junk));
  // A view that never picked has none: it draws with 4 (dashboard-grid.js `columnsOf`).
  assert.equal("gridColumns" in normalizeViews(null).find((view) => view.id === "dashboard"), false);
});

test("a Table view's source may be a saved filter", () => {
  const views = normalizeViews([{ id: "vt", name: "Support", layout: "table", source: { filter: "f1" } }]);
  assert.deepEqual(views.find((each) => each.id === "vt").source, { filter: "f1" });
  const bad = normalizeViews([{ id: "vt", name: "Support", layout: "table", source: { filter: "" } }]);
  assert.equal(bad.find((each) => each.id === "vt").source, undefined);
});
