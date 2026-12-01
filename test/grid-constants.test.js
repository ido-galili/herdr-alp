// The grid's sizes are written once, in widget-layout.js `GRID`: tile-layout.js and
// dashboard-drag.js read them from there. tile-layout.js and widget-layout.js import each other,
// so this file loads tile-layout.js first (the other tests load widget-layout.js first) to show
// that either order works. Run with `node --test test/`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TILE, tileRows } from "../mods/alp/tile-layout.js";
import { FRAME, GRID, cellHeight } from "../mods/alp/widget-layout.js";
import { GAP, ROW, WIDE_PX, cellBox } from "../mods/alp/dashboard-drag.js";

describe("the grid's sizes, in one place", () => {
  it("keeps 66 px rows and 10 px gaps in GRID", () => {
    assert.deepEqual(GRID, { rowPx: 66, gapPx: 10 });
  });

  it("gives dashboard-drag.js the same numbers", () => {
    assert.equal(ROW, GRID.rowPx);
    assert.equal(GAP, GRID.gapPx);
    assert.equal(cellBox({ x: 0, y: 0, w: 1, h: 3 }, 200).height, cellHeight(3));
  });

  it("has 4 columns from 960 unzoomed px: an Alp tab at zoom 1.4 in a 1686 px window (about 994) is wide", () => {
    assert.equal(WIDE_PX, 960);
    assert.ok(1392 / 1.4 >= WIDE_PX);
  });

  it("works out a tile's lines from GRID, loaded tile-layout.js first", () => {
    const cell = 2 * GRID.rowPx + GRID.gapPx;
    const top = 2 * TILE.padY + 2 * TILE.border + TILE.label + TILE.value + TILE.line + TILE.moreGap;
    assert.equal(tileRows(2), Math.floor((cell - top + TILE.rowGap) / (TILE.row + TILE.rowGap)));
    assert.equal(tileRows(1), 0);
  });

  it("reads a tile's padding into FRAME when asked, so the import order doesn't matter", () => {
    assert.equal(FRAME.tilePadX, TILE.padX);
    assert.equal(FRAME.tilePadY, TILE.padY);
  });
});
