// Tests for config.js's workspace renames moving their dashboard layouts: node --test test/
//
// config.js imports `home` and `readTextFile` from "herdr", which only exists inside Herdr. A
// resolve hook (registered before the modules load) answers "herdr" with a stub, so the module
// loads as it ships, unchanged.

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

const { normalizeConfig, rememberWorkspaceNames, withWorkspaceRenames } = await import("../mods/alp/config.js");

const widget = (id) => ({ id, type: "count", x: 0, y: 0, w: 1, h: 1 });

/**
 * A Settings draft as the form keeps one: the settings copied, each workspace's name remembered.
 * @param {object} raw The settings file.
 * @returns {object} The draft.
 */
function draftOf(raw) {
  const draft = JSON.parse(JSON.stringify(normalizeConfig(raw)));
  rememberWorkspaceNames(draft.workspaces);
  return draft;
}

test("a renamed workspace takes its layout along, in every view", () => {
  const draft = draftOf({
    workspaces: [
      { name: "Web", repo: "o/web" },
      { name: "Core", repo: "o/core" },
    ],
    dashboards: { dashboard: { "*": [widget("a")], Web: [widget("b")] }, other: { Web: [widget("c")] } },
  });
  draft.workspaces[0].name = "Website";
  const saved = withWorkspaceRenames(normalizeConfig(draft), draft.workspaces);
  assert.deepEqual(Object.keys(saved.dashboards.dashboard).sort(), ["*", "Website"]);
  assert.equal(saved.dashboards.dashboard.Website[0].id, "b");
  assert.equal(saved.dashboards.other.Website[0].id, "c");
});

test("the remembered name stays out of the saved file", () => {
  const draft = draftOf({ workspaces: [{ name: "Web", repo: "o/web" }] });
  assert.equal(draft.workspaces[0].savedName, "Web");
  assert.equal(JSON.stringify(draft).includes("savedName"), false);
});

test("names swapped between two workspaces swap their layouts", () => {
  const draft = draftOf({
    workspaces: [
      { name: "A", repo: "o/a" },
      { name: "B", repo: "o/b" },
    ],
    dashboards: { dashboard: { A: [widget("a")], B: [widget("b")] } },
  });
  draft.workspaces[0].name = "B";
  draft.workspaces[1].name = "A";
  const saved = withWorkspaceRenames(normalizeConfig(draft), draft.workspaces);
  assert.equal(saved.dashboards.dashboard.B[0].id, "a");
  assert.equal(saved.dashboards.dashboard.A[0].id, "b");
});

test("a rename wins over a layout left under the new name, and a new workspace moves nothing", () => {
  const draft = draftOf({
    workspaces: [{ name: "Web", repo: "o/web" }],
    dashboards: { dashboard: { Web: [widget("w")], Gone: [widget("g")] } },
  });
  draft.workspaces[0].name = "Gone";
  draft.workspaces.push({ ...draft.workspaces[0], name: "New" });
  const saved = withWorkspaceRenames(normalizeConfig(draft), draft.workspaces);
  assert.deepEqual(Object.keys(saved.dashboards.dashboard), ["Gone"]);
  assert.equal(saved.dashboards.dashboard.Gone[0].id, "w");
});

test("without a rename the settings come back as they were", () => {
  const draft = draftOf({ workspaces: [{ name: "Web", repo: "o/web" }], dashboards: { dashboard: { Web: [] } } });
  const settings = normalizeConfig(draft);
  assert.equal(withWorkspaceRenames(settings, draft.workspaces), settings);
});

test("a renamed workspace is renamed in the saved views that name it", () => {
  const draft = draftOf({
    workspaces: [
      { name: "Web", repo: "o/web", board: { owner: "o", number: 1 } },
      { name: "Core", repo: "o/core" },
    ],
    views: [
      { id: "dashboard", name: "Overview", layout: "dashboard" },
      { id: "vb", name: "Bugs board", layout: "board", workspace: "Web" },
      { id: "vt", name: "Rows", layout: "table", source: { kind: "board", workspace: "Web", filter: "" } },
      { id: "vs", name: "Search", layout: "table", source: { kind: "search", query: "Web" } },
    ],
    filters: [],
  });
  draft.workspaces[0].name = "Website";
  const saved = withWorkspaceRenames(normalizeConfig(draft), draft.workspaces);
  assert.equal(saved.views[1].workspace, "Website");
  assert.equal(saved.views[2].source.workspace, "Website");
  assert.equal(saved.views[3].source.query, "Web");
  // Still written as the file holds them.
  assert.equal(JSON.parse(JSON.stringify(saved)).views[1].workspace, "Website");
});

test("a renamed workspace is renamed in the filters that name it", () => {
  const draft = draftOf({
    workspaces: [
      { name: "Web", repo: "o/web", board: { owner: "o", number: 1 } },
      { name: "Core", repo: "o/core" },
    ],
    views: [
      { id: "dashboard", name: "Overview", layout: "dashboard" },
      { id: "vt", name: "Rows", layout: "table", source: { kind: "board", workspace: "Web", filter: "" } },
    ],
    filters: [
      { id: "f1", name: "Web bugs", returns: "issues", query: "type:Bug", where: { workspace: "Web" } },
      { id: "f2", name: "Core bugs", returns: "issues", query: "type:Bug", where: { workspace: "Core" } },
      { id: "f3", name: "Web board", returns: "items", board: { workspace: "Web", filter: "type:Bug" } },
    ],
  });
  draft.workspaces[0].name = "Website";
  const saved = withWorkspaceRenames(normalizeConfig(draft), draft.workspaces);
  assert.deepEqual(saved.filters[0].where, { workspace: "Website" });
  assert.deepEqual(saved.filters[1].where, { workspace: "Core" });
  assert.equal(saved.filters[2].board.workspace, "Website");
  assert.equal(JSON.parse(JSON.stringify(saved)).filters[2].board.workspace, "Website");
  // An older file's Table rows moved into a filter at load, and are renamed there.
  const older = draftOf({
    workspaces: [{ name: "Web", repo: "o/web", board: { owner: "o", number: 1 } }],
    views: [{ id: "vt", name: "Rows", layout: "table", source: { kind: "board", workspace: "Web", filter: "" } }],
  });
  older.workspaces[0].name = "Website";
  const moved = withWorkspaceRenames(normalizeConfig(older), older.workspaces);
  assert.deepEqual(moved.views[0].source, { filter: "f1" });
  assert.deepEqual(moved.filters[0].board, { filter: "", workspace: "Website" });
});

test("a rename writes no views when the file has none", () => {
  const draft = draftOf({ workspaces: [{ name: "Web", repo: "o/web" }] });
  draft.workspaces[0].name = "Website";
  const saved = withWorkspaceRenames(normalizeConfig(draft), draft.workspaces);
  assert.equal("views" in JSON.parse(JSON.stringify(saved)), false);
});
