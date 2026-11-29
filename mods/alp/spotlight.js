// The Milestone widget's parts (widgets.js draws the widget): its due words, how it is going (a
// Progress bar with today's tick and the due date, and a By status bar), and the milestone
// dropdown ("Next", which moves on by itself, or one picked by hand).

import { div } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { theme } from "herdr";
import { Bar, Chip, TYPE, daysUntil, formatDate, statusColor, warningColor } from "./ui.js";

const WEEK_DAYS = 7;

/**
 * A milestone's due date in words: "Due Wed 2 Dec · 5d left", "Overdue · was due Wed 18 Nov",
 * "No due date", and its color.
 * @param {object} t The theme.
 * @param {{ due: number | null, overdue: boolean }} milestone The milestone.
 * @returns {{ text: string, color: string }}
 */
export function dueWords(t, milestone) {
  if (milestone.due == null) return { text: "No due date", color: t.dim };
  const due = formatDate(milestone.due, { utc: true });
  if (milestone.overdue) return { text: `Overdue · was due ${due}`, color: t.blocked };
  const left = daysUntil(milestone.due);
  return { text: `Due ${due} · ${left}d left`, color: left < WEEK_DAYS ? warningColor(t) : t.muted };
}

/**
 * The milestone dropdown: a button naming the shown choice ("v2.4 · next ▾"), and while open a
 * list under it. A row is `{ key, title, tag, sub, subColor, right }`, or `{ heading }` for a
 * dim line between groups. Picking a row calls `onPick(key, cx)`.
 * @param {string} id A unique element id.
 * @param {{ open: boolean, label: string, tag?: string | null, rows: object[], picked: string,
 *   onToggle(cx: object): void, onOutside(cx: object): void, onPick(key: string, cx: object): void,
 *   tooltip?: string, anchor?: string }} options `picked` is the key of the row shown as chosen;
 *   `anchor` is the button's corner the list hangs from: "top_left" (default) or "top_right"
 *   for a button at a card's right end.
 * @returns {object} The button, with its list while open.
 */
export function MilestoneMenu(
  id,
  { open, label, tag, rows, picked, onToggle, onOutside, onPick, tooltip, anchor = "top_left" },
) {
  const t = theme();
  const trigger = h_flex()
    .id(`${id}-button`)
    .flex_none()
    .h(24)
    .px(8)
    .gap(6)
    .items_center()
    .rounded(6)
    .border_1()
    .border_color(open ? t.accent : t.border)
    .bg(t.background)
    .cursor_pointer()
    .hover((style) => style.border_color(t.input))
    .on_click((_event, cx) => {
      cx.stop_propagation();
      onToggle(cx);
    })
    .when(Boolean(tooltip) && !open, (el) => el.tooltip(tooltip))
    .text_size(TYPE.body)
    .text_color(t.foreground)
    .child(div().font_medium().child(label))
    .when(Boolean(tag), (el) => el.child(div().text_size(TYPE.small).text_color(t.dim).child(`· ${tag}`)))
    .child(div().text_size(TYPE.small).text_color(t.dim).child("▾"));
  if (!open) return trigger;
  const list = v_flex()
    .id(`${id}-list`)
    .mt(28)
    .w(300)
    .p(4)
    .gap(1)
    .rounded(8)
    .border_1()
    .border_color(t.border)
    .bg(t.background)
    .shadow_lg()
    .on_mouse_down_out((_event, cx) => onOutside(cx))
    .children(
      rows.map((row, index) =>
        row.heading
          ? div()
              .px(8)
              .pt(index ? 6 : 2)
              .pb(2)
              .text_size(TYPE.small)
              .font_medium()
              .text_color(t.dim)
              .child(row.heading)
          : h_flex()
              .id(`${id}-row-${index}`)
              .px(8)
              .py(4)
              .gap(8)
              .items_center()
              .rounded(5)
              .cursor_pointer()
              .hover((style) => style.bg(t.hover))
              .when(row.key === picked, (el) => el.bg(t.selected))
              .on_click((_event, cx) => onPick(row.key, cx))
              .child(
                v_flex()
                  .flex_1()
                  .min_w(0)
                  .child(
                    h_flex()
                      .gap(6)
                      .items_baseline()
                      .text_size(TYPE.body)
                      .text_color(row.key === picked ? t.accent : t.foreground)
                      .child(div().font_medium().child(row.title))
                      .when(Boolean(row.tag), (el) =>
                        el.child(div().text_size(TYPE.small).text_color(t.dim).child(row.tag)),
                      ),
                  )
                  .when(Boolean(row.sub), (el) =>
                    el.child(
                      div()
                        .truncate()
                        .text_size(TYPE.small)
                        .text_color(row.subColor ?? t.dim)
                        .child(row.sub),
                    ),
                  ),
              )
              .when(Boolean(row.right), (el) =>
                el.child(div().flex_none().text_size(TYPE.small).text_color(t.dim).child(row.right)),
              ),
      ),
    );
  return Popup.new(`${id}-popup`, trigger).anchor(anchor).content(list);
}

/**
 * A color's red, green and blue, from "#rgb", "#rrggbb" or "#rrggbbaa".
 * @param {string} color The color.
 * @returns {number[] | null} The three channels, 0–255, or null for a color it can't read.
 */
function channels(color) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color ?? "")?.[1];
  if (!hex) return null;
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex.slice(0, 6);
  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16));
}

/**
 * The Progress bar's fill for a share closed: the theme's warning orange at none, blending to
 * its green as more close, and the plain green at all of them. A theme color it can't read
 * gives orange until all are closed.
 * @param {object} t The theme.
 * @param {number} fraction The share of issues closed, 0 to 1.
 * @returns {string} The color.
 */
export function progressColor(t, fraction) {
  if (fraction >= 1) return t.done;
  const from = channels(warningColor(t));
  const to = channels(t.done);
  if (!from || !to) return warningColor(t);
  const share = Math.max(0, fraction);
  const mixed = from.map((value, index) => Math.round(value + (to[index] - value) * share));
  return `#${mixed.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The progress band: two bars, each with a small title over its left end. "Progress": the share
 * of issues closed (its color from orange at none to green at all) with today's tick on the time from the start to
 * the due date, and the due date with the days left over its right end. "By status": the open and
 * closed issues by board status, with a chip per status under it. The numbers behind the first
 * bar are in its tooltip. "No milestone" has no due date or total: only its issues by status.
 * @param {object} t The theme.
 * @param {object} config The workspace's config.
 * @param {object} shown The shown milestone, or "No milestone"'s parts with `none: true`.
 * @returns {object}
 */
export function ProgressBand(t, config, shown) {
  const now = Date.now();
  const fraction = shown.total ? shown.closed / shown.total : 0;
  const span = shown.due != null && shown.start != null && shown.due > shown.start ? shown.due - shown.start : null;
  const elapsed = span ? Math.max(0, Math.min(1, (now - shown.start) / span)) : null;
  const behind = elapsed != null && fraction < elapsed && shown.closed < shown.total;
  // A milestone whose time starts later (after the one before it is due).
  const ahead = shown.start != null && shown.start > now;
  const color = progressColor(t, fraction);
  const due = shown.none ? null : dueWords(t, shown);
  const order = [
    ...config.statuses,
    ...Object.keys(shown.byStatus).filter((status) => !config.statuses.includes(status)),
  ];
  const present = order.filter((status) => shown.byStatus[status]);
  const counted = present.reduce((sum, status) => sum + shown.byStatus[status], 0);
  const showBar = !shown.none && shown.total > 0 && shown.due != null;
  const started =
    shown.start != null
      ? `${ahead ? "Starts" : "Started"} ${formatDate(shown.start, { utc: shown.startFrom != null })}`
      : null;
  const today =
    elapsed == null
      ? null
      : ahead
        ? `starts in ${daysUntil(shown.start)}d`
        : shown.overdue
          ? `${Math.max(1, Math.floor((now - shown.due) / 86400000))}d past the due date`
          : `${Math.round(elapsed * 100)}% of the time gone`;
  const tooltip = [
    `${shown.closed} of ${shown.total} closed (${Math.round(fraction * 100)}%)${behind ? ", behind schedule" : ""}`,
    started,
    today ? `Today, ${formatDate(now)}: ${today} (the tick)` : null,
  ]
    .filter(Boolean)
    .join("\n");
  /** A bar's title row: its title on the left and, when given, words on the right. */
  const titleRow = (title, right) =>
    h_flex()
      .gap(8)
      .items_center()
      .text_size(TYPE.small)
      .child(div().flex_none().text_color(t.dim).child(title))
      .child(div().flex_1())
      .when(Boolean(right), (el) => el.child(div().min_w(0).truncate().text_color(right.color).child(right.text)));
  return v_flex()
    .gap(10)
    .when(showBar, (el) =>
      el.child(
        v_flex()
          .gap(4)
          .child(titleRow("Progress", due))
          .child(
            div()
              .id("ms-time-bar")
              .tooltip(tooltip)
              .child(Bar(fraction, color, elapsed)),
          ),
      ),
    )
    .when(!showBar && Boolean(due), (el) => el.child(titleRow("", due)))
    .when(counted > 0, (el) =>
      el.child(
        v_flex()
          .gap(4)
          .child(titleRow("By status", null))
          .child(
            h_flex()
              .w_full()
              .h(6)
              .rounded(3)
              .overflow_hidden()
              .children(
                present.map((status) =>
                  div()
                    .h_full()
                    .w(`${(shown.byStatus[status] / counted) * 100}%`)
                    .bg(statusColor(t, status)),
                ),
              ),
          )
          .child(
            h_flex()
              .pt(2)
              .flex_wrap()
              .gap(6)
              .children(
                present.map((status) => Chip(`${status} ${shown.byStatus[status]}`, { color: statusColor(t, status) })),
              ),
          ),
      ),
    );
}

/**
 * The dropdown's rows for a workspace's open milestones, by due date (overdue ones in red),
 * each with how many issues are open.
 * @param {object} t The theme.
 * @param {{ list: object[], next: string | null }} data The workspace's milestones.
 * @param {(milestone: object) => string} [right] The words on a row's right; its open issues by default.
 * @returns {object[]} The rows.
 */
export function milestoneRows(t, data, right = (milestone) => `${milestone.openCount} open`) {
  return [
    ...(data.list.length ? [{ heading: "Open milestones, by due date" }] : []),
    ...data.list.map((milestone) => {
      const due = dueWords(t, milestone);
      return {
        key: `ms:${milestone.title}`,
        title: milestone.title,
        tag: milestone.title === data.next ? "next" : null,
        sub: due.text,
        subColor: milestone.overdue ? t.blocked : t.dim,
        right: right(milestone),
      };
    }),
  ];
}
