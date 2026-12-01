// Tests for mods/alp/filter-picker.js: the Filter picker's groups (Alp's filters with their lock
// and "edited", then yours, only the kinds a type can draw, narrowed by Find), "Used by N widgets",
// the editor's Save words, what the Filter field says for a source, the Used by list's lines, the
// filters a removed one can be replaced with, and Settings › GitHub › Filters' rows. Run with
// `node --test test/`.
//
// widget-schema.js reaches config.js, which imports `home` and `readTextFile` from "herdr"; a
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

const {
  chipType,
  fallbackName,
  followedName,
  isEdited,
  pickerGroups,
  replaceChoices,
  saveLabel,
  settingsRows,
  sourceLabel,
  takesFilter,
  usedByRows,
  usedLabel,
} = await import("../mods/alp/filter-picker.js");
const { usedBy } = await import("../mods/alp/filters.js");

/** Your two filters, and an edit of Alp's To triage. */
const STORED = [
  { id: "f1", name: "Escalations", returns: "issues", query: "is:issue is:open label:customer-escalation" },
  { id: "f2", name: "Stale PRs", returns: "prs", query: "is:pr is:open updated:<@today-14d" },
  { id: "triage", builtin: true, query: "is:issue is:open label:needs-triage" },
];

/**
 * Settings with widgets and a Table view on filters: Escalations on two widgets and the table,
 * Waiting for your review on one.
 * @returns {object}
 */
function settings() {
  return {
    filters: STORED,
    workspaces: [{ name: "Herdr core", repo: "acme/herdr" }],
    views: [
      { id: "dashboard", name: "Overview", layout: "dashboard" },
      { id: "vtab", name: "Support table", layout: "table", source: { filter: "f1" } },
    ],
    dashboards: {
      dashboard: {
        "Herdr core": [
          { id: "w1", type: "count", source: { filter: "f1" }, x: 0, y: 0, w: 1, h: 1 },
          { id: "w2", type: "prList", source: { filter: "reviews" }, x: 1, y: 0, w: 2, h: 3 },
        ],
        "*": [{ id: "w3", type: "issueList", name: "Customer heat", source: { filter: "f1" }, x: 0, y: 0, w: 2, h: 3 }],
      },
    },
  };
}

test("only the four list and number types, and Table and Board views, take a filter", () => {
  for (const type of ["prList", "issueList", "count", "statistics", "table", "board"])
    assert.ok(takesFilter(type), type);
  for (const type of ["action", "milestone", "today", "repoList", "herds"])
    assert.equal(takesFilter(type), false, type);
});

test("the picker lists Alp's filters, then yours, only the kinds the type draws", () => {
  const config = settings();
  const prs = pickerGroups({ stored: STORED, type: "prList", config, current: "reviews" });
  assert.deepEqual(
    prs.map((group) => [group.key, group.label]),
    [
      ["builtin", "Alp's filters · PRs, Board"],
      ["yours", "Your filters · PRs, Board"],
    ],
  );
  // A PR list sees PR filters and board filters (it lists a board's PRs), never issue filters.
  assert.ok(prs[0].rows.every((row) => (row.returns === "prs" || row.returns === "items") && row.locked));
  assert.ok(prs[0].rows.some((row) => row.id === "inFlight"));
  assert.deepEqual(
    prs[1].rows.map((row) => [row.name, row.locked]),
    [["Stale PRs", false]],
  );
  const reviews = prs[0].rows.find((row) => row.id === "reviews");
  assert.equal(reviews.current, true);
  assert.equal(reviews.usedLabel, "Used by 1 widget");
  // A Count card sees PR, issue and board filters; To triage says it was edited.
  const count = pickerGroups({ stored: STORED, type: "count", config });
  assert.equal(count[0].label, "Alp's filters · PRs, Issues, Board");
  assert.ok(count[0].rows.some((row) => row.id === "inFlight"));
  assert.equal(count[0].rows.find((row) => row.id === "triage").edited, true);
  assert.equal(count[0].rows.find((row) => row.id === "mine").edited, false);
  assert.equal(count[1].rows.find((row) => row.id === "f1").usedLabel, "Used by 3 widgets");
  // A Board view sees only board filters.
  const board = pickerGroups({ stored: STORED, type: "board", config });
  assert.deepEqual(
    board.flatMap((group) => group.rows.map((row) => row.id)),
    ["inFlight"],
  );
});

test("Find narrows the picker by name, and an empty group goes", () => {
  const found = pickerGroups({ stored: STORED, type: "count", config: settings(), query: "  ESCAL " });
  assert.deepEqual(
    found.map((group) => [group.key, group.rows.map((row) => row.name)]),
    [["yours", ["Escalations"]]],
  );
  assert.deepEqual(pickerGroups({ stored: STORED, type: "prList", config: settings(), query: "zebra" }), []);
});

test("Used by and Save say how many widgets", () => {
  assert.equal(usedLabel(0), "Not used");
  assert.equal(usedLabel(1), "Used by 1 widget");
  assert.equal(usedLabel(3), "Used by 3 widgets");
  assert.equal(saveLabel(0), "Save");
  assert.equal(saveLabel(1), "Save · updates 1 widget");
  assert.equal(saveLabel(3), "Save · updates 3 widgets");
});

test("the Filter field names the filter, a search of the widget's own, or asks for one", () => {
  assert.deepEqual(sourceLabel({ filter: "f1" }, STORED).label, "Escalations");
  assert.equal(sourceLabel({ filter: "f1" }, STORED).kind, "filter");
  assert.deepEqual(sourceLabel({ filter: "gone" }, STORED), { label: "Pick a filter", kind: "gone" });
  assert.deepEqual(sourceLabel({ kind: "search", query: "is:pr" }, STORED), { label: "Own search", kind: "own" });
  assert.deepEqual(sourceLabel({ kind: "board", filter: "" }, STORED), { label: "Own board filter", kind: "own" });
  assert.deepEqual(sourceLabel(undefined, STORED), { label: "Pick a filter", kind: "none" });
});

test("a widget follows its filter's name until it is renamed", () => {
  assert.equal(followedName({ type: "count", source: { filter: "f1" } }, STORED), "Escalations");
  assert.equal(followedName({ type: "count", name: "Hot", source: { filter: "f1" } }, STORED), "Hot");
  assert.equal(fallbackName({ type: "count", name: "Hot", source: { filter: "f1" } }, STORED), "Escalations");
  assert.equal(followedName({ type: "count", source: { kind: "search", query: "" } }, STORED), "Count card");
});

test("Used by lists each widget by view, workspace and name, and each view", () => {
  const config = settings();
  const rows = usedByRows(config, usedBy(config, "f1"), STORED);
  assert.deepEqual(
    rows.map((row) => [row.line, row.kind]),
    [
      ["Overview › All repos › Customer heat", "Issue list"],
      ["Overview › Herdr core › Escalations", "Count card"],
      ["Support table", "Table view"],
    ],
  );
});

test("a removed filter's widgets can move to another of the same kind", () => {
  const choices = replaceChoices(STORED, "f1").map((filter) => filter.id);
  assert.ok(choices.includes("mine") && choices.includes("triage"));
  assert.ok(!choices.includes("f1") && !choices.includes("reviews") && !choices.includes("inFlight"));
  assert.deepEqual(replaceChoices(STORED, "nope"), []);
});

test("Settings › GitHub › Filters lists Alp's and yours, and what Restore would undo", () => {
  const stored = [...STORED, { id: "customer", builtin: true, removed: true }];
  const rows = settingsRows(stored, settings());
  assert.equal(rows.builtin.length, 10, "Alp's eleven, less the removed one");
  assert.ok(!rows.builtin.some((row) => row.id === "customer"));
  assert.deepEqual(
    rows.yours.map((row) => [row.name, row.returnsLabel, row.usedLabel]),
    [
      ["Escalations", "Issues", "Used by 3 widgets"],
      ["Stale PRs", "PRs", "Not used"],
    ],
  );
  assert.equal(rows.builtin.find((row) => row.id === "triage").edited, true);
  assert.equal(rows.removed, 1);
  assert.equal(rows.edited, 1);
  assert.deepEqual(
    settingsRows(stored, settings(), "stale").yours.map((row) => row.id),
    ["f2"],
  );
  assert.equal(isEdited(stored, "customer"), false, "a removed one isn't edited");
});

test("a filter's chips are a PR list's for PRs and an issue list's otherwise", () => {
  assert.equal(chipType("prs"), "prList");
  assert.equal(chipType("issues"), "issueList");
  assert.equal(chipType("items"), "issueList");
});
