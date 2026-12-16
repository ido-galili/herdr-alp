// Tests for mods/alp-entry/programs.js: it adds terminal-browser to Herdr's programs.json once,
// keeps the rest of the file, leaves a file it can't read alone, and never adds it back after
// it was taken out. Run with `node --test test/*.test.js`.

import assert from "node:assert/strict";
import { test } from "node:test";
import { ADDED, ENTRY, KEY, addBrowserProgram, withBrowser } from "../mods/alp-entry/programs.js";

/** A programs.json in memory, with writeTextFile's stale-snapshot check, and a localStorage. */
function fakeIO(initial) {
  const state = { file: initial, writes: 0, stored: new Map() };
  return {
    state,
    readTextFile: async () => state.file,
    writeTextFile: async (_path, text, expected) => {
      if (expected !== state.file) throw new Error("stale snapshot");
      state.file = text;
      state.writes += 1;
      return null;
    },
    storage: {
      getItem: (key) => state.stored.get(key) ?? null,
      setItem: (key, value) => state.stored.set(key, value),
    },
  };
}

test("with no file, writes one holding only the Browser entry", () => {
  const result = withBrowser(null);
  assert.deepEqual(JSON.parse(result.text), { programs: { [KEY]: ENTRY } });
});

test("keeps the person's own programs and other keys", () => {
  const mine = { programs: { lazygit: { name: "Git" } }, shells: ["xonsh"] };
  const result = withBrowser(JSON.stringify(mine));
  assert.deepEqual(JSON.parse(result.text), {
    programs: { lazygit: { name: "Git" }, [KEY]: ENTRY },
    shells: ["xonsh"],
  });
});

test("leaves an entry the person already has as it is", () => {
  const mine = { programs: { [KEY]: { name: "My browser" } } };
  assert.deepEqual(withBrowser(JSON.stringify(mine)), { done: true });
});

test("leaves a file it can't read alone", () => {
  assert.deepEqual(withBrowser("{ not json"), { invalid: true });
  assert.deepEqual(withBrowser("[]"), { invalid: true });
  assert.deepEqual(withBrowser('{"programs": []}'), { invalid: true });
});

test("the entry starts terminal-browser from Herdr's + menu, named Browser", () => {
  assert.equal(ENTRY.name, "Browser");
  assert.deepEqual(ENTRY.run, ["terminal-browser", "open"]);
});

test("adds it once, then never again, even after it's taken out", async () => {
  const io = fakeIO('{"programs":{"lazygit":{"name":"Git"}}}');
  assert.equal(await addBrowserProgram(io, "programs.json"), "added");
  assert.ok(KEY in JSON.parse(io.state.file).programs);
  assert.equal(io.state.stored.get(ADDED), "1");
  io.state.file = '{"programs":{"lazygit":{"name":"Git"}}}';
  assert.equal(await addBrowserProgram(io, "programs.json"), "skipped");
  assert.equal(KEY in JSON.parse(io.state.file).programs, false);
  assert.equal(io.state.writes, 1);
});

test("a file it can't read is tried again next time", async () => {
  const io = fakeIO("{ not json");
  assert.equal(await addBrowserProgram(io, "programs.json"), "invalid");
  assert.equal(io.state.stored.get(ADDED), undefined);
  io.state.file = "{}";
  assert.equal(await addBrowserProgram(io, "programs.json"), "added");
});

test("a file that changed between read and write is left for the next start", async () => {
  const io = fakeIO("{}");
  io.readTextFile = async () => {
    const seen = io.state.file;
    io.state.file = '{"programs":{"vim":{}}}';
    return seen;
  };
  await assert.rejects(addBrowserProgram(io, "programs.json"), /stale/);
  assert.equal(io.state.stored.get(ADDED), undefined);
  assert.equal(io.state.file, '{"programs":{"vim":{}}}');
});
