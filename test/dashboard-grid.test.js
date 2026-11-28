import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  COLUMNS,
  clampToLimits,
  fitHeight,
  move,
  narrow,
  overlaps,
  pack,
  place,
  readingOrder,
  remove,
  resize,
  settle,
} from "../mods/alp/dashboard-grid.js";

/** Sizes as widget-schema gives them: numbers, lists and Today. */
const NUMBER = { min: { w: 1, h: 1 }, max: { w: 2, h: 6 } };
const LIST = { min: { w: 2, h: 2 }, max: { w: 4, h: 6 } };

/**
 * A widget for a test.
 * @param {string} id
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @returns {{ id: string, type: string, x: number, y: number, w: number, h: number }}
 */
const widget = (id, x, y, w, h) => ({ id, type: "count", x, y, w, h });

/**
 * Each widget's place as "id x,y w×h", in the array's order.
 * @param {object[]} widgets
 * @returns {string[]}
 */
const cells = (widgets) => widgets.map(({ id, x, y, w, h }) => `${id} ${x},${y} ${w}×${h}`);

/**
 * Fails when any two widgets share a cell or one is outside the columns.
 * @param {object[]} widgets
 * @param {number} columns
 * @returns {void}
 * @throws {assert.AssertionError} When the layout is broken.
 */
function assertSound(widgets, columns) {
  for (const [index, one] of widgets.entries()) {
    assert.ok(one.x >= 0 && one.x + one.w <= columns, `${one.id} is inside the columns`);
    assert.ok(one.y >= 0, `${one.id} is on the grid`);
    for (const other of widgets.slice(index + 1)) {
      assert.ok(!overlaps(one, other), `${one.id} and ${other.id} don't overlap`);
    }
  }
}

/**
 * Fails when a widget could move up a row without overlapping another.
 * @param {object[]} widgets
 * @returns {void}
 * @throws {assert.AssertionError} When the layout has a gap above a widget.
 */
function assertPacked(widgets) {
  for (const one of widgets) {
    const up = { ...one, y: one.y - 1 };
    const free = one.y > 0 && widgets.every((other) => other === one || !overlaps(up, other));
    assert.ok(!free, `${one.id} can't move up`);
  }
}

/**
 * A deep copy, to check later that a function left its input alone.
 * @param {unknown} value
 * @returns {unknown}
 */
const snapshot = (value) => JSON.parse(JSON.stringify(value));

/** The Overview's All repos layout, as the defaults draw it. */
const ALL_REPOS = [
  widget("reviews", 0, 0, 2, 3),
  widget("red", 2, 0, 2, 1),
  widget("mine", 2, 1, 2, 5),
  widget("myPrs", 0, 3, 2, 3),
  widget("repos", 0, 6, 4, 3),
];

describe("COLUMNS", () => {
  it("is 4 wide and 2 narrow", () => {
    assert.deepEqual(COLUMNS, { wide: 4, narrow: 2 });
  });
});

describe("overlaps", () => {
  it("is true when two widgets share a cell", () => {
    assert.equal(overlaps(widget("a", 0, 0, 2, 2), widget("b", 1, 1, 2, 2)), true);
  });

  it("is false for widgets that only touch", () => {
    assert.equal(overlaps(widget("a", 0, 0, 2, 2), widget("b", 2, 0, 1, 1)), false);
    assert.equal(overlaps(widget("a", 0, 0, 2, 2), widget("b", 0, 2, 1, 1)), false);
  });

  it("is true when one holds the other", () => {
    assert.equal(overlaps(widget("a", 0, 0, 4, 4), widget("b", 1, 1, 1, 1)), true);
  });
});

describe("readingOrder", () => {
  it("sorts top to bottom, then left to right", () => {
    const order = readingOrder([widget("c", 0, 2, 1, 1), widget("b", 3, 0, 1, 1), widget("a", 1, 0, 1, 1)]);
    assert.deepEqual(
      order.map((one) => one.id),
      ["a", "b", "c"],
    );
  });

  it("keeps the given order for widgets on the same cell", () => {
    const order = readingOrder([widget("first", 0, 0, 1, 1), widget("second", 0, 0, 1, 1)]);
    assert.deepEqual(
      order.map((one) => one.id),
      ["first", "second"],
    );
  });

  it("returns copies and leaves its input alone", () => {
    const input = [widget("b", 1, 0, 1, 1), widget("a", 0, 0, 1, 1)];
    const before = snapshot(input);
    const order = readingOrder(input);
    assert.deepEqual(input, before);
    assert.notEqual(order[0], input[1]);
  });
});

describe("clampToLimits", () => {
  it("holds a size inside the type's limits", () => {
    assert.deepEqual(clampToLimits({ w: 4, h: 3 }, NUMBER), { w: 2, h: 3 });
    assert.deepEqual(clampToLimits({ w: 1, h: 9 }, NUMBER), { w: 1, h: 6 });
    assert.deepEqual(clampToLimits({ w: 1, h: 1 }, LIST), { w: 2, h: 2 });
    assert.deepEqual(clampToLimits({ w: 3, h: 9 }, LIST), { w: 3, h: 6 });
  });

  it("holds the width inside the columns, even below the type's minimum", () => {
    assert.deepEqual(clampToLimits({ w: 4, h: 3 }, LIST, COLUMNS.narrow), { w: 2, h: 3 });
    assert.deepEqual(clampToLimits({ w: 3, h: 1 }, { min: { w: 3, h: 1 } }, COLUMNS.narrow), { w: 2, h: 1 });
  });

  it("gives whole cells, at least 1×1, without limits", () => {
    assert.deepEqual(clampToLimits({ w: 2.6, h: 0 }), { w: 3, h: 1 });
    assert.deepEqual(clampToLimits({ w: 9, h: 40 }), { w: 4, h: 40 });
    assert.deepEqual(clampToLimits({ w: Number.NaN, h: undefined }, LIST), { w: 2, h: 2 });
  });
});

describe("fitHeight", () => {
  it("fits the rows the content needs", () => {
    assert.equal(fitHeight(4, LIST), 4);
    assert.equal(fitHeight(3.2, LIST), 4);
  });

  it("stays inside the limits", () => {
    assert.equal(fitHeight(1, LIST), 2);
    assert.equal(fitHeight(2, { min: { w: 2, h: 3 }, max: { w: 4, h: 4 } }), 3);
    assert.equal(fitHeight(5, { min: { w: 2, h: 2 }, max: { w: 4, h: 4 } }), 4);
  });

  it("never goes over 6", () => {
    assert.equal(fitHeight(20, LIST), 6);
    assert.equal(fitHeight(20, { max: { h: 10 } }), 6);
    assert.equal(fitHeight(20), 6);
  });

  it("gives the minimum for a count it can't read", () => {
    assert.equal(fitHeight(Number.NaN, LIST), 2);
  });
});

describe("pack", () => {
  it("leaves a packed layout as it is", () => {
    assert.deepEqual(pack(ALL_REPOS), ALL_REPOS);
  });

  it("closes a gap above a widget", () => {
    const packed = pack([widget("a", 0, 0, 2, 1), widget("b", 0, 4, 2, 2), widget("c", 2, 3, 1, 1)]);
    assert.deepEqual(cells(packed), ["a 0,0 2×1", "b 0,1 2×2", "c 2,0 1×1"]);
    assertPacked(packed);
  });

  it("stops a widget under the first one in its way", () => {
    const packed = pack([widget("tall", 1, 0, 1, 3), widget("wide", 0, 5, 3, 1)]);
    assert.deepEqual(cells(packed), ["tall 1,0 1×3", "wide 0,3 3×1"]);
  });

  it("narrows a widget wider than the columns and brings it inside", () => {
    assert.deepEqual(cells(pack([widget("a", 0, 0, 6, 2)])), ["a 0,0 4×2"]);
    assert.deepEqual(cells(pack([widget("a", 3, 0, 2, 1)])), ["a 2,0 2×1"]);
    assert.deepEqual(cells(pack([widget("a", 1, 0, 4, 1)], COLUMNS.narrow)), ["a 0,0 2×1"]);
  });

  it("pushes overlapping widgets down until they don't", () => {
    const packed = pack([widget("a", 0, 0, 2, 2), widget("b", 1, 1, 2, 1), widget("c", 1, 1, 1, 1)]);
    assertSound(packed, 4);
    assertPacked(packed);
    assert.deepEqual(cells(packed), ["a 0,0 2×2", "b 1,2 2×1", "c 1,3 1×1"]);
  });

  it("rounds to whole cells and fills in what's missing", () => {
    const packed = pack([{ id: "a", x: 0.4, y: 2.7, w: 1.6 }, { id: "b" }]);
    assert.deepEqual(cells(packed), ["a 0,1 2×1", "b 0,0 1×1"]);
  });

  it("keeps the given order and every other field", () => {
    const packed = pack([{ ...widget("low", 0, 5, 1, 1), name: "Low" }, widget("high", 1, 0, 1, 1)]);
    assert.deepEqual(
      packed.map((one) => one.id),
      ["low", "high"],
    );
    assert.equal(packed[0].name, "Low");
    assert.equal(packed[0].type, "count");
  });

  it("gives the same layout when packed twice", () => {
    const once = pack([widget("a", 2, 4, 2, 2), widget("b", 0, 2, 3, 1), widget("c", 0, 9, 1, 3)]);
    assert.deepEqual(pack(once), once);
  });

  it("leaves its input alone and returns new widgets", () => {
    const input = [widget("a", 0, 3, 6, 1)];
    const before = snapshot(input);
    const packed = pack(input);
    assert.deepEqual(input, before);
    assert.notEqual(packed, input);
    assert.notEqual(packed[0], input[0]);
  });
});

describe("place", () => {
  it("adds to an empty layout at the top left", () => {
    assert.deepEqual(cells(place([], widget("a", 3, 3, 2, 2))), ["a 0,0 2×2"]);
  });

  it("takes the first free spot top to bottom, then left to right", () => {
    const layout = [widget("a", 0, 0, 2, 2), widget("b", 3, 0, 1, 1)];
    assert.deepEqual(cells(place(layout, widget("n", 0, 0, 1, 1))).at(-1), "n 2,0 1×1");
    assert.deepEqual(cells(place(layout, widget("n", 0, 0, 2, 1))).at(-1), "n 2,1 2×1");
  });

  it("goes under everything when no spot fits", () => {
    assert.deepEqual(cells(place(ALL_REPOS, widget("n", 0, 0, 4, 2))).at(-1), "n 0,9 4×2");
  });

  it("fills a hole its size fits", () => {
    const layout = [widget("a", 0, 0, 2, 1), widget("b", 0, 1, 1, 2), widget("c", 2, 0, 2, 3)];
    assert.deepEqual(cells(place(layout, widget("n", 0, 0, 1, 2))).at(-1), "n 1,1 1×2");
    assert.deepEqual(cells(place(layout, widget("n", 0, 0, 2, 2))).at(-1), "n 0,3 2×2");
  });

  it("narrows a widget wider than the columns", () => {
    assert.deepEqual(cells(place([], widget("n", 0, 0, 5, 1))), ["n 0,0 4×1"]);
  });

  it("puts the new widget last and leaves its inputs alone", () => {
    const layout = snapshot(ALL_REPOS);
    const adding = widget("n", 0, 0, 1, 1);
    const placed = place(layout, adding);
    assert.deepEqual(layout, ALL_REPOS);
    assert.deepEqual(adding, widget("n", 0, 0, 1, 1));
    assert.deepEqual(
      placed.map((one) => one.id),
      [...ALL_REPOS.map((one) => one.id), "n"],
    );
    assertSound(placed, 4);
    assertPacked(placed);
  });
});

describe("move", () => {
  it("drops a widget on a free cell", () => {
    const moved = move([widget("a", 0, 0, 1, 1), widget("b", 1, 0, 1, 1)], "a", 3, 0);
    assert.deepEqual(cells(moved), ["a 3,0 1×1", "b 1,0 1×1"]);
  });

  it("shifts a widget in the way right when there's room", () => {
    const moved = move([widget("a", 0, 0, 1, 1), widget("b", 1, 0, 1, 1)], "a", 1, 0);
    assert.deepEqual(cells(moved), ["a 1,0 1×1", "b 2,0 1×1"]);
  });

  it("swaps with the widget on its left, which shifts into the room it left", () => {
    const moved = move([widget("a", 0, 0, 1, 1), widget("b", 1, 0, 1, 1)], "b", 0, 0);
    assert.deepEqual(cells(moved), ["a 1,0 1×1", "b 0,0 1×1"]);
  });

  it("pushes a widget in the way down when there's no room on the right", () => {
    const layout = [widget("a", 0, 0, 2, 3), widget("red", 2, 0, 2, 1), widget("mine", 2, 1, 2, 2)];
    const moved = move(layout, "a", 2, 0);
    assert.deepEqual(cells(moved), ["a 2,0 2×3", "red 2,3 2×1", "mine 2,4 2×2"]);
    assertSound(moved, 4);
    assertPacked(moved);
  });

  it("never leaves an overlap where the drop lands on several widgets", () => {
    const moved = move(ALL_REPOS, "repos", 0, 0);
    assertSound(moved, 4);
    assertPacked(moved);
    assert.deepEqual(cells(moved)[4], "repos 0,0 4×3");
    assert.deepEqual(
      readingOrder(moved).map((one) => one.id),
      ["repos", "reviews", "red", "mine", "myPrs"],
    );
  });

  it("goes down past the widget below, however tall, one cell at a time", () => {
    const layout = [widget("a", 0, 0, 4, 1), widget("b", 0, 1, 4, 3), widget("c", 0, 4, 4, 1)];
    const once = move(layout, "a", 0, 1);
    assert.deepEqual(cells(once), ["a 0,3 4×1", "b 0,0 4×3", "c 0,4 4×1"]);
    const twice = move(once, "a", 0, 4);
    assert.deepEqual(cells(twice), ["a 0,4 4×1", "b 0,0 4×3", "c 0,3 4×1"]);
  });

  it("goes up past the widget above, one cell at a time", () => {
    const layout = [widget("b", 0, 0, 4, 3), widget("a", 0, 3, 4, 1)];
    assert.deepEqual(cells(move(layout, "a", 0, 2)), ["b 0,1 4×3", "a 0,0 4×1"]);
  });

  it("packs up after the drop, so a drop under everything closes the gap", () => {
    const moved = move([widget("a", 0, 0, 2, 1), widget("b", 2, 0, 2, 1)], "a", 0, 8);
    assert.deepEqual(cells(moved), ["a 0,0 2×1", "b 2,0 2×1"]);
  });

  it("keeps the target inside the columns", () => {
    const moved = move([widget("a", 0, 0, 2, 1)], "a", 3, 0);
    assert.deepEqual(cells(moved), ["a 2,0 2×1"]);
    assert.deepEqual(cells(move([widget("a", 0, 0, 2, 1)], "a", -2, -1)), ["a 0,0 2×1"]);
  });

  it("gives the layout packed for an unknown widget", () => {
    assert.deepEqual(cells(move([widget("a", 0, 2, 1, 1)], "nope", 0, 0)), ["a 0,0 1×1"]);
  });

  it("works on the narrow grid", () => {
    const tiles = [widget("a", 0, 0, 1, 1), widget("b", 1, 0, 1, 1), widget("c", 0, 1, 2, 2)];
    const moved = move(tiles, "a", 1, 0, COLUMNS.narrow);
    assertSound(moved, 2);
    assertPacked(moved);
    assert.deepEqual(cells(moved), ["a 1,0 1×1", "b 1,1 1×1", "c 0,2 2×2"]);
  });

  it("keeps the given order and leaves its input alone", () => {
    const input = snapshot(ALL_REPOS);
    const moved = move(input, "red", 0, 0);
    assert.deepEqual(input, ALL_REPOS);
    assert.deepEqual(
      moved.map((one) => one.id),
      ALL_REPOS.map((one) => one.id),
    );
    assert.ok(moved.every((one, index) => one !== input[index]));
  });
});

describe("resize", () => {
  it("grows a widget and pushes its neighbours down", () => {
    const layout = [widget("a", 0, 0, 2, 2), widget("b", 0, 2, 2, 2), widget("c", 2, 0, 2, 1)];
    const resized = resize(layout, "a", 4, 3, 4, LIST);
    assert.deepEqual(cells(resized), ["a 0,0 4×3", "b 0,3 2×2", "c 2,3 2×1"]);
    assertSound(resized, 4);
    assertPacked(resized);
  });

  it("lets the neighbours pack up when it shrinks", () => {
    const layout = [widget("a", 0, 0, 2, 5), widget("b", 0, 5, 2, 2)];
    assert.deepEqual(cells(resize(layout, "a", 2, 2, 4, LIST)), ["a 0,0 2×2", "b 0,2 2×2"]);
  });

  it("stops at the type's limits", () => {
    const layout = [widget("a", 0, 0, 2, 6), widget("n", 2, 0, 1, 1)];
    assert.deepEqual(cells(resize(layout, "a", 2, 7, 4, LIST))[0], "a 0,0 2×6");
    assert.deepEqual(cells(resize(layout, "a", 1, 1, 4, LIST))[0], "a 0,0 2×2");
    assert.deepEqual(cells(resize(layout, "n", 3, 2, 4, NUMBER))[1], "n 2,0 2×2");
  });

  it("stops at the right edge", () => {
    const layout = [widget("a", 2, 0, 2, 2)];
    assert.deepEqual(cells(resize(layout, "a", 4, 2, 4, LIST)), ["a 2,0 2×2"]);
  });

  it("moves left when even its smallest width doesn't fit at its column", () => {
    const layout = [widget("a", 3, 0, 1, 1)];
    assert.deepEqual(cells(resize(layout, "a", 1, 2, 4, LIST)), ["a 2,0 2×2"]);
  });

  it("pushes down a widget beside it that the new width reaches", () => {
    const layout = [widget("top", 0, 0, 2, 1), widget("a", 0, 1, 2, 2), widget("side", 2, 0, 2, 2)];
    const resized = resize(layout, "a", 4, 2, 4, LIST);
    assertSound(resized, 4);
    assertPacked(resized);
    assert.deepEqual(cells(resized), ["top 0,0 2×1", "a 0,1 4×2", "side 2,3 2×2"]);
  });

  it("clamps to the narrow grid", () => {
    assert.deepEqual(cells(resize([widget("a", 0, 0, 2, 2)], "a", 4, 2, COLUMNS.narrow, LIST)), ["a 0,0 2×2"]);
  });

  it("gives the layout packed for an unknown widget", () => {
    assert.deepEqual(cells(resize([widget("a", 0, 1, 1, 1)], "nope", 2, 2)), ["a 0,0 1×1"]);
  });

  it("leaves its input alone", () => {
    const input = snapshot(ALL_REPOS);
    const resized = resize(input, "reviews", 4, 6, 4, LIST);
    assert.deepEqual(input, ALL_REPOS);
    assertSound(resized, 4);
    assertPacked(resized);
  });
});

describe("remove", () => {
  it("takes the widget out and packs the rest up", () => {
    const removed = remove(ALL_REPOS, "reviews");
    assert.deepEqual(cells(removed), ["red 2,0 2×1", "mine 2,1 2×5", "myPrs 0,0 2×3", "repos 0,6 4×3"]);
    assertPacked(removed);
  });

  it("packs the layout for an unknown widget", () => {
    assert.deepEqual(cells(remove([widget("a", 0, 3, 1, 1)], "nope")), ["a 0,0 1×1"]);
  });

  it("leaves its input alone", () => {
    const input = snapshot(ALL_REPOS);
    remove(input, "red");
    assert.deepEqual(input, ALL_REPOS);
  });
});

describe("narrow", () => {
  it("turns a row of four tiles into two rows of two", () => {
    const tiles = [widget("a", 0, 0, 1, 1), widget("b", 1, 0, 1, 1), widget("c", 2, 0, 1, 1), widget("d", 3, 0, 1, 1)];
    assert.deepEqual(cells(narrow(tiles)), ["a 0,0 1×1", "b 1,0 1×1", "c 0,1 1×1", "d 1,1 1×1"]);
  });

  it("stacks a 4-column layout in reading order, each at most 2 wide", () => {
    const narrowed = narrow(ALL_REPOS);
    assert.deepEqual(cells(narrowed), [
      "reviews 0,0 2×3",
      "red 0,3 2×1",
      "mine 0,4 2×5",
      "myPrs 0,9 2×3",
      "repos 0,12 2×3",
    ]);
    assertSound(narrowed, 2);
    assertPacked(narrowed);
  });

  it("keeps the order set wide, tiles first, then the lists", () => {
    const wide = [
      widget("bugs", 0, 0, 1, 1),
      widget("triage", 1, 0, 1, 1),
      widget("customer", 2, 0, 1, 1),
      widget("run", 3, 0, 1, 1),
      widget("milestone", 0, 1, 2, 3),
      widget("inFlight", 2, 1, 2, 4),
    ];
    const narrowed = narrow(wide);
    assert.deepEqual(
      readingOrder(narrowed).map((one) => one.id),
      ["bugs", "triage", "customer", "run", "milestone", "inFlight"],
    );
    assert.deepEqual(cells(narrowed).slice(4), ["milestone 0,2 2×3", "inFlight 0,5 2×4"]);
  });

  it("never puts a widget before the one ahead of it", () => {
    const wide = [widget("a", 0, 0, 1, 1), widget("list", 1, 0, 2, 2), widget("b", 3, 0, 1, 1)];
    const narrowed = narrow(wide);
    assert.deepEqual(
      readingOrder(narrowed).map((one) => one.id),
      ["a", "list", "b"],
    );
    assertSound(narrowed, 2);
    assertPacked(narrowed);
  });

  it("gives the same layout for the same wide layout", () => {
    assert.deepEqual(narrow(ALL_REPOS), narrow(snapshot(ALL_REPOS)));
  });

  it("leaves its input alone and keeps the given order", () => {
    const input = snapshot(ALL_REPOS).reverse();
    const before = snapshot(input);
    const narrowed = narrow(input);
    assert.deepEqual(input, before);
    assert.deepEqual(
      narrowed.map((one) => one.id),
      input.map((one) => one.id),
    );
  });
});

describe("every change", () => {
  it("leaves a sound, packed layout", () => {
    let layout = snapshot(ALL_REPOS);
    const steps = [
      (now) => move(now, "repos", 2, 0),
      (now) => resize(now, "reviews", 4, 4, 4, LIST),
      (now) => place(now, widget("n", 0, 0, 1, 1)),
      (now) => move(now, "n", 3, 2),
      (now) => remove(now, "mine"),
      (now) => resize(now, "myPrs", 3, 2, 4, LIST),
      (now) => move(now, "red", 0, 20),
    ];
    for (const step of steps) {
      layout = step(layout);
      assertSound(layout, 4);
      assertPacked(layout);
    }
  });

  it("leaves a sound, packed layout after many random changes", () => {
    let seed = 7;
    const random = (below) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % below;
    };
    let layout = [];
    for (let step = 0; step < 400; step += 1) {
      const pick = layout.length > 0 ? layout[random(layout.length)].id : null;
      const roll = random(5);
      if (roll === 0 || !pick) layout = place(layout, widget(`w${step}`, 0, 0, 1 + random(4), 1 + random(4)));
      else if (roll === 1) layout = move(layout, pick, random(5), random(12));
      else if (roll === 2) layout = resize(layout, pick, 1 + random(5), 1 + random(7), 4, LIST);
      else if (roll === 3 && layout.length > 6) layout = remove(layout, pick);
      else layout = move(layout, pick, random(4), random(3));
      assertSound(layout, 4);
      assertPacked(layout);
      const narrowed = narrow(layout);
      assertSound(narrowed, 2);
      assertPacked(narrowed);
    }
  });
});

/** Free placement, as edit mode changes a layout. */
const FREE = { free: true };

describe("settle", () => {
  it("keeps the gaps of a sound layout", () => {
    const layout = [widget("a", 0, 2, 2, 1), widget("b", 2, 5, 2, 2)];
    assert.deepEqual(settle(layout), layout);
  });

  it("pushes overlapping widgets down, no further than they need", () => {
    const settled = settle([widget("a", 0, 1, 2, 2), widget("b", 1, 2, 2, 1), widget("c", 3, 4, 1, 1)]);
    assert.deepEqual(cells(settled), ["a 0,1 2×2", "b 1,3 2×1", "c 3,4 1×1"]);
    assertSound(settled, 4);
  });

  it("brings a widget inside the columns, as pack does", () => {
    assert.deepEqual(cells(settle([widget("a", 3, 4, 2, 1)])), ["a 2,4 2×1"]);
    assert.deepEqual(cells(settle([widget("a", 0, 1, 6, 1)])), ["a 0,1 4×1"]);
  });

  it("leaves its input alone", () => {
    const input = [widget("a", 0, 0, 2, 2), widget("b", 0, 1, 2, 2)];
    const before = snapshot(input);
    settle(input);
    assert.deepEqual(input, before);
  });
});

describe("move, free", () => {
  it("stays where it's dropped, and the room it left stays empty", () => {
    const moved = move(ALL_REPOS, "red", 2, 9, 4, FREE);
    assert.deepEqual(cells(moved), [
      "reviews 0,0 2×3",
      "red 2,9 2×1",
      "mine 2,1 2×5",
      "myPrs 0,3 2×3",
      "repos 0,6 4×3",
    ]);
    assertSound(moved, 4);
  });

  it("pushes a widget in the way down, and what it then hits", () => {
    const layout = [widget("a", 0, 0, 2, 2), widget("b", 2, 0, 2, 2), widget("c", 2, 2, 2, 1), widget("d", 2, 4, 2, 1)];
    const moved = move(layout, "a", 2, 1, 4, FREE);
    assert.deepEqual(cells(moved), ["a 2,1 2×2", "b 2,3 2×2", "c 2,5 2×1", "d 2,6 2×1"]);
    assertSound(moved, 4);
  });

  it("leaves a widget that isn't hit alone, gaps and all", () => {
    const layout = [widget("a", 0, 0, 1, 1), widget("b", 3, 3, 1, 1)];
    assert.deepEqual(cells(move(layout, "a", 1, 1, 4, FREE)), ["a 1,1 1×1", "b 3,3 1×1"]);
  });

  it("pushes down a widget that starts above the cell, rather than going under it", () => {
    const layout = [widget("a", 0, 0, 4, 1), widget("b", 0, 1, 4, 3)];
    assert.deepEqual(cells(move(layout, "a", 0, 2, 4, FREE)), ["a 0,2 4×1", "b 0,3 4×3"]);
  });

  it("goes over the widget above when that one is pushed down", () => {
    const layout = [widget("b", 0, 0, 4, 3), widget("a", 0, 3, 4, 1)];
    assert.deepEqual(cells(move(layout, "a", 0, 0, 4, FREE)), ["b 0,1 4×3", "a 0,0 4×1"]);
  });

  it("keeps the target inside the columns", () => {
    assert.deepEqual(cells(move([widget("a", 0, 0, 2, 1)], "a", 3, 2, 4, FREE)), ["a 2,2 2×1"]);
  });

  it("gives the layout settled, not packed, for an unknown widget", () => {
    assert.deepEqual(cells(move([widget("a", 0, 2, 1, 1)], "nope", 0, 0, 4, FREE)), ["a 0,2 1×1"]);
  });
});

describe("resize, free", () => {
  it("leaves the room it gives up empty when it shrinks", () => {
    const layout = [widget("a", 0, 0, 2, 5), widget("b", 0, 5, 2, 2)];
    assert.deepEqual(cells(resize(layout, "a", 2, 2, 4, LIST, FREE)), ["a 0,0 2×2", "b 0,5 2×2"]);
  });

  it("pushes the neighbours it grows into down, and what they then hit", () => {
    const layout = [widget("a", 0, 0, 2, 2), widget("b", 0, 3, 2, 2), widget("c", 0, 5, 2, 1)];
    const resized = resize(layout, "a", 2, 4, 4, LIST, FREE);
    assert.deepEqual(cells(resized), ["a 0,0 2×4", "b 0,4 2×2", "c 0,6 2×1"]);
    assertSound(resized, 4);
  });

  it("stops at the type's limits and the right edge, as packed does", () => {
    assert.deepEqual(cells(resize([widget("a", 2, 1, 2, 2)], "a", 4, 9, 4, LIST, FREE)), ["a 2,1 2×6"]);
  });
});

describe("remove, free", () => {
  it("leaves its hole", () => {
    assert.deepEqual(cells(remove(ALL_REPOS, "reviews", 4, FREE)), [
      "red 2,0 2×1",
      "mine 2,1 2×5",
      "myPrs 0,3 2×3",
      "repos 0,6 4×3",
    ]);
  });
});

describe("place, free", () => {
  it("fills a gap the others leave, and moves none of them", () => {
    const layout = remove(ALL_REPOS, "reviews", 4, FREE);
    const placed = place(layout, widget("n", 0, 0, 2, 2), 4, FREE);
    assert.deepEqual(cells(placed), [...cells(layout), "n 0,0 2×2"]);
    assertSound(placed, 4);
  });

  it("goes under everything when no gap fits it", () => {
    const layout = [widget("a", 0, 0, 4, 1), widget("b", 0, 3, 4, 1)];
    assert.deepEqual(cells(place(layout, widget("n", 0, 0, 4, 3), 4, FREE)).at(-1), "n 0,4 4×3");
    assert.deepEqual(cells(place(layout, widget("n", 0, 0, 4, 2), 4, FREE)).at(-1), "n 0,1 4×2");
  });
});

describe("Tidy up", () => {
  it("packs a free layout upward once, keeping the reading order", () => {
    let layout = move(ALL_REPOS, "red", 0, 12, 4, FREE);
    layout = remove(layout, "myPrs", 4, FREE);
    const tidy = pack(layout);
    assertPacked(tidy);
    assertSound(tidy, 4);
    assert.deepEqual(
      readingOrder(tidy).map((one) => one.id),
      ["reviews", "mine", "repos", "red"],
    );
  });
});

describe("every free change", () => {
  it("leaves a sound layout after many random changes, and narrow stays packed", () => {
    let seed = 11;
    const random = (below) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % below;
    };
    let layout = [];
    for (let step = 0; step < 400; step += 1) {
      const pick = layout.length > 0 ? layout[random(layout.length)].id : null;
      const roll = random(5);
      if (roll === 0 || !pick) {
        layout = place(layout, widget(`w${step}`, 0, 0, 1 + random(4), 1 + random(4)), 4, FREE);
      } else if (roll === 1) layout = move(layout, pick, random(5), random(12), 4, FREE);
      else if (roll === 2) layout = resize(layout, pick, 1 + random(5), 1 + random(7), 4, LIST, FREE);
      else if (roll === 3 && layout.length > 6) layout = remove(layout, pick, 4, FREE);
      else layout = move(layout, pick, random(4), random(3), 4, FREE);
      assertSound(layout, 4);
      assert.deepEqual(settle(layout), layout, "a free change leaves nothing to settle");
      const narrowed = narrow(layout);
      assertSound(narrowed, 2);
      assertPacked(narrowed);
    }
  });

  it("keeps a widget where it's dropped whenever the cell is inside the grid", () => {
    let seed = 3;
    const random = (below) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % below;
    };
    let layout = snapshot(ALL_REPOS);
    for (let step = 0; step < 200; step += 1) {
      const one = layout[random(layout.length)];
      const x = random(4 - one.w + 1);
      const y = random(10);
      layout = move(layout, one.id, x, y, 4, FREE);
      const landed = layout.find((each) => each.id === one.id);
      assert.deepEqual([landed.x, landed.y], [x, y]);
      assertSound(layout, 4);
    }
  });
});
