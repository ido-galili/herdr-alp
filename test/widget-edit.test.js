// Tests for mods/alp/widget-edit.js: Add widget's eight types, its search and "N here", the widget
// Add puts on the grid (its type's starting filter or source) and where its settings open, Change
// type… (a saved filter kept when the new type can draw it), the settings panel's draft and the
// name following the filter, and a search's chips. Run with `node --test test/`.
//
// config.js imports `home` and `readTextFile` from "herdr", which only exists inside Herdr. A
// resolve hook answers "herdr" with a stub, so the modules load as they ship.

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
const { TYPES, presetWidget } = await import("../mods/alp/widget-schema.js");
const {
  TYPE_ORDER,
  addedFocus,
  changeType,
  changedParts,
  cleanWidget,
  compatibleTypes,
  defaultName,
  findTypes,
  hereCount,
  needsSettings,
  newWidget,
  searchChips,
  sketchOf,
  typeSummary,
  widgetChanged,
  withName,
  workspaceChoices,
} = await import("../mods/alp/widget-edit.js");

/**
 * Settings with three workspaces: one with a repository and a board, one with a repository only,
 * and one with a board only.
 * @returns {object} The normalized settings.
 */
function settings() {
  return normalizeConfig({
    workspaces: [
      { name: "Website", repo: "acme/website", board: { owner: "acme", number: 1 } },
      { name: "Herdr core", repo: "acme/herdr" },
      { name: "Design", board: { owner: "acme", number: 2 } },
    ],
  });
}

test("Add widget lists the eight types, lists first, and nothing under them", () => {
  assert.deepEqual(TYPE_ORDER, [
    "prList",
    "issueList",
    "repoList",
    "milestone",
    "today",
    "statistics",
    "count",
    "action",
  ]);
  assert.deepEqual(findTypes(""), TYPE_ORDER);
});

test("Find a type matches a type's name or its line", () => {
  assert.deepEqual(findTypes("count"), ["count"]);
  assert.deepEqual(findTypes("  FILTER "), ["prList", "statistics", "count"]);
  assert.deepEqual(findTypes("workflow"), ["action"]);
  assert.deepEqual(findTypes("pull requests"), ["prList"]);
  assert.deepEqual(findTypes("zebra"), []);
});

test('"N here" counts a type on the layout and the summary says it', () => {
  const layout = [{ type: "prList" }, { type: "prList" }, { type: "count" }];
  assert.equal(hereCount(layout, "prList"), 2);
  assert.equal(hereCount(layout, "today"), 0);
  assert.equal(hereCount(null, "today"), 0);
  assert.equal(typeSummary("prList", 2), "Pull requests from a filter · 2 here");
  assert.equal(typeSummary("today", 0), "Your pins and todos · once per view");
});

test("Add puts a type on the grid with a filter or source that works at once", () => {
  assert.deepEqual(newWidget("prList"), {
    type: "prList",
    source: { filter: "reviews" },
    x: 0,
    y: 0,
    w: 60,
    h: 3,
  });
  assert.deepEqual(newWidget("issueList").source, { filter: "mine" });
  assert.deepEqual(newWidget("count").source, { filter: "reviews" });
  const stats = newWidget("statistics");
  assert.deepEqual(stats.source, { filter: "mine" });
  assert.deepEqual(stats.show.by, { kind: "status" }, "Your issues, by board status");
  assert.deepEqual(newWidget("action").source, { kind: "branches" });
  assert.deepEqual(newWidget("milestone").source, { kind: "milestone" }, "Next: no pick");
  assert.deepEqual(newWidget("today").source, { kind: "focus" });
  assert.deepEqual(newWidget("repoList").source, { kind: "repos" });
  assert.equal("name" in newWidget("prList"), false, "called by its filter until renamed");
  assert.throws(() => newWidget("nope"), /no widget type/);
});

test("a new widget's settings open at Filter, or at Workspace for one that reads a workspace on All repos", () => {
  const config = settings();
  assert.equal(addedFocus(newWidget("prList"), "*", config), "filter");
  assert.equal(addedFocus(newWidget("statistics"), "Website", config), "filter");
  assert.equal(addedFocus(newWidget("milestone"), "*", config), "workspace");
  assert.equal(addedFocus(newWidget("milestone"), "Website", config), null);
  assert.equal(addedFocus(newWidget("today"), "*", config), null);
  assert.equal(addedFocus(newWidget("action"), "*", config), null);
  // needsSettings still answers for a widget with no source, or one missing its workspace.
  assert.equal(needsSettings({ type: "count" }, "*", config), "source");
  assert.equal(needsSettings({ type: "today" }, "*", config), null);
  assert.equal(needsSettings(presetWidget("openPrs", config, null), "*", config), "workspace");
  assert.equal(needsSettings(presetWidget("reviews", config, null), "*", config), null);
});

test("Change type offers only the types that take the same source", () => {
  const count = { id: "w1", type: "count", source: { kind: "search", query: "is:issue" } };
  assert.deepEqual(compatibleTypes(count), ["prList", "issueList", "statistics"]);
  // A board filter: a PR list (its PRs), a Statistics or a Count card (its items).
  const board = { id: "w2", type: "issueList", source: { kind: "board", filter: "" } };
  assert.deepEqual(compatibleTypes(board), ["prList", "statistics", "count"]);
  assert.deepEqual(compatibleTypes({ id: "w3", type: "action", source: { kind: "branches" } }), []);
  // A Blank: whatever shares a kind with its type.
  assert.deepEqual(compatibleTypes({ type: "issueList" }), ["prList", "statistics", "count"]);
  assert.deepEqual(compatibleTypes({ id: "w4", type: "repoList", source: { kind: "repos" } }), []);
  // On a saved filter: the types that can draw it (PRs: a PR list, a Count or Statistics card).
  assert.deepEqual(compatibleTypes({ id: "w5", type: "count", source: { filter: "reviews" } }), [
    "prList",
    "statistics",
  ]);
  assert.deepEqual(compatibleTypes({ id: "w6", type: "issueList", source: { filter: "inFlight" } }), [
    "prList",
    "statistics",
    "count",
  ]);
});

test("Change type keeps the name and the source, resets Show and fits the size", () => {
  const widget = {
    id: "w1",
    type: "count",
    preset: "customer",
    name: "Escalations",
    source: { kind: "search", query: "is:issue is:open", where: "workspace" },
    show: { line: "open", wide: "newest", redAbove: 3 },
    x: 60,
    y: 0,
    w: 60,
    h: 1,
  };
  const list = changeType(widget, "issueList");
  assert.equal(list.type, "issueList");
  assert.equal(list.name, "Escalations");
  assert.equal(list.preset, "customer");
  assert.deepEqual(list.source, widget.source);
  assert.deepEqual(list.show, TYPES.issueList.showDefaults);
  assert.deepEqual([list.x, list.y, list.w, list.h], [60, 0, 60, 2]);
  assert.equal(widget.type, "count", "the widget given is not changed");
  // Back down to a number: the width shrinks to fit, the height stays (a number grows as tall as a list).
  assert.deepEqual(
    [changeType({ ...list, w: 120, h: 5 }, "count").w, changeType({ ...list, w: 120, h: 5 }, "count").h],
    [60, 5],
  );
  // A source the new type doesn't take is dropped; a board filter stays on a PR list.
  const onBoard = { type: "issueList", source: { kind: "board", filter: "" }, w: 60, h: 3 };
  assert.equal(changeType(onBoard, "milestone").source, undefined);
  assert.deepEqual(changeType(onBoard, "prList").source, onBoard.source);
  // A saved filter stays when the new type can draw it, and goes when it can't.
  assert.deepEqual(changeType({ type: "count", source: { filter: "mine" }, w: 1, h: 1 }, "issueList").source, {
    filter: "mine",
  });
  assert.equal(changeType({ type: "count", source: { filter: "mine" }, w: 1, h: 1 }, "prList").source, undefined);
  assert.throws(() => changeType(widget, "nope"), /no widget type/);
});

test("a name typed back to the preset's, or cleared, goes back to the preset's name", () => {
  const widget = { id: "w1", type: "count", preset: "customer", name: "Escalations" };
  assert.equal(withName(widget, "  Hot  ").name, "Hot");
  assert.equal("name" in withName(widget, ""), false);
  assert.equal("name" in withName(widget, null), false);
  assert.equal("name" in withName(widget, "Customer issues"), false);
  assert.equal("name" in withName({ type: "count" }, "Count card"), false);
  assert.equal(widget.name, "Escalations");
});

test("a widget on a saved filter is called by the filter's name until renamed", () => {
  const stored = [{ id: "f1", name: "Escalations", returns: "issues", query: "is:issue label:esc" }];
  const widget = { id: "w1", type: "count", source: { filter: "f1" } };
  assert.equal(defaultName(widget, stored), "Escalations");
  assert.equal(defaultName({ type: "prList", source: { filter: "reviews" } }), "Waiting for your review");
  assert.equal("name" in withName(widget, "Escalations", stored), false, "its filter's name is no rename");
  assert.equal(withName(widget, "Hot", stored).name, "Hot");
  assert.deepEqual(cleanWidget({ ...widget, name: " " }, stored), widget);
  assert.deepEqual(cleanWidget({ type: "count", source: { filter: "f1", query: "stale" } }).source, { filter: "f1" });
  // A filter that's gone: the type's label.
  assert.equal(defaultName({ type: "count", source: { filter: "gone" } }, stored), "Count card");
});

test("the draft is saved cleaned, and only a real edit counts as a change", () => {
  const original = presetWidget("reviews", settings(), null);
  const same = {
    ...original,
    name: "Waiting for your review",
    source: { ...original.source, query: `${original.source.query}  ` },
  };
  assert.equal(widgetChanged(original, same), false);
  assert.deepEqual(changedParts(original, same), []);
  const edited = { ...original, name: "Reviews", show: { ...original.show, sort: "oldest" } };
  assert.equal(widgetChanged(original, edited), true);
  assert.deepEqual(changedParts(original, edited), ["name", "show"]);
  assert.deepEqual(changedParts(original, changeType(original, "count")), ["type", "show"]);
  const wide = { ...original, w: 120 };
  assert.deepEqual(changedParts(wide, changeType(wide, "count")), ["type", "show", "size"]);
  const workflow = cleanWidget({
    type: "action",
    source: {
      kind: "workflow",
      workspace: " ",
      workflow: " deploy.yml ",
      branch: "",
      events: ["push", ""],
      checks: [" e2e ", ""],
    },
  });
  assert.deepEqual(workflow.source, {
    kind: "workflow",
    workflow: "deploy.yml",
    branch: "main",
    events: ["push"],
    checks: ["e2e"],
  });
  assert.equal("source" in cleanWidget({ type: "count" }), false);
});

test("a search's chips are PR or issue ones by what it searches, then its labels", () => {
  const prs = searchChips("prList", "is:pr is:open author:@me");
  assert.deepEqual(
    prs.map((chip) => [chip.label, chip.on]),
    [
      ["Open", true],
      ["Mine", true],
      ["Review requested", false],
      ["Not draft", false],
    ],
  );
  const issues = searchChips("count", 'is:issue is:open label:"good first" label:bug');
  assert.deepEqual(
    issues.map((chip) => chip.label),
    ["Open", "Assigned to me", "Unassigned", "Bugs only", "label good first", "label bug"],
  );
  assert.equal(issues.at(-2).term, 'label:"good first"');
  assert.equal(searchChips("count", "is:pr status:failure")[1].label, "Mine");
});

test("a source's Workspace lists the workspaces that have what it reads", () => {
  const config = settings();
  assert.deepEqual(workspaceChoices(config, "search"), ["Website", "Herdr core", "Design"]);
  assert.deepEqual(workspaceChoices(config, "milestone"), ["Website", "Herdr core"]);
  assert.deepEqual(workspaceChoices(config, "board"), ["Website", "Design"]);
});

test("Add widget draws a sketch for every type", () => {
  const kinds = ["line", "digit", "bar", "progress", "cells", "dot", "strip"];
  const known = (row) => kinds.some((kind) => row[kind] !== undefined);
  for (const type of TYPE_ORDER) {
    const rows = sketchOf(type);
    assert.ok(rows.length > 0 && rows.length <= 4, type);
    assert.ok(rows.every(known), type);
  }
  assert.deepEqual(sketchOf("nothing"), []);
});
