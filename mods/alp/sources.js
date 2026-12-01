// The custom dashboards' data, loaded by source. No UI.
//
// A widget names a source (a saved filter, a search, a board filter, a workflow, ...). A saved
// filter (`{ filter: id }`, filters.js) stands for the search or board filter it holds, and
// resolves exactly as that inline source would, so a widget on a filter and one with the same
// search of its own share a fetch. `resolveSource` turns it into a concrete fetch spec for the
// scope on show: `{workspace}` and `{milestone}` filled, Where
// applied, the account's picked repositories kept. Equal specs share one key (`sourceKey`), so a
// search two widgets use is fetched once. `fetchOrder` puts the shown layout's specs first and
// every other layout's after (D6), and `loadSpecs` fetches them a few at a time, reporting each as
// it lands.
//
// The fetching reuses data.js. data.js, focus.js and demo-data.js import Herdr's globals, so they
// are imported when a fetch runs, not when this file loads: the pure part runs under `node --test`.
//
// What each kind's spec fetches, and the `data` it lands with:
//   search · count      `{ count, query, url }`: `search(first: 0) { issueCount }`, or with picked
//                       repositories the rows kept, as the Daypack counts them (`loadCardSearch`).
//                       A card with room for rows (2×1, or 2 rows high or more) whose Show wants
//                       them has `rows: { first, order }` in its spec, and lands with `rows` too:
//                       two at 2×1, as many as fit when taller (`countCardRows`), least or most
//                       recently updated first, each `{ kind, repo, number, title, url, updatedAt }`
//   search · prs        `{ rows, count, query, url }`: PR rows as `cardRows` shapes them (`prRow`),
//                       each with your login, its open review requests and your last review
//                       (re-review.js), which its Re-review chip reads
//   search · issues     `{ rows, count, query, url }`: issue rows as `cardRows` shapes them (`mine`)
//   search · breakdown  `{ by, total, read, counts, order, query, url }`: `counts` by value, `order`
//                       the values to draw in, "Unset" for none; paged like `bugsByPriority()`
//   board               `loadBoardView()`'s `{ filter, total, items, meta }` with `byStatus`: an
//                       Issue list's, a Count card's (it counts `total`) and a Statistics card's
//   board · prs         a PR list's `{ filter, total, rows, count, url }`: the board's PRs only (no
//                       issues or drafts), each with a PR row's fields (`tableItem`: author,
//                       checks, age, its review fields), and `url`, the board's page with the filter
//   workflow            `nightly()`'s `{ overall, checks, url, at }`, or null with no qualifying run.
//                       From 2 rows high the spec has `runs: N` and the data
//                       `runs: [{ conclusion, at, url }]` too: the last N qualifying runs, newest first
//   milestone           `{ list, next, noMilestone: { count } }` as the Milestone card reads them
//                       (pick one with `pick`: "next" is `next`, a title is that milestone), each
//                       with `byStatus` and `byType` for its bars, or with `none`
//                       `loadNoMilestone()`'s parts
//   repos               `{ viewer, reposTotal, repos, red }`: the account's repositories with each
//                       default branch's checks; the Repository list and "Red default branches"
//   focus               `{ items }`: today's focus.json, no GitHub
//
// A Table view's source (table-model.js) resolves with `type: "table"` to a `table: true` flavour
// of the search and board specs, its own keys, so no widget's spec or result changes:
//   search · table      `{ rows, count, query, url }`: the first 100 issues and PRs with every
//                       field a table shows (`tableItem`), `priorityField` read as the priority,
//                       and a PR's review fields as a PR list's rows have them
//   board · table       the board's result as above, its first 100 items with those fields too,
//                       and `url`, the board's page with the filter

import { boardTerm } from "./board-terms.js";
import { DEFAULT_PRIORITIES, DEFAULT_PRIORITY_FIELD } from "./defaults.js";
import { sourceOf } from "./filters.js";
import {
  CUSTOMER_LABELS,
  ISSUE_COUNT,
  ISSUE_COUNT_FIRST,
  NO_MILESTONE_ISSUES,
  REVIEW_ROUNDS,
  WORKSPACE_REPO,
} from "./queries.js";
import { reviewFields } from "./re-review.js";
import { matchesSearch, tokenize } from "./search-terms.js";
import { TILE_ROWS_MAX, tileRows } from "./tile-layout.js";

/** The value a breakdown counts an item under when it has none. */
const UNSET = "Unset";

/** The rows a list or breakdown reads, by the Daypack search it borrows (queries.js `ACCOUNT_SEARCHES`). */
const ROW_SEARCHES = { prs: "review", issues: "mine" };

/** Where `loadCardSearch` puts each of those searches' rows and count. */
const ROW_LISTS = { review: "reviews", mine: "mine" };

/** The search kind each widget type reads a search as. */
const SEARCH_AS = { count: "count", prList: "prs", issueList: "issues", statistics: "breakdown", table: "table" };

/** How many rows a Table view loads. */
export const TABLE_ROWS = 100;

/**
 * The issue field a table reads as the priority: the workspace's `priorityField`, else the
 * first workspace's, else "Priority".
 * @param {object | null} ws The workspace the source is about, if any.
 * @param {object} config The settings.
 * @returns {string}
 */
const priorityFieldOf = (ws, config) =>
  ws?.priorityField || config.workspaces?.[0]?.priorityField || DEFAULT_PRIORITY_FIELD;

/**
 * What a Count card adds at 2×1 when its Show leaves `wide` out, as widget-schema.js's
 * `TYPES.count.showDefaults.wide` says (that module reads Herdr's globals, so it isn't imported).
 */
export const COUNT_WIDE_DEFAULT = "oldest";

/** How many rows a 1-row Count card draws beside its number. */
const COUNT_ROWS = 2;

/**
 * The stored width (in 120ths of the row) from which a 1-row Count card is fetched with rows to
 * list beside its number: half the row, which is span 2 at the grid's 960 px edge
 * (widget-layout.js `tileBeside`). The fetch can't know the card's width on screen, so it goes by
 * its share of the row; a card that turns out narrower draws the count alone.
 */
const COUNT_ROWS_FROM = 60;

/**
 * The rows a Count card's spec asks for, by its Show's `wide` (oldest or newest first): as many
 * as fit under its number from 2 rows high (at any width, 20 at most), its first two at 1 row high
 * from half the row wide (`COUNT_ROWS_FROM`), none narrower or with `wide: "none"`, so it fetches
 * the count alone.
 * @param {{ w?: number, h?: number, show?: { wide?: string } }} widget The Count card.
 * @returns {{ first: number, order: "oldest" | "newest" } | null}
 */
export function countCardRows(widget) {
  const order = widget.show?.wide ?? COUNT_WIDE_DEFAULT;
  if (order !== "oldest" && order !== "newest") return null;
  const h = widget.h ?? 1;
  const first = h >= 2 ? Math.min(TILE_ROWS_MAX, tileRows(h)) : (widget.w ?? 1) >= COUNT_ROWS_FROM ? COUNT_ROWS : 0;
  return first > 0 ? { first, order } : null;
}

/**
 * A spec that can't be fetched yet, and why, for the widget to say in place of data.
 * @param {"workspace" | "source" | "repo" | "board"} what What is missing: a workspace picked (or
 *   the named one is gone), a source set, a repository or a board on the workspace.
 * @param {string} message What the widget says.
 * @returns {{ missing: string, message: string }}
 */
const missing = (what, message) => ({ missing: what, message });

/**
 * A value as a search or board filter writes it: quoted when it has a space or a comma.
 * @param {string} value Such as "v2 beta".
 * @returns {string} Such as `"v2 beta"`.
 */
const quoted = (value) => (/[\s,]/.test(value) ? `"${value}"` : value);

/**
 * The workspace a layout shows.
 * @param {"*" | string | object | null | undefined} scope "*" for All repos, a workspace or its name.
 * @param {object} config The settings.
 * @returns {object | null} The workspace, or null on All repos (or for a name no longer in the settings).
 */
function shownWorkspace(scope, config) {
  if (!scope || scope === "*") return null;
  if (typeof scope === "object") return scope;
  return config.workspaces.find((ws) => ws.name === scope) ?? null;
}

/**
 * The workspace a source is about: the one it names, else the shown one.
 * @param {string | undefined} name The workspace the source names, if any.
 * @param {object | null} shown The shown workspace.
 * @param {object} config The settings.
 * @returns {object | { missing: string, message: string }} The workspace, or why there is none.
 */
function sourceWorkspace(name, shown, config) {
  if (name) {
    const ws = config.workspaces.find((each) => each.name === name);
    return ws ?? missing("workspace", `No workspace named "${name}" in Settings: pick another in its settings.`);
  }
  return shown ?? missing("workspace", "Pick a workspace in its settings.");
}

/**
 * The `repo:` terms that narrow a search to a workspace: its repository, or for a board-only
 * workspace the repositories its board's items are in, when they are known.
 * @param {object} ws The workspace.
 * @param {{ repos?: Record<string, string[]> }} known What the loaded data says.
 * @returns {string[] | null} The terms, or null when none are known.
 */
function repoTerms(ws, known) {
  if (ws.repo) return [`repo:${ws.repo}`];
  const repos = known.repos?.[ws.name];
  return repos?.length ? repos.map((repo) => `repo:${repo}`) : null;
}

/**
 * A search or board filter with its tokens filled, in one normal spacing. `{workspace}` becomes
 * the repository terms (or is dropped for null), `{milestone}` and a `milestone:@next` value
 * become the next milestone's title (or are dropped when there is none, as Team in flight's
 * `@next` holds for every issue then). A token whose value is left undefined stays as written.
 * @param {string} text The search or filter.
 * @param {{ repos?: string[] | null, next?: string | null }} fill What to fill: `repos` the
 *   `{workspace}` terms, `next` the next milestone's title.
 * @returns {{ text: string, needsNext: boolean, needsRepos: boolean }} The filled text, and
 *   whether a milestone or workspace token was left in it.
 */
export function fillTokens(text, fill) {
  const out = [];
  let needsNext = false;
  let needsRepos = false;
  for (const token of tokenize(text)) {
    let each = token;
    if (each.includes("{workspace}")) {
      if (fill.repos === undefined) needsRepos = true;
      else if (fill.repos === null) continue;
      else each = each.replace(/\{workspace\}/g, fill.repos.join(" "));
    }
    const term = boardTerm(each);
    const nextValue = term.field === "milestone" && term.values.includes("@next");
    if (each.includes("{milestone}") || nextValue) {
      if (fill.next === undefined) {
        needsNext = true;
      } else if (fill.next === null) {
        // No next milestone: a `{milestone}` term goes, and so does `@next` among other values.
        const others = nextValue ? term.values.filter((value) => value !== "@next") : [];
        if (!others.length || each.includes("{milestone}")) continue;
        each = `${term.negated ? "-" : ""}milestone:${others.map(quoted).join(",")}`;
      } else {
        each = each.replace(/"?\{milestone\}"?/g, quoted(fill.next));
        if (nextValue) {
          const values = term.values.map((value) => (value === "@next" ? fill.next : value));
          each = `${term.negated ? "-" : ""}milestone:${values.map(quoted).join(",")}`;
        }
      }
    }
    out.push(each);
  }
  return { text: out.join(" "), needsNext, needsRepos };
}

/**
 * What a statistics widget breaks its search down by, from its Show options (widget-schema.js):
 * `show.by` is `{ kind: "field", field }`, `{ kind: "labelPrefix", prefix }`, `{ kind: "status" }`,
 * `{ kind: "reviewDecision" }`, `{ kind: "assignee" }`, or null for no breakdown (the total only).
 * `show.values` orders a field's values; left out, the values the first 100 issues hold.
 * @param {object | undefined} show The widget's Show options.
 * @returns {object} `{ by: "field", field, values }` (`values` null for the issues' own),
 *   `{ by: "label", prefix }`, or `{ by: "status" | "review" | "assignee" | "none" }`.
 */
function breakdownOf(show) {
  const by = show?.by;
  if (by?.kind === "field" && by.field) {
    return { by: "field", field: by.field, values: Array.isArray(show.values) ? show.values : null };
  }
  if (by?.kind === "labelPrefix" && typeof by.prefix === "string") return { by: "label", prefix: by.prefix };
  if (by?.kind === "status") return { by: "status" };
  if (by?.kind === "reviewDecision") return { by: "review" };
  if (by?.kind === "assignee") return { by: "assignee" };
  return { by: "none" };
}

/**
 * A search source's spec. Where "workspace" (the default on a workspace's layout) narrows the
 * search to the shown workspace, a named workspace narrows it to that one, and "all" (the default
 * on All repos) keeps every repository in scope, as the Daypack's searches do.
 * @param {object} widget The widget.
 * @param {{ query: string, where?: "workspace" | "all" | { workspace: string }, labelMatch?: string }} source
 *   Its source; `labelMatch` (Customer issues) keeps the issues with a label whose name contains it.
 * @param {object | null} shown The shown workspace.
 * @param {object} config The settings.
 * @param {object} known What the loaded data says (`knownFromModel`).
 * @returns {object} The spec, or why it can't be fetched.
 */
function resolveSearch(widget, source, shown, config, known) {
  const as = SEARCH_AS[widget.type];
  const query = String(source.query ?? "").trim();
  if (!as || !query) return missing("source", "Set a search in its settings.");
  const where = source.where ?? (shown ? "workspace" : "all");
  let ws = null;
  if (where === "workspace") {
    if (!shown) return missing("workspace", "Pick a workspace in its settings.");
    ws = shown;
  } else if (where && typeof where === "object") {
    ws = sourceWorkspace(where.workspace, null, config);
    if (ws.missing) return ws;
  }
  // `{milestone}` and `labelMatch` read the workspace's repository; on "all" the shown one's.
  const about = ws ?? shown;
  let repos = null;
  if (ws) {
    repos = repoTerms(ws, known);
    if (!repos) return missing("repo", `${ws.name} has no repository, and its board's are not loaded yet.`);
  }
  const next = about ? (about.repo ? known.next?.[about.name] : null) : undefined;
  const filled = fillTokens(query, { repos, next });
  if (filled.needsNext && !about)
    return missing("workspace", "Pick a workspace in its settings: {milestone} needs one.");
  let text = filled.text;
  if (ws && !query.includes("{workspace}") && !tokenize(text).some((token) => /^repo:/i.test(token))) {
    text = `${repos.join(" ")} ${text}`;
  }
  // Customer issues: the repository's labels whose names contain `labelMatch`, looked up at fetch.
  const labels = typeof source.labelMatch === "string";
  if (labels && !about?.repo) return missing("repo", "Counting labels by name needs a workspace with a repository.");
  const picked = Array.isArray(config.account.repos) && !ws;
  const spec = {
    kind: "search",
    as,
    query: text,
    scope: picked ? config.account.repos.filter((repo) => !config.account.exclude.includes(repo)).sort() : null,
  };
  if (labels) spec.labelMatch = source.labelMatch.trim().toLowerCase();
  if (filled.needsNext || labels) spec.repo = about.repo;
  if (as === "breakdown") spec.by = breakdownOf(widget.show);
  if (as === "table") {
    spec.table = true;
    spec.priorityField = priorityFieldOf(about, config);
  }
  if (as === "count") {
    const rows = countCardRows(widget);
    if (rows) spec.rows = rows;
  }
  return spec;
}

/**
 * A board source's spec: the workspace's board items matching the filter, in the board's syntax.
 * An Issue list, a Count card and a Statistics card share one plain spec; a PR list asks for the
 * board's PRs (`as: "prs"`), a Table view for the `table: true` flavour.
 * @param {{ workspace?: string, filter?: string }} source The source.
 * @param {object | null} shown The shown workspace.
 * @param {object} config The settings.
 * @param {object} known What the loaded data says.
 * @param {string} [type] The widget's type, or "table" for a Table view.
 * @returns {object} The spec, or why it can't be fetched.
 */
function resolveBoard(source, shown, config, known, type) {
  const ws = sourceWorkspace(source.workspace, shown, config);
  if (ws.missing) return ws;
  if (!ws.board) return missing("board", `${ws.name} has no board.`);
  const filter = String(source.filter ?? "");
  const repos = filter.includes("{workspace}") ? repoTerms(ws, known) : [];
  if (!repos) return missing("repo", `${ws.name} has no repository, and its board's are not loaded yet.`);
  const filled = fillTokens(filter, { repos, next: ws.repo ? known.next?.[ws.name] : null });
  const spec = { kind: "board", workspace: ws.name, filter: filled.text };
  if (filled.needsNext) spec.repo = ws.repo;
  if (type === "prList") spec.as = "prs";
  if (type === "table") {
    spec.table = true;
    spec.priorityField = priorityFieldOf(ws, config);
  }
  return spec;
}

/**
 * How many past runs an Action process draws as a strip when its Show leaves `runs` out, as
 * widget-schema.js's `TYPES.action.showDefaults.runs` says.
 */
export const ACTION_RUNS_DEFAULT = 10;

/**
 * The past runs an Action process's spec asks for: its Show's `runs` (10 by default, 30 at most)
 * from 2 rows high (at any width), where it draws them as a strip; none at 1 row, so it fetches
 * the latest run alone.
 * @param {{ h?: number, show?: { runs?: number } }} widget The Action process.
 * @returns {number} Runs, 0 for none.
 */
export function actionRuns(widget) {
  if ((widget.h ?? 1) < 2) return 0;
  const runs = Math.floor(Number(widget.show?.runs ?? ACTION_RUNS_DEFAULT));
  return Number.isFinite(runs) && runs > 0 ? Math.min(runs, 30) : 0;
}

/**
 * A workflow source's spec: the latest qualifying run of a workflow file, as the nightly tile reads
 * it. A check named by a string counts the jobs whose names contain it. From 2 rows high it asks
 * for the last runs too (`runs`, part of its key).
 * @param {object} widget The widget, for its size and Show.
 * @param {object} source The source: `workflow`, and optionally `workspace`, `branch`, `events`, `checks`.
 * @param {object | null} shown The shown workspace.
 * @param {object} config The settings.
 * @returns {object} The spec, or why it can't be fetched.
 */
function resolveWorkflow(widget, source, shown, config) {
  if (!source.workflow) return missing("source", "Pick a workflow in its settings.");
  const ws = sourceWorkspace(source.workspace, shown, config);
  if (ws.missing) return ws;
  if (!ws.repo) return missing("repo", `${ws.name} has no repository.`);
  const checks = (source.checks ?? []).map((check) =>
    typeof check === "string" ? { name: check, job: check } : check,
  );
  const spec = {
    kind: "workflow",
    repo: ws.repo,
    workflow: source.workflow,
    branch: source.branch || "main",
    events: source.events?.length ? source.events : ["schedule"],
    checks,
  };
  const runs = actionRuns(widget);
  if (runs) spec.runs = runs;
  return spec;
}

/**
 * The concrete fetch spec for a widget's source on a layout: a saved filter first read as the
 * inline source it stands for (filters.js `sourceOf`, from `config.filters`), then `{workspace}`
 * and `{milestone}` filled, Where applied. `@me` is left as written: GitHub reads it in searches and board filters alike, so
 * the key stays the same before and after the login is known. A `{milestone}` whose workspace's
 * next milestone isn't known yet stays in the spec with the repository to look it up in (`repo`),
 * and `loadOne` fills it.
 * @param {object} widget The widget: `type`, `source`, `show`. A Table view passes
 *   `{ type: "table", source }` (table-model.js `tableWidget`).
 * @param {"*" | string | object} scope The layout: "*" for All repos, a workspace or its name.
 * @param {object} config The settings.
 * @param {{ next?: Record<string, string | null>, repos?: Record<string, string[]> }} [known] What the
 *   loaded data says (`knownFromModel`): each workspace's next milestone, and a board-only
 *   workspace's repositories.
 * @returns {object} The spec (`{ kind, ... }`), or `{ missing, message }`: "filter" (its filter
 *   was removed, or returns what the widget can't draw), "workspace" (pick one, or the named one
 *   is gone), "source" (none set, or it can't feed this type), "repo" or "board" (the workspace
 *   has none).
 */
export function resolveSource(widget, scope, config, known = {}) {
  const source = sourceOf(widget, config?.filters);
  if (!source || typeof source !== "object") return missing("source", "Set a search in its settings.");
  if (source.missing) return source;
  const shown = shownWorkspace(scope, config);
  switch (source.kind) {
    case "search":
      return resolveSearch(widget, source, shown, config, known);
    case "board":
      return resolveBoard(source, shown, config, known, widget.type);
    case "workflow":
      return resolveWorkflow(widget, source, shown, config);
    case "branches":
    case "repos":
      // One fetch for both: the account's repositories carry each default branch's checks.
      return { kind: "repos" };
    case "milestone": {
      const ws = sourceWorkspace(source.workspace, shown, config);
      if (ws.missing) return ws;
      if (!ws.repo) return missing("repo", `${ws.name} has no repository, so no milestones.`);
      return { kind: "milestone", workspace: ws.name, none: source.pick === "" };
    }
    case "focus":
      return { kind: "focus" };
    default:
      return missing("source", "Set a source in its settings.");
  }
}

/**
 * JSON with every object's keys sorted, so equal specs read the same.
 * @param {any} value Plain data.
 * @returns {string}
 */
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * A spec's key: equal specs share it, and so one fetch and one result.
 * @param {object} spec A spec from `resolveSource`.
 * @returns {string | null} The key, or null for a spec that can't be fetched (`missing`).
 */
export function sourceKey(spec) {
  if (!spec || spec.missing) return null;
  return `${spec.kind}:${stable(spec)}`;
}

/**
 * Every source a layout's widgets need, each once.
 * @param {object[]} widgets The layout's widgets.
 * @param {"*" | string | object} scope The layout's scope.
 * @param {object} config The settings.
 * @param {object} [known] What the loaded data says (`knownFromModel`).
 * @returns {Map<string, object>} The specs by key, in the widgets' order; widgets that can't be
 *   fetched are left out (their `resolveSource` says why).
 */
export function collectSpecs(widgets, scope, config, known = {}) {
  const specs = new Map();
  for (const widget of widgets ?? []) {
    const spec = resolveSource(widget, scope, config, known);
    const key = sourceKey(spec);
    if (key && !specs.has(key)) specs.set(key, spec);
  }
  return specs;
}

/**
 * The order Refresh fetches in (D6): the shown layout's sources, then every other layout's, each once.
 * @param {Map<string, object> | Iterable<[string, object]>} shown The shown layout's specs, from `collectSpecs`.
 * @param {Iterable<Map<string, object> | Iterable<[string, object]>>} [others] Every other layout's.
 * @returns {Map<string, object>} The specs by key, in fetch order (`[...order.keys()]` is the key list).
 */
export function fetchOrder(shown, others = []) {
  const order = new Map();
  for (const layout of [shown, ...others]) {
    for (const [key, spec] of layout ?? []) if (!order.has(key)) order.set(key, spec);
  }
  return order;
}

/**
 * Fetches each spec once, a few at a time, in the order given. Each one's result is reported as it
 * lands; a failed one reports its error and the others carry on.
 * @param {Map<string, object> | Iterable<[string, object]>} specs The specs by key (`fetchOrder`).
 * @param {object} config The settings.
 * @param {{ concurrency?: number, onResult?: (key: string, result: { data?: any, error?: string }) => void,
 *   fetcher?: (spec: object, config: object, options: { memo: Map<string, Promise<any>> }) => Promise<any> }} [options]
 *   `concurrency`: fetches at once (3); `onResult`: called as each lands; `fetcher`: fetches one
 *   spec (`loadOne`; `demoFetcher` in the demo, a fake in tests).
 * @returns {Promise<Map<string, { data?: any, error?: string }>>} Every result by key, in the order given.
 */
export async function loadSpecs(specs, config, { concurrency = 3, onResult, fetcher = loadOne } = {}) {
  const entries = [...fetchOrder(specs)];
  const results = new Map(entries.map(([key]) => [key, null]));
  const memo = new Map();
  let at = 0;
  /** Takes the next spec until none is left. */
  const worker = async () => {
    while (at < entries.length) {
      const [key, spec] = entries[at];
      at += 1;
      let result;
      try {
        result = { data: await fetcher(spec, config, { memo }) };
      } catch (error) {
        result = { error: String(error?.message ?? error) };
      }
      results.set(key, result);
      try {
        onResult?.(key, result);
      } catch (error) {
        console.log(`alp: a dashboard result failed to land: ${error?.message ?? error}`);
      }
    }
  };
  const workers = Math.max(1, Math.min(Math.floor(concurrency) || 1, entries.length));
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}

/**
 * What the loaded data tells `resolveSource`: each workspace's next milestone (where its milestones
 * are loaded) and each board-only workspace's repositories (its board's items').
 * @param {object | null} model The loaded model: `{ workspaces }`, each part as data.js
 *   `loadWorkspace` (or the demo) gives it.
 * @returns {{ next: Record<string, string | null>, repos: Record<string, string[]> }}
 */
export function knownFromModel(model) {
  const next = {};
  const repos = {};
  for (const [name, wsModel] of Object.entries(model?.workspaces ?? {})) {
    if (wsModel?.milestones) next[name] = wsModel.milestones.next ?? null;
    const items = [...(wsModel?.boardView?.items ?? []), ...(wsModel?.inFlight ?? [])];
    const found = [...new Set(items.map((item) => item.repo).filter(Boolean))].sort();
    if (found.length) repos[name] = found;
  }
  return { next, repos };
}

/**
 * Each workspace's next milestone, from the Milestone results kept by key: a result is
 * known by its key alone (`sourceKey` is the kind and the spec), so this works on results read
 * from the cache before any layout has been resolved.
 * @param {Map<string, { data?: any }> | Iterable<[string, { data?: any }]>} results Results by key.
 * @returns {Record<string, string | null>} The next milestone's title by workspace name, null for none.
 */
export function nextFromResults(results) {
  const next = {};
  for (const [key, result] of results ?? []) {
    if (!key.startsWith("milestone:")) continue;
    const data = result?.data;
    if (!data || !Array.isArray(data.list)) continue;
    let spec;
    try {
      spec = JSON.parse(key.slice("milestone:".length));
    } catch {
      continue;
    }
    if (spec?.workspace && !spec.none) next[spec.workspace] = data.next ?? null;
  }
  return next;
}

/**
 * Whether a spec waits for its workspace's next milestone: it has a `{milestone}` or a
 * `milestone:@next` its layout couldn't fill yet, which `loadOne` would look up in `spec.repo`.
 * @param {object} spec A spec from `resolveSource`.
 * @returns {boolean}
 */
export function waitsForNext(spec) {
  if (!spec?.repo) return false;
  const text = spec.kind === "search" ? spec.query : spec.kind === "board" ? spec.filter : null;
  return typeof text === "string" && fillTokens(text, {}).needsNext;
}

/**
 * Fetches specs so that none is fetched before the next milestone it waits for is known. A
 * widget reading `{milestone}` or `milestone:@next` (Team in flight, Unassigned in the milestone)
 * would otherwise be fetched twice on a first run: once with the milestone looked up at fetch,
 * and again under its filled key once a Milestone result names the milestone. So the Milestone
 * specs of those workspaces are fetched first (their result names it), then each repository still
 * unknown is looked up once (`lookupNext`, one small request), and only then is every other spec
 * fetched, resolved again with what was learned.
 * @param {() => Map<string, object>} specsOf The specs by key, resolved with what is known now;
 *   called again once the next milestones are known.
 * @param {object} config The settings, for which workspaces each repository is.
 * @param {{ fetch: (specs: Map<string, object>) => Promise<Map<string, { data?: any, error?: string }> | void>,
 *   lookupNext: (repo: string) => Promise<string | null>,
 *   learn: (workspace: string, next: string | null) => void, again?: Iterable<string> }} io
 *   `fetch` fetches and keeps specs (the Milestone results it keeps are what `specsOf` reads
 *   next); `lookupNext` finds a repository's next milestone; `learn` keeps what a lookup found,
 *   for `specsOf`; `again` names workspaces whose next milestone a lookup found before, to look up
 *   again first (as Refresh does, in case it changed).
 * @returns {Promise<void>}
 */
export async function fetchNextFirst(specsOf, config, { fetch, lookupNext, learn, again = [] }) {
  const first = specsOf();
  const repoOf = (name) => config.workspaces.find((ws) => ws.name === name)?.repo ?? null;
  const repos = new Set([...first.values()].filter(waitsForNext).map((spec) => spec.repo));
  for (const name of again) if (repoOf(name)) repos.add(repoOf(name));
  if (!repos.size) {
    await fetch(first);
    return;
  }
  const milestones = new Map(
    [...first].filter(([, spec]) => spec.kind === "milestone" && !spec.none && repos.has(repoOf(spec.workspace))),
  );
  if (milestones.size) {
    const results = await fetch(milestones);
    for (const [key, spec] of milestones) {
      if (Array.isArray(results?.get(key)?.data?.list)) repos.delete(repoOf(spec.workspace));
    }
  }
  await Promise.all(
    [...repos].map(async (repo) => {
      let next;
      try {
        next = await lookupNext(repo);
      } catch {
        // Left unknown: the specs that wait for it look it up as they fetch, as before.
        return;
      }
      for (const ws of config.workspaces) if (ws.repo === repo) learn(ws.name, next);
    }),
  );
  await fetch(new Map([...specsOf()].filter(([key]) => !milestones.has(key))));
}

/**
 * A repository's next milestone from GitHub: its open milestones, the first due today or later.
 * @param {string} repo `owner/name`.
 * @returns {Promise<string | null>} Its title, or null when none is due.
 * @throws {Error} With GitHub's message when it refuses.
 */
export async function lookupNext(repo) {
  const { openMilestones } = await import("./board-actions.js");
  return nextDue(await openMilestones(repo), Date.now());
}

/**
 * A repository's next milestone in the demo's made-up data, for `props.demo`.
 * @param {string} repo `owner/name`.
 * @param {object} config The demo settings (`demoConfig()`).
 * @returns {Promise<string | null>} Its title, or null when the demo has none.
 */
export async function demoLookupNext(repo, config) {
  const demo = await import("./demo-data.js");
  const ws = config.workspaces.find((each) => each.repo === repo);
  return (ws && demo.demoModel(config).workspaces[ws.name]?.milestones?.next) ?? null;
}

/**
 * The next milestone among a repository's open ones: the first due today or later, as the
 * Milestone card picks it (an overdue milestone is never the next one).
 * @param {{ title: string, dueOn: string | null }[]} milestones The open milestones.
 * @param {number} now Milliseconds since the epoch.
 * @returns {string | null} Its title, or null when none is due.
 */
export function nextDue(milestones, now) {
  const today = new Date(now).toISOString().slice(0, 10);
  return (
    milestones
      .filter((milestone) => milestone.dueOn)
      .sort((a, b) => a.dueOn.localeCompare(b.dueOn))
      .find((milestone) => milestone.dueOn.slice(0, 10) >= today)?.title ?? null
  );
}

/**
 * Looks something up once per fetch run: the promise is kept, so specs that land together share it.
 * @param {Map<string, Promise<any>>} memo The run's lookups.
 * @param {string} key What is looked up.
 * @param {() => Promise<any>} load The lookup.
 * @returns {Promise<any>}
 */
function once(memo, key, load) {
  if (!memo.has(key)) memo.set(key, load());
  return memo.get(key);
}

/**
 * The `repo:` terms the account's picked repositories add to a search that can't keep rows itself.
 * @param {string} query The search.
 * @param {string[] | null} scope The picked repositories, or null.
 * @returns {string}
 */
const withScope = (query, scope) => (scope ? [query, ...scope.map((repo) => `repo:${repo}`)].join(" ") : query);

/**
 * The search with what only a fetch can fill: the next milestone, and for `labelMatch` the
 * spec's repository's labels whose names contain it, ignoring case, as `customerIssues()` finds
 * them (`label:"customer: acme","customer-reported"`, added at the end).
 * @param {object} spec The search or board spec.
 * @param {string} text Its search or filter.
 * @param {{ next(repo: string): Promise<string | null>, labels(repo: string, match: string): Promise<string[]> }} lookups
 * @returns {Promise<{ text: string, empty: boolean }>} `empty`: no label matches, so nothing can
 *   (Customer issues counts 0 then).
 */
async function fillAtFetch(spec, text, lookups) {
  let filled = text;
  if (spec.repo && fillTokens(filled, {}).needsNext) {
    filled = fillTokens(filled, { next: await lookups.next(spec.repo) }).text;
  }
  if (typeof spec.labelMatch !== "string") return { text: filled, empty: false };
  const labels = await lookups.labels(spec.repo, spec.labelMatch);
  if (!labels.length) return { text: filled, empty: true };
  return { text: `${filled} label:${labels.map((label) => `"${label}"`).join(",")}`, empty: false };
}

/**
 * A breakdown's counts from rows: each row counted under its values, "Unset" when it has none.
 * @param {object[]} rows The rows.
 * @param {(row: object) => string[]} valuesOf A row's values.
 * @returns {{ counts: Record<string, number>, order: string[] }} The counts; `order` most first,
 *   "Unset" last.
 */
function countRows(rows, valuesOf) {
  const counts = {};
  for (const row of rows) {
    const values = valuesOf(row).filter(Boolean);
    for (const value of values.length ? values : [UNSET]) counts[value] = (counts[value] ?? 0) + 1;
  }
  const order = Object.keys(counts)
    .filter((value) => value !== UNSET)
    .sort((a, b) => counts[b] - counts[a] || a.localeCompare(b));
  if (UNSET in counts) order.push(UNSET);
  return { counts, order };
}

/**
 * What a row-based breakdown reads of each row.
 * @param {object} by The breakdown (`breakdownOf`).
 * @returns {(row: object) => string[]}
 */
function rowValues(by) {
  if (by.by === "status") return (row) => [row.status ?? "No status"];
  if (by.by === "review") return (row) => [row.reviewDecision];
  if (by.by === "assignee") return (row) => (row.assignees ?? []).map((who) => who.login ?? who);
  if (by.by === "label") {
    const prefix = by.prefix.toLowerCase();
    return (row) =>
      (row.labels ?? [])
        .filter((label) => label.toLowerCase().startsWith(prefix))
        .map((label) => label.slice(prefix.length).trim() || label);
  }
  // An issue field: milestoneIssue() reads it as `priority`.
  return (row) => [row.priority];
}

/**
 * A board result with its items counted by status, in the workspace's status order.
 * @param {object} board `loadBoardView()`'s result.
 * @param {object} ws The workspace.
 * @returns {object} The result with `byStatus`.
 */
function withByStatus(board, ws) {
  const byStatus = Object.fromEntries((ws.statuses ?? []).map((status) => [status, 0]));
  for (const item of board.items)
    byStatus[item.status ?? "No status"] = (byStatus[item.status ?? "No status"] ?? 0) + 1;
  return { ...board, byStatus };
}

/**
 * The workspace a spec names.
 * @param {object} config The settings.
 * @param {string} name The workspace's name.
 * @returns {object} The workspace.
 * @throws {Error} When it is no longer in the settings.
 */
function workspaceNamed(config, name) {
  const ws = config.workspaces.find((each) => each.name === name);
  if (!ws) throw new Error(`No workspace named "${name}" in Settings.`);
  return ws;
}

/**
 * Fetches one spec from GitHub (or focus.json), by kind, through data.js.
 * @param {object} spec A spec from `resolveSource`.
 * @param {object} config The settings.
 * @param {{ memo?: Map<string, Promise<any>> }} [options] `memo`: lookups shared by one run's specs
 *   (`loadSpecs` passes one).
 * @returns {Promise<any>} The spec's data; the file's header lists each kind's shape.
 * @throws {Error} With GitHub's message when it refuses, or for a spec that can't be fetched.
 */
export async function loadOne(spec, config, { memo = new Map() } = {}) {
  if (!spec || spec.missing) throw new Error(spec?.message ?? "This widget has no source to fetch.");
  const data = await import("./data.js");
  const lookups = {
    next: (repo) => once(memo, `next:${repo}`, () => lookupNext(repo)),
    labels: (repo, match) =>
      once(memo, `labels:${repo}:${match}`, async () => {
        const [owner, name] = repo.split("/");
        const result = await data.graphql(CUSTOMER_LABELS, { owner, name, labelQuery: match });
        return result.repository.labels.nodes
          .map((label) => label.name)
          .filter((label) => label.toLowerCase().includes(match));
      }),
  };
  /** One Daypack search's rows and count, kept to the picked repositories as the Daypack keeps them. */
  const rowsOf = async (key, query) => {
    const rowsConfig = spec.scope ? config : { ...config, account: { ...config.account, repos: "all" } };
    const account = { repos: (spec.scope ?? []).map((repo) => ({ repo })), counts: {} };
    const next = await data.loadCardSearch(rowsConfig, account, key, query);
    return { rows: next[ROW_LISTS[key]], count: next.counts[ROW_LISTS[key]] };
  };
  switch (spec.kind) {
    case "search": {
      const { text: query, empty } = await fillAtFetch(spec, spec.query, lookups);
      const url = data.searchUrl(null, withScope(query, spec.scope));
      if (spec.as === "table") return { ...(await tableSearch(data, spec, query, empty)), query, url };
      if (spec.as === "prs" || spec.as === "issues") {
        if (empty) return { rows: [], count: 0, query, url };
        return { ...(await rowsOf(ROW_SEARCHES[spec.as], query)), query, url };
      }
      /** The search's count: GitHub's, or the rows kept with picked repositories, as the Daypack counts. */
      const countOf = async () => {
        if (empty) return 0;
        if (spec.scope) return (await rowsOf(daypackSearchOf(query), query)).count;
        return (await data.graphql(ISSUE_COUNT, { searchQuery: query })).search.issueCount;
      };
      if (spec.as === "count" && spec.rows)
        return { ...(await countWithRows(data, spec, query, empty, rowsOf)), query, url };
      if (spec.as === "count") return { count: await countOf(), query, url };
      if (spec.by.by === "none")
        return { total: await countOf(), read: 0, counts: {}, order: [], by: spec.by, query, url };
      return { ...(await breakdown(data, spec, query, empty, rowsOf)), by: spec.by, query, url };
    }
    case "board": {
      const ws = workspaceNamed(config, spec.workspace);
      const { text: filter } = await fillAtFetch(spec, spec.filter, lookups);
      const board = await data.loadBoardView({ ...ws, boardView: { query: filter, statuses: [] } });
      if (spec.table) return withByStatus(await withTableFields(data, ws, board, spec.priorityField), ws);
      if (spec.as === "prs")
        return boardPrs(board, (prs) => withTableFields(data, ws, prs, priorityFieldOf(ws, config)));
      return withByStatus(board, ws);
    }
    case "workflow":
      return data.nightly(
        {
          repo: spec.repo,
          nightly: { workflow: spec.workflow, branch: spec.branch, events: spec.events, checks: spec.checks },
        },
        { runs: spec.runs ?? 0 },
      );
    case "milestone": {
      const ws = workspaceNamed(config, spec.workspace);
      if (spec.none) return data.loadNoMilestone(ws);
      const [owner, name] = ws.repo.split("/");
      const result = await data.graphql(WORKSPACE_REPO, {
        owner,
        name,
        statusField: ws.board?.statusField ?? "Status",
        iterationField: ws.board?.iterationField ?? "Iteration",
        noMilestoneQuery: data.noMilestoneQuery(ws),
      });
      if (!result.repository) throw new Error(`Repository ${ws.repo} not found.`);
      return data.workspaceMilestones(ws, result.repository, result.noMilestone, Date.now());
    }
    case "repos": {
      const account = await data.loadRepos(config);
      return { viewer: account.viewer, reposTotal: account.reposTotal, repos: account.repos, red: account.redRepos };
    }
    case "focus": {
      const { FocusStore } = await import("./focus.js");
      const store = new FocusStore();
      await store.load();
      return { items: store.items() };
    }
    default:
      throw new Error(`Unknown source kind "${spec.kind}".`);
  }
}

/**
 * The Daypack search whose rows a search's count is kept to with picked repositories: the PR
 * one for a PR search, else the issue one.
 * @param {string} query The search.
 * @returns {"review" | "mine"}
 */
const daypackSearchOf = (query) => (/(^|\s)(is|type):pr(\s|$)/i.test(query) ? "review" : "mine");

/**
 * Rows in a Count card's order, its first few.
 * @param {Array<{ updatedAt?: number }>} rows The rows.
 * @param {{ first: number, order: "oldest" | "newest" }} wanted The spec's `rows`.
 * @returns {object[]} The first rows, least (oldest) or most (newest) recently updated first.
 */
export function firstRows(rows, { first, order }) {
  const sign = order === "newest" ? -1 : 1;
  return [...rows].sort((a, b) => sign * ((a.updatedAt ?? 0) - (b.updatedAt ?? 0))).slice(0, first);
}

/**
 * A search sorted for a Count card that lists rows: its own `sort:` dropped for the least or most recently
 * updated first. The count stays the same.
 * @param {string} query The search.
 * @param {"oldest" | "newest"} order Which come first.
 * @returns {string}
 */
export function sortedForRows(query, order) {
  const kept = tokenize(query).filter((token) => !/^sort:/i.test(token));
  return [...kept, `sort:updated-${order === "newest" ? "desc" : "asc"}`].join(" ");
}

/**
 * One issue or PR of a search, as a Count card's line reads it.
 * @param {object} node A search node (`ISSUE_COUNT_FIRST`).
 * @returns {{ kind: "issue" | "pr", repo: string | null, number: number, title: string, url: string,
 *   updatedAt: number }}
 */
const countRow = (node) => ({
  kind: node.__typename === "PullRequest" ? "pr" : "issue",
  repo: node.repository?.nameWithOwner ?? null,
  number: node.number,
  title: node.title,
  url: node.url,
  updatedAt: Date.parse(node.updatedAt),
});

/**
 * A Count card's count and first rows: one search for both, sorted the card's way, or with
 * picked repositories the Daypack's rows kept, as its count is.
 * @param {object} data data.js.
 * @param {object} spec The search spec, `as: "count"` with `rows`.
 * @param {string} query The search, tokens filled.
 * @param {boolean} empty Whether nothing can match.
 * @param {(key: string, query: string) => Promise<{ rows: object[], count: number }>} rowsOf The Daypack rows.
 * @returns {Promise<{ count: number, rows: object[] }>}
 * @throws {Error} With GitHub's message when it refuses the search.
 */
async function countWithRows(data, spec, query, empty, rowsOf) {
  if (empty) return { count: 0, rows: [] };
  if (spec.scope) {
    const kept = await rowsOf(daypackSearchOf(query), query);
    return { count: kept.count, rows: firstRows(kept.rows, spec.rows) };
  }
  const result = await data.graphql(ISSUE_COUNT_FIRST, {
    searchQuery: sortedForRows(query, spec.rows.order),
    first: spec.rows.first,
  });
  const rows = result.search.nodes.filter((node) => node?.number).map(countRow);
  return { count: result.search.issueCount, rows };
}

/**
 * A search's breakdown from GitHub: by an issue field with its values given, paged like Open bugs
 * (`bugsByPriority`); by board status or review decision from the Daypack's rows; else (assignee,
 * label prefix, a field's own values) from the first 100 issues with their fields.
 * @param {object} data data.js.
 * @param {object} spec The search spec, `as: "breakdown"`.
 * @param {string} query The search, tokens filled.
 * @param {boolean} empty Whether nothing can match.
 * @param {(key: string, query: string) => Promise<{ rows: object[], count: number }>} rowsOf The Daypack rows.
 * @returns {Promise<{ total: number, read: number, counts: Record<string, number>, order: string[] }>}
 */
async function breakdown(data, spec, query, empty, rowsOf) {
  const { by } = spec;
  if (empty) return { total: 0, read: 0, counts: {}, order: [] };
  if (by.by === "field" && by.values) {
    const result = await data.bugsByPriority({ field: by.field, values: by.values }, withScope(query, spec.scope));
    return { ...result, order: [...by.values, UNSET] };
  }
  if (by.by === "status" || by.by === "review") {
    const { rows, count } = await rowsOf(by.by === "status" ? "mine" : "review", query);
    return { total: count, read: rows.length, ...countRows(rows, rowValues(by)) };
  }
  const result = await data.graphql(NO_MILESTONE_ISSUES, {
    searchQuery: withScope(query, spec.scope),
    statusField: "Status",
    iterationField: "Iteration",
  });
  const plain = { repo: null, board: null, priorityField: by.field ?? DEFAULT_PRIORITY_FIELD };
  const rows = result.search.nodes.filter((node) => node.number).map((issue) => data.milestoneIssue(plain, issue));
  return { total: result.search.issueCount, read: rows.length, ...countRows(rows, rowValues(by)) };
}

/** A user's or an organization's login, on a board's owner. */
const OWNER_LOGIN = `owner { ... on Organization { login } ... on User { login } }`;

/** The fields a table shows of an issue and of a PR, as their GraphQL selection. */
const TABLE_SHARED = `
    number title url state createdAt updatedAt
    repository { nameWithOwner }
    author { login }
    milestone { title }
    labels(first: 10) { nodes { name } }
    assignees(first: 5) { nodes { login } }
    comments { totalCount }`;

/**
 * One issue or PR of a table, with its issue fields (Priority) and a PR's draft, review, checks
 * and review rounds (for its Re-review chip, with the document's `viewer { login }`).
 */
const TABLE_ITEM = `
  __typename
  ... on Issue {${TABLE_SHARED}
    issueType { name }
    issueFieldValues(first: 20) {
      nodes { ... on IssueFieldSingleSelectValue { name field { ... on IssueFieldCommon { name } } } }
    }
  }
  ... on PullRequest {${TABLE_SHARED}
    isDraft reviewDecision
    commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
    ${REVIEW_ROUNDS}
  }`;

/**
 * A search's first 100 issues and PRs with every field a table shows, and your login. Variables:
 * searchQuery. (Its own document, beside queries.js's, so a Table view's fetch leaves the widgets' alone.)
 */
const TABLE_SEARCH = `
query($searchQuery: String!) {
  viewer { login }
  search(type: ISSUE, query: $searchQuery, first: ${TABLE_ROWS}) {
    issueCount
    nodes { ${TABLE_ITEM} }
  }
}`;

/**
 * The fields a table shows of a board's items, by their content's ids, with each one's value of
 * the board's priority field, the board's page and your login. Built per call: the ids are written into the
 * document, as `gh api graphql -f` takes no lists. Variables: projectOwner, projectNumber, priorityField.
 * @param {string[]} ids The items' content ids (issues and PRs), at most 100.
 * @returns {string} The document.
 */
function tableNodes(ids) {
  const boardPriority = `
    projectItems(first: 10) {
      nodes {
        project { number ${OWNER_LOGIN} }
        priority: fieldValueByName(name: $priorityField) { ... on ProjectV2ItemFieldSingleSelectValue { name } }
      }
    }`;
  return `
query($projectOwner: String!, $projectNumber: Int!, $priorityField: String!) {
  viewer { login }
  owner: repositoryOwner(login: $projectOwner) { ... on ProjectV2Owner { projectV2(number: $projectNumber) { url } } }
  nodes(ids: ${JSON.stringify(ids)}) {
    ${TABLE_ITEM}
    ... on Issue { ${boardPriority} }
    ... on PullRequest { ${boardPriority} }
  }
}`;
}

/**
 * One issue or PR as a table reads it (table-model.js `tableRows` finishes it).
 * @param {object} node A `TABLE_ITEM` node.
 * @param {string} priorityField The issue field read as the priority.
 * @param {{ owner: string, number: number } | null} [board] The board whose own field of that
 *   name is read when the issue field has no value.
 * @param {string | null} [viewer] Your login: a PR also gets `viewer`, `reviewRequests` and
 *   `lastReview`, which tell a re-review (re-review.js `reviewFields`).
 * @returns {object} `{ kind, repo, number, title, url, state, isDraft, reviewDecision, checks, type,
 *   priority, assignees, labels, milestone, author, createdAt, updatedAt, comments }`, and a PR's
 *   review fields.
 */
export function tableItem(node, priorityField, board = null, viewer = null) {
  const field = node.issueFieldValues?.nodes?.find((value) => value?.field?.name === priorityField)?.name;
  const onBoard = board
    ? node.projectItems?.nodes?.find(
        (item) => item?.project?.number === board.number && item.project.owner?.login === board.owner,
      )?.priority?.name
    : null;
  return {
    kind: node.__typename === "PullRequest" ? "pr" : "issue",
    repo: node.repository?.nameWithOwner ?? null,
    number: node.number,
    title: node.title ?? "",
    url: node.url ?? null,
    state: node.state ?? null,
    isDraft: Boolean(node.isDraft),
    reviewDecision: node.reviewDecision ?? null,
    checks: node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null,
    type: node.issueType?.name ?? null,
    priority: field ?? onBoard ?? null,
    assignees: (node.assignees?.nodes ?? []).map((who) => who.login),
    labels: (node.labels?.nodes ?? []).map((label) => label.name),
    milestone: node.milestone?.title ?? null,
    author: node.author?.login ?? null,
    createdAt: node.createdAt ? Date.parse(node.createdAt) : null,
    updatedAt: node.updatedAt ? Date.parse(node.updatedAt) : null,
    comments: node.comments?.totalCount ?? null,
    ...(node.timelineItems ? reviewFields(node, viewer) : {}),
  };
}

/**
 * A table search's rows and count, from GitHub.
 * @param {object} data data.js.
 * @param {object} spec The search spec, `as: "table"`.
 * @param {string} query The search, tokens filled.
 * @param {boolean} empty Whether nothing can match.
 * @returns {Promise<{ rows: object[], count: number }>}
 * @throws {Error} With GitHub's message when it refuses the search.
 */
async function tableSearch(data, spec, query, empty) {
  if (empty) return { rows: [], count: 0 };
  const result = await data.graphql(TABLE_SEARCH, { searchQuery: withScope(query, spec.scope) });
  const viewer = result.viewer?.login ?? null;
  const rows = result.search.nodes
    .filter((node) => node?.number)
    .map((node) => tableItem(node, spec.priorityField, null, viewer));
  return { rows, count: result.search.issueCount };
}

/**
 * A board's page on GitHub with a filter typed in.
 * @param {string | null} url The board's page.
 * @param {string} filter The board filter.
 * @returns {string | null}
 */
const boardPage = (url, filter) => (url && filter ? `${url}?filterQuery=${encodeURIComponent(filter)}` : url);

/**
 * A board's result with the fields a table shows: its first 100 items' issues and PRs fetched
 * again by id (one request), laid over the board's own fields, and the board's page.
 * @param {object} data data.js.
 * @param {object} ws The workspace, with a board.
 * @param {object} board `loadBoardView()`'s result.
 * @param {string} priorityField The field read as the priority (an issue field, else the board's).
 * @returns {Promise<object>} The result, with `url`.
 * @throws {Error} With GitHub's message when it refuses.
 */
async function withTableFields(data, ws, board, priorityField) {
  const ids = board.items
    .slice(0, TABLE_ROWS)
    .map((item) => item.contentId)
    .filter(Boolean);
  const result = await data.graphql(tableNodes(ids), {
    projectOwner: ws.board.owner,
    projectNumber: ws.board.number,
    priorityField,
  });
  const byId = new Map(ids.map((id, index) => [id, result.nodes?.[index]]));
  const viewer = result.viewer?.login ?? null;
  const items = board.items.map((item) => {
    const node = byId.get(item.contentId);
    return node?.number ? { ...item, ...tableItem(node, priorityField, ws.board, viewer), status: item.status } : item;
  });
  return { ...board, items, url: boardPage(result.owner?.projectV2?.url ?? null, board.filter) };
}

/**
 * A board's PRs as a PR list reads them: its issues and drafts left out, the PRs given a PR row's
 * fields by `withFields` (fetched by id, or made up in the demo). With no PRs nothing is fetched.
 * @param {object} board `loadBoardView()`'s result.
 * @param {(board: object) => Promise<object>} withFields Gives a board result (its items the PRs)
 *   back with every item's fields and the board's `url`.
 * @returns {Promise<{ filter: string, total: number, rows: object[], count: number, url: string | null }>}
 *   `rows` the PRs in the board's order, `count` how many there are, `total` every item the
 *   filter matched.
 * @throws {Error} With GitHub's message when the fields can't be fetched.
 */
export async function boardPrs(board, withFields) {
  const prs = board.items.filter((item) => item.kind === "pr");
  const filled = prs.length ? await withFields({ ...board, items: prs }) : { items: [], url: null };
  return { filter: board.filter, total: board.total, rows: filled.items, count: prs.length, url: filled.url ?? null };
}

/** Made-up people for the demo's table fields that its data leaves out. */
const DEMO_PEOPLE = ["mara-v", "lena-k", "tobi-s", "demo-lead"];

/**
 * A demo row with the fields a table shows that the made-up data leaves out, made up from its
 * number so they stay the same from one draw to the next.
 * @param {object} row A made-up issue, PR or board item.
 * @param {object} config The demo settings.
 * @param {number} now Milliseconds since the epoch.
 * @returns {object} The row, every table field filled.
 */
function demoTableRow(row, config, now) {
  const n = Number(row.number) || 0;
  const known = config.workspaces.some((each) => each.repo === row.repo);
  const madeUpPriority = row.type === "Bug" && known ? DEFAULT_PRIORITIES[n % DEFAULT_PRIORITIES.length] : null;
  const updatedAt = row.updatedAt ?? now - ((n % 17) + 1) * 3600000;
  return {
    ...row,
    kind: row.kind ?? "issue",
    state: row.state ?? (row.closed ? "CLOSED" : "OPEN"),
    priority: row.priority ?? madeUpPriority,
    labels: row.labels ?? [],
    assignees: (row.assignees ?? []).map((who) => who.login ?? who),
    milestone: row.milestone?.title ?? row.milestone ?? null,
    author: row.author ?? DEMO_PEOPLE[n % DEMO_PEOPLE.length],
    createdAt: row.createdAt ?? updatedAt - ((n % 23) + 2) * 86400000,
    updatedAt,
    comments: row.comments ?? (n * 7) % 13,
  };
}

/**
 * Every made-up issue and PR the demo knows, each once with every field it has anywhere: the
 * Daypack's pool, each workspace's milestones and issues without one, and the boards' cards.
 * @param {object} demo demo-data.js.
 * @param {object} model The demo model.
 * @param {object} config The demo settings.
 * @returns {object[]} The rows, table fields filled (`demoTableRow`).
 */
function demoTablePool(demo, model, config) {
  const byKey = new Map();
  /**
   * Adds a row, or fills the fields an earlier one of the same item left out.
   * @param {object} row The row.
   * @param {object} [extra] Fields the row's list knows, such as its milestone.
   * @returns {void}
   */
  const add = (row, extra = {}) => {
    if (!row?.repo || row.number == null) return;
    const key = `${row.repo}#${row.number}`;
    const merged = { ...byKey.get(key) };
    for (const [field, value] of Object.entries({ ...extra, ...row })) {
      const empty = merged[field] == null || (Array.isArray(merged[field]) && !merged[field].length);
      if (empty) merged[field] = value;
    }
    byKey.set(key, merged);
  };
  for (const row of model.account.pool ?? []) add(row);
  for (const ws of config.workspaces) {
    const wsModel = model.workspaces[ws.name] ?? {};
    for (const each of wsModel.milestones?.list ?? []) {
      for (const issue of [...(each.issues ?? []), ...(each.onHold ?? [])]) add(issue, { milestone: each.title });
    }
    if (ws.repo) {
      const none = demo.demoNoMilestone(ws);
      for (const issue of [...(none.issues ?? []), ...(none.onHold ?? [])]) add(issue);
    }
    for (const item of wsModel.boardView?.items ?? []) add(item);
  }
  const now = Date.now();
  return [...byKey.values()].map((row) => demoTableRow(row, config, now));
}

/**
 * Fetches one spec from demo-data.js's made-up data, for `props.demo`: the same shapes as
 * `loadOne`, and nothing is fetched or read. Searches match the made-up PRs and issues
 * (`matchesSearch`, plus their `repo:` terms); the rest come from the demo's workspace models.
 * @param {object} spec A spec from `resolveSource`.
 * @param {object} config The demo settings (`demoConfig()`).
 * @returns {Promise<any>} The spec's data.
 * @throws {Error} For a spec that can't be fetched, or a workspace the demo has no data for.
 */
export async function demoFetcher(spec, config) {
  if (!spec || spec.missing) throw new Error(spec?.message ?? "This widget has no source to fetch.");
  const demo = await import("./demo-data.js");
  const model = demo.demoModel(config);
  const account = model.account;
  const wsModel = (name) => {
    const found = model.workspaces[name];
    if (!found) throw new Error(`The demo has no workspace named "${name}".`);
    return found;
  };
  const wsOfRepo = (repo) => config.workspaces.find((ws) => ws.repo === repo);
  const lookups = {
    next: (repo) => demoLookupNext(repo, config),
    labels: async (repo) => model.workspaces[wsOfRepo(repo)?.name]?.customer?.labels ?? [],
  };
  switch (spec.kind) {
    case "search": {
      const { text: query, empty } = await fillAtFetch(spec, spec.query, lookups);
      const url = `https://github.com/search?type=issues&q=${encodeURIComponent(query)}`;
      // The demo workspaces' own tiles count made-up issues the account's pool doesn't hold.
      const tiles = Object.values(model.workspaces).find(
        (each) => each.queries?.triageQuery === query || each.queries?.bugsQuery === query,
      );
      const repos = tokenize(query)
        .filter((token) => /^repo:/i.test(token))
        .map((token) => token.slice("repo:".length));
      const keep = (row) =>
        (!repos.length || repos.includes(row.repo)) &&
        (!spec.scope || spec.scope.includes(row.repo)) &&
        matchesSearch(row, query, account.viewer);
      if (spec.as === "table") {
        const rows = empty ? [] : demoTablePool(demo, model, config).filter(keep);
        return { rows: rows.slice(0, TABLE_ROWS), count: rows.length, query, url };
      }
      const matched = empty ? [] : (account.pool ?? []).filter(keep);
      /** A count's result, with its first rows when a card asks for them. */
      const withCount = (number) => ({
        count: number,
        ...(spec.rows ? { rows: firstRows(matched, spec.rows) } : {}),
        query,
        url,
      });
      if (spec.as === "count" && typeof spec.labelMatch === "string") {
        return withCount(empty ? 0 : (model.workspaces[wsOfRepo(spec.repo)?.name]?.customer?.count ?? 0));
      }
      if (tiles?.queries.triageQuery === query && spec.as === "count") return withCount(tiles.counts.triage);
      if (tiles?.queries.bugsQuery === query && spec.as === "count") return withCount(tiles.bugs.total);
      if (tiles?.queries.bugsQuery === query && spec.by?.by === "field") {
        const order = [...(spec.by.values ?? Object.keys(tiles.bugs.counts).filter((value) => value !== UNSET)), UNSET];
        return { ...tiles.bugs, order, by: spec.by, query, url };
      }
      const rows =
        spec.as === "prs"
          ? matched.filter((row) => row.kind === "pr")
          : spec.as === "issues"
            ? matched.filter((row) => row.kind === "issue")
            : matched;
      if (spec.as === "prs" || spec.as === "issues") return { rows, count: rows.length, query, url };
      if (spec.as === "count") return withCount(rows.length);
      if (spec.by.by === "none") return { total: rows.length, read: 0, counts: {}, order: [], by: spec.by, query, url };
      const counted = countRows(rows, rowValues(spec.by));
      return { total: rows.length, read: rows.length, ...counted, by: spec.by, query, url };
    }
    case "board": {
      const ws = workspaceNamed(config, spec.workspace);
      const { text: filter } = await fillAtFetch(spec, spec.filter, lookups);
      const board = demo.demoBoardView({ ...ws, boardView: { query: filter, statuses: [] } });
      if (!board) throw new Error(`The demo has no board for ${ws.name}.`);
      const since = demo.demoBoardSince(board, model.workspaces[ws.name]);
      /** The board's items with every table field, made up as `withTableFields` would fetch them. */
      const withFields = async (board) => {
        const pool = new Map(demoTablePool(demo, model, config).map((row) => [`${row.repo}#${row.number}`, row]));
        const now = Date.now();
        const items = board.items.map((item) => ({
          ...demoTableRow({ ...pool.get(`${item.repo}#${item.number}`), ...item }, config, now),
          status: item.status,
        }));
        const url = boardPage(`https://github.com/orgs/${ws.board.owner}/projects/${ws.board.number}`, board.filter);
        return { ...board, items, url };
      };
      if (spec.table) return withByStatus(await withFields(since), ws);
      if (spec.as === "prs") return boardPrs(since, withFields);
      return withByStatus(since, ws);
    }
    case "workflow": {
      const run = model.workspaces[wsOfRepo(spec.repo)?.name]?.nightly ?? null;
      return run && spec.runs ? { ...run, runs: demo.demoRuns(run, spec.runs) } : run;
    }
    case "milestone": {
      const ws = workspaceNamed(config, spec.workspace);
      if (spec.none) return demo.demoNoMilestone(ws);
      const milestones = wsModel(ws.name).milestones;
      if (!milestones) throw new Error(`The demo has no milestones for ${ws.name}.`);
      return milestones;
    }
    case "repos":
      return { viewer: account.viewer, reposTotal: account.reposTotal, repos: account.repos, red: account.redRepos };
    case "focus":
      return { items: demo.demoFocus() };
    default:
      throw new Error(`Unknown source kind "${spec.kind}".`);
  }
}
