// Tests for mods/alp/widget-layout.js: the widgets' pixel sizes, the row budget, the "N more ↓"
// maths, the lines each list draws from its source's data, and the rows "fit height" asks for.
// Run with `node --test test/`.
//
// widget-layout.js reads widget-schema.js, whose config.js imports `home` and `readTextFile` from
// "herdr", which only exists inside Herdr: a resolve hook answers "herdr" with a stub first.

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { describe, it } from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier !== "herdr") return nextResolve(specifier, context);
    const source = 'export const home = () => "/nonexistent-home"; export const readTextFile = async () => null;';
    return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  },
});

const {
  FRAME,
  LINE,
  bodyHeight,
  cellHeight,
  contentRows,
  countRows,
  countValue,
  fitColumns,
  fitLines,
  issueGroups,
  issueKeeps,
  issueRowFields,
  linesHeight,
  listLayout,
  longestInStatus,
  MILESTONE,
  milestoneLayout,
  milestonePick,
  milestoneView,
  moreWords,
  prRows,
  repoRows,
  oneMilestone,
  rowBudget,
  rowChips,
  rowsForBody,
  SPAN_PX,
  scopeRepo,
  spanOf,
  tileBeside,
  sourceWorkspace,
  statLines,
  statValues,
  statusOrder,
  tileLines,
  todaySections,
  typeCounts,
} = await import("../mods/alp/widget-layout.js");
const dragSums = await import("../mods/alp/dashboard-drag.js");
const { TILE, TILE_ROWS_MAX, runsLines, tileHeightFor, tileInside, tileRows } =
  await import("../mods/alp/tile-layout.js");

/**
 * Plain rows, as a PR list's lines.
 * @param {number} count How many.
 * @returns {{ kind: string }[]}
 */
const rows = (count) => Array.from({ length: count }, () => ({ kind: "row" }));

/**
 * A workspace with what the lists read.
 * @param {object} fields What differs.
 * @returns {object} The workspace.
 */
const workspace = (fields) => ({
  name: "Website",
  repo: "acme/web",
  board: { owner: "acme", number: 1 },
  statuses: ["Todo", "In Progress", "In Review", "Done"],
  ...fields,
});

/** What Alp guesses Website's statuses mean: Todo not started, Done done, the two between in flight. */
const IN_FLIGHT = ["In Progress", "In Review"];

const WEB = workspace({});
const CORE = workspace({ name: "Core", repo: "acme/core", board: null, statuses: [] });
const CONFIG = { workspaces: [WEB, CORE], account: { folders: {} } };

describe("sizes", () => {
  it("a cell is its rows and the gaps between them", () => {
    assert.equal(cellHeight(1), 66);
    assert.equal(cellHeight(2), 142);
    assert.equal(cellHeight(6), 446);
  });

  it("a body is the cell less the frame and the header", () => {
    // The header is a small button's height (ui.js Button "sm"), 8 over the body.
    assert.equal(FRAME.header, 24);
    assert.equal(bodyHeight(2), 142 - 2 * 12 - 24 - 8);
    assert.equal(bodyHeight(2), 86);
    assert.equal(bodyHeight(3), 162);
  });

  it("rowsForBody is the fewest rows whose body holds a height", () => {
    for (const h of [1, 2, 3, 4, 5, 6]) {
      assert.equal(rowsForBody(bodyHeight(h)), h, `body of ${h}`);
      if (h > 1) assert.equal(rowsForBody(bodyHeight(h - 1) + 1), h, `just over ${h - 1}`);
    }
  });
});

describe("the row budget", () => {
  it("counts the rows that show above the footer, and without one", () => {
    assert.deepEqual(
      [2, 3, 4, 5, 6].map((h) => rowBudget(h)),
      [2, 4, 7, 9, 12],
    );
    assert.deepEqual(
      [2, 3, 4, 5, 6].map((h) => rowBudget(h, { footer: false })),
      [2, 5, 8, 10, 13],
    );
  });

  it("agrees with fitLines on plain rows", () => {
    for (const h of [2, 3, 4, 5, 6]) {
      const all = rowBudget(h, { footer: false });
      assert.deepEqual(fitLines(rows(all), bodyHeight(h)), { shown: all, more: 0, footer: false });
      const budget = rowBudget(h);
      assert.deepEqual(fitLines(rows(all + 5), bodyHeight(h)), { shown: budget, more: all + 5 - budget, footer: true });
    }
  });
});

describe("N more", () => {
  it("says how many rows are below", () => {
    assert.equal(moreWords(5), "5 more ↓");
    assert.equal(moreWords(0), "");
  });

  it("counts rows, not group headings, below the ones that show", () => {
    const lines = [{ kind: "heading" }, ...rows(3), { kind: "heading" }, ...rows(4)];
    const fit = fitLines(lines, bodyHeight(3));
    assert.equal(fit.footer, true);
    const hidden = lines.slice(fit.shown);
    assert.equal(fit.more, hidden.filter((line) => line.kind === "row").length);
    assert.ok(linesHeight(lines.slice(0, fit.shown)) <= bodyHeight(3) - LINE.footer - LINE.gap);
  });

  it("a band of its own height counts as a line, not a row", () => {
    const lines = [{ kind: "band", px: 16 }, ...rows(2)];
    assert.equal(linesHeight(lines), 16 + 2 * LINE.row + 2 * LINE.gap);
    assert.deepEqual(fitLines(lines, 1000), { shown: 3, more: 0, footer: false });
  });

  it("columns share one footer that counts every column's hidden rows", () => {
    const fit = fitColumns([rows(10), rows(2), rows(7)], bodyHeight(3));
    const budget = rowBudget(3);
    assert.deepEqual(fit.shown, [budget, 2, budget]);
    assert.equal(fit.more, 10 - budget + 7 - budget);
    assert.deepEqual(fitColumns([rows(3), rows(5)], bodyHeight(3)), { shown: [3, 5], more: 0, footer: false });
  });
});

describe("PR lists", () => {
  it("sort by the widget's sort", () => {
    const data = {
      rows: [
        { number: 1, updatedAt: 2 },
        { number: 2, updatedAt: 3 },
        { number: 3, updatedAt: 1 },
      ],
    };
    assert.deepEqual(
      prRows(data, { sort: "updated" }).map((pr) => pr.number),
      [2, 1, 3],
    );
    assert.deepEqual(
      prRows(data, { sort: "oldest" }).map((pr) => pr.number),
      [3, 1, 2],
    );
    assert.deepEqual(
      prRows(data, { sort: "created" }).map((pr) => pr.number),
      [1, 2, 3],
    );
  });
});

describe("issue lists", () => {
  const search = {
    rows: [
      { kind: "issue", repo: "acme/web", number: 1, workspace: "Website", status: "In Progress" },
      { kind: "issue", repo: "acme/web", number: 2, workspace: "Website", status: "Done" },
      { kind: "issue", repo: "acme/web", number: 3, workspace: "Website", status: "Todo" },
      { kind: "issue", repo: "acme/core", number: 4, workspace: null, status: null, milestone: "0.2" },
    ],
  };

  it("group a search by status in the workspaces' order, each board's not started and done left out", () => {
    const widget = { type: "issueList", show: { groupBy: "status" } };
    const { groups, hidden, total } = issueGroups(widget, search, { config: CONFIG });
    assert.deepEqual(
      groups.map((group) => [group.title, group.items.map((item) => item.number)]),
      [
        ["In Progress", [1]],
        ["No status", [4]],
      ],
    );
    assert.equal(hidden, 2);
    assert.equal(total, 4);
  });

  it("hide the groups the widget names in place of the guessed ones", () => {
    const widget = { type: "issueList", show: { groupBy: "status", hideGroups: ["Todo"] } };
    const { groups } = issueGroups(widget, search, { config: CONFIG });
    assert.deepEqual(
      groups.map((group) => group.title),
      ["In Progress", "Done", "No status"],
    );
  });

  it("group by milestone and leave one heading-less group for none", () => {
    const byMilestone = issueGroups({ type: "issueList", show: { groupBy: "milestone" } }, search, { config: CONFIG });
    assert.deepEqual(
      byMilestone.groups.map((group) => group.title),
      ["0.2", "No milestone"],
    );
    const flat = issueGroups({ type: "issueList", show: { groupBy: null } }, search, { config: CONFIG });
    assert.equal(flat.groups.length, 1);
    assert.equal(flat.groups[0].title, null);
    assert.equal(flat.groups[0].items.length, 4);
  });

  it("Team in flight keeps a board's open issues in its in-flight statuses", () => {
    const board = {
      items: [
        { kind: "issue", number: 1, status: "Todo", state: "OPEN", assignees: [] },
        { kind: "issue", number: 2, status: "In Review", state: "OPEN", assignees: [{ login: "lena-k" }] },
        { kind: "issue", number: 3, status: "In Progress", state: "OPEN", assignees: [] },
        { kind: "issue", number: 4, status: "In Progress", state: "OPEN", type: "Epic", assignees: [] },
        { kind: "issue", number: 5, status: "In Review", state: "CLOSED", assignees: [] },
        { kind: "pr", number: 6, status: "In Review", state: "OPEN", assignees: [] },
      ],
    };
    const widget = { type: "issueList", preset: "inFlight", source: { kind: "board", filter: "" }, show: {} };
    const { groups, hidden, board: isBoard } = issueGroups(widget, board, { config: CONFIG, workspace: WEB });
    assert.equal(isBoard, true);
    assert.deepEqual(
      groups.map((group) => [group.title, group.items.map((item) => item.number)]),
      [
        ["In Progress", [3, 4]],
        ["In Review", [2]],
      ],
    );
    assert.equal(hidden, 3);
    // Its excluded types, as its Show names them.
    const epics = issueGroups({ ...widget, show: { excludeTypes: ["Epic"] } }, board, {
      config: CONFIG,
      workspace: WEB,
    });
    assert.equal(epics.hidden, 4);
  });

  it("Team in flight reads its statuses and excluded types from its Show, the board's guessed ones when left out", () => {
    const board = {
      items: [
        { kind: "issue", number: 1, status: "Todo", state: "OPEN", assignees: [] },
        { kind: "issue", number: 2, status: "In Review", state: "OPEN", assignees: [] },
        { kind: "issue", number: 3, status: "In Progress", state: "OPEN", type: "Bug", assignees: [] },
        { kind: "issue", number: 4, status: "In Progress", state: "OPEN", type: "Epic", assignees: [] },
      ],
    };
    const source = { kind: "board", filter: "" };
    const titles = (show) =>
      issueGroups({ type: "issueList", preset: "inFlight", source, show }, board, {
        config: CONFIG,
        workspace: WEB,
      }).groups.map((group) => [group.title, group.items.map((item) => item.number)]);
    const fallback = titles({ excludeTypes: ["Epic"] });
    assert.deepEqual(fallback, [
      ["In Progress", [3]],
      ["In Review", [2]],
    ]);
    // The preset's own Show, as presetWidget fills it from the board's statuses, draws the same.
    assert.deepEqual(titles({ statuses: IN_FLIGHT, excludeTypes: ["Epic"] }), fallback);
    assert.deepEqual(titles({ statuses: ["In Review", "Todo"], excludeTypes: [] }), [
      ["In Review", [2]],
      ["Todo", [1]],
    ]);
    assert.deepEqual(titles({ statuses: null, excludeTypes: ["Bug"], groupBy: null }), [[null, [1, 2, 4]]]);
    assert.deepEqual(issueKeeps({ type: "issueList", show: {} }, WEB), {
      statuses: null,
      excludeTypes: [],
      sort: null,
    });
  });

  it("Team in flight puts the longest in their status first", () => {
    const item = (number, status, since) => ({ kind: "issue", number, status, state: "OPEN", since, assignees: [] });
    const board = {
      items: [
        item(1, "In Progress", 3000),
        item(2, "In Progress", null),
        item(3, "In Progress", 1000),
        item(4, "In Review", 2000),
        item(5, "In Progress", 2000),
      ],
    };
    const numbers = (widget) =>
      issueGroups(widget, board, { config: CONFIG, workspace: WEB }).groups.map((group) =>
        group.items.map((each) => each.number),
      );
    const source = { kind: "board", filter: "" };
    // Its preset's Show, and a Team in flight saved before Show carried the sort.
    const preset = { statuses: IN_FLIGHT, excludeTypes: [], sort: "inStatus" };
    assert.deepEqual(numbers({ type: "issueList", preset: "inFlight", source, show: preset }), [[3, 5, 1, 2], [4]]);
    assert.deepEqual(numbers({ type: "issueList", preset: "inFlight", source, show: {} }), [[3, 5, 1, 2], [4]]);
    assert.deepEqual(numbers({ type: "issueList", preset: "inFlight", source, show: { ...preset, sort: null } }), [
      [1, 2, 3, 5],
      [4],
    ]);
    assert.deepEqual(longestInStatus([{ since: null }, { since: 5 }, {}]), [{ since: 5 }, { since: null }, {}]);
  });

  it("group a board's items by assignee, each under everyone on it", () => {
    const board = {
      items: [
        { number: 1, assignees: [{ login: "mara" }, { login: "lena" }] },
        { number: 2, assignees: [] },
      ],
    };
    const widget = { type: "issueList", source: { kind: "board", filter: "" }, show: { groupBy: "assignee" } };
    const { groups } = issueGroups(widget, board, { config: CONFIG, workspace: WEB });
    assert.deepEqual(
      groups.map((group) => [group.title, group.items.map((item) => item.number)]),
      [
        ["mara", [1]],
        ["lena", [1]],
        ["Unassigned", [2]],
      ],
    );
  });

  it("spread their groups as columns at 4 columns only", () => {
    const widget = { type: "issueList", show: { groupBy: "status", hideGroups: ["Done"] } };
    const result = { data: search };
    assert.equal(listLayout(widget, result, 2, 3, { config: CONFIG }).columns.length, 1);
    const wide = listLayout(widget, result, 4, 3, { config: CONFIG });
    assert.equal(wide.columns.length, 3);
    assert.deepEqual(
      wide.columns.map((lines) => lines.map((line) => line.kind)),
      [
        ["heading", "row"],
        ["heading", "row"],
        ["heading", "row"],
      ],
    );
  });

  it("give a row in a narrow column a second line for its chips, and count it", () => {
    const widget = { type: "issueList", show: { groupBy: "status", hideGroups: [], rows: ["faces", "pr", "type"] } };
    const data = {
      query: "is:issue is:open assignee:@me",
      rows: [
        {
          kind: "issue",
          repo: "acme/web",
          number: 1,
          status: "Todo",
          type: "Task",
          assignees: [],
          workspace: "Website",
        },
        { kind: "issue", repo: "acme/web", number: 2, status: "In Progress", assignees: [], workspace: "Website" },
      ],
    };
    // On All repos the rows are in several repositories: #1 has its type and repository below.
    const wide = listLayout(widget, { data }, 4, 3, { config: CONFIG });
    assert.deepEqual(
      wide.columns.map((lines) => lines.map((line) => line.px ?? null)),
      [
        [null, LINE.tallRow],
        [null, LINE.tallRow],
      ],
    );
    // On the workspace, #2 has nothing left to put below and stays one line.
    const own = listLayout(widget, { data }, 4, 3, { config: CONFIG, workspace: WEB });
    assert.deepEqual(
      own.columns.map((lines) => lines.map((line) => line.px ?? null)),
      [
        [null, LINE.tallRow],
        [null, null],
      ],
    );
    // 2 and 3 columns keep their one-line rows.
    for (const w of [2, 3]) {
      assert.ok(listLayout(widget, { data }, w, 3, { config: CONFIG }).columns[0].every((line) => !line.px));
    }
    assert.equal(linesHeight(wide.columns[0]), LINE.heading + LINE.gap + LINE.tallRow);
    assert.equal(contentRows({ ...widget, w: 4, h: 2 }, { data }, 4, { config: CONFIG }), 2);
  });

  it("put every chip but the faces under the title in a narrow column, less those it doesn't need", () => {
    const issue = {
      repo: "acme/web",
      type: "Bug",
      milestone: "v2.4",
      status: "Todo",
      priority: "P1",
      assignees: [{ login: "mara" }, { login: "lena" }],
      prs: [{ number: 5 }, { number: 6 }],
    };
    const fields = { compact: ["faces", "pr"], spread: ["faces", "pr", "type", "repo", "milestone"], homeRepo: null };
    assert.deepEqual(rowChips(issue, fields, 2), { faces: 1, lead: [], chips: ["pr"], below: false });
    assert.deepEqual(rowChips(issue, fields, 3), {
      faces: 2,
      lead: ["type"],
      chips: ["repo", "milestone", "pr"],
      below: false,
    });
    assert.deepEqual(rowChips(issue, fields, 1, true), {
      faces: 1,
      lead: [],
      chips: ["type", "repo", "milestone", "pr"],
      below: true,
    });
    const scoped = { ...fields, homeRepo: "acme/web", oneMilestone: true };
    assert.deepEqual(rowChips(issue, scoped, 1, true).chips, ["type", "pr"]);
    // A milestone its filter keeps still shows on a one-line row.
    assert.deepEqual(rowChips(issue, scoped, 3).chips, ["milestone", "pr"]);
    assert.equal(rowChips({ ...issue, type: null, prs: [] }, scoped, 1, true).below, false);
  });

  it("know the repository a scope is in and a filter that keeps one milestone", () => {
    const search = (query, where) => ({ type: "issueList", source: { kind: "search", query, where } });
    assert.equal(scopeRepo(search("is:open"), { query: "repo:acme/web is:open" }, { config: CONFIG }), "acme/web");
    assert.equal(scopeRepo(search("is:open"), { query: "repo:acme/web repo:acme/core" }, { config: CONFIG }), null);
    assert.equal(scopeRepo(search("is:open", "all"), { query: "is:open" }, { config: CONFIG }), null);
    assert.equal(scopeRepo(search("is:open"), { query: "is:open" }, { config: CONFIG, workspace: CORE }), "acme/core");
    assert.equal(scopeRepo(search("is:open", { workspace: "Core" }), {}, { config: CONFIG }), "acme/core");
    const picked = { ...CONFIG, account: { repos: ["acme/web", "acme/old"], exclude: ["acme/old"] } };
    assert.equal(scopeRepo(search("is:open", "all"), { query: "is:open" }, { config: picked }), "acme/web");
    const board = { type: "issueList", source: { kind: "board", filter: "" } };
    assert.equal(scopeRepo(board, { items: [] }, { config: CONFIG, workspace: WEB }), "acme/web");
    assert.equal(oneMilestone("milestone:v2.4 is:open"), true);
    assert.equal(oneMilestone('milestone:"v2 beta"'), true);
    assert.equal(oneMilestone("milestone:v2.4,v2.5"), false);
    assert.equal(oneMilestone("-milestone:v2.4"), false);
    assert.equal(oneMilestone(undefined), false);
  });

  it("read a saved filter's Where, board and search for a widget on it", () => {
    const filters = [
      { id: "fcore", name: "Core bugs", returns: "issues", query: "is:issue is:open", where: { workspace: "Core" } },
      { id: "fweb", name: "Web v2.4", returns: "items", board: { filter: "milestone:v2.4", workspace: "Website" } },
    ];
    const config = { ...CONFIG, filters };
    const onCore = { type: "issueList", source: { filter: "fcore" } };
    const onWeb = { type: "issueList", source: { filter: "fweb" } };
    assert.equal(sourceWorkspace(onCore, { config }), CORE);
    assert.equal(scopeRepo(onCore, {}, { config }), "acme/core");
    // The filter's board is Website's, whichever workspace is shown.
    assert.equal(sourceWorkspace(onWeb, { config, workspace: CORE }), WEB);
    assert.equal(scopeRepo(onWeb, { items: [] }, { config, workspace: CORE }), "acme/web");
    const fields = issueRowFields(onWeb, { items: [] }, { config, workspace: CORE });
    assert.equal(fields.homeRepo, "acme/web");
    assert.equal(fields.oneMilestone, true, "the board filter keeps one milestone");
    assert.equal(issueRowFields(onCore, {}, { config }).oneMilestone, false);
    // A filter that is gone reads as no source: the shown workspace.
    const gone = { type: "issueList", source: { filter: "nope" } };
    assert.equal(sourceWorkspace(gone, { config, workspace: CORE }), CORE);
    // An inline board filter whose text is a filter's id is the Board's text, not that filter.
    const inline = { type: "issueList", source: { kind: "board", filter: "fweb" } };
    assert.equal(sourceWorkspace(inline, { config, workspace: CORE }), CORE);
    assert.equal(issueRowFields(inline, { items: [] }, { config, workspace: CORE }).homeRepo, "acme/core");
  });

  it("put the last error's line over the rows they kept", () => {
    const widget = { type: "prList", show: {} };
    const layout = listLayout(widget, { data: { rows: [{ number: 1 }] }, error: "Bad credentials" }, 2, 3);
    assert.deepEqual(
      layout.columns[0].map((line) => line.kind),
      ["band", "row"],
    );
  });
});

describe("milestones", () => {
  const data = {
    next: "v2.4",
    noMilestone: { count: 3 },
    list: [
      { title: "v2.3", overdue: true, total: 1, closed: 0, byStatus: { Todo: 1 }, byType: [] },
      {
        title: "v2.4",
        total: 4,
        closed: 1,
        byStatus: { Done: 1, Todo: 2, "In Progress": 1 },
        byType: [
          { type: "Bug", total: 3, closed: 1 },
          { type: "Story", total: 1, closed: 0 },
        ],
      },
    ],
  };

  it("read the source's pick: next, a title, or none", () => {
    assert.equal(milestonePick({ source: { kind: "milestone" } }), null);
    assert.equal(milestonePick({ source: { kind: "milestone", pick: "next" } }), null);
    assert.equal(milestonePick({ source: { kind: "milestone", pick: "" } }), "");
    assert.equal(milestonePick({ source: { kind: "milestone", pick: "v2.3" } }), "v2.3");
    assert.equal(milestonePick({ source: { kind: "milestone", pick: "v2.3" } }, null), null);
  });

  it("show the next one, or the one picked", () => {
    const next = milestoneView(data, null);
    assert.equal(next.state, "shown");
    assert.equal(next.shown.title, "v2.4");
    assert.equal(next.next.title, "v2.4");
    assert.equal(milestoneView(data, "v2.3").shown.title, "v2.3");
    assert.equal(milestoneView(data, "gone").shown.title, "v2.4");
  });

  it("show No milestone's parts, or wait for them", () => {
    const parts = { openCount: 3, byStatus: { Todo: 3 }, byType: [] };
    const none = milestoneView(parts, "");
    assert.equal(none.state, "shown");
    assert.equal(none.shown.none, true);
    assert.equal(milestoneView(data, "").state, "none-loading");
    assert.equal(milestoneView(data, "", { parts }).shown.none, true);
  });

  it("say when there is nothing to show", () => {
    assert.equal(milestoneView({ list: [], next: null, noMilestone: { count: 0 } }, null).state, "no-milestones");
    assert.equal(milestoneView({ list: [data.list[0]], next: null, noMilestone: { count: 0 } }, null).state, "no-next");
  });

  it("count issues by type, closed of total, the most first, and none without types", () => {
    const issue = (type, closed = false) => ({ type, closed });
    const issues = [
      issue("Task", true),
      issue("Bug"),
      issue("Bug", true),
      issue("Story"),
      issue(null, true),
      issue("Bug"),
      issue("Story", true),
    ];
    assert.deepEqual(typeCounts(issues), [
      { type: "Bug", total: 3, closed: 1 },
      { type: "Story", total: 2, closed: 1 },
      { type: "Task", total: 1, closed: 1 },
    ]);
    assert.deepEqual(typeCounts([issue(null), issue(undefined)]), []);
    assert.deepEqual(typeCounts(undefined), []);
  });

  it("order By status as the board does, then the others, those with issues only", () => {
    assert.deepEqual(statusOrder({ Done: 2, QA: 0, Todo: 1, Odd: 1 }, ["Todo", "QA", "Done"]), ["Todo", "Done", "Odd"]);
    assert.deepEqual(statusOrder(undefined, ["Todo"]), []);
  });

  it("lay out Progress and By status at 2 rows, and By type with section titles from 3", () => {
    const v24 = data.list[1];
    const statuses = ["Todo", "In Progress", "Done"];
    const small = milestoneLayout(v24, 2, statuses);
    assert.equal(small.titled, false);
    assert.deepEqual(small.statuses, ["Todo", "In Progress", "Done"]);
    assert.deepEqual(small.types, []);
    const progress = MILESTONE.line + MILESTONE.lineGap + MILESTONE.progress;
    const status = MILESTONE.status + MILESTONE.chipsGap + MILESTONE.chips;
    assert.equal(small.height, progress + MILESTONE.sectionGap + status);
    assert.ok(small.height <= bodyHeight(2), "2×2 holds Progress and By status");
    const tall = milestoneLayout(v24, 3, statuses);
    assert.equal(tall.titled, true);
    assert.deepEqual(
      tall.types.map((each) => each.type),
      ["Bug", "Story"],
    );
    const titled = MILESTONE.line + MILESTONE.lineGap + MILESTONE.status;
    const types = MILESTONE.line + 2 * (MILESTONE.typeGap + MILESTONE.type);
    assert.equal(tall.height, progress + titled + types + 2 * MILESTONE.titledGap);
    // Three types fit 3 rows, as the design draws v2.4 (Bug, Story, Task).
    const three = { ...v24, byType: [...v24.byType, { type: "Task", total: 1, closed: 0 }] };
    assert.ok(milestoneLayout(three, 3, statuses).height <= bodyHeight(3));
    // Without issue types By type is left out.
    assert.deepEqual(milestoneLayout({ ...v24, byType: [] }, 3, statuses).types, []);
  });

  it("lay out No milestone as its count, then its statuses and types", () => {
    const none = { none: true, openCount: 6, byStatus: { Todo: 4, Backlog: 2 }, byType: [{ type: "Bug", total: 2 }] };
    const layout = milestoneLayout(none, 3, ["Backlog", "Todo"]);
    assert.deepEqual(layout.statuses, ["Backlog", "Todo"]);
    assert.equal(layout.types.length, 1);
    const titled = MILESTONE.line + MILESTONE.lineGap + MILESTONE.status;
    const types = MILESTONE.line + MILESTONE.typeGap + MILESTONE.type;
    assert.equal(layout.height, MILESTONE.line + titled + types + 2 * MILESTONE.titledGap);
  });

  it("at 1 column, are narrow and wrap the status chips two to a line", () => {
    const v24 = data.list[1];
    const statuses = ["Todo", "In Progress", "Done"];
    const wide = milestoneLayout(v24, 2, statuses, 2);
    const narrow = milestoneLayout(v24, 2, statuses, 1);
    assert.equal(wide.narrow, false);
    assert.equal(narrow.narrow, true);
    assert.equal(milestoneLayout(v24, 2, statuses).narrow, false, "2 columns by default");
    // Three statuses take two chip lines at 1 column, one at 2.
    assert.equal(narrow.height - wide.height, MILESTONE.chips + MILESTONE.chipsGap);
    // From 3 rows the counts are one line in the section's title: no chips to wrap.
    assert.equal(milestoneLayout(v24, 3, statuses, 1).height, milestoneLayout(v24, 3, statuses, 2).height);
  });

  it("fit their height to their bars: 2 rows, and 3 once By type comes in", () => {
    const widget = { type: "milestone", w: 2, h: 2, source: { kind: "milestone" } };
    const config = { workspaces: [{ name: "Website", repo: "acme/web", statuses: ["Todo", "In Progress", "Done"] }] };
    const context = { config, workspace: config.workspaces[0] };
    const bare = { ...data, list: data.list.map((each) => ({ ...each, byType: [] })) };
    assert.equal(contentRows(widget, { data: bare }, 2, context), 2);
    assert.equal(contentRows(widget, { data }, 2, context), 3);
    const many = {
      ...data,
      list: [{ ...data.list[1], byType: ["A", "B", "C", "D", "E"].map((type) => ({ type, total: 1, closed: 0 })) }],
    };
    assert.equal(contentRows(widget, { data: many }, 2, context), 4);
    assert.equal(contentRows(widget, undefined, 2, context), 2);
  });
});

describe("Today and the Repository list", () => {
  it("Today's sections keep the dock's order, and done items go with done: hide", () => {
    const items = [
      { id: "a", kind: "issue", done: false },
      { id: "b", kind: "todo", done: true },
      { id: "c", kind: "pr", done: false },
      { id: "d", kind: "todo", done: false },
    ];
    assert.deepEqual(
      todaySections(items, {}).map((section) => [section.title, section.items.map((item) => item.id)]),
      [
        ["Todos", ["b", "d"]],
        ["PRs", ["c"]],
        ["Issues", ["a"]],
      ],
    );
    assert.deepEqual(
      todaySections(items, { done: "hide", sections: ["todos", "issues"] }).map((section) => [
        section.title,
        section.items.length,
      ]),
      [
        ["Todos", 1],
        ["Issues", 1],
      ],
    );
  });

  it("repositories go most recently pushed first, optionally only those with open work", () => {
    const data = {
      repos: [
        { repo: "a", pushedAt: 1, issues: 0, prs: 0 },
        { repo: "b", pushedAt: 3, issues: 2, prs: 0 },
        { repo: "c", pushedAt: 2, issues: 0, prs: 1 },
      ],
    };
    assert.deepEqual(
      repoRows(data, false).map((repo) => repo.repo),
      ["b", "c", "a"],
    );
    assert.deepEqual(
      repoRows(data, true).map((repo) => repo.repo),
      ["b", "c"],
    );
  });

  it("the table at 4 columns has a heading line over its rows", () => {
    const widget = { type: "repoList", show: {} };
    const result = { data: { repos: [{ repo: "a", issues: 1 }] } };
    assert.deepEqual(
      listLayout(widget, result, 4, 3).columns[0].map((line) => line.kind),
      ["heading", "row"],
    );
    assert.deepEqual(
      listLayout(widget, result, 2, 3).columns[0].map((line) => line.kind),
      ["row"],
    );
  });
});

describe("a widget's span: how wide it is on screen", () => {
  const { cellBox, columnWidth } = dragSums;

  /**
   * A widget's span on a grid this wide.
   * @param {number} w Its columns.
   * @param {number} columns The grid's columns.
   * @param {number} gridPx The grid's width, unzoomed.
   * @returns {number}
   */
  const span = (w, columns, gridPx) => spanOf(cellBox({ x: 0, y: 0, w, h: 1 }, columnWidth(gridPx, columns)).width);

  it("is today's quarters at the 960 px edge: 3, 6, 9 and 12 of 12 span 1 to 4", () => {
    assert.ok(Math.abs(SPAN_PX - 223.5) < 1e-9);
    assert.deepEqual(
      [2, 3, 5, 6, 9, 12].map((w) => span(w, 12, 924)),
      [1, 1, 1, 2, 3, 4],
    );
    assert.equal(spanOf(0), 1);
  });

  it("follows the pixels, not the columns: a half-row card is roomy wide and compact on a narrow tab", () => {
    // Half the row at 960 px spans 2; half of a 6-column grid at 700 px (3 of 6) spans 1.
    assert.equal(span(6, 12, 924), 2);
    assert.equal(span(3, 6, 664), 1);
    // A 9-of-12 card on a very wide tab is as wide as the whole row at 960 px.
    assert.equal(span(9, 12, 1364), 4);
  });

  it("chooses a Count card's rows beside its number and a Milestone's short words by span", () => {
    // A 1-row tile lists its rows beside its number from span 2: half the row at 960 px, not
    // half of a 6-column grid at 700 px.
    assert.equal(tileBeside(span(6, 12, 924), 1), true);
    assert.equal(tileBeside(span(3, 6, 664), 1), false);
    assert.equal(tileBeside(span(12, 12, 924), 2), false, "from 2 rows they go under it");
    const shown = { closed: 1, total: 4, byStatus: { Todo: 2, Done: 1, Doing: 1 } };
    const statuses = ["Todo", "Doing", "Done"];
    assert.equal(milestoneLayout(shown, 2, statuses, span(6, 12, 924)).narrow, false);
    assert.equal(milestoneLayout(shown, 2, statuses, span(3, 6, 664)).narrow, true);
  });
});

describe("number tiles", () => {
  it("add up to one grid row exactly: label, number and line, or a Count card's label and number", () => {
    assert.equal(tileInside(1), cellHeight(1) - 2 * TILE.padY - 2 * TILE.border);
    assert.equal(TILE.label + TILE.value + TILE.line, tileInside(1));
    assert.ok(TILE.label + TILE.count <= tileInside(1), "a Count card's 36 px number fits under its label");
    // Small words get boxes 16 px high or more, so nothing in them is cut.
    for (const box of [TILE.label, TILE.line, TILE.row]) assert.ok(box >= 16);
  });

  it("fit no lines under the number at 1 row, and more with each row", () => {
    assert.equal(tileRows(1), 0);
    assert.deepEqual([2, 3, 4, 5, 6].map(tileRows), [4, 8, 12, 16, 20]);
    assert.equal(TILE_ROWS_MAX, tileRows(6));
    // The lines tileRows counts fit the tile's inside, under its label, number and line.
    for (const h of [2, 3, 4, 5, 6]) {
      const lines = tileRows(h);
      const used = TILE.label + TILE.value + TILE.line + TILE.moreGap + lines * TILE.row + (lines - 1) * TILE.rowGap;
      assert.ok(used <= tileInside(h), `${h} rows high`);
    }
  });

  it("need the fewest rows that hold their lines", () => {
    assert.equal(tileHeightFor(0), 1);
    assert.equal(tileHeightFor(1), 2);
    assert.equal(tileHeightFor(4), 2);
    assert.equal(tileHeightFor(5), 3);
    assert.equal(tileHeightFor(20), 6);
  });

  it("give an Action process's Last runs the lines its strip takes", () => {
    assert.equal(runsLines(), 3);
    assert.ok(runsLines() * (TILE.row + TILE.rowGap) >= TILE.runs + TILE.rowGap);
  });

  it("count a Statistics chart's lines: a bar per value, or the stacked bar over its legend", () => {
    assert.equal(statLines({ chart: "bars" }, 5, 2), 5);
    assert.equal(statLines({ chart: "stacked" }, 5, 2), 4, "the bar, then 3 legend rows in 2 columns");
    assert.equal(statLines({ chart: "stacked" }, 5, 1), 6, "one column at 1 wide");
    assert.equal(statLines({ chart: "stacked" }, 0, 2), 0);
  });

  it("count a search's count, or on a board filter every item it matches", () => {
    assert.equal(countValue({ count: 7, query: "is:open" }), 7);
    // A board's result: `total` is every item the filter matched, past the pages read.
    assert.equal(countValue({ filter: "status:Todo", total: 612, items: [{ kind: "issue" }] }), 612);
    assert.equal(countValue({ count: 0, total: 9 }), 0, "a count of 0 is a count");
    assert.equal(countValue(undefined), 0);
    const board = { filter: "status:Todo", total: 3, items: [{ number: 1 }, { number: 2 }, { number: 3 }] };
    assert.equal(tileLines({ type: "count", w: 1, h: 1, show: {} }, board), 3);
  });

  it("list a Count card's rows oldest or newest first: a board's by their time in status", () => {
    const search = {
      count: 2,
      rows: [
        { number: 1, updatedAt: 200 },
        { number: 2, updatedAt: 100 },
      ],
    };
    assert.deepEqual(
      countRows(search, "oldest").map((row) => [row.number, row.at]),
      [
        [2, 100],
        [1, 200],
      ],
    );
    const board = {
      total: 3,
      items: [
        { kind: "issue", number: 1, since: 300 },
        { kind: "pr", number: 2, since: 100 },
        { kind: "draft", number: null, since: null },
      ],
    };
    assert.deepEqual(
      countRows(board, "newest").map((row) => [row.number, row.at]),
      [
        [1, 300],
        [2, 100],
        [null, null],
      ],
    );
    assert.deepEqual(countRows(null, "oldest"), []);
  });

  it("draw a Statistics card's values in the field's order, or the most first", () => {
    const data = { counts: { P0: 1, P1: 0, P2: 3, Unset: 5 }, order: ["P0", "P1", "P2", "Unset"] };
    assert.deepEqual(statValues(data, {}), ["P0", "P2", "Unset"]);
    assert.deepEqual(statValues(data, { order: "count" }), ["P2", "P0", "Unset"]);
    assert.deepEqual(statValues(null, {}), []);
  });
});

describe("contentRows (fit height)", () => {
  it("fits a Count card to the rows it counts, 20 at most, and one row with nothing to list", () => {
    const count = (n, show = {}) => contentRows({ type: "count", w: 1, h: 1, show }, { data: { count: n } });
    assert.equal(count(0), 1);
    assert.equal(count(4), 2);
    assert.equal(count(5), 3);
    assert.equal(count(500), 6);
    assert.equal(count(5, { wide: "none" }), 1);
    assert.equal(tileHeightFor(tileLines({ type: "count", show: {} }, { count: 500 })), 6);
  });

  it("fits a Statistics card to a bar per value, or to its stacked bar and legend", () => {
    const widget = { type: "statistics", w: 1, h: 1, show: {} };
    const data = {
      total: 9,
      counts: { P0: 1, P1: 0, P2: 3, P3: 4, Unset: 1, P4: 2 },
      order: ["P0", "P1", "P2", "P3", "P4", "Unset"],
    };
    assert.equal(tileLines(widget, data), 5);
    assert.equal(contentRows(widget, { data }), 3);
    assert.equal(contentRows(widget, { data: { total: 0, counts: {}, order: [] } }), 1);
    const stacked = { ...widget, show: { chart: "stacked" } };
    assert.equal(tileLines(stacked, data, 2), 4, "the bar and 3 rows of a 2-column legend");
    assert.equal(contentRows(stacked, { data }, 2), 2);
    assert.equal(contentRows(stacked, { data }, 1), 3, "one legend column at 1 wide");
  });

  it("fits an Action process to its checks over Last runs, and a red-branches one to its branches", () => {
    const run = { overall: "success", checks: [{ name: "a" }] };
    assert.equal(contentRows({ type: "action", w: 1, h: 1, source: { kind: "workflow" } }, { data: run }), 2);
    const two = { ...run, checks: [{ name: "a" }, { name: "b" }] };
    assert.equal(contentRows({ type: "action", w: 1, h: 1, source: { kind: "workflow" } }, { data: two }), 3);
    const five = { ...run, checks: Array.from({ length: 5 }, (_, n) => ({ name: `c${n}` })) };
    assert.equal(contentRows({ type: "action", w: 2, h: 2, source: { kind: "workflow" } }, { data: five }), 3);
    const repos = [{ checks: "FAILURE" }, { checks: "SUCCESS" }, { checks: "ERROR" }];
    assert.equal(contentRows({ type: "action", w: 1, h: 1, source: { kind: "branches" } }, { data: { repos } }), 2);
    assert.equal(contentRows({ type: "action", w: 1, h: 1, source: { kind: "workflow" } }, { data: null }), 1);
  });

  it("is the smallest height while loading or failed", () => {
    assert.equal(contentRows({ type: "prList", w: 2, h: 4 }, undefined), 2);
    assert.equal(contentRows({ type: "prList", w: 2, h: 4 }, { error: "nope" }), 2);
  });

  it("is the rows a list's lines need, its smallest height at least", () => {
    const widget = { type: "prList", w: 2, h: 2, show: {} };
    const result = (count) => ({ data: { rows: Array.from({ length: count }, (_, number) => ({ number })) } });
    assert.equal(contentRows(widget, result(1)), 2);
    for (const h of [3, 4, 5, 6]) {
      assert.equal(contentRows(widget, result(rowBudget(h, { footer: false }))), h, `${h} rows high`);
    }
    // More than 6 rows' worth: the grid's fitHeight clamps it.
    assert.ok(contentRows(widget, result(40)) > 6);
  });

  it("is fewer at 4 columns, where groups stand side by side", () => {
    const widget = { type: "issueList", w: 2, h: 2, show: { groupBy: "status", hideGroups: [] } };
    const data = {
      rows: ["Todo", "In Progress", "In Review"].flatMap((status, index) =>
        Array.from({ length: 3 }, (_, n) => ({
          kind: "issue",
          repo: "acme/web",
          number: index * 10 + n,
          status,
          workspace: "Website",
        })),
      ),
    };
    const narrow = contentRows(widget, { data }, 2, { config: CONFIG });
    const wide = contentRows(widget, { data }, 4, { config: CONFIG });
    assert.ok(wide < narrow, `${wide} < ${narrow}`);
  });
});
