// The Table layout's model: its columns, its one sort, which columns fit, and its rows from a
// sources.js result. No UI, and nothing Herdr's: it runs under `node --test`.
//
// A Table view keeps `source` (package 16's Source: `{ kind: "search", query, where? }` or
// `{ kind: "board", workspace, filter }`, or a saved filter's `{ filter }`, which every function
// here reads as the inline source it stands for, from the settings' `filters`: `tableSourceOf`),
// `columns` (column ids, Title always first) and `sort`
// (`{ by, dir }` or null for the source's order). Its rows come from sources.js: `tableWidget`
// gives `resolveSource` what it resolves to the `table: true` spec, and `tableRows` reads what
// that spec loads (a search's `rows`, a board's `items`), the first 100.

import { DEFAULT_PRIORITIES } from "./defaults.js";
import { withSourceOf } from "./filters.js";

/** How many rows a table shows: the first 100 its source finds. */
export const MAX_ROWS = 100;

/** The narrowest Title may get before columns drop from the right, in pixels. */
export const TITLE_MIN = 220;

/** A cell's padding on each side, in pixels: a column's width includes it. */
export const CELL_PAD = 10;

/** Both kinds of source. */
const BOTH = ["search", "board"];

/**
 * Two strings compared as people read them: runs of digits as numbers ("v2.10" after "v2.9"),
 * the rest ignoring case. Written out, as Herdr's script engine has no `Intl`.
 * @param {string} a One string.
 * @param {string} b The other.
 * @returns {number} Below 0 when `a` goes first.
 */
function naturalCompare(a, b) {
  /** A string's runs of digits and of the rest, lowercased. */
  const parts = (text) => text.toLowerCase().match(/\d+|\D+/g) ?? [];
  const left = parts(a);
  const right = parts(b);
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const x = left[index];
    const y = right[index];
    const numbers = /^\d/.test(x) && /^\d/.test(y);
    const order = numbers ? Number(x) - Number(y) : x < y ? -1 : x > y ? 1 : 0;
    if (order) return order;
  }
  return left.length - right.length;
}

/**
 * A rank and a name, compared rank first: a value in a known order (a priority, a status), with
 * the ones outside it after, by name.
 * @param {number} rank The value's place in its order, or -1 when it isn't in it.
 * @param {string} name The value.
 * @returns {[number, string]}
 */
const ranked = (rank, name) => [rank < 0 ? Number.MAX_SAFE_INTEGER : rank, name];

/**
 * A column of the table:
 * - `label`: the header's words and the Columns menu's;
 * - `kinds`: the sources it exists for ("board": only rows from a board have it);
 * - `width`: its fixed width in pixels (padding included), or "rest" for Title, which takes what is left;
 * - `sortable`: whether a click on its header sorts by it;
 * - `value(row)`: what it sorts by, null for none (always last): a number, a string, or `[rank, name]`.
 * @typedef {{ label: string, kinds: string[], width: number | "rest", sortable: boolean,
 *   value(row: object): any }} Column
 */

/** @type {Record<string, Column>} Every column, in the Columns menu's order. */
export const COLUMNS = {
  title: { label: "Title", kinds: BOTH, width: "rest", sortable: true, value: (row) => row.title || null },
  repo: { label: "Repository", kinds: BOTH, width: 120, sortable: true, value: (row) => row.repo },
  status: {
    label: "Status",
    kinds: ["board"],
    width: 116,
    sortable: true,
    value: (row) => (row.status ? ranked(row.statusRank ?? -1, row.status) : null),
  },
  iteration: { label: "Iteration", kinds: ["board"], width: 110, sortable: true, value: (row) => row.iteration },
  priority: {
    label: "Priority",
    kinds: BOTH,
    width: 92,
    sortable: true,
    value: (row) => (row.priority ? ranked(row.priorityRank ?? -1, row.priority) : null),
  },
  assignees: {
    label: "Assignees",
    kinds: BOTH,
    width: 96,
    sortable: true,
    value: (row) => row.assignees?.[0] ?? null,
  },
  labels: { label: "Labels", kinds: BOTH, width: 150, sortable: true, value: (row) => row.labels?.[0] ?? null },
  milestone: { label: "Milestone", kinds: BOTH, width: 100, sortable: true, value: (row) => row.milestone },
  type: { label: "Type", kinds: BOTH, width: 96, sortable: true, value: (row) => row.type },
  author: { label: "Author", kinds: BOTH, width: 104, sortable: true, value: (row) => row.author },
  created: { label: "Created", kinds: BOTH, width: 80, sortable: true, value: (row) => row.createdAt },
  updated: { label: "Updated", kinds: BOTH, width: 80, sortable: true, value: (row) => row.updatedAt },
  comments: { label: "Comments", kinds: BOTH, width: 88, sortable: true, value: (row) => row.comments },
};

/** The columns a new table shows, by its source's kind. */
export const DEFAULT_COLUMNS = {
  search: ["title", "repo", "priority", "assignees", "labels", "updated"],
  board: ["title", "status", "priority", "assignees", "iteration", "updated"],
};

/**
 * A table's source as its rows read it: a saved filter (`{ filter }`) as the inline search or
 * board source it stands for (filters.js `sourceOf`), `{ missing, message }` when that filter is
 * gone; any other source as it is.
 * @param {object | null | undefined} source The table's source.
 * @param {object} [config] The settings, with the saved `filters`.
 * @returns {object | null | undefined} The source.
 */
export const tableSourceOf = (source, config) => withSourceOf({ type: "table", source }, config?.filters).source;

/**
 * A source's kind, as the columns know it.
 * @param {{ kind?: string } | null | undefined} source The table's source.
 * @param {object} [config] The settings, for a saved filter's kind.
 * @returns {"search" | "board"}
 */
const kindOf = (source, config) => (tableSourceOf(source, config)?.kind === "board" ? "board" : "search");

/**
 * The pseudo-widget sources.js resolves a Table view's source through: `resolveSource(tableWidget(view),
 * "*", config, known)` gives its `table: true` spec, and `sourceKey` that spec's key.
 * @param {{ source?: object }} view The view (or its draft, which may hold another source).
 * @returns {{ id: string, type: "table", source: object | undefined }}
 */
export function tableWidget(view) {
  return { id: `table-${view?.id ?? "draft"}`, type: "table", source: view?.source };
}

/**
 * The columns a source can show, in the Columns menu's order: Status and Iteration only for a
 * board's rows (a saved filter's: its board's items).
 * @param {{ kind?: string } | null | undefined} source The table's source.
 * @param {object} [config] The settings, for a saved filter's kind.
 * @returns {string[]} Column ids.
 */
export function availableColumns(source, config) {
  const kind = kindOf(source, config);
  return Object.keys(COLUMNS).filter((id) => COLUMNS[id].kinds.includes(kind));
}

/**
 * A view's columns as the table shows them: known, each once, available for the source, Title
 * first; the source's defaults when it has none.
 * @param {string[] | undefined} columns The view's `columns`.
 * @param {{ kind?: string } | null | undefined} source The table's source.
 * @param {object} [config] The settings, for a saved filter's kind.
 * @returns {string[]} Column ids, "title" first.
 */
export function shownColumns(columns, source, config) {
  const allowed = new Set(availableColumns(source, config));
  const wanted = Array.isArray(columns) && columns.length ? columns : DEFAULT_COLUMNS[kindOf(source, config)];
  const kept = [...new Set(wanted)].filter((id) => id !== "title" && allowed.has(id));
  return ["title", ...kept];
}

/**
 * The Columns menu's rows: the shown columns in their order (Title first, fixed), then the other
 * available ones in COLUMNS order, and for a search the board-only columns it can't have.
 * @param {string[] | undefined} columns The view's `columns`.
 * @param {{ kind?: string } | null | undefined} source The table's source.
 * @param {object} [config] The settings, for a saved filter's kind.
 * @returns {{ rows: { id: string, label: string, shown: boolean, fixed: boolean }[],
 *   boardOnly: { id: string, label: string }[] }}
 */
export function columnMenu(columns, source, config) {
  const shown = shownColumns(columns, source, config);
  const rest = availableColumns(source, config).filter((id) => !shown.includes(id));
  const rows = [
    ...shown.map((id) => ({ id, label: COLUMNS[id].label, shown: true, fixed: id === "title" })),
    ...rest.map((id) => ({ id, label: COLUMNS[id].label, shown: false, fixed: false })),
  ];
  const boardOnly =
    kindOf(source, config) === "board"
      ? []
      : Object.keys(COLUMNS)
          .filter((id) => !COLUMNS[id].kinds.includes("search"))
          .map((id) => ({ id, label: COLUMNS[id].label }));
  return { rows, boardOnly };
}

/**
 * The columns with one shown or hidden: a hidden one goes on the end. Title stays.
 * @param {string[]} columns The shown columns (`shownColumns`).
 * @param {string} id The column.
 * @returns {string[]}
 */
export function toggleColumn(columns, id) {
  if (id === "title" || !COLUMNS[id]) return columns;
  return columns.includes(id) ? columns.filter((each) => each !== id) : [...columns, id];
}

/**
 * The shown columns with one moved to a place among them: Title stays first.
 * @param {string[]} columns The shown columns (`shownColumns`).
 * @param {string} id The column moved.
 * @param {number} toIndex Its new index among the shown columns (1 is right after Title).
 * @returns {string[]}
 */
export function moveColumn(columns, id, toIndex) {
  const from = columns.indexOf(id);
  if (id === "title" || from < 0) return columns;
  const rest = columns.filter((each) => each !== id);
  const at = Math.max(1, Math.min(rest.length, Math.round(toIndex)));
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/**
 * Two sort values compared: numbers, strings (as people read them), or `[rank, name]`.
 * @param {any} a One value, not null.
 * @param {any} b The other, not null.
 * @returns {number} Below 0 when `a` goes first.
 */
function compareValues(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
      const order = compareValues(a[index] ?? "", b[index] ?? "");
      if (order) return order;
    }
    return 0;
  }
  if (typeof a === "number" && typeof b === "number") return a - b;
  return naturalCompare(String(a), String(b));
}

/**
 * Rows in a sort's order: by its column's values, up or down, rows without a value last either
 * way, equal ones in the source's order. No sort keeps the source's order.
 * @param {object[]} rows The rows (`tableRows`).
 * @param {{ by: string, dir: "asc" | "desc" } | null | undefined} sort The sort.
 * @returns {object[]} A new array.
 */
export function sortRows(rows, sort) {
  const column = sort ? COLUMNS[sort.by] : null;
  if (!column?.sortable) return [...rows];
  const sign = sort.dir === "desc" ? -1 : 1;
  const keyed = rows.map((row, index) => {
    const value = column.value(row);
    return { row, index, value: value === undefined || value === "" ? null : value };
  });
  keyed.sort((a, b) => {
    if (a.value === null || b.value === null) {
      if (a.value === b.value) return a.index - b.index;
      return a.value === null ? 1 : -1;
    }
    return sign * compareValues(a.value, b.value) || a.index - b.index;
  });
  return keyed.map((each) => each.row);
}

/**
 * The sort after a click on a column's header: up, then down, then back to the source's order.
 * A click on another column sorts by it, up.
 * @param {{ by: string, dir: "asc" | "desc" } | null | undefined} sort The sort now.
 * @param {string} columnId The column clicked.
 * @returns {{ by: string, dir: "asc" | "desc" } | null}
 */
export function nextSort(sort, columnId) {
  if (!COLUMNS[columnId]?.sortable) return sort ?? null;
  if (!sort || sort.by !== columnId) return { by: columnId, dir: "asc" };
  return sort.dir === "asc" ? { by: columnId, dir: "desc" } : null;
}

/**
 * The columns that fit a width: from the right, columns drop until Title has `TITLE_MIN`. Title and
 * the first column after it always stay.
 * @param {string[]} columns The shown columns, Title first.
 * @param {number} widthPx The table's width, in pixels; 0 or less for not measured yet (all stay).
 * @returns {string[]}
 */
export function visibleColumns(columns, widthPx) {
  const kept = [...columns];
  if (!(widthPx > 0)) return kept;
  /** The fixed columns' widths together, in pixels. */
  const fixed = (list) =>
    list.reduce((sum, id) => sum + (typeof COLUMNS[id]?.width === "number" ? COLUMNS[id].width : 0), 0);
  while (kept.length > 2 && widthPx - fixed(kept) < TITLE_MIN) kept.pop();
  return kept;
}

/**
 * The priorities and statuses a source's rows rank by: Alp's priorities (defaults.js), and its
 * workspace's statuses, or for a search every workspace's, in their order.
 * @param {{ kind?: string, workspace?: string, where?: any } | null | undefined} source The source.
 * @param {object} [config] The settings (a saved filter's workspace from its `filters`).
 * @returns {{ priorities: string[], statuses: string[] }}
 */
export function ranksFor(source, config) {
  const workspaces = config?.workspaces ?? [];
  const rows = tableSourceOf(source, config);
  const named = rows?.kind === "board" ? rows.workspace : rows?.where?.workspace;
  const ws = named ? workspaces.find((each) => each.name === named) : null;
  const from = ws ? [ws] : workspaces;
  const priorities = [...DEFAULT_PRIORITIES];
  const statuses = [...new Set(from.flatMap((each) => each.statuses ?? []))];
  return { priorities, statuses };
}

/**
 * Logins from a list of people, as search rows (strings) and board items (`{ login }`) hold them.
 * @param {Array<string | { login: string }> | undefined} people The people.
 * @returns {string[]}
 */
const loginsOf = (people) => (people ?? []).map((who) => (typeof who === "string" ? who : who?.login)).filter(Boolean);

/**
 * A time as a number of milliseconds, from a number or an ISO string.
 * @param {number | string | null | undefined} time The time.
 * @returns {number | null}
 */
function timeOf(time) {
  if (typeof time === "number") return Number.isFinite(time) ? time : null;
  if (typeof time === "string") {
    const parsed = Date.parse(time);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * One table row from a search row or a board item.
 * @param {object} item The row or item.
 * @param {{ priorities: string[], statuses: string[] }} ranks What priorities and statuses rank by.
 * @returns {object} The row: `{ key, kind, repo, number, title, url, state, isDraft, checks,
 *   reviewDecision, status, statusRank, iteration, priority, priorityRank, assignees, labels,
 *   milestone, author, createdAt, updatedAt, comments, type, viewer, reviewRequests, lastReview }`
 *   (the last three tell a PR's re-review, re-review.js).
 */
function tableRow(item, ranks) {
  const kind = item.kind ?? (item.number == null ? "draft" : "issue");
  const repo = item.repo ?? null;
  const number = item.number ?? null;
  const milestone = typeof item.milestone === "string" ? item.milestone : (item.milestone?.title ?? null);
  return {
    key: number != null ? `${kind}:${repo ?? ""}#${number}` : `${kind}:${item.itemId ?? item.title ?? ""}`,
    kind,
    repo,
    number,
    title: item.title ?? "",
    url: item.url ?? null,
    state: item.state ?? (item.closed ? "CLOSED" : null),
    isDraft: Boolean(item.isDraft),
    checks: item.checks ?? null,
    reviewDecision: item.reviewDecision ?? null,
    status: item.status ?? null,
    statusRank: item.status ? ranks.statuses.indexOf(item.status) : -1,
    iteration: item.iteration ?? null,
    priority: item.priority ?? null,
    priorityRank: item.priority ? ranks.priorities.indexOf(item.priority) : -1,
    assignees: loginsOf(item.assignees),
    labels: [...(item.labels ?? [])].map((label) => (typeof label === "string" ? label : label?.name)).filter(Boolean),
    milestone,
    author: typeof item.author === "string" ? item.author : (item.author?.login ?? null),
    createdAt: timeOf(item.createdAt),
    updatedAt: timeOf(item.updatedAt),
    comments: Number.isFinite(item.comments) ? item.comments : null,
    type: item.type ?? null,
    viewer: item.viewer ?? null,
    reviewRequests: Array.isArray(item.reviewRequests) ? item.reviewRequests : [],
    lastReview: item.lastReview ?? null,
  };
}

/**
 * A sources.js result as table rows, the first 100: a search's `rows` or a board's `items`, each
 * with every column's field (null where the source has none).
 * @param {object | null | undefined} result The spec's `data`.
 * @param {{ kind?: string } | null | undefined} source The table's source.
 * @param {object} [config] The settings, for the order priorities and statuses sort in, and a
 *   saved filter's kind.
 * @returns {object[]} The rows, in the source's order.
 */
export function tableRows(result, source, config) {
  const items = kindOf(source, config) === "board" ? result?.items : result?.rows;
  if (!Array.isArray(items)) return [];
  const ranks = ranksFor(source, config);
  return items.slice(0, MAX_ROWS).map((item) => tableRow(item, ranks));
}

/**
 * How many items the source finds in all: GitHub's count for a search, the board's total.
 * @param {object | null | undefined} result The spec's `data`.
 * @returns {number}
 */
export function tableTotal(result) {
  const total = result?.count ?? result?.total;
  if (Number.isFinite(total)) return total;
  return (result?.rows ?? result?.items ?? []).length;
}

/**
 * A count in words, its noun from the rows: "23 issues", "1 PR", "5 items" for a mix or drafts.
 * @param {object[]} rows The rows shown.
 * @param {number} total How many the source finds.
 * @returns {string}
 */
export function countWords(rows, total) {
  const kinds = new Set(rows.map((row) => row.kind));
  let noun = ["item", "items"];
  if (kinds.size === 1 && kinds.has("pr")) noun = ["PR", "PRs"];
  else if (kinds.size <= 1 && !kinds.has("draft")) noun = ["issue", "issues"];
  return `${total} ${total === 1 ? noun[0] : noun[1]}`;
}

/**
 * The footer's words: the count (`countWords`), or "Showing 100 of 240" when the source finds
 * more than the table shows.
 * @param {object[]} rows The rows shown.
 * @param {number} total How many the source finds.
 * @returns {string}
 */
export function footerWords(rows, total) {
  return total > rows.length ? `Showing ${rows.length} of ${total}` : countWords(rows, total);
}

/**
 * The table as it stands: the view with its draft laid over it.
 * @param {{ source?: object, columns?: string[], sort?: object | null }} view The saved view.
 * @param {{ source?: object, columns?: string[], sort?: object | null } | null | undefined} draft
 *   The unsaved changes, if any.
 * @param {object} [config] The settings, for a saved filter's kind.
 * @returns {{ source: object | undefined, columns: string[], sort: object | null }} `source` as
 *   the view keeps it (a saved filter's `{ filter }` too: `tableSourceOf` reads it); `columns` as
 *   shown (`shownColumns`).
 */
export function effectiveTable(view, draft, config) {
  const source = draft && "source" in draft ? draft.source : view?.source;
  const columns = draft && "columns" in draft ? draft.columns : view?.columns;
  const sort = draft && "sort" in draft ? draft.sort : view?.sort;
  return { source, columns: shownColumns(columns, source, config), sort: sort ?? null };
}

/**
 * JSON with every object's keys sorted, so equal values read the same.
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
 * Whether a table's draft shows something other than the saved view: another source, other
 * columns (as shown) or another sort.
 * @param {object} view The saved view.
 * @param {object | null | undefined} draft The unsaved changes.
 * @param {object} [config] The settings, for a saved filter's kind.
 * @returns {boolean}
 */
export function draftDiffers(view, draft, config) {
  if (!draft) return false;
  const saved = effectiveTable(view, null, config);
  const now = effectiveTable(view, draft, config);
  return stable(saved) !== stable(now);
}
