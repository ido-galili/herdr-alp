// Tests for mods/alp/table-model.js (the Table layout's columns, sort, fitting and rows) and the
// `table: true` spec flavour it adds to sources.js. Run with `node --test test/`.
//
// The last tests run sources.js's fetches with the `herdr` module stubbed, as sources.test.js does.

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";
import { reReviewOf } from "../mods/alp/re-review.js";
import { resolveSource, sourceKey } from "../mods/alp/sources.js";
import {
  COLUMNS,
  DEFAULT_COLUMNS,
  MAX_ROWS,
  TITLE_MIN,
  availableColumns,
  columnMenu,
  countWords,
  draftDiffers,
  effectiveTable,
  footerWords,
  moveColumn,
  nextSort,
  shownColumns,
  ranksFor,
  sortRows,
  tableRows,
  tableSourceOf,
  tableTotal,
  tableWidget,
  toggleColumn,
  visibleColumns,
} from "../mods/alp/table-model.js";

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
  priorityField: "Urgency",
});

/** Settings with two workspaces and two picked repositories. */
const CONFIG = {
  account: { repos: ["acme/web", "acme/core"], exclude: [], archived: false, folders: {} },
  workspaces: [CORE, WEB],
};

const SEARCH = { kind: "search", query: "is:issue is:open type:Bug" };
const BOARD = { kind: "board", workspace: "Website", filter: "status:Todo" };

/**
 * A table row with the fields a test cares about.
 * @param {object} fields The fields.
 * @returns {object}
 */
const row = (fields) => ({ kind: "issue", repo: "acme/web", title: "", assignees: [], labels: [], ...fields });

describe("columns", () => {
  it("offers Status and Iteration only for a board's rows", () => {
    const search = availableColumns(SEARCH, CONFIG);
    const board = availableColumns(BOARD, CONFIG);
    assert.ok(!search.includes("status") && !search.includes("iteration"));
    assert.ok(board.includes("status") && board.includes("iteration"));
    assert.equal(search[0], "title");
    assert.deepEqual(board, Object.keys(COLUMNS));
  });

  it("gives every column a label, its kinds, a width by kind (Title the rest) and a value", () => {
    for (const [id, column] of Object.entries(COLUMNS)) {
      assert.equal(typeof column.label, "string", id);
      assert.ok(column.kinds.length > 0, id);
      assert.ok(column.width === "rest" || column.width > 0, id);
      assert.equal(typeof column.value, "function", id);
    }
    assert.equal(COLUMNS.title.width, "rest");
    assert.equal(Object.values(COLUMNS).filter((column) => column.width === "rest").length, 1);
  });

  it("shows a view's columns with Title first, each once, known and available, or the defaults", () => {
    assert.deepEqual(shownColumns(["repo", "title", "repo", "bogus", "status", "updated"], SEARCH), [
      "title",
      "repo",
      "updated",
    ]);
    assert.deepEqual(shownColumns(["status", "repo"], BOARD), ["title", "status", "repo"]);
    assert.deepEqual(shownColumns(undefined, SEARCH), DEFAULT_COLUMNS.search);
    assert.deepEqual(shownColumns([], BOARD), DEFAULT_COLUMNS.board);
  });

  it("lists the Columns menu: shown ones in order, then the rest, and a search's board-only ones apart", () => {
    const menu = columnMenu(["title", "priority", "repo"], SEARCH);
    assert.deepEqual(
      menu.rows.slice(0, 3).map((each) => [each.id, each.shown, each.fixed]),
      [
        ["title", true, true],
        ["priority", true, false],
        ["repo", true, false],
      ],
    );
    assert.ok(menu.rows.slice(3).every((each) => !each.shown));
    assert.ok(!menu.rows.some((each) => each.id === "status"));
    assert.deepEqual(
      menu.boardOnly.map((each) => each.label),
      ["Status", "Iteration"],
    );
    const boardMenu = columnMenu(["title"], BOARD);
    assert.deepEqual(boardMenu.boardOnly, []);
    assert.ok(boardMenu.rows.some((each) => each.id === "status" && !each.shown));
  });

  it("ticks a column on at the end and off, and never Title", () => {
    assert.deepEqual(toggleColumn(["title", "repo"], "labels"), ["title", "repo", "labels"]);
    assert.deepEqual(toggleColumn(["title", "repo", "labels"], "repo"), ["title", "labels"]);
    assert.deepEqual(toggleColumn(["title", "repo"], "title"), ["title", "repo"]);
    assert.deepEqual(toggleColumn(["title", "repo"], "bogus"), ["title", "repo"]);
  });

  it("moves a column among the shown ones, Title staying first", () => {
    const columns = ["title", "repo", "priority", "labels"];
    assert.deepEqual(moveColumn(columns, "labels", 1), ["title", "labels", "repo", "priority"]);
    assert.deepEqual(moveColumn(columns, "repo", 3), ["title", "priority", "labels", "repo"]);
    assert.deepEqual(moveColumn(columns, "repo", 0), columns, "nothing goes before Title");
    assert.deepEqual(moveColumn(columns, "title", 2), columns);
    assert.deepEqual(moveColumn(columns, "updated", 1), columns, "a hidden column doesn't move");
  });
});

describe("sort", () => {
  it("cycles a column up, down, then back to the source's order; another column starts up", () => {
    let sort = nextSort(null, "priority");
    assert.deepEqual(sort, { by: "priority", dir: "asc" });
    sort = nextSort(sort, "priority");
    assert.deepEqual(sort, { by: "priority", dir: "desc" });
    assert.equal(nextSort(sort, "priority"), null);
    assert.deepEqual(nextSort({ by: "priority", dir: "desc" }, "updated"), { by: "updated", dir: "asc" });
    assert.deepEqual(nextSort({ by: "repo", dir: "asc" }, "bogus"), { by: "repo", dir: "asc" });
  });

  it("keeps the source's order with no sort, and leaves the rows given alone", () => {
    const rows = [row({ title: "b" }), row({ title: "a" })];
    const kept = sortRows(rows, null);
    assert.deepEqual(
      kept.map((each) => each.title),
      ["b", "a"],
    );
    assert.notEqual(kept, rows);
    sortRows(rows, { by: "title", dir: "asc" });
    assert.equal(rows[0].title, "b");
  });

  it("sorts priorities in Alp's order, not by name, with unset ones last both ways", () => {
    const data = {
      rows: [
        row({ number: 1, priority: "Minor" }),
        row({ number: 2 }),
        row({ number: 3, priority: "Blocker" }),
        row({ number: 4, priority: "Odd" }),
        row({ number: 5, priority: "Major" }),
      ],
    };
    const rows = tableRows(data, { ...SEARCH, where: { workspace: "Website" } }, CONFIG);
    const up = sortRows(rows, { by: "priority", dir: "asc" }).map((each) => each.number);
    assert.deepEqual(up, [3, 5, 1, 4, 2]);
    const down = sortRows(rows, { by: "priority", dir: "desc" }).map((each) => each.number);
    assert.deepEqual(down, [4, 1, 5, 3, 2]);
  });

  it("sorts statuses in the board's order, numbers as numbers, names as people read them", () => {
    const items = [
      row({ number: 1, status: "Done", comments: 10, milestone: "v2.10" }),
      row({ number: 2, status: "Todo", comments: 9, milestone: "v2.9" }),
      row({ number: 3, status: "In Progress", comments: 2, milestone: null }),
    ];
    const rows = tableRows({ items }, BOARD, CONFIG);
    /** The rows' numbers in a sort's order. */
    const order = (sort) => sortRows(rows, sort).map((each) => each.number);
    assert.deepEqual(order({ by: "status", dir: "asc" }), [2, 3, 1]);
    assert.deepEqual(order({ by: "comments", dir: "asc" }), [3, 2, 1]);
    assert.deepEqual(order({ by: "milestone", dir: "asc" }), [2, 1, 3]);
    assert.deepEqual(order({ by: "milestone", dir: "desc" }), [1, 2, 3]);
  });

  it("reads runs of digits as numbers and ignores case", () => {
    const rows = ["Item 10", "item 9", "Item 2", "apple"].map((title) => row({ title }));
    assert.deepEqual(
      sortRows(rows, { by: "title", dir: "asc" }).map((each) => each.title),
      ["apple", "Item 2", "item 9", "Item 10"],
    );
  });

  it("keeps equal rows in the source's order", () => {
    const rows = [1, 2, 3, 4].map((number) => row({ number, repo: number % 2 ? "acme/b" : "acme/a" }));
    assert.deepEqual(
      sortRows(rows, { by: "repo", dir: "asc" }).map((each) => each.number),
      [2, 4, 1, 3],
    );
    assert.deepEqual(
      sortRows(rows, { by: "repo", dir: "desc" }).map((each) => each.number),
      [1, 3, 2, 4],
    );
  });
});

describe("visibleColumns", () => {
  const columns = ["title", "repo", "priority", "assignees", "labels", "updated"];
  /** The fixed columns' widths together, in pixels. */
  const fixed = (list) => list.slice(1).reduce((sum, id) => sum + COLUMNS[id].width, 0);

  it("keeps every column while Title has room, or before the width is known", () => {
    assert.deepEqual(visibleColumns(columns, fixed(columns) + TITLE_MIN), columns);
    assert.deepEqual(visibleColumns(columns, 0), columns);
  });

  it("drops columns from the right until Title has its room", () => {
    const width = fixed(columns) + TITLE_MIN - 1;
    assert.deepEqual(visibleColumns(columns, width), columns.slice(0, -1));
    const narrow = fixed(columns.slice(0, 3)) + TITLE_MIN;
    assert.deepEqual(visibleColumns(columns, narrow), ["title", "repo", "priority"]);
  });

  it("always keeps Title and the first column after it", () => {
    assert.deepEqual(visibleColumns(columns, 100), ["title", "repo"]);
    assert.deepEqual(visibleColumns(["title"], 50), ["title"]);
  });
});

describe("tableRows", () => {
  it("reads a search's rows and a board's items into one shape, the first 100", () => {
    const search = {
      rows: [
        {
          kind: "pr",
          repo: "acme/web",
          number: 7,
          title: "Fix",
          url: "u",
          isDraft: true,
          checks: "FAILURE",
          assignees: ["ana"],
          labels: ["ui"],
          milestone: "v1",
          author: "bo",
          createdAt: 5,
          updatedAt: "2026-01-01T00:00:00Z",
          comments: 3,
        },
      ],
      count: 1,
    };
    const [pr] = tableRows(search, SEARCH, CONFIG);
    assert.equal(pr.key, "pr:acme/web#7");
    assert.equal(pr.isDraft, true);
    assert.equal(pr.checks, "FAILURE");
    assert.deepEqual(pr.assignees, ["ana"]);
    assert.equal(pr.updatedAt, Date.parse("2026-01-01T00:00:00Z"));
    assert.equal(pr.status, null);

    const board = {
      items: [
        {
          kind: "issue",
          itemId: "i1",
          repo: "acme/web",
          number: 9,
          title: "Item",
          status: "Todo",
          iteration: "Sprint 3",
          milestone: { id: "m", title: "v2" },
          assignees: [{ login: "cy", avatar: null }],
        },
        { kind: "draft", itemId: "i2", number: null, title: "A draft", assignees: [] },
      ],
      total: 2,
    };
    const [issue, draft] = tableRows(board, BOARD, CONFIG);
    assert.equal(issue.status, "Todo");
    assert.equal(issue.statusRank, 0);
    assert.equal(issue.milestone, "v2");
    assert.deepEqual(issue.assignees, ["cy"]);
    assert.equal(draft.key, "draft:i2");

    const many = { rows: Array.from({ length: 150 }, (_, index) => row({ number: index })), count: 240 };
    assert.equal(tableRows(many, SEARCH, CONFIG).length, MAX_ROWS);
    assert.deepEqual(tableRows(null, SEARCH, CONFIG), []);
    assert.deepEqual(tableRows({ items: [] }, SEARCH, CONFIG), [], "a search reads rows, not items");
  });

  it("counts and words the footer: '23 issues', '1 PR', 'Showing 100 of 240'", () => {
    const issues = [row({ number: 1 }), row({ number: 2 })];
    assert.equal(tableTotal({ count: 23, rows: issues }), 23);
    assert.equal(tableTotal({ total: 5, items: issues }), 5);
    assert.equal(tableTotal({ rows: issues }), 2);
    assert.equal(footerWords(issues, 2), "2 issues");
    assert.equal(countWords([row({ kind: "pr" })], 1), "1 PR");
    assert.equal(countWords([row({ kind: "pr" }), row({})], 2), "2 items");
    assert.equal(countWords([], 0), "0 issues");
    const hundred = Array.from({ length: 100 }, (_, index) => row({ number: index }));
    assert.equal(footerWords(hundred, 240), "Showing 100 of 240");
  });
});

describe("the draft", () => {
  const view = { id: "t1", source: SEARCH, columns: ["title", "repo"], sort: { by: "repo", dir: "asc" } };

  it("lays the draft over the view", () => {
    assert.deepEqual(effectiveTable(view, null), { source: SEARCH, columns: ["title", "repo"], sort: view.sort });
    const table = effectiveTable(view, { sort: null, columns: ["repo", "labels"] });
    assert.deepEqual(table.columns, ["title", "repo", "labels"]);
    assert.equal(table.sort, null);
  });

  it("differs only when the table would show something else", () => {
    assert.equal(draftDiffers(view, null), false);
    assert.equal(draftDiffers(view, { ...view }), false);
    assert.equal(draftDiffers(view, { columns: ["repo", "title"] }), false, "Title is first either way");
    assert.equal(draftDiffers(view, { sort: { by: "repo", dir: "desc" } }), true);
    assert.equal(draftDiffers(view, { columns: ["title"] }), true);
    assert.equal(draftDiffers(view, { source: { ...SEARCH, query: "is:open" } }), true);
  });
});

describe("a Table view on a saved filter", () => {
  const filters = [
    { id: "fweb", name: "Website todo", returns: "items", board: { filter: "status:Todo", workspace: "Website" } },
    {
      id: "fbugs",
      name: "Core bugs",
      returns: "issues",
      query: "is:issue type:Bug",
      where: { workspace: "Herdr core" },
    },
  ];
  const config = { ...CONFIG, filters };
  const onBoard = { filter: "fweb" };
  const onSearch = { filter: "fbugs" };

  it("reads the filter's source", () => {
    assert.deepEqual(tableSourceOf(onBoard, config), { kind: "board", filter: "status:Todo", workspace: "Website" });
    assert.deepEqual(tableSourceOf(onSearch, config), {
      kind: "search",
      query: "is:issue type:Bug",
      where: { workspace: "Herdr core" },
    });
    assert.equal(tableSourceOf(SEARCH, config), SEARCH, "an inline source as it is");
    assert.equal(tableSourceOf({ filter: "gone" }, config).missing, "filter");
    // An inline board filter whose text is a filter's id is that text.
    const inline = { kind: "board", workspace: "Website", filter: "fbugs" };
    assert.equal(tableSourceOf(inline, config), inline);
  });

  it("has the columns of what the filter returns", () => {
    assert.deepEqual(availableColumns(onBoard, config), availableColumns(BOARD, config));
    assert.deepEqual(availableColumns(onSearch, config), availableColumns(SEARCH, config));
    assert.deepEqual(shownColumns(undefined, onBoard, config), DEFAULT_COLUMNS.board);
    assert.deepEqual(shownColumns(["status", "repo"], onBoard, config), ["title", "status", "repo"]);
    assert.deepEqual(columnMenu(["title"], onBoard, config).boardOnly, []);
    assert.ok(columnMenu(["title"], onSearch, config).boardOnly.length > 0);
  });

  it("reads a board filter's items and ranks by its workspace's statuses", () => {
    const items = [row({ number: 1, status: "Done" }), row({ number: 2, status: "Todo" })];
    assert.deepEqual(
      tableRows({ items }, onBoard, config).map((each) => each.number),
      [1, 2],
    );
    assert.deepEqual(tableRows({ rows: items }, onBoard, config), [], "a board reads items, not rows");
    const core = { ...CONFIG, filters, workspaces: [{ ...CORE, statuses: ["Triage", "Fixed"] }, WEB] };
    assert.deepEqual(ranksFor(onSearch, core).statuses, ["Triage", "Fixed"]);
    assert.deepEqual(ranksFor(onBoard, core).statuses, WEB.statuses);
  });

  it("keeps the view's own source in the draft, and its default columns don't show the dot", () => {
    const view = { id: "t2", source: onBoard };
    const table = effectiveTable(view, null, config);
    assert.deepEqual(table, { source: onBoard, columns: DEFAULT_COLUMNS.board, sort: null });
    assert.equal(draftDiffers(view, { columns: DEFAULT_COLUMNS.board }, config), false);
    assert.equal(draftDiffers(view, { source: onSearch }, config), true);
  });
});

describe("the table spec in sources.js", () => {
  /** Widgets of every kind that reads a search or a board, which the table flavour mustn't change. */
  /** A widget of a type with a search source. */
  const search = (type, query) => ({ id: "w", type, source: { kind: "search", query } });
  const widgets = [
    search("count", "is:issue is:open type:Bug"),
    { ...search("count", "is:issue is:open"), w: 60, h: 1 },
    search("prList", "is:pr is:open review-requested:@me"),
    search("issueList", "is:issue is:open assignee:@me"),
    { ...search("statistics", "is:issue is:open type:Bug"), show: { by: { kind: "field", field: "Priority" } } },
    { id: "w", type: "issueList", source: { kind: "board", workspace: "Website", filter: "status:Todo" } },
    { id: "w", type: "count", source: { kind: "board", filter: "iteration:@current" } },
  ];
  const scoped = '"scope":["acme/core","acme/web"]';

  it("leaves every existing spec's key as it was", () => {
    /** Each widget's key on a scope. */
    const keys = (scope) => widgets.map((widget) => sourceKey(resolveSource(widget, scope, CONFIG)));
    assert.deepEqual(keys("*"), [
      `search:{"as":"count","kind":"search","query":"is:issue is:open type:Bug",${scoped}}`,
      `search:{"as":"count","kind":"search","query":"is:issue is:open","rows":{"first":2,"order":"oldest"},${scoped}}`,
      `search:{"as":"prs","kind":"search","query":"is:pr is:open review-requested:@me",${scoped}}`,
      `search:{"as":"issues","kind":"search","query":"is:issue is:open assignee:@me",${scoped}}`,
      `search:{"as":"breakdown","by":{"by":"field","field":"Priority","values":null},"kind":"search","query":"is:issue is:open type:Bug",${scoped}}`,
      'board:{"filter":"status:Todo","kind":"board","workspace":"Website"}',
      null,
    ]);
    assert.deepEqual(keys(WEB), [
      'search:{"as":"count","kind":"search","query":"repo:acme/web is:issue is:open type:Bug","scope":null}',
      'search:{"as":"count","kind":"search","query":"repo:acme/web is:issue is:open","rows":{"first":2,"order":"oldest"},"scope":null}',
      'search:{"as":"prs","kind":"search","query":"repo:acme/web is:pr is:open review-requested:@me","scope":null}',
      'search:{"as":"issues","kind":"search","query":"repo:acme/web is:issue is:open assignee:@me","scope":null}',
      'search:{"as":"breakdown","by":{"by":"field","field":"Priority","values":null},"kind":"search","query":"repo:acme/web is:issue is:open type:Bug","scope":null}',
      'board:{"filter":"status:Todo","kind":"board","workspace":"Website"}',
      'board:{"filter":"iteration:@current","kind":"board","workspace":"Website"}',
    ]);
  });

  it("resolves a Table view's source to its own table spec, with the priority field to read", () => {
    const searchSpec = resolveSource(tableWidget({ id: "t1", source: SEARCH }), "*", CONFIG);
    assert.equal(searchSpec.table, true);
    assert.equal(searchSpec.as, "table");
    assert.equal(searchSpec.priorityField, "Priority");
    assert.deepEqual(searchSpec.scope, ["acme/core", "acme/web"]);
    const listSpec = resolveSource(search("issueList", SEARCH.query), "*", CONFIG);
    assert.notEqual(sourceKey(searchSpec), sourceKey(listSpec));

    const where = { ...SEARCH, where: { workspace: "Website" } };
    const onWeb = resolveSource(tableWidget({ source: where }), "*", CONFIG);
    assert.equal(onWeb.priorityField, "Urgency");
    assert.equal(onWeb.query, "repo:acme/web is:issue is:open type:Bug");

    const boardSpec = resolveSource(tableWidget({ source: BOARD }), "*", CONFIG);
    assert.deepEqual(boardSpec, {
      kind: "board",
      workspace: "Website",
      filter: "status:Todo",
      table: true,
      priorityField: "Urgency",
    });
    assert.notEqual(sourceKey(boardSpec), sourceKey(resolveSource(widgets[5], "*", CONFIG)));
    assert.equal(resolveSource(tableWidget({ source: undefined }), "*", CONFIG).missing, "source");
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
 * Answers gh's GraphQL calls with canned data, by a phrase in the document.
 * @param {Array<[string, object]>} answers The `data` to answer with, by a phrase the document holds, first match wins.
 * @returns {void}
 */
function answerGraphql(answers) {
  globalThis.herdrStub.calls = [];
  globalThis.herdrStub.exec = async (_cmd, args) => {
    const document = args.find((arg) => arg.startsWith("query="));
    const found = answers.find(([phrase]) => document?.includes(phrase));
    if (!found) return { code: 1, stdout: "", stderr: `no answer for ${document?.slice(0, 60)}` };
    return { code: 0, stdout: JSON.stringify({ data: found[1] }), stderr: "" };
  };
}

/**
 * A search or nodes result's issue or PR, with the table's fields.
 * @param {object} fields What differs.
 * @returns {object}
 */
const node = (fields) => ({
  __typename: "Issue",
  number: 1,
  title: "Issue",
  url: "https://github.com/acme/web/issues/1",
  state: "OPEN",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-02-01T00:00:00Z",
  repository: { nameWithOwner: "acme/web" },
  author: { login: "ana" },
  milestone: { title: "v2" },
  labels: { nodes: [{ name: "ui" }] },
  assignees: { nodes: [{ login: "bo" }] },
  comments: { totalCount: 4 },
  issueType: { name: "Bug" },
  issueFieldValues: { nodes: [{ name: "Major", field: { name: "Urgency" } }] },
  ...fields,
});

describe("loading a table, through data.js with gh stubbed", () => {
  it("fetches a search's first 100 with every field, and leaves the widgets' searches alone", async () => {
    const { loadOne } = await import("../mods/alp/sources.js");
    answerGraphql([
      [
        "search(type: ISSUE, query: $searchQuery, first: 100)",
        {
          viewer: { login: "ana" },
          search: {
            issueCount: 240,
            nodes: [
              node({}),
              node({
                __typename: "PullRequest",
                number: 2,
                issueType: undefined,
                issueFieldValues: undefined,
                isDraft: true,
                reviewDecision: "APPROVED",
                commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] },
                timelineItems: {
                  nodes: [
                    {
                      __typename: "PullRequestReview",
                      author: { login: "ana" },
                      state: "APPROVED",
                      submittedAt: "2026-01-02T00:00:00Z",
                    },
                    {
                      __typename: "ReviewRequestedEvent",
                      createdAt: "2026-01-03T00:00:00Z",
                      requestedReviewer: { login: "ana" },
                    },
                  ],
                },
              }),
            ],
          },
        },
      ],
    ]);
    const where = { ...SEARCH, where: { workspace: "Website" } };
    const spec = resolveSource(tableWidget({ source: where }), "*", CONFIG);
    const data = await loadOne(spec, CONFIG);
    assert.equal(data.count, 240);
    assert.match(data.url, /github\.com\/search/);
    const [issue, pr] = tableRows(data, where, CONFIG);
    assert.equal(issue.priority, "Major");
    assert.equal(issue.priorityRank, 2);
    assert.deepEqual(issue.labels, ["ui"]);
    assert.equal(issue.author, "ana");
    assert.equal(issue.comments, 4);
    assert.equal(issue.createdAt, Date.parse("2026-01-01T00:00:00Z"));
    assert.equal(pr.kind, "pr");
    assert.equal(pr.isDraft, true);
    assert.equal(pr.checks, "FAILURE");
    assert.deepEqual(reReviewOf(pr), { requestedAt: Date.parse("2026-01-03T00:00:00Z"), lastReview: "APPROVED" });
    assert.equal(reReviewOf(issue), null);
    assert.equal(globalThis.herdrStub.calls.length, 1);
  });

  it("fetches a board's items, then their fields by id in one request, with the board's page", async () => {
    const { loadOne } = await import("../mods/alp/sources.js");
    /** A board page's issue item, with its status and iteration. */
    const boardItem = (id, number, status) => ({
      id: `item-${id}`,
      status: { name: status, updatedAt: "2026-02-01T00:00:00Z" },
      iteration: { title: "Sprint 3", iterationId: "it3" },
      content: {
        __typename: "Issue",
        id: `content-${id}`,
        number,
        title: `Item ${number}`,
        url: `https://github.com/acme/web/issues/${number}`,
        state: "OPEN",
        repository: { nameWithOwner: "acme/web" },
        assignees: { nodes: [] },
        closedByPullRequestsReferences: { nodes: [] },
      },
    });
    answerGraphql([
      [
        "nodes(ids:",
        {
          owner: { projectV2: { url: "https://github.com/orgs/acme/projects/4" } },
          nodes: [
            node({ number: 5, issueFieldValues: { nodes: [] }, projectItems: boardPriority("Blocker") }),
            node({ number: 6 }),
          ],
        },
      ],
      [
        "items(first: 100",
        {
          owner: {
            projectV2: {
              id: "p",
              items: {
                totalCount: 2,
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [boardItem("a", 5, "Todo"), boardItem("b", 6, "Done")],
              },
            },
          },
        },
      ],
    ]);
    const spec = resolveSource(tableWidget({ source: BOARD }), "*", CONFIG);
    const data = await loadOne(spec, CONFIG);
    assert.equal(data.total, 2);
    assert.equal(data.url, "https://github.com/orgs/acme/projects/4?filterQuery=status%3ATodo");
    const sent = globalThis.herdrStub.calls.map(([, args]) => args.find((arg) => arg.startsWith("query=")));
    assert.equal(sent.length, 2);
    assert.match(sent[1], /nodes\(ids: \["content-a","content-b"\]\)/);
    const rows = tableRows(data, BOARD, CONFIG);
    assert.deepEqual(
      rows.map((each) => [each.number, each.status, each.iteration, each.priority, each.author]),
      [
        [5, "Todo", "Sprint 3", "Blocker", "ana"],
        [6, "Done", "Sprint 3", "Major", "ana"],
      ],
    );
  });
});

/**
 * An issue's board fields as the nodes query reads them: its value of the priority field on the
 * Website board.
 * @param {string} name The value.
 * @returns {object}
 */
function boardPriority(name) {
  return { nodes: [{ project: { number: 4, owner: { login: "acme" } }, priority: { name } }] };
}

describe("a table in the demo", () => {
  it("shows made-up rows for a search and for a board, with every column's field, without gh", async () => {
    const { demoFetcher } = await import("../mods/alp/sources.js");
    const { demoConfig } = await import("../mods/alp/demo-data.js");
    const { config } = demoConfig();
    globalThis.herdrStub.calls = [];

    const bugs = { kind: "search", query: "is:issue is:open type:Bug" };
    const searchData = await demoFetcher(resolveSource(tableWidget({ source: bugs }), "*", config), config);
    const rows = tableRows(searchData, bugs, config);
    assert.ok(rows.length >= 5, `${rows.length} made-up bugs`);
    assert.equal(searchData.count, rows.length);
    assert.ok(rows.every((each) => each.type === "Bug" && each.author && each.createdAt && each.updatedAt));
    assert.ok(rows.some((each) => each.priority));
    assert.ok(new Set(rows.map((each) => each.key)).size === rows.length, "each item once");
    const sorted = sortRows(rows, { by: "priority", dir: "asc" });
    const ranks = rows.map((each) => each.priorityRank).filter((rank) => rank >= 0);
    assert.equal(sorted[0].priorityRank, Math.min(...ranks));

    const prs = { kind: "search", query: "is:pr is:open" };
    const prData = await demoFetcher(resolveSource(tableWidget({ source: prs }), "*", config), config);
    const prRows = tableRows(prData, prs, config);
    assert.ok(prRows.some((each) => each.isDraft) && prRows.some((each) => each.checks === "FAILURE"));

    const board = { kind: "board", workspace: "Website", filter: "" };
    const boardData = await demoFetcher(resolveSource(tableWidget({ source: board }), "*", config), config);
    const boardRows = tableRows(boardData, board, config);
    assert.ok(boardRows.length > 0);
    assert.ok(boardRows.every((each) => each.status && each.author));
    assert.match(boardData.url, /projects\/4/);
    assert.equal(globalThis.herdrStub.calls.length, 0);
  });
});
