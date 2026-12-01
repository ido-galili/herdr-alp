// "Back to terminal" in Alp's header, as data: which terminal it goes back to, and the commands
// that show it again. No UI, no Herdr: main.js reads the live state and runs the commands.
//
// The tab bar (alp-tabs) notes the last terminal pane you focused, and shares it under the key
// `alp.backTo`, `{ space, tab, pane, terminal }`, as Alp shows: pinned in place of the terminals
// (its pinned tab, a key, Basecamp's Settings link) or as a tab in a space (the focus on its mod
// pane). So it names the terminal you came from, and a move between terminals redraws no mod.

/** The shared key the tab bar keeps the last terminal you were in under (alp-tabs writes it). */
export const BACK_TO_KEY = "alp.backTo";

/** The Alp layout's stack that shows the terminals or, pinned in their place, Alp. */
export const WORK_STACK = "work-stack";

/** The stack's child that holds the terminals. */
export const WORK_BODY = "work-body";

/** The stack's child that holds Alp pinned in place of the terminals. */
export const ALP_VIEW = "alp-view";

/**
 * A node of a layout tree, by its id.
 * @param {any} node The tree, from Herdr's `layout()`.
 * @param {string} id The node's id.
 * @returns {any | null} The node, or null when the tree has none.
 */
export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

/**
 * Whether Alp shows pinned in place of the terminals: the Alp layout's work stack shows its Alp
 * block.
 * @param {any} tree The shown layout, from Herdr's `layout()`.
 * @returns {boolean}
 */
export const pinnedShown = (tree) => findNode(tree, WORK_STACK)?.active === ALP_VIEW;

/**
 * The terminal "Back to terminal" goes to: the one kept under `alp.backTo` while its pane is still
 * a terminal pane (in the tab and space it is in now), never Alp's own pane.
 * @param {unknown} kept The shared `alp.backTo`: `{ space, tab, pane, terminal }`.
 * @param {Array<{ pane: string, terminal: string | null, tab: string, title?: string,
 *   name?: string | null }>} panes Every pane (Herdr's `panes()`).
 * @param {Array<{ id: string, tabs: Array<{ id: string, name?: string }> }>} spaces Every space
 *   (Herdr's `spaces()`).
 * @param {string | null} [ownPane] Alp's own pane, when it shows as a tab.
 * @returns {{ space: string | null, tab: string, pane: string, terminal: string, label: string } | null}
 *   The terminal, with `label` (its pane's name, else its title, then its tab's name) for the
 *   tooltip; null when none is kept or its pane is gone.
 */
export function backTarget(kept, panes, spaces, ownPane = null) {
  if (!kept || typeof kept !== "object" || typeof kept.pane !== "string") return null;
  const pane = (panes ?? []).find((each) => each?.pane === kept.pane);
  if (!pane?.terminal || pane.pane === ownPane) return null;
  const space = (spaces ?? []).find((each) => (each?.tabs ?? []).some((tab) => tab.id === pane.tab));
  const tab = space?.tabs.find((each) => each.id === pane.tab);
  const named = [pane.name, pane.title].find((text) => typeof text === "string" && text.trim());
  const label = [named?.trim(), tab?.name].filter(Boolean).join(" · ") || "the terminal";
  return { space: space?.id ?? null, tab: pane.tab, pane: pane.pane, terminal: pane.terminal, label };
}

/**
 * The commands that go back: the terminals again in place of a pinned Alp, then the kept
 * terminal's space (when another shows), its tab and its pane focused. With no terminal kept, a
 * pinned Alp still shows the terminals again, as they were.
 * @param {{ space: string | null, tab: string, pane: string } | null} target From `backTarget`.
 * @param {{ pinned: boolean, shownSpace?: string | null }} where `pinned`: Alp shows in place of
 *   the terminals; `shownSpace` the space shown now.
 * @returns {Array<[string, object]>} `[command, args]` pairs for Herdr's `run`, in order; none
 *   when there is nothing to go back to.
 */
export function backCommands(target, { pinned, shownSpace = null }) {
  const commands = pinned ? [["layout.select", { stack: WORK_STACK, child: WORK_BODY }]] : [];
  if (!target) return commands;
  if (target.space && target.space !== shownSpace) commands.push(["space.select", { id: target.space }]);
  commands.push(["tab.select", { id: target.tab }], ["pane.focus", { pane: target.pane }]);
  return commands;
}
