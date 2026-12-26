// The bottom panel's output block. It shows the selected session's terminal, or the `empty` part
// when none is selected. Herdr drops a terminal block whose terminal ends, so the block is
// written back whenever it goes missing.

import { appHome, exec, layout, notify, run, setShared, shared } from "herdr";

export const PANEL_ID = "bottom-panel";
const BODY_ID = "runs-body";
const OUTPUT_ID = "run-output";
const SELECTED_KEY = "alp.runs.selected";
const SELECTED_AT_KEY = "alp.runs.selectedAt";
const BASECAMP_ID = "panel";
const BASECAMP_STACK = "panel-body";
export const RUN_TAB = "basecamp-run";

/**
 * Finds a node in the layout tree by id.
 * @param {object} node The tree.
 * @param {string} id The node's id.
 * @returns {object | null}
 */
export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

/** The selected session's terminal address, if any. */
export const selectedAddress = () => shared(SELECTED_KEY) ?? null;

/** When the current selection was made, in ms. */
export const selectedAt = () => shared(SELECTED_AT_KEY) ?? 0;

/** What the output block shows for a selection. */
const contentFor = (address) => (address ? { terminal: address } : { mod: "alp-runs", props: { part: "empty" } });

/** True when the output block already shows the selection. */
export function outputShows(address) {
  const output = find(layout(), OUTPUT_ID);
  return Boolean(output) && JSON.stringify(output.content) === JSON.stringify(contentFor(address));
}

// Herdr installs its CLI in ~/.local/bin, which a window opened from the Dock may not have on PATH.
const SET_LAYOUT = 'PATH="$PATH:$HOME/.local/bin" HERDR_APP_HOME="$1" exec herdr-app do layout.set "$2"';

/**
 * Replaces the shown layout's tree through Herdr's own CLI. `run("layout.set")` refuses a tree more
 * than 15 levels deep and Alp's is 19; the CLI runs the same command without that limit.
 * @param {object} tree The whole layout.
 * @returns {Promise<void>} Rejects with Herdr's reason when it refuses the tree.
 */
async function setLayout(tree) {
  const result = await exec("sh", ["-c", SET_LAYOUT, "sh", appHome(), JSON.stringify({ layout: tree })]);
  if (result.code !== 0) throw new Error((result.stderr || result.stdout).trim() || "layout.set failed");
}

/**
 * Points the output block at the selected session, writing the block back if Herdr dropped it.
 * @returns {Promise<boolean>} False when the shown layout has no runs panel.
 */
async function writeOutput() {
  const address = selectedAddress();
  if (outputShows(address)) return true;
  const tree = JSON.parse(JSON.stringify(layout()));
  const body = find(tree, BODY_ID);
  if (!body) return false;
  const output = find(tree, OUTPUT_ID);
  if (output) output.content = contentFor(address);
  else body.children.unshift({ id: OUTPUT_ID, type: "block", content: contentFor(address) });
  await setLayout(tree);
  return true;
}

let writing = Promise.resolve();

/**
 * Selects a session and points the output block at its terminal. Null selects nothing. Writes go
 * one at a time, each for the selection as it is by then, so quick clicks end on the last one.
 * @param {string | null} address The session's terminal address.
 * @param {{ reveal?: boolean }} options `reveal`: also show the bottom panel (default true).
 * @returns {Promise<void>} Rejects when Herdr refuses the change; the selection stays.
 */
async function selectSession(address, { reveal = true } = {}) {
  if (selectedAddress() !== address) {
    setShared(SELECTED_KEY, address);
    setShared(SELECTED_AT_KEY, Date.now());
  }
  const written = writing.then(writeOutput);
  writing = written.catch(() => {});
  if ((await written) && reveal) run("layout.show", { id: PANEL_ID });
}

/**
 * Shows a session in the bottom panel, for a launch or a click: a failure is a toast about the
 * output, since the run itself is fine.
 * @param {string} address The session's terminal address.
 * @param {string} name The run's name.
 * @returns {Promise<void>} Never rejects.
 */
export async function showSession(address, name) {
  try {
    await selectSession(address);
  } catch (error) {
    notify({ title: `Couldn't show ${name}'s output`, body: String(error?.message ?? error), level: "warning" });
  }
}

/**
 * Moves the output block to another session, or to none, without showing the panel: upkeep the
 * person didn't ask for, so a failure is only logged.
 * @param {string | null} address The session's terminal address.
 * @returns {Promise<void>} Never rejects.
 */
export async function moveOutput(address) {
  try {
    await selectSession(address, { reveal: false });
  } catch (error) {
    console.log(`alp-runs: the output panel didn't change: ${error?.message ?? error}`);
  }
}

/** Shows Basecamp on its Run tab. */
export function openRunTab() {
  run("layout.select", { stack: BASECAMP_STACK, child: RUN_TAB });
  run("layout.show", { id: BASECAMP_ID });
}
