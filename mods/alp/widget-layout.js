// What a dashboard widget shows at its size, as data: the grid's pixel sizes, the lines a list
// widget draws (rows and group headings) from its source's result, how many of them fit in the
// widget's fixed height (D2: the rest scroll inside, and the footer says "5 more ↓"), and how many
// grid rows a widget needs to show all of them (the grid's double-click "fit height"). No UI:
// widgets.js draws what this works out, and `node --test` runs it.

import { TYPES, showOf } from "./widget-schema.js";

/** A grid row's height and the gap between rows and columns, in pixels (DashRules). */
export const GRID = { rowPx: 66, gapPx: 10 };

/**
 * A widget's frame: its padding, its header's height and the gap under the header, in pixels.
 * A number widget (1 row high) has its own, tighter padding.
 */
export const FRAME = { pad: 12, header: 22, headerGap: 8, tilePadX: 10, tilePadY: 6 };

/**
 * A list's lines, in pixels: a row (an issue, a PR, a repository), a group heading, the gap
 * between lines, and the "N more ↓" footer (with the gap over it).
 */
export const LINE = { row: 28, heading: 22, gap: 2, footer: 18 };

/** The number types: one grid row high, drawn as a tile. */
const NUMBER_TYPES = new Set(["count", "statistics", "action"]);

/** A column count from which a list spreads its groups side by side, and its rows gain chips. */
export const SPREAD = { columns: 4, chips: 3 };

/**
 * Whether a type draws as a number tile (`count`, `statistics`, `action`), not a list.
 * @param {string} type The widget's type.
 * @returns {boolean}
 */
export const isNumberType = (type) => NUMBER_TYPES.has(type);

/**
 * A widget's height in pixels for its rows: every row, and the gaps between them.
 * @param {number} h Grid rows, 1 or more.
 * @returns {number} Pixels.
 */
export const cellHeight = (h) => Math.max(1, h) * GRID.rowPx + (Math.max(1, h) - 1) * GRID.gapPx;

/**
 * A list widget's body height: its cell less the frame's padding and its header.
 * @param {number} h Grid rows.
 * @returns {number} Pixels, never below 0.
 */
export const bodyHeight = (h) => Math.max(0, cellHeight(h) - 2 * FRAME.pad - FRAME.header - FRAME.headerGap);

/**
 * One line's height.
 * @param {{ kind: "row" | "heading" | "band", px?: number }} line A row, a heading, or a band of
 *   its own height (a progress band, an error line).
 * @returns {number} Pixels.
 */
const lineHeight = (line) => (line.kind === "heading" ? LINE.heading : line.kind === "band" ? line.px : LINE.row);

/**
 * The height lines take stacked, with the gaps between them.
 * @param {Array<{ kind: string, px?: number }>} lines The lines.
 * @returns {number} Pixels; 0 for none.
 */
export function linesHeight(lines) {
  if (!lines.length) return 0;
  return lines.reduce((sum, line) => sum + lineHeight(line), 0) + (lines.length - 1) * LINE.gap;
}

/**
 * How many lines, top first, fit whole in a height.
 * @param {Array<{ kind: string, px?: number }>} lines The lines.
 * @param {number} room The height.
 * @returns {number} The lines that fit.
 */
function countFitting(lines, room) {
  let used = 0;
  let shown = 0;
  for (const line of lines) {
    const next = used + (shown ? LINE.gap : 0) + lineHeight(line);
    if (next > room) break;
    used = next;
    shown += 1;
  }
  return shown;
}

/**
 * The rows (not headings) after the lines that show.
 * @param {Array<{ kind: string }>} lines The lines.
 * @param {number} shown How many show.
 * @returns {number} Rows.
 */
const rowsAfter = (lines, shown) => lines.slice(shown).filter((line) => line.kind === "row").length;

/**
 * How many of a list's lines show in a height, and how many rows are below them. When all of them
 * fit there is no footer; else the footer takes its room and says how many rows don't show.
 * @param {Array<{ kind: string, px?: number }>} lines The lines, top first.
 * @param {number} px The height they have.
 * @returns {{ shown: number, more: number, footer: boolean }} `shown`: the lines that fit whole;
 *   `more`: the rows (not headings) after them.
 */
export function fitLines(lines, px) {
  if (linesHeight(lines) <= px) return { shown: lines.length, more: 0, footer: false };
  const shown = countFitting(lines, px - LINE.footer - LINE.gap);
  const more = rowsAfter(lines, shown);
  return { shown, more, footer: more > 0 };
}

/**
 * Lines side by side (a list's groups as columns, at 4 columns). When the tallest fits, every
 * line shows; else each column is cut to the room above the one footer they share, and the
 * footer counts every column's rows that don't show.
 * @param {Array<Array<{ kind: string, px?: number }>>} columns Each column's lines.
 * @param {number} px The height they have.
 * @returns {{ shown: number[], more: number, footer: boolean }} The lines each column shows.
 */
export function fitColumns(columns, px) {
  const tallest = Math.max(0, ...columns.map(linesHeight));
  if (tallest <= px) return { shown: columns.map((lines) => lines.length), more: 0, footer: false };
  const room = px - LINE.footer - LINE.gap;
  const shown = columns.map((lines) => countFitting(lines, room));
  const more = columns.reduce((sum, lines, index) => sum + rowsAfter(lines, shown[index]), 0);
  return { shown, more, footer: more > 0 };
}

/**
 * The footer's words: how many rows are below the ones that show.
 * @param {number} more The rows that don't show.
 * @returns {string} Such as "5 more ↓"; "" for none.
 */
export const moreWords = (more) => (more > 0 ? `${more} more ↓` : "");

/**
 * The row budget: how many rows of a plain list (no headings) show in a widget `h` rows high
 * when there are more than fit, the footer under them.
 * @param {number} h Grid rows.
 * @param {{ footer?: boolean }} [options] `footer`: false for the budget when everything fits.
 * @returns {number} Rows, 0 or more.
 */
export function rowBudget(h, { footer = true } = {}) {
  const room = bodyHeight(h) - (footer ? LINE.footer + LINE.gap : 0);
  return Math.max(0, Math.floor((room + LINE.gap) / (LINE.row + LINE.gap)));
}

/**
 * The fewest grid rows whose body holds a height.
 * @param {number} px The height the body needs.
 * @returns {number} Grid rows, 1 or more.
 */
export function rowsForBody(px) {
  const chrome = 2 * FRAME.pad + FRAME.header + FRAME.headerGap;
  return Math.max(1, Math.ceil((px + chrome + GRID.gapPx) / (GRID.rowPx + GRID.gapPx)));
}

/** The status a list puts an item with none under. */
export const NO_STATUS = "No status";

/**
 * A row's people, as logins: search rows hold logins, board items `{ login, avatar }`.
 * @param {{ assignees?: Array<string | { login: string }> }} item The issue or PR.
 * @returns {string[]} The logins.
 */
export const loginsOf = (item) => (item.assignees ?? []).map((who) => (typeof who === "string" ? who : who.login));

/**
 * A milestone's title on an item: search rows hold the title, board items `{ id, title }`.
 * @param {{ milestone?: string | { title: string } | null }} item The issue.
 * @returns {string | null}
 */
export const milestoneOf = (item) =>
  typeof item.milestone === "string" ? item.milestone : (item.milestone?.title ?? null);

/**
 * A PR list's rows in the widget's sort: "updated" (the search's own order, most recent first),
 * "oldest" (least recently updated first) or "created" (as the search gives them).
 * @param {{ rows?: object[] }} data The search's result.
 * @param {{ sort?: string }} show The widget's Show options.
 * @returns {object[]} The rows.
 */
export function prRows(data, show) {
  const rows = [...(data?.rows ?? [])];
  if (show.sort === "oldest") return rows.sort((a, b) => (a.updatedAt ?? 0) - (b.updatedAt ?? 0));
  if (show.sort === "updated") return rows.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  return rows;
}

/**
 * The workspace a widget's board or milestone source reads: the one it names, else the shown one.
 * @param {object} widget The widget.
 * @param {{ config?: object, workspace?: object | null }} context The settings and the shown workspace.
 * @returns {object | null} The workspace, or null.
 */
export function sourceWorkspace(widget, context) {
  const name = widget.source?.workspace ?? widget.source?.where?.workspace;
  if (name) return context.config?.workspaces?.find((ws) => ws.name === name) ?? null;
  return context.workspace ?? null;
}

/**
 * Values in a known order first, then the others as they come, then the "none" value last.
 * @param {string[]} known The order to keep.
 * @param {string[]} present The values the items hold, in their order.
 * @param {string} none The value for items with none.
 * @returns {string[]} The values to draw, each once.
 */
function ordered(known, present, none) {
  const seen = new Set(present);
  const first = known.filter((value) => seen.has(value) && value !== none);
  const rest = [...new Set(present)].filter((value) => !known.includes(value) && value !== none);
  return [...first, ...rest, ...(seen.has(none) ? [none] : [])];
}

/**
 * An issue list's groups: its items (a search's rows, or a board's items) grouped by the widget's
 * `groupBy` in a stable order, with hidden statuses left out.
 *
 * - "status": board status. A search's rows go in the workspaces' status order, each hidden when
 *   its status is in its own workspace's `mineHidden` (as Your issues does); a board's items in
 *   their workspace's order, hiding its `mineHidden`. `hideGroups` (a list) hides those instead.
 *   Team in flight (the `inFlight` preset with the default `hideGroups`) keeps the board's open
 *   issues in its in-flight statuses, in their order, its excluded types left out, as its card did.
 * - "milestone", "assignee", "label": one group per value, the items without one last.
 * - null: one group with no heading.
 * @param {object} widget The widget.
 * @param {object | undefined} data The source's data: `{ rows }` or `{ items }`.
 * @param {{ config?: object, workspace?: object | null }} context The settings and the shown workspace.
 * @returns {{ groups: Array<{ key: string, title: string | null, status: string | null, items: object[] }>,
 *   total: number, hidden: number, board: boolean }} `total`: the items before hiding; `hidden`:
 *   those hidden by status; `board`: whether they are a board's items.
 */
export function issueGroups(widget, data, context = {}) {
  const show = showOf(widget);
  const board = Array.isArray(data?.items);
  let items = (board ? data.items : (data?.rows ?? [])).filter(Boolean);
  const total = items.length;
  const ws = board ? sourceWorkspace(widget, context) : null;
  const workspaces = context.config?.workspaces ?? [];
  let order = board
    ? (ws?.statuses ?? [])
    : [...new Set(workspaces.flatMap((each) => (each.board ? each.statuses : [])))];
  const explicit = Array.isArray(show.hideGroups) ? show.hideGroups : null;
  let hidden = 0;
  if (board && widget.preset === "inFlight" && !explicit && ws?.inFlight) {
    const kept = items.filter(
      (item) =>
        item.kind !== "pr" &&
        item.state !== "CLOSED" &&
        ws.inFlight.statuses.includes(item.status) &&
        !(ws.inFlight.excludeTypes ?? []).includes(item.type),
    );
    hidden = items.length - kept.length;
    items = kept;
    order = ws.inFlight.statuses;
  } else if (show.groupBy === "status" || explicit) {
    const hides = (item) => {
      if (explicit) return explicit.includes(item.status ?? NO_STATUS);
      const own = board ? ws : workspaces.find((each) => each.name === item.workspace);
      return Boolean(own?.mineHidden?.includes(item.status));
    };
    const kept = items.filter((item) => !hides(item));
    hidden = items.length - kept.length;
    items = kept;
  }
  const keysOf = {
    status: (item) => [item.status ?? NO_STATUS],
    milestone: (item) => [milestoneOf(item) ?? "No milestone"],
    assignee: (item) => (loginsOf(item).length ? loginsOf(item) : ["Unassigned"]),
    label: (item) => (item.labels?.length ? item.labels : ["No label"]),
  }[show.groupBy];
  if (!keysOf) {
    return { groups: items.length ? [{ key: "all", title: null, status: null, items }] : [], total, hidden, board };
  }
  const none = { status: NO_STATUS, milestone: "No milestone", assignee: "Unassigned", label: "No label" }[
    show.groupBy
  ];
  const values = ordered(
    show.groupBy === "status" ? order : [],
    items.flatMap((item) => keysOf(item)),
    none,
  );
  const groups = values
    .map((value) => ({
      key: value,
      title: value,
      status: show.groupBy === "status" && value !== NO_STATUS ? value : null,
      items: items.filter((item) => keysOf(item).includes(value)),
    }))
    .filter((group) => group.items.length);
  return { groups, total, hidden, board };
}

/**
 * A widget's milestone pick, as the Milestone card reads one: null for Next, "" for No milestone,
 * else a milestone's title. The source's `pick` is "next" (or left out), "" or a title.
 * @param {object} widget The widget.
 * @param {string | null | undefined} [override] A pick from outside the widget (main.js's
 *   remembered choice), undefined for none.
 * @returns {string | null}
 */
export function milestonePick(widget, override) {
  if (override !== undefined) return override;
  const pick = widget.source?.pick;
  return pick === undefined || pick === null || pick === "next" ? null : pick;
}

/**
 * What a Milestone widget shows from its data and pick: a milestone of the list, "No milestone"'s
 * parts, or why it can't show one yet.
 * @param {object | undefined} data `{ list, next, noMilestone }`, or "No milestone"'s parts
 *   (`{ openCount, byStatus, open, issues, onHold }`) when its source asks for those.
 * @param {string | null} pick null for Next, "" for No milestone, else a title.
 * @param {{ parts?: object } | null} [noMilestone] "No milestone"'s parts fetched apart, when the
 *   data is the list (main.js's `noMilestoneFor`).
 * @returns {{ state: "shown" | "none-loading" | "no-next" | "no-milestones", shown: object | null,
 *   next: object | null, list: object[] | null, groups: Array<{ key: string, title: string | null,
 *   status: string | null, items: object[], hold?: boolean }>, total: number }} `groups`: "Issues"
 *   (the issues in focus) and the issues on hold, as the Milestone card lists them.
 */
export function milestoneView(data, pick, noMilestone = null) {
  const isList = Array.isArray(data?.list);
  const list = isList ? data.list : null;
  const next = list?.find((milestone) => milestone.title === data.next) ?? null;
  let shown = null;
  if (pick === "") {
    const parts = isList ? noMilestone?.parts : data;
    shown = parts ? { none: true, title: null, ...parts } : null;
    if (!shown) return { state: "none-loading", shown: null, next, list, groups: [], total: 0 };
  } else if (isList) {
    shown = pick === null ? next : (list.find((milestone) => milestone.title === pick) ?? next);
  }
  if (!shown) {
    return { state: list?.length ? "no-next" : "no-milestones", shown: null, next, list, groups: [], total: 0 };
  }
  const issues = shown.issues ?? [];
  const hold = shown.onHold ?? [];
  const groups = [
    { key: "issues", title: "Issues", status: null, items: issues },
    ...(hold.length ? [{ key: "hold", title: "On hold", status: null, items: hold, hold: true }] : []),
  ];
  return { state: "shown", shown, next, list, groups, total: issues.length + hold.length };
}

/**
 * A Milestone widget's columns at 4 columns: with `groupBy: "status"` and a board, its issues in
 * focus by board status (in the workspace's order), then those on hold; else its groups as they are.
 * @param {{ groups: Array<object> }} view From `milestoneView`.
 * @param {object | null} ws The workspace, for its board and statuses.
 * @param {{ groupBy?: string | null }} show The widget's Show options.
 * @returns {Array<{ key: string, title: string | null, status: string | null, items: object[] }>}
 */
export function milestoneColumns(view, ws, show) {
  if (show.groupBy !== "status" || !ws?.board || !view.groups.length) return view.groups;
  const [focus, ...rest] = view.groups;
  const statusOf = (issue) => issue.status ?? NO_STATUS;
  const values = ordered(ws.statuses ?? [], focus.items.map(statusOf), NO_STATUS);
  return [
    ...values.map((value) => ({
      key: `status:${value}`,
      title: value,
      status: value === NO_STATUS ? null : value,
      items: focus.items.filter((issue) => statusOf(issue) === value),
    })),
    ...rest,
  ];
}

/** The sections of Today, in the dock's order. */
export const TODAY_SECTIONS = [
  { key: "todos", kind: "todo", title: "Todos" },
  { key: "prs", kind: "pr", title: "PRs" },
  { key: "issues", kind: "issue", title: "Issues" },
];

/**
 * Today's items under the sections the widget shows, as Basecamp's dock lists them. With
 * `done: "hide"`, done items are left out.
 * @param {object[]} items The focus list's items.
 * @param {{ sections?: string[], done?: string }} show The widget's Show options.
 * @returns {Array<{ key: string, title: string, items: object[] }>} The sections that have items.
 */
export function todaySections(items, show) {
  const keep = show.sections ?? TODAY_SECTIONS.map((section) => section.key);
  const shown = (items ?? []).filter((item) => show.done !== "hide" || !item.done);
  return TODAY_SECTIONS.filter((section) => keep.includes(section.key))
    .map((section) => ({
      key: section.key,
      title: section.title,
      items: shown.filter((item) => item.kind === section.kind),
    }))
    .filter((section) => section.items.length);
}

/**
 * The Repository list's rows: every repository in scope, most recently pushed first, or only
 * those with open issues or PRs.
 * @param {{ repos?: object[] }} data The repos source's data.
 * @param {boolean} activeOnly Whether only repositories with open work show.
 * @returns {object[]} The rows.
 */
export function repoRows(data, activeOnly) {
  return [...(data?.repos ?? [])]
    .filter((repo) => !activeOnly || repo.issues || repo.prs)
    .sort((a, b) => (b.pushedAt ?? 0) - (a.pushedAt ?? 0));
}

/**
 * Lines for groups stacked: a heading over each titled group, then its rows.
 * @param {Array<{ title: string | null, items: object[] }>} groups The groups.
 * @returns {Array<{ kind: string, group: number, item?: object }>} The lines.
 */
export function groupLines(groups) {
  return groups.flatMap((group, index) => [
    ...(group.title ? [{ kind: "heading", group: index }] : []),
    ...group.items.map((item) => ({ kind: "row", group: index, item })),
  ]);
}

/** A milestone's progress band, by how much room it gets: one line and a bar, or the full band. */
export const BAND = { compact: 30, full: 108, none: 60 };

/**
 * How a list widget lays out at a width: its band over the list (a milestone's progress, in px,
 * 0 for none), and its lines as one column or as several side by side.
 * @param {object} widget The widget.
 * @param {{ data?: any } | undefined} result The source's result.
 * @param {number} w Columns.
 * @param {number} h Rows: a milestone's band is the full one from 4 rows.
 * @param {object} [context] `{ config, workspace, pick, noMilestone, activeOnly, todayItems }`.
 * @returns {{ band: number, columns: Array<Array<object>> }} The band and the columns' lines.
 */
export function listLayout(widget, result, w, h, context = {}) {
  const data = result?.data;
  const spread = w >= SPREAD.columns;
  const errorBand = result?.error && data ? [{ kind: "band", px: 16 }] : [];
  const column = (lines) => ({ band: 0, columns: [[...errorBand, ...lines]] });
  switch (widget.type) {
    case "prList":
      return column(prRows(data, showOf(widget)).map((item) => ({ kind: "row", item })));
    case "issueList": {
      const { groups } = issueGroups(widget, data, context);
      if (spread && groups.length > 1 && groups.every((group) => group.title)) {
        return {
          band: 0,
          columns: groups.map((group, index) => [...(index ? [] : errorBand), ...groupLines([group])]),
        };
      }
      return column(groupLines(groups));
    }
    case "milestone": {
      const view = milestoneView(data, milestonePick(widget, context.pick), context.noMilestone);
      const band = view.shown ? (h >= 4 ? (view.shown.none ? BAND.none : BAND.full) : BAND.compact) : 0;
      const groups = spread ? milestoneColumns(view, sourceWorkspace(widget, context), showOf(widget)) : view.groups;
      if (spread && groups.length > 1) return { band, columns: groups.map((group) => groupLines([group])) };
      return { band, columns: [groupLines(view.groups)] };
    }
    case "today": {
      const sections = todaySections(context.todayItems ?? data?.items, showOf(widget));
      if (spread && sections.length > 1) return { band: 0, columns: sections.map((section) => groupLines([section])) };
      return column(groupLines(sections));
    }
    case "repoList": {
      const activeOnly = context.activeOnly ?? showOf(widget).activeOnly;
      const rows = repoRows(data, activeOnly).map((item) => ({ kind: "row", item }));
      return column(spread ? [{ kind: "heading" }, ...rows] : rows);
    }
    default:
      return { band: 0, columns: [] };
  }
}

/**
 * How many grid rows a widget needs to show all its content at a width, for the grid's "fit
 * height" (`dashboard-grid.js` `fitHeight` clamps it to the type's limits). A number widget needs
 * its one row; a list as many as its lines (its tallest column, its band) take, never fewer than
 * its type's smallest height. While loading, or with nothing to show, it is the smallest height.
 * @param {object} widget The widget.
 * @param {{ data?: any, error?: string } | undefined} result The source's result.
 * @param {number} [w] Columns; the widget's own by default.
 * @param {object} [context] As `listLayout` takes it.
 * @returns {number} Grid rows.
 */
export function contentRows(widget, result, w = widget.w, context = {}) {
  const limits = TYPES[widget.type]?.sizes;
  const min = limits?.min.h ?? 1;
  if (isNumberType(widget.type) || !limits || !result?.data) return min;
  for (let h = min; h < 24; h += 1) {
    const { band, columns } = listLayout(widget, result, w, h, context);
    const need = (band ? band + LINE.gap * 4 : 0) + Math.max(0, ...columns.map(linesHeight));
    if (need <= bodyHeight(h)) return h;
  }
  return 24;
}
