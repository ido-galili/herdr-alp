// Going back from Alp to the terminals, as data: whether Alp shows in place of the terminals, the
// command that shows them again, and the words that name the terminal you go back to. No UI, no
// Herdr: the caller reads the live state and runs the command.
//
// Showing Alp in place of the terminals only swaps the Alp layout's `work-stack` to `alp-view`:
// Herdr's focus stays on the terminal you were in (Alp's block takes no pane focus), and picking a
// space, a tab or an agent while Alp shows swaps back first. So going back is the swap alone, and
// Herdr's own focus brings back the terminal you came from.
//
// Two copies, kept the same (test/back-to-terminal.test.js checks): mods/alp-chrome (the
// sidebar's Alp entry) and mods/alp ("Back to terminal" in Alp's header). A mod can't import another's files.

/** The Alp layout's stack that shows the terminals or, in their place, Alp. */
export const WORK_STACK = "work-stack";

/** The stack's child that holds the terminals and their tab bar. */
export const WORK_BODY = "work-body";

/** The stack's child that holds Alp in place of the terminals. */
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
 * Whether Alp shows in place of the terminals: the Alp layout's work stack shows its Alp block.
 * @param {any} tree The shown layout, from Herdr's `layout()`.
 * @returns {boolean}
 */
export const pinnedShown = (tree) => findNode(tree, WORK_STACK)?.active === ALP_VIEW;

/** The `run` arguments that show the terminals again in place of Alp. */
export const BACK = Object.freeze(["layout.select", Object.freeze({ stack: WORK_STACK, child: WORK_BODY })]);

/**
 * Goes back to the terminals: the stack swaps back, and the terminal that kept Herdr's focus shows.
 * @param {(name: string, args: object) => unknown} run Herdr's `run`.
 * @returns {void}
 */
export function goBack(run) {
  run(BACK[0], { ...BACK[1] });
}

/**
 * The tooltip of what goes back: "Back to <pane> · <tab>", naming the terminal that has Herdr's
 * focus by its pane's name (else its title) and its tab's name.
 * @param {{ pane: string | null, tab: string } | null} focus Herdr's `focused()`.
 * @param {Array<{ pane: string, tab: string, title?: string, name?: string | null }>} panes Every
 *   pane (Herdr's `panes()`).
 * @param {Array<{ tabs: Array<{ id: string, name?: string }> }>} spaces Every space (Herdr's `spaces()`).
 * @returns {string} The tooltip; "Back to the terminals" when the focus names no pane.
 */
export function backTooltip(focus, panes, spaces) {
  const pane = focus?.pane ? (panes ?? []).find((each) => each?.pane === focus.pane) : null;
  const tabId = pane?.tab ?? focus?.tab;
  const tab = (spaces ?? []).flatMap((space) => space?.tabs ?? []).find((each) => each.id === tabId);
  const named = [pane?.name, pane?.title].find((text) => typeof text === "string" && text.trim());
  const words = [named?.trim(), tab?.name].filter(Boolean).join(" · ");
  return `Back to ${words || "the terminals"}`;
}
