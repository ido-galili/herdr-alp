// Tests for view-bar-model.js, the view bar's and the New view panel's sums: which tabs fit,
// where a dragged tab drops, the ▾ menu per layout, and the panel's draft. node --test test/

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BAR,
  copyChoices,
  draftProblem,
  draftView,
  dropSlot,
  estimateLabel,
  filterStart,
  fitTabs,
  layoutIcon,
  lifts,
  menuHeading,
  menuItems,
  moveTarget,
  newDraft,
  settingsDraft,
  slotOffset,
  startFrom,
  tabWidth,
  uniqueName,
  withFilter,
  withLayout,
  withRowsFrom,
} from "../mods/alp/view-bar-model.js";

const VIEWS = [
  { id: "dashboard", name: "Overview", layout: "dashboard", switch: true },
  { id: "board", name: "Board", layout: "board" },
  { id: "herds", name: "Herds", layout: "herds" },
  { id: "r1", name: "Release week", layout: "dashboard", switch: false },
  { id: "t3m9", name: "Bugs table", layout: "table", source: { kind: "search", query: "is:issue type:Bug" } },
  {
    id: "v7k2",
    name: "Bugs board",
    layout: "board",
    workspace: "Herdr core",
    boardView: { query: "type:Bug", statuses: [] },
  },
];
const CONFIG = {
  workspaces: [
    { name: "Website", board: null },
    { name: "Herdr core", board: { owner: "o", number: 1 } },
    { name: "Alphorn", board: { owner: "o", number: 2 } },
  ],
};

/**
 * Every tab's width.
 * @returns {number} 100 px.
 */
const hundred = () => 100;

describe("fitTabs", () => {
  it("shows every tab when they fit with New view", () => {
    const room = 6 * (100 + BAR.gap) + BAR.newView;
    assert.deepEqual(fitTabs(VIEWS, "board", hundred, room), {
      shown: VIEWS.map((view) => view.id),
      more: [],
    });
  });

  it("puts the tabs that don't fit into more, in order", () => {
    const room = 3 * (100 + BAR.gap) + BAR.more + BAR.gap + BAR.newView;
    const fit = fitTabs(VIEWS, "dashboard", hundred, room);
    assert.deepEqual(fit.shown, ["dashboard", "board", "herds"]);
    assert.deepEqual(fit.more, ["r1", "t3m9", "v7k2"]);
  });

  it("keeps the open view in its place, even late in the list", () => {
    const room = 2 * (100 + BAR.gap) + BAR.more + BAR.gap + BAR.plus;
    const fit = fitTabs(VIEWS, "t3m9", hundred, room, { newWidth: BAR.plus });
    assert.deepEqual(fit.shown, ["dashboard", "t3m9"]);
    assert.deepEqual(fit.more, ["board", "herds", "r1", "v7k2"]);
  });

  it("keeps the open view when nothing else fits", () => {
    const fit = fitTabs(VIEWS, "herds", hundred, 50);
    assert.deepEqual(fit.shown, ["herds"]);
    assert.equal(fit.more.length, 5);
  });

  it("falls back to the first view when the open one is missing", () => {
    const fit = fitTabs(VIEWS, "gone", hundred, 50);
    assert.deepEqual(fit.shown, ["dashboard"]);
  });

  it("reserves room for the ⋯ on the open tab only", () => {
    const three = VIEWS.slice(0, 3);
    /**
     * A tab of an 80 px label, the ⋯ counted on the open one ("board").
     * @param {string} id The view.
     * @returns {number} Its width.
     */
    const widthOf = (id) => tabWidth(80, id === "board");
    const room = 3 * (80 + 2 * BAR.pad + BAR.gap) + BAR.inner + BAR.menu + BAR.newView;
    assert.deepEqual(fitTabs(three, "board", widthOf, room).more, []);
    assert.ok(fitTabs(three, "board", widthOf, room - 1).more.length > 0);
  });

  it("handles no views", () => {
    assert.deepEqual(fitTabs([], null, hundred, 500), { shown: [], more: [] });
  });
});

describe("tab widths", () => {
  it("grows with the name, the dot and the open view's ⋯", () => {
    const plain = estimateLabel("Board");
    assert.ok(estimateLabel("Release week") > plain);
    assert.equal(estimateLabel("Board", true), plain + BAR.inner + BAR.dot);
    assert.equal(tabWidth(plain, true) - tabWidth(plain, false), BAR.inner + BAR.menu);
    assert.equal(tabWidth(plain, false), plain + 2 * BAR.pad);
  });
});

describe("dropSlot and slotOffset", () => {
  const widths = [80, 60, 100];
  it("picks the slot before the tab whose middle is past the pointer", () => {
    assert.equal(dropSlot(widths, 0), 0);
    assert.equal(dropSlot(widths, 39), 0);
    assert.equal(dropSlot(widths, 41), 1);
    assert.equal(dropSlot(widths, 80 + 14 + 29), 1);
    assert.equal(dropSlot(widths, 80 + 14 + 31), 2);
    assert.equal(dropSlot(widths, 1000), 3);
    assert.equal(dropSlot(widths, -20), 0);
  });

  it("puts the line in the gap before the slot", () => {
    assert.equal(slotOffset(widths, 0), 0);
    assert.equal(slotOffset(widths, 1), 80 + 7);
    assert.equal(slotOffset(widths, 3), 80 + 14 + 60 + 14 + 100 + 7);
  });
});

describe("moveTarget", () => {
  const ids = ["a", "b", "c", "d", "e"];
  it("is null for a drop either side of the tab itself", () => {
    assert.equal(moveTarget(ids, ids, "c", 2), null);
    assert.equal(moveTarget(ids, ids, "c", 3), null);
  });

  it("moves left and right as moveView takes it", () => {
    assert.equal(moveTarget(ids, ids, "c", 0), 0);
    assert.equal(moveTarget(ids, ids, "a", 3), 2);
    assert.equal(moveTarget(ids, ids, "a", 5), 4);
    assert.equal(moveTarget(ids, ids, "e", 1), 1);
  });

  it("counts the slot among the shown tabs only", () => {
    // b, c and d are in "more": dropping e before a's right side puts it after a.
    const shown = ["a", "e"];
    assert.equal(moveTarget(ids, shown, "e", 0), 0);
    assert.equal(moveTarget(ids, shown, "a", 2), 4);
    assert.equal(moveTarget(ids, shown, "e", 1), null);
  });
});

describe("lifts", () => {
  it("lifts after 4 px, zoomed", () => {
    assert.equal(lifts({ x: 0, y: 0 }, { x: 3, y: 0 }), false);
    assert.equal(lifts({ x: 0, y: 0 }, { x: 4, y: 0 }), true);
    assert.equal(lifts({ x: 0, y: 0 }, { x: 4, y: 0 }, 2), false);
  });
});

describe("menuItems", () => {
  const ids = (items) => items.filter((item) => !item.separator).map((item) => item.id);
  it("offers Edit layout on a Dashboard view", () => {
    const items = menuItems(VIEWS[3], { index: 3, count: 6 });
    assert.deepEqual(ids(items), [
      "rename",
      "editLayout",
      "viewSettings",
      "duplicate",
      "moveLeft",
      "moveRight",
      "delete",
    ]);
    assert.equal(items[0].note, "double-click");
  });

  it("offers Save and Discard on Board and Table views, live only while unsaved", () => {
    for (const view of [VIEWS[1], VIEWS[4]]) {
      const saved = menuItems(view, { index: 1, count: 6 });
      assert.deepEqual(ids(saved).slice(0, 3), ["rename", "save", "discard"]);
      assert.equal(saved.find((item) => item.id === "save").disabled, true);
      const unsaved = menuItems(view, { index: 1, count: 6, unsaved: true });
      assert.equal(unsaved.find((item) => item.id === "save").disabled, false);
      assert.equal(unsaved.find((item) => item.id === "discard").disabled, false);
    }
  });

  it("offers neither on a Herds view", () => {
    assert.deepEqual(ids(menuItems(VIEWS[2], { index: 2, count: 6 })).slice(0, 2), ["rename", "viewSettings"]);
  });

  it("stops moves at the ends and Delete on the last view", () => {
    const first = menuItems(VIEWS[0], { index: 0, count: 6 });
    assert.equal(first.find((item) => item.id === "moveLeft").disabled, true);
    assert.equal(first.find((item) => item.id === "moveRight").disabled, false);
    const last = menuItems(VIEWS[5], { index: 5, count: 6 });
    assert.equal(last.find((item) => item.id === "moveRight").disabled, true);
    const only = menuItems(VIEWS[0], { index: 0, count: 1 });
    const del = only.find((item) => item.id === "delete");
    assert.equal(del.disabled, true);
    assert.equal(del.danger, true);
    assert.match(del.tooltip, /last view/);
  });

  it("heads the menu with the name and layout", () => {
    assert.equal(menuHeading(VIEWS[3]), "RELEASE WEEK · DASHBOARD");
    assert.equal(menuHeading(VIEWS[4]), "BUGS TABLE · TABLE");
  });
});

describe("uniqueName", () => {
  it("adds 2, 3… on a clash, ignoring case", () => {
    assert.equal(uniqueName(VIEWS, "  Release week "), "Release week 2");
    assert.equal(uniqueName(VIEWS, "board"), "board 2");
    assert.equal(uniqueName([...VIEWS, { id: "x", name: "Board 2" }], "Board"), "Board 3");
    assert.equal(uniqueName(VIEWS, "New one"), "New one");
    assert.equal(uniqueName(VIEWS, "   "), "");
  });

  it("leaves out the view being renamed", () => {
    assert.equal(uniqueName(VIEWS, "Board", "board"), "Board");
  });
});

describe("icons", () => {
  it("is the layout's icon", () => {
    assert.equal(layoutIcon("table"), "mods/alp/view-table.svg");
    assert.equal(layoutIcon("herds"), "mods/alp/view-herds.svg");
    assert.equal(layoutIcon("dashboard"), "mods/alp/view-overview.svg");
    assert.equal(layoutIcon("board"), "mods/alp/view-board.svg");
  });
});

describe("the panel's draft", () => {
  it("starts on a Dashboard with a switch, from Blank", () => {
    assert.deepEqual(newDraft(), { name: "", layout: "dashboard", copyFrom: null, switch: true });
    assert.deepEqual(newDraft("herds").herds, { mode: "map", spaces: "all" });
  });

  it("swaps the layout's fields on a layout change, keeping the name", () => {
    let draft = { ...newDraft(), name: "Bugs" };
    draft = withLayout(draft, "table");
    assert.equal(draft.name, "Bugs");
    assert.equal(draft.switch, undefined);
    assert.deepEqual(draft.source, { kind: "search", query: "is:issue is:open" });
    assert.equal(withLayout(draft, "table"), draft);
  });

  it("copies a view of the same layout, and back to Blank", () => {
    const draft = { ...newDraft("board"), name: "Mine" };
    assert.deepEqual(
      copyChoices(VIEWS, "board").map((view) => view.id),
      ["board", "v7k2"],
    );
    const copied = startFrom(draft, VIEWS[5]);
    assert.equal(copied.copyFrom, "v7k2");
    assert.equal(copied.name, "Mine");
    assert.equal(copied.workspace, "Herdr core");
    assert.deepEqual(copied.boardView, { query: "type:Bug", statuses: [] });
    copied.boardView.query = "changed";
    assert.equal(VIEWS[5].boardView.query, "type:Bug");
    const blank = startFrom(copied, null);
    assert.equal(blank.copyFrom, null);
    assert.equal(blank.workspace, undefined);
  });

  it("switches a table between a search and a board", () => {
    let draft = withLayout(newDraft(), "table");
    draft = withRowsFrom(draft, "board", CONFIG);
    assert.deepEqual(draft.source, { kind: "board", workspace: "Herdr core", filter: "" });
    draft = withRowsFrom(draft, "search", CONFIG);
    assert.equal(draft.source.kind, "search");
  });

  it("says what is missing", () => {
    assert.equal(draftProblem(newDraft(), CONFIG), "A view needs a name");
    const table = { ...withLayout(newDraft(), "table"), name: "T" };
    assert.equal(draftProblem(table, CONFIG), null);
    assert.equal(draftProblem({ ...table, source: { kind: "search", query: " " } }, CONFIG), "Rows need a search");
    assert.equal(
      draftProblem({ ...table, source: { kind: "board", workspace: "Website", filter: "" } }, CONFIG),
      "Pick a workspace with a board",
    );
    const herds = { ...newDraft("herds"), name: "H", herds: { mode: "cards", spaces: [] } };
    assert.equal(draftProblem(herds, CONFIG), "Pick at least one space");
  });

  it("makes a clean view: trimmed, only its layout's fields, no empty ones", () => {
    const board = draftView({
      name: " Bugs board ",
      layout: "board",
      copyFrom: "v7k2",
      switch: true,
      workspace: "",
      boardView: { query: "  ", statuses: [] },
    });
    assert.deepEqual(board, { name: "Bugs board", layout: "board" });
    const table = draftView({
      name: "T",
      layout: "table",
      copyFrom: null,
      source: { kind: "search", query: " is:pr " },
    });
    assert.deepEqual(table, { name: "T", layout: "table", source: { kind: "search", query: "is:pr" } });
    assert.deepEqual(draftView({ name: "D", layout: "dashboard", copyFrom: null }), {
      name: "D",
      layout: "dashboard",
      switch: true,
    });
  });

  it("keeps a view's id and other fields in View settings", () => {
    const draft = settingsDraft({ ...VIEWS[4], columns: ["title", "repo"], extra: 1 });
    const view = draftView({ ...draft, name: "Bugs" });
    assert.equal(view.id, "t3m9");
    assert.equal(view.extra, 1);
    assert.deepEqual(view.columns, ["title", "repo"]);
    assert.equal(view.name, "Bugs");
  });

  it("opens the filter dialog on the right filter and takes what it saved", () => {
    const board = { ...VIEWS[5], copyFrom: null };
    assert.deepEqual(filterStart(board), {
      kind: "board",
      workspace: "Herdr core",
      query: "type:Bug",
      statuses: [],
    });
    assert.deepEqual(withFilter(board, { query: "type:Task", statuses: ["Todo"] }).boardView, {
      query: "type:Task",
      statuses: ["Todo"],
    });
    const search = { ...VIEWS[4], copyFrom: null };
    assert.deepEqual(filterStart(search), { kind: "search", query: "is:issue type:Bug" });
    assert.equal(withFilter(search, { query: "is:pr" }).source.query, "is:pr");
    const rows = { ...search, source: { kind: "board", workspace: "Alphorn", filter: "a" } };
    assert.deepEqual(filterStart(rows), { kind: "board", workspace: "Alphorn", query: "a" });
    assert.equal(withFilter(rows, { query: "b" }).source.filter, "b");
    assert.equal(filterStart(VIEWS[0]), null);
    // A table on a saved filter: the filter editor edits it, not the dialog.
    const saved = { ...search, source: { filter: "mine" } };
    assert.equal(filterStart(saved), null);
    assert.equal(withFilter(saved, { query: "is:pr" }), saved);
    // An inline board filter whose text is a filter's id is still the table's own.
    const own = { ...search, source: { kind: "board", workspace: "Alphorn", filter: "mine" } };
    assert.deepEqual(filterStart(own), { kind: "board", workspace: "Alphorn", query: "mine" });
  });
});

describe("a view on a saved filter", () => {
  it("keeps only the filter as its source, and nothing is missing", () => {
    const table = draftView({ name: "Support", layout: "table", source: { filter: "f1", query: "" }, copyFrom: null });
    assert.deepEqual(table.source, { filter: "f1" });
    assert.equal(draftProblem({ name: "Support", layout: "table", source: { filter: "f1" } }, null), null);
    const board = draftView({ name: "Doing", layout: "board", source: { filter: "inFlight" }, copyFrom: null });
    assert.deepEqual(board.source, { filter: "inFlight" });
    const plain = draftView({ name: "Doing", layout: "board", source: { kind: "search", query: "x" }, copyFrom: null });
    assert.equal(plain.source, undefined, "a Board view's source is only ever a saved filter");
  });
});
