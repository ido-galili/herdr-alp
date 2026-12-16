// Adds terminal-browser to Herdr's program table (`programs.json` in Herdr's home), once, so
// Herdr's + menu offers "Browser" beside the agents (an entry with `run` is listed there, marked
// installed or not), and a pane running it is called Browser, with the pane header's globe.
//
// Everything else in the file is kept. If the file isn't valid JSON, Alp leaves it alone and
// tries again on the next start. Once added (or found there), it's never added again, so taking
// the entry out of programs.json keeps it out.
//
// No import from "herdr" here, so the tests can load it.

/** The entry's key: also terminal-browser's process name, which Herdr names panes by. */
export const KEY = "terminal-browser";

/** The entry: icon paths are in Herdr's home, where sync.sh installs the mods. */
export const ENTRY = {
  name: "Browser",
  icon: "mods/alp-pane-agent/globe.svg",
  tint: true,
  run: ["terminal-browser", "open"],
};

/** The localStorage key that remembers it was added. */
export const ADDED = "browser.program";

/**
 * programs.json with the Browser entry added.
 * @param {string | null} text The file's text, or null when there's no file.
 * @returns {{ text: string } | { done: true } | { invalid: true }} The new text to write; done when
 *   the entry is already there; invalid when the file isn't a JSON object with an object
 *   `programs` (or none).
 */
export function withBrowser(text) {
  let data = {};
  if (text !== null && text.trim() !== "") {
    try {
      data = JSON.parse(text);
    } catch {
      return { invalid: true };
    }
  }
  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  if (!isObject(data) || (data.programs !== undefined && !isObject(data.programs))) return { invalid: true };
  if (data.programs && KEY in data.programs) return { done: true };
  const next = { ...data, programs: { ...data.programs, [KEY]: ENTRY } };
  return { text: `${JSON.stringify(next, null, 2)}\n` };
}

/**
 * Adds the Browser entry to programs.json, once.
 * @param {{ readTextFile: Function, writeTextFile: Function, storage: { getItem: Function, setItem: Function } }} io
 * @param {string} path programs.json's path.
 * @returns {Promise<"added" | "done" | "invalid" | "skipped">} What happened.
 */
export async function addBrowserProgram(io, path) {
  if (io.storage.getItem(ADDED)) return "skipped";
  const text = await io.readTextFile(path);
  const result = withBrowser(text);
  if ("invalid" in result) return "invalid";
  if ("text" in result) await io.writeTextFile(path, result.text, text);
  io.storage.setItem(ADDED, "1");
  return "text" in result ? "added" : "done";
}
