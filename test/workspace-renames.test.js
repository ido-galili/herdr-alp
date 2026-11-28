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
