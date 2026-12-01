// What a dashboard widget shows at its size, as data: the grid's pixel sizes, the lines a list
// widget draws (rows and group headings) from its source's result, how many of them fit in the
// widget's fixed height (D2: the rest scroll inside, and the footer says "5 more ↓"), a
// Milestone's bars and how tall they are, and how many grid rows a widget needs to show all of
// them (the grid's double-click "fit height"). No UI: widgets.js draws what this works out, and
// `node --test` runs it.

import { boardTerm } from "./board-terms.js";
import { withSourceOf } from "./filters.js";
import { tokenize } from "./search-terms.js";
import { TILE, TILE_ROWS_MAX, runsLines, tileHeightFor } from "./tile-layout.js";
import { guessRoles } from "./defaults.js";
import { TYPES, showOf } from "./widget-schema.js";

/**
 * A grid row's height and the gap between rows and columns, in pixels (DashRules). The one place
 * these two numbers are written: tile-layout.js and dashboard-drag.js read them from here.
 */
export const GRID = { rowPx: 66, gapPx: 10 };

/**
 * A widget's frame: its padding, its header's height (24, so a small ui.js Button fits it) and the
 * gap under the header, in pixels.
 * ui.js's Card shares `pad` and `headerGap`. A number widget (a tile, tile-layout.js) has its own,
 * tighter padding. `chrome` is the width of the edit chrome (grip, size badge, gear, ×) the grid
 * draws `pad` in from a widget's top right corner in edit mode; the widget leaves that room empty
 * then (`editRoom`). The tile's padding is read when asked for, not when this module loads:
 * tile-layout.js imports `GRID` from here, so whichever of the two loads first, neither reads the
 * other's values before both have run.
 */
export const FRAME = {
  pad: 12,
  header: 24,
  headerGap: 8,
  // Grip, the size badge ("6/12×3"), gear and ×.
  chrome: 124,
  /** @returns {number} A tile's side padding (tile-layout.js `TILE.padX`). */
  get tilePadX() {
    return TILE.padX;
  },
  /** @returns {number} A tile's top and bottom padding (tile-layout.js `TILE.padY`). */
  get tilePadY() {
    return TILE.padY;
  },
};

/**
 * The room a widget's content leaves on its right in edit mode, so the edit chrome covers none
 * of it: the chrome, its inset from the frame's edge and a small gap, less the content's own
 * right padding.
 * @param {number} padding The content's right padding inside the frame, in pixels.
 * @returns {number} Pixels.
 */
export const editRoom = (padding) => FRAME.pad + FRAME.chrome + 6 - padding;

/**
 * A list's lines, in pixels: a row (an issue, a PR, a repository), a group heading, the gap
 * between lines, the "N more ↓" footer (with the gap over it), and a tall row: an issue row in a
 * narrow column, its chips on a second line under its title.
 */
export const LINE = { row: 28, heading: 22, gap: 2, footer: 18, tallRow: 48 };

/**
 * The number types, drawn as a tile: the number on top, and from 2 rows high as many lines
 * under it as fit (tile-layout.js `tileRows`).
 */
const NUMBER_TYPES = new Set(["count", "statistics", "action"]);

/**
 * A span from which a list spreads its groups side by side (`columns`), and its rows gain chips
 * (`chips`). A widget's span (`spanOf`) is how wide it is on screen, in quarters of a row.
 */
export const SPREAD = { columns: 4, chips: 3 };

/**
 * The width of a quarter of the row on the grid at its 960 px edge (the 924 px the page's 18 px
 * padding leaves, less three gaps, over 4), in unzoomed pixels: what a widget's span counts in.
 */
export const SPAN_PX = (924 - 3 * GRID.gapPx) / 4;

/**
 * A widget's span from its width on screen: how many quarters of the row at the grid's 960 px
 * edge it is as wide as (1 to 4 there; more on a wider tab). Widgets choose their layout by it
 * (a Count card's rows beside its number from 2, a list's chips from 3, its groups side by side
 * from 4, a Milestone's short words under 2), so a card lays out by how wide it is, not by the
 * columns it takes, which mean a different width at each tab width. At the 960 px edge a widget
 * a quarter, half, three quarters or all of the row wide spans 1, 2, 3 or 4, as on the 4-column grid.
 * @param {number} px The widget's width, in unzoomed pixels.
 * @returns {number} The span, a whole number from 1.
 */
export function spanOf(px) {
  if (!(px > 0)) return 1;
  return Math.max(1, Math.floor((px + GRID.gapPx) / (SPAN_PX + GRID.gapPx) + 1e-6));
}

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
 * @param {{ kind: "row" | "heading" | "band", px?: number }} line A row (a tall one gives its
 *   `px`), a heading, or a band of its own height (a progress band, an error line).
 * @returns {number} Pixels.
 */
const lineHeight = (line) =>
  line.kind === "heading" ? LINE.heading : line.kind === "band" ? line.px : (line.px ?? LINE.row);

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
 * The number a Count card shows: its search's count, or on a board filter every item the filter
 * matches (the board's `total`).
 * @param {{ count?: number, total?: number } | null | undefined} data Its source's data.
 * @returns {number} The number, 0 before any is known.
 */
export const countValue = (data) => Number(data?.count ?? data?.total) || 0;

/**
 * The rows a Count card lists beside or under its number, in its Show's `wide` order, each with
 * the time its age is counted from (`at`): a search's rows by when each was last updated, a
 * board's items by when each entered its status, so "oldest" is the longest in its status.
 * @param {{ rows?: object[], items?: object[] } | null | undefined} data Its source's data.
 * @param {"oldest" | "newest" | string} wide Its Show's `wide`.
 * @returns {Array<object & { at: number | null }>} The rows, every one of them.
 */
export function countRows(data, wide) {
  const rows = Array.isArray(data?.rows)
    ? data.rows.map((row) => ({ ...row, at: row.updatedAt ?? null }))
    : (data?.items ?? []).map((item) => ({ ...item, at: item.since ?? null }));
  const newest = wide === "newest";
  return rows.sort((a, b) => (newest ? (b.at ?? 0) - (a.at ?? 0) : (a.at ?? 0) - (b.at ?? 0)));
}

/**
 * The workspace a widget's board or milestone source reads: the one it names, else the shown one.
 * A widget on a saved filter reads the filter's (its board's workspace, or its Where).
 * @param {object} widget The widget.
 * @param {{ config?: object, workspace?: object | null }} context The settings (with the saved
 *   filters) and the shown workspace.
 * @returns {object | null} The workspace, or null.
 */
export function sourceWorkspace(widget, context) {
  const source = withSourceOf(widget, context.config?.filters).source;
  const name = source?.workspace ?? source?.where?.workspace;
  if (name) return context.config?.workspaces?.find((ws) => ws.name === name) ?? null;
  return context.workspace ?? null;
}

/**
 * Whether a search or board filter keeps a single milestone (`milestone:v2.4`, a filled
 * `milestone:@next`), so a milestone chip on its rows would say what the header says.
 * @param {string | null | undefined} text The search or filter, tokens filled.
 * @returns {boolean}
 */
export function oneMilestone(text) {
  return tokenize(text ?? "")
    .map(boardTerm)
    .some((term) => term.field === "milestone" && !term.negated && term.values.length === 1);
}

/**
 * The repository a widget's rows leave their repository chip out for: the one they are all in when
 * the scope says so (a search with one `repo:` term, or the account's one picked repository on All
 * repos), else the workspace's own (a board's workspace, the one a search's Where names, or the
 * shown one). A widget on a saved filter reads the filter's search and Where.
 * @param {object} widget The widget.
 * @param {object | undefined} data The source's data: `{ query }` or a board's `{ items, filter }`.
 * @param {{ config?: object, workspace?: object | null }} [context] The settings (with the saved
 *   filters) and the shown workspace.
 * @returns {string | null} The repository, `owner/name`, or null when the rows may be in several.
 */
export function scopeRepo(widget, data, context = {}) {
  const resolved = withSourceOf(widget, context.config?.filters);
  const source = resolved.source;
  if (Array.isArray(data?.items) || source?.kind === "board") {
    return sourceWorkspace(resolved, context)?.repo ?? null;
  }
  const repos = tokenize(data?.query ?? source?.query ?? "")
    .filter((token) => /^repo:[^,]+$/i.test(token))
    .map((token) => token.slice("repo:".length));
  if (repos.length) return repos.length === 1 ? repos[0] : null;
  const where = source?.where;
  if (where && typeof where === "object") return sourceWorkspace(resolved, context)?.repo ?? null;
  if (context.workspace) return context.workspace.repo ?? null;
  const account = context.config?.account;
  const picked = Array.isArray(account?.repos)
    ? account.repos.filter((repo) => !(account.exclude ?? []).includes(repo))
    : [];
  return picked.length === 1 ? picked[0] : null;
}

/**
 * The chips an Issue list's rows show: under 3 columns its faces and first linked PR; from 3,
 * every one of its Show `rows` and the repository, milestone and status (the one it groups by
 * left out).
 * @param {object} show The widget's Show options.
 * @returns {{ compact: string[], spread: string[] }}
 */
export function issueFields(show) {
  const rows = show.rows ?? [];
  const compact = rows.filter((field) => field === "faces" || field === "pr");
  const spread = [...rows, "repo", "milestone", "status"].filter((field) => field !== show.groupBy);
  return { compact, spread };
}

/**
 * What an Issue list's rows draw: their chips (`issueFields`), the repository they leave out
 * (`scopeRepo`), and whether the filter keeps one milestone (`oneMilestone`). A widget on a saved
 * filter reads the filter's search or board filter.
 * @param {object} widget The widget.
 * @param {object | undefined} data The source's data.
 * @param {{ config?: object, workspace?: object | null }} [context] The settings (with the saved
 *   filters) and the shown workspace.
 * @returns {{ compact: string[], spread: string[], homeRepo: string | null, oneMilestone: boolean }}
 */
export function issueRowFields(widget, data, context = {}) {
  const source = withSourceOf(widget, context.config?.filters).source;
  return {
    ...issueFields(showOf(widget)),
    homeRepo: scopeRepo(widget, data, context),
    oneMilestone: oneMilestone(data?.filter ?? data?.query ?? source?.filter ?? source?.query),
  };
}

/** The chips an issue row draws after its title, in order. */
const CHIP_ORDER = ["epic", "priority", "repo", "milestone", "status", "since", "pr"];

/**
 * The chips one issue row draws, by name. In one line: under 3 columns the `compact` ones, from 3
 * the `spread` ones, faces and the type before the title and the rest after it. `stacked` (a
 * narrow column, where a list's groups stand side by side) keeps the title its room: the faces
 * stay before it, and every other chip of either set goes on a second line under it (`below`),
 * less the ones the column doesn't need: the repository its scope is in and a milestone its
 * filter keeps.
 * @param {object} issue The issue: a search row or a board item.
 * @param {{ compact: string[], spread: string[], homeRepo?: string | null, oneMilestone?: boolean }} fields
 *   From `issueRowFields`.
 * @param {number} w The grid columns the row spans.
 * @param {boolean} [stacked] Whether the row is in a narrow column.
 * @returns {{ faces: number, lead: string[], chips: string[], below: boolean }} `faces`: how many
 *   faces lead (an issue with nobody on it gets one empty face); `lead`: the chips before the
 *   title; `chips`: those after it, or under it when `below`.
 */
export function rowChips(issue, fields, w, stacked = false) {
  const wide = w >= SPREAD.chips;
  const on = new Set(stacked ? [...fields.spread, ...fields.compact] : wide ? fields.spread : fields.compact);
  const has = {
    type: Boolean(issue.type),
    epic: issue.type === "Epic" && issue.subIssues?.total > 0,
    priority: Boolean(issue.priority),
    repo: Boolean(issue.repo) && issue.repo !== (fields.homeRepo ?? null),
    milestone: Boolean(milestoneOf(issue)) && !(stacked && fields.oneMilestone),
    status: Boolean(issue.status),
    since: Number.isFinite(issue.since),
    pr: (issue.prs ?? []).length > 0,
  };
  const people = Math.max(1, loginsOf(issue).length);
  const faces = on.has("faces") && Array.isArray(issue.assignees) ? Math.min(wide ? 3 : 1, people) : 0;
  const after = CHIP_ORDER.filter((field) => on.has(field) && has[field]);
  const typed = on.has("type") && has.type;
  if (stacked) {
    const chips = typed ? ["type", ...after] : after;
    return { faces, lead: [], chips, below: chips.length > 0 };
  }
  return { faces, lead: typed ? ["type"] : [], chips: after, below: false };
}

/**
 * A row's line in a narrow column: tall when its chips go under its title.
 * @param {{ kind: string, item?: object }} line A line from `groupLines`.
 * @param {object} fields From `issueRowFields`.
 * @returns {{ kind: string, item?: object, px?: number }} The line, with `px` when it is tall.
 */
const stackedLine = (line, fields) =>
  line.kind === "row" && rowChips(line.item, fields, 1, true).below ? { ...line, px: LINE.tallRow } : line;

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
 * What an Issue list keeps by status and type, and its order, from its Show options: `statuses`
 * (a list keeps only the open issues in those statuses, in that order), `excludeTypes` and
 * `sort`. A Team in flight widget whose Show leaves them out (saved before the preset carried
 * them) keeps the statuses its board's names most likely mean as in flight (defaults.js
 * `guessRoles`), the longest in their status first, as its card did.
 * @param {object} widget The widget.
 * @param {object | null} ws The workspace its board is, for a Team in flight without its own.
 * @returns {{ statuses: string[] | null, excludeTypes: string[], sort: string | null }}
 *   `statuses` null for every one; `sort` "inStatus" or null for the source's order.
 */
export function issueKeeps(widget, ws) {
  const own = widget.show ?? {};
  const show = showOf(widget);
  const inFlight = widget.preset === "inFlight" && ws?.board ? guessRoles(ws.statuses).inFlight : null;
  const statuses = own.statuses === undefined && inFlight ? inFlight : show.statuses;
  const excludeTypes = show.excludeTypes;
  const sort = own.sort === undefined && inFlight ? "inStatus" : show.sort;
  return {
    statuses: Array.isArray(statuses) ? statuses : null,
    excludeTypes: Array.isArray(excludeTypes) ? excludeTypes : [],
    sort: sort === "inStatus" ? sort : null,
  };
}

/**
 * Items the longest in their status first: the earliest `since` first, those without one after,
 * each keeping its place among equals.
 * @param {Array<{ since?: number | null }>} items The items.
 * @returns {object[]} A sorted copy.
 */
export function longestInStatus(items) {
  const at = (item) => (Number.isFinite(item.since) ? item.since : Infinity);
  return [...items].sort((a, b) => (at(a) === at(b) ? 0 : at(a) < at(b) ? -1 : 1));
}

/**
 * An issue list's groups: its items (a search's rows, or a board's items) grouped by the widget's
 * `groupBy` in a stable order, with hidden statuses left out.
 *
 * - "status": board status. A search's rows go in the workspaces' status order, each hidden when
 *   its own workspace's board most likely means its status as not started or done (defaults.js
 *   `guessRoles`, as Your issues does); a board's items in their workspace's order, hiding the
 *   same. `hideGroups` (a list) hides those instead. With Show `statuses` (`issueKeeps`; Team in
 *   flight's are its in-flight statuses) only the open issues in those statuses are kept, in
 *   their order, and nothing else is hidden.
 * - "milestone", "assignee", "label": one group per value, the items without one last.
 * - null: one group with no heading.
 *
 * Show `excludeTypes` leaves those issue types out, whatever the grouping, and `sort: "inStatus"`
 * puts each group's longest in their status first.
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
  const keeps = issueKeeps(widget, board ? ws : (context.workspace ?? null));
  const hides = (item) => {
    if (keeps.excludeTypes.includes(item.type)) return true;
    if (keeps.statuses) {
      if (item.kind === "pr" || item.state === "CLOSED" || !keeps.statuses.includes(item.status)) return true;
    } else if (show.groupBy === "status" && !explicit) {
      const own = board ? ws : workspaces.find((each) => each.name === item.workspace);
      if (own?.board && guessRoles(own.statuses).mineHidden.includes(item.status)) return true;
    }
    return Boolean(explicit?.includes(item.status ?? NO_STATUS));
  };
  const kept = items.filter((item) => !hides(item));
  const hidden = items.length - kept.length;
  items = keeps.sort === "inStatus" ? longestInStatus(kept) : kept;
  if (keeps.statuses) order = keeps.statuses;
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
 *   (`{ openCount, byStatus, byType }`) when its source asks for those.
 * @param {string | null} pick null for Next, "" for No milestone, else a title.
 * @param {{ parts?: object } | null} [noMilestone] "No milestone"'s parts fetched apart, when the
 *   data is the list (main.js's `noMilestoneFor`).
 * @returns {{ state: "shown" | "none-loading" | "no-next" | "no-milestones", shown: object | null,
 *   next: object | null, list: object[] | null }} `shown`: the milestone, or "No milestone"'s
 *   parts with `none: true`.
 */
export function milestoneView(data, pick, noMilestone = null) {
  const isList = Array.isArray(data?.list);
  const list = isList ? data.list : null;
  const next = list?.find((milestone) => milestone.title === data.next) ?? null;
  let shown = null;
  if (pick === "") {
    const parts = isList ? noMilestone?.parts : data;
    shown = parts ? { none: true, title: null, ...parts } : null;
    if (!shown) return { state: "none-loading", shown: null, next, list };
  } else if (isList) {
    shown = pick === null ? next : (list.find((milestone) => milestone.title === pick) ?? next);
  }
  if (!shown) return { state: list?.length ? "no-next" : "no-milestones", shown: null, next, list };
  return { state: "shown", shown, next, list };
}

/**
 * A Milestone's bars, in px: a section's title line (and the Progress line over its bar), the
 * gap under it, the Progress bar, the By status bar, the gap over the status chips (under 3
 * rows, where they stand in for the section's title) and their height, a By type row, the gap
 * between those rows, and the gap between sections (`sectionGap` under 3 rows, `titledGap` from
 * 3).
 */
export const MILESTONE = {
  line: 16,
  lineGap: 4,
  progress: 8,
  status: 6,
  chipsGap: 6,
  chips: 20,
  type: 16,
  typeGap: 4,
  sectionGap: 12,
  titledGap: 10,
};

/**
 * Issues by issue type, the most first (ties by name): how many there are of each and how many
 * of those are closed. Issues without a type are left out, so a repository without issue types
 * has none.
 * @param {Array<{ type?: string | null, closed?: boolean }>} issues The issues.
 * @returns {Array<{ type: string, total: number, closed: number }>} One entry per type.
 */
export function typeCounts(issues) {
  const byType = new Map();
  for (const issue of issues ?? []) {
    if (!issue?.type) continue;
    const each = byType.get(issue.type) ?? { type: issue.type, total: 0, closed: 0 };
    each.total += 1;
    if (issue.closed) each.closed += 1;
    byType.set(issue.type, each);
  }
  return [...byType.values()].sort((a, b) => b.total - a.total || a.type.localeCompare(b.type));
}

/**
 * The board statuses a Milestone's By status bar draws, in the board's order (the workspace's
 * statuses), then any others as they come: those with issues.
 * @param {Record<string, number> | undefined} byStatus The issues by status.
 * @param {string[] | undefined} statuses The workspace's statuses, in the board's order.
 * @returns {string[]} The statuses.
 */
export function statusOrder(byStatus, statuses) {
  const counts = byStatus ?? {};
  const known = statuses ?? [];
  const order = [...known, ...Object.keys(counts).filter((status) => !known.includes(status))];
  return order.filter((status) => counts[status] > 0);
}

/**
 * How a Milestone lays out its bars at a size: Progress (closed of total, the due date and the
 * bar with today's tick; "No milestone" says how many open issues have none), By status (a
 * stacked bar by board status, with a chip per status under 3 rows) and, from 3 rows, By type
 * (a bar per issue type, closed of total), each under its title from 3 rows. A section with
 * nothing to draw is left out. Under span 2 (`narrow`, `spanOf`) the header drops the widget's title for
 * the milestone dropdown, the Progress line shortens its words ("6 of 10", "5d left"), and the
 * status chips wrap two to a line, as many lines as they take.
 * @param {object | null} shown The shown milestone, or "No milestone"'s parts with `none`.
 * @param {number} h Grid rows.
 * @param {string[]} [statuses] The workspace's statuses, for By status's order.
 * @param {number} [w] Its span (`spanOf`); 2 by default.
 * @returns {{ titled: boolean, narrow: boolean, statuses: string[], types: Array<{ type: string,
 *   total: number, closed: number }>, height: number }} `height`: the px the bars take.
 */
export function milestoneLayout(shown, h, statuses = [], w = 2) {
  const titled = h >= 3;
  const narrow = w < 2;
  const order = statusOrder(shown?.byStatus, statuses);
  const types = titled ? (shown?.byType ?? []) : [];
  // Narrow, the chips wrap two to a line.
  const chipLines = narrow ? Math.ceil(order.length / 2) : 1;
  const status = titled
    ? MILESTONE.line + MILESTONE.lineGap + MILESTONE.status
    : MILESTONE.status + MILESTONE.chipsGap + chipLines * MILESTONE.chips + (chipLines - 1) * MILESTONE.chipsGap;
  const parts = [
    shown?.none ? MILESTONE.line : MILESTONE.line + MILESTONE.lineGap + MILESTONE.progress,
    order.length ? status : 0,
    types.length ? MILESTONE.line + types.length * (MILESTONE.typeGap + MILESTONE.type) : 0,
  ].filter((px) => px > 0);
  const gap = titled ? MILESTONE.titledGap : MILESTONE.sectionGap;
  const height = parts.reduce((sum, px) => sum + px, 0) + (parts.length - 1) * gap;
  return { titled, narrow, statuses: order, types, height };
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

/**
 * How a list widget lays out at a width: its lines as one column or as several side by side
 * (`band` is a band over the list, in px; 0, as no list has one now). A Milestone draws bars, not
 * lines (`milestoneLayout`).
 * @param {object} widget The widget.
 * @param {{ data?: any } | undefined} result The source's result.
 * @param {number} w Columns.
 * @param {number} h Rows.
 * @param {object} [context] `{ config, workspace, activeOnly, todayItems }`.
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
        const fields = issueRowFields(widget, data, context);
        return {
          band: 0,
          columns: groups.map((group, index) => [
            ...(index ? [] : errorBand),
            ...groupLines([group]).map((line) => stackedLine(line, fields)),
          ]),
        };
      }
      return column(groupLines(groups));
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
 * The values a Statistics card draws, in its Show's order (the field's own, or the most first):
 * those counted at least once.
 * @param {{ counts?: Record<string, number>, order?: string[] } | null | undefined} data Its
 *   source's breakdown.
 * @param {{ order?: string }} show Its Show (`showOf`).
 * @returns {string[]} The values.
 */
export function statValues(data, show) {
  const counts = data?.counts ?? {};
  const values = (data?.order ?? Object.keys(counts)).filter((value) => counts[value]);
  if (show?.order !== "count") return values;
  return [...values].sort((a, b) => (a === "Unset") - (b === "Unset") || counts[b] - counts[a]);
}

/**
 * How many columns a Statistics card's legend takes at a width: two from 2 grid columns, else one.
 * @param {number} w Grid columns.
 * @returns {number} 1 or 2.
 */
export const legendColumns = (w) => (w >= 2 ? 2 : 1);

/**
 * The lines a Statistics card's breakdown takes under its number from 2 rows high: a bar per
 * value (`chart: "bars"`), or the stacked bar (one line's room) over its legend, one line per row
 * of it (`chart: "stacked"`, two columns from 2 wide).
 * @param {{ chart?: string }} show The card's Show (`showOf`).
 * @param {number} values How many values it draws.
 * @param {number} w Grid columns.
 * @returns {number} Lines, 0 for none.
 */
export function statLines(show, values, w) {
  if (!values) return 0;
  return show?.chart === "stacked" ? 1 + Math.ceil(values / legendColumns(w)) : values;
}

/**
 * Whether a number tile puts its rows (a Count card's, an Action process's checks) beside its
 * number: at 1 row high, from span 2 (`spanOf`); from 2 rows they go under it.
 * @param {number} span The tile's span.
 * @param {number} h Its rows.
 * @returns {boolean}
 */
export const tileBeside = (span, h) => h < 2 && span >= 2;

/**
 * The lines a number widget lists under its number when it is tall enough for all of them: a
 * Count card's rows (as many as it counts, up to 20; none with `wide: "none"`), a Statistics
 * card's breakdown (`statLines`), an Action process's checks and the "Last runs" strip at its
 * bottom edge (`runsLines`), or its red branches.
 * @param {object} widget The widget, `count`, `statistics` or `action`.
 * @param {any} data Its source's data.
 * @param {number} [w] Grid columns; the widget's own by default.
 * @returns {number} Lines, 0 or more.
 */
export function tileLines(widget, data, w = widget.w) {
  const show = showOf(widget);
  switch (widget.type) {
    case "count":
      return show.wide === "none" ? 0 : Math.min(TILE_ROWS_MAX, countValue(data));
    case "statistics":
      return statLines(show, statValues(data, show).length, w ?? 1);
    case "action": {
      if (widget.source?.kind === "branches") {
        return (data?.repos ?? []).filter((repo) => repo.checks === "FAILURE" || repo.checks === "ERROR").length;
      }
      return (data?.checks?.length ?? 0) + runsLines();
    }
    default:
      return 0;
  }
}

/**
 * How many grid rows a widget needs to show all its content at a width, for the grid's "fit
 * height" (`dashboard-grid.js` `fitHeight` clamps it to the type's limits). A number widget needs
 * as many as its lines under the number take (`tileLines`); a Milestone as many as its bars take
 * (`milestoneLayout`: from 3 rows By type comes in, so it takes the more of the two); a list as
 * many as its lines (its tallest column, its band) take, never fewer than its type's smallest
 * height. While loading, or with nothing to show, it is the smallest height.
 * @param {object} widget The widget.
 * @param {{ data?: any, error?: string } | undefined} result The source's result.
 * @param {number} [w] Columns; the widget's own by default.
 * @param {object} [context] As `listLayout` takes it, with `pick` and `noMilestone` for a
 *   Milestone (`milestoneView`).
 * @returns {number} Grid rows.
 */
export function contentRows(widget, result, w = widget.w, context = {}) {
  const limits = TYPES[widget.type]?.sizes;
  const min = limits?.min.h ?? 1;
  if (!limits || !result?.data) return min;
  if (isNumberType(widget.type)) return Math.max(min, tileHeightFor(tileLines(widget, result.data, w)));
  if (widget.type === "milestone") {
    const { shown } = milestoneView(result.data, milestonePick(widget, context.pick), context.noMilestone);
    if (!shown) return min;
    const statuses = sourceWorkspace(widget, context)?.statuses ?? [];
    // By type comes in from 3 rows: a milestone with issue types needs 3 at least to show it.
    const from = shown.byType?.length ? Math.max(min, 3) : min;
    for (let h = from; h < 24; h += 1) {
      if (milestoneLayout(shown, h, statuses, w).height <= bodyHeight(h)) return h;
    }
    return 24;
  }
  for (let h = min; h < 24; h += 1) {
    const { band, columns } = listLayout(widget, result, w, h, context);
    const need = (band ? band + LINE.gap * 4 : 0) + Math.max(0, ...columns.map(linesHeight));
    if (need <= bodyHeight(h)) return h;
  }
  return 24;
}
