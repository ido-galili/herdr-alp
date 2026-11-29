// The pieces every Alp tab widget draws with, in Alp's look: the tokens (the type scale, the
// controls' heights, the carets, the colour sums that keep chip text readable) and one of each
// primitive: Button, Chip, Segmented, Pill, Dropdown (with its Menu), Row and Card. Also the
// pane header's chips, the alp-usage-limits bar with its time tick, and the agents list's
// status colors. Mods name theme colours (`t.accent`), never a hex.

import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { exec, notify, run, settings, spaces, theme } from "herdr";
import { FRAME, LINE } from "./widget-layout.js";

const DAY = 86400000;
const SESSION_STATUS_LABELS = { working: "working", blocked: "needs you", done: "done", idle: "idle" };

// ─── Tokens ──────────────────────────────────────────────────────────────────────────────────

/**
 * The type scale, in px at zoom 1: every word Alp draws is one of these sizes.
 * - `title` 18: the page's title ("Alp", "Alp settings").
 * - `heading` 14: a page's or a pane's heading (Settings' page titles, the edit pane's title).
 * - `subheading` 13: a heading inside a pane or a dialog.
 * - `cardTitle` 12.5: a card's and a widget's title, a view tab, Back.
 * - `body` 12: rows, menus, fields, buttons (md).
 * - `small` 11.5, the floor: chips, notes, hints, labels, buttons (sm), section labels in upper
 *   case, the size badge, the NEW tag.
 * - `figure` 30: a figure, not words: a Count card's number.
 * Nothing smaller for words. A single glyph that isn't a word (×, ▾, ✓, ◢) may be smaller.
 * gpui-kit has no letter-spacing, so an upper-case label is 11.5 semibold dim and nothing more.
 * A line of text is about 1.6 times its size tall: a box of a fixed height that holds words sets
 * its line as tall as itself (`lined`), so nothing in it is cut.
 */
export const TYPE = Object.freeze({
  figure: 30,
  title: 18,
  heading: 14,
  subheading: 13,
  cardTitle: 12.5,
  body: 12,
  small: 11.5,
});

/** The smallest size for words, in px. */
export const TYPE_FLOOR = 11.5;

/** The type scale's sizes, largest first. */
export const TYPE_SCALE = Object.freeze([30, 18, 14, 13, 12.5, 12, 11.5]);

/**
 * A size on the type scale: the step nearest to `px` (the larger on a tie), never under the
 * floor. For moving an old literal onto the scale: 11 → 11.5, 13.5 → 14, 15 → 14.
 * @param {number} px A text size, in px.
 * @returns {number} A size from `TYPE_SCALE`.
 */
export function typeSize(px) {
  const value = Number(px);
  if (!(value > TYPE_FLOOR)) return TYPE_FLOOR;
  let best = TYPE_SCALE[0];
  for (const step of TYPE_SCALE) {
    const nearer = Math.abs(step - value) - Math.abs(best - value);
    if (nearer < 0 || (nearer === 0 && step > best)) best = step;
  }
  return best;
}

/**
 * A text box of a fixed height, its line as tall as the box: Herdr's line is about 1.6 times the
 * words' size, so in a box shorter than that (11.5 px words in a 14 px box) the tails of g, p, y
 * and j are cut. Every box that has a fixed height and holds words goes through this, so the
 * words sit whole in the middle of it. Small words get a box 16 px high or more.
 * @param {object} el The element, such as `div()` or `h_flex()`.
 * @param {number} px The box's height, in px.
 * @returns {object} The element, `px` high with a `px` line.
 */
export const lined = (el, px) => el.h(px).line_height(`${px}px`);

/**
 * A Card's and a widget frame's padding and the gap under their title row, in px: the same
 * numbers as widget-layout.js `FRAME` (which the grid's sums read), so the two frames match.
 */
export const CARD = Object.freeze({ pad: FRAME.pad, gap: FRAME.headerGap, radius: 10 });

/**
 * The controls' heights, in px: a chip 20; a small button and a pill 24; a button (md) and a
 * segmented control 26; a field, a dropdown's trigger and a list row 28.
 */
export const CONTROL = Object.freeze({ chip: 20, sm: 24, pill: 24, md: 26, segmented: 26, field: 28, row: LINE.row });

/**
 * The carets, one per meaning: `menu` (▾) on anything that opens a menu or a dropdown, and on
 * "▾ N more"; `closed` (▸) and `open` (▾) on a section that folds; `asc` (↑) and `desc` (↓) on a
 * sorted column. Nothing else: no ▼/▲, no ⌄.
 */
export const CARET = Object.freeze({ menu: "▾", closed: "▸", open: "▾", asc: "↑", desc: "↓" });

/** A list row's parts, in px: the number's width, and the gap between the parts (`Row`). */
export const LIST_ROW = Object.freeze({ number: 40, gap: 8 });

/**
 * A size measured in window pixels (`on_size_change`, an event's position), in the unzoomed
 * pixels elements are written in and breakpoints are given in. Every width Alp compares with a
 * breakpoint (`WIDE_PX`, the header's) goes through this first, so they all agree at any zoom.
 * @param {number} px Window pixels.
 * @param {number | string} [zoom] The app's zoom: Herdr's `settings().zoom` when left out; a
 *   missing or zero zoom counts as 1.
 * @returns {number} Unzoomed pixels.
 */
export const unzoomed = (px, zoom = settings()?.zoom) => px / (Number(zoom) || 1);

/** The Claude button's tooltip for a filled prompt. */
export const claudeTooltip = (prompt) =>
  `Open a Claude tab running ${prompt}. Middle-click opens it in the background.`;

/**
 * The tooltip of a Claude button whose prompt is not set.
 * @param {string} kind "pr" or "issue".
 * @returns {string}
 */
export const noPromptTooltip = (kind) =>
  `No Claude prompt for ${kind === "pr" ? "PRs" : "issues"} yet. Click to set it in Settings, under Agents › Claude.`;

/** Opens a URL in the default browser. */
export const openUrl = (url) => exec("open", [url]).catch((error) => console.log(`alp: open failed: ${error}`));

/**
 * A GitHub item's key, unique across repositories: "owner/name#12".
 * @param {{ repo?: string | null, number: number }} item An issue or PR.
 * @returns {string}
 */
export const itemKey = (item) => `${item.repo ?? ""}#${item.number}`;

/**
 * A repository's name without its owner.
 * @param {string | null | undefined} repo `owner/name`.
 * @returns {string}
 */
export const shortRepo = (repo) => repo?.split("/")[1] ?? "";

/**
 * A Claude prompt for an item: `{number}` and `{repo}` filled in.
 * @param {string} template The prompt from the settings.
 * @param {{ repo?: string | null, number: number }} item The issue or PR.
 * @returns {string}
 */
export const fillPrompt = (template, item) =>
  template
    .split("{number}")
    .join(String(item.number))
    .split("{repo}")
    .join(item.repo ?? "");

/**
 * A duration as its largest unit: "2y", "4mo", "3d", "5h", "12m".
 * @param {number} ms The duration in milliseconds.
 * @returns {string}
 */
export function ago(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  const days = Math.floor(minutes / 1440);
  if (days >= 365) return `${Math.floor(days / 365)}y`;
  if (days >= 60) return `${Math.floor(days / 30)}mo`;
  if (minutes >= 1440) return `${days}d`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h`;
  return `${minutes}m`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * A date as "Sun 22 Nov". The runtime has no locale data, so the names are spelled out here.
 * `utc` reads the date in UTC, for GitHub's midnight-UTC due dates.
 */
export function formatDate(time, { utc = false } = {}) {
  const date = new Date(time);
  const [weekday, day, month] = utc
    ? [date.getUTCDay(), date.getUTCDate(), date.getUTCMonth()]
    : [date.getDay(), date.getDate(), date.getMonth()];
  return `${WEEKDAYS[weekday]} ${day} ${MONTHS[month]}`;
}

/** A time of day in local time, as "06:05". */
export function formatTime(time) {
  const date = new Date(time);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** Whole days from now until `time`, never below zero. */
export const daysUntil = (time) => Math.max(0, Math.ceil((time - Date.now()) / DAY));

/**
 * The warning color: orange, for cautions that are not errors (stale data, unsaved edits,
 * "Unassigned"). Yellow stays for working and red for "act now".
 * @param {object} t The theme.
 * @returns {string} The theme's `warning`, or orange when the theme has none.
 */
export function warningColor(t) {
  return t.warning ?? "#ffb86c";
}

/** The theme color for a board status, matching the agents list: working, review, done. */
export function statusColor(t, status) {
  if (!status) return t.dim;
  if (/done|closed/i.test(status)) return t.done;
  if (/review/i.test(status)) return t.accent;
  if (/qa|test/i.test(status)) return t.ansi5 ?? t.accent;
  if (/develop|progress/i.test(status)) return t.working;
  if (/design/i.test(status)) return t.ansi4 ?? t.working;
  if (/hold|block/i.test(status)) return t.blocked;
  return t.muted;
}

/** The theme color for an issue type: defects in `blocked`, feature work in the accent colors. */
export function typeColor(t, type) {
  if (/bug|security/i.test(type ?? "")) return t.blocked;
  if (/epic/i.test(type ?? "")) return t.ansi5 ?? t.accent;
  if (/story|feature/i.test(type ?? "")) return t.accent;
  if (/improvement/i.test(type ?? "")) return t.done;
  return t.muted;
}

// Colour sums, for text that must stay readable on a fill. Pure: node tests run them.

/** The WCAG contrast small text needs, and so the least any word Alp draws gets. */
export const MIN_CONTRAST = 4.5;

/**
 * A hex colour's channels.
 * @param {string} color `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa`.
 * @returns {[number, number, number, number] | null} Red, green and blue (0-255) and alpha
 *   (0-1), or null for anything that isn't a hex colour.
 */
export function parseHex(color) {
  const hex = /^#([0-9a-f]+)$/i.exec(String(color ?? "").trim())?.[1];
  if (!hex || ![3, 4, 6, 8].includes(hex.length)) return null;
  const full = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join("") : hex;
  const [r, g, b, a = 255] = full.match(/../g).map((pair) => parseInt(pair, 16));
  return [r, g, b, a / 255];
}

/**
 * Channels as an opaque `#rrggbb`.
 * @param {number[]} channels Red, green and blue, 0-255.
 * @returns {string}
 */
const toHex = (channels) =>
  `#${channels
    .slice(0, 3)
    .map((value) =>
      Math.round(Math.max(0, Math.min(255, value)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

/**
 * A colour as it shows over a surface: a translucent one (`${t.blocked}26`) blended into it.
 * @param {string} color A hex colour, translucent or not.
 * @param {string} [surface] The opaque colour under it; black when left out.
 * @returns {string | null} An opaque `#rrggbb`, or null when either isn't hex.
 */
export function composite(color, surface = "#000000") {
  const top = parseHex(color);
  const under = parseHex(surface);
  if (!top || !under) return null;
  const alpha = top[3];
  return toHex([0, 1, 2].map((i) => top[i] * alpha + under[i] * (1 - alpha)));
}

/**
 * A colour part of the way to another.
 * @param {string} from A hex colour.
 * @param {string} to A hex colour.
 * @param {number} amount 0 for `from`, 1 for `to`.
 * @returns {string | null} An opaque `#rrggbb`, or null when either isn't hex.
 */
export function mix(from, to, amount) {
  const a = parseHex(from);
  const b = parseHex(to);
  if (!a || !b) return null;
  return toHex([0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * amount));
}

/**
 * A colour's relative luminance, as WCAG 2 defines it.
 * @param {string} color A hex colour (its alpha is ignored).
 * @returns {number} 0 (black) to 1 (white), or NaN when it isn't hex.
 */
export function luminance(color) {
  const channels = parseHex(color);
  if (!channels) return NaN;
  /**
   * A channel in linear light.
   * @param {number} value The channel, 0-255.
   * @returns {number} 0 to 1.
   */
  const linear = (value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(channels[0]) + 0.7152 * linear(channels[1]) + 0.0722 * linear(channels[2]);
}

/**
 * The WCAG contrast ratio of two colours, the lighter's luminance over the darker's.
 * @param {string} a A hex colour.
 * @param {string} b A hex colour.
 * @returns {number} 1 to 21, or NaN when either isn't hex.
 */
export function contrastRatio(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const readableCache = new Map();

/**
 * A text colour that reads on a fill: the colour itself when it already reaches `min`, else the
 * least step of it towards white (on a dark fill) or black (on a light one) that does, in 1%
 * steps. So a theme's colours keep their hue and change only where they would be hard to read.
 * @param {string} color The text's colour.
 * @param {string} fill The fill under it, translucent or not.
 * @param {{ min?: number, surface?: string }} [options] `min`: the contrast to reach (4.5 by
 *   default); `surface`: the opaque colour a translucent fill sits on.
 * @returns {string} The colour to draw the text in: `color` unchanged when it passes, or when
 *   either colour isn't hex.
 */
export function readableOn(color, fill, { min = MIN_CONTRAST, surface } = {}) {
  const key = `${color}|${fill}|${surface}|${min}`;
  if (readableCache.has(key)) return readableCache.get(key);
  const base = composite(fill, surface ?? "#000000");
  let result = color;
  if (base && parseHex(color) && !(contrastRatio(color, base) >= min)) {
    const toward = contrastRatio("#ffffff", base) >= contrastRatio("#000000", base) ? "#ffffff" : "#000000";
    for (let step = 1; step <= 100; step += 1) {
      result = mix(color, toward, step / 100);
      if (contrastRatio(result, base) >= min) break;
    }
  }
  readableCache.set(key, result);
  return result;
}

/**
 * The colour a chip draws its words in: `color`, lifted just enough to reach 4.5:1 on the chip's
 * fill (a translucent fill counts as laid on the theme's `background`). In Alp's theme this
 * changes dim and blocked text alone (`dimOnChip`, `blockedOnChip`); every other colour passes.
 * @param {Record<string, string>} t The theme.
 * @param {string} color The text's colour.
 * @param {string} [fill] The chip's fill: `t.hover` by default.
 * @returns {string}
 */
export const chipText = (t, color, fill) => readableOn(color, fill ?? t.hover, { surface: t.background });

/**
 * Dim words on a chip (a repository, an age): the theme's `dim`, a little lighter where the chip
 * fill needs it. Alp's theme: #8b95c9 (4.07:1 on the fill) becomes #959fce (4.56:1).
 * @param {Record<string, string>} t The theme.
 * @returns {string}
 */
export const dimOnChip = (t) => chipText(t, t.dim);

/**
 * Blocked words on a chip (failing checks, changes requested, a bug): the theme's `blocked`, a
 * little lighter where the chip fill needs it. Alp's theme: #ff5555 (3.75:1 on the fill) becomes
 * #ff7575 (4.52:1); on the Needs you chip's own fill (blocked at 15%), #ff7474.
 * @param {Record<string, string>} t The theme.
 * @param {string} [fill] The chip's fill: `t.hover` by default.
 * @returns {string}
 */
export const blockedOnChip = (t, fill) => chipText(t, t.blocked, fill);

/**
 * Alp's one chip: 20 px high, 6 side padding, radius 5, the `hover` fill, 11.5 px words in muted
 * by default. Its words are lifted to 4.5:1 on the fill when their colour would fall under it
 * (`chipText`). Words in sentence case ("Checks failing", "In review"). The Table's priority and
 * label chips, and Settings' removable ones, are this chip too.
 * @param {string | object} text The chip's label, or an element.
 * @param {{ color?: string, fill?: string, tooltip?: string, id?: string,
 *   onRemove?: (cx: object) => void }} [options] Its words' colour, its fill (a tint such as
 *   `${t.blocked}26` for Needs you), a tooltip (shown only with an id), and `onRemove`, which
 *   adds a × that calls it (needs an id; the ×'s is `${id}-x`).
 * @returns {object} The chip.
 */
export function Chip(text, { color, fill, tooltip, id, onRemove } = {}) {
  const t = theme();
  const under = fill ?? t.hover;
  const chip = lined(h_flex(), CONTROL.chip)
    .flex_none()
    .px(6)
    .items_center()
    .rounded(5)
    .bg(under)
    .text_size(TYPE.small)
    .text_color(chipText(t, color ?? t.muted, under))
    .child(text)
    .when(Boolean(onRemove && id), (el) =>
      el
        .pr(2)
        .gap(2)
        .child(
          h_flex()
            .id(`${id}-x`)
            .flex_none()
            .size(16)
            .items_center()
            .justify_center()
            .rounded(4)
            .text_color(chipText(t, t.dim, under))
            .cursor_pointer()
            .hover((style) => style.bg(t.selected).text_color(t.foreground))
            .tooltip("Remove")
            .on_click((_event, cx) => {
              cx.stop_propagation();
              onRemove(cx);
            })
            .child("×"),
        ),
    );
  return tooltip && id ? chip.id(id).tooltip(tooltip) : chip;
}

/**
 * A status as a small still tile: the status's colour on a tint of it, with a ring (working),
 * "!" (Needs you), a check (done) or a hollow ring (idle). Nothing in it moves, so a working
 * agent costs no redraws. The same tile is drawn by alp-agents, alp-tabs and alp-pane-agent.
 * @param {Record<string, string>} t The theme.
 * @param {string | null} status working, blocked, done or idle.
 * @param {number} [size] The tile's side, in pixels.
 * @returns {object | null} The tile, or null for no status.
 */
export function StatusTile(t, status, size = 16) {
  const glyph = Math.round(size * 0.62);
  const tile = (color, fill) =>
    div().size(size).flex_none().rounded(4).bg(fill).flex().items_center().justify_center().text_color(color);
  if (status === "working")
    return tile(t.working, `${t.working}26`).child(svg("mods/workspace-chrome/spinner.svg").size(glyph));
  if (status === "blocked")
    return tile(t.blocked, `${t.blocked}26`)
      .text_size(Math.round(size * 0.66))
      .font_bold()
      .child("!");
  if (status === "done") return tile(t.done, `${t.done}26`).child(svg("mods/workspace-chrome/check.svg").size(glyph));
  if (status === "idle") {
    const idle = t.idle ?? t.dim;
    return tile(idle, `${idle}33`).child(
      div()
        .size(Math.round(size / 2))
        .rounded_full()
        .border(1.5)
        .border_color(t.muted ?? idle),
    );
  }
  return null;
}

/** The `Needs you` chip, as the pane header shows a blocked agent. */
export const NeedsYou = (text = "Needs you") => {
  const t = theme();
  return Chip(text, { color: t.blocked, fill: `${t.blocked}26` });
};

/** A filled bar with an optional tick, as alp-usage-limits draws it. `fraction` and `tick` are 0..1. */
export function Bar(fraction, color, tick = null, height = 8) {
  const t = theme();
  const percent = (value) => `${Math.max(0, Math.min(1, value)) * 100}%`;
  return div()
    .relative()
    .w_full()
    .h(height)
    .child(
      div()
        .w_full()
        .h(height)
        .rounded(height / 2)
        .bg(t.border)
        .overflow_hidden()
        .child(
          div()
            .h(height)
            .w(percent(fraction))
            .rounded(height / 2)
            .bg(color),
        ),
    )
    .when(tick != null, (el) =>
      el.child(
        div()
          .absolute()
          .top(-2)
          .left(percent(tick))
          .w(2)
          .h(height + 4)
          .rounded(1)
          .bg(t.foreground),
      ),
    );
}

/**
 * A card holding one widget: a title row with optional extras, then the body. It pads 12 with an
 * 8 gap under the title row (`CARD`), as a dashboard widget's frame does.
 * @param {string} id The card's element id.
 * @param {string} title The card's title.
 * @param {object[] | null} extras Chips and buttons on the right of the title row.
 * @param {object} body The card's content.
 * @param {string} [note] A short dim clause after the title that says what the card lists.
 * @returns {object} The card.
 */
export function Card(id, title, extras, body, note) {
  const t = theme();
  return v_flex()
    .id(id)
    .min_w(0)
    .p(CARD.pad)
    .gap(CARD.gap)
    .rounded(CARD.radius)
    .bg(t.background)
    .border_1()
    .border_color(t.border)
    .child(
      h_flex()
        .items_center()
        .gap(8)
        .child(div().flex_none().text_size(12.5).font_semibold().text_color(t.foreground).child(title))
        .when(Boolean(note), (el) => el.child(div().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(note)))
        .child(div().flex_1())
        .children(extras ?? []),
    )
    .child(body);
}

// ─── Button ──────────────────────────────────────────────────────────────────────────────────

/**
 * A size's numbers, in px: the height (an icon button's side), the side padding, the gap between
 * the icon and the words, the words' size, the icon's size before the words and an icon button's
 * glyph, and the radius.
 */
const BUTTON_SIZES = {
  sm: { h: 24, px: 8, gap: 5, text: 11.5, icon: 11, glyph: 13, radius: 7 },
  md: { h: 26, px: 10, gap: 6, text: 12, icon: 12, glyph: 13, radius: 7 },
};

/** The kinds of button. */
const BUTTON_VARIANTS = new Set(["primary", "plain", "quiet", "text", "icon"]);

/**
 * @typedef {object} ButtonProps
 * @property {(cx: object, how: { keyboard: boolean }) => void} onPress Called on a click, Enter or
 *   Space, with the window context and `{ keyboard }`: true for Enter or Space, so a button that
 *   opens a menu can move the keyboard into it. Not called while `disabled`.
 * @property {"primary" | "plain" | "quiet" | "text" | "icon"} [variant] How it looks; "plain" by
 *   default.
 *   - `primary`: accent fill, `accent_foreground` words, semibold. One per bar (Done, Save,
 *     Create view). Disabled: a hover fill with dim words.
 *   - `plain`: a 1 px border frame on background, foreground words, medium. Hover fills.
 *   - `quiet`: no frame, muted words (never the accent); hover fills and turns foreground.
 *   - `text`: no frame, dim words at regular weight, for an action inside a line (Edit, Revert,
 *     Refresh); `color` picks another colour, such as the accent.
 *   - `icon`: a square, `icon` (or `mark`) alone in dim or `color`; always give it a `tooltip`.
 * @property {"sm" | "md"} [size] "md" (26 px high, 10 side padding, 12 px words) by default; "sm"
 *   is 24 high, 8 side padding, 11.5 px words. An icon button is a square of that side.
 * @property {boolean} [square] A square of the size's height with its words in the middle, for a
 *   one-glyph button such as a stepper's − and +.
 * @property {object} [focus] A focus handle it tracks, so the caller can give it the keyboard
 *   (the Board card's ⋯ takes it back when its menu closes).
 * @property {string} [label] The words. On an icon button they go into the tooltip ("Review: Open
 *   a Claude tab…") unless the tooltip already starts with them.
 * @property {string} [icon] An svg path (`ICONS.x`): before the words, or the icon button's glyph.
 * @property {boolean} [picture] Icon buttons: draw `icon` as a full-colour picture (`image`),
 *   faded a little until hovered or focused.
 * @property {object} [mark] Icon buttons: an element drawn in place of the icon.
 * @property {string} [color] `text` and `icon`: the colour at rest and on hover, instead of dim
 *   and foreground.
 * @property {string} [iconColor] The colour of the icon before the words.
 * @property {string} [outline] `plain`: the frame's colour, instead of the border (an orange frame
 *   while Settings holds unsaved edits).
 * @property {boolean} [lit] Drawn as while its menu is open: `plain` gets an accent frame, the
 *   others accent words.
 * @property {boolean} [disabled] Dims it and ignores presses; it leaves the Tab order.
 * @property {string} [tooltip] Words shown on hover.
 * @property {object[]} [children] Elements after the words, such as "· 2 unsaved" or a caret.
 * @property {boolean} [keepPress] Keeps a mouse-down from reaching what is under the button, so a
 *   button on a draggable widget doesn't start a drag.
 * @property {(cx: object) => void} [onMiddleClick] Called on a middle-button release over it.
 */

/**
 * Alp's one button. Every hand-built button uses this. The result is an element: chain more
 * styles on it (`.w(…)`, `.ml(…)`) where a place needs them.
 *
 * Examples: `Button("done", { label: "Done", variant: "primary", onPress })`,
 * `Button("cancel", { label: "Cancel", variant: "quiet", onPress })`,
 * `Button("edit", { label: "Edit", variant: "text", size: "sm", icon: ICONS.edit, onPress })`,
 * `Button("full", { variant: "icon", icon: ICONS.fullTab, tooltip: "Full tab", onPress })`.
 * @param {string} id A unique element id.
 * @param {ButtonProps} props What it shows and does.
 * @returns {object} The button.
 */
export function Button(id, props) {
  return buttonElement(id, props, BUTTON_SIZES[props?.size] ?? BUTTON_SIZES.md);
}

/**
 * Draws a button with a size's numbers.
 * @param {string} id A unique element id.
 * @param {ButtonProps} props What it shows and does.
 * @param {{ h: number, px: number, gap: number, text: number, icon: number, glyph: number,
 *   radius: number }} size The numbers (`BUTTON_SIZES`).
 * @returns {object} The button.
 */
function buttonElement(id, props, size) {
  const t = theme();
  const {
    label,
    icon,
    picture = false,
    mark,
    color,
    iconColor,
    outline,
    lit = false,
    disabled = false,
    tooltip,
    children = [],
    keepPress = false,
    focus,
    onPress,
    onMiddleClick,
  } = props ?? {};
  const variant = BUTTON_VARIANTS.has(props?.variant) ? props.variant : "plain";
  /**
   * Calls `onPress` unless the button is disabled.
   * @param {object} cx The window context.
   * @param {{ keyboard?: boolean }} [how] `keyboard`: pressed with Enter or Space.
   * @returns {void}
   */
  const press = (cx, how) => {
    if (!disabled) onPress?.(cx, { keyboard: Boolean(how?.keyboard) });
  };
  // An icon button draws its glyph alone; `square` sizes any button as a square of its height.
  const iconOnly = variant === "icon";
  const square = iconOnly || Boolean(props?.square);
  const tip =
    iconOnly && label && !(tooltip ?? "").startsWith(label) ? (tooltip ? `${label}: ${tooltip}` : label) : tooltip;
  const rest = disabled
    ? t.dim
    : {
        primary: t.accent_foreground ?? t.background,
        plain: t.foreground,
        quiet: lit ? t.accent : t.muted,
        text: lit ? t.accent : (color ?? t.dim),
        icon: lit ? t.accent : (color ?? t.dim),
      }[variant];
  const lifted = color ?? (lit ? t.accent : t.foreground);
  /**
   * How it looks hovered (and focused, but for plain's accent frame).
   * @param {object} style The hover or focus style.
   * @returns {object} The style.
   */
  const lift = (style) => {
    if (variant === "primary") return style.opacity(0.85);
    if (variant === "plain") return style.bg(t.hover);
    return style.bg(t.hover).text_color(lifted).opacity(1);
  };
  /**
   * How it looks focused: plain gets an accent frame, the others their hover look.
   * @param {object} style The focus style.
   * @returns {object} The style.
   */
  const focusLook = (style) => (variant === "plain" ? style.border_color(t.accent) : lift(style));
  const fade = iconOnly && picture && !color;
  const glyph = iconOnly
    ? (mark ?? (picture ? image(icon).w(size.glyph).h(size.glyph) : svg(icon).size(size.glyph)))
    : null;
  return h_flex()
    .id(id)
    .flex_none()
    .items_center()
    .rounded(size.radius)
    .when(square, (el) => el.size(size.h).justify_center())
    .when(!square, (el) => lined(el, size.h).px(size.px))
    .when(!iconOnly, (el) => el.gap(size.gap).text_size(size.text))
    .when(variant !== "text" && !iconOnly, (el) => el.font_medium())
    .when(variant === "primary", (el) => el.font_semibold().bg(disabled ? t.hover : t.accent))
    .when(variant === "plain", (el) =>
      el
        .border_1()
        .border_color(lit ? t.accent : (outline ?? t.border))
        .bg(t.background),
    )
    .text_color(rest)
    .when(fade, (el) => el.opacity(0.65))
    .when(!disabled, (el) =>
      el.cursor_pointer().hover(lift).tab_index(0).focus(focusLook).on_key_down(pressOnKey(press)),
    )
    .when(Boolean(focus), (el) => el.track_focus(focus))
    .when(keepPress, (el) => el.on_mouse_down("left", (_event, cx) => cx.stop_propagation()))
    .on_click((_event, cx) => {
      cx.stop_propagation();
      press(cx);
    })
    .when(Boolean(onMiddleClick) && !disabled, (el) =>
      el.on_mouse_up("middle", (_event, cx) => {
        cx.stop_propagation();
        onMiddleClick(cx);
      }),
    )
    .when(Boolean(tip), (el) => el.tooltip(tip))
    .when(iconOnly, (el) => el.child(glyph))
    .when(!iconOnly && Boolean(icon), (el) =>
      el.child(
        svg(icon)
          .size(size.icon)
          .flex_none()
          .when(Boolean(iconColor), (mark) => mark.text_color(iconColor)),
      ),
    )
    .when(!iconOnly && label != null, (el) => el.child(label))
    .children(children.filter(Boolean));
}

/**
 * Icons this mod draws: its own, alp-chrome's gear, Herdr's shipped pin, close and terminal, and
 * the Claude program icon. Outline icons are on a 24 grid with a 1.5 stroke.
 */
export const ICONS = {
  // Alp's llama: a colour picture, drawn with image(), never tinted.
  llama: "mods/alp/alp.png",
  github: "mods/alp/github.svg",
  folder: "mods/alp/folder.svg",
  zoomIn: "mods/alp/zoom-in.svg",
  zoomOut: "mods/alp/zoom-out.svg",
  fit: "mods/alp/fit.svg",
  fullTab: "mods/alp/full-tab.svg",
  exitFullTab: "mods/alp/exit-full-tab.svg",
  resetLayout: "mods/alp/reset-layout.svg",
  lineCurved: "mods/alp/line-curved.svg",
  lineStep: "mods/alp/line-step.svg",
  pin: "mods/workspace-chrome/pin.svg",
  close: "mods/workspace-chrome/x.svg",
  edit: "mods/alp/pencil.svg",
  filter: "mods/alp/filter.svg",
  lock: "mods/alp/lock.svg",
  claude: "icons/claude.svg",
  terminal: "mods/workspace-chrome/terminal.svg",
  iteration: "mods/alp/iteration.svg",
  milestone: "mods/alp/milestone.svg",
  settings: "mods/alp-chrome/settings.svg",
  more: "mods/alp/more.svg",
  viewOverview: "mods/alp/view-overview.svg",
  viewBoard: "mods/alp/view-board.svg",
  viewHerds: "mods/alp/view-herds.svg",
  viewTable: "mods/alp/view-table.svg",
};

/**
 * The mark Claude buttons show while their prompt is not set: the Claude mark's place, drawn as a
 * dashed outline.
 * @param {object} t The theme.
 * @returns {object} The mark.
 */
export function DashedMark(t) {
  return div().flex_none().w(13).h(11).rounded(3).border_1().border_dashed().border_color(t.dim);
}

/** The name a Claude tab opened on an issue or PR carries: `repo#12`, or `PR repo#12`. */
export const sessionName = (item) => `${item.kind === "pr" ? "PR " : ""}${shortRepo(item.repo)}#${item.number}`;

/** The ids of a space's tabs named `name`. */
export function tabIdsNamed(spaceId, name) {
  const space = spaces().find((candidate) => candidate.id === spaceId);
  return (space?.tabs ?? []).filter((candidate) => candidate.name === name).map((candidate) => candidate.id);
}

/**
 * Tells the person a Claude tab opened in the background. A click on the notification shows the
 * tab. `spaces()` lists a new tab only a moment after `tab.new`, so this waits (up to 2s) for a
 * tab with the session name that is not in `before`, then posts the notification with it.
 * @param {{ kind: string, repo: string, number: number, title?: string }} item The issue or PR.
 * @param {string | undefined} spaceId The space the tab opened in.
 * @param {string[]} before The ids of that space's tabs with the session name, taken before `tab.new`.
 * @param {object} cx The event's context, to wait in.
 */
export function announceBackgroundTab(item, spaceId, before, cx) {
  const name = sessionName(item);
  const known = new Set(before);
  const newTab = () => tabIdsNamed(spaceId, name).find((id) => !known.has(id)) ?? null;
  cx.spawn(async (cx) => {
    let tabId = newTab();
    for (let tries = 0; !tabId && tries < 40; tries++) {
      await cx.sleep(50);
      tabId = newTab();
    }
    notify({
      title: `Claude tab ${name} opened in the background`,
      ...(item.title ? { body: item.title } : {}),
      level: "info",
      icon: "icons/claude.svg",
      ...(tabId ? { action: { name: "tab.select", args: { id: tabId } } } : {}),
    });
  });
}

/**
 * The open tab that carries an issue's or PR's session name, and its space.
 * @param {{ kind: string, repo?: string, number?: number }} item The focus item.
 * @returns {{ space: object, tab: object } | null} The first such tab, or null when none is open.
 */
export function sessionTab(item) {
  if (item.number == null || !item.repo) return null;
  const name = sessionName(item);
  for (const space of spaces()) {
    const tab = space.tabs.find((candidate) => candidate.named && candidate.name === name);
    if (tab) return { space, tab };
  }
  return null;
}

/**
 * A terminal icon in the color of a Claude tab's agent status, a small icon `Button` (24 px). A
 * click, Enter or Space shows that tab.
 * @param {string} id A unique element id.
 * @param {{ space: object, tab: object }} session The tab and its space, from `sessionTab`.
 * @returns {object} The button.
 */
export function SessionButton(id, { space, tab }) {
  const t = theme();
  const colors = { working: t.working, blocked: t.blocked, done: t.done };
  const status = SESSION_STATUS_LABELS[tab.status] ?? "open";
  return Button(id, {
    variant: "icon",
    size: "sm",
    icon: ICONS.terminal,
    color: colors[tab.status],
    tooltip: `Claude tab ${tab.name} in ${space.name}: ${status}. Click to show it.`,
    keepPress: true,
    onPress: () => {
      run("space.select", { id: space.id });
      run("tab.select", { id: tab.id });
    },
  });
}

// ─── Segmented, Pill ─────────────────────────────────────────────────────────────────────────

/**
 * @typedef {object} SegmentOption
 * @property {string} value What picking it gives `onPick`.
 * @property {string} [label] Its words.
 * @property {string} [icon] An svg path drawn before the words (or alone).
 * @property {string} [tooltip] Words shown on hover.
 * @property {boolean} [dim] Drawn as unavailable (dim words); it can still be picked.
 */

/**
 * Alp's one segmented control: a few options side by side in a canvas frame, the picked one
 * raised on `selected` in foreground, the rest muted. 26 px high in all (20 px parts in a 1 px
 * border and 2 px padding), radius 7, parts radius 5, 11.5 px words. Each part is a Tab stop;
 * Enter or Space picks it.
 * @param {string} id A unique element id; a part's is `${id}-${value}`.
 * @param {SegmentOption[]} options The options.
 * @param {string} value The picked option's value.
 * @param {(value: string, cx: object) => void} onPick Called with a newly picked value.
 * @param {{ fill?: boolean }} [layout] `fill`: the control takes its row's width and the parts
 *   share it, their words cut with "…" (as in the view panel).
 * @returns {object} The control.
 */
export function Segmented(id, options, value, onPick, { fill = false } = {}) {
  const t = theme();
  return h_flex()
    .id(id)
    .when(fill, (el) => el.w_full())
    .when(!fill, (el) => el.flex_none())
    .h(CONTROL.segmented)
    .gap(2)
    .p(2)
    .rounded(7)
    .bg(t.canvas)
    .border_1()
    .border_color(t.border)
    .children(
      options.map((option) => {
        const on = option.value === value;
        /**
         * Picks this part unless it is the picked one.
         * @param {object} cx The window context.
         * @returns {void}
         */
        const pick = (cx) => {
          if (!on) onPick(option.value, cx);
        };
        return lined(h_flex(), 20)
          .id(`${id}-${option.value}`)
          .when(fill, (el) => el.flex_1().min_w(0).justify_center())
          .when(!fill, (el) => el.flex_none())
          .px(option.label ? 8 : 5)
          .gap(5)
          .items_center()
          .rounded(5)
          .text_size(TYPE.small)
          .bg(on ? t.selected : t.canvas)
          .text_color(on ? t.foreground : option.dim ? t.dim : t.muted)
          .when(on, (el) => el.font_medium())
          .cursor_pointer()
          .tab_index(0)
          .hover((style) => style.text_color(t.foreground))
          .focus((style) => style.text_color(t.foreground).bg(on ? t.selected : t.hover))
          .on_key_down(pressOnKey(pick))
          .on_click((_event, cx) => {
            cx.stop_propagation();
            pick(cx);
          })
          .when(Boolean(option.tooltip), (el) => el.tooltip(option.tooltip))
          .when(Boolean(option.icon), (el) => el.child(svg(option.icon).size(13).flex_none()))
          .when(Boolean(option.label), (el) => el.child(div().min_w(0).truncate().child(option.label)));
      }),
    );
}

/**
 * Whether two values are the same, compared as JSON (so `{ days: 7 }` matches a copy of itself).
 * @param {any} a
 * @param {any} b
 * @returns {boolean}
 */
const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Alp's one pill: one of a few choices that wrap onto more lines. 24 px high, 9 side padding,
 * radius 6, a 1 px frame, 11.5 px words. Picked: an accent frame on `selected`, foreground words;
 * the rest dim on background, foreground on hover. A Tab stop; Enter or Space presses it.
 * @param {string} id A unique element id.
 * @param {{ label: string, on?: boolean, onPress: (cx: object) => void, tooltip?: string,
 *   disabled?: boolean, dashed?: boolean }} props `on`: it is the picked one; `dashed`: a dashed
 *   frame, for a pill that adds one more ("+ Label").
 * @returns {object} The pill.
 */
export function Pill(id, { label, on = false, onPress, tooltip, disabled = false, dashed = false }) {
  const t = theme();
  /**
   * Calls `onPress` unless the pill is disabled.
   * @param {object} cx The window context.
   * @returns {void}
   */
  const press = (cx) => {
    if (!disabled) onPress(cx);
  };
  return lined(h_flex(), CONTROL.pill)
    .id(id)
    .flex_none()
    .px(9)
    .items_center()
    .rounded(6)
    .border_1()
    .when(dashed, (el) => el.border_dashed())
    .border_color(on ? t.accent : t.border)
    .bg(on ? t.selected : t.background)
    .text_size(TYPE.small)
    .text_color(on ? t.foreground : t.dim)
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .tab_index(0)
        .hover((style) => style.text_color(t.foreground))
        .focus((style) => style.text_color(t.foreground).border_color(t.accent))
        .on_key_down(pressOnKey(press)),
    )
    .on_click((_event, cx) => {
      cx.stop_propagation();
      press(cx);
    })
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .child(label);
}

/**
 * A row of pills, one of them picked, wrapping onto more lines when it must.
 * @param {string} id A unique element id prefix; a pill's is `${id}-${index}`.
 * @param {{ value: any, label: string, tooltip?: string }[]} options The pills.
 * @param {any} value The picked value, compared as JSON.
 * @param {(value: any, cx: object) => void} onPick Called with the pressed pill's value.
 * @param {{ highlight?: boolean }} [options] `highlight` frames the row in the accent (the field
 *   that needs filling first).
 * @returns {object} The row.
 */
export function Pills(id, options, value, onPick, { highlight = false } = {}) {
  const t = theme();
  return h_flex()
    .flex_wrap()
    .gap(4)
    .when(highlight, (el) => el.p(3).rounded(7).border_1().border_color(t.accent))
    .children(
      options.map((option, index) =>
        Pill(`${id}-${index}`, {
          label: option.label,
          on: sameValue(option.value, value),
          tooltip: option.tooltip,
          onPress: (cx) => onPick(option.value, cx),
        }),
      ),
    );
}

// ─── Dropdown, Menu ──────────────────────────────────────────────────────────────────────────

/** When each dropdown's list last closed by a press outside it, by the dropdown's id. */
const dropdownClosedAt = new Map();

/**
 * @typedef {object} MenuItemProps
 * @property {string | object} label Its words, 12 px, cut with "…" to the room left; or an element
 *   in their place (a title with a dim tag after it, a name with the card's value), drawn in the
 *   words' colour unless it sets its own.
 * @property {string | object} [note] A dim 11.5 px line under the words (what a workspace covers),
 *   or an element in its place.
 * @property {string} [noteColor] The note's colour instead of dim (an overdue milestone's red).
 * @property {string} [hint] Dim 11.5 px words on the right (a shortcut, "double-click", ▸).
 * @property {string | object} [icon] An svg path before the words, in muted; or an element in its
 *   place (a status ring).
 * @property {boolean} [picked] The shown or chosen one: on `selected`, its words in the accent.
 * @property {boolean} [checked] A checkbox leads the row, ticked or not (a pick of several).
 * @property {boolean} [lit] Filled as when hovered: its submenu is open, or it is being dragged.
 * @property {"danger" | "muted"} [tone] `danger`: its words in `blocked` (Delete view); `muted`:
 *   in muted (a column that isn't shown).
 * @property {boolean} [disabled] Dim words; it can't be pressed.
 * @property {string} [tooltip] Words shown on hover.
 * @property {object[]} [children] Elements at the row's right end, such as the unsaved dot.
 * @property {(cx: object, how: { keyboard: boolean }) => void} [onPress] Called on a click, Enter
 *   or Space, with `{ keyboard }` true for Enter or Space (so a row that opens a submenu can move
 *   the keyboard into it). A row with neither `onPress` nor `onMouseDown` is still: no hover, not
 *   a Tab stop.
 * @property {object} [focus] A focus handle it tracks, so the caller can move the keyboard to it.
 * @property {(event: object, cx: object) => void} [onKeyDown] Called with every key but Enter and
 *   Space (→ to open a submenu, ← to go back).
 * @property {(hovered: boolean, cx: object) => void} [onHover] Called as the pointer comes onto it
 *   and leaves (a submenu opens on hover).
 * @property {(event: object, cx: object) => void} [onMouseDown] Called on a left mouse-down, for a
 *   row that can be dragged to reorder it. It keeps the press from reaching what is under the menu.
 */

/**
 * One row of a menu or a dropdown's list: at least 28 px high, 8 side and 5 top and bottom
 * padding, radius 5; hover fills. A Tab stop while it can be pressed.
 * @param {string} id A unique element id.
 * @param {MenuItemProps} props What it shows and does.
 * @returns {object} The row.
 */
export function MenuItem(id, props) {
  const t = theme();
  const {
    label,
    note,
    noteColor,
    hint,
    icon,
    picked = false,
    checked,
    lit = false,
    tone,
    disabled = false,
    tooltip,
    children = [],
    focus,
    onKeyDown,
    onHover,
    onMouseDown,
  } = props;
  /**
   * Calls `onPress` unless the row is disabled.
   * @param {object} cx The window context.
   * @param {{ keyboard?: boolean }} [how] `keyboard`: pressed with Enter or Space.
   * @returns {void}
   */
  const press = (cx, how) => {
    if (!disabled) props.onPress?.(cx, { keyboard: Boolean(how?.keyboard) });
  };
  const live = !disabled && Boolean(props.onPress || onMouseDown);
  const words = disabled
    ? t.dim
    : tone === "danger"
      ? t.blocked
      : tone === "muted"
        ? t.muted
        : picked
          ? t.accent
          : t.foreground;
  /**
   * Whether a prop is words (or an svg path) rather than an element.
   * @param {any} value The prop.
   * @returns {boolean}
   */
  const plain = (value) => typeof value === "string" || typeof value === "number";
  return h_flex()
    .id(id)
    .w_full()
    .flex_none()
    .min_h(CONTROL.field)
    .px(8)
    .py(5)
    .gap(8)
    .items_center()
    .rounded(5)
    .when(picked && checked == null, (el) => el.bg(t.selected))
    .when(lit, (el) => el.bg(t.hover))
    .when(Boolean(focus), (el) => el.track_focus(focus))
    .when(live, (el) =>
      el
        .cursor_pointer()
        .tab_index(0)
        .hover((style) => style.bg(t.hover))
        .focus((style) => style.bg(t.hover))
        .on_key_down((event, cx) => {
          if (event.key === "enter" || event.key === "space") pressOnKey(press)(event, cx);
          else onKeyDown?.(event, cx);
        }),
    )
    .when(live && Boolean(onHover), (el) => el.on_hover((hovered, cx) => onHover(hovered, cx)))
    .when(live && Boolean(onMouseDown), (el) => el.on_mouse_down("left", (event, cx) => onMouseDown(event, cx)))
    .when(Boolean(props.onPress), (el) =>
      el.on_click((_event, cx) => {
        cx.stop_propagation();
        press(cx);
      }),
    )
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .when(checked != null, (el) => el.child(CheckMark(t, Boolean(checked))))
    .when(Boolean(icon), (el) => el.child(plain(icon) ? svg(icon).size(13).flex_none().text_color(t.muted) : icon))
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .child(div().min_w(0).truncate().text_size(TYPE.body).text_color(words).child(label))
        .when(note != null && note !== "", (el) =>
          el.child(
            div()
              .min_w(0)
              .truncate()
              .text_size(TYPE.small)
              .text_color(noteColor ?? t.dim)
              .child(note),
          ),
        ),
    )
    .when(Boolean(hint), (el) => el.child(div().flex_none().text_size(TYPE.small).text_color(t.dim).child(hint)))
    .children(children.filter(Boolean));
}

/**
 * A 14 px checkbox's look, ticked or not: an input-coloured frame, or the accent with a ✓. Menus
 * and the Table's Columns list draw their ticks with it.
 * @param {Record<string, string>} t The theme.
 * @param {boolean} on Whether it is ticked.
 * @param {{ faded?: boolean }} [options] `faded`: drawn at 40%, for a row that can't be ticked.
 * @returns {object} The box; it does nothing when pressed (its row does).
 */
export function CheckMark(t, on, { faded = false } = {}) {
  return h_flex()
    .flex_none()
    .size(14)
    .items_center()
    .justify_center()
    .rounded(4)
    .border_1()
    .border_color(on ? t.accent : t.input)
    .bg(on ? t.accent : t.background)
    .when(faded, (el) => el.opacity(0.4))
    .when(on, (el) =>
      el.child(
        div()
          .text_size(10)
          .text_color(t.accent_foreground ?? t.background)
          .child("✓"),
      ),
    );
}

/**
 * A heading inside a menu, 11.5 px semibold dim (written in upper case by the caller where the
 * design has it, such as "OVERVIEW · DASHBOARD").
 * @param {string} text The heading.
 * @param {{ truncate?: boolean }} [options] `truncate`: one line, cut with "…" (a heading that
 *   names a view or a filter).
 * @returns {object} The heading.
 */
export function MenuHeading(text, { truncate = false } = {}) {
  const t = theme();
  return div()
    .px(8)
    .pt(4)
    .pb(2)
    .when(truncate, (el) => el.min_w(0).truncate())
    .text_size(TYPE.small)
    .font_semibold()
    .text_color(t.dim)
    .child(text);
}

/**
 * A 1 px line between a menu's groups of rows.
 * @returns {object} The line.
 */
export function MenuSeparator() {
  return div().h(1).mx(4).my(2).bg(theme().border);
}

/**
 * A menu's frame, as the Workspace dropdown draws its list: 4 padding, 2 between rows, radius 8,
 * a border on background, and `shadow_lg` while it floats. Fill it with `MenuItem`s, and
 * `MenuHeading` and `MenuSeparator` where it needs them.
 * @param {string} id A unique element id.
 * @param {Array<object | null>} items Its rows; nulls are left out.
 * @param {{ minWidth?: number, width?: number, fill?: boolean, floating?: boolean }} [options]
 *   `minWidth` 240 by default; `width` fixes it; `fill` takes the parent's width; `floating`
 *   (true by default) adds the shadow, for a popup.
 * @returns {object} The menu.
 */
export function Menu(id, items, { minWidth = 240, width, fill = false, floating = true } = {}) {
  const t = theme();
  return v_flex()
    .id(id)
    .when(Boolean(minWidth) && !width && !fill, (el) => el.min_w(minWidth))
    .when(Boolean(width), (el) => el.w(width))
    .when(fill, (el) => el.w_full())
    .p(4)
    .gap(2)
    .rounded(8)
    .border_1()
    .border_color(t.border)
    .bg(t.background)
    .when(floating, (el) => el.shadow_lg())
    .children(items.filter(Boolean));
}

/**
 * @typedef {object} DropdownOption
 * @property {any} value What picking it gives `onPick`, compared as JSON.
 * @property {string | object} label Its words in the list, and on the trigger once picked; or an
 *   element in the list's row (give the trigger its words with `label` on the dropdown).
 * @property {string | object} [note] A dim line under the words (what it covers).
 * @property {string} [noteColor] The note's colour instead of dim (an overdue milestone's red).
 * @property {string} [hint] Dim words on the right of its row.
 * @property {string} [tooltip] Words shown on hover.
 * @property {boolean} [disabled] Drawn dim; it cannot be picked.
 * @property {string} [heading] Not a choice: a `MenuHeading` with these words between groups.
 */

/**
 * @typedef {object} DropdownProps
 * @property {DropdownOption[]} options The choices.
 * @property {any} [value] The picked value; with `multiple`, the array of ticked values.
 * @property {(value: any, cx: object) => void} onPick Called with a pressed option's value. One
 *   pick closes the list (through `onOpenChange`); with `multiple` it stays open and `onPick`
 *   toggles that value.
 * @property {boolean} open Whether the list is open. The caller keeps it.
 * @property {(open: boolean, cx: object) => void} onOpenChange Called to open or close it: a press
 *   on the trigger, a pick, or (in a popup) a press outside the list. Store it; the dropdown
 *   calls `cx.notify()` after.
 * @property {string | object} [label] The trigger's words (or an element, such as a name with a
 *   dim tag); the picked option's label by default.
 * @property {string} [placeholder] The trigger's words with nothing picked, in dim ("Choose…").
 * @property {string} [prefix] Dim words before the trigger, as "Workspace" before its dropdown.
 * @property {"sm" | "md"} [size] The trigger's size: "md" (28 px, a field's height) by default;
 *   "sm" is 24 px with 11.5 px words, for a card's header (the Milestone widget's).
 * @property {string} [icon] An svg path before the trigger's words, in dim (a lock).
 * @property {object} [focus] A focus handle the trigger tracks, so the caller can give it the
 *   keyboard.
 * @property {boolean} [highlight] The trigger's frame in the accent: the field to set first.
 * @property {boolean} [multiple] Several can be ticked: each row leads with a checkbox.
 * @property {boolean} [inline] The list opens in place under the trigger, pushing what follows
 *   down (Settings' pickers), instead of floating over the page.
 * @property {"top_left" | "top_right"} [anchor] Which of the trigger's corners a floating list
 *   lines up with: its left edge (by default) or, for a trigger at a card's right end, its right.
 * @property {number} [width] The trigger's width, in px; by default it fits its words.
 * @property {boolean} [fill] The trigger (and an inline list) take the row's width.
 * @property {number} [minWidth] The floating list's least width: 240 by default.
 * @property {object[]} [header] Elements over the rows (a find field).
 * @property {object[]} [footer] Elements under the rows ("4 more: type to narrow the list.", Done).
 * @property {string} [tooltip] The trigger's tooltip.
 */

/** A dropdown trigger's numbers per size, in px: height, side padding, words' size, icon's size. */
const TRIGGER_SIZES = {
  sm: { h: CONTROL.sm, px: 8, gap: 6, text: TYPE.small, icon: 11 },
  md: { h: CONTROL.field, px: 10, gap: 8, text: TYPE.body, icon: 11 },
};

/**
 * @typedef {object} DropdownTriggerProps
 * @property {string | object} words Its words, or an element in their place.
 * @property {boolean} [unset] The words are a prompt ("Choose…"): drawn in dim.
 * @property {boolean} open Whether its list is open: the frame is in the accent.
 * @property {(cx: object, how: { keyboard: boolean }) => void} onToggle Called on a click, Enter
 *   or Space.
 * @property {(cx: object) => void} [onEscape] Called on Escape while open.
 * @property {"sm" | "md"} [size] "md" (28 px) by default, or "sm" (24 px).
 * @property {string} [icon] An svg path before the words, in dim.
 * @property {object} [focus] A focus handle it tracks.
 * @property {boolean} [highlight] The frame in the accent, open or not.
 * @property {number} [width] Its width, in px; by default it fits its words.
 * @property {boolean} [fill] It takes the row's width.
 * @property {string} [tooltip] Words shown on hover.
 */

/**
 * A dropdown's trigger, in the Workspace switch's look: a frame (radius 7, a border that turns
 * `input` on hover and the accent while open), the words, and a dim ▾ at the right. `Dropdown`
 * draws it; a list kept elsewhere (the widget panel's filter list) uses it alone. A Tab stop:
 * Enter or Space toggles it.
 * @param {string} id A unique element id.
 * @param {DropdownTriggerProps} props What it shows and does.
 * @returns {object} The trigger.
 */
export function DropdownTrigger(id, props) {
  const t = theme();
  const {
    words,
    unset = false,
    open = false,
    onToggle,
    onEscape,
    size: sizeName = "md",
    icon,
    focus,
    highlight = false,
    width,
    fill = false,
    tooltip,
  } = props;
  const size = TRIGGER_SIZES[sizeName] ?? TRIGGER_SIZES.md;
  const framed = open || highlight;
  return h_flex()
    .id(id)
    .when(fill, (el) => el.w_full())
    .when(Boolean(width), (el) => el.w(width))
    .when(!fill && !width, (el) => el.flex_none())
    .h(size.h)
    .px(size.px)
    .gap(size.gap)
    .items_center()
    .rounded(7)
    .border_1()
    .border_color(framed ? t.accent : t.border)
    .bg(t.background)
    .text_size(size.text)
    .cursor_pointer()
    .tab_index(0)
    .hover((style) => style.border_color(framed ? t.accent : t.input))
    .focus((style) => style.border_color(t.accent))
    .when(Boolean(focus), (el) => el.track_focus(focus))
    .on_click((_event, cx) => {
      cx.stop_propagation();
      onToggle(cx, { keyboard: false });
    })
    .on_key_down((event, cx) => {
      if (event.key === "escape" && open && onEscape) {
        cx.stop_propagation();
        onEscape(cx);
      } else pressOnKey(onToggle)(event, cx);
    })
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .when(Boolean(icon), (el) => el.child(svg(icon).size(size.icon).flex_none().text_color(t.dim)))
    .child(
      div()
        .min_w(0)
        .truncate()
        .when(fill || Boolean(width), (el) => el.flex_1())
        .text_color(unset ? t.dim : t.foreground)
        .child(words),
    )
    .child(div().flex_none().text_size(TYPE.small).text_color(t.dim).child(CARET.menu));
}

/**
 * Alp's one dropdown, in the Workspace switch's look: a `DropdownTrigger` (28 px, or 24 with
 * `size: "sm"`), and a `Menu` of `MenuItem`s that floats 4 px under it, or opens in place with
 * `inline`. (A gpui-base Popup lays its content out under its trigger, so the list's `mt(4)` is
 * the gap, not the trigger's height.) The trigger is a Tab stop; Enter or Space opens and closes
 * it, Escape closes it.
 * @param {string} id A unique element id; the trigger's is `${id}-trigger`, the list's
 *   `${id}-list`, a row's `${id}-${index}`.
 * @param {DropdownProps} props What it shows and does.
 * @returns {object} The dropdown.
 */
export function Dropdown(id, props) {
  const t = theme();
  const {
    options = [],
    value,
    open = false,
    onOpenChange,
    onPick,
    label,
    placeholder = "Choose…",
    prefix,
    size = "md",
    icon,
    focus,
    highlight = false,
    multiple = false,
    inline = false,
    anchor = "top_left",
    width,
    fill = false,
    minWidth = 240,
    header = [],
    footer = [],
    tooltip,
  } = props;
  /**
   * Whether an option is the picked one (or, with `multiple`, a ticked one).
   * @param {DropdownOption} option The option.
   * @returns {boolean}
   */
  const isPicked = (option) =>
    multiple
      ? (Array.isArray(value) ? value : []).some((v) => sameValue(v, option.value))
      : sameValue(value, option.value);
  const choices = options.filter((option) => option.heading == null);
  const picked = multiple ? null : choices.find(isPicked);
  const words = label ?? picked?.label ?? placeholder;
  const unset = label == null && !picked;
  /**
   * Opens or closes the list through the caller, then redraws.
   * @param {boolean} next Open or not.
   * @param {object} cx The window context.
   * @returns {void}
   */
  const setOpen = (next, cx) => {
    onOpenChange?.(next, cx);
    cx.notify?.();
  };
  /**
   * The trigger's press: opens the list, or closes it.
   * @param {object} cx The window context.
   * @returns {void}
   */
  const toggle = (cx) => {
    // A press here while open already closed the list (it was outside it): don't open it again.
    const justClosed = Date.now() - (dropdownClosedAt.get(id) ?? 0) < 400;
    setOpen(!(open || justClosed), cx);
  };
  const trigger = DropdownTrigger(`${id}-trigger`, {
    words,
    unset,
    open,
    onToggle: toggle,
    onEscape: (cx) => setOpen(false, cx),
    size,
    icon,
    focus,
    highlight,
    width,
    fill,
    tooltip,
  });
  const rows = options.map((option, index) =>
    option.heading != null
      ? MenuHeading(option.heading)
      : MenuItem(`${id}-${index}`, {
          label: option.label,
          note: option.note,
          noteColor: option.noteColor,
          hint: option.hint,
          tooltip: option.tooltip,
          disabled: option.disabled,
          picked: isPicked(option),
          checked: multiple ? isPicked(option) : undefined,
          onPress: (cx) => {
            if (!multiple) setOpen(false, cx);
            onPick(option.value, cx);
            cx.notify?.();
          },
        }),
  );
  const list = Menu(`${id}-list`, [...header, ...rows, ...footer], {
    minWidth,
    fill: inline,
    floating: !inline,
  });
  const control = inline
    ? v_flex()
        .when(fill, (el) => el.w_full())
        .gap(4)
        .child(trigger)
        .when(open, (el) => el.child(list))
    : Popup.new(`${id}-popup`, trigger)
        .anchor(anchor)
        .when(fill, (el) => el.w_full())
        .when(open, (el) =>
          el.content(
            list
              .mt(4)
              .on_key_down((event, cx) => {
                if (event.key !== "escape") return;
                cx.stop_propagation();
                setOpen(false, cx);
              })
              .on_mouse_down_out((_event, cx) => {
                dropdownClosedAt.set(id, Date.now());
                setOpen(false, cx);
              }),
          ),
        );
  if (!prefix) return control;
  return h_flex()
    .gap(10)
    .items_center()
    .when(fill, (el) => el.w_full())
    .child(div().flex_none().text_size(TYPE.body).text_color(t.dim).child(prefix))
    .child(control);
}

/**
 * A filter toggle: a checkbox-like dot and its label, in the accent color while on. A small
 * button's size (24 px high, 8 side padding, radius 7, 11.5 px words); a Tab stop, Enter or Space
 * toggles it.
 * @param {string} id A unique element id.
 * @param {string} label The label.
 * @param {boolean} on Whether it is on.
 * @param {Function} onToggle Called with the window context.
 * @param {string} [tooltip] A tooltip.
 * @returns {object} The toggle.
 */
export function Toggle(id, label, on, onToggle, tooltip) {
  const t = theme();
  /**
   * Toggles it.
   * @param {object} cx The window context.
   * @returns {void}
   */
  const press = (cx) => onToggle(cx);
  return lined(h_flex(), CONTROL.sm)
    .id(id)
    .flex_none()
    .gap(6)
    .px(BUTTON_SIZES.sm.px)
    .items_center()
    .rounded(BUTTON_SIZES.sm.radius)
    .text_size(TYPE.small)
    .text_color(on ? t.foreground : t.dim)
    .cursor_pointer()
    .tab_index(0)
    .hover((style) => style.bg(t.hover))
    .focus((style) => style.bg(t.hover).text_color(t.foreground))
    .on_key_down(pressOnKey(press))
    .on_click((_event, cx) => {
      cx.stop_propagation();
      press(cx);
    })
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .child(
      div()
        .size(8)
        .rounded(4)
        .border_1()
        .border_color(on ? t.accent : t.input)
        .bg(on ? t.accent : t.background),
    )
    .child(label);
}

// ─── Row ─────────────────────────────────────────────────────────────────────────────────────

/**
 * @typedef {object} RowProps
 * @property {string} title The title, cut with "…" to the room left.
 * @property {number | null} [number] The issue's or PR's number, drawn "#12" in dim, 40 px wide.
 * @property {string | null} [repo] `owner/name`: a dim chip with the repository's name after the
 *   number, for lists that span repositories.
 * @property {Array<object | null>} [lead] Elements before the title (a type chip, faces).
 * @property {Array<object | null>} [chips] Chips after the title.
 * @property {Array<object | null>} [buttons] Buttons at the right end (Pin, Claude).
 * @property {Array<object | null>} [below] Chips for a second line under the title: the row is
 *   then 48 px high (widget-layout.js `LINE.tallRow`), so the title keeps its room in a narrow
 *   column.
 * @property {number} [indent] How far the second line starts in, to stand under the title: the
 *   number's width and gap by default.
 * @property {string | null} [url] Opened in the browser on a click.
 * @property {(cx: object) => void} [onPress] Called on a click instead of opening `url`.
 * @property {boolean} [dim] The title in dim (a draft).
 * @property {string} [tooltip] Words shown on hover.
 */

/**
 * Alp's one list row, a fixed 28 px high (widget-layout.js `LINE.row`) so a widget knows how many
 * fit: the number, `repo`, `lead`, the title, then `chips` and `buttons`, 8 apart, 6 side
 * padding, radius 6, 12 px words. With `below`, it is 48 px high with those chips on a second
 * line. It fills on hover when it opens something.
 * @param {string} id A unique element id; the repository chip's is `${id}-repo`.
 * @param {RowProps} row What it shows and does.
 * @returns {object} The row.
 */
export function Row(
  id,
  {
    number = null,
    repo = null,
    lead = [],
    title,
    url = null,
    onPress,
    chips = [],
    buttons = [],
    dim = false,
    tooltip,
    below = [],
    indent,
  },
) {
  const t = theme();
  const under = below.filter(Boolean);
  const press = onPress ?? (url ? () => openUrl(url) : null);
  const line = h_flex()
    .w_full()
    .min_w(0)
    .gap(LIST_ROW.gap)
    .items_center()
    .when(number != null, (el) => el.child(div().flex_none().w(LIST_ROW.number).text_color(t.dim).child(`#${number}`)))
    .when(Boolean(repo), (el) => el.child(Chip(shortRepo(repo), { color: t.dim, id: `${id}-repo`, tooltip: repo })))
    .children(lead.filter(Boolean))
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_color(dim ? t.dim : t.foreground)
        .child(title ?? ""),
    )
    .children(chips.filter(Boolean))
    .children(buttons.filter(Boolean));
  const row = (under.length ? v_flex().h(LINE.tallRow).py(2) : h_flex().h(LINE.row).items_center())
    .id(id)
    .flex_none()
    .w_full()
    .min_w(0)
    .px(6)
    .rounded(6)
    .text_size(TYPE.body)
    .when(Boolean(press), (el) =>
      el
        .cursor_pointer()
        .hover((style) => style.bg(t.hover))
        .on_click((_event, cx) => press(cx)),
    )
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip));
  if (!under.length) return row.child(line);
  return row.child(line.h(24)).child(
    h_flex()
      .h(20)
      .min_w(0)
      .gap(6)
      .items_center()
      .overflow_hidden()
      .pl(indent ?? (number != null ? LIST_ROW.number + LIST_ROW.gap : 0))
      .children(under),
  );
}

/** A muted line for empty lists and errors. */
export const Note = (text, color) =>
  div()
    .text_size(TYPE.small)
    .text_color(color ?? theme().dim)
    .child(text);

/**
 * A group heading inside a card: a status name and its count, 22 px high.
 * @param {string} name The status name.
 * @param {number} count How many items it has.
 * @param {string} color The status color.
 * @returns {object} The heading.
 */
export function GroupHeading(name, count, color) {
  const t = theme();
  // 6 over a 16 px line: a list's 22 px heading (widget-layout.js `LINE.heading`) holds it whole.
  return div()
    .pt(6)
    .child(
      lined(h_flex(), 16)
        .gap(6)
        .items_center()
        .text_size(TYPE.small)
        .child(div().size(7).rounded(4).bg(color))
        .child(div().font_medium().text_color(t.foreground).child(name))
        .child(div().text_color(t.dim).child(String(count))),
    );
}

/**
 * Presses a focusable element's action on Enter or Space.
 * @param {(cx: object, how: { keyboard: true }) => void} press The action; its second argument
 *   says it came from the keyboard.
 * @returns {(event: object, cx: object) => void} A key-down handler.
 */
export const pressOnKey = (press) => (event, cx) => {
  if (event.key !== "enter" && event.key !== "space") return;
  cx.stop_propagation();
  press(cx, { keyboard: true });
};

/**
 * The words a card's filter shows on hover, or on the Board's button: what it shows, and
 * whether it is saved for this card.
 * @param {string} summary The filter in words, such as "bugs only · open".
 * @param {boolean} saved Whether the settings hold a filter other than the default.
 * @returns {string} Such as "Filter: label support · saved for this card".
 */
export const filterTooltip = (summary, saved) => `Filter: ${summary}${saved ? " · saved for this card" : ""}`;

/**
 * The accent dot a filter's icon button wears while its saved filter isn't the default: 6 px, at
 * the button's top right.
 * @param {Record<string, string>} t The theme.
 * @returns {object} The dot.
 */
const EditedDot = (t) => div().absolute().top(3).right(3).size(6).rounded(3).bg(t.accent);

/**
 * The filter's way in on a card or a tile: a small icon `Button` (24 px) with the funnel that
 * opens the filter dialog, in the accent with a dot when the saved filter isn't the default.
 * Hovering shows the filter in words. A Tab stop: Enter or Space opens the dialog too.
 * @param {string} id A unique element id.
 * @param {{ saved: boolean, tooltip: string, onOpen(cx: object): void }} options `saved`: the
 *   settings hold a filter other than the default.
 * @returns {object} The button.
 */
export function FilterIcon(id, { saved, tooltip, onOpen }) {
  const t = theme();
  return Button(id, {
    variant: "icon",
    size: "sm",
    icon: ICONS.filter,
    color: saved ? t.accent : undefined,
    tooltip,
    keepPress: true,
    onPress: (cx) => onOpen(cx),
  })
    .relative()
    .when(saved, (el) => el.child(EditedDot(t)));
}

/**
 * The filter's way in where a header has room for words, as on the Board: a small plain `Button`
 * (24 px) with the funnel and "Filter: <summary>", its words in the accent with a dot after them
 * once saved. A click, Enter or Space opens the filter dialog.
 * @param {string} id A unique element id.
 * @param {{ summary: string, saved: boolean, onOpen(cx: object): void, tooltip?: string }} options
 * @returns {object} The button.
 */
export function FilterButton(id, { summary, saved, onOpen, tooltip }) {
  const t = theme();
  return Button(id, {
    size: "sm",
    icon: ICONS.filter,
    iconColor: saved ? t.accent : t.dim,
    label: div()
      .min_w(0)
      .truncate()
      .when(saved, (el) => el.text_color(t.accent))
      .child(`Filter: ${summary}`),
    children: [saved ? div().flex_none().size(6).rounded(3).bg(t.accent) : null],
    tooltip: tooltip ?? "Change what this card shows",
    onPress: (cx) => onOpen(cx),
  })
    .flex_shrink(1)
    .min_w(0)
    .max_w(360);
}
