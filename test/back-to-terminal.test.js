// Tests for mods/alp-chrome/back-to-terminal.js: when Alp shows in place of the terminals, which
// terminal the sidebar's Alp entry goes back to, and the commands that show it again. Run with `node --test test/`.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALP_VIEW,
  WORK_BODY,
  WORK_STACK,
  backCommands,
  backTarget,
  findNode,
  noteTerminal,
  pinnedShown,
} from "../mods/alp-chrome/back-to-terminal.js";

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

/** Their panes: two terminals and an Alp tab's mod pane. */
const PANES = [
  { pane: "p1", terminal: "term1", tab: "t1", title: "zsh", name: null },
  { pane: "p2", terminal: "term2", tab: "t2", title: "Claude Code", name: "reviewer" },
  { pane: "p3", terminal: null, mod: "alp", tab: "t3", title: "Alp", name: null },
];

/**
 * The Alp layout's tree with its work stack showing a child.
 * @param {string} active The stack's shown child.
 * @returns {object} The tree.
 */
const tree = (active) => ({
  id: "root",
  children: [{ id: "tabs" }, { id: WORK_STACK, active, children: [{ id: WORK_BODY }, { id: ALP_VIEW }] }],
});

test("finds a layout node by id, and tells when Alp is pinned in place of the terminals", () => {
  assert.equal(findNode(tree(WORK_BODY), WORK_STACK).active, WORK_BODY);
  assert.equal(findNode(tree(WORK_BODY), "nope"), null);
  assert.equal(pinnedShown(tree(ALP_VIEW)), true);
  assert.equal(pinnedShown(tree(WORK_BODY)), false);
  assert.equal(pinnedShown({ id: "root", children: [] }), false, "a layout without the work stack");
  assert.equal(pinnedShown(null), false);
});

test("goes back to the terminal noted, in the tab and space it is in now, named for its tooltip", () => {
  const kept = { space: "s1", tab: "t2", pane: "p2", terminal: "term2" };
  assert.deepEqual(backTarget(kept, PANES, SPACES), {
    space: "s1",
    tab: "t2",
    pane: "p2",
    terminal: "term2",
    label: "reviewer · claude",
  });
  // A pane moved to another tab is followed there; an unnamed one goes by its title.
  const moved = PANES.map((pane) => (pane.pane === "p1" ? { ...pane, tab: "t3" } : pane));
  assert.deepEqual(backTarget({ pane: "p1" }, moved, SPACES), {
    space: "s2",
    tab: "t3",
    pane: "p1",
    terminal: "term1",
    label: "zsh · web",
  });
});

test("has no terminal to go back to when none is noted, its pane is gone, or it is Alp's own", () => {
  assert.equal(backTarget(undefined, PANES, SPACES), null);
  assert.equal(backTarget({ space: "s1" }, PANES, SPACES), null);
  assert.equal(backTarget({ pane: "gone" }, PANES, SPACES), null);
  assert.equal(backTarget({ pane: "p3" }, PANES, SPACES), null, "a mod pane is no terminal");
  assert.equal(backTarget({ pane: "p1" }, PANES, SPACES, "p1"), null, "Alp's own pane");
});

test("shows the terminals again, then the noted terminal's space, tab and pane", () => {
  const target = { space: "s2", tab: "t3", pane: "p1" };
  assert.deepEqual(backCommands(target, { pinned: true, shownSpace: "s1" }), [
    ["layout.select", { stack: WORK_STACK, child: WORK_BODY }],
    ["space.select", { id: "s2" }],
    ["tab.select", { id: "t3" }],
    ["pane.focus", { pane: "p1" }],
  ]);
  // In the space shown, as an Alp tab: no space to switch, no stack to swap.
  assert.deepEqual(backCommands(target, { pinned: false, shownSpace: "s2" }), [
    ["tab.select", { id: "t3" }],
    ["pane.focus", { pane: "p1" }],
  ]);
  // Pinned with no terminal noted: the terminals as they were.
  assert.deepEqual(backCommands(null, { pinned: true }), [["layout.select", { stack: WORK_STACK, child: WORK_BODY }]]);
  assert.deepEqual(backCommands(null, { pinned: false }), []);
});

test("notes a terminal in a pane, and keeps the last one for a mod pane or a terminal block", () => {
  const focus = { space: "s1", tab: "t1", pane: "p1", terminal: "term1", cwd: "/x", agent: null };
  assert.deepEqual(noteTerminal(focus), { space: "s1", tab: "t1", pane: "p1", terminal: "term1" });
  assert.equal(noteTerminal({ space: "s2", tab: "t3", pane: "p3", terminal: null }), null, "an Alp tab");
  assert.equal(noteTerminal({ space: "s1", tab: "t1", pane: null, terminal: "term9" }), null, "a terminal block");
  assert.equal(noteTerminal(null), null);
});
