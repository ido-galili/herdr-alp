// Tests for mods/alp/widget-edit.js: Add widget's search and "N here", the presets a scope can't
// take, Blank, Change type…, the settings panel's draft, a search's chips, and Settings › Card
// filters' rows for saved layouts. Run with `node --test test/`.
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
const { PRESETS, TYPES, presetWidget } = await import("../mods/alp/widget-schema.js");
const {
  TYPE_ORDER,
  blankWidget,
  changeType,
  changedParts,
  cleanWidget,
  compatibleTypes,
  findPresets,
  hereCount,
  needsSettings,
  presetState,
  searchChips,
  sketchOf,
  typeSummary,
  widgetChanged,
  widgetFilterRows,
  withName,
  withWidgetSearch,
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

test("Add widget lists the eight types, lists first, each with its presets", () => {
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
  const all = findPresets("");
  assert.equal(all.length, 8);
  assert.deepEqual(all.find((entry) => entry.type === "count").presets, [
    "triage",
    "customer",
    "yourFailingPrs",
    "reviewCount",
    "myPrsCount",
    "mineCount",
  ]);
  assert.equal(all.find((entry) => entry.type === "count").blank, true);
  assert.equal(all.find((entry) => entry.type === "today").blank, false);
  assert.equal(all.find((entry) => entry.type === "repoList").blank, false);
});

test("a search finds presets by name under their type", () => {
  const found = findPresets("triage");
  assert.deepEqual(found, [{ type: "count", presets: ["triage"], blank: false }]);
  // Every word must match, in the name or the type's label.
  assert.deepEqual(
    findPresets("your count").map((entry) => [entry.type, entry.presets]),
    [["count", ["yourFailingPrs", "myPrsCount"]]],
  );
  // A type's label lists all its presets and its Blank.
  const milestone = findPresets("milestone");
  assert.deepEqual(
    milestone.map((entry) => entry.type),
    ["issueList", "milestone"],
  );
  assert.deepEqual(milestone[1], { type: "milestone", presets: ["milestone", "noMilestone"], blank: true });
  assert.deepEqual(
    findPresets("  Last NIGHT’s ").map((entry) => entry.presets),
    [["nightly"]],
  );
  assert.deepEqual(findPresets("zebra"), []);
  assert.deepEqual(findPresets("blank count"), [{ type: "count", presets: [], blank: true }]);
});

test('"N here" counts a type on the layout and the summary says it', () => {
  const layout = [{ type: "prList" }, { type: "prList" }, { type: "count" }];
  assert.equal(hereCount(layout, "prList"), 2);
  assert.equal(hereCount(layout, "today"), 0);
  assert.equal(hereCount(null, "today"), 0);
  assert.equal(
    typeSummary("prList", 2),
    "Waiting for your review, Your open PRs, Open PRs, Waiting on CI, or Blank · 2 here",
  );
  assert.equal(typeSummary("today", 0), "Today · once per view");
});

test("a preset that needs a repository or a board is greyed out where the scope has none", () => {
  const config = settings();
  const design = config.workspaces[2];
  assert.deepEqual(presetState("triage", design, config), {
    disabled: true,
    reason: "Design has no repository",
    asks: false,
  });
  assert.deepEqual(presetState("inFlight", "Herdr core", config), {
    disabled: true,
    reason: "Herdr core has no board",
    asks: false,
  });
  assert.deepEqual(presetState("inFlight", "Website", config), { disabled: false, reason: null, asks: false });
  // On All repos it asks for a workspace, unless no workspace has what it needs.
  assert.deepEqual(presetState("milestone", "*", config), { disabled: false, reason: null, asks: true });
  assert.deepEqual(presetState("milestone", "*", normalizeConfig({})), {
    disabled: true,
    reason: "No workspace has a repository",
    asks: false,
  });
  assert.deepEqual(presetState("reviews", "*", config), { disabled: false, reason: null, asks: false });
});

test("a Blank widget has no source and opens its settings; a workspace widget asks on All repos", () => {
  const config = settings();
  const blank = blankWidget("count");
  assert.deepEqual(blank, { type: "count", show: TYPES.count.showDefaults, x: 0, y: 0, w: 1, h: 1 });
  assert.equal(blank.source, undefined);
  assert.equal(needsSettings(blank, "*", config), "source");
  assert.deepEqual(blankWidget("today").source, { kind: "focus" });
  assert.equal(needsSettings(blankWidget("today"), "*", config), null);
  assert.throws(() => blankWidget("nope"), /no widget type/);
  const milestone = presetWidget("milestone", config, null);
  assert.equal(needsSettings(milestone, "*", config), "workspace");
  assert.equal(needsSettings(milestone, "Website", config), null);
  assert.equal(needsSettings(presetWidget("reviews", config, null), "*", config), null);
  assert.equal(needsSettings(presetWidget("openPrs", config, null), "*", config), "workspace");
});

test("Change type offers only the types that take the same source", () => {
  const count = { id: "w1", type: "count", source: { kind: "search", query: "is:issue" } };
  assert.deepEqual(compatibleTypes(count), ["prList", "issueList", "statistics"]);
  const board = { id: "w2", type: "issueList", source: { kind: "board", filter: "" } };
  assert.deepEqual(compatibleTypes(board), ["statistics"]);
  assert.deepEqual(compatibleTypes({ id: "w3", type: "action", source: { kind: "branches" } }), []);
  // A Blank: whatever shares a kind with its type.
  assert.deepEqual(compatibleTypes({ type: "issueList" }), ["prList", "statistics", "count"]);
  assert.deepEqual(compatibleTypes({ id: "w4", type: "repoList", source: { kind: "repos" } }), []);
});

test("Change type keeps the name and the source, resets Show and fits the size", () => {
  const widget = {
    id: "w1",
    type: "count",
    preset: "customer",
    name: "Escalations",
    source: { kind: "search", query: "is:issue is:open", where: "workspace" },
    show: { line: "open", wide: "newest", redAbove: 3 },
    x: 2,
    y: 0,
    w: 2,
    h: 1,
  };
  const list = changeType(widget, "issueList");
  assert.equal(list.type, "issueList");
  assert.equal(list.name, "Escalations");
  assert.equal(list.preset, "customer");
  assert.deepEqual(list.source, widget.source);
  assert.deepEqual(list.show, TYPES.issueList.showDefaults);
  assert.deepEqual([list.x, list.y, list.w, list.h], [2, 0, 2, 2]);
  assert.equal(widget.type, "count", "the widget given is not changed");
  // Back down to a number: the width shrinks to fit, the height stays (a number grows as tall as a list).
  assert.deepEqual(
    [changeType({ ...list, w: 4, h: 5 }, "count").w, changeType({ ...list, w: 4, h: 5 }, "count").h],
    [2, 5],
  );
  // A source the new type doesn't take is dropped.
  assert.equal(
    changeType({ type: "issueList", source: { kind: "board", filter: "" }, w: 2, h: 3 }, "prList").source,
    undefined,
  );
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
  const wide = { ...original, w: 4 };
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

test("Card filters lists each saved layout's searches by dashboard and scope", () => {
  const widgets = [
    {
      id: "w1",
      type: "prList",
      source: { kind: "search", query: "is:pr review-requested:@me" },
      x: 0,
      y: 0,
      w: 2,
      h: 3,
    },
    { id: "w2", type: "repoList", source: { kind: "repos" }, x: 2, y: 0, w: 2, h: 3 },
    {
      id: "w3",
      type: "issueList",
      preset: "inFlight",
      source: { kind: "board", filter: "milestone:@next" },
      x: 0,
      y: 3,
      w: 2,
      h: 4,
    },
  ];
  const draft = { dashboards: { dashboard: { "*": widgets.slice(0, 2), Website: [widgets[2]] } } };
  const saved = { dashboards: { dashboard: { "*": [{ ...widgets[0], source: { kind: "search", query: "is:pr" } }] } } };
  const rows = widgetFilterRows(draft, saved);
  assert.deepEqual(
    rows.map((row) => [row.group, row.label, row.field, row.value, row.saved]),
    [
      ["Overview · All repos", "PR list", "query", "is:pr review-requested:@me", "is:pr"],
      ["Overview · Website", "Team in flight", "filter", "milestone:@next", null],
    ],
  );
  assert.equal(rows[0].id, "stw-0-0-w1");
  assert.equal(rows[1].id, "stw-0-1-w3");
  assert.deepEqual(widgetFilterRows({}, null), []);
});

test("a widget's search is written into its saved layout, or the default layout on show", () => {
  const layout = [
    { id: "w1", type: "count", source: { kind: "search", query: "is:issue" }, x: 0, y: 0, w: 1, h: 1 },
    { id: "w2", type: "issueList", source: { kind: "board", filter: "" }, x: 1, y: 0, w: 2, h: 3 },
  ];
  const raw = { account: {}, dashboards: { dashboard: { "*": layout } } };
  const next = withWidgetSearch(raw, "dashboard", "*", "w1", " is:issue label:bug ");
  assert.equal(next.dashboards.dashboard["*"][0].source.query, "is:issue label:bug");
  assert.equal(raw.dashboards.dashboard["*"][0].source.query, "is:issue", "the file given is not changed");
  const board = withWidgetSearch(raw, "dashboard", "*", "w2", "assignee:@me");
  assert.equal(board.dashboards.dashboard["*"][1].source.filter, "assignee:@me");
  // No saved layout: the layout on show is saved with the edit.
  const fresh = withWidgetSearch({}, "dashboard", "Website", "w1", "is:issue is:open", { layout });
  assert.equal(fresh.dashboards.dashboard.Website.length, 2);
  assert.equal(fresh.dashboards.dashboard.Website[0].source.query, "is:issue is:open");
  assert.throws(() => withWidgetSearch(raw, "dashboard", "*", "nope", "x"), /no longer on its dashboard/);
  assert.throws(
    () =>
      withWidgetSearch(
        { dashboards: { dashboard: { "*": [{ id: "r", type: "repoList", source: { kind: "repos" } }] } } },
        "dashboard",
        "*",
        "r",
        "x",
      ),
    /no search/,
  );
});

test("Add widget draws a sketch for every type and every preset", () => {
  const kinds = ["line", "digit", "bar", "progress", "cells", "dot", "strip"];
  const known = (row) => kinds.some((kind) => row[kind] !== undefined);
  for (const type of TYPE_ORDER) {
    const rows = sketchOf(type);
    assert.ok(rows.length > 0 && rows.length <= 4, type);
    assert.ok(rows.every(known), type);
  }
  for (const preset of PRESETS) {
    const rows = sketchOf(preset.type, preset.id);
    assert.ok(rows.length > 0 && rows.length <= 4, preset.id);
    assert.ok(rows.every(known), preset.id);
  }
  // Red default branches is a red bar; a preset without its own drawing draws its type's.
  assert.deepEqual(sketchOf("action", "redBranches")[1], { bar: [{ w: 0.7, color: "blocked" }] });
  assert.equal(sketchOf("prList", "nothing"), sketchOf("prList"));
  assert.deepEqual(sketchOf("nothing"), []);
});
