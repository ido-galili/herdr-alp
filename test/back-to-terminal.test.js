// Tests for back-to-terminal.js, in mods/alp-chrome (the sidebar's Alp entry) and mods/alp ("Back to
// terminal" in Alp's header): the two copies are the same, they tell when Alp shows in place of the
// terminals, go back with the stack's swap alone, and name the terminal in the tooltip. Run with
// `node --test test/`.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const COPIES = ["../mods/alp-chrome/back-to-terminal.js", "../mods/alp/back-to-terminal.js"];
const modules = await Promise.all(COPIES.map((path) => import(path)));

/** Two spaces: api with a shell and a Claude tab, web with one tab. */
const SPACES = [
  {
    id: "s1",
    tabs: [
      { id: "t1", name: "shell" },
      { id: "t2", name: "claude" },
    ],
  },
  { id: "s2", tabs: [{ id: "t3", name: "web" }] },
];

/** Their panes: two terminals. */
const PANES = [
  { pane: "p1", terminal: "term1", tab: "t1", title: "zsh", name: null },
  { pane: "p2", terminal: "term2", tab: "t2", title: "Claude Code", name: "reviewer" },
];

test("the sidebar's copy and Alp's are the same file", () => {
  const [chrome, alp] = COPIES.map((path) => readFileSync(new URL(path, import.meta.url), "utf8"));
  assert.equal(alp, chrome);
});

for (const [index, mod] of modules.entries()) {
  const { ALP_VIEW, WORK_BODY, WORK_STACK, backTooltip, findNode, goBack, pinnedShown } = mod;
  const where = COPIES[index];

  /**
   * The Alp layout's tree with its work stack showing a child.
   * @param {string} active The stack's shown child.
   * @returns {object} The tree.
   */
  const tree = (active) => ({
    id: "root",
    children: [{ id: "sidebar" }, { id: WORK_STACK, active, children: [{ id: WORK_BODY }, { id: ALP_VIEW }] }],
  });

  test(`${where}: finds a node, and tells when Alp shows in place of the terminals`, () => {
    assert.equal(findNode(tree(WORK_BODY), WORK_STACK).active, WORK_BODY);
    assert.equal(findNode(tree(WORK_BODY), "nope"), null);
    assert.equal(pinnedShown(tree(ALP_VIEW)), true);
    assert.equal(pinnedShown(tree(WORK_BODY)), false);
    assert.equal(pinnedShown({ id: "root", children: [] }), false, "a layout without the work stack");
    assert.equal(pinnedShown(null), false);
  });

  test(`${where}: goes back with the stack's swap alone`, () => {
    const calls = [];
    goBack((name, args) => calls.push([name, args]));
    assert.deepEqual(calls, [["layout.select", { stack: WORK_STACK, child: WORK_BODY }]]);
  });

  test(`${where}: names the focused terminal by its pane's name or title and its tab`, () => {
    const focus = (pane, tab) => ({ space: "s1", tab, pane, terminal: pane ? "x" : null });
    assert.equal(backTooltip(focus("p2", "t2"), PANES, SPACES), "Back to reviewer · claude");
    assert.equal(backTooltip(focus("p1", "t1"), PANES, SPACES), "Back to zsh · shell");
    // A terminal block has no pane: its tab still names it.
    assert.equal(backTooltip(focus(null, "t3"), PANES, SPACES), "Back to web");
    assert.equal(backTooltip(null, PANES, SPACES), "Back to the terminals");
  });
}
