// Tests for dashboard-drag.js, the grid view's sums: node --test test/

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as grid from "../mods/alp/dashboard-grid.js";
import * as drag from "../mods/alp/dashboard-drag.js";

const { readingOrder } = grid;
const {
  GAP,
  MIN_CARD_PX,
  MIN_COLUMN_PX,
  ROW,
  applyNarrowSize,
  cellAt,
  cellBox,
  columnWidth,
  gridHeight,
  limitsIn,
  minCells,
  orderOf,
  rowsForHeight,
  sameCells,
  shownColumns,
  sizeAt,
  tabTarget,
} = drag;

/** The columns most of these tests are written in: the moves work on any number of columns. */
const OLD = 4;

/**
 * The narrow layout of an `OLD`-column layout on 2 columns.
 * @param {object[]} widgets
 * @returns {object[]}
 */
const narrow = (widgets) => grid.narrow(widgets, 2, { from: OLD });

/**
 * `keyStep` on `OLD` columns unless told otherwise.
 * @param {object[]} widgets
 * @param {string} id
 * @param {string} key
 * @param {number} [columns]
 * @param {object} [options]
 * @returns {object[]}
 */
const keyStep = (widgets, id, key, columns = OLD, options) => drag.keyStep(widgets, id, key, columns, options);

/**
 * `keyGrow` on `OLD` columns unless told otherwise.
 * @param {object[]} widgets
 * @param {string} id
 * @param {string} key
 * @param {number} [columns]
 * @param {object} [limits]
 * @param {object} [options]
 * @returns {object[]}
 */
const keyGrow = (widgets, id, key, columns = OLD, limits, options) =>
  drag.keyGrow(widgets, id, key, columns, limits, options);

/**
 * `flow` on `OLD` columns unless told otherwise.
 * @param {object[]} widgets
 * @param {string[]} order
 * @param {number} [columns]
 * @returns {object[]}
 */
const flow = (widgets, order, columns = OLD) => drag.flow(widgets, order, columns);

/**
 * `reorder` on `OLD` columns unless told otherwise.
 * @param {object[]} widgets
 * @param {string} id
 * @param {number} index
 * @param {number} [columns]
 * @param {object} [options]
 * @returns {object[]}
 */
const reorder = (widgets, id, index, columns = OLD, options) => drag.reorder(widgets, id, index, columns, options);

const NUMBER = { min: { w: 1, h: 1 }, max: { w: 2, h: 6 } };
const LIST = { min: { w: 2, h: 2 }, max: { w: 4, h: 6 } };

/**
 * A widget at a cell.
 * @param {string} id
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @returns {object}
 */
const at = (id, x, y, w, h) => ({ id, type: "count", x, y, w, h });

/**
 * A layout as "id x,y w×h" strings, in reading order, for short assertions.
 * @param {object[]} widgets
 * @returns {string[]}
 */
const cells = (widgets) => readingOrder(widgets).map((w) => `${w.id} ${w.x},${w.y} ${w.w}×${w.h}`);

// The Overview on All repos, as widget-schema's default layout draws it.
const ALL_REPOS = [
  at("reviews", 0, 0, 2, 3),
  at("redChecks", 2, 0, 2, 1),
  at("mine", 2, 1, 2, 5),
  at("myPrs", 0, 3, 2, 3),
  at("repos", 0, 6, 4, 3),
];

describe("pixels", () => {
  it("splits the width into columns with 10 px gaps", () => {
    assert.equal(columnWidth(4 * 100 + 3 * GAP, 4), 100);
    assert.equal(columnWidth(0, 4), 0);
  });

  it("places a cell's box", () => {
    assert.deepEqual(cellBox({ x: 1, y: 2, w: 2, h: 3 }, 100), {
      left: 110,
      top: 2 * (ROW + GAP),
      width: 210,
      height: 3 * ROW + 2 * GAP,
    });
  });

  it("is as tall as the lowest widget, with spare rows on request", () => {
    assert.equal(gridHeight([]), 0);
    assert.equal(gridHeight([at("a", 0, 0, 1, 2)]), 2 * ROW + GAP);
    assert.equal(gridHeight([at("a", 0, 0, 1, 2)], 1), 3 * ROW + 2 * GAP);
  });
});

describe("cellAt", () => {
  it("takes the cell nearest the top-left corner", () => {
    assert.deepEqual(cellAt(0, 0, 100, 4), { x: 0, y: 0 });
    assert.deepEqual(cellAt(54, 37, 100, 4), { x: 0, y: 0 });
    assert.deepEqual(cellAt(56, 39, 100, 4), { x: 1, y: 1 });
    assert.deepEqual(cellAt(330, 2 * (ROW + GAP), 100, 4), { x: 3, y: 2 });
  });

  it("keeps a wide widget inside the columns and the grid's top", () => {
    assert.deepEqual(cellAt(330, -200, 100, 4, 2), { x: 2, y: 0 });
    assert.deepEqual(cellAt(-80, 0, 100, 4, 2), { x: 0, y: 0 });
  });
});

describe("sizeAt", () => {
  it("snaps a dragged corner to whole cells", () => {
    assert.deepEqual(sizeAt(100, ROW, 100), { w: 1, h: 1 });
    assert.deepEqual(sizeAt(170, ROW + 40, 100), { w: 2, h: 2 });
    assert.deepEqual(sizeAt(150, ROW + 30, 100), { w: 1, h: 1 });
    assert.deepEqual(sizeAt(-50, -50, 100), { w: 1, h: 1 });
  });
});

describe("rowsForHeight", () => {
  it("turns pixels into grid rows for fitHeight", () => {
    assert.equal(rowsForHeight(ROW), 1);
    assert.equal(rowsForHeight(2 * ROW + GAP), 2);
    assert.ok(rowsForHeight(2 * ROW + GAP + 1) > 2);
  });
});

describe("limitsIn", () => {
  /** A list's limits, widths in 120ths: the whole row at most. */
  const LIST = { min: { w: 1, h: 2 }, max: { w: 120, h: 6 } };
  /** A Count card's: half the row at most. */
  const COUNT = { min: { w: 1, h: 1 }, max: { w: 60, h: 6 } };

  it("lets any widget be 1 column, and as wide as its share of the row, in this grid's cells", () => {
    assert.deepEqual(limitsIn(LIST, 12), { min: { w: 1, h: 2 }, max: { w: 12, h: 6 } });
    assert.deepEqual(limitsIn(LIST, 10), { min: { w: 1, h: 2 }, max: { w: 10, h: 6 } });
    assert.deepEqual(limitsIn(COUNT, 10), { min: { w: 1, h: 1 }, max: { w: 5, h: 6 } });
    assert.deepEqual(limitsIn(COUNT, 4), { min: { w: 1, h: 1 }, max: { w: 2, h: 6 } });
  });

  it("never lets a card under the cells it needs to be read", () => {
    assert.equal(limitsIn(LIST, 4, 2).min.w, 2);
    assert.equal(limitsIn(COUNT, 4, 3).max.w, 3, "the largest is never under the smallest");
    assert.equal(limitsIn(COUNT, 4, 9).min.w, 4, "never over the row");
  });
});

describe("shownColumns and minCells", () => {
  it("shows the dashboard's columns while each is at least MIN_COLUMN_PX, else the largest even count that is", () => {
    assert.equal(MIN_COLUMN_PX, 70);
    // 12 columns need about 950 px; 10 about 790; 8 about 630; 6 about 470; 4 about 310.
    assert.equal(shownColumns(12, 1400), 12);
    assert.equal(shownColumns(12, 924), 10);
    assert.equal(shownColumns(12, 700), 8);
    assert.equal(shownColumns(12, 500), 6);
    assert.equal(shownColumns(12, 320), 4);
    assert.equal(shownColumns(12, 200), 2, "never under 2");
    assert.equal(shownColumns(4, 924), 4, "never more than the dashboard's");
    assert.equal(shownColumns(10, 924), 10);
    assert.equal(shownColumns(4, 200), 2);
    assert.equal(shownColumns(8, 0), 8, "a grid not measured yet shows the dashboard's");
  });

  it("gives a card the cells that make it at least MIN_CARD_PX wide", () => {
    // 12 columns at the 960 px edge: a column is about 68 px, so 2 of them.
    assert.equal(minCells(columnWidth(924, 12), 12), 2);
    // 6 at 640 px: about 92 px, so 2; at 959 px, about 145, so 1.
    assert.equal(minCells(columnWidth(604, 6), 6), 2);
    assert.equal(minCells(columnWidth(923, 6), 6), 1);
    // 4 on a very narrow tab: half the row.
    assert.equal(minCells(columnWidth(300, 4), 4), 2);
    assert.ok(cellBox({ x: 0, y: 0, w: 2, h: 1 }, columnWidth(924, 12)).width >= MIN_CARD_PX);
    assert.equal(minCells(0, 4), 1);
  });
});

describe("keyStep", () => {
  it("swaps two same-size neighbours side by side", () => {
    const layout = [at("a", 0, 0, 2, 3), at("b", 2, 0, 2, 3)];
    assert.deepEqual(cells(keyStep(layout, "a", "right")), ["b 0,0 2×3", "a 2,0 2×3"]);
    assert.deepEqual(cells(keyStep(layout, "b", "left")), ["b 0,0 2×3", "a 2,0 2×3"]);
  });

  it("swaps two same-size neighbours one over the other", () => {
    const layout = [at("a", 0, 0, 2, 2), at("b", 0, 2, 2, 2)];
    assert.deepEqual(cells(keyStep(layout, "a", "down")), ["b 0,0 2×2", "a 0,2 2×2"]);
    assert.deepEqual(cells(keyStep(layout, "b", "up")), ["b 0,0 2×2", "a 0,2 2×2"]);
  });

  it("moves one cell into free room", () => {
    assert.deepEqual(cells(keyStep([at("a", 0, 0, 1, 1)], "a", "right")), ["a 1,0 1×1"]);
  });

  it("pushes a neighbour of another size, as a drag would", () => {
    const layout = [at("a", 0, 0, 1, 1), at("b", 1, 0, 2, 1)];
    assert.deepEqual(cells(keyStep(layout, "a", "right")), ["a 1,0 1×1", "b 2,0 2×1"]);
  });

  it("stays put at the grid's edges", () => {
    const layout = [at("a", 0, 0, 2, 1)];
    assert.deepEqual(cells(keyStep(layout, "a", "left")), ["a 0,0 2×1"]);
    assert.deepEqual(cells(keyStep(layout, "a", "up")), ["a 0,0 2×1"]);
    assert.deepEqual(cells(keyStep([at("a", 2, 0, 2, 1)], "a", "right")), ["a 2,0 2×1"]);
  });

  it("passes the widget under it going down", () => {
    const next = keyStep(ALL_REPOS, "myPrs", "down");
    assert.ok(orderOf(next).indexOf("myPrs") > orderOf(next).indexOf("repos"));
  });

  it("does not change its input", () => {
    const layout = [at("a", 0, 0, 2, 3), at("b", 2, 0, 2, 3)];
    const copy = structuredClone(layout);
    keyStep(layout, "a", "right");
    assert.deepEqual(layout, copy);
  });
});

describe("keyStep, free", () => {
  const FREE = { free: true };

  it("moves exactly one cell, into empty room too", () => {
    const layout = [at("a", 0, 0, 1, 1), at("b", 3, 4, 1, 1)];
    assert.deepEqual(cells(keyStep(layout, "a", "down", 4, FREE)), ["a 0,1 1×1", "b 3,4 1×1"]);
    const twice = keyStep(keyStep(layout, "a", "down", 4, FREE), "a", "down", 4, FREE);
    assert.deepEqual(cells(twice), ["a 0,2 1×1", "b 3,4 1×1"]);
    assert.deepEqual(cells(keyStep(twice, "a", "up", 4, FREE)), ["a 0,1 1×1", "b 3,4 1×1"]);
  });

  it("still swaps two same-size neighbours", () => {
    const layout = [at("a", 0, 0, 2, 3), at("b", 2, 0, 2, 3)];
    assert.deepEqual(cells(keyStep(layout, "a", "right", 4, FREE)), ["b 0,0 2×3", "a 2,0 2×3"]);
  });

  it("pushes what's in its way down, and leaves a gap where it was", () => {
    const layout = [at("a", 0, 0, 4, 1), at("b", 0, 1, 4, 3)];
    assert.deepEqual(cells(keyStep(layout, "a", "down", 4, FREE)), ["a 0,1 4×1", "b 0,2 4×3"]);
  });

  it("passes the widget above in one step going up: that one is pushed under it", () => {
    const layout = [at("b", 0, 0, 4, 3), at("a", 0, 3, 4, 1)];
    assert.deepEqual(cells(keyStep(layout, "a", "up", 4, FREE)), ["a 0,2 4×1", "b 0,3 4×3"]);
  });

  it("stays put at the grid's edges", () => {
    assert.deepEqual(cells(keyStep([at("a", 0, 2, 2, 1)], "a", "left", 4, FREE)), ["a 0,2 2×1"]);
    assert.deepEqual(cells(keyStep([at("a", 2, 2, 2, 1)], "a", "right", 4, FREE)), ["a 2,2 2×1"]);
    assert.deepEqual(cells(keyStep([at("a", 0, 0, 2, 1)], "a", "up", 4, FREE)), ["a 0,0 2×1"]);
  });
});

describe("keyGrow, free", () => {
  it("shrinking leaves the room empty", () => {
    const layout = [at("a", 0, 0, 2, 3), at("b", 0, 3, 2, 2)];
    assert.deepEqual(cells(keyGrow(layout, "a", "up", 4, LIST, { free: true })), ["a 0,0 2×2", "b 0,3 2×2"]);
  });
});

describe("keyGrow", () => {
  it("grows and shrinks one cell inside the limits", () => {
    const layout = [at("a", 0, 0, 1, 1)];
    assert.deepEqual(cells(keyGrow(layout, "a", "right", 4, NUMBER)), ["a 0,0 2×1"]);
    assert.deepEqual(cells(keyGrow(layout, "a", "down", 4, NUMBER)), ["a 0,0 1×2"]);
    assert.deepEqual(cells(keyGrow(layout, "a", "up", 4, NUMBER)), ["a 0,0 1×1"]);
    assert.deepEqual(cells(keyGrow(layout, "a", "left", 4, NUMBER)), ["a 0,0 1×1"]);
  });

  it("keeps to 2 columns on the narrow grid", () => {
    const layout = [at("a", 0, 0, 2, 3)];
    assert.deepEqual(cells(keyGrow(layout, "a", "right", 2, LIST)), ["a 0,0 2×3"]);
  });
});

describe("reorder", () => {
  it("keeps the order when the widget stays where it is", () => {
    assert.ok(sameCells(reorder(ALL_REPOS, "mine", 2), ALL_REPOS));
  });

  it("puts a widget first, keeping the rest's arrangement where it can", () => {
    const next = reorder(ALL_REPOS, "repos", 0);
    assert.equal(orderOf(next)[0], "repos");
    assert.deepEqual(orderOf(narrow(next))[0], "repos");
  });

  it("puts a widget last", () => {
    const next = reorder(ALL_REPOS, "reviews", 4);
    assert.equal(orderOf(next).at(-1), "reviews");
  });

  it("gives the order asked for at every place", () => {
    for (const widget of ALL_REPOS) {
      for (let index = 0; index < ALL_REPOS.length; index += 1) {
        const next = reorder(ALL_REPOS, widget.id, index);
        assert.equal(orderOf(next).indexOf(widget.id), index, `${widget.id} to ${index}`);
        const seen = new Set(next.map((w) => w.id));
        assert.equal(seen.size, ALL_REPOS.length);
      }
    }
  });
});

describe("flow", () => {
  it("lays widgets out in the order given, at their own sizes", () => {
    const next = flow(ALL_REPOS, ["repos", "reviews", "redChecks", "mine", "myPrs"]);
    assert.deepEqual(orderOf(next), ["repos", "reviews", "redChecks", "mine", "myPrs"]);
    assert.deepEqual(
      next.map((w) => `${w.w}×${w.h}`),
      ALL_REPOS.map((w) => `${w.w}×${w.h}`),
    );
  });
});

describe("applyNarrowSize", () => {
  /** All repos on 12 columns, in cells. */
  const WIDE12 = ALL_REPOS.map((one) => ({ ...one, x: one.x * 3, w: one.w * 3 }));
  const LIST12 = { min: { w: 1, h: 2 }, max: { w: 12, h: 6 } };

  it("keeps the wide width when only the height changed", () => {
    const next = applyNarrowSize(WIDE12, "repos", 6, { w: 6, h: 5 }, LIST12, { columns: 6, from: 12 });
    const repos = next.find((w) => w.id === "repos");
    assert.equal(repos.w, 12);
    assert.equal(repos.h, 5);
  });

  it("writes a width changed on a narrow tab back at its share of the 12", () => {
    // A list filling the row on 6 columns, made a third of it: 4 of 12.
    const third = applyNarrowSize(WIDE12, "repos", 6, { w: 2, h: 3 }, LIST12, { columns: 6, free: true, from: 12 });
    assert.equal(third.find((w) => w.id === "repos").w, 4);
    // On 4 columns, a quarter: 3 of 12.
    const quarter = applyNarrowSize(WIDE12, "repos", 4, { w: 1, h: 3 }, LIST12, { columns: 4, free: true, from: 12 });
    // On a 10-column dashboard shown on 4, a quarter of the row is 2.5 of its cells: 3.
    const ten = ALL_REPOS.map((one) => ({ ...one, x: Math.round(one.x * 2.5), w: Math.round(one.w * 2.5) }));
    const LIST10 = { min: { w: 1, h: 2 }, max: { w: 10, h: 6 } };
    const tenth = applyNarrowSize(ten, "repos", 4, { w: 1, h: 3 }, LIST10, { columns: 4, free: true, from: 10 });
    assert.equal(tenth.find((w) => w.id === "repos").w, 3);
    assert.equal(quarter.find((w) => w.id === "repos").w, 3);
  });
});

describe("tabTarget", () => {
  it("walks the reading order and lets go past either end", () => {
    assert.equal(tabTarget(ALL_REPOS, null, false), "reviews");
    assert.equal(tabTarget(ALL_REPOS, null, true), "repos");
    assert.equal(tabTarget(ALL_REPOS, "reviews", false), "redChecks");
    assert.equal(tabTarget(ALL_REPOS, "redChecks", false), "mine");
    assert.equal(tabTarget(ALL_REPOS, "repos", false), null);
    assert.equal(tabTarget(ALL_REPOS, "reviews", true), null);
    assert.equal(tabTarget([], null, false), null);
  });
});
