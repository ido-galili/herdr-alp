// Tests for mods/alp/sources.js: resolving each widget's source, one fetch per equal source, the
// D6 fetch order, and the loader's concurrency and failures. Run with `node --test test/`.
//
// sources.js loads here as it is: data.js and the demo data (which import Herdr's globals) are
// imported only when a fetch runs. The last tests stub the `herdr` module to run those fetches.

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import {
  collectSpecs,
  fetchNextFirst,
  fetchOrder,
  fillTokens,
  knownFromModel,
  loadOne,
  loadSpecs,
  nextDue,
  nextFromResults,
  resolveSource,
  sourceKey,
  waitsForNext,
} from "../mods/alp/sources.js";
import { DEFAULT_QUERIES } from "../mods/alp/defaults.js";
import { reReviewOf } from "../mods/alp/re-review.js";
import { saveFilter } from "../mods/alp/filters.js";
import { defaultLayout } from "../mods/alp/widget-schema.js";

/**
 * A workspace with every key the loader reads, as normalizeWorkspace() leaves it.
 * @param {object} fields What differs.
 * @returns {object} The workspace.
 */
function workspace(fields) {
  return {
    name: "Workspace",
    repo: null,
    board: null,
    statuses: ["Todo", "In Progress", "Done"],
    priorityField: "Priority",
    ...fields,
  };
}

const CORE = workspace({ name: "Herdr core", repo: "acme/core" });
const WEB = workspace({
  name: "Website",
  repo: "acme/web",
  board: { owner: "acme", number: 4, statusField: "Status", iterationField: "Iteration" },
});
const BOARD_ONLY = workspace({
  name: "Alphorn",
  board: { owner: "acme", number: 7, statusField: "Status", iterationField: "Iteration" },
});

/**
 * Settings with these three workspaces.
 * @param {object} [account] Account keys that differ.
 * @returns {object} The settings.
 */
function settings(account = {}) {
  return {
    account: { repos: "all", exclude: [], archived: false, folders: {}, ...account },
    workspaces: [CORE, WEB, BOARD_ONLY],
  };
}

/**
 * A widget with a search source.
 * @param {string} type The widget type.
 * @param {string} query The search.
 * @param {object} [where] The source's Where, when given.
 * @returns {object} The widget.
 */
const searchWidget = (type, query, where) => ({ id: "w", type, source: { kind: "search", query, where } });

describe("fillTokens", () => {
  it("fills {workspace} with the repository terms, or drops it", () => {
    assert.equal(fillTokens("{workspace} is:open", { repos: ["repo:a/b"] }).text, "repo:a/b is:open");
    assert.equal(
      fillTokens("{workspace} is:open", { repos: ["repo:a/b", "repo:c/d"] }).text,
      "repo:a/b repo:c/d is:open",
    );
    assert.equal(fillTokens("{workspace}  is:open", { repos: null }).text, "is:open");
  });

  it("fills {milestone} and milestone:@next with the next title, quoting one with a space", () => {
    assert.equal(fillTokens("milestone:{milestone}", { next: "v2.4" }).text, "milestone:v2.4");
    assert.equal(fillTokens('milestone:"{milestone}"', { next: "v2 beta" }).text, 'milestone:"v2 beta"');
    assert.equal(fillTokens("milestone:@next,v3 is:open", { next: "v2.4" }).text, "milestone:v2.4,v3 is:open");
  });

  it("drops a milestone term when there is no next milestone, and keeps it when it isn't known", () => {
    assert.equal(fillTokens("is:open milestone:{milestone}", { next: null }).text, "is:open");
    assert.equal(fillTokens("milestone:@next,v3", { next: null }).text, "milestone:v3");
    const pending = fillTokens("milestone:{milestone}", {});
    assert.equal(pending.text, "milestone:{milestone}");
    assert.equal(pending.needsNext, true);
  });

  it("keeps @me as written", () => {
    assert.equal(fillTokens("is:pr author:@me", { repos: null }).text, "is:pr author:@me");
  });
});

describe("resolveSource", () => {
  it("narrows a search to the shown workspace by default, and fills {workspace} in place", () => {
    const config = settings();
    assert.deepEqual(resolveSource(searchWidget("count", "is:issue label:triage"), CORE, config), {
      kind: "search",
      as: "count",
      query: "repo:acme/core is:issue label:triage",
      scope: null,
    });
    const inPlace = resolveSource(searchWidget("prList", "is:pr {workspace} sort:updated-desc"), "Herdr core", config);
    assert.equal(inPlace.query, "is:pr repo:acme/core sort:updated-desc");
    assert.equal(inPlace.as, "prs");
  });

  it("keeps every repository on All repos, and drops {workspace} there", () => {
    const config = settings();
    const spec = resolveSource(searchWidget("prList", "{workspace} is:pr review-requested:@me"), "*", config);
    assert.deepEqual(spec, { kind: "search", as: "prs", query: "is:pr review-requested:@me", scope: null });
  });

  it("applies Where: all on a workspace keeps every repository, a named workspace pins it", () => {
    const config = settings();
    assert.equal(resolveSource(searchWidget("issueList", "assignee:@me", "all"), CORE, config).query, "assignee:@me");
    const pinned = resolveSource(searchWidget("issueList", "assignee:@me", { workspace: "Website" }), "*", config);
    assert.equal(pinned.query, "repo:acme/web assignee:@me");
  });

  it("keeps the picked repositories, less the excluded ones, on every repo in scope", () => {
    const config = settings({ repos: ["acme/web", "acme/core", "acme/old"], exclude: ["acme/old"] });
    assert.deepEqual(resolveSource(searchWidget("count", "is:pr author:@me"), "*", config).scope, [
      "acme/core",
      "acme/web",
    ]);
    // A workspace's search is narrowed by its repository already.
    assert.equal(resolveSource(searchWidget("count", "is:pr author:@me"), CORE, config).scope, null);
  });

  it("reports a missing workspace instead of throwing", () => {
    const config = settings();
    assert.equal(resolveSource(searchWidget("count", "is:open", "workspace"), "*", config).missing, "workspace");
    assert.equal(
      resolveSource(searchWidget("count", "is:open", { workspace: "Gone" }), CORE, config).missing,
      "workspace",
    );
    assert.equal(
      resolveSource({ type: "action", source: { kind: "workflow", workflow: "n.yml" } }, "*", config).missing,
      "workspace",
    );
    assert.equal(resolveSource({ type: "milestone", source: { kind: "milestone" } }, "*", config).missing, "workspace");
    assert.equal(resolveSource(searchWidget("count", "milestone:{milestone}"), "*", config).missing, "workspace");
    assert.match(resolveSource(searchWidget("count", "is:open", "workspace"), "*", config).message, /Pick a workspace/);
  });

  it("reports a missing source, repository or board", () => {
    const config = settings();
    assert.equal(resolveSource({ type: "count" }, CORE, config).missing, "source");
    assert.equal(resolveSource(searchWidget("count", "  "), CORE, config).missing, "source");
    assert.equal(resolveSource({ type: "count", source: { kind: "nope" } }, CORE, config).missing, "source");
    assert.equal(resolveSource(searchWidget("count", "is:open"), BOARD_ONLY, config).missing, "repo");
    assert.equal(
      resolveSource({ type: "issueList", source: { kind: "board", filter: "" } }, CORE, config).missing,
      "board",
    );
    assert.equal(
      resolveSource({ type: "milestone", source: { kind: "milestone" } }, BOARD_ONLY, config).missing,
      "repo",
    );
  });

  it("narrows a board-only workspace's search to its board's repositories once they are known", () => {
    const config = settings();
    const known = { repos: { Alphorn: ["acme/app", "acme/api"] } };
    assert.equal(
      resolveSource(searchWidget("count", "is:open"), BOARD_ONLY, config, known).query,
      "repo:acme/app repo:acme/api is:open",
    );
  });

  it("fills {milestone} from what is known, else leaves the repository to look it up in", () => {
    const config = settings();
    const widget = searchWidget("count", "is:issue milestone:{milestone}");
    assert.equal(
      resolveSource(widget, CORE, config, { next: { "Herdr core": "0.2" } }).query,
      "repo:acme/core is:issue milestone:0.2",
    );
    assert.equal(
      resolveSource(widget, CORE, config, { next: { "Herdr core": null } }).query,
      "repo:acme/core is:issue",
    );
    const pending = resolveSource(widget, CORE, config);
    assert.equal(pending.query, "repo:acme/core is:issue milestone:{milestone}");
    assert.equal(pending.repo, "acme/core");
  });

  it("resolves the other kinds", () => {
    const config = settings();
    assert.deepEqual(
      resolveSource(
        { type: "action", source: { kind: "workflow", workflow: "nightly.yml", checks: ["Build"] } },
        CORE,
        config,
      ),
      {
        kind: "workflow",
        repo: "acme/core",
        workflow: "nightly.yml",
        branch: "main",
        events: ["schedule"],
        checks: [{ name: "Build", job: "Build" }],
      },
    );
    assert.deepEqual(
      resolveSource({ type: "issueList", source: { kind: "board", filter: "milestone:@next" } }, WEB, config, {
        next: { Website: "v2.4" },
      }),
      {
        kind: "board",
        workspace: "Website",
        filter: "milestone:v2.4",
      },
    );
    assert.deepEqual(resolveSource({ type: "milestone", source: { kind: "milestone", pick: "" } }, CORE, config), {
      kind: "milestone",
      workspace: "Herdr core",
      none: true,
    });
    assert.deepEqual(resolveSource({ type: "repoList", source: { kind: "repos" } }, "*", config), { kind: "repos" });
    assert.deepEqual(resolveSource({ type: "action", source: { kind: "branches" } }, "*", config), { kind: "repos" });
    assert.deepEqual(resolveSource({ type: "today", source: { kind: "focus" } }, CORE, config), { kind: "focus" });
  });

  it("passes nightly checks through as the settings hold them, and reads no pick as Next", () => {
    const config = settings();
    const checks = [
      { name: "Deploy", exceptJobs: ["E2E"] },
      { name: "Unit tests", job: "Build", step: "Unit Tests" },
    ];
    const spec = resolveSource(
      { type: "action", source: { kind: "workflow", workflow: "n.yml", checks } },
      CORE,
      config,
    );
    assert.deepEqual(spec.checks, checks);
    assert.deepEqual(resolveSource({ type: "milestone", source: { kind: "milestone" } }, CORE, config), {
      kind: "milestone",
      workspace: "Herdr core",
      none: false,
    });
  });

  it("asks an Action process's last runs for its strip from 2 rows high, in its spec and key", () => {
    const config = settings();
    const action = (w, h, show) => ({ type: "action", w, h, show, source: { kind: "workflow", workflow: "n.yml" } });
    assert.equal(resolveSource(action(1, 1), CORE, config).runs, undefined);
    assert.equal(resolveSource(action(2, 1), CORE, config).runs, undefined);
    assert.equal(resolveSource(action(2, 2), CORE, config).runs, 10);
    assert.equal(resolveSource(action(1, 2), CORE, config).runs, 10);
    assert.equal(resolveSource(action(2, 6), CORE, config).runs, 10);
    assert.equal(resolveSource(action(2, 2, { runs: 5 }), CORE, config).runs, 5);
    assert.equal(resolveSource(action(2, 2, { runs: 0 }), CORE, config).runs, undefined);
    const keys = [action(1, 1), action(2, 1), action(2, 2)].map((widget) =>
      sourceKey(resolveSource(widget, CORE, config)),
    );
    assert.equal(keys[0], keys[1]);
    assert.notEqual(keys[1], keys[2]);
  });

  it("reads a statistics widget's breakdown from its Show options", () => {
    const config = settings();
    const widget = (show) => ({ ...searchWidget("statistics", "is:issue type:Bug"), show });
    // Open bugs, as widget-schema.js's preset writes it.
    const openBugs = { by: { kind: "field", field: "Priority" }, values: ["P0", "P1", "P2"] };
    assert.deepEqual(resolveSource(widget(openBugs), CORE, config).by, {
      by: "field",
      field: "Priority",
      values: ["P0", "P1", "P2"],
    });
    // No values: the values the issues hold, the priority field's too.
    assert.equal(resolveSource(widget({ by: { kind: "field", field: "Priority" } }), CORE, config).by.values, null);
    assert.equal(resolveSource(widget({ by: { kind: "field", field: "Size" } }), CORE, config).by.values, null);
    assert.deepEqual(resolveSource(widget({ by: { kind: "reviewDecision" } }), CORE, config).by, { by: "review" });
    assert.deepEqual(resolveSource(widget({ by: { kind: "labelPrefix", prefix: "area:" } }), CORE, config).by, {
      by: "label",
      prefix: "area:",
    });
    assert.deepEqual(resolveSource(widget({ by: null }), CORE, config).by, { by: "none" });
    assert.deepEqual(resolveSource(widget(undefined), CORE, config).by, { by: "none" });
  });
});

describe("sourceKey and collectSpecs", () => {
  it("gives equal searches one key, however they are spaced or their keys ordered", () => {
    const config = settings();
    const a = resolveSource(searchWidget("prList", "is:pr  author:@me"), "*", config);
    const b = resolveSource(searchWidget("prList", "is:pr author:@me "), "*", config);
    assert.equal(sourceKey(a), sourceKey(b));
    assert.equal(sourceKey({ kind: "x", b: 1, a: 2 }), sourceKey({ a: 2, kind: "x", b: 1 }));
    assert.equal(sourceKey({ missing: "source" }), null);
  });

  it("keeps a count and a list of the same search apart, and Where apart", () => {
    const config = settings();
    const count = sourceKey(resolveSource(searchWidget("count", "is:pr author:@me"), "*", config));
    const list = sourceKey(resolveSource(searchWidget("prList", "is:pr author:@me"), "*", config));
    const narrowed = sourceKey(resolveSource(searchWidget("prList", "is:pr author:@me"), CORE, config));
    assert.equal(new Set([count, list, narrowed]).size, 3);
  });

  it("asks a 1-row Count card half the row wide (60 of 120) for its first two rows, in its Show's order", () => {
    const config = settings();
    const card = (w, show) => ({ ...searchWidget("count", "is:issue label:triage"), w, h: 1, show });
    const small = resolveSource(card(30), CORE, config);
    assert.equal(small.rows, undefined);
    assert.equal(resolveSource(card(50), CORE, config).rows, undefined, "under half the row");
    assert.deepEqual(resolveSource(card(60), CORE, config).rows, { first: 2, order: "oldest" });
    assert.deepEqual(resolveSource(card(60, { wide: "newest" }), CORE, config).rows, { first: 2, order: "newest" });
    assert.equal(resolveSource(card(60, { wide: "none" }), CORE, config).rows, undefined);
    const keys = [card(30), card(60), card(60, { wide: "newest" }), card(60, { wide: "none" })].map((widget) =>
      sourceKey(resolveSource(widget, CORE, config)),
    );
    assert.equal(new Set(keys).size, 3);
    assert.equal(keys[0], keys[3]);
  });

  it("asks a taller Count card for as many rows as fit under its number, at any width", () => {
    const config = settings();
    const card = (w, h, show) => ({ ...searchWidget("count", "is:issue label:triage"), w, h, show });
    const rows = (widget) => resolveSource(widget, CORE, config).rows;
    assert.deepEqual(rows(card(1, 2)), { first: 4, order: "oldest" });
    assert.deepEqual(rows(card(2, 2)), { first: 4, order: "oldest" });
    assert.deepEqual(rows(card(2, 3, { wide: "newest" })), { first: 8, order: "newest" });
    assert.deepEqual(rows(card(1, 6)), { first: 20, order: "oldest" });
    assert.equal(rows(card(2, 4, { wide: "none" })), undefined);
  });

  it("keeps a 1×1 Count card's spec and key as they were: the count alone", () => {
    const config = settings();
    const spec = resolveSource({ ...searchWidget("count", "is:issue label:triage"), w: 1, h: 1 }, CORE, config);
    assert.equal(spec.rows, undefined);
    assert.deepEqual(Object.keys(spec).sort(), ["as", "kind", "query", "scope"]);
    const none = { ...searchWidget("count", "is:issue label:triage"), w: 1, h: 1, show: { wide: "none" } };
    assert.equal(sourceKey(resolveSource(none, CORE, config)), sourceKey(spec));
  });

  it("collects each distinct source once, leaving out what can't be fetched", () => {
    const config = settings();
    const widgets = [
      searchWidget("prList", "is:pr review-requested:@me"),
      searchWidget("prList", "is:pr review-requested:@me"),
      { type: "repoList", source: { kind: "repos" } },
      { type: "action", source: { kind: "branches" } },
      { type: "count" },
      searchWidget("count", "is:open", "workspace"),
    ];
    const specs = collectSpecs(widgets, "*", config);
    assert.equal(specs.size, 2);
    assert.deepEqual(
      [...specs.values()].map((spec) => spec.kind),
      ["search", "repos"],
    );
  });
});

describe("a widget on a saved filter", () => {
  /** One of your filters, kept to the shown workspace. */
  const ESCALATIONS = {
    id: "f3k9",
    name: "Escalations",
    returns: "issues",
    query: "is:issue is:open label:customer-escalation",
    where: "workspace",
  };
  /** A widget of a type on a filter. */
  const onFilter = (type, filter) => ({ id: "f", type, source: { filter } });

  it("resolves to the spec its search would, so equal searches share one key and one fetch", () => {
    const config = { ...settings(), filters: [ESCALATIONS] };
    for (const scope of ["*", CORE]) {
      const where = scope === "*" ? "all" : "workspace";
      const filtered = resolveSource(onFilter("prList", "reviews"), scope, config);
      const inline = resolveSource(searchWidget("prList", DEFAULT_QUERIES.review, where), scope, config);
      assert.deepEqual(filtered, inline);
      assert.equal(sourceKey(filtered), sourceKey(inline));
    }
    // A Count card on Alp's filter and one with the same search of its own, on one layout: one fetch.
    const specs = collectSpecs(
      [
        onFilter("count", "triage"),
        searchWidget("count", "is:issue is:open label:triage", "workspace"),
        onFilter("count", "f3k9"),
        searchWidget("count", "is:issue is:open label:customer-escalation"),
      ],
      CORE,
      config,
    );
    assert.equal(specs.size, 2);
    // Customer issues keeps its label match.
    assert.equal(resolveSource(onFilter("count", "customer"), CORE, config).labelMatch, "customer");
  });

  it("resolves a board filter to the board's spec, and a table's to the table flavour", () => {
    const config = settings();
    const board = resolveSource(onFilter("issueList", "inFlight"), WEB, config, { next: { Website: "v2.4" } });
    assert.deepEqual(
      board,
      resolveSource({ type: "issueList", source: { kind: "board", filter: "milestone:@next" } }, WEB, config, {
        next: { Website: "v2.4" },
      }),
    );
    assert.equal(board.filter, "milestone:v2.4");
    const table = resolveSource({ type: "table", source: { filter: "mine" } }, "*", config);
    assert.equal(table.table, true);
    assert.equal(table.query, DEFAULT_QUERIES.mine);
  });

  it("gives a PR list on a board filter the board's PRs, and shares one board fetch for the rest", () => {
    const config = settings();
    const source = { kind: "board", filter: "status:Review" };
    const prs = resolveSource({ type: "prList", source }, WEB, config);
    assert.equal(prs.kind, "board");
    assert.equal(prs.as, "prs");
    assert.equal(prs.filter, "status:Review");
    const shared = ["issueList", "count", "statistics"].map((type) => resolveSource({ type, source }, WEB, config));
    assert.ok(shared.every((spec) => sourceKey(spec) === sourceKey(shared[0])));
    assert.equal(shared[0].as, undefined);
    assert.notEqual(sourceKey(prs), sourceKey(shared[0]));
    // On a saved board filter, as on an inline one.
    assert.deepEqual(resolveSource({ type: "prList", source: { filter: "inFlight" } }, WEB, config).as, "prs");
    assert.equal(resolveSource({ type: "count", source: { filter: "inFlight" } }, WEB, config).kind, "board");
    assert.equal(resolveSource({ type: "prList", source }, CORE, config).missing, "board");
  });

  it("follows the filter's edits, and says when the filter was removed", () => {
    const edited = saveFilter([], {
      id: "reviews",
      builtin: true,
      name: "Reviews",
      query: "is:pr review-requested:@me",
    });
    const config = { ...settings(), filters: edited };
    assert.equal(resolveSource(onFilter("prList", "reviews"), "*", config).query, "is:pr review-requested:@me");
    const gone = { missing: "filter", message: "Its filter was removed. Pick another in its settings." };
    assert.deepEqual(resolveSource(onFilter("prList", "f3k9"), "*", config), gone);
    const removed = { ...settings(), filters: [{ id: "reviews", builtin: true, removed: true }] };
    assert.deepEqual(resolveSource(onFilter("prList", "reviews"), "*", removed), gone);
    assert.equal(sourceKey(resolveSource(onFilter("prList", "reviews"), "*", removed)), null);
    assert.equal(
      resolveSource(onFilter("prList", "mine"), "*", config).missing,
      "filter",
      "a PR list can't draw issues",
    );
  });

  it("keeps every default layout's specs as the presets' searches gave them", () => {
    const config = settings();
    for (const scope of ["*", CORE, WEB, BOARD_ONLY]) {
      const known = { next: { "Herdr core": "v1", Website: "v2" }, repos: { Alphorn: ["acme/horn"] } };
      /** The layout's spec keys, its widgets on filters or (inline) on their presets' searches. */
      const keys = (inline) =>
        defaultLayout(scope, config, { inline }).map((widget) =>
          sourceKey(resolveSource(widget, scope, config, known)),
        );
      assert.deepEqual(keys(false), keys(true), typeof scope === "string" ? scope : scope.name);
    }
  });
});

describe("fetchOrder", () => {
  it("puts the shown layout's sources first, then every other layout's, each once", () => {
    const shown = new Map([
      ["a", { kind: "a" }],
      ["b", { kind: "b" }],
    ]);
    const others = [
      new Map([
        ["b", { kind: "b" }],
        ["c", { kind: "c" }],
      ]),
      new Map([
        ["a", { kind: "a" }],
        ["d", { kind: "d" }],
      ]),
    ];
    assert.deepEqual([...fetchOrder(shown, others).keys()], ["a", "b", "c", "d"]);
    assert.deepEqual([...fetchOrder(new Map()).keys()], []);
  });
});

/**
 * Specs `a0`, `a1`, ... for the loader, keyed by their names.
 * @param {number} count How many.
 * @returns {Map<string, { kind: string, name: string }>}
 */
const fakeSpecs = (count) =>
  new Map(Array.from({ length: count }, (_, index) => [`a${index}`, { kind: "fake", name: `a${index}` }]));

/**
 * A promise that settles after a few milliseconds.
 * @param {number} ms How long.
 * @returns {Promise<void>}
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe("loadSpecs", () => {
  it("fetches each spec once, at most three at a time by default", async () => {
    let running = 0;
    let most = 0;
    const fetched = [];
    const fetcher = async (spec) => {
      running += 1;
      most = Math.max(most, running);
      fetched.push(spec.name);
      await wait(5);
      running -= 1;
      return spec.name.toUpperCase();
    };
    const results = await loadSpecs(fakeSpecs(8), {}, { fetcher });
    assert.equal(most, 3);
    assert.deepEqual(fetched, ["a0", "a1", "a2", "a3", "a4", "a5", "a6", "a7"]);
    assert.deepEqual([...results.keys()], ["a0", "a1", "a2", "a3", "a4", "a5", "a6", "a7"]);
    assert.deepEqual(results.get("a5"), { data: "A5" });
  });

  it("takes another concurrency", async () => {
    let running = 0;
    let most = 0;
    const fetcher = async () => {
      running += 1;
      most = Math.max(most, running);
      await wait(2);
      running -= 1;
      return null;
    };
    await loadSpecs(fakeSpecs(5), {}, { fetcher, concurrency: 1 });
    assert.equal(most, 1);
    await loadSpecs(fakeSpecs(5), {}, { fetcher, concurrency: 10 });
    assert.equal(most, 5);
  });

  it("reports each result as it lands, and one failure doesn't stop the others", async () => {
    const landed = [];
    const fetcher = async (spec) => {
      // a0 is slowest, so a1 and a2 land first.
      await wait(spec.name === "a0" ? 20 : 2);
      if (spec.name === "a1") throw new Error("GitHub said no");
      return spec.name;
    };
    const results = await loadSpecs(
      fakeSpecs(4),
      {},
      { fetcher, onResult: (key, result) => landed.push([key, result]) },
    );
    assert.deepEqual(landed.map(([key]) => key).at(-1), "a0");
    assert.equal(landed.length, 4);
    assert.deepEqual(results.get("a1"), { error: "GitHub said no" });
    assert.deepEqual(results.get("a0"), { data: "a0" });
    assert.deepEqual(results.get("a3"), { data: "a3" });
  });

  it("carries on when onResult throws", async () => {
    const results = await loadSpecs(
      fakeSpecs(2),
      {},
      {
        fetcher: async (spec) => spec.name,
        onResult: () => {
          throw new Error("render failed");
        },
      },
    );
    assert.equal(results.size, 2);
  });

  it("gives one run's fetches one memo to share lookups in", async () => {
    const memos = new Set();
    await loadSpecs(fakeSpecs(3), {}, { fetcher: async (_spec, _config, { memo }) => memos.add(memo) });
    assert.equal(memos.size, 1);
  });
});

describe("knownFromModel and nextDue", () => {
  it("reads each workspace's next milestone and a board's repositories", () => {
    const model = {
      workspaces: {
        "Herdr core": { milestones: { next: "0.2" } },
        Website: { milestones: { next: null } },
        Alphorn: { boardView: { items: [{ repo: "acme/b" }, { repo: "acme/a" }] }, inFlight: [{ repo: "acme/a" }] },
      },
    };
    assert.deepEqual(knownFromModel(model), {
      next: { "Herdr core": "0.2", Website: null },
      repos: { Alphorn: ["acme/a", "acme/b"] },
    });
    assert.deepEqual(knownFromModel(null), { next: {}, repos: {} });
  });

  it("picks the first milestone due today or later", () => {
    const now = Date.parse("2026-11-28T12:00:00Z");
    const milestones = [
      { title: "later", dueOn: "2026-12-20T00:00:00Z" },
      { title: "overdue", dueOn: "2026-11-20T00:00:00Z" },
      { title: "undated", dueOn: null },
      { title: "today", dueOn: "2026-11-28T00:00:00Z" },
    ];
    assert.equal(nextDue(milestones, now), "today");
    assert.equal(nextDue([{ title: "old", dueOn: "2026-01-01T00:00:00Z" }], now), null);
  });
});

describe("fetchNextFirst: a widget reading the next milestone is fetched once on a first run", () => {
  const config = settings();
  const milestoneWidget = { id: "m", type: "milestone", source: { kind: "milestone" } };
  const teamInFlight = { id: "t", type: "issueList", source: { kind: "board", filter: "milestone:@next" } };
  const unassigned = searchWidget("issueList", "is:open no:assignee milestone:{milestone}");

  /**
   * A first run with nothing cached: a fake fetch that counts each key it is asked for and lands
   * Milestone results naming "v2.4", and the specs resolved with what has landed and been learned,
   * as main.js `known()` reads them.
   * @param {object[]} widgets Website's layout.
   * @returns {{ fetched: string[], results: Map<string, object>, looked: object, specsOf: () => Map<string, object>,
   *   fetch: (specs: Map<string, object>) => Promise<Map<string, object>> }}
   */
  function firstRun(widgets) {
    const fetched = [];
    const results = new Map();
    const looked = {};
    const specsOf = () => collectSpecs(widgets, WEB, config, { next: { ...looked, ...nextFromResults(results) } });
    const fetch = async (specs) => {
      const landed = new Map();
      for (const [key, spec] of specs) {
        fetched.push(key);
        const data = spec.kind === "milestone" ? { list: [{ title: "v2.4" }], next: "v2.4" } : { rows: [] };
        results.set(key, { data });
        landed.set(key, { data });
      }
      return landed;
    };
    return { fetched, results, looked, specsOf, fetch };
  }

  it("says which specs wait for a next milestone, and reads it from Milestone results by key", () => {
    const [team, milestone] = collectSpecs([teamInFlight, milestoneWidget], WEB, config).values();
    assert.equal(waitsForNext(team), true);
    assert.equal(waitsForNext(milestone), false);
    assert.equal(waitsForNext(resolveSource(teamInFlight, WEB, config, { next: { Website: "v2.4" } })), false);
    const key = sourceKey(milestone);
    assert.deepEqual(nextFromResults(new Map([[key, { data: { list: [], next: "v2.4" } }]])), { Website: "v2.4" });
    assert.deepEqual(nextFromResults(new Map([[key, { error: "boom" }]])), {});
  });

  it("fetches the Milestone first, then the widgets that read it under their filled keys, each once", async () => {
    const run = firstRun([teamInFlight, unassigned, milestoneWidget]);
    const lookups = [];
    await fetchNextFirst(run.specsOf, config, {
      fetch: run.fetch,
      lookupNext: async (repo) => lookups.push(repo),
      learn: () => assert.fail("a Milestone result names it: nothing to learn"),
    });
    assert.deepEqual(lookups, []);
    assert.equal(run.fetched.length, 3);
    assert.equal(new Set(run.fetched).size, 3);
    assert.match(run.fetched[0], /^milestone:/);
    assert.ok(run.fetched.slice(1).every((key) => key.includes("v2.4") && !key.includes("@next")));
    // What the layout resolves to now is what was fetched: nothing is fetched again.
    assert.deepEqual([...run.specsOf().keys()].sort(), [...run.fetched].sort());
  });

  it("looks the next milestone up once when no Milestone widget reads it", async () => {
    const run = firstRun([teamInFlight, unassigned]);
    const lookups = [];
    await fetchNextFirst(run.specsOf, config, {
      fetch: run.fetch,
      lookupNext: async (repo) => {
        lookups.push(repo);
        return "v2.4";
      },
      learn: (name, next) => {
        run.looked[name] = next;
      },
    });
    assert.deepEqual(lookups, ["acme/web"]);
    assert.deepEqual(run.looked, { Website: "v2.4" });
    assert.equal(run.fetched.length, 2);
    assert.ok(run.fetched.every((key) => key.includes("v2.4")));
    assert.deepEqual([...run.specsOf().keys()].sort(), [...run.fetched].sort());
  });

  it("looks up again what a lookup found before, when asked (Refresh)", async () => {
    const run = firstRun([teamInFlight]);
    run.looked.Website = "v2.3";
    const lookups = [];
    await fetchNextFirst(run.specsOf, config, {
      fetch: run.fetch,
      lookupNext: async (repo) => {
        lookups.push(repo);
        return "v2.4";
      },
      learn: (name, next) => {
        run.looked[name] = next;
      },
      again: ["Website"],
    });
    assert.deepEqual(lookups, ["acme/web"]);
    assert.equal(run.fetched.length, 1);
    assert.match(run.fetched[0], /v2\.4/);
  });

  it("fetches as before when the lookup fails, and fetches at once when nothing waits", async () => {
    const failing = firstRun([teamInFlight]);
    await fetchNextFirst(failing.specsOf, config, {
      fetch: failing.fetch,
      lookupNext: async () => {
        throw new Error("offline");
      },
      learn: () => assert.fail("nothing was found"),
    });
    assert.equal(failing.fetched.length, 1);
    assert.match(failing.fetched[0], /@next/);

    const plain = firstRun([searchWidget("count", "is:open")]);
    await fetchNextFirst(plain.specsOf, config, {
      fetch: plain.fetch,
      lookupNext: async () => assert.fail("nothing waits for a milestone"),
      learn: () => {},
    });
    assert.equal(plain.fetched.length, 1);
  });
});

/** What the stubbed `herdr` module's `exec` answers, set per test. */
globalThis.herdrStub = { exec: async () => ({ code: 1, stdout: "", stderr: "no stub" }), calls: [] };

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier !== "herdr") return nextResolve(specifier, context);
    const source = [
      "export const exec = (...args) => { globalThis.herdrStub.calls.push(args); return globalThis.herdrStub.exec(...args); };",
      'export const home = () => "/nonexistent-home";',
      "export const readTextFile = async () => null;",
      "export const writeTextFile = async () => {};",
    ].join("\n");
    return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  },
});

/**
 * Answers gh's GraphQL calls with canned data, by a word in the document.
 * @param {Record<string, object>} answers The `data` to answer with, by a word the document holds.
 */
function answerGraphql(answers) {
  globalThis.herdrStub.calls = [];
  globalThis.herdrStub.exec = async (_cmd, args) => {
    const document = args.find((arg) => arg.startsWith("query="));
    const word = Object.keys(answers).find((each) => document?.includes(each));
    if (!word) return { code: 1, stdout: "", stderr: `no answer for ${document?.slice(0, 60)}` };
    return { code: 0, stdout: JSON.stringify({ data: answers[word] }), stderr: "" };
  };
}

/**
 * The value gh was given for a GraphQL variable in its last calls.
 * @param {string} name The variable.
 * @returns {string[]} Each call's value.
 */
const sent = (name) =>
  globalThis.herdrStub.calls
    .map(([, args]) => args.find((arg) => arg.startsWith(`${name}=`)))
    .filter(Boolean)
    .map((arg) => arg.slice(name.length + 1));

describe("loadOne, through data.js with gh stubbed", () => {
  it("counts a search with search(first: 0)", async () => {
    answerGraphql({ "first: 0": { search: { issueCount: 7 } } });
    const spec = resolveSource(searchWidget("count", "is:issue label:triage"), CORE, settings());
    const data = await loadOne(spec, settings());
    assert.equal(data.count, 7);
    assert.deepEqual(sent("searchQuery"), ["repo:acme/core is:issue label:triage"]);
    assert.match(data.url, /github\.com\/search/);
  });

  it("counts a 2×1 card's search and fetches its first two rows in one search, sorted its way", async () => {
    const node = (number, updatedAt) => ({
      __typename: "Issue",
      number,
      title: `Issue ${number}`,
      url: `https://github.com/acme/core/issues/${number}`,
      updatedAt,
      repository: { nameWithOwner: "acme/core" },
    });
    answerGraphql({
      "first: $first": {
        search: { issueCount: 9, nodes: [node(3, "2026-01-01T00:00:00Z"), node(5, "2026-02-01T00:00:00Z")] },
      },
    });
    const widget = { ...searchWidget("count", "is:issue label:triage sort:created-desc"), w: 60, h: 1 };
    const data = await loadOne(resolveSource(widget, CORE, settings()), settings());
    assert.equal(data.count, 9);
    assert.deepEqual(
      data.rows.map((row) => [row.kind, row.repo, row.number, row.updatedAt]),
      [
        ["issue", "acme/core", 3, Date.parse("2026-01-01T00:00:00Z")],
        ["issue", "acme/core", 5, Date.parse("2026-02-01T00:00:00Z")],
      ],
    );
    assert.deepEqual(sent("searchQuery"), ["repo:acme/core is:issue label:triage sort:updated-asc"]);
    assert.deepEqual(sent("first"), ["2"]);
  });

  it("reads a workflow's latest run, and at 2×2 its last runs, newest first", async () => {
    const run = (id, event, status, conclusion, day) => ({
      id,
      event,
      status,
      conclusion,
      created_at: `2026-11-${day}T06:00:00Z`,
      html_url: `https://github.com/acme/core/actions/runs/${id}`,
    });
    const workflowRuns = [
      run(9, "schedule", "in_progress", null, 28),
      run(8, "push", "completed", "success", 27),
      run(7, "schedule", "completed", "timed_out", 27),
      run(6, "schedule", "completed", "success", 26),
      run(5, "schedule", "completed", "cancelled", 25),
    ];
    globalThis.herdrStub.calls = [];
    globalThis.herdrStub.exec = async (_cmd, args) => {
      const path = args[1];
      const body = path.includes("/jobs") ? { jobs: [] } : { workflow_runs: workflowRuns };
      return { code: 0, stdout: JSON.stringify(body), stderr: "" };
    };
    const source = { kind: "workflow", workflow: "nightly.yml" };
    const small = await loadOne(resolveSource({ type: "action", w: 1, h: 1, source }, CORE, settings()), settings());
    assert.deepEqual(Object.keys(small).sort(), ["at", "checks", "overall", "url"]);
    assert.equal(small.overall, "running");
    assert.match(globalThis.herdrStub.calls[0][1][1], /per_page=20$/);
    globalThis.herdrStub.calls = [];
    const big = await loadOne(
      resolveSource({ type: "action", w: 2, h: 2, source, show: { runs: 3 } }, CORE, settings()),
      settings(),
    );
    assert.equal(big.overall, small.overall);
    assert.equal(big.url, small.url);
    assert.deepEqual(big.runs, [
      {
        conclusion: "running",
        at: Date.parse("2026-11-28T06:00:00Z"),
        url: "https://github.com/acme/core/actions/runs/9",
      },
      {
        conclusion: "failure",
        at: Date.parse("2026-11-27T06:00:00Z"),
        url: "https://github.com/acme/core/actions/runs/7",
      },
      {
        conclusion: "success",
        at: Date.parse("2026-11-26T06:00:00Z"),
        url: "https://github.com/acme/core/actions/runs/6",
      },
    ]);
  });

  it("gives each board item the time it entered its status, from the page it already reads", async () => {
    const issue = (number) => ({
      __typename: "Issue",
      id: `I${number}`,
      number,
      title: `Issue ${number}`,
      url: `https://github.com/acme/web/issues/${number}`,
      state: "OPEN",
      issueType: null,
      milestone: null,
      repository: { nameWithOwner: "acme/web" },
      assignees: { nodes: [] },
      closedByPullRequestsReferences: { nodes: [] },
    });
    answerGraphql({
      "items(first: 100": {
        owner: {
          projectV2: {
            id: "P",
            statusMeta: null,
            iterationMeta: null,
            items: {
              totalCount: 2,
              pageInfo: { hasNextPage: false, endCursor: null },
              nodes: [
                { id: "a", status: { name: "In Progress", updatedAt: "2026-11-20T08:00:00Z" }, content: issue(1) },
                { id: "b", status: null, content: issue(2) },
              ],
            },
          },
        },
      },
    });
    const widget = { type: "issueList", source: { kind: "board", filter: "is:open" } };
    const data = await loadOne(resolveSource(widget, WEB, settings()), settings());
    assert.deepEqual(
      data.items.map((item) => [item.number, item.status, item.since]),
      [
        [1, "In Progress", Date.parse("2026-11-20T08:00:00Z")],
        [2, null, null],
      ],
    );
    assert.equal(globalThis.herdrStub.calls.length, 1, "one page, no query per item");
  });

  it("lists a board's PRs and no issues, each with a PR row's fields; a Count card counts every item", async () => {
    const content = (typename, number) => ({
      __typename: typename,
      id: `${typename}${number}`,
      number,
      title: `${typename} ${number}`,
      url: `https://github.com/acme/web/${typename === "Issue" ? "issues" : "pull"}/${number}`,
      state: "OPEN",
      isDraft: false,
      reviewDecision: null,
      milestone: null,
      repository: { nameWithOwner: "acme/web" },
      assignees: { nodes: [] },
      closedByPullRequestsReferences: { nodes: [] },
    });
    const page = {
      owner: {
        projectV2: {
          id: "P",
          statusMeta: null,
          iterationMeta: null,
          items: {
            totalCount: 4,
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: [
              { id: "a", status: { name: "Review", updatedAt: "2026-11-20T08:00:00Z" }, content: content("Issue", 1) },
              {
                id: "b",
                status: { name: "Review", updatedAt: "2026-11-21T08:00:00Z" },
                content: content("PullRequest", 5),
              },
              { id: "c", status: null, content: { __typename: "DraftIssue", title: "Idea", assignees: { nodes: [] } } },
              { id: "d", status: { name: "Review", updatedAt: "2026-11-22T08:00:00Z" }, content: content("Issue", 2) },
            ],
          },
        },
      },
    };
    answerGraphql({
      "nodes(ids:": {
        viewer: { login: "me" },
        owner: { projectV2: { url: "https://github.com/orgs/acme/projects/4" } },
        nodes: [
          {
            ...content("PullRequest", 5),
            author: { login: "lena" },
            updatedAt: "2026-11-27T10:00:00Z",
            commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
          },
        ],
      },
      "items(first: 100": page,
    });
    const config = settings();
    const source = { kind: "board", filter: "status:Review" };
    const data = await loadOne(resolveSource({ type: "prList", source }, WEB, config), config);
    assert.deepEqual(
      data.rows.map((row) => [row.kind, row.number, row.author, row.checks, row.updatedAt]),
      [["pr", 5, "lena", "SUCCESS", Date.parse("2026-11-27T10:00:00Z")]],
    );
    assert.equal(data.count, 1);
    assert.equal(data.url, "https://github.com/orgs/acme/projects/4?filterQuery=status%3AReview");
    // Only the PR's fields are fetched: the issues' ids are not asked for.
    const documents = globalThis.herdrStub.calls.map(([, args]) => args.find((arg) => arg.startsWith("query=")));
    const byId = documents.find((document) => document.includes("nodes(ids:"));
    assert.match(byId, /"PullRequest5"/);
    assert.doesNotMatch(byId, /"Issue1"|"Issue2"/);

    answerGraphql({ "items(first: 100": page });
    const counted = await loadOne(resolveSource({ type: "count", source }, WEB, config), config);
    assert.equal(counted.total, 4, "every item the filter matches: issues, the PR and the draft");
    assert.equal(globalThis.herdrStub.calls.length, 1, "a count reads the board's page alone");
  });

  it("gives a PR list on a board with no PRs no rows, and fetches no PR fields", async () => {
    answerGraphql({
      "items(first: 100": {
        owner: {
          projectV2: {
            id: "P",
            statusMeta: null,
            iterationMeta: null,
            items: { totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
          },
        },
      },
    });
    const config = settings();
    const widget = { type: "prList", source: { kind: "board", filter: "is:issue" } };
    const data = await loadOne(resolveSource(widget, WEB, config), config);
    assert.deepEqual([data.rows, data.count], [[], 0]);
    assert.equal(globalThis.herdrStub.calls.length, 1);
  });

  it("looks up the next milestone it doesn't know, once per run", async () => {
    answerGraphql({
      "milestones(states: OPEN": {
        repository: { milestones: { nodes: [{ id: "m", title: "0.3", dueOn: "2999-01-01T00:00:00Z" }] } },
      },
      "first: 0": { search: { issueCount: 2 } },
    });
    const config = settings();
    const specs = collectSpecs(
      [
        searchWidget("count", "milestone:{milestone} is:open"),
        searchWidget("count", "milestone:{milestone} is:closed"),
      ],
      CORE,
      config,
    );
    const results = await loadSpecs(specs, config);
    assert.deepEqual(
      [...results.values()].map((result) => result.data.count),
      [2, 2],
    );
    assert.deepEqual(sent("searchQuery").sort(), [
      "repo:acme/core milestone:0.3 is:closed",
      "repo:acme/core milestone:0.3 is:open",
    ]);
    assert.equal(sent("owner").length, 1);
  });

  it("lists PRs as the Daypack's rows, keeping the picked repositories", async () => {
    const pr = (repo, number) => ({
      number,
      title: `PR ${number}`,
      url: `https://github.com/${repo}/pull/${number}`,
      updatedAt: "2026-11-27T10:00:00Z",
      reviewDecision: "APPROVED",
      repository: { nameWithOwner: repo },
      author: { login: "lena" },
      commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
      timelineItems: {
        nodes: [
          {
            __typename: "PullRequestReview",
            author: { login: "me" },
            state: "COMMENTED",
            submittedAt: "2026-11-27T08:00:00Z",
          },
          { __typename: "ReviewRequestedEvent", createdAt: "2026-11-27T09:00:00Z", requestedReviewer: { login: "me" } },
        ],
      },
    });
    answerGraphql({
      "review-requested": {},
      "search(type: ISSUE": {
        viewer: { login: "me" },
        search: { issueCount: 2, nodes: [pr("acme/web", 1), pr("other/x", 2)] },
      },
    });
    const config = settings({ repos: ["acme/web"] });
    const data = await loadOne(
      resolveSource(searchWidget("prList", "is:pr review-requested:@me"), "*", config),
      config,
    );
    assert.deepEqual(
      data.rows.map((row) => [row.repo, row.number, row.author, row.checks]),
      [["acme/web", 1, "lena", "SUCCESS"]],
    );
    assert.equal(data.count, 1);
    // The rows tell a re-review: your login, the open request to you and your last review.
    assert.deepEqual(reReviewOf(data.rows[0]), {
      requestedAt: Date.parse("2026-11-27T09:00:00Z"),
      lastReview: "COMMENTED",
    });
  });

  it("turns labelMatch into the repository's labels containing it, and counts none as 0", async () => {
    answerGraphql({
      "labels(first: 50": { repository: { labels: { nodes: [{ name: "Customer: acme" }, { name: "bug" }] } } },
      "first: 0": { search: { issueCount: 3 } },
    });
    const config = settings();
    // Customer issues, as widget-schema.js's preset writes it.
    const widget = {
      type: "count",
      source: { kind: "search", query: "is:issue is:open", where: "workspace", labelMatch: "Customer" },
    };
    const spec = resolveSource(widget, CORE, config);
    assert.equal(spec.repo, "acme/core");
    assert.equal(spec.labelMatch, "customer");
    const other = resolveSource({ ...widget, source: { ...widget.source, labelMatch: "vip" } }, CORE, config);
    assert.notEqual(sourceKey(spec), sourceKey(other));
    assert.equal(resolveSource(widget, BOARD_ONLY, config, { repos: { Alphorn: ["acme/app"] } }).missing, "repo");
    assert.equal((await loadOne(spec, config)).count, 3);
    assert.deepEqual(sent("searchQuery"), ['repo:acme/core is:issue is:open label:"Customer: acme"']);
    answerGraphql({ "labels(first: 50": { repository: { labels: { nodes: [] } } } });
    assert.equal((await loadOne(spec, config)).count, 0);
  });

  it("breaks Open bugs down by priority, page by page as bugsByPriority() does", async () => {
    const bug = (priority) => ({
      issueFieldValues: { nodes: priority ? [{ name: priority, field: { name: "Priority" } }] : [] },
    });
    let page = 0;
    globalThis.herdrStub.calls = [];
    globalThis.herdrStub.exec = async () => {
      page += 1;
      const search =
        page === 1
          ? { issueCount: 3, pageInfo: { hasNextPage: true, endCursor: "c1" }, nodes: [bug("P0"), bug("P1")] }
          : { issueCount: 3, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [bug(null)] };
      return { code: 0, stdout: JSON.stringify({ data: { search } }), stderr: "" };
    };
    const config = settings();
    const widget = {
      ...searchWidget("statistics", "is:issue is:open type:Bug"),
      show: { by: { kind: "field", field: "Priority" }, values: ["P0", "P1"] },
    };
    const data = await loadOne(resolveSource(widget, CORE, config), config);
    assert.deepEqual(data.counts, { P0: 1, P1: 1, Unset: 1 });
    assert.deepEqual(data.order, ["P0", "P1", "Unset"]);
    assert.equal(data.total, 3);
    assert.deepEqual(sent("bugsQuery"), [
      "repo:acme/core is:issue is:open type:Bug",
      "repo:acme/core is:issue is:open type:Bug",
    ]);
  });

  it("reports GitHub's error for the failing spec only", async () => {
    globalThis.herdrStub.exec = async (_cmd, args) =>
      args.some((arg) => arg.includes("bad"))
        ? { code: 1, stdout: JSON.stringify({ errors: [{ message: "Invalid search" }] }), stderr: "" }
        : { code: 0, stdout: JSON.stringify({ data: { search: { issueCount: 1 } } }), stderr: "" };
    const config = settings();
    const specs = collectSpecs([searchWidget("count", "bad:query"), searchWidget("count", "is:open")], CORE, config);
    const results = [...(await loadSpecs(specs, config)).values()];
    assert.deepEqual(results, [{ error: "Invalid search" }, { data: results[1].data }]);
    assert.equal(results[1].data.count, 1);
  });
});

describe("demoFetcher", () => {
  it("answers every kind from the made-up data, without gh", async () => {
    globalThis.herdrStub.calls = [];
    const { demoFetcher } = await import("../mods/alp/sources.js");
    const { demoConfig } = await import("../mods/alp/demo-data.js");
    const { config } = demoConfig();
    const widgets = [
      searchWidget("prList", "is:pr draft:false is:open review-requested:@me sort:updated-desc"),
      searchWidget("count", "is:issue is:open type:Bug label:triage"),
      {
        ...searchWidget("statistics", "is:issue is:open type:Bug"),
        show: { by: { kind: "field", field: "Priority" } },
      },
      { type: "issueList", source: { kind: "board", filter: "" } },
      { type: "action", source: { kind: "workflow", workflow: "nightly.yml" } },
      { type: "milestone", source: { kind: "milestone" } },
      { type: "repoList", source: { kind: "repos" } },
      { type: "today", source: { kind: "focus" } },
    ];
    const website = config.workspaces.find((ws) => ws.name === "Website");
    const results = await loadSpecs(collectSpecs(widgets, website, config), config, { fetcher: demoFetcher });
    const errors = [...results.values()].filter((result) => result.error);
    assert.deepEqual(errors, []);
    const data = [...results.values()].map((result) => result.data);
    assert.ok(data[0].rows.every((row) => row.kind === "pr" && row.repo === "alpine-co/website"));
    assert.ok(data[0].rows.some(reReviewOf), "a demo PR reads as a re-review");
    assert.equal(typeof data[1].count, "number");
    assert.ok(data[2].total > 0);
    assert.ok(data[3].items.length > 0 && data[3].byStatus);
    assert.ok(
      data[3].items.some((item) => Number.isFinite(item.since)),
      "in-flight items know their time in status",
    );
    assert.equal(data[4].overall, "failure");
    assert.ok(data[5].list.length > 0);
    assert.ok(data[6].repos.length > 0);
    assert.ok(data[7].items.length > 0);
    assert.equal(globalThis.herdrStub.calls.length, 0);
  });

  it("lists a demo board's PRs on a PR list, and counts its items on a Count card", async () => {
    const { demoFetcher } = await import("../mods/alp/sources.js");
    const { demoConfig } = await import("../mods/alp/demo-data.js");
    const { config } = demoConfig();
    const website = config.workspaces.find((ws) => ws.name === "Website");
    const source = { kind: "board", filter: "" };
    const board = await demoFetcher(resolveSource({ type: "issueList", source }, website, config), config);
    assert.ok(
      board.items.some((item) => item.kind === "issue"),
      "the demo board holds issues too",
    );
    const prs = await demoFetcher(resolveSource({ type: "prList", source }, website, config), config);
    assert.ok(prs.rows.length > 0);
    assert.ok(prs.rows.every((row) => row.kind === "pr" && row.author && Number.isFinite(row.updatedAt)));
    assert.equal(prs.count, board.items.filter((item) => item.kind === "pr").length);
    const count = await demoFetcher(resolveSource({ type: "count", w: 2, h: 2, source }, website, config), config);
    assert.equal(count.total, board.items.length);
  });

  it("puts a PR list and a Count card on its saved board filters on All repos' Overview", async () => {
    const { demoFetcher } = await import("../mods/alp/sources.js");
    const { demoConfig } = await import("../mods/alp/demo-data.js");
    const { filtersFor } = await import("../mods/alp/filters.js");
    const { OVERVIEW, layoutFor } = await import("../mods/alp/widget-schema.js");
    const { config } = demoConfig();
    // The board filters are yours, and the Filter list offers them to both types.
    for (const type of ["prList", "count"]) {
      const ids = filtersFor(config.filters, type).map((filter) => filter.id);
      assert.ok(ids.includes("fboardrev") && ids.includes("fboardprog"), type);
    }
    assert.ok(
      config.filters.some((filter) => filter.id !== "fboardrev" && !filter.builtin),
      "the migration's too",
    );
    const layout = layoutFor(config, OVERVIEW, "*");
    const prList = layout.find((widget) => widget.id === "boardPrs");
    const count = layout.find((widget) => widget.id === "boardProgress");
    assert.deepEqual([prList.type, prList.source], ["prList", { filter: "fboardrev" }]);
    assert.deepEqual([count.type, count.source], ["count", { filter: "fboardprog" }]);
    // No two widgets overlap.
    const cells = layout.flatMap((w) =>
      Array.from({ length: w.w * w.h }, (_, i) => `${w.x + (i % w.w)},${w.y + Math.floor(i / w.w)}`),
    );
    assert.equal(new Set(cells).size, cells.length);
    const prs = await demoFetcher(resolveSource(prList, "*", config), config);
    assert.deepEqual(
      prs.rows.map((row) => [row.kind, row.number]),
      [["pr", 433]],
      "the board's PR in review, not its issues",
    );
    const counted = await demoFetcher(resolveSource(count, "*", config), config);
    assert.ok(counted.total > 0 && counted.items.every((item) => item.status === "In Progress"));
  });

  it("gives a 2×2 Action process its last runs", async () => {
    const { demoFetcher } = await import("../mods/alp/sources.js");
    const { demoConfig } = await import("../mods/alp/demo-data.js");
    const { config } = demoConfig();
    const website = config.workspaces.find((ws) => ws.name === "Website");
    const widget = { type: "action", w: 2, h: 2, source: { kind: "workflow", workflow: "nightly.yml" } };
    const data = await demoFetcher(resolveSource(widget, website, config), config);
    assert.equal(data.runs.length, 10);
    assert.equal(data.runs[0].conclusion, data.overall);
    assert.ok(data.runs[0].at > data.runs[1].at);
    const small = await demoFetcher(resolveSource({ ...widget, h: 1 }, website, config), config);
    assert.equal(small.runs, undefined);
  });

  it("gives a 2×1 Count card its first rows", async () => {
    const { demoFetcher } = await import("../mods/alp/sources.js");
    const { demoConfig } = await import("../mods/alp/demo-data.js");
    const { config } = demoConfig();
    const widget = { ...searchWidget("count", "is:pr is:open author:@me"), w: 60, h: 1, show: { wide: "newest" } };
    const data = await demoFetcher(resolveSource(widget, "*", config), config);
    assert.ok(data.rows.length > 0 && data.rows.length <= 2);
    assert.ok(data.rows.length < 2 || data.rows[0].updatedAt >= data.rows[1].updatedAt);
    const small = await demoFetcher(resolveSource({ ...widget, w: 30 }, "*", config), config);
    assert.equal(small.rows, undefined);
  });
});
