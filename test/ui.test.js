// Tests for the pure parts of mods/alp/ui.js: the colour sums behind chip contrast, the type
// scale and `unzoomed`. Run with `node --test test/`.
//
// ui.js draws with "gpui-kit", "gpui-base" and "herdr", which only exist inside Herdr: a resolve
// hook answers each with a stub first. Nothing in ui.js draws while it loads, so stubs that
// return nothing are enough; `settings()` reads a zoom the tests set.

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";

const STUBS = {
  "gpui-kit": "export const div = () => null; export const image = () => null; export const svg = () => null;",
  "gpui-base": "export const h_flex = () => null; export const v_flex = () => null; export const Popup = {};",
  herdr: [
    "const noop = () => null;",
    "export const exec = noop, notify = noop, run = noop, spaces = () => [], theme = () => ({});",
    "export const settings = () => ({ zoom: globalThis.__alpZoom });",
    'export const home = () => "/nonexistent-home"; export const readTextFile = async () => null;',
  ].join("\n"),
};

registerHooks({
  /**
   * Resolves the runtime's modules (gpui-kit, gpui-base, herdr) to the stubs above.
   * @param {string} specifier The import.
   * @param {object} context Node's resolve context.
   * @param {Function} nextResolve Node's next resolver.
   * @returns {object}
   */
  resolve(specifier, context, nextResolve) {
    if (!(specifier in STUBS)) return nextResolve(specifier, context);
    return { url: `data:text/javascript,${encodeURIComponent(STUBS[specifier])}`, shortCircuit: true };
  },
});

const ui = await import("../mods/alp/ui.js");

/** Alp's theme as Herdr derives it (themes/alp.json, and the colours Herdr adds). */
const ALP = {
  background: "#282a36",
  canvas: "#22232d",
  hover: "#343746",
  foreground: "#eeeeef",
  muted: "#bfbfd0",
  dim: "#8b95c9",
  accent: "#bd93f9",
  warning: "#ffb86c",
  blocked: "#ff5555",
  done: "#50fa7b",
  working: "#f1fa8c",
};

/**
 * A ratio rounded to two places, as the Design system page quotes them.
 * @param {number} value
 * @returns {number}
 */
const two = (value) => Math.round(value * 100) / 100;

describe("colour sums", () => {
  it("reads hex colours of every length, and nothing else", () => {
    assert.deepEqual(ui.parseHex("#fff"), [255, 255, 255, 1]);
    assert.deepEqual(ui.parseHex("#ff555526"), [255, 85, 85, 0x26 / 255]);
    assert.deepEqual(ui.parseHex("#282a36"), [40, 42, 54, 1]);
    assert.equal(ui.parseHex("red"), null);
    assert.equal(ui.parseHex("#12345"), null);
    assert.equal(ui.parseHex(undefined), null);
  });

  it("measures contrast as WCAG does", () => {
    assert.equal(two(ui.contrastRatio("#ffffff", "#000000")), 21);
    assert.equal(two(ui.contrastRatio("#777777", "#777777")), 1);
    // The Design system page's table: text on background and on the chip fill.
    assert.equal(two(ui.contrastRatio(ALP.dim, ALP.background)), 4.91);
    assert.equal(two(ui.contrastRatio(ALP.dim, ALP.hover)), 4.07);
    assert.equal(two(ui.contrastRatio(ALP.blocked, ALP.hover)), 3.75);
    assert.equal(two(ui.contrastRatio(ALP.muted, ALP.hover)), 6.5);
  });

  it("blends a translucent fill into the surface under it", () => {
    assert.equal(ui.composite("#ff555526", ALP.background), "#48303b");
    assert.equal(ui.composite("#343746", ALP.background), "#343746");
    assert.equal(ui.composite("nope", ALP.background), null);
  });

  it("leaves a colour that already reads alone", () => {
    for (const name of ["foreground", "muted", "accent", "warning", "done", "working"]) {
      assert.equal(ui.chipText(ALP, ALP[name]), ALP[name], name);
    }
    assert.equal(ui.readableOn("not-hex", ALP.hover), "not-hex");
  });

  it("lifts dim and blocked text on a chip to 4.5:1, by the least step", () => {
    const dim = ui.dimOnChip(ALP);
    const blocked = ui.blockedOnChip(ALP);
    assert.equal(dim, "#959fce");
    assert.equal(blocked, "#ff7575");
    assert.ok(ui.contrastRatio(dim, ALP.hover) >= 4.5);
    assert.ok(ui.contrastRatio(blocked, ALP.hover) >= 4.5);
    // One step less would not reach it.
    assert.ok(ui.contrastRatio(ui.mix(ALP.dim, "#ffffff", 0.08), ALP.hover) < 4.5);
    assert.ok(ui.contrastRatio(ui.mix(ALP.blocked, "#ffffff", 0.18), ALP.hover) < 4.5);
  });

  it("lifts the Needs you chip's red on its own translucent fill", () => {
    const fill = `${ALP.blocked}26`;
    const lifted = ui.blockedOnChip(ALP, fill);
    assert.equal(lifted, "#ff7474");
    assert.ok(ui.contrastRatio(lifted, ui.composite(fill, ALP.background)) >= 4.5);
  });

  it("darkens towards black on a light fill", () => {
    const light = ui.readableOn("#999999", "#ffffff");
    assert.ok(ui.luminance(light) < ui.luminance("#999999"));
    assert.ok(ui.contrastRatio(light, "#ffffff") >= 4.5);
  });
});

describe("type scale", () => {
  it("runs from the 30 px figure and the 18 px title down to the 11.5 px floor", () => {
    assert.deepEqual(ui.TYPE_SCALE, [30, 18, 14, 13, 12.5, 12, 11.5]);
    assert.equal(ui.TYPE.figure, 30);
    assert.equal(ui.TYPE_FLOOR, 11.5);
    assert.equal(ui.TYPE.title, 18);
    assert.equal(ui.TYPE.small, ui.TYPE_FLOOR);
    assert.deepEqual(
      Object.values(ui.TYPE).sort((a, b) => b - a),
      ui.TYPE_SCALE,
    );
  });

  it("snaps a size to the nearest step, never under the floor", () => {
    assert.equal(ui.typeSize(9.5), 11.5);
    assert.equal(ui.typeSize(10.5), 11.5);
    assert.equal(ui.typeSize(11), 11.5);
    assert.equal(ui.typeSize(12), 12);
    assert.equal(ui.typeSize(12.25), 12.5);
    assert.equal(ui.typeSize(13.5), 14);
    assert.equal(ui.typeSize(15), 14);
    assert.equal(ui.typeSize(20), 18);
    assert.equal(ui.typeSize(28), 30);
    assert.equal(ui.typeSize(Number.NaN), 11.5);
  });
});

describe("spacing, heights and carets", () => {
  it("pads a Card as a widget frame: 12, with 8 under the title row", () => {
    assert.equal(ui.CARD.pad, 12);
    assert.equal(ui.CARD.gap, 8);
  });

  it("keeps the controls' heights in one place", () => {
    assert.deepEqual(
      { chip: ui.CONTROL.chip, sm: ui.CONTROL.sm, pill: ui.CONTROL.pill, md: ui.CONTROL.md },
      { chip: 20, sm: 24, pill: 24, md: 26 },
    );
    assert.equal(ui.CONTROL.segmented, 26);
    assert.equal(ui.CONTROL.row, 28);
  });

  it("has one caret per meaning, and no ▼, ▲ or ⌄", () => {
    assert.deepEqual(ui.CARET, { menu: "▾", closed: "▸", open: "▾", asc: "↑", desc: "↓" });
    for (const glyph of Object.values(ui.CARET)) assert.ok(!["▼", "▲", "⌄"].includes(glyph));
  });
});

describe("unzoomed", () => {
  it("divides window pixels by the zoom it is given", () => {
    assert.equal(ui.unzoomed(1200, 1.2), 1000);
    assert.equal(ui.unzoomed(800, 0.8), 1000);
    assert.equal(ui.unzoomed(500, 1), 500);
  });

  it("reads Herdr's zoom when given none, and takes a missing zoom as 1", () => {
    globalThis.__alpZoom = 1.25;
    assert.equal(ui.unzoomed(1250), 1000);
    globalThis.__alpZoom = undefined;
    assert.equal(ui.unzoomed(640), 640);
    assert.equal(ui.unzoomed(640, 0), 640);
    assert.equal(ui.unzoomed(640, "1.6"), 400);
  });
});
