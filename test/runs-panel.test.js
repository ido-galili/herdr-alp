// Tests for mods/alp-runs/panel.js, the Run panel's output block: node --test test/
//
// "herdr" only exists inside Herdr, so a resolve hook answers it with a stub backed by
// `globalThis.fake`. Its `run` refuses what Herdr's does: a layout tree over 15 levels deep.

import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

const HERDR_STUB = ["appHome", "exec", "layout", "notify", "run", "setShared", "shared"]
  .map((name) => `export const ${name} = (...args) => globalThis.fake.${name}(...args);`)
  .join("\n");
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "herdr") {
      return { url: `data:text/javascript,${encodeURIComponent(HERDR_STUB)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { find, moveOutput, selectedAddress, showSession } = await import("../mods/alp-runs/panel.js");
const SHIPPED = readFileSync(new URL("../layouts/alp.json", import.meta.url), "utf8");

/** How many objects and arrays deep a value nests. */
const depth = (value) => (value && typeof value === "object" ? 1 + Math.max(0, ...Object.values(value).map(depth)) : 0);

let state;
beforeEach(() => {
  state = { tree: JSON.parse(SHIPPED), shared: {}, commands: [], toasts: [], sets: 0, refuse: null };
  globalThis.fake = {
    appHome: () => "/home/test/herdr-app",
    layout: () => state.tree,
    shared: (key) => state.shared[key],
    setShared: (key, value) => (state.shared[key] = value),
    notify: (toast) => state.toasts.push(toast),
    run: (name, args) => {
      if (Object.values(args).some((value) => depth(value) > 15))
        throw new Error("a host argument may not nest more than 16 levels deep");
      state.commands.push([name, args]);
    },
    exec: async (command, args) => {
      assert.equal(command, "sh");
      assert.match(args[1], /herdr-app do layout\.set "\$2"$/);
      assert.equal(args[3], "/home/test/herdr-app");
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (state.refuse) return { code: 1, stdout: state.refuse, stderr: "" };
      state.sets++;
      state.tree = JSON.parse(args[4]).layout;
      return { code: 0, stdout: "null", stderr: "" };
    },
  };
});

const output = () => find(state.tree, "run-output")?.content;
const shown = [["layout.show", { id: "bottom-panel" }]];

test("a launch shows the run's terminal in the shipped layout, without a toast", async () => {
  await showSession("t7", "Docs");
  assert.deepEqual(output(), { terminal: "t7" });
  assert.deepEqual(state.commands, shown);
  assert.deepEqual(state.toasts, []);
});

test("nothing else in the layout changes", async () => {
  await showSession("t7", "Docs");
  const expected = JSON.parse(SHIPPED);
  find(expected, "run-output").content = { terminal: "t7" };
  assert.deepEqual(state.tree, expected);
});

test("the output block comes back after Herdr drops it", async () => {
  find(state.tree, "runs-body").children.shift();
  await showSession("t7", "Docs");
  assert.deepEqual(output(), { terminal: "t7" });
  assert.equal(find(state.tree, "runs-body").children[0].id, "run-output");
});

test("a session already shown isn't written again", async () => {
  await showSession("t7", "Docs");
  await showSession("t7", "Docs");
  assert.equal(state.sets, 1);
});

test("quick clicks end on the last one", async () => {
  await Promise.all([showSession("t7", "Docs"), showSession("t8", "Server"), showSession("t9", "Client")]);
  assert.deepEqual(output(), { terminal: "t9" });
  assert.equal(selectedAddress(), "t9");
});

test("a refused change is a toast about the output, and the next one still works", async () => {
  state.refuse = "no such layout";
  await showSession("t7", "Docs");
  assert.deepEqual(state.toasts, [{ title: "Couldn't show Docs's output", body: "no such layout", level: "warning" }]);
  state.refuse = null;
  await showSession("t8", "Server");
  assert.deepEqual(output(), { terminal: "t8" });
});

test("moving the output shows neither the panel nor a toast, even when refused", async () => {
  await moveOutput("t7");
  assert.deepEqual(output(), { terminal: "t7" });
  state.refuse = "no such layout";
  await moveOutput(null);
  assert.deepEqual([state.commands, state.toasts], [[], []]);
});

test("a layout without the runs panel is left alone", async () => {
  state.tree = { id: "root", type: "row", children: [] };
  await showSession("t7", "Docs");
  assert.deepEqual([state.sets, state.commands, state.toasts], [0, [], []]);
});
