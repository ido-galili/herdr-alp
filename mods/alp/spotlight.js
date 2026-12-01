// The Milestone widget's parts (widgets.js draws the widget): its due words, its bars (Progress,
// with today's tick and the due date; By status; and from 3 rows By type), and the milestone
// dropdown ("Next", which moves on by itself, or one picked by hand).

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import { Bar, Chip, Dropdown, TYPE, daysUntil, formatDate, lined, statusColor, typeColor, warningColor } from "./ui.js";
import { MILESTONE } from "./widget-layout.js";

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
 * A milestone's due date in few words, for a narrow card: "5d left", "Overdue", "No due date",
 * in `dueWords`' color.
 * @param {object} t The theme.
 * @param {{ due: number | null, overdue: boolean }} milestone The milestone.
 * @returns {{ text: string, color: string }}
 */
export function dueShort(t, milestone) {
  const full = dueWords(t, milestone);
  if (milestone.due == null) return full;
  if (milestone.overdue) return { text: "Overdue", color: full.color };
  return { text: `${daysUntil(milestone.due)}d left`, color: full.color };
}

/**
 * The milestone dropdown: a ui.js `Dropdown` with a small (24 px) trigger naming the shown choice
 * ("v2.4 · next ▾"), its list 4 px under it. A row is `{ key, title, tag, sub, subColor, right }`
 * (a MenuItem: the title with its dim tag, `sub` as its note in `subColor`, `right` as its hint),
 * or `{ heading }` for a MenuHeading between groups. Picking a row calls `onPick(key, cx)`.
 * @param {string} id A unique element id.
 * @param {{ open: boolean, label: string, tag?: string | null, rows: object[], picked: string,
 *   onToggle(cx: object): void, onOutside(cx: object): void, onPick(key: string, cx: object): void,
 *   tooltip?: string, anchor?: string }} options `picked` is the key of the row shown as chosen;
 *   `onToggle` opens it, `onOutside` closes it (a press outside, Escape, a pick); `anchor` is the
 *   trigger's corner the list lines up with: "top_left" (default) or "top_right" for a trigger at
 *   a card's right end; `fill`: the trigger takes its row's width and cuts its words with "…" (a
 *   narrow card, which puts it in a box that shrinks).
 * @returns {object} The dropdown.
 */
export function MilestoneMenu(
  id,
  { open, label, tag, rows, picked, onToggle, onOutside, onPick, tooltip, anchor = "top_left", fill = false },
) {
  const t = theme();
  /**
   * A row's words: the title, with its dim tag after it ("next").
   * @param {string} title The title.
   * @param {string | null | undefined} rowTag The tag.
   * @returns {string | object}
   */
  const titled = (title, rowTag) =>
    rowTag
      ? h_flex()
          .gap(6)
          .items_baseline()
          .child(div().min_w(0).truncate().child(title))
          .child(div().flex_none().text_size(TYPE.small).text_color(t.dim).child(rowTag))
      : title;
  return Dropdown(id, {
    size: "sm",
    open,
    anchor,
    minWidth: 300,
    fill,
    tooltip: open ? undefined : tooltip,
    label: tag
      ? h_flex()
          .min_w(0)
          .gap(5)
          .child(div().min_w(0).truncate().child(label))
          .child(div().flex_none().text_color(t.dim).child(`· ${tag}`))
      : label,
    value: picked,
    options: rows.map((row) =>
      row.heading
        ? { heading: row.heading }
        : {
            value: row.key,
            label: titled(row.title, row.tag),
            note: row.sub,
            noteColor: row.subColor,
            hint: row.right ?? undefined,
          },
    ),
    onOpenChange: (next, cx) => (next ? onToggle(cx) : onOutside(cx)),
    onPick: (key, cx) => onPick(key, cx),
  });
}

/**
 * Where a milestone stands against its time: the share closed, the share of its time gone (null
 * without a start and a due date), and whether it is behind (less closed than time gone).
 * @param {{ closed?: number, total?: number, start?: number | null, due?: number | null }} shown
 *   The milestone.
 * @param {number} now Milliseconds since the epoch.
 * @returns {{ fraction: number, elapsed: number | null, behind: boolean }}
 */
export function progressOf(shown, now) {
  const total = shown.total ?? 0;
  const closed = shown.closed ?? 0;
  const fraction = total ? closed / total : 0;
  const span = shown.due != null && shown.start != null && shown.due > shown.start ? shown.due - shown.start : null;
  const elapsed = span ? Math.max(0, Math.min(1, (now - shown.start) / span)) : null;
  return { fraction, elapsed, behind: elapsed != null && fraction < elapsed && closed < total };
}

/**
 * A 16 px line of small words: a section's title or the Progress line, its parts left to right.
 * @param {Array<object | null>} parts Its parts.
 * @returns {object} The line.
 */
const BarLine = (parts) =>
  lined(h_flex(), MILESTONE.line)
    .w_full()
    .min_w(0)
    .gap(8)
    .items_center()
    .text_size(TYPE.small)
    .children(parts.filter(Boolean));

/**
 * A stacked bar, one part per status in its color, as wide as its share.
 * @param {object} t The theme.
 * @param {string[]} statuses The statuses, in order.
 * @param {Record<string, number>} byStatus Each status's count.
 * @returns {object} The bar, `MILESTONE.status` high.
 */
function StatusBar(t, statuses, byStatus) {
  const counted = statuses.reduce((sum, status) => sum + byStatus[status], 0);
  return h_flex()
    .w_full()
    .h(MILESTONE.status)
    .rounded(MILESTONE.status / 2)
    .overflow_hidden()
    .children(
      statuses.map((status, index) =>
        div()
          .h_full()
          .w(`${(byStatus[status] / Math.max(1, counted)) * 100}%`)
          // The ends rounded on the parts themselves: a clip doesn't round what it cuts.
          .when(index === 0, (el) => el.rounded_l(MILESTONE.status / 2))
          .when(index === statuses.length - 1, (el) => el.rounded_r(MILESTONE.status / 2))
          .bg(statusColor(t, status)),
      ),
    );
}

/**
 * A Milestone widget's bars, as the Overview's milestone card drew them (widget-layout.js
 * `milestoneLayout` says which and how tall). Progress: closed of total and the due date, then
 * an 8 px bar with today's tick on the time from its start to its due date, orange while behind
 * it (the numbers in its tooltip); "No milestone" says how many open issues have none. By status:
 * a 6 px stacked bar by board status, in the board's order, with a chip per status under 3 rows
 * and the counts in its title line from 3. By type, from 3 rows: a line per issue type, its name,
 * a 6 px bar filled to the share closed in the type's color, and "6 of 10" (for "No milestone",
 * how many are open, the bar their share). Each section has its title from 3 rows. Narrow (1
 * column, `layout.narrow`), Progress says "6 of 10" and the due date in few words (`dueShort`),
 * the whole due date in its tooltip.
 * @param {object} t The theme.
 * @param {object} shown The shown milestone, or "No milestone"'s parts with `none: true`.
 * @param {{ titled: boolean, statuses: string[], types: Array<{ type: string, total: number,
 *   closed: number }> }} layout From widget-layout.js `milestoneLayout`.
 * @param {{ id: string, now?: number }} options `id`: a unique id prefix; `now`: milliseconds
 *   since the epoch.
 * @returns {object} The bars.
 */
export function MilestoneBars(t, shown, layout, { id, now = Date.now() }) {
  const { titled, statuses, types, narrow = false } = layout;
  const title = (words) => (titled ? div().flex_none().text_color(t.dim).child(words) : null);
  const sections = [];
  if (shown.none) {
    const open = shown.openCount ?? 0;
    sections.push(
      BarLine([
        title("No milestone"),
        div()
          .min_w(0)
          .truncate()
          .text_color(t.muted)
          .child(`${open} open issue${open === 1 ? "" : "s"} without ${titled ? "one" : "a milestone"}`),
      ]),
    );
  } else {
    const { fraction, elapsed, behind } = progressOf(shown, now);
    const ahead = shown.start != null && shown.start > now;
    const dueFull = dueWords(t, shown);
    const due = narrow ? dueShort(t, shown) : dueFull;
    const today =
      elapsed == null
        ? null
        : ahead
          ? `starts in ${daysUntil(shown.start)}d`
          : shown.overdue
            ? `${Math.max(1, Math.floor((now - shown.due) / 86400000))}d past the due date`
            : `${Math.round(elapsed * 100)}% of the time gone`;
    const started =
      shown.start != null
        ? `${ahead ? "Starts" : "Started"} ${formatDate(shown.start, { utc: shown.startFrom != null })}`
        : null;
    const tooltip = [
      `${shown.closed} of ${shown.total} closed (${Math.round(fraction * 100)}%)${behind ? ", behind schedule" : ""}`,
      narrow ? dueFull.text : null,
      started,
      today ? `Today, ${formatDate(now)}: ${today} (the tick)` : null,
    ]
      .filter(Boolean)
      .join("\n");
    sections.push(
      v_flex()
        .gap(MILESTONE.lineGap)
        .child(
          BarLine([
            title("Progress"),
            div()
              .flex_none()
              .text_color(t.muted)
              .child(`${shown.closed} of ${shown.total}${titled || narrow ? "" : " closed"}`),
            div().flex_1(),
            div().min_w(0).truncate().text_color(due.color).child(due.text),
          ]),
        )
        .child(
          div()
            .id(`${id}-progress`)
            .tooltip(tooltip)
            .child(Bar(fraction, behind ? warningColor(t) : t.done, elapsed, MILESTONE.progress)),
        ),
    );
  }
  if (statuses.length) {
    const byStatus = shown.byStatus ?? {};
    const bar = StatusBar(t, statuses, byStatus);
    sections.push(
      titled
        ? v_flex()
            .gap(MILESTONE.lineGap)
            .child(
              BarLine([
                title("By status"),
                div().flex_1(),
                div()
                  .min_w(0)
                  .truncate()
                  .text_color(t.muted)
                  .child(statuses.map((status) => `${status} ${byStatus[status]}`).join(" · ")),
              ]),
            )
            .child(bar)
        : v_flex()
            .gap(MILESTONE.chipsGap)
            .child(bar)
            .child(
              h_flex()
                .flex_wrap()
                .gap(6)
                .children(
                  statuses.map((status) => Chip(`${status} ${byStatus[status]}`, { color: statusColor(t, status) })),
                ),
            ),
    );
  }
  if (types.length) {
    const open = shown.none ? Math.max(1, shown.openCount ?? 0) : null;
    sections.push(
      v_flex()
        .gap(MILESTONE.typeGap)
        .child(BarLine([title("By type")]))
        .children(
          types.map((each) => {
            const share = shown.none ? each.total / open : each.total ? each.closed / each.total : 0;
            return lined(h_flex(), MILESTONE.type)
              .w_full()
              .min_w(0)
              .gap(10)
              .items_center()
              .text_size(TYPE.small)
              .child(div().flex_none().w(64).min_w(0).truncate().text_color(t.foreground).child(each.type))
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
                      .w(`${Math.max(0, Math.min(1, share)) * 100}%`)
                      .bg(typeColor(t, each.type)),
                  ),
              )
              .child(
                div()
                  .flex_none()
                  .w(56)
                  .text_right()
                  .text_color(t.muted)
                  .child(shown.none ? `${each.total} open` : `${each.closed} of ${each.total}`),
              );
          }),
        ),
    );
  }
  return v_flex()
    .w_full()
    .gap(titled ? MILESTONE.titledGap : MILESTONE.sectionGap)
    .children(sections);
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
