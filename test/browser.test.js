// Tests for browser.js, in mods/alp-entry (the palette's browser commands) and mods/alp-pane-agent
// (the pane header's globe): the two copies are the same, they find terminal-browser, open it
// beside a pane or in a tab with the path they found, and say how to install it when it's
// missing. Run with `node --test test/`.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const COPIES = ["../mods/alp-entry/browser.js", "../mods/alp-pane-agent/browser.js"];
const browser = await import(COPIES[0]);
const run = promisify(execFile);

/** Herdr's exec, running the real shell with a given PATH and HOME. */
const shell = (env) => async (command, args) => {
  const { stdout } = await run(command, args, { env });
  return { code: 0, stdout, stderr: "" };
};

/** A folder holding an executable terminal-browser, and its path. */
function fakeInstall(dir) {
  mkdirSync(dir, { recursive: true });
  const bin = join(dir, "terminal-browser");
  writeFileSync(bin, "#!/bin/sh\n");
  chmodSync(bin, 0o755);
  return bin;
}

/** Records what openBrowser asks of Herdr. */
function herdr(found) {
  const calls = { run: [], notify: [] };
  return {
    calls,
    exec: async () => ({ code: found ? 0 : 1, stdout: found ? `${found}\n` : "", stderr: "" }),
    run: (name, args) => calls.run.push({ name, args }),
    notify: (n) => calls.notify.push(n),
  };
}

test("the two copies of browser.js are the same", () => {
  const [a, b] = COPIES.map((path) => readFileSync(new URL(path, import.meta.url), "utf8"));
  assert.equal(a, b);
});

test("finds terminal-browser on PATH", async () => {
  const root = mkdtempSync(join(tmpdir(), "alp-browser-"));
  const bin = fakeInstall(join(root, "bin"));
  const found = await browser.findBrowser(shell({ PATH: `${join(root, "bin")}:/usr/bin:/bin`, HOME: root }));
  assert.equal(found, bin);
});

test("finds terminal-browser in ~/.local/bin when PATH misses it", async () => {
  const root = mkdtempSync(join(tmpdir(), "alp-browser-"));
  const bin = fakeInstall(join(root, ".local", "bin"));
  const found = await browser.findBrowser(shell({ PATH: "/usr/bin:/bin", HOME: root }));
  // Homebrew's folders come first: on a machine that has it there, that one wins.
  const brew = ["/opt/homebrew/bin/terminal-browser", "/usr/local/bin/terminal-browser"];
  assert.ok(found === bin || brew.includes(found), found);
});

test("finds nothing when exec fails or prints nothing", async () => {
  assert.equal(await browser.findBrowser(async () => ({ code: 1, stdout: "" })), null);
  assert.equal(
    await browser.findBrowser(async () => {
      throw new Error("no sh");
    }),
    null,
  );
});

test("a pane is local unless its id has a machine prefix", () => {
  assert.equal(browser.isLocal("p93bb"), true);
  assert.equal(browser.isLocal("vps/p12"), false);
  assert.equal(browser.isLocal(null), false);
});

test("opens it to the right of the pane, with the path it found", async () => {
  const h = herdr("/opt/homebrew/bin/terminal-browser");
  assert.equal(await browser.openBrowser(h, "beside", { pane: "p1", local: true }), "opened");
  assert.deepEqual(h.calls.run, [
    {
      name: "pane.split",
      args: { direction: "right", pane: "p1", argv: ["/opt/homebrew/bin/terminal-browser", "open"] },
    },
  ]);
  assert.deepEqual(h.calls.notify, []);
});

test("opens it in a new tab named Browser", async () => {
  const h = herdr("/usr/local/bin/terminal-browser");
  assert.equal(await browser.openBrowser(h, "tab", { local: true }), "opened");
  assert.deepEqual(h.calls.run, [
    { name: "tab.new", args: { name: "Browser", argv: ["/usr/local/bin/terminal-browser", "open"] } },
  ]);
});

test("when it's missing, says how to install it and opens nothing", async () => {
  const h = herdr(null);
  assert.equal(await browser.openBrowser(h, "beside", { pane: "p1", local: true }), "missing");
  assert.deepEqual(h.calls.run, []);
  assert.equal(h.calls.notify.length, 1);
  const notice = h.calls.notify[0];
  assert.match(notice.body, /brew install --cask terminal-browser/);
  assert.deepEqual(notice.action, { name: "alp-entry.browser-help" });
});

test("on another machine it opens nothing and doesn't look for it", async () => {
  const h = herdr("/opt/homebrew/bin/terminal-browser");
  let looked = false;
  h.exec = async () => {
    looked = true;
    return { code: 0, stdout: "", stderr: "" };
  };
  assert.equal(await browser.openBrowser(h, "beside", { pane: "vps/p1", local: false }), "remote");
  assert.equal(looked, false);
  assert.deepEqual(h.calls.run, []);
  assert.equal(h.calls.notify.length, 1);
});

test("the notice's click opens the GitHub page", async () => {
  const opened = [];
  const exec = async (command, args) => opened.push([command, ...args]);
  await browser.openPage(exec, "macos");
  await browser.openPage(exec, "linux");
  assert.deepEqual(opened, [
    ["open", "https://github.com/zenbu-labs/terminal-browser"],
    ["xdg-open", "https://github.com/zenbu-labs/terminal-browser"],
  ]);
});
