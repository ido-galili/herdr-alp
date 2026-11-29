// Tests for view-state.js, what main.js works out about the shown view: node --test test/
//
// view-state.js reads widget-schema.js, which imports config.js, which imports `home` and
// `readTextFile` from "herdr", which only exists inside Herdr. A resolve hook (registered before
// the modules load) answers "herdr" with a stub, so the modules load as they ship, unchanged.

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

const { normalizeConfig } = await import("../mods/alp/config.js");
const { STARTING_VIEWS, isUnsaved } = await import("../mods/alp/views.js");
const {
  boardBase,
  boardDraft,
  boardFor,
  copyLayouts,
  dashboardLayouts,
  dashboardScope,
  dashboardScopes,
  herdsInSpaces,
  isSettingsTab,
  replacing,
  same,
  shownView,
  startingBoardFilter,
  startingTab,
  tableDraft,
  viewsToWrite,
  withBoardFilter,
  withDefaultLayouts,
} = await import("../mods/alp/view-state.js");

const CONFIG = normalizeConfig({
  workspaces: [
    { name: "Web", repo: "o/web", board: { owner: "o", number: 1 } },
    { name: "Core", repo: "o/core" },
    { name: "App", board: { owner: "o", number: 2 }, statuses: ["Todo", "Doing", "Done"] },
  ],
});

const VIEWS = [
  ...STARTING_VIEWS,
  { id: "vrel", name: "Release week", layout: "dashboard", switch: false },
  { id: "vbug", name: "Bugs board", layout: "board", workspace: "App", boardView: { query: "type:Bug" } },
  { id: "vtab", name: "Bugs table", layout: "table", source: { kind: "search", query: "type:Bug" } },
];

// --- routing ---------------------------------------------------------------------------------

test("a copy opens on props.tab, else the remembered view, else the Overview", () => {
  assert.equal(startingTab("herds", "board"), "herds");
  assert.equal(startingTab(" Bugs table ", "board"), "Bugs table");
  assert.equal(startingTab(undefined, "vbug"), "vbug");
  assert.equal(startingTab("", null), "dashboard");
  // Settings opens in its own copy only: a remembered "settings" isn't reopened.
  assert.equal(startingTab(undefined, "settings"), "dashboard");
  assert.equal(startingTab("settings", "board"), "settings");
});

test("settings is no view, in any case", () => {
  assert.equal(isSettingsTab("settings"), true);
  assert.equal(isSettingsTab(" Settings "), true);
  assert.equal(isSettingsTab("dashboard"), false);
  assert.equal(isSettingsTab(null), false);
});

test("a tab name shows its view by id, by name, or an old tab's name", () => {
  assert.equal(shownView(VIEWS, "vbug").id, "vbug");
  assert.equal(shownView(VIEWS, "bugs TABLE").id, "vtab");
  assert.equal(shownView(VIEWS, "today").id, "dashboard");
  assert.equal(shownView(VIEWS, "overview").id, "dashboard");
  assert.equal(shownView(VIEWS, "herds").id, "herds");
});

test("a tab whose view is gone shows the first view", () => {
  assert.equal(shownView(VIEWS, "v404").id, "dashboard");
  const withoutOverview = VIEWS.filter((view) => view.id !== "dashboard");
  // "today" stands for the Overview; without it, the first Dashboard view stands in.
  assert.equal(shownView(withoutOverview, "today").id, "vrel");
  assert.equal(shownView(withoutOverview, "nothing").id, "board");
  assert.equal(shownView([], "board"), null);
});

// --- the board override ----------------------------------------------------------------------

test("the starting Board shows the shown workspace's board with the default filter until it has one", () => {
  const target = boardFor(STARTING_VIEWS[1], CONFIG, "App");
  assert.equal(target.ws.name, "App");
  assert.deepEqual(target.ws.boardView, { query: "iteration:@current", statuses: [] });
  assert.deepEqual(target.base.boardView, target.ws.boardView);
  // Every Board view keeps its filter as a draft until Save, the starting Board's too.
  assert.equal(target.owned, true);
  assert.equal(target.pinned, false);
  assert.deepEqual(
    target.boards.map((ws) => ws.name),
    ["Web", "App"],
  );
  // The settings' workspaces carry no filter of their own.
  assert.equal(CONFIG.workspaces[2].boardView, undefined);
});

test("the boards' model is fetched with the starting Board's filter", () => {
  const config = { ...CONFIG, views: [STARTING_VIEWS[0], { ...STARTING_VIEWS[1], boardView: { query: "type:Bug" } }] };
  assert.deepEqual(startingBoardFilter(config), { query: "type:Bug" });
  assert.deepEqual(boardBase(CONFIG.workspaces[0], config).boardView, { query: "type:Bug", statuses: [] });
  assert.equal(startingBoardFilter(CONFIG), null);
  const target = boardFor(config.views[1], config, "Web");
  assert.deepEqual(target.ws.boardView, target.base.boardView);
});

test("a shown workspace without a board falls to the first with one", () => {
  const target = boardFor(STARTING_VIEWS[1], CONFIG, "Core");
  assert.equal(target.ws.name, "Web");
  assert.equal(boardFor(STARTING_VIEWS[1], normalizeConfig({}), "Web").ws, null);
});

test("a Board view keeps to its workspace, its filter laid over the default", () => {
  const view = VIEWS[4];
  const target = boardFor(view, CONFIG, "Web");
  assert.equal(target.ws.name, "App");
  assert.equal(target.pinned, true);
  assert.equal(target.owned, true);
  assert.equal(target.ws.boardView.query, "type:Bug");
  // The columns it doesn't name are the default: every status that holds an item.
  assert.deepEqual(target.ws.boardView.statuses, []);
});

test("a Board view's draft lies over its own filter", () => {
  const target = boardFor(VIEWS[4], CONFIG, "Web", { boardView: { query: "type:Bug label:p0", statuses: ["Todo"] } });
  assert.equal(target.ws.boardView.query, "type:Bug label:p0");
  assert.deepEqual(target.ws.boardView.statuses, ["Todo"]);
});

test("a Board view naming a workspace with no board says so and shows the shown one", () => {
  const target = boardFor({ id: "v1", layout: "board", workspace: "Core" }, CONFIG, "Web");
  assert.equal(target.lost, "Core");
  assert.equal(target.pinned, false);
  assert.equal(target.ws.name, "Web");
});

test("a board draft is kept only while it differs from what the view saves", () => {
  const view = VIEWS[4];
  const base = boardBase(CONFIG.workspaces[2], {
    ...CONFIG,
    views: [{ ...STARTING_VIEWS[1], boardView: { query: "x" } }],
  });
  assert.equal(boardDraft(view, base, { query: " type:Bug ", statuses: [] }), null);
  const draft = boardDraft(view, base, { query: "type:Bug no:assignee", statuses: ["Todo", "Done"] });
  assert.deepEqual(draft, { boardView: { query: "type:Bug no:assignee", statuses: ["Todo", "Done"] } });
  assert.equal(isUnsaved(view, draft), true);
  // A view without a filter of its own: the default filter is no change, whatever the model's.
  const follows = { id: "v3", name: "Mine", layout: "board" };
  assert.equal(boardDraft(follows, base, { query: "iteration:@current", statuses: [] }), null);
  const columns = boardDraft(follows, base, { query: "iteration:@current", statuses: ["Todo"] });
  assert.equal(isUnsaved(follows, columns), true);
});

test("a filter laid over a workspace leaves out what it doesn't name", () => {
  const ws = CONFIG.workspaces[0];
  assert.deepEqual(withBoardFilter(ws, null).boardView, { query: "iteration:@current", statuses: [] });
  assert.equal(withBoardFilter(ws, { statuses: ["Todo"] }).boardView.query, "iteration:@current");
  assert.deepEqual(withBoardFilter({ ...ws, boardView: { query: "a" } }, { statuses: ["Todo"] }).boardView, {
    query: "a",
    statuses: ["Todo"],
  });
  assert.equal(ws.boardView, undefined);
});

// --- the table draft -------------------------------------------------------------------------

test("a table draft keeps only what differs from the view, so the default columns show no dot", () => {
  const view = VIEWS[5];
  const defaults = ["title", "repo", "priority", "assignees", "labels", "updated"];
  assert.equal(tableDraft(view, { source: view.source, columns: defaults, sort: null }), null);
  const sorted = tableDraft(view, { source: view.source, columns: defaults, sort: { by: "priority", dir: "asc" } });
  assert.deepEqual(sorted, { sort: { by: "priority", dir: "asc" } });
  assert.equal(isUnsaved(view, sorted), true);
  const fewer = tableDraft(view, { source: view.source, columns: ["title", "repo"], sort: null });
  assert.deepEqual(fewer, { columns: ["title", "repo"] });
  assert.equal(tableDraft(view, null), null);
});

test("a table on a saved board filter has a board's default columns, which aren't a change", () => {
  const filters = [{ id: "fweb", name: "Website todo", returns: "items", board: { filter: "status:Todo" } }];
  const config = { filters, workspaces: [] };
  const view = { id: "t-todo", layout: "table", name: "Todo", source: { filter: "fweb" } };
  const board = ["title", "status", "priority", "assignees", "iteration", "updated"];
  assert.equal(tableDraft(view, { source: view.source, columns: board, sort: null }, config), null);
  // Without the settings your filter can't be read, and a search's columns would be taken.
  assert.deepEqual(tableDraft(view, { source: view.source, columns: board, sort: null }), { columns: board });
  const moved = tableDraft(view, { source: { filter: "mine" }, columns: board, sort: null }, config);
  assert.deepEqual(moved, { source: { filter: "mine" }, columns: board });
});

test("a table draft with other rows keeps the source, and the board's default columns aren't a change", () => {
  const view = VIEWS[5];
  const source = { kind: "board", workspace: "Web", filter: "" };
  const boardDefaults = ["title", "status", "priority", "assignees", "iteration", "updated"];
  assert.deepEqual(tableDraft(view, { source, columns: boardDefaults, sort: null }), { source });
});

test("a sort taken back to the source's order is no change on a view without one", () => {
  const view = { ...VIEWS[5], sort: { by: "updated", dir: "desc" } };
  assert.deepEqual(tableDraft(view, { ...view, sort: null }), { sort: null });
  assert.equal(tableDraft(view, { source: view.source, sort: { dir: "desc", by: "updated" } }), null);
});

// --- herds -----------------------------------------------------------------------------------

test("a Herds view of some spaces keeps the sessions whose tab is in one of them", () => {
  const model = {
    sessions: [
      { id: "a", terminal: "t1" },
      { id: "b", terminal: "t2" },
      { id: "c", terminal: null },
      { id: "d", terminal: "t3" },
    ],
    links: [{ from: "a", to: "b" }],
    loadedAt: 1,
  };
  const spaceOf = (terminal) => ({ t1: "Alp", t2: "Website", t3: "Alp" })[terminal];
  assert.equal(herdsInSpaces(model, "all", spaceOf), model);
  assert.equal(herdsInSpaces(model, undefined, spaceOf), model);
  const alp = herdsInSpaces(model, ["Alp"], spaceOf);
  assert.deepEqual(
    alp.sessions.map((session) => session.id),
    ["a", "d"],
  );
  // The links stay: herds-data.js keeps those between the sessions shown.
  assert.equal(alp.links, model.links);
  assert.equal(alp.loadedAt, 1);
  assert.deepEqual(herdsInSpaces(model, [], spaceOf).sessions, []);
  assert.equal(herdsInSpaces(null, ["Alp"], spaceOf), null);
});

// --- dashboards ------------------------------------------------------------------------------

test("a Dashboard view without the switch keeps one layout, on All repos", () => {
  assert.deepEqual(dashboardScopes(VIEWS[3], CONFIG), ["*"]);
  assert.equal(dashboardScopes(STARTING_VIEWS[0], CONFIG).length, 4);
  assert.equal(dashboardScope(VIEWS[3], CONFIG.workspaces[0]), "*");
  assert.equal(dashboardScope(STARTING_VIEWS[0], CONFIG.workspaces[0]), CONFIG.workspaces[0]);
  assert.equal(dashboardScope(STARTING_VIEWS[0], null), "*");
});

test("every Dashboard view's layouts are fetched, the one being edited as its draft", () => {
  const widget = { id: "w1", type: "count", source: { kind: "search", query: "is:pr" }, x: 0, y: 0, w: 1, h: 1 };
  const config = normalizeConfig({ ...CONFIG, dashboards: { vrel: { "*": [widget] } } });
  const layouts = dashboardLayouts(VIEWS, config);
  assert.deepEqual(
    layouts.map((each) => `${each.viewId}:${typeof each.scope === "string" ? each.scope : each.scope.name}`),
    ["dashboard:*", "dashboard:Web", "dashboard:Core", "dashboard:App", "vrel:*"],
  );
  assert.equal(layouts.at(-1).widgets[0].id, "w1");
  // The Overview's default layouts are there too.
  assert.ok(layouts[0].widgets.length > 0);
  const draft = [{ ...widget, id: "w2" }];
  const editing = dashboardLayouts(VIEWS, config, { viewId: "vrel", key: "*", draft });
  assert.equal(editing.at(-1).widgets, draft);
  assert.notEqual(editing[0].widgets, draft);
});

test("a copy of the Overview starts from what it shows, and the Overview keeps its defaults", () => {
  const stored = [{ id: "x", type: "count", x: 0, y: 0, w: 1, h: 1 }];
  const dashboards = { dashboard: { Core: stored } };
  const copied = copyLayouts(dashboards, STARTING_VIEWS[0], "vnew", CONFIG);
  assert.equal(copied.dashboard, dashboards.dashboard);
  assert.deepEqual(copied.vnew.Core, stored);
  assert.notEqual(copied.vnew.Core, stored);
  assert.ok(copied.vnew["*"].length > 0, "All repos' default layout written out");
  assert.ok(copied.vnew.Web.length > 0, "a workspace's default layout written out");
  // Another view has no default layouts: what it stores is what is copied.
  const other = copyLayouts({ vrel: { "*": stored } }, VIEWS[3], "vnew", CONFIG);
  assert.deepEqual(other.vnew, { "*": stored });
  assert.equal(copyLayouts({}, VIEWS[3], "vnew", CONFIG).vnew, undefined);
  assert.deepEqual(withDefaultLayouts({}, VIEWS[3], CONFIG), {});
});

// --- writing ---------------------------------------------------------------------------------

test("the starting views as shipped write no views key", () => {
  assert.equal(viewsToWrite(STARTING_VIEWS.map((view) => ({ ...view }))), null);
  const renamed = [{ ...STARTING_VIEWS[0], name: "Today" }, ...STARTING_VIEWS.slice(1)];
  assert.equal(viewsToWrite(renamed), renamed);
  assert.equal(viewsToWrite(VIEWS), VIEWS);
});

test("View settings' Save removes the fields the panel cleared", () => {
  const old = { id: "vbug", name: "Bugs", layout: "board", workspace: "App", boardView: { query: "x" } };
  const patch = replacing(old, { id: "vbug", name: "Bugs", layout: "board" });
  assert.equal("workspace" in patch && patch.workspace === undefined, true);
  assert.equal(patch.boardView, undefined);
  assert.equal(patch.name, "Bugs");
});

test("same compares data whatever its keys' order, nothing as null", () => {
  assert.equal(same({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 }), true);
  assert.equal(same({ a: 1, b: null }, { a: 1 }), true);
  assert.equal(same([1, 2], [2, 1]), false);
  assert.equal(same(undefined, null), true);
});

test("a Board view on a saved board filter shows that filter, on its workspace when it names one", () => {
  const filters = [
    { id: "f9", name: "App in flight", returns: "items", board: { workspace: "App", filter: "status:Doing" } },
  ];
  const config = { ...CONFIG, filters };
  const target = boardFor({ id: "vb", name: "Doing", layout: "board", source: { filter: "f9" } }, config, "Web");
  assert.equal(target.ws.name, "App");
  assert.equal(target.pinned, true);
  assert.equal(target.ws.boardView.query, "status:Doing");
  // The view's own workspace wins; Alp's Team in flight follows the shown one.
  const own = boardFor({ id: "vb", layout: "board", workspace: "Web", source: { filter: "f9" } }, config, "App");
  assert.equal(own.ws.name, "Web");
  const team = boardFor({ id: "vb", layout: "board", source: { filter: "inFlight" } }, config, "App");
  assert.equal(team.ws.name, "App");
  assert.equal(team.ws.boardView.query, "milestone:@next");
});
