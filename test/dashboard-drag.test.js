// Tests for dashboard-drag.js, the grid view's sums: node --test test/

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { narrow, readingOrder } from "../mods/alp/dashboard-grid.js";
import {
  GAP,
  ROW,
  applyNarrowSize,
  cellAt,
  cellBox,
  columnWidth,
  flow,
  gridHeight,
  keyGrow,
  keyStep,
  limitsIn,
  orderOf,
  reorder,
  rowsForHeight,
  sameCells,
  sizeAt,
  tabTarget,
} from "../mods/alp/dashboard-drag.js";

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
  it("caps the width at 2 on the narrow grid", () => {
    assert.deepEqual(limitsIn(LIST, 2).max, { w: 2, h: 6 });
    assert.equal(limitsIn(LIST, 4), LIST);
    assert.deepEqual(limitsIn(NUMBER, 2).max, { w: 2, h: 6 });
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
  it("keeps the wide width when only the height changed", () => {
    const next = applyNarrowSize(ALL_REPOS, "repos", 2, { w: 2, h: 5 }, LIST);
    const repos = next.find((w) => w.id === "repos");
    assert.equal(repos.w, 4);
    assert.equal(repos.h, 5);
  });

  it("takes the narrow width when it changed", () => {
    const layout = [at("a", 0, 0, 2, 1), at("b", 2, 0, 2, 1)];
    const next = applyNarrowSize(layout, "a", 2, { w: 1, h: 1 }, NUMBER);
    assert.equal(next.find((w) => w.id === "a").w, 1);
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
