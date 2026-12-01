// The custom dashboards' widgets, drawn: one render function per
// widget type, all called the same way, each drawing well at every size its type allows.
//
//   renderWidget(widget, { w, h, wide, editing, result, missing, ctx })
//
// `w` is the widget's span (widget-layout.js `spanOf`): how wide it is on screen, in quarters of
// the row at the grid's 960 px edge, not the columns it takes on its dashboard's grid. The sizes
// below ("1×1", "2×1", "at 4 columns") are spans by rows, so a widget lays out by its width.
//
// A number widget (Count card, Statistics card, Action process) is a tile: its label, the number
// and one line at 1×1 (a Count card's number is 30 px and stands alone), at 2×1 the next most
// useful thing beside it, and from 2 rows high as many lines under it as fit (tile-layout.js): a
// Count card's oldest or newest items, a Statistics card's bars or stacked bar and legend, an
// Action process's checks over "Last runs" along its bottom edge. A list (PR list, Issue list,
// Today, Repository list) has a fixed height (D2): its rows scroll inside it and a footer says
// how many are below ("5 more ↓"); at 4 columns its groups go side by side, or its rows gain their
// other chips. A Milestone draws bars: Progress, By status and, from 3 rows, By type.
// widget-layout.js works out what fits; this file draws it.
//
// Every box of a fixed height that holds words has its line as tall as itself (ui.js `lined`), so
// no tail of a g, p or y is cut. Content that scrolls inside a widget keeps the wheel while it has
// more to show (`keepWheel`); a widget whose content fits lets the dashboard view scroll.
//
// Every widget draws its own states: loading, its own error (over the last rows when it has
// them), and a missing source or workspace (resolveSource's message, with a way to its settings).
// In edit mode a widget is inert: no links, pins or buttons, so a press anywhere starts a drag.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import { Avatar } from "./board-view.js";
import { searchUrl } from "./data.js";
import { allFilters, withSourceOf } from "./filters.js";
import { daysSinceAdded } from "./focus.js";
import { inFlightWords, prChip } from "./in-flight.js";
import { ClaudeButton, checksChip, decisionChip, reReviewChip } from "./my-day.js";
import { MilestoneBars, MilestoneMenu, milestoneRows } from "./spotlight.js";
import {
  Button,
  CARD,
  CONTROL,
  Chip,
  GroupHeading,
  ICONS,
  LIST_ROW,
  Note,
  Row,
  TYPE,
  Toggle,
  ago,
  formatDate,
  formatTime,
  itemKey,
  lined,
  openUrl,
  shortRepo,
  statusColor,
  typeColor,
  warningColor,
} from "./ui.js";
import {
  FRAME,
  LINE,
  NO_STATUS,
  SPREAD,
  bodyHeight,
  cellHeight,
  countRows,
  countValue,
  editRoom,
  fitColumns,
  fitLines,
  issueGroups,
  issueRowFields,
  legendColumns,
  listLayout,
  loginsOf,
  milestoneLayout,
  milestoneOf,
  milestonePick,
  milestoneView,
  moreWords,
  prRows,
  repoRows,
  rowChips,
  sourceWorkspace,
  statLines,
  statValues,
  tileBeside,
  todaySections,
  contentRows as layoutContentRows,
} from "./widget-layout.js";
import { TILE, TILE_ROWS_MAX, runsLines, tileRows } from "./tile-layout.js";
import { showOf, widgetName } from "./widget-schema.js";

export {
  GRID,
  bodyHeight,
  cellHeight,
  fitColumns,
  fitLines,
  linesHeight,
  moreWords,
  rowBudget,
  rowsForBody,
} from "./widget-layout.js";

const DAY = 86400000;

/** A face's size in a list row. */
const FACE = 20;

/** How a PR on Today stands: its state once merged or closed, else its review decision. */
const PR_STANDINGS = {
  MERGED: { text: "Merged", color: "done" },
  CLOSED: { text: "Closed", color: "dim" },
  APPROVED: { text: "Approved", color: "done" },
  CHANGES_REQUESTED: { text: "Changes requested", color: "blocked" },
  REVIEW_REQUIRED: { text: "In review", color: "muted" },
};

/** A review decision's words, for a Statistics card broken down by review decision. */
const DECISION_WORDS = {
  APPROVED: "Approved",
  CHANGES_REQUESTED: "Changes requested",
  REVIEW_REQUIRED: "In review",
  Unset: "No review",
};

/**
 * The tooltip of a widget's GitHub mark when it opens a list: "See all 7 on GitHub", "See both on
 * GitHub", "See it on GitHub".
 * @param {number | null | undefined} count How many the list holds.
 * @returns {string} The words; "Open the search on GitHub" for an empty or unknown list.
 */
function seeAll(count) {
  if (!count) return "Open the search on GitHub";
  if (count === 1) return "See it on GitHub";
  if (count === 2) return "See both on GitHub";
  return `See all ${count} on GitHub`;
}

/**
 * What main.js gives every widget, as `ctx`. Every field is optional: a widget leaves out what it
 * isn't given (no pins without `pinButton`, a read-only Today without `today`).
 * @typedef {object} WidgetContext
 * @property {object} [config] The settings (normalizeConfig), for the workspaces' boards and
 *   statuses and the account's local clones.
 * @property {object | null} [workspace] The shown workspace, or null on All repos.
 * @property {object} [theme] The theme; `theme()` by default.
 * @property {(prefix: string) => (item: object) => object} [pinButton] main.js `pinFor`.
 * @property {(item: object, options?: object) => void} [launch] Opens a Claude tab (`launchActions`).
 * @property {(kind: string) => string} [prompt] The Claude prompt for "pr" or "issue".
 * @property {(cx: object, options?: { workspace?: string, page?: string, tab?: string }) => void} [openSettings]
 *   Opens Alp's Settings (on a workspace, for a missing repository or board).
 * @property {(widget: object, cx: object) => void} [openWidgetSettings] Opens the widget's own
 *   settings, for a missing source or workspace.
 * @property {(widget: object) => object | null} [filter] The widget's filter icon (`FilterIcon`).
 * @property {(login: string) => string | null} [avatarPath] Where a person's avatar file is.
 * @property {{ pick?(widget: object): string | null | undefined, menuOpen?(widget: object): boolean,
 *   onToggleMenu?(widget: object, cx: object): void, onCloseMenu?(widget: object, cx: object): void,
 *   onPick?(widget: object, pick: string | null, cx: object): void,
 *   noMilestone?(widget: object): { parts?: object, error?: string } | null }} [milestone]
 *   The Milestone dropdown: the pick (null Next, "" No milestone, a title; undefined: the
 *   source's), whether it is open, and what its button and rows do.
 * @property {{ activeOnly?(widget: object): boolean, onToggleActive?(widget: object, cx: object): void }} [repos]
 *   The Repository list's "With open work" switch.
 * @property {{ items?(): object[], toggle?(item: object, cx: object): void }} [today] Today's live
 *   list (main.js's FocusStore) and checking an item off; without `toggle` the boxes are read-only.
 * @property {number} [now] Milliseconds since the epoch, for ages; `Date.now()` by default.
 */

/**
 * A widget's span from its stored width alone (in 120ths of the row), for a caller that gives no
 * span: its quarters of the row, which is its span at the grid's 960 px edge.
 * @param {{ w?: number }} widget The widget.
 * @returns {number} The span, from 1.
 */
const storedSpan = (widget) => Math.max(1, Math.round((Number(widget?.w) || 30) / 30));

/**
 * The options every render function takes, filled in: the size from the widget when left out.
 * @param {object} widget The widget.
 * @param {object} [options] `{ w, h, wide, editing, result, missing, ctx }`.
 * @returns {{ w: number, h: number, wide: boolean, editing: boolean, result: any, missing: object | null,
 *   ctx: WidgetContext, t: object, prefix: string, now: number }}
 */
function filled(widget, options = {}) {
  const ctx = options.ctx ?? {};
  return {
    w: options.w ?? storedSpan(widget),
    h: options.h ?? widget.h ?? 1,
    wide: options.wide ?? true,
    editing: Boolean(options.editing),
    result: options.result,
    missing: options.missing?.missing ? options.missing : null,
    ctx,
    t: ctx.theme ?? theme(),
    prefix: `w-${String(widget.id ?? "widget").replace(/[^\w-]/g, "_")}`,
    now: ctx.now ?? Date.now(),
  };
}

/**
 * What a widget's header calls it: its own name, else (while it follows one) its saved filter's,
 * from the settings in the context, else its preset's or its type's (widget-schema.js `widgetName`).
 * @param {object} widget The widget.
 * @param {{ ctx: WidgetContext }} opts The filled options.
 * @returns {string} The name.
 */
const titleOf = (widget, opts) => widgetName(widget, allFilters(opts.ctx.config?.filters));

/**
 * Which state a widget is in: missing its source or workspace, loading, failed with nothing to
 * show, or with data (maybe with an error over it, from a later fetch).
 * @param {{ result: any, missing: object | null }} opts The filled options.
 * @returns {"missing" | "loading" | "error" | "data"}
 */
export function widgetState({ result, missing }) {
  if (missing) return "missing";
  if (result == null) return "loading";
  if (!("data" in result)) return result.error ? "error" : "loading";
  return "data";
}

/**
 * What `listLayout` and `contentRows` read from the context: the settings, the shown workspace,
 * and the live choices main.js keeps (the milestone pick, the repos switch, Today's list).
 * @param {object} widget The widget.
 * @param {WidgetContext} ctx The context.
 * @returns {object} The layout context.
 */
export function layoutContext(widget, ctx = {}) {
  return {
    config: ctx.config,
    workspace: ctx.workspace ?? null,
    pick: ctx.milestone?.pick?.(widget),
    noMilestone: ctx.milestone?.noMilestone?.(widget) ?? null,
    activeOnly: ctx.repos?.activeOnly?.(widget),
    todayItems: ctx.today?.items?.(),
  };
}

/**
 * How many grid rows a widget needs to show all of its content at a width: for the grid's
 * double-click "fit height" (pass it to dashboard-grid.js `fitHeight`).
 * @param {object} widget The widget.
 * @param {{ data?: any, error?: string } | undefined} result Its source's result.
 * @param {number} [w] Its span (widget-layout.js `spanOf`); from its stored width by default.
 * @param {WidgetContext} [ctx] The context the widget is drawn with.
 * @returns {number} Grid rows, at least its type's smallest height.
 */
export function contentRows(widget, result, w = storedSpan(widget), ctx = {}) {
  return layoutContentRows(widget, result, w, layoutContext(widget, ctx));
}

/**
 * The Claude button's actions, from the context.
 * @param {WidgetContext} ctx The context.
 * @returns {{ launch: Function, prompt: Function, openSettings: Function }}
 */
const claudeActions = (ctx) => ({
  launch: (item, options) => ctx.launch?.(item, options),
  prompt: (kind) => ctx.prompt?.(kind) ?? "",
  openSettings: (cx) => ctx.openSettings?.(cx, { page: "agents", tab: "claude" }),
});

/**
 * A row's pin and Claude buttons: none in edit mode, nor for a draft (no number).
 * @param {object} opts The filled options.
 * @param {object} item The issue or PR, with `kind`.
 * @param {boolean} claude Whether it has a Claude button.
 * @returns {object[]} The buttons.
 */
function rowButtons(opts, item, claude) {
  if (opts.editing || item.number == null || !item.repo) return [];
  const pin = opts.ctx.pinButton?.(opts.prefix)?.(item) ?? null;
  const go = claude && opts.ctx.prompt ? ClaudeButton(opts.prefix, item, claudeActions(opts.ctx)) : null;
  return [pin, go].filter(Boolean);
}

/**
 * A PR's age chip: orange once it is older than the widget's "old after".
 * @param {object} t The theme.
 * @param {{ updatedAt?: number }} pr The PR.
 * @param {number} now Milliseconds since the epoch.
 * @param {number} oldAfterDays Days after which the age turns orange.
 * @returns {object | null} The chip, or null without a time.
 */
function ageChip(t, pr, now, oldAfterDays) {
  if (!pr.updatedAt) return null;
  const age = now - pr.updatedAt;
  return Chip(ago(age), { color: age > (oldAfterDays ?? 7) * DAY ? warningColor(t) : t.dim });
}

/**
 * One PR row, the same in every PR list (Review requests, Your PRs, Open PRs, …). Under 3 columns:
 * the number, the title and one chip: Re-review (its author asked for your review again after your
 * last review), else its review decision (left out where the list is your review requests, which
 * all wait on a review) or failing checks. From 3 columns, the widget's columns: repo, author,
 * Re-review, review decision, checks and age. Then Pin and, with the "review" row action, the
 * Claude button.
 * @param {object} opts The widget's filled options.
 * @param {object} pr The PR row (data.js `prRow`).
 * @param {{ show: object, quietReview?: boolean, homeRepo?: string | null }} options `show`: the
 *   widget's Show options; `quietReview`: leave out "In review"; `homeRepo`: the workspace's
 *   repository, whose name rows leave out.
 * @returns {object} The row.
 */
export function PrRow(opts, pr, { show, quietReview = false, homeRepo = null }) {
  const { t, w, prefix, now } = opts;
  const columns = show.columns ?? [];
  const chips = [];
  // Whatever the list's filter: only a PR that asks for your review can ask for it again.
  const reReview = reReviewChip(pr, now, prefix);
  if (w >= SPREAD.chips) {
    if (columns.includes("repo") && pr.repo && pr.repo !== homeRepo) {
      chips.push(Chip(shortRepo(pr.repo), { color: t.dim, id: `${prefix}-repo-${itemKey(pr)}`, tooltip: pr.repo }));
    }
    if (columns.includes("author") && pr.author) chips.push(Chip(pr.author, { color: t.muted }));
    chips.push(reReview);
    if (columns.includes("review")) chips.push(decisionChip(t, pr, prefix));
    if (columns.includes("checks")) chips.push(checksChip(t, pr, prefix));
    if (columns.includes("age")) chips.push(ageChip(t, pr, now, show.oldAfterDays));
  } else {
    const decision =
      columns.includes("review") && !(quietReview && pr.reviewDecision === "REVIEW_REQUIRED")
        ? decisionChip(t, pr, prefix)
        : null;
    const failing = pr.checks === "FAILURE" || pr.checks === "ERROR";
    chips.push(reReview ?? decision ?? (failing && columns.includes("checks") ? checksChip(t, pr, prefix) : null));
  }
  return Row(`${prefix}-pr-${itemKey(pr)}`, {
    number: pr.number,
    title: pr.title,
    url: opts.editing ? null : pr.url,
    chips,
    buttons: rowButtons(opts, { kind: "pr", ...pr }, show.rowAction === "review"),
  });
}

/**
 * A person's face for a row: their avatar, or their initials until it is there. An issue with
 * nobody on it gets an orange ring.
 * @param {object} opts The widget's filled options.
 * @param {string | null} login The person, or null for nobody.
 * @param {string} id A unique element id.
 * @returns {object} The face.
 */
function Face(opts, login, id) {
  const { t, ctx } = opts;
  if (!login) {
    return div()
      .id(id)
      .flex_none()
      .size(FACE)
      .rounded_full()
      .border_1()
      .border_dashed()
      .border_color(warningColor(t))
      .tooltip("Unassigned");
  }
  return Avatar(t, { login }, id, ctx.avatarPath ?? (() => null), FACE);
}

/**
 * One issue row, the same in every issue list (Your issues, Team in flight, Milestone, …).
 * `fields` names its chips: under 3 columns the `compact` ones, from 3 the `spread` ones:
 * "faces" (before the title), "type" (before the title), "pr" (linked PRs; the first one only
 * when compact), "repo" (left out for `homeRepo`), "milestone", "status", "priority", "epic" (an
 * epic's sub-issues done), "since" (a board item's time in its status, "3d in status"). Then Pin
 * and, with `claude`, the Claude button. `stacked` (a narrow
 * column) puts every chip but the faces on a second line under the title (`rowChips`).
 * @param {object} opts The widget's filled options.
 * @param {object} issue The issue: a search row, a board item or a milestone's issue.
 * @param {{ compact: string[], spread: string[], claude?: boolean, homeRepo?: string | null,
 *   number?: boolean, stacked?: boolean, oneMilestone?: boolean }} fields Its chips, whether it
 *   has a Claude button, the repository its scope is in, whether the number shows (a board's rows
 *   lead with faces instead when compact), whether it is in a narrow column, and whether its
 *   filter keeps one milestone (`issueRowFields`).
 * @returns {object} The row.
 */
export function IssueRow(opts, issue, fields) {
  const { t, w, prefix } = opts;
  const { claude = false, number = true, stacked = false } = fields;
  const id = `${prefix}-is-${itemKey(issue)}`;
  const wide = w >= SPREAD.chips;
  const drawn = rowChips(issue, fields, w, stacked);
  const lead = [];
  if (drawn.faces) {
    const logins = loginsOf(issue);
    const faces = logins.length ? logins.slice(0, drawn.faces) : [null];
    faces.forEach((login, index) => lead.push(Face(opts, login, `${id}-face-${index}`)));
  }
  const chip = {
    type: () => [Chip(issue.type, { color: typeColor(t, issue.type) })],
    epic: () => [Chip(`${issue.subIssues.completed} of ${issue.subIssues.total}`, { color: t.muted })],
    priority: () => [Chip(issue.priority, { color: t.muted })],
    repo: () => [Chip(shortRepo(issue.repo), { color: t.dim, id: `${id}-repo`, tooltip: issue.repo })],
    milestone: () => [Chip(milestoneOf(issue), { color: t.dim })],
    status: () => [Chip(issue.status, { color: statusColor(t, issue.status) })],
    since: () => [Chip(`${ago(opts.now - issue.since)} in status`, { color: t.dim })],
    pr: () => (wide || stacked ? issue.prs : issue.prs.slice(0, 1)).map((pr) => prChip(t, issue, pr, prefix)),
  };
  const draw = (names) => names.flatMap((name) => chip[name]?.() ?? []);
  lead.push(...draw(drawn.lead));
  const chips = draw(drawn.chips);
  const kind = issue.kind ?? "issue";
  const shownNumber = number ? issue.number : null;
  return Row(id, {
    number: shownNumber,
    lead,
    title: issue.title,
    url: opts.editing ? null : issue.url,
    chips: drawn.below ? [] : chips,
    below: drawn.below ? chips : [],
    indent: (shownNumber != null ? LIST_ROW.number + LIST_ROW.gap : 0) + lead.length * (FACE + LIST_ROW.gap),
    buttons: rowButtons(opts, { ...issue, kind }, claude),
  });
}

/**
 * A group's heading in a list, a fixed 22 px high: its name, its count and its status color.
 * @param {object} t The theme.
 * @param {{ title: string, status: string | null, items: object[], hold?: boolean }} group The group.
 * @returns {object} The heading.
 */
function Heading(t, group) {
  const color = group.hold ? t.blocked : group.status ? statusColor(t, group.status) : t.dim;
  return div()
    .flex_none()
    .h(LINE.heading)
    .overflow_hidden()
    .child(GroupHeading(group.title, group.items.length, color));
}

/**
 * The "N more ↓" footer under a list whose rows don't all show.
 * @param {object} t The theme.
 * @param {number} more The rows below.
 * @returns {object} The footer.
 */
function Footer(t, more) {
  return lined(div(), LINE.footer)
    .flex_none()
    .mt(LINE.gap)
    .px(6)
    .text_size(TYPE.small)
    .text_color(t.dim)
    .child(moreWords(more));
}

/**
 * The GitHub mark at a header's right end.
 * @param {object} opts The widget's filled options.
 * @param {string | null | undefined} url What it opens.
 * @param {string} tooltip Its tooltip.
 * @returns {object | null} The button, or null without a URL or in edit mode.
 */
function GithubMark(opts, url, tooltip) {
  if (!url || opts.editing) return null;
  return Button(`${opts.prefix}-github`, {
    variant: "icon",
    size: "sm",
    icon: ICONS.github,
    tooltip,
    onPress: () => openUrl(url),
  });
}

/**
 * The widget's filter icon, from main.js, when it has one and isn't being edited.
 * @param {object} widget The widget.
 * @param {object} opts The widget's filled options.
 * @returns {object | null}
 */
const FilterOf = (widget, opts) => (opts.editing ? null : (opts.ctx.filter?.(widget) ?? null));

/**
 * A list widget's frame: its cell's fixed height, a header (the name, a dim note, then its
 * extras on the right), then the body, which takes the rest.
 * @param {object} widget The widget.
 * @param {object} opts The widget's filled options.
 * @param {{ extras?: Array<object | null>, note?: string | null, outline?: string | null, body: object,
 *   lead?: Array<object | null>, titled?: boolean }} parts `lead`: elements right after the name
 *   (the milestone dropdown); `titled: false` leaves the name out (a 1-column Milestone, whose
 *   dropdown names it).
 * @returns {object} The widget.
 */
function Frame(widget, opts, { extras = [], note = null, outline = null, body, lead = [], titled = true }) {
  const { t, h, prefix } = opts;
  return v_flex()
    .id(prefix)
    .w_full()
    .min_w(0)
    .h(cellHeight(h))
    .p(FRAME.pad)
    .gap(FRAME.headerGap)
    .rounded(CARD.radius)
    .bg(t.background)
    .border_1()
    .border_color(outline ?? t.border)
    .overflow_hidden()
    .child(
      h_flex()
        .flex_none()
        .h(FRAME.header)
        .min_w(0)
        .items_center()
        .gap(8)
        // The grid's edit chrome sits over the header's right end: leave it that room.
        .when(opts.editing, (el) => el.pr(editRoom(FRAME.pad)))
        .when(titled, (el) =>
          el.child(
            div()
              .flex_none()
              .max_w(260)
              .truncate()
              .text_size(TYPE.cardTitle)
              .font_semibold()
              .text_color(t.foreground)
              .child(titleOf(widget, opts)),
          ),
        )
        .children(lead.filter(Boolean))
        .when(Boolean(note), (el) =>
          el.child(div().min_w(0).truncate().text_size(TYPE.small).text_color(t.dim).child(note)),
        )
        .child(div().flex_1())
        .children(extras.filter(Boolean)),
    )
    .child(v_flex().flex_1().min_h(0).min_w(0).child(body));
}

/**
 * Why a widget has nothing to show, and the way to fix it: its own settings for a missing source
 * or workspace, Alp's Settings on the workspace for a missing repository or board.
 * @param {object} widget The widget.
 * @param {object} opts The widget's filled options.
 * @returns {{ words: string, button: string | null, press: ((cx: object) => void) | null }}
 */
function missingFix(widget, opts) {
  const { missing, ctx } = opts;
  if (missing.missing === "repo" || missing.missing === "board") {
    const ws = sourceWorkspace(widget, { config: ctx.config, workspace: ctx.workspace });
    const press = ctx.openSettings ? (cx) => ctx.openSettings(cx, ws ? { workspace: ws.name } : {}) : null;
    return { words: missing.message, button: press ? "Open Settings" : null, press };
  }
  const press = ctx.openWidgetSettings ? (cx) => ctx.openWidgetSettings(widget, cx) : null;
  return { words: missing.message, button: press ? "Open its settings" : null, press };
}

/**
 * A list widget's body when it has no rows to draw: loading, its error, or what is missing.
 * @param {object} widget The widget.
 * @param {object} opts The widget's filled options.
 * @param {"missing" | "loading" | "error"} state The state.
 * @returns {object} The body.
 */
function StateBody(widget, opts, state) {
  const { t } = opts;
  if (state === "loading") return Note("Loading…");
  if (state === "error") return Note(`GitHub: ${opts.result.error}`, t.blocked);
  const fix = missingFix(widget, opts);
  return v_flex()
    .gap(6)
    .items_start()
    .child(Note(fix.words))
    .when(Boolean(fix.button) && !opts.editing, (el) =>
      el.child(
        Button(`${opts.prefix}-fix`, {
          label: fix.button,
          variant: "text",
          size: "sm",
          icon: ICONS.settings,
          onPress: (cx) => fix.press(cx),
        }),
      ),
    );
}

/**
 * Keeps the mouse wheel in a widget whose own content scrolls: over it, the content scrolls and
 * the dashboard view under it doesn't (as the edit pane keeps it off the grid). The inner scroller
 * gets the wheel first; this wrapper stops it there. A widget whose content fits, or one being
 * edited, lets the wheel through, so the view scrolls as if the widget weren't there.
 * @param {object} el The wrapper around the widget's scroller.
 * @param {boolean} scrolls Whether the content is taller than its room.
 * @param {boolean} editing Whether the dashboard is in edit mode.
 * @returns {object} The wrapper.
 */
const keepWheel = (el, scrolls, editing) =>
  el.when(scrolls && !editing, (inner) => inner.on_scroll_wheel((_event, cx) => cx.stop_propagation()));

/**
 * A list's body: an optional band over it, then its lines (one column, or several side by side)
 * in a fixed height that scrolls, and the "N more ↓" footer when they don't all show.
 * @param {object} opts The widget's filled options.
 * @param {{ band: number, columns: Array<Array<object>> }} layout From `listLayout`.
 * @param {(line: object, column: number) => object} draw Draws one line.
 * @param {{ band?: object | null, empty?: string }} [parts] The band's element, and the words
 *   for no lines at all.
 * @returns {object} The body.
 */
function ListBody(opts, layout, draw, { band = null, empty = "Nothing here." } = {}) {
  const { t, h, prefix } = opts;
  const room = bodyHeight(h) - (layout.band ? layout.band + 4 * LINE.gap : 0);
  const columns = layout.columns.some((lines) => lines.length) ? layout.columns : [];
  const fit = columns.length > 1 ? fitColumns(columns, room) : fitLines(columns[0] ?? [], room);
  // Rows below the ones that show: the list scrolls, and keeps the wheel over it (`keepWheel`).
  const scroll = (el) =>
    keepWheel(v_flex().flex_1().min_h(0).min_w(0), fit.more > 0, opts.editing).child(
      el.id(`${prefix}-scroll`).flex_1().min_h(0).min_w(0).overflow_y_scrollbar(),
    );
  const list = !columns.length
    ? Note(empty)
    : columns.length > 1
      ? scroll(
          h_flex()
            .items_start()
            .gap(14)
            .children(
              columns.map((lines, index) =>
                v_flex()
                  .flex_1()
                  .min_w(0)
                  .gap(LINE.gap)
                  .children(lines.map((line) => draw(line, index))),
              ),
            ),
        )
      : scroll(
          v_flex()
            .gap(LINE.gap)
            .children(columns[0].map((line) => draw(line, 0))),
        );
  return v_flex()
    .size_full()
    .min_h(0)
    .when(Boolean(band), (el) =>
      el.child(
        div()
          .flex_none()
          .mb(4 * LINE.gap)
          .child(band),
      ),
    )
    .child(list)
    .when(fit.more > 0, (el) => el.child(Footer(t, fit.more)));
}

/**
 * The options a row is drawn with: in a list whose groups stand side by side, each row is as wide
 * as its column, so it takes the chips of that many grid columns, not the widget's.
 * @param {object} opts The widget's filled options.
 * @param {{ columns: Array<Array<object>> }} layout From `listLayout`.
 * @returns {object} The options, with `w` the columns one row spans.
 */
function columnOpts(opts, layout) {
  const count = layout.columns.length;
  return count > 1 ? { ...opts, w: Math.max(1, Math.floor(opts.w / count)) } : opts;
}

/**
 * The line a list draws for its last fetch's error, over the rows it kept.
 * @param {object} opts The widget's filled options.
 * @returns {object} The line, 16 px high.
 */
const ErrorLine = (opts) =>
  lined(div(), 16)
    .flex_none()
    .truncate()
    .text_size(TYPE.small)
    .text_color(opts.t.blocked)
    .child(`Refresh failed: ${opts.result.error}`);

/**
 * A list widget in a state with no data, or null when it has data to draw.
 * @param {object} widget The widget.
 * @param {object} opts The widget's filled options.
 * @returns {object | null} The widget, or null.
 */
function stateFrame(widget, opts) {
  const state = widgetState(opts);
  if (state === "data") return null;
  return Frame(widget, opts, { body: StateBody(widget, opts, state) });
}

/**
 * Whether a search is your review requests: its rows all wait on a review, so "In review" says nothing.
 * @param {string | undefined} query The search.
 * @returns {boolean}
 */
const isReviewRequests = (query) => /(^|\s)review-requested:/i.test(query ?? "");

/**
 * A PR list (Review requests, Your PRs, Open PRs, Waiting on CI): one PR row each, from a search
 * or a board filter's PRs (sources.js `boardPrs`).
 * @param {object} widget The widget, `type: "prList"`.
 * @param {object} [options] `{ w, h, wide, editing, result, missing, ctx }`.
 * @returns {object} The widget.
 */
export function prList(widget, options) {
  const opts = filled(widget, options);
  const early = stateFrame(widget, opts);
  if (early) return early;
  const { t, result, ctx } = opts;
  const data = result.data ?? {};
  const show = showOf(widget);
  const rows = prRows(data, show);
  const quiet = isReviewRequests(data.query ?? withSourceOf(widget, ctx.config?.filters).source?.query);
  const layout = listLayout(widget, result, opts.w, opts.h, layoutContext(widget, ctx));
  const count = data.count ?? rows.length;
  return Frame(widget, opts, {
    extras: [
      Chip(String(count), { color: quiet && count ? t.blocked : t.muted }),
      FilterOf(widget, opts),
      GithubMark(opts, data.url, seeAll(count)),
    ],
    body: ListBody(
      opts,
      layout,
      (line) =>
        line.kind === "band"
          ? ErrorLine(opts)
          : PrRow(opts, line.item, { show, quietReview: quiet, homeRepo: ctx.workspace?.repo }),
      {
        empty: quiet
          ? "No reviews waiting on you."
          : typeof data.filter === "string"
            ? "No PRs on the board match."
            : "No open PRs.",
      },
    ),
  });
}

/**
 * An Issue list (Your issues, Team in flight, Unassigned in the milestone): an issue search's rows
 * or a board's items, grouped by the widget's field. Under 4 columns the groups stack; at 4 they
 * stand side by side as columns, each row's chips on a second line under its title.
 * @param {object} widget The widget, `type: "issueList"`.
 * @param {object} [options] `{ w, h, wide, editing, result, missing, ctx }`.
 * @returns {object} The widget.
 */
export function issueList(widget, options) {
  const opts = filled(widget, options);
  const early = stateFrame(widget, opts);
  if (early) return early;
  const { t, result, ctx, prefix } = opts;
  const data = result.data ?? {};
  const show = showOf(widget);
  const context = layoutContext(widget, ctx);
  const { groups, hidden, board } = issueGroups(widget, data, context);
  const layout = listLayout(widget, result, opts.w, opts.h, context);
  const shown = new Set(groups.flatMap((group) => group.items.map(itemKey))).size;
  const fields = issueRowFields(widget, data, context);
  const stacked = layout.columns.length > 1;
  const count = hidden
    ? Chip(`${shown} · ${hidden} hidden`, {
        color: t.dim,
        id: `${prefix}-count`,
        tooltip: `${shown} shown, ${hidden} hidden by status`,
      })
    : Chip(String(board ? shown : (data.count ?? shown)), { color: t.muted });
  const draw = (line, column) => {
    if (line.kind === "band") return ErrorLine(opts);
    if (line.kind === "heading") return Heading(t, layout.columns.length > 1 ? groups[column] : groups[line.group]);
    return IssueRow(columnOpts(opts, layout), line.item, {
      ...fields,
      claude: show.rowAction === "start",
      stacked,
      number: !(board && columnOpts(opts, layout).w < SPREAD.chips && fields.compact.includes("faces")),
    });
  };
  return Frame(widget, opts, {
    note: board ? inFlightWords(data.filter ?? "") : null,
    extras: [count, FilterOf(widget, opts), GithubMark(opts, data.url, seeAll(data.count))],
    body: ListBody(opts, layout, draw, { empty: board ? "Nothing on the board matches." : "No open issues here." }),
  });
}

/**
 * A number tile's frame: its label, the number (with `after` beside it), the line under it,
 * and with room beside it (2 columns) or under it (2 rows) the `more` part, and from 2 rows `foot`
 * along its bottom edge. A click anywhere opens `url` (its "See all"); its corner holds the filter
 * icon and the GitHub mark. A bad number outlines it red. Every part is a box with its line as
 * tall as itself (ui.js `lined`), so a one-row tile adds up to its 66 px (tile-layout.js `TILE`).
 * @param {object} widget The widget.
 * @param {object} opts The widget's filled options.
 * @param {{ value: string, color?: string, big?: boolean, after?: object | null,
 *   line?: string | object | null, more?: object | null, foot?: object | null,
 *   scrolls?: boolean, url?: string | null, outline?: string | null, github?: string,
 *   press?: ((cx: object) => void) | null }} parts `big`: the number at 30 px with no line under
 *   it (a Count card); `scrolls`: `more` is taller than the room under the number, so the wheel
 *   over it scrolls it and not the view (`keepWheel`); `press`: what a click does in place of
 *   opening `url` (a missing source opens its settings).
 * @returns {object} The tile.
 */
function TileFrame(
  widget,
  opts,
  {
    value,
    color,
    big = false,
    after = null,
    line = null,
    more = null,
    foot = null,
    scrolls = false,
    url = null,
    outline = null,
    github,
    press = null,
  },
) {
  const { t, w, h, prefix, editing } = opts;
  const corner = editing
    ? []
    : [FilterOf(widget, opts), url ? GithubMark(opts, url, github ?? "Open it on GitHub") : null].filter(Boolean);
  const click = editing ? null : (press ?? (url ? () => openUrl(url) : null));
  // The room the corner's buttons take: each a small button, 2 apart.
  const cornerRoom = (CONTROL.sm + 2) * corner.length;
  const beside = Boolean(more) && tileBeside(w, h);
  const under = (Boolean(more) || Boolean(foot)) && h >= 2;
  const main = v_flex()
    .flex_none()
    .min_w(0)
    .when(beside, (el) => el.w("42%"))
    .when(!beside, (el) => el.w_full())
    // In edit mode the grid's chrome sits over the label and the number: they keep clear of it.
    // The lines under them, below the chrome, keep the tile's whole width.
    .when(editing && !beside, (el) => el.pr(editRoom(FRAME.tilePadX) - FRAME.tilePadX))
    .child(
      lined(div(), TILE.label)
        .when(corner.length > 0 && !beside, (el) => el.pr(cornerRoom))
        .truncate()
        .text_size(TYPE.small)
        .text_color(t.dim)
        .child(titleOf(widget, opts)),
    )
    .child(
      lined(h_flex(), big ? TILE.count : TILE.value)
        .min_w(0)
        .gap(6)
        .items_center()
        .child(
          div()
            .flex_none()
            .text_size(big ? TYPE.figure : TYPE.title)
            .font_semibold()
            .text_color(color ?? t.foreground)
            .child(value),
        )
        .when(Boolean(after), (el) => el.child(after)),
    )
    .when(!big && line != null && line !== "", (el) =>
      el.child(
        typeof line === "string"
          ? lined(div(), TILE.line).truncate().text_size(TYPE.small).text_color(t.muted).child(line)
          : lined(div(), TILE.line).min_w(0).text_size(TYPE.small).child(line),
      ),
    );
  // In edit mode the grid's chrome sits at the top right: beside the number, its lines keep clear
  // of it too.
  return div()
    .id(prefix)
    .relative()
    .w_full()
    .min_w(0)
    .h(cellHeight(h))
    .px(FRAME.tilePadX)
    .py(FRAME.tilePadY)
    .when(editing && beside, (el) => el.pr(editRoom(FRAME.tilePadX)))
    .rounded(CARD.radius)
    .bg(t.background)
    .border_1()
    .border_color(outline ?? t.border)
    .overflow_hidden()
    .when(Boolean(click), (el) =>
      el
        .cursor_pointer()
        .hover((style) => style.border_color(outline ?? t.input))
        .on_click((_event, cx) => click(cx)),
    )
    .child(
      (beside ? h_flex().gap(12).items_center() : v_flex())
        .size_full()
        .min_w(0)
        .child(main)
        .when(beside, (el) =>
          el.child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(2)
              // A little room on the right even without corner icons: a glyph past the edge is cut.
              .pr(Math.max(4, cornerRoom))
              .child(more),
          ),
        )
        .when(under && Boolean(more), (el) =>
          el.child(
            keepWheel(v_flex().flex_1().min_h(0).min_w(0).mt(TILE.moreGap), scrolls, editing).child(
              v_flex().id(`${prefix}-more`).flex_1().min_h(0).gap(TILE.rowGap).overflow_y_scrollbar().child(more),
            ),
          ),
        )
        .when(under && !more, (el) => el.child(div().flex_1()))
        .when(under && Boolean(foot), (el) => el.child(div().flex_none().child(foot))),
    )
    .when(corner.length > 0, (el) =>
      el.child(div().absolute().top(5).right(5).child(h_flex().gap(2).children(corner))),
    );
}

/**
 * A number tile with no number yet: loading, its error, or what is missing (a click opens its
 * settings then).
 * @param {object} widget The widget.
 * @param {object} opts The widget's filled options.
 * @returns {object | null} The tile, or null when it has data.
 */
function tileState(widget, opts) {
  const state = widgetState(opts);
  if (state === "data") return null;
  const { t } = opts;
  if (state === "loading") return TileFrame(widget, opts, { value: "–", color: t.dim, line: "Loading…" });
  if (state === "error") {
    return TileFrame(widget, opts, {
      value: "–",
      color: t.dim,
      line: div().truncate().text_size(TYPE.small).text_color(t.blocked).child(`GitHub: ${opts.result.error}`),
    });
  }
  const fix = missingFix(widget, opts);
  return TileFrame(widget, opts, {
    value: "–",
    color: t.dim,
    line: div().truncate().text_size(TYPE.small).text_color(t.dim).child(fix.words),
    press: fix.press,
  });
}

/**
 * Two lines a tile draws beside or under its number: a title and a dim right-hand part.
 * @param {object} t The theme.
 * @param {string} text The line's words.
 * @param {string | null} right Its right-hand words, such as an age.
 * @param {string} [color] The words' color.
 * @returns {object} The line.
 */
function TileLine(t, text, right, color) {
  return lined(h_flex(), TILE.row)
    .w_full()
    .min_w(0)
    .gap(6)
    .items_center()
    .text_size(TYPE.small)
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_color(color ?? t.foreground)
        .child(text),
    )
    .when(Boolean(right), (el) => el.child(div().flex_none().text_color(t.dim).child(right)));
}

/**
 * A Count card (To triage, Customer issues, Review requests, Your failing PRs, …): a search or a
 * board filter, counted, its number at 30 px with nothing under it. With room it lists the oldest
 * or newest items (its Show's `wide`, a board's by their time in status) when its result has
 * rows, else the search in words: two beside the
 * number at 2×1, and from 2 rows high, at any width, as many under it as fit (20 at most). It
 * turns red above its "turn red" number.
 * @param {object} widget The widget, `type: "count"`.
 * @param {object} [options] `{ w, h, wide, editing, result, missing, ctx }`.
 * @returns {object} The widget.
 */
export function count(widget, options) {
  const opts = filled(widget, options);
  const early = tileState(widget, opts);
  if (early) return early;
  const { t, now } = opts;
  const data = opts.result.data ?? {};
  const show = showOf(widget);
  const value = countValue(data);
  const red = show.redAbove != null && value > show.redAbove;
  let more = null;
  if (show.wide !== "none") {
    const rows = countRows(data, show.wide);
    const words = data.query ?? data.filter;
    more = rows.length
      ? v_flex()
          .gap(2)
          .children(
            rows
              .slice(0, opts.h >= 2 ? Math.min(TILE_ROWS_MAX, tileRows(opts.h)) : 2)
              .map((row) => TileLine(t, row.title, row.at ? ago(now - row.at) : null)),
          )
      : words
        ? div().text_size(TYPE.small).text_color(t.dim).child(words)
        : null;
  }
  return TileFrame(widget, opts, {
    value: String(value),
    color: red ? t.blocked : t.foreground,
    big: true,
    more,
    url: data.url,
    github: seeAll(value),
    outline: red ? `${t.blocked}80` : null,
  });
}

/**
 * The color a Statistics card draws a value in: a priority by its rank (red, orange, then the
 * accent), a board status as the board does, a review decision as its chip, else the accent
 * colors in turn. "Unset" is dim.
 * @param {object} t The theme.
 * @param {{ by: string, values?: string[] | null }} by The breakdown.
 * @param {string} value The value.
 * @param {number} index Its place among the values drawn.
 * @returns {string} The color.
 */
export function valueColor(t, by, value, index) {
  if (value === "Unset" || value === NO_STATUS) return t.dim;
  if (by?.by === "status") return statusColor(t, value);
  if (by?.by === "review") {
    return { APPROVED: t.done, CHANGES_REQUESTED: t.blocked, REVIEW_REQUIRED: t.muted }[value] ?? t.dim;
  }
  if (by?.by === "field" && by.values) {
    const rank = by.values.indexOf(value);
    return [t.blocked, t.ansi9 ?? t.blocked, warningColor(t), t.accent][rank] ?? t.muted;
  }
  return [t.accent, t.working, t.done, t.ansi5 ?? t.accent, t.ansi4 ?? t.working, t.muted][index % 6];
}

/**
 * A Statistics card's breakdown as horizontal bars, one line per value: its name, a bar as long
 * as its share of the largest value, and its count.
 * @param {object} t The theme.
 * @param {{ by?: object }} data The breakdown.
 * @param {string[]} values The values, in the order drawn.
 * @param {Record<string, number>} counts Each value's count.
 * @param {(value: string) => string} words A value's name.
 * @returns {object} The bars, one `TILE.row` line each.
 */
function StatBars(t, data, values, counts, words) {
  const top = Math.max(1, ...values.map((value) => counts[value]));
  return v_flex()
    .gap(TILE.rowGap)
    .children(
      values.map((value, index) => {
        const color = valueColor(t, data.by, value, index);
        return lined(h_flex(), TILE.row)
          .w_full()
          .min_w(0)
          .gap(8)
          .items_center()
          .text_size(TYPE.small)
          .child(
            div()
              .flex_none()
              .w("38%")
              .min_w(0)
              .truncate()
              .text_color(value === "Unset" ? t.muted : t.foreground)
              .child(words(value)),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .h(6)
              .rounded(3)
              .overflow_hidden()
              .bg(t.border)
              .child(
                div()
                  .h_full()
                  .rounded(3)
                  .w(`${Math.max(2, (counts[value] / top) * 100)}%`)
                  .bg(color),
              ),
          )
          .child(div().flex_none().min_w(20).font_medium().text_color(t.muted).child(String(counts[value])));
      }),
    );
}

/**
 * A Statistics card's breakdown as one stacked bar, 12 px high with 2 px between its parts, over
 * a legend: a dot in each value's color, its name, its count and, from 2 columns wide, its share.
 * The legend takes two columns from 2 wide (filled down the first, then the second), one at 1.
 * @param {object} t The theme.
 * @param {{ by?: object }} data The breakdown.
 * @param {string[]} values The values, in the order drawn.
 * @param {Record<string, number>} counts Each value's count.
 * @param {(value: string) => string} words A value's name.
 * @param {number} w The card's grid columns.
 * @returns {object} The bar and its legend: the bar one `TILE.row` line, then a line per row.
 */
function StatStack(t, data, values, counts, words, w) {
  const counted = Math.max(
    1,
    values.reduce((sum, value) => sum + counts[value], 0),
  );
  const columns = legendColumns(w);
  const shares = w >= 2;
  const perColumn = Math.ceil(values.length / columns);
  const entry = (value) =>
    lined(h_flex(), TILE.row)
      .w_full()
      .min_w(0)
      .gap(8)
      .items_center()
      .text_size(TYPE.small)
      .child(
        div()
          .flex_none()
          .size(8)
          .rounded(4)
          .bg(valueColor(t, data.by, value, values.indexOf(value))),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_color(value === "Unset" ? t.muted : t.foreground)
          .child(words(value)),
      )
      .child(div().flex_none().text_color(t.muted).child(String(counts[value])))
      .when(shares, (el) =>
        el.child(
          div()
            .flex_none()
            .w(34)
            .text_right()
            .text_color(t.dim)
            .child(`${Math.round((counts[value] / counted) * 100)}%`),
        ),
      );
  const legend = h_flex()
    .w_full()
    .min_w(0)
    .mt(6)
    .gap(28)
    .items_start()
    .children(
      Array.from({ length: columns }, (_, column) =>
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(TILE.rowGap)
          .children(values.slice(column * perColumn, (column + 1) * perColumn).map(entry)),
      ),
    );
  const bar = h_flex()
    .w_full()
    .h(12)
    .gap(2)
    .rounded(4)
    .overflow_hidden()
    .children(
      values.map((value, index) =>
        div()
          .h_full()
          // Each part's share of the bar less its part of the gaps, so the parts fill it exactly.
          .flex_grow(counts[value])
          .flex_shrink(1)
          .flex_basis(0)
          .min_w(2)
          // The ends rounded on the parts themselves: a clip doesn't round what it cuts.
          .when(index === 0, (el) => el.rounded_l(4))
          .when(index === values.length - 1, (el) => el.rounded_r(4))
          .bg(valueColor(t, data.by, value, index)),
      ),
    );
  return v_flex()
    .w_full()
    .gap(TILE.rowGap)
    .child(h_flex().w_full().h(TILE.row).items_center().child(bar))
    .child(legend);
}

/**
 * A Statistics card (Open bugs by priority, Your PRs by review decision, …): a search broken down
 * by one field. At 1×1 the total and a segmented strip; at 2×1 a chip per value beside it; from
 * 2 rows high, at any width, the breakdown under it, drawn as its Show's `chart` says: a bar per
 * value ("bars") or one stacked bar over a legend ("stacked"), in the field's order (or the most
 * first, as its Show says). It turns red when a value in its "turn red when" is above 0.
 * @param {object} widget The widget, `type: "statistics"`.
 * @param {object} [options] `{ w, h, wide, editing, result, missing, ctx }`.
 * @returns {object} The widget.
 */
export function statistics(widget, options) {
  const opts = filled(widget, options);
  const early = tileState(widget, opts);
  if (early) return early;
  const { t } = opts;
  const data = opts.result.data ?? {};
  const show = showOf(widget);
  const counts = data.counts ?? {};
  const values = statValues(data, show);
  const words = (value) => (data.by?.by === "review" ? (DECISION_WORDS[value] ?? value) : value);
  const counted = values.reduce((sum, value) => sum + counts[value], 0);
  const red = (show.redWhen ?? []).some((value) => counts[value] > 0);
  const strip = values.length
    ? h_flex()
        .mt(4)
        .w_full()
        .h(6)
        .rounded(3)
        .overflow_hidden()
        .bg(t.border)
        .children(
          values.map((value, index) =>
            div()
              .h_full()
              .w(`${(counts[value] / Math.max(1, counted)) * 100}%`)
              .bg(valueColor(t, data.by, value, index)),
          ),
        )
    : null;
  const chips = values.length
    ? h_flex()
        .flex_wrap()
        .gap(4)
        .children(
          values.map((value, index) =>
            Chip(`${words(value)} ${counts[value]}`, { color: valueColor(t, data.by, value, index) }),
          ),
        )
    : null;
  const partial = data.read && data.read < data.total ? `Counted ${data.read} of ${data.total}` : null;
  if (opts.h >= 2) {
    // Taller, the chart says what the strip and the chips do; the line under the number says how
    // much was counted when it isn't everything.
    const stacked = show.chart === "stacked";
    return TileFrame(widget, opts, {
      value: String(data.total ?? 0),
      line: partial ? div().truncate().text_color(t.dim).child(partial) : "",
      more: values.length
        ? stacked
          ? StatStack(t, data, values, counts, words, opts.w)
          : StatBars(t, data, values, counts, words)
        : null,
      scrolls: statLines(show, values.length, opts.w) > tileRows(opts.h),
      url: data.url,
      github: seeAll(data.total),
      outline: red ? `${t.blocked}80` : null,
    });
  }
  return TileFrame(widget, opts, {
    value: String(data.total ?? 0),
    after: partial && opts.w >= 2 ? div().text_size(TYPE.small).text_color(t.dim).child(partial) : null,
    line: strip ?? "",
    more: chips,
    url: data.url,
    github: seeAll(data.total),
    outline: red ? `${t.blocked}80` : null,
  });
}

/**
 * The mark and color of a run's or a check's outcome.
 * @param {object} t The theme.
 * @param {string | undefined} outcome "success", "failure"/"failed", "running", …
 * @returns {{ mark: string, color: string }}
 */
function outcomeLook(t, outcome) {
  if (outcome === "success") return { mark: "✓", color: t.done };
  if (outcome === "failure" || outcome === "failed") return { mark: "✗", color: t.blocked };
  if (outcome === "running") return { mark: "●", color: t.working };
  return { mark: "–", color: t.dim };
}

/** A run's outcome in words, for the tile's number. */
const OUTCOME_WORDS = { success: "Success", failure: "Failed", running: "Running" };

/**
 * "Last runs" along an Action process's bottom edge: a 1 px rule, its small dim title, then the
 * runs as a strip across the tile's width, oldest left and the latest right, one cell each in its
 * outcome's color (cancelled or skipped dim). Each cell's tooltip says how that run went and
 * when; a click opens it, except in edit mode.
 * @param {object} opts The widget's filled options.
 * @param {Array<{ conclusion: string, at: number, url: string }>} runs The runs, newest first.
 * @returns {object} The part, `TILE.runs` high.
 */
function LastRuns(opts, runs) {
  const { t, prefix, editing } = opts;
  const cells = [...runs].reverse().map((run, index) => {
    const look = outcomeLook(t, run.conclusion);
    const words =
      OUTCOME_WORDS[run.conclusion] ?? String(run.conclusion ?? "").replace(/^./, (first) => first.toUpperCase());
    return div()
      .id(`${prefix}-run-${index}`)
      .flex_1()
      .min_w(2)
      .h_full()
      .rounded(2)
      .bg(look.mark === "–" ? t.border : look.color)
      .tooltip(`${words} · ${formatDate(run.at)}, ${formatTime(run.at)}`)
      .when(!editing && Boolean(run.url), (el) =>
        el.cursor_pointer().on_click((_event, cx) => {
          cx.stop_propagation();
          openUrl(run.url);
        }),
      );
  });
  return v_flex()
    .w_full()
    .h(TILE.runs)
    .pt(7)
    .gap(4)
    .border_t_1()
    .border_color(t.border)
    .child(lined(div(), TILE.row).text_size(TYPE.small).text_color(t.dim).child("Last runs"))
    .child(h_flex().w_full().h(10).gap(3).children(cells));
}

/**
 * An Action process (Last night's run, Deploy to prod, Release, Red default branches): the latest
 * run's outcome and its checks, or the default branches whose checks fail. At 1×1 the outcome and
 * one line; at 2×1 a line per check (or red branch) beside it. From 2 rows high, at any width,
 * the latest run on top (its outcome, date and time, and how its checks went), a line per check
 * under it, and "Last runs" along the bottom edge: the past runs as a strip across the tile (when
 * its result has `runs`). The checks take the room between, and scroll when they don't all fit.
 * A failed run, or a red branch, outlines it red.
 * @param {object} widget The widget, `type: "action"`.
 * @param {object} [options] `{ w, h, wide, editing, result, missing, ctx }`.
 * @returns {object} The widget.
 */
export function action(widget, options) {
  const opts = filled(widget, options);
  const early = tileState(widget, opts);
  if (early) return early;
  const { t } = opts;
  const data = opts.result.data;
  const tall = opts.h >= 2;
  if (widget.source?.kind === "branches") {
    const repos = data?.repos ?? [];
    const red = repos.filter((repo) => repo.checks === "FAILURE" || repo.checks === "ERROR");
    const lines = red.map((repo) => TileLine(t, `✗ ${shortRepo(repo.repo)}`, repo.branch, t.blocked));
    return TileFrame(widget, opts, {
      value: String(red.length),
      color: red.length ? t.blocked : t.done,
      line: red.length
        ? `${repos.length === 1 ? "the" : `of ${repos.length}`} default branches`
        : `all ${repos.length} passing`,
      more: red.length
        ? v_flex()
            .gap(2)
            .children(tall ? lines : lines.slice(0, 3))
        : null,
      scrolls: tall && red.length > tileRows(opts.h),
      url: red.length === 1 ? red[0].url : null,
      github: "Open it on GitHub",
      outline: red.length ? `${t.blocked}80` : null,
    });
  }
  if (!data) {
    return TileFrame(widget, opts, { value: "–", color: t.dim, line: "No run yet" });
  }
  const look = outcomeLook(t, data.overall);
  const checks = data.checks ?? [];
  const failed = checks.filter((check) => outcomeLook(t, check.outcome).mark === "✗").length;
  const line = !checks.length
    ? "No checks"
    : failed
      ? `${failed} of ${checks.length} checks failed`
      : `${checks.length} checks`;
  const lines = checks.map((check) => {
    const each = outcomeLook(t, check.outcome);
    return TileLine(t, `${each.mark} ${check.name}`, tall ? check.outcome : null, each.color);
  });
  const runs = tall && data.runs?.length ? LastRuns(opts, data.runs) : null;
  const room = tall ? tileRows(opts.h) - (runs ? runsLines() : 0) : 0;
  return TileFrame(widget, opts, {
    value: OUTCOME_WORDS[data.overall] ?? "–",
    color: look.color,
    after: data.at
      ? div()
          .min_w(0)
          .text_size(TYPE.small)
          .text_color(t.dim)
          .truncate()
          .child(tall && opts.w >= 2 ? `${formatDate(data.at)}, ${formatTime(data.at)}` : formatTime(data.at))
      : null,
    line,
    more: checks.length
      ? v_flex()
          .gap(TILE.rowGap)
          .children(tall ? lines : lines.slice(0, 3))
      : null,
    foot: runs,
    scrolls: tall && checks.length > room,
    url: data.url,
    github: "Open the run on GitHub",
    outline: data.overall === "failure" ? `${t.blocked}80` : null,
  });
}

/**
 * A Milestone: the milestone picked in its header's dropdown ("Next", which moves on by itself,
 * an open milestone, or No milestone) as bars, as the Overview's milestone card drew them
 * (spotlight.js `MilestoneBars`): Progress against time, By status and, from 3 rows high, By
 * type. Its issues are an Issue list's and Team in flight's to show. A milestone picked by hand
 * outlines it in the accent, and "Back to next" shows from 3 columns. At 1 column the dropdown
 * takes the header in place of the title and cuts its words, and the bars shorten theirs
 * (`milestoneLayout`'s `narrow`). When its bars are taller than its room they scroll, and the
 * wheel over them stays in it.
 * @param {object} widget The widget, `type: "milestone"`.
 * @param {object} [options] `{ w, h, wide, editing, result, missing, ctx }`.
 * @returns {object} The widget.
 */
export function milestone(widget, options) {
  const opts = filled(widget, options);
  const early = stateFrame(widget, opts);
  if (early) return early;
  const { t, ctx, prefix, editing, now } = opts;
  const context = layoutContext(widget, ctx);
  const pick = milestonePick(widget, context.pick);
  const ws = sourceWorkspace(widget, context) ?? { statuses: [], board: null, repo: null };
  const view = milestoneView(opts.result.data, pick, context.noMilestone);
  const { shown, next } = view;
  const menuRows = [
    {
      key: "next",
      title: "Next",
      sub: next ? `Always the next one · now ${next.title}` : "Always the next one · none due ahead",
    },
    ...(view.list ? milestoneRows(t, { list: view.list, next: next?.title ?? null }) : []),
    {
      key: "none",
      title: "No milestone",
      right: opts.result.data?.noMilestone ? `${opts.result.data.noMilestone.count} open` : null,
    },
  ];
  const label = pick === "" ? "No milestone" : (shown?.title ?? "Next");
  // At 1 column the dropdown takes the header in place of the title, and drops its "· next".
  const narrow = opts.w < 2;
  const tag = pick === null && next && !narrow ? "next" : null;
  const menu =
    !editing && ctx.milestone?.onPick
      ? MilestoneMenu(`${prefix}-ms`, {
          open: Boolean(ctx.milestone.menuOpen?.(widget)),
          label,
          tag,
          fill: narrow,
          // A narrow card on the right half lines the list up with its right end, so it stays in.
          anchor: narrow && (widget.x ?? 0) >= 2 ? "top_right" : "top_left",
          rows: menuRows,
          picked: pick === null ? "next" : pick === "" ? "none" : `ms:${pick}`,
          tooltip: "Pick the milestone this widget shows",
          onToggle: (cx) => ctx.milestone.onToggleMenu?.(widget, cx),
          onOutside: (cx) => ctx.milestone.onCloseMenu?.(widget, cx),
          onPick: (key, cx) =>
            ctx.milestone.onPick(widget, key === "next" ? null : key === "none" ? "" : key.slice(3), cx),
        })
      : Chip(tag ? `${label} · ${tag}` : label, { color: t.foreground });
  const lead = narrow ? div().flex_1().min_w(0).child(menu) : menu;
  const back =
    pick !== null && !editing && ctx.milestone?.onPick && opts.w >= SPREAD.chips
      ? Button(`${prefix}-ms-back`, {
          label: next ? `Back to next (${next.title})` : "Back to next",
          variant: "text",
          size: "sm",
          onPress: (cx) => ctx.milestone.onPick(widget, null, cx),
        })
      : null;
  const githubUrl = shown?.none ? ws.repo && searchUrl(ws.repo, "is:issue is:open no:milestone") : (shown?.url ?? null);
  const outline = pick !== null ? t.accent : null;
  const extras = [
    GithubMark(
      opts,
      githubUrl,
      shown?.none ? "The open issues without a milestone, on GitHub" : `Open ${shown?.title ?? "it"} on GitHub`,
    ),
  ];
  if (view.state !== "shown") {
    const error = context.noMilestone?.error;
    const words = {
      "none-loading": error ? `GitHub: ${error}` : "Loading the issues without a milestone…",
      "no-next": "No open milestone with a due date ahead.",
      "no-milestones": "No open milestones.",
    }[view.state];
    return Frame(widget, opts, {
      lead: [lead, back],
      titled: !narrow,
      extras,
      outline,
      body: Note(words, error ? t.blocked : undefined),
    });
  }
  const layout = milestoneLayout(shown, opts.h, ws.statuses ?? [], opts.w);
  const scrolls = layout.height > bodyHeight(opts.h);
  return Frame(widget, opts, {
    lead: [lead, back],
    titled: !narrow,
    extras,
    outline,
    body: keepWheel(v_flex().size_full().min_h(0), scrolls, editing).child(
      v_flex()
        .id(`${prefix}-bars`)
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .child(MilestoneBars(t, shown, layout, { id: prefix, now })),
    ),
  });
}

/**
 * Where a PR on Today stands, as of the last refresh: Merged or Closed, else its review decision.
 * In a narrow column, once the title has no room left, the chip's words are cut with "…" rather
 * than run into the next column ("Changes requested" is long).
 * @param {object} t The theme.
 * @param {object} item The focus item.
 * @returns {object | null} The chip, or null for an issue, a todo, or a PR not yet read.
 */
function prStanding(t, item) {
  if (item.kind !== "pr") return null;
  const standing = PR_STANDINGS[item.state === "OPEN" ? item.review : (item.state ?? item.review)];
  if (!standing) return null;
  return Chip(standing.text, { color: t[standing.color] ?? t.muted })
    .flex_shrink(1)
    .min_w(0)
    .truncate();
}

/**
 * One item of Today, as Basecamp's dock draws it, as a ui.js Row: its box (checked when done; a
 * click checks it when main.js gives `today.toggle`), its title (struck through and dim when
 * done), its number, a PR's standing and how many days ago it was added; then an issue's or PR's
 * lit pin (unpins) and Claude button.
 * @param {object} opts The widget's filled options.
 * @param {object} item The focus item.
 * @returns {object} The row.
 */
export function TodayRow(opts, item) {
  const { t, ctx, prefix, editing } = opts;
  const id = `${prefix}-td-${String(item.id).replace(/[^\w-]/g, "_")}`;
  const toggle = !editing && ctx.today?.toggle ? (cx) => ctx.today.toggle(item, cx) : null;
  const days = daysSinceAdded(item);
  const box = h_flex()
    .id(`${id}-box`)
    .flex_none()
    .size(14)
    .items_center()
    .justify_center()
    .rounded(4)
    .border_1()
    .border_color(item.done ? t.accent : t.input)
    .bg(item.done ? t.accent : t.background)
    .when(Boolean(toggle), (el) =>
      el
        .cursor_pointer()
        .tooltip(item.done ? "Done: click to open it again" : "Mark done")
        .on_click((_event, cx) => {
          cx.stop_propagation();
          toggle(cx);
        }),
    )
    .when(Boolean(item.done), (el) => el.child(div().text_size(10).text_color(t.background).child("✓")));
  const words = (item.kind === "todo" ? item.text : item.title) ?? "";
  return Row(id, {
    lead: [box],
    title: item.done ? div().min_w(0).truncate().line_through().child(words) : words,
    dim: Boolean(item.done),
    url: editing ? null : (item.url ?? null),
    chips: [
      item.number != null
        ? div()
            .flex_none()
            .text_size(TYPE.small)
            .text_color(t.dim)
            .child(`${shortRepo(item.repo)}#${item.number}`)
        : null,
      prStanding(t, item),
      days > 0 ? div().flex_none().text_size(TYPE.small).text_color(t.dim).child(`${days}d`) : null,
    ],
    buttons: item.kind === "todo" ? [] : rowButtons(opts, item, true),
  });
}

/**
 * Today (optional, once per layout): your pins and todos from focus.json, the same list as
 * Basecamp's dock, under Todos, PRs and Issues. Under 4 columns the sections stack; at 4 they
 * stand side by side. It reads main.js's live list when given (`ctx.today.items`), else the
 * source's. Adding a todo stays in the dock.
 * @param {object} widget The widget, `type: "today"`.
 * @param {object} [options] `{ w, h, wide, editing, result, missing, ctx }`.
 * @returns {object} The widget.
 */
export function today(widget, options) {
  const opts = filled(widget, options);
  const live = opts.ctx.today?.items?.();
  const early = live ? null : stateFrame(widget, opts);
  if (early) return early;
  const { t, ctx } = opts;
  const result = live ? { data: { items: live } } : opts.result;
  const items = result.data?.items ?? [];
  const sections = todaySections(items, showOf(widget));
  const layout = listLayout(widget, result, opts.w, opts.h, layoutContext(widget, ctx));
  const open = items.filter((item) => !item.done).length;
  const draw = (line, column) => {
    if (line.kind === "band") return ErrorLine(opts);
    const section = layout.columns.length > 1 ? sections[column] : sections[line.group];
    if (line.kind === "heading") {
      return Heading(t, { title: section.title, status: null, items: section.items.filter((item) => !item.done) });
    }
    return TodayRow(opts, line.item);
  };
  return Frame(widget, opts, {
    extras: [Chip(`${open} open`, { color: t.muted })],
    body: ListBody(opts, layout, draw, {
      empty: "Nothing for today yet. Pin an issue or PR, or add a todo in Basecamp's dock.",
    }),
  });
}

/**
 * A default branch's checks, as a dot (under 4 columns) or words (in the table).
 * @param {object} t The theme.
 * @param {{ checks: string | null, branch: string | null }} repo The repository row.
 * @returns {{ words: string, color: string }}
 */
function branchLook(t, repo) {
  if (repo.checks === "FAILURE" || repo.checks === "ERROR") return { words: "✗ failing", color: t.blocked };
  if (repo.checks === "PENDING" || repo.checks === "EXPECTED") return { words: "● running", color: t.working };
  if (repo.checks === "SUCCESS") return { words: "✓ passing", color: t.done };
  return { words: "no checks", color: t.dim };
}

/** The Repository list's table columns at 4 columns: their Show key, heading and width. */
const REPO_COLUMNS = [
  { key: "issues", title: "Issues", w: 52 },
  { key: "prs", title: "PRs", w: 44 },
  { key: "checks", title: "Default branch", w: 104 },
  { key: "pushed", title: "Pushed", w: 64 },
  { key: "local", title: "Local", w: 44 },
];

/**
 * One cell of the Repository list's table.
 * @param {number} width Its width.
 * @param {string | object} content Its words or element.
 * @param {string} color Its words' color.
 * @returns {object} The cell.
 */
const Cell = (width, content, color) =>
  div().flex_none().w(width).truncate().text_size(TYPE.small).text_color(color).child(content);

/**
 * A Repository list (Repos): one row per repository in scope, most recently pushed first. Under
 * 4 columns its name, open issues and PRs and a checks dot; at 4 a table with the default
 * branch's checks, the last push and whether you have a local clone. "With open work" sits in
 * its header when main.js gives the switch.
 * @param {object} widget The widget, `type: "repoList"`.
 * @param {object} [options] `{ w, h, wide, editing, result, missing, ctx }`.
 * @returns {object} The widget.
 */
export function repoList(widget, options) {
  const opts = filled(widget, options);
  const early = stateFrame(widget, opts);
  if (early) return early;
  const { t, ctx, prefix, editing, now } = opts;
  const data = opts.result.data ?? {};
  const show = showOf(widget);
  const context = layoutContext(widget, ctx);
  const activeOnly = context.activeOnly ?? show.activeOnly;
  const rows = repoRows(data, activeOnly);
  const layout = listLayout(widget, opts.result, opts.w, opts.h, context);
  const table = opts.w >= SPREAD.columns;
  const columns = REPO_COLUMNS.filter((column) => (show.columns ?? []).includes(column.key));
  const folders = ctx.config?.account?.folders ?? {};
  const draw = (line) => {
    if (line.kind === "band") return ErrorLine(opts);
    if (line.kind === "heading") {
      return lined(h_flex(), LINE.heading)
        .flex_none()
        .px(6)
        .gap(8)
        .items_center()
        .child(div().flex_1().min_w(0).text_size(TYPE.small).text_color(t.dim).child("Repository"))
        .children(columns.map((column) => Cell(column.w, column.title, t.dim)));
    }
    const repo = line.item;
    const look = branchLook(t, repo);
    const idle = !repo.issues && !repo.prs;
    const url = editing ? null : repo.url;
    const id = `${prefix}-repo-${repo.repo}`;
    if (!table) {
      const counts = [
        repo.issues ? String(repo.issues) : null,
        repo.prs ? `${repo.prs} PR${repo.prs === 1 ? "" : "s"}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      return Row(id, {
        title: shortRepo(repo.repo),
        dim: idle,
        url,
        tooltip: repo.repo,
        chips: [
          counts ? div().flex_none().text_size(TYPE.small).text_color(t.muted).child(counts) : null,
          div().flex_none().size(8).rounded(4).bg(look.color),
        ],
      });
    }
    const cells = {
      issues: () => Cell(52, String(repo.issues ?? 0), repo.issues ? t.foreground : t.dim),
      prs: () => Cell(44, String(repo.prs ?? 0), repo.prs ? t.accent : t.dim),
      checks: () => Cell(104, repo.branch ? `${repo.branch} ${look.words}` : look.words, look.color),
      pushed: () => Cell(64, repo.pushedAt ? `${ago(now - repo.pushedAt)} ago` : "–", t.dim),
      local: () => Cell(44, folders[repo.repo] ? "✓" : "–", folders[repo.repo] ? t.done : t.dim),
    };
    return Row(id, {
      title: repo.repo,
      dim: idle,
      url,
      chips: columns.map((column) => cells[column.key]()),
    });
  };
  const toggle =
    !editing && ctx.repos?.onToggleActive
      ? Toggle(
          `${prefix}-active`,
          "With open work",
          Boolean(activeOnly),
          (cx) => ctx.repos.onToggleActive(widget, cx),
          "Show only repositories with open issues or PRs",
        )
      : null;
  return Frame(widget, opts, {
    extras: [Chip(String(rows.length), { color: t.muted }), toggle],
    body: ListBody(opts, layout, draw, {
      empty: activeOnly ? "No open issues or PRs in scope." : "No repositories in scope.",
    }),
  });
}

/** Each type's render function, all called `(widget, { w, h, wide, editing, result, missing, ctx })`. */
export const RENDERERS = { prList, issueList, count, statistics, action, milestone, today, repoList };

/**
 * Draws a widget at a size: its type's render function, or a note for a type this version
 * doesn't know.
 * @param {object} widget The widget: `{ id, type, preset?, name?, source?, show?, w, h }`.
 * @param {{ w?: number, h?: number, wide?: boolean, editing?: boolean,
 *   result?: { data?: any, error?: string }, missing?: { missing: string, message: string } | null,
 *   ctx?: WidgetContext }} [options] `w`: the span to draw at (widget-layout.js `spanOf`, from its
 *   width on screen; the grid passes it, during a resize at the size being dragged to), `h` its
 *   rows (the widget's own by default); `wide`: the tab is wide (all 12 grid columns); `editing`: edit mode, the widget inert; `result`: its source's `{ data }` or
 *   `{ error }` (both, when a refresh failed over earlier data), undefined while loading;
 *   `missing`: resolveSource's `{ missing, message }` when it can't be fetched; `ctx`: what
 *   main.js gives (see WidgetContext).
 * @returns {object} The widget's element, `cellHeight(h)` high and as wide as its cell.
 */
export function renderWidget(widget, options = {}) {
  const render = RENDERERS[widget?.type];
  if (render) return render(widget, options);
  const opts = filled(widget ?? {}, options);
  return Frame(widget ?? {}, opts, { body: Note(`Alp can't draw a "${widget?.type}" widget yet.`) });
}
