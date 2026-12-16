// terminal-browser (https://github.com/zenbu-labs/terminal-browser), a real browser that runs in a
// terminal pane, opened beside a pane or in a new tab. The same file is in mods/alp-entry (the
// palette's "Alp: open a browser" commands) and mods/alp-pane-agent (the pane header's globe): keep the two
// copies the same (test/browser.test.js checks).
//
// Alp only starts `terminal-browser open` in a new terminal, which works in Herdr. Its own
// `open --split`, `ls` and `action` look for Ghostty's window and fail in Herdr. It isn't
// bundled: when it's missing, a notice says how to install it, and clicking it opens the page.
//
// No import from "herdr" here, so the tests can load it: callers pass { exec, run, notify }.

/** Where people read about terminal-browser and how to install it. */
export const PAGE = "https://github.com/zenbu-labs/terminal-browser";

/** The command that installs it with Homebrew, for the notice. */
export const BREW = "brew install --cask terminal-browser";

/** The `alp-entry` command the notice runs when clicked: open PAGE. */
export const HELP_COMMAND = "alp-entry.browser-help";

/**
 * Finds terminal-browser on PATH, else where Homebrew and its own installer put it. Prints its
 * path, or nothing.
 */
export const FIND = [
  "command -v terminal-browser && exit",
  'for d in /opt/homebrew/bin /usr/local/bin "$HOME/.local/bin"; do',
  '  [ -x "$d/terminal-browser" ] && { printf "%s\\n" "$d/terminal-browser"; exit; }',
  "done",
].join("\n");

/**
 * Whether a pane is on this computer: panes on another machine have a `machine/` prefix. The
 * browser runs where its terminal runs, and Alp only looks for it here.
 * @param {string | null | undefined} pane The pane's id.
 * @returns {boolean}
 */
export const isLocal = (pane) => typeof pane === "string" && !pane.includes("/");

/**
 * terminal-browser's path, looked up on every use, so installing it works without a reload.
 * @param {(command: string, args?: string[]) => Promise<{ code: number, stdout: string }>} exec Herdr's exec.
 * @returns {Promise<string | null>} Its path, or null when it isn't installed.
 */
export async function findBrowser(exec) {
  const result = await exec("sh", ["-c", FIND]).catch(() => null);
  const path = result?.stdout.trim().split("\n")[0];
  return path ? path : null;
}

/**
 * The command that opens the browser.
 * @param {"beside" | "tab"} where Beside a pane (to its right) or in a new tab of the shown space.
 * @param {string} bin terminal-browser's path.
 * @param {string | null} pane The pane to open it beside (where is "beside").
 * @returns {{ name: string, args: Record<string, unknown> }}
 */
export function openCommand(where, bin, pane) {
  const argv = [bin, "open"];
  return where === "tab"
    ? { name: "tab.new", args: { name: "Browser", argv } }
    : { name: "pane.split", args: { direction: "right", pane, argv } };
}

/**
 * The notice for a missing terminal-browser: how to install it, and its page on a click.
 * @returns {{ title: string, body: string, level: "info", timeout: number, action: { name: string } }}
 */
export function missingNotice() {
  return {
    title: "terminal-browser isn't installed",
    body: `It runs a real browser in a pane. Install it with ${BREW}, or click for other ways.`,
    level: "info",
    timeout: 12000,
    action: { name: HELP_COMMAND },
  };
}

/**
 * Opens terminal-browser beside a pane or in a new tab, or says how to install it.
 * @param {{ exec: Function, run: Function, notify: Function }} herdr Herdr's functions.
 * @param {"beside" | "tab"} where Beside the pane, or in a new tab of the shown space.
 * @param {{ pane?: string | null, local: boolean }} target The pane (for "beside"), and whether
 *   the pane or the shown space is on this computer.
 * @returns {Promise<"opened" | "missing" | "remote">} What happened.
 */
export async function openBrowser(herdr, where, { pane = null, local }) {
  if (!local) {
    herdr.notify({
      title: "The browser opens on this computer",
      body: "terminal-browser runs where its terminal runs: open it from a space on this computer.",
      level: "info",
    });
    return "remote";
  }
  const bin = await findBrowser(herdr.exec);
  if (!bin) {
    herdr.notify(missingNotice());
    return "missing";
  }
  const command = openCommand(where, bin, pane);
  herdr.run(command.name, command.args);
  return "opened";
}

/**
 * Opens PAGE in the system's browser.
 * @param {(command: string, args?: string[]) => Promise<unknown>} exec Herdr's exec.
 * @param {string | undefined} platform `window().platform`.
 * @returns {Promise<void>}
 */
export async function openPage(exec, platform) {
  await exec(platform === "linux" ? "xdg-open" : "open", [PAGE]).catch(() => null);
}
