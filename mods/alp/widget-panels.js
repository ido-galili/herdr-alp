// The custom dashboards' edit-mode panels: the Add widget drawer (the eight types, nothing under
// them), a widget's settings panel (with the Filter field and its picker: Alp's filters, yours and
// New filter…), and the rename field drawn in a widget's title row. widget-edit.js and
// filter-picker.js work out what they show; this file draws it. The picker's parts
// (`FilterTrigger`, `FilterMenu`, `SaveChoice`) and the small form parts are exported for
// filter-editor.js, view-panel.js and Settings › GitHub › Filters.
//
// Mounting them (main.js does): draw `AddWidgetPanel(...)` or a `WidgetSettings`'s
// `render(...)` in the edit pane at the right of Alp's content while edit mode is on; both fill
// the pane, which gives them their width, border and height, and scroll their own body.
// `AddWidgetPanel` keeps nothing: the search text is the caller's prop. "Edit filter" beside the
// Filter field calls `onEditFilter(id, cx)`: open filter-editor.js's `FilterEditor` in the pane,
// and hand what it saves back through `takeFilters`. A filter made with Save as filter is handed
// to `onSaveFilters(stored, cx)` to be written at once. A `WidgetSettings` keeps the draft it edits, so keep the one you
// made until Save or Cancel. `RenameField` goes in place of the widget's name in its title row.
//
// Text fields: Herdr makes a text field's state only in `init` or an event handler, never in
// `render`. A field these panels draw is made by its first layout event (`on_size_change`), so
// it shows a frame for one frame and then the field, focused where it should be. Module code is
// shared by every copy of the mod, and the drawer's search field and the rename field are kept
// here by element id, so give `AddWidgetPanel` and `RenameField` an `id` unique to the copy (such
// as one with the copy's own id in it). Keep the drawer's `query` as `onQuery` hands it over: a
// field whose text isn't `query` is taken for a stale one and made afresh.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { theme } from "herdr";
import { DEFAULT_FEATURE_TYPES, DEFAULT_PRIORITIES, DEFAULT_STATUSES, guessRoles } from "./defaults.js";
import { toggleTerm } from "./search-terms.js";
import { ACTION_RUNS_DEFAULT, resolveSource } from "./sources.js";
import { ICONS, IconButton, TYPE, Toggle, pressOnKey, warningColor } from "./ui.js";
import { filterFromSource, newFilterId, saveFilter, sourceOf, usedBy, withSourceOf } from "./filters.js";
import {
  RETURNS_LABELS,
  isEdited,
  pickerGroups,
  savedFilterId,
  sourceLabel,
  takesFilter,
  usedLabel,
  withStored,
} from "./filter-picker.js";
import {
  KIND_LABELS,
  TYPE_GROUPS,
  changeType,
  changedParts,
  cleanWidget,
  compatibleTypes,
  defaultName,
  emptySource,
  findTypes,
  hereCount,
  newWidget,
  scopeName,
  scopeWorkspace,
  searchChips,
  sketchOf,
  typeSummary,
  whereOf,
  workspaceChoices,
} from "./widget-edit.js";
import { milestoneFocus } from "./widget-layout.js";
import { TYPES, canAdd } from "./widget-schema.js";

/** A deep copy of plain JSON data. */
const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** A comma-separated field's values. */
const splitList = (text) =>
  String(text ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

/**
 * The text fields the function components (Add widget's search, the rename field) keep between
 * frames, by element id: `{ state, handlers, task, done }`. `handlers` is replaced on every draw,
 * so a field calls the props of the last one.
 */
const fields = new Map();

/**
 * Makes a function component's text field at its first layout event, where Herdr allows it.
 * @param {string} id The field's id.
 * @param {{ value?: string, placeholder?: string, focus?: boolean, selectAll?: boolean,
 *   handlers: object }} init Its first text, placeholder, whether it takes the keyboard (with its
 *   text selected), and its handlers: `change(text, cx)`, `submit(text, cx)`, `blur(text, cx)`.
 * @param {object} cx The event's context.
 * @returns {void}
 */
function mountField(id, init, cx) {
  if (fields.has(id)) return;
  const value = init.value ?? "";
  const state = InputState.new({ placeholder: init.placeholder ?? "", value });
  const entry = { state, start: value, handlers: init.handlers, task: null, done: false, focused: false };
  // A field let go of (left from an earlier opening) calls nobody.
  const live = () => fields.get(id) === entry;
  state.on("change", (_event, cx) => live() && entry.handlers.change?.(state.value(), cx));
  state.on("submit", (_event, cx) => live() && entry.handlers.submit?.(state.value(), cx));
  state.on("focus", () => {
    entry.focused = true;
  });
  state.on("blur", (_event, cx) => {
    if (entry.focused && live()) entry.handlers.blur?.(state.value(), cx);
  });
  fields.set(id, entry);
  if (init.focus) {
    if (init.selectAll && value) state.set_selected_range({ start: 0, end: value.length });
    state.focus();
    // The field draws on the next frame; focus it again once it is there. Kept: a dropped task wouldn't fire.
    entry.task = cx.timer?.after?.(60, () => {
      if (live()) state.focus();
    });
  }
  cx.notify();
}

/** Tasks waiting to free text fields, kept so they aren't dropped (a dropped task doesn't fire). */
const pending = new Set();

/**
 * Frees text fields' states a moment from now, once the frame that still draws them has been
 * replaced: a freed state can't be drawn.
 * @param {object[]} states The states.
 * @param {object | null} cx An event's context, for its timer; with none they are left to Herdr.
 * @returns {void}
 */
export function releaseLater(states, cx) {
  const free = () => {
    for (const state of states) {
      try {
        state.release();
      } catch {
        // Already freed.
      }
    }
  };
  const task = cx?.timer?.after?.(1000, () => {
    pending.delete(task);
    free();
  });
  if (task) pending.add(task);
}

/**
 * Lets go of a function component's text field, so the next one starts fresh.
 * @param {string} id The field's id.
 * @param {object} cx The event's context.
 * @returns {void}
 */
function dropField(id, cx) {
  const entry = fields.get(id);
  if (!entry) return;
  fields.delete(id);
  entry.done = true;
  releaseLater([entry.state], cx);
}

/**
 * Whether a text field's state holds a text; false for a state Herdr has freed.
 * @param {object} state The state.
 * @param {string} text The text.
 * @returns {boolean}
 */
function sameText(state, text) {
  try {
    return state.value() === text;
  } catch {
    return false;
  }
}

/**
 * A text field's frame, as Settings draws them, around a state; or, before the state is made, the
 * same frame with its text, which makes the state at its first layout. A state Herdr has freed
 * (its view closed: module code is shared by every copy of the mod) is let go through `onStale`,
 * and the frame makes a new one.
 * @param {object} t The theme.
 * @param {string} id A unique element id.
 * @param {object | null} state The field's state, or null until it is made.
 * @param {{ text?: string, placeholder?: string, onMount?: (cx: object) => void, onStale?: () => void,
 *   highlight?: boolean, height?: number, size?: number }} [options] What the frame shows before the
 *   state is made, and `onMount` makes it; `highlight` draws it in the accent.
 * @returns {object} The field.
 */
export function TextField(
  t,
  id,
  state,
  { text = "", placeholder = "", onMount, onStale, highlight = false, height = 28, size = TYPE.body } = {},
) {
  const frame = (el) =>
    el
      .h(height)
      .px(8)
      .rounded(6)
      .border_1()
      .border_color(highlight ? t.accent : t.input)
      .bg(t.background)
      .text_size(size)
      .text_color(t.foreground);
  if (state) {
    try {
      return div()
        .id(id)
        .w_full()
        .min_w(0)
        .child(frame(Input.new(state)));
    } catch {
      onStale?.();
    }
  }
  // Its own id, so its first layout is a new element's, which reports its size.
  return frame(h_flex().id(`${id}-wait`).w_full().min_w(0).items_center())
    .on_size_change((_size, cx) => onMount?.(cx))
    .child(
      div()
        .min_w(0)
        .truncate()
        .text_color(text ? t.foreground : t.dim)
        .child(text || placeholder),
    );
}

/**
 * A small button: plain (a frame), quiet (none) or primary (the accent).
 * @param {object} t The theme.
 * @param {string} id A unique element id.
 * @param {string} label The label.
 * @param {(cx: object) => void} press Called on a click, ↵ or Space.
 * @param {{ kind?: "plain" | "quiet" | "primary", tooltip?: string, icon?: string }} [options]
 * @returns {object} The button.
 */
export function Button(t, id, label, press, { kind = "plain", tooltip, icon } = {}) {
  const run = (cx) => {
    cx.stop_propagation();
    press(cx);
  };
  return h_flex()
    .id(id)
    .flex_none()
    .h(24)
    .px(kind === "quiet" ? 6 : 9)
    .gap(5)
    .items_center()
    .rounded(6)
    .text_size(TYPE.small)
    .font_medium()
    .cursor_pointer()
    .tab_index(0)
    .when(kind === "primary", (el) =>
      el
        .font_semibold()
        .bg(t.accent)
        .text_color(t.accent_foreground ?? t.background)
        .hover((style) => style.opacity(0.85))
        .focus((style) => style.opacity(0.85)),
    )
    .when(kind === "plain", (el) =>
      el
        .border_1()
        .border_color(t.border)
        .bg(t.background)
        .text_color(t.foreground)
        .hover((style) => style.bg(t.hover))
        .focus((style) => style.border_color(t.accent)),
    )
    .when(kind === "quiet", (el) =>
      el
        .text_color(t.accent)
        .hover((style) => style.bg(t.hover))
        .focus((style) => style.bg(t.hover)),
    )
    .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
    .on_click((_event, cx) => run(cx))
    .on_key_down(pressOnKey(press))
    .when(Boolean(icon), (el) => el.child(svg(icon).size(11).flex_none()))
    .child(label);
}

/**
 * A row of pills, one of them picked, wrapping onto more lines when it must.
 * @param {object} t The theme.
 * @param {string} id A unique element id prefix.
 * @param {{ value: any, label: string, tooltip?: string }[]} options The pills.
 * @param {any} current The picked value (compared as JSON).
 * @param {(value: any, cx: object) => void} onPick Called with the pill's value.
 * @param {{ highlight?: boolean }} [options] `highlight` frames the row in the accent.
 * @returns {object} The row.
 */
export function Pills(t, id, options, current, onPick, { highlight = false } = {}) {
  const picked = JSON.stringify(current ?? null);
  return h_flex()
    .flex_wrap()
    .gap(4)
    .when(highlight, (el) => el.p(3).rounded(7).border_1().border_color(t.accent))
    .children(
      options.map((option, index) => {
        const on = JSON.stringify(option.value ?? null) === picked;
        return h_flex()
          .id(`${id}-${index}`)
          .flex_none()
          .h(22)
          .px(8)
          .items_center()
          .rounded(6)
          .border_1()
          .border_color(on ? t.accent : t.border)
          .bg(on ? t.selected : t.background)
          .text_size(TYPE.small)
          .text_color(on ? t.foreground : t.dim)
          .cursor_pointer()
          .hover((style) => style.text_color(t.foreground))
          .when(Boolean(option.tooltip), (el) => el.tooltip(option.tooltip))
          .on_click((_event, cx) => {
            cx.stop_propagation();
            onPick(option.value, cx);
          })
          .child(option.label);
      }),
    );
}

/**
 * Toggles for a set of values, each on while the list has it.
 * @param {string} id A unique element id prefix.
 * @param {{ value: string, label: string }[]} options The toggles.
 * @param {string[]} values The values on.
 * @param {(values: string[], cx: object) => void} onChange Called with the new list, in the options' order.
 * @returns {object} The row.
 */
export function Toggles(id, options, values, onChange) {
  const on = new Set(values ?? []);
  return h_flex()
    .flex_wrap()
    .gap(2)
    .children(
      options.map((option, index) =>
        Toggle(`${id}-${index}`, option.label, on.has(option.value), (cx) => {
          const next = new Set(on);
          if (next.has(option.value)) next.delete(option.value);
          else next.add(option.value);
          onChange(
            options.map((each) => each.value).filter((value) => next.has(value)),
            cx,
          );
        }),
      ),
    );
}

/**
 * A number with − and + either side.
 * @param {object} t The theme.
 * @param {string} id A unique element id prefix.
 * @param {number} value The number.
 * @param {{ min: number, max: number, step?: number, suffix?: string }} range Its range, and
 *   words after it ("days").
 * @param {(value: number, cx: object) => void} onChange Called with the new number.
 * @returns {object} The stepper.
 */
export function Stepper(t, id, value, { min, max, step = 1, suffix = "" }, onChange) {
  const button = (key, label, next, enabled) =>
    h_flex()
      .id(`${id}-${key}`)
      .flex_none()
      .size(22)
      .items_center()
      .justify_center()
      .rounded(5)
      .border_1()
      .border_color(t.border)
      .text_size(TYPE.body)
      .text_color(enabled ? t.foreground : t.dim)
      .when(enabled, (el) =>
        el
          .cursor_pointer()
          .hover((style) => style.bg(t.hover))
          .on_click((_event, cx) => {
            cx.stop_propagation();
            onChange(next, cx);
          }),
      )
      .child(label);
  return h_flex()
    .flex_none()
    .gap(6)
    .items_center()
    .child(button("less", "−", Math.max(min, value - step), value > min))
    .child(
      div()
        .min_w(22)
        .text_size(TYPE.body)
        .text_color(t.foreground)
        .child(`${value}${suffix ? ` ${suffix}` : ""}`),
    )
    .child(button("more", "+", Math.min(max, value + step), value < max));
}

/**
 * A labelled part of a form: the label (with a note after it), the control, and a hint under it.
 * @param {object} t The theme.
 * @param {string} label The label.
 * @param {object} control The control.
 * @param {{ note?: string, hint?: string, highlight?: boolean }} [options] `highlight` draws the
 *   label in the accent, for the field that is needed first.
 * @returns {object} The field.
 */
export function Field(t, label, control, { note, hint, highlight = false } = {}) {
  return v_flex()
    .w_full()
    .min_w(0)
    .gap(4)
    .child(
      h_flex()
        .gap(6)
        .items_center()
        .text_size(TYPE.small)
        .child(
          div()
            .flex_none()
            .font_medium()
            .text_color(highlight ? t.accent : t.muted)
            .child(label),
        )
        .when(Boolean(note), (el) =>
          el.child(
            div()
              .min_w(0)
              .truncate()
              .text_color(highlight ? t.accent : t.dim)
              .child(`· ${note}`),
          ),
        ),
    )
    .child(control)
    .when(Boolean(hint), (el) => el.child(div().text_size(TYPE.small).text_color(t.dim).child(hint)));
}

/**
 * A section of the settings panel: its heading, then its fields.
 * @param {object} t The theme.
 * @param {string} title The heading.
 * @param {object[]} children The fields.
 * @returns {object} The section.
 */
export function Section(t, title, children) {
  return v_flex()
    .w_full()
    .gap(10)
    .child(div().text_size(TYPE.small).font_semibold().text_color(t.dim).child(title.toUpperCase()))
    .children(children.filter(Boolean));
}

/**
 * The frame both panels share: a column filling the edit pane, its header, a body that scrolls
 * and a footer.
 * @param {object} t The theme.
 * @param {string} id A unique element id.
 * @param {object} header The header row.
 * @param {object[]} body What scrolls.
 * @param {object | null} footer The footer, or null.
 * @returns {object} The panel.
 */
export function PanelFrame(t, id, header, body, footer) {
  return v_flex()
    .id(id)
    .size_full()
    .min_h(0)
    .bg(t.background)
    .child(
      h_flex().flex_none().px(14).pt(12).pb(10).gap(8).items_start().border_b_1().border_color(t.border).child(header),
    )
    .child(v_flex().id(`${id}-body`).flex_1().min_h(0).overflow_y_scrollbar().px(14).py(12).gap(14).children(body))
    .when(Boolean(footer), (el) =>
      el.child(
        h_flex().flex_none().px(14).py(10).gap(6).items_center().border_t_1().border_color(t.border).child(footer),
      ),
    );
}

/**
 * The Filter field's dropdown trigger (DashFilters, the filter picker): the filter's name, a lock
 * before one of Alp's, and an arrow. A Tab stop: Enter or Space opens it.
 * @param {object} t The theme.
 * @param {string} id A unique element id.
 * @param {{ label: string, open: boolean, onToggle(cx: object): void, highlight?: boolean,
 *   locked?: boolean, dim?: boolean, focus?: object | null }} options `highlight` frames it in the
 *   accent (the field to set first); `dim` draws the label as a prompt ("Pick a filter"); `focus`
 *   is a focus handle that gives it the keyboard.
 * @returns {object} The trigger.
 */
export function FilterTrigger(
  t,
  id,
  { label, open, onToggle, highlight = false, locked = false, dim = false, focus = null },
) {
  const press = (cx) => {
    cx.stop_propagation();
    onToggle(cx);
  };
  return h_flex()
    .id(id)
    .flex_1()
    .min_w(0)
    .h(28)
    .px(8)
    .gap(6)
    .items_center()
    .rounded(6)
    .border_1()
    .border_color(open || highlight ? t.accent : t.input)
    .bg(t.background)
    .cursor_pointer()
    .tab_index(0)
    .focus((style) => style.border_color(t.accent))
    .when(Boolean(focus), (el) => el.track_focus(focus))
    .on_click((_event, cx) => press(cx))
    .on_key_down(pressOnKey(press))
    .when(locked, (el) => el.child(svg(ICONS.lock).size(11).flex_none().text_color(t.dim)))
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_size(TYPE.body)
        .text_color(dim ? t.dim : t.foreground)
        .child(label),
    )
    .child(
      div()
        .flex_none()
        .text_size(TYPE.small)
        .text_color(t.dim)
        .child(open ? "▲" : "▼"),
    );
}

/**
 * The Filter picker's open list (DashFilters): Find a filter, then Alp's filters (each with a
 * lock, and "edited" when changed), then yours, each row with "Used by N widgets" and a ✓ on the
 * one picked, then "+ New filter…". Only the kinds the widget or view can draw are in `groups`
 * (filter-picker.js `pickerGroups`); with more than one kind, each row says its kind.
 * @param {object} t The theme.
 * @param {string} id A unique element id prefix.
 * @param {{ groups: object[], find?: object | null, onPick(id: string, cx: object): void,
 *   onNew?: (cx: object) => void }} options `find` is the Find field, drawn first; `onNew`
 *   draws "+ New filter…".
 * @returns {object} The list.
 */
export function FilterMenu(t, id, { groups, find = null, onPick, onNew }) {
  const kinds = new Set(groups.flatMap((group) => group.rows.map((row) => row.returns)));
  const row = (entry) =>
    h_flex()
      .id(`${id}-${entry.id}`)
      .w_full()
      .h(26)
      .px(6)
      .gap(6)
      .items_center()
      .rounded(5)
      .cursor_pointer()
      .tab_index(0)
      .bg(entry.current ? t.selected : t.background)
      .hover((style) => style.bg(t.hover))
      .focus((style) => style.bg(t.hover))
      .on_click((_event, cx) => {
        cx.stop_propagation();
        onPick(entry.id, cx);
      })
      .on_key_down(pressOnKey((cx) => onPick(entry.id, cx)))
      .child(
        div()
          .flex_none()
          .w(11)
          .when(entry.locked, (el) => el.child(svg(ICONS.lock).size(10).text_color(t.dim))),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(TYPE.body)
          .text_color(entry.current ? t.accent : t.foreground)
          .child(entry.name),
      )
      .when(entry.edited, (el) =>
        el.child(div().flex_none().text_size(TYPE.small).text_color(warningColor(t)).child("edited")),
      )
      .when(kinds.size > 1, (el) =>
        el.child(
          div()
            .flex_none()
            .px(4)
            .rounded(3)
            .bg(t.canvas)
            .text_size(TYPE.small)
            .text_color(t.dim)
            .child(RETURNS_LABELS[entry.returns] ?? entry.returns),
        ),
      )
      .when(entry.current, (el) => el.child(div().flex_none().text_size(TYPE.small).text_color(t.accent).child("✓")))
      .child(div().flex_none().text_size(TYPE.small).text_color(t.dim).child(entry.usedLabel));
  return v_flex()
    .id(`${id}-list`)
    .w_full()
    .p(4)
    .gap(2)
    .rounded(7)
    .border_1()
    .border_color(t.border)
    .bg(t.background)
    .when(Boolean(find), (el) => el.child(div().pb(2).child(find)))
    .when(!groups.length, (el) =>
      el.child(div().px(6).py(4).text_size(TYPE.small).text_color(t.dim).child("No filter matches.")),
    )
    .children(
      groups.map((group) =>
        v_flex()
          .w_full()
          .gap(1)
          .child(
            div()
              .px(6)
              .pt(6)
              .pb(2)
              .text_size(TYPE.small)
              .font_semibold()
              .text_color(t.dim)
              .child(group.label.toUpperCase()),
          )
          .children(group.rows.map(row)),
      ),
    )
    .when(Boolean(onNew), (el) =>
      el.child(
        h_flex()
          .id(`${id}-new`)
          .w_full()
          .h(26)
          .mt(2)
          .px(6)
          .gap(6)
          .items_center()
          .rounded(5)
          .border_t_1()
          .border_color(t.border)
          .cursor_pointer()
          .tab_index(0)
          .text_size(TYPE.body)
          .text_color(t.accent)
          .hover((style) => style.bg(t.hover))
          .focus((style) => style.bg(t.hover))
          .on_click((_event, cx) => {
            cx.stop_propagation();
            onNew(cx);
          })
          .on_key_down(pressOnKey((cx) => onNew(cx)))
          .child("+ New filter…"),
      ),
    );
}

/**
 * Where a new filter's search goes once Save is pressed (DashFilters, New filter…): **Save as
 * filter**, with a name, joins Your filters and the widget or view points at it; **Use only
 * here** keeps the search on it, as a search is stored today. Two cards, one picked.
 * @param {object} t The theme.
 * @param {string} id A unique element id prefix.
 * @param {{ mode: "save" | "here", onMode(mode: "save" | "here", cx: object): void, nameField: object,
 *   here?: string }} options `nameField` is the name's text field, shown under Save as filter;
 *   `here` the line under Use only here.
 * @returns {object} The cards.
 */
export function SaveChoice(t, id, { mode, onMode, nameField, here = "Stays on this widget, as a search does today." }) {
  const card = (key, title, line, extra) => {
    const on = mode === key;
    return v_flex()
      .id(`${id}-${key}`)
      .w_full()
      .p(8)
      .gap(5)
      .rounded(7)
      .border_1()
      .border_color(on ? t.accent : t.border)
      .bg(on ? t.selected : t.background)
      .cursor_pointer()
      .tab_index(0)
      .on_click((_event, cx) => {
        cx.stop_propagation();
        if (!on) onMode(key, cx);
      })
      .on_key_down(pressOnKey((cx) => !on && onMode(key, cx)))
      .child(
        h_flex()
          .gap(7)
          .items_center()
          .child(
            h_flex()
              .flex_none()
              .size(12)
              .items_center()
              .justify_center()
              .rounded_full()
              .border_1()
              .border_color(on ? t.accent : t.input)
              .when(on, (el) => el.child(div().size(6).rounded_full().bg(t.accent))),
          )
          .child(div().text_size(TYPE.body).font_medium().text_color(t.foreground).child(title)),
      )
      .when(on && Boolean(extra), (el) => el.child(extra))
      .child(div().text_size(TYPE.small).text_color(t.dim).child(line));
  };
  return v_flex()
    .w_full()
    .gap(6)
    .child(card("save", "Save as filter", "Joins Your filters. Any widget or view can pick it.", nameField))
    .child(card("here", "Use only here", here, null));
}

/**
 * A size as the panels write it.
 * @param {{ w: number, h: number }} size The size.
 * @returns {string} Such as "2×3".
 */
const sized = ({ w, h }) => `${w}×${h}`;

/** A sketch's size (DashToday's `.th`), and the room inside its border and padding. */
const SKETCH = { w: 52, h: 34, pad: 5 };
const SKETCH_INNER = SKETCH.w - 2 * SKETCH.pad - 2;

/**
 * A sketch's colour role as the theme's colour (widget-edit.js `sketchOf` names them).
 * @param {object} t The theme.
 * @param {string | undefined} role The role; missing is a plain line's.
 * @returns {string} The colour.
 */
function sketchColor(t, role) {
  switch (role) {
    case "accent":
      return t.accent;
    case "done":
      return t.done;
    case "blocked":
      return t.blocked;
    case "warning":
      return warningColor(t);
    case "working":
      return t.working;
    case "cyan":
      return t.ansi6 ?? t.accent;
    case "blue":
      return t.ansi4 ?? t.working;
    case "fg":
      return t.foreground;
    default:
      return t.dim;
  }
}

/**
 * One row of a sketch (see widget-edit.js `sketchOf`).
 * @param {object} t The theme.
 * @param {object} row The row.
 * @returns {object} The row drawn.
 */
function sketchRow(t, row) {
  const px = (part) => Math.max(2, Math.round(part * SKETCH_INNER));
  const line = (part, color) => div().flex_none().w(px(part)).h(3).rounded(2).bg(color);
  if (row.digit !== undefined) {
    return div()
      .flex_none()
      .h(11)
      .line_height(11)
      .text_size(11)
      .font_semibold()
      .text_color(sketchColor(t, row.color))
      .child(row.digit);
  }
  if (row.bar) {
    return h_flex()
      .flex_none()
      .h(3)
      .rounded(2)
      .overflow_hidden()
      .children(row.bar.map((part) => div().flex_none().w(px(part.w)).h(3).bg(sketchColor(t, part.color))));
  }
  if (row.progress !== undefined) {
    return div()
      .flex_none()
      .relative()
      .w_full()
      .h(4)
      .rounded(2)
      .bg(t.border)
      .when(row.progress > 0, (el) =>
        el.child(div().absolute().left(0).top(0).h(4).w(px(row.progress)).rounded(2).bg(sketchColor(t, row.color))),
      );
  }
  if (row.cells) {
    return h_flex()
      .flex_none()
      .gap(3)
      .children(row.cells.map((part, index) => line(part, index ? t.border : t.dim)));
  }
  if (row.strip) {
    return h_flex()
      .flex_none()
      .gap(2)
      .children(row.strip.map((color) => div().flex_none().size(4).rounded(1).bg(sketchColor(t, color))));
  }
  if (row.dot) {
    return h_flex()
      .flex_none()
      .gap(4)
      .items_center()
      .child(div().flex_none().size(6).rounded_full().bg(sketchColor(t, row.dot)))
      .child(line(row.line ?? 0.5, t.dim));
  }
  const lead = (() => {
    const color = sketchColor(t, row.color ?? "line");
    switch (row.lead) {
      case "dot":
        return div().flex_none().size(4).rounded_full().bg(color);
      case "ring":
        return div().flex_none().size(5).rounded_full().border_1().border_color(color);
      case "face":
        return div().flex_none().size(5).rounded_full().bg(t.muted);
      case "box":
        return div().flex_none().size(5).rounded(1).border_1().border_color(t.dim);
      case "boxOn":
        return div().flex_none().size(5).rounded(1).bg(t.accent);
      default:
        return null;
    }
  })();
  return h_flex()
    .flex_none()
    .w_full()
    .gap(3)
    .items_center()
    .when(Boolean(lead), (el) => el.child(lead))
    .child(line(row.line * (lead ? 0.8 : 1) * (row.tag ? 0.75 : 1), t.dim))
    .when(Boolean(row.tag), (el) =>
      el.child(div().flex_1()).child(div().flex_none().w(8).h(3).rounded(2).bg(sketchColor(t, row.tag))),
    );
}

/**
 * The small drawing of a widget beside its type in Add widget (DashToday's `.th`): lines for a
 * list, a big number over a bar for a number, and so on.
 * @param {object} t The theme.
 * @param {object[]} rows The drawing's rows, from widget-edit.js `sketchOf`.
 * @param {{ faded?: boolean }} [options] `faded` draws a type that can't be added here.
 * @returns {object} The sketch, 52×34.
 */
function Sketch(t, rows, { faded = false } = {}) {
  return (
    v_flex()
      .flex_none()
      .w(SKETCH.w)
      .h(SKETCH.h)
      .p(SKETCH.pad)
      .gap(3)
      .rounded(5)
      .border_1()
      .border_color(t.border)
      .bg(t.canvas)
      .overflow_hidden()
      .when(faded, (el) => el.opacity(0.45))
      // Number sketches sit their number on top; lists spread their lines down the frame.
      .when(rows.length < 4, (el) => el.justify_center())
      .children(rows.map((row) => sketchRow(t, row)))
  );
}

/** The tag Add widget shows after a type that reads one workspace, or is the account's or optional. */
const TYPE_TAGS = { milestone: "Workspace", action: "Workspace", repoList: "Account", today: "Optional" };

/**
 * The Add widget drawer (DashFilters): the eight types, lists first and then numbers, each a row
 * with its sketch, one line on what it shows (and how many the layout has, "2 here"), the size it
 * lands at and Add. Nothing opens under a type: Add puts the type on the grid with a filter that
 * works (widget-edit.js `newWidget`), and the caller opens its settings at Filter. "Find a type"
 * narrows the eight. Any type can be added again, except Today, once per view. It stays open
 * while you add several.
 * @param {{ id: string, t?: object, layout: object[], scope: "*" | string | object, config: object,
 *   query: string, onQuery(text: string, cx: object): void, onAdd(widget: object, cx: object): void,
 *   onClose(cx: object): void, viewName?: string, added?: string | null }} props `query` is the
 *   search's text; `onAdd` gets an unplaced widget (no `id`, at 0,0) from `newWidget`.
 *   `viewName`: the Dashboard view it adds to ("Overview" by default); `added`: the type just
 *   added, which says "Added ✓".
 * @returns {object} The drawer.
 */
export function AddWidgetPanel({
  id,
  t = theme(),
  viewName = "Overview",
  layout,
  scope,
  query,
  onQuery,
  onAdd,
  onClose,
  added = null,
}) {
  const findId = `${id}-find`;
  let find = fields.get(findId);
  // A field whose text isn't the search shown is left from an earlier opening (closed some other
  // way than × or Esc) or from another copy of the mod: this panel makes its own.
  if (find && !sameText(find.state, query ?? "")) {
    fields.delete(findId);
    find = null;
  }
  if (find) find.handlers = { change: (text, cx) => onQuery?.(text, cx) };
  const close = (cx) => {
    dropField(findId, cx);
    onClose?.(cx);
  };
  const listed = findTypes(query ?? "");

  /** One type's row: its sketch, name and tag, what it shows and "N here", its size, then Add. */
  const typeRow = (type) => {
    const spec = TYPES[type];
    const here = hereCount(layout, type);
    const tag = TYPE_TAGS[type];
    const blocked = !canAdd(layout, type);
    const add = (cx) => onAdd?.(newWidget(type), cx);
    return h_flex()
      .id(`${id}-t-${type}`)
      .w_full()
      .px(8)
      .py(7)
      .gap(10)
      .items_center()
      .rounded(7)
      .hover((style) => style.bg(t.hover))
      .child(Sketch(t, sketchOf(type), { faded: blocked }))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(
                div()
                  .flex_none()
                  .text_size(TYPE.cardTitle)
                  .font_semibold()
                  .text_color(blocked ? t.dim : t.foreground)
                  .child(spec.label),
              )
              .when(Boolean(tag), (el) =>
                el.child(
                  div().flex_none().px(5).rounded(4).bg(t.canvas).text_size(TYPE.small).text_color(t.dim).child(tag),
                ),
              ),
          )
          .child(div().truncate().text_size(TYPE.small).text_color(t.dim).child(typeSummary(type, here))),
      )
      .child(
        div()
          .flex_none()
          .px(5)
          .rounded(4)
          .bg(t.canvas)
          .text_size(TYPE.small)
          .text_color(t.muted)
          .child(sized(spec.sizes.default)),
      )
      .when(added === type && !blocked, (el) =>
        el.child(div().flex_none().text_size(TYPE.small).text_color(t.done).child("Added ✓")),
      )
      .child(
        blocked
          ? div()
              .id(`${id}-once-${type}`)
              .flex_none()
              .text_size(TYPE.small)
              .text_color(t.dim)
              .tooltip("Today shows once per view, and this one has it")
              .child("Once per view")
          : Button(t, `${id}-add-${type}`, "Add", add, {
              tooltip: `Add a ${spec.label} at ${sized(spec.sizes.default)}`,
            }),
      );
  };

  const header = [
    v_flex()
      .flex_1()
      .min_w(0)
      .gap(2)
      .child(div().text_size(TYPE.heading).font_semibold().text_color(t.foreground).child("Add widget"))
      .child(
        div()
          .truncate()
          .text_size(TYPE.small)
          .text_color(t.dim)
          .child(`to ${viewName} · ${scopeName(scope)}`),
      ),
    IconButton(`${id}-close`, ICONS.close, (cx) => close(cx), { tooltip: "Close (Esc)", label: "Close" }),
  ];
  const groups = TYPE_GROUPS.map((group) => {
    const types = listed.filter((type) => group.types.includes(type));
    if (!types.length) return null;
    return v_flex()
      .w_full()
      .gap(2)
      .child(div().px(8).pb(2).text_size(TYPE.small).font_semibold().text_color(t.dim).child(group.label.toUpperCase()))
      .children(types.map(typeRow));
  }).filter(Boolean);
  const body = [
    TextField(t, findId, find?.state ?? null, {
      text: query ?? "",
      placeholder: "Find a type",
      onStale: () => fields.delete(findId),
      onMount: (cx) =>
        mountField(
          findId,
          {
            value: query ?? "",
            placeholder: "Find a type",
            focus: true,
            handlers: { change: (text, cx) => onQuery?.(text, cx) },
          },
          cx,
        ),
    }),
    ...(groups.length
      ? groups
      : [div().px(8).text_size(TYPE.small).text_color(t.dim).child(`No type is called "${query}".`)]),
    div()
      .px(8)
      .text_size(TYPE.small)
      .text_color(t.dim)
      .child(
        "A new widget lands in the first free spot where it fits, with a filter that works, and its settings open at Filter. Any type can be added again; Today once per view.",
      ),
  ];
  return PanelFrame(t, id, h_flex().w_full().gap(8).items_start().children(header), body, null).on_key_down(
    (event, cx) => {
      if (event.key !== "escape") return;
      cx.stop_propagation();
      close(cx);
    },
  );
}

/** Each Show option's choices, by type (DashTypes, "Each type's own settings"). */
const PR_COLUMNS = [
  { value: "review", label: "Review decision" },
  { value: "checks", label: "Checks" },
  { value: "author", label: "Author" },
  { value: "repo", label: "Repo" },
  { value: "age", label: "Age" },
];
const ISSUE_ROWS = [
  { value: "faces", label: "Faces" },
  { value: "pr", label: "Linked PR" },
  { value: "type", label: "Type" },
  { value: "priority", label: "Priority" },
  { value: "since", label: "Time in status" },
];
const REPO_COLUMNS = [
  { value: "issues", label: "Issues" },
  { value: "prs", label: "PRs" },
  { value: "checks", label: "Checks" },
  { value: "pushed", label: "Pushed" },
  { value: "local", label: "Local" },
];
const TODAY_SECTIONS = [
  { value: "todos", label: "Todos" },
  { value: "prs", label: "PRs" },
  { value: "issues", label: "Issues" },
];
const WORKFLOW_EVENTS = [
  { value: "schedule", label: "schedule" },
  { value: "push", label: "push" },
  { value: "workflow_dispatch", label: "workflow_dispatch" },
  { value: "pull_request", label: "pull_request" },
];
const BREAKDOWNS = [
  { value: null, label: "None" },
  { value: "field", label: "Issue field" },
  { value: "labelPrefix", label: "Label prefix" },
  { value: "status", label: "Board status" },
  { value: "reviewDecision", label: "Review decision" },
  { value: "assignee", label: "Assignee" },
];

/** The text fields a settings panel has, by key: what each shows from the draft. */
const FIELD_KEYS = [
  "name",
  "query",
  "labelMatch",
  "filter",
  "workflow",
  "branch",
  "jobs",
  "title",
  "line",
  "field",
  "prefix",
  "redWhen",
  "excludeTypes",
  "labels",
  "featureTypes",
  "priorities",
  "find",
  "filterName",
];

/** The fields' placeholders. */
const PLACEHOLDERS = {
  query: "A GitHub search, such as is:issue is:open label:bug",
  labelMatch: "Part of a label's name, such as customer",
  filter: "Such as milestone:@next assignee:@me",
  workflow: "nightly.yml",
  branch: "main",
  jobs: "Every job; or names, comma-separated",
  title: "A milestone's title, such as v2.5",
  line: "The widget's own words",
  field: "Priority",
  prefix: "area/",
  redWhen: "P0, Blocker",
  excludeTypes: "None; or issue types, such as Epic, Story",
  labels: "None; or labels, such as product-prioritized",
  featureTypes: "Epic, Story, Improvement",
  priorities: "Blocker, Critical, Major, Minor",
  find: "Find a filter",
  filterName: "Name it, such as Stale PRs",
};

/**
 * A widget's settings panel (DashTypes, DashFilters): Name (the filter's until you rename it;
 * clearing it brings that back), then for a PR list, Issue list, Count card or Statistics card the
 * Filter field and its picker (Alp's filters, yours, New filter…) with "Edit filter" beside it,
 * and for the others their Source (a workflow's repo, file, branch, events and jobs; a milestone's
 * workspace and pick), Show (the type's own options), the size limits, and Change type…. It edits
 * a draft copy: nothing is saved until Save. On All repos, a widget that needs a workspace shows
 * the Workspace field first, in the accent; a widget just added opens at Filter.
 */
export class WidgetSettings {
  /**
   * Starts editing a copy of a widget.
   * @param {object} widget The widget, as the layout has it.
   * @param {{ config: object, scope: "*" | string | object, layout?: object[],
   *   milestones?: (workspace: string) => string[], filters?: object[], focus?: "filter" | null }} options
   *   The settings, the layout's scope, and optionally the layout (Change type… offers Today only
   *   when it has none), the open milestones of a workspace by due date (the Milestone pick lists
   *   them), the stored filters (the settings' `filters` by default), and "filter" to open at the
   *   Filter field (a widget just added).
   */
  constructor(widget, { config, scope, layout = [], milestones, filters, focus = null } = {}) {
    this.original = copy(widget);
    this.draft = copy(widget);
    this.config = config;
    this.scope = scope;
    this.layout = layout;
    this.milestones = milestones ?? null;
    /** The stored filters (the settings' `filters`): the Filter picker's library. */
    this.stored = filters ?? config?.filters ?? [];
    /** The dropdown open: "workspace", "filter", or null. */
    this.open = null;
    /** The Filter picker's Find text. */
    this.find = "";
    /** New filter… under way: `{ mode: "save" | "here" }`, its search the draft's own source; else null. */
    this.making = null;
    /** The name Save as filter gives the new filter. */
    this.newName = "";
    /** Whether Save found Save as filter's name empty: the field turns accent. */
    this.nameWanted = false;
    /** Whether the panel opened at Filter: the field is in the accent and takes the keyboard. */
    this.focusFilter = focus === "filter";
    /** The Filter trigger's focus handle, made at the first layout when the panel opens at Filter. */
    this.filterHandle = null;
    /** Whether Change type… shows its types. */
    this.changing = false;
    /** The text fields by key, once made (see `ensureInputs`). */
    this.inputs = null;
    try {
      this.ensureInputs(null);
    } catch {
      // Made in a render: the panel's first layout makes them.
    }
  }

  /**
   * The source kind the draft edits: its source's (a saved filter's, as it resolves), or with no
   * source its type's first.
   * @returns {string}
   */
  kind() {
    const source = this.draft.source;
    if (savedFilterId(source)) return sourceOf(this.draft, this.stored)?.kind ?? TYPES[this.draft.type].sources[0];
    return source?.kind ?? TYPES[this.draft.type].sources[0];
  }

  /**
   * Whether the widget's name is its own: typed, and not the one it would have anyway.
   * @returns {boolean}
   */
  renamed() {
    const own = String(this.draft.name ?? "").trim();
    return Boolean(own) && own !== defaultName(this.draft, this.stored);
  }

  /**
   * The name the widget has while it isn't renamed: its filter's, "New filter" (or the name being
   * typed) while Save as filter makes one, else its preset's or its type's.
   * @returns {string}
   */
  fallbackName() {
    if (this.making?.mode === "save") return this.newName.trim() || "New filter";
    return defaultName(this.draft, this.stored);
  }

  /**
   * Points the draft at a saved filter, from the picker. A name that follows the filter follows
   * the new one; New filter… stops.
   * @param {string} id The filter.
   * @returns {void}
   */
  pickFilter(id) {
    const renamed = this.renamed();
    this.draft.source = { filter: id };
    delete this.draft.preset;
    if (!renamed) delete this.draft.name;
    this.making = null;
    this.open = null;
    this.find = "";
    this.focusFilter = false;
    this.syncInputs();
  }

  /**
   * New filter…: the draft gets a search of its own to edit with chips, the raw search and Where,
   * starting from what the widget shows now, and Save as filter is picked.
   * @returns {void}
   */
  startNewFilter() {
    const now = savedFilterId(this.draft.source) ? sourceOf(this.draft, this.stored) : this.draft.source;
    const renamed = this.renamed();
    this.draft.source =
      now && (now.kind === "search" || now.kind === "board")
        ? copy(now)
        : emptySource(TYPES[this.draft.type].sources[0], this.scope);
    delete this.draft.preset;
    if (!renamed) delete this.draft.name;
    this.making = { mode: "save" };
    this.newName = "";
    this.nameWanted = false;
    this.open = null;
    this.find = "";
    this.focusFilter = false;
    this.syncInputs();
  }

  /**
   * Takes the stored filters after a write elsewhere (the filter editor saved, duplicated or
   * removed one), so the picker and the names show it.
   * @param {object[]} stored The stored filters.
   * @returns {void}
   */
  takeFilters(stored) {
    this.stored = stored ?? [];
    this.syncInputs();
  }

  /**
   * Save as filter, as the panel's Save runs it: the draft's own search becomes one of your
   * filters (handed to `onSaveFilters` to be written) and the draft points at it.
   * @param {((stored: object[], cx: object) => void) | undefined} onSaveFilters Writes the filters.
   * @param {object} cx The context.
   * @returns {boolean} False when the name is empty: the field turns accent and nothing is saved.
   */
  commitNewFilter(onSaveFilters, cx) {
    const name = this.newName.trim();
    if (!name) {
      this.nameWanted = true;
      cx.notify();
      return false;
    }
    const base = filterFromSource(cleanWidget(this.draft).source, name, this.draft.type);
    if (!base) {
      this.nameWanted = true;
      cx.notify();
      return false;
    }
    const id = base.id ?? newFilterId(this.stored);
    const stored = saveFilter(this.stored, { ...base, id });
    this.stored = stored;
    this.draft.source = { filter: id };
    this.making = null;
    onSaveFilters?.(stored, cx);
    return true;
  }

  /**
   * The draft's source, or an empty one of its kind for a Blank (not written until edited).
   * @returns {object}
   */
  source() {
    return this.draft.source ?? emptySource(this.kind(), this.scope);
  }

  /**
   * Changes the draft's source.
   * @param {object} patch The fields to change.
   * @returns {void}
   */
  setSource(patch) {
    this.draft.source = { ...this.source(), ...patch };
  }

  /**
   * The draft's Show options, its type's defaults filled in.
   * @returns {object}
   */
  show() {
    return { ...copy(TYPES[this.draft.type].showDefaults), ...this.draft.show };
  }

  /**
   * Changes the draft's Show options.
   * @param {object} patch The options to change.
   * @returns {void}
   */
  setShow(patch) {
    this.draft.show = { ...this.show(), ...patch };
  }

  /**
   * What a text field shows from the draft.
   * @param {string} key The field's key.
   * @returns {string}
   */
  display(key) {
    const source = this.source();
    const show = this.show();
    switch (key) {
      case "name":
        return this.draft.name ?? this.fallbackName();
      case "find":
        return this.find;
      case "filterName":
        return this.newName;
      case "query":
        return source.query ?? "";
      case "labelMatch":
        return source.labelMatch ?? "";
      case "filter":
        return savedFilterId(source) ? "" : (source.filter ?? "");
      case "workflow":
        return source.workflow ?? "";
      case "branch":
        return source.branch ?? "";
      case "jobs":
        return (source.checks ?? [])
          .map((check) => (typeof check === "string" ? check : (check.job ?? check.name)))
          .join(", ");
      case "title":
        return source.pick && source.pick !== "next" ? source.pick : "";
      case "line":
        return show.line ?? "";
      case "field":
        return show.by?.kind === "field" ? (show.by.field ?? "") : "";
      case "prefix":
        return show.by?.kind === "labelPrefix" ? (show.by.prefix ?? "") : "";
      case "redWhen":
        return (show.redWhen ?? []).join(", ");
      case "excludeTypes":
        return (show.excludeTypes ?? []).join(", ");
      case "labels":
        return (show.labels ?? []).join(", ");
      case "featureTypes":
        return (show.featureTypes ?? DEFAULT_FEATURE_TYPES).join(", ");
      case "priorities":
        return (show.priorities ?? DEFAULT_PRIORITIES).join(", ");
      default:
        return "";
    }
  }

  /**
   * Takes what a text field holds into the draft. Text the draft already shows is no edit, so a
   * field set from the draft doesn't write back (a named job stays as it was).
   * @param {string} key The field's key.
   * @param {string} text The field's text.
   * @returns {void}
   */
  fromInput(key, text) {
    if (text === this.display(key)) return;
    switch (key) {
      case "name":
        this.draft.name = text;
        break;
      case "find":
        this.find = text;
        break;
      case "filterName":
        this.newName = text;
        this.nameWanted = false;
        // The name follows the one being typed until the widget is renamed.
        if (!this.renamed() && this.inputs && this.inputs.name.value() !== this.fallbackName()) {
          delete this.draft.name;
          this.inputs.name.set_value(this.fallbackName());
        }
        break;
      case "query":
      case "labelMatch":
      case "filter":
      case "workflow":
      case "branch":
        this.setSource({ [key]: text });
        break;
      case "jobs":
        this.setSource({ checks: splitList(text) });
        break;
      case "title":
        if (text.trim()) this.setSource({ pick: text.trim() });
        break;
      case "line":
        this.setShow({ line: text.trim() || null });
        break;
      case "field":
        this.setShow({ by: { kind: "field", field: text.trim() } });
        break;
      case "prefix":
        this.setShow({ by: { kind: "labelPrefix", prefix: text } });
        break;
      case "redWhen":
        this.setShow({ redWhen: splitList(text) });
        break;
      case "excludeTypes": {
        const types = splitList(text);
        this.setShow({ excludeTypes: types.length ? types : null });
        break;
      }
      case "labels":
      case "featureTypes":
        this.setShow({ [key]: splitList(text) });
        break;
      case "priorities": {
        const priorities = splitList(text);
        this.setShow({ priorities: priorities.length ? priorities : null });
        break;
      }
    }
  }

  /**
   * Makes the text fields, once: in the constructor when it runs in an event handler, else at the
   * panel's first layout.
   * @param {object | null} cx The event's context, to redraw; null in the constructor.
   * @returns {void}
   * @throws {Error} When Herdr refuses to make a field here (in a render).
   */
  ensureInputs(cx) {
    if (this.inputs) return;
    const inputs = {};
    for (const key of FIELD_KEYS) {
      const state = InputState.new({
        placeholder: PLACEHOLDERS[key] ?? "The filter's name",
        value: this.display(key),
      });
      state.on("change", (_event, cx) => {
        this.fromInput(key, state.value());
        cx.notify();
      });
      inputs[key] = state;
    }
    this.inputs = inputs;
    cx?.notify();
  }

  /**
   * Sets every text field from the draft, after a change that isn't typing (a chip, Reset,
   * Change type…).
   * @returns {void}
   */
  syncInputs() {
    if (!this.inputs) return;
    for (const key of FIELD_KEYS) {
      const want = this.display(key);
      if (this.inputs[key].value() !== want) this.inputs[key].set_value(want);
    }
  }

  /**
   * Lets go of the text fields, once Save or Cancel closes the panel: they are freed a moment
   * later, and a panel drawn again makes new ones.
   * @param {object} cx The event's context.
   * @returns {void}
   */
  release(cx) {
    releaseLater(Object.values(this.inputs ?? {}), cx);
    this.inputs = null;
    try {
      this.filterHandle?.release?.();
    } catch {
      // Already freed.
    }
    this.filterHandle = null;
  }

  /**
   * Gives the Filter trigger the keyboard once, at the panel's first layout, when it opened at
   * Filter (a widget just added).
   * @param {object} cx The layout event's context.
   * @returns {void}
   */
  ensureFocus(cx) {
    if (!this.focusFilter || this.filterHandle) return;
    try {
      this.filterHandle = cx.focus_handle();
    } catch {
      return;
    }
    // Tracked from the next frame on. Kept: a dropped task wouldn't fire.
    this.focusTask = cx.timer?.after?.(40, () => {
      try {
        this.filterHandle?.focus();
      } catch {
        // Freed meanwhile.
      }
    });
    cx.notify();
  }

  /**
   * The widget as Save would write it.
   * @returns {object}
   */
  widget() {
    return cleanWidget(this.draft, this.stored);
  }

  /**
   * Whether the draft changes the widget.
   * @returns {boolean}
   */
  changed() {
    return changedParts(this.original, this.draft, this.stored).length > 0;
  }

  /**
   * Takes a search the filter dialog saved for this widget into the draft (its board filter, for a
   * board source), so the panel shows it.
   * @param {string} text The search.
   * @returns {void}
   */
  takeSearch(text) {
    this.setSource({ [this.kind() === "board" ? "filter" : "query"]: text });
    this.syncInputs();
  }

  /**
   * A text field of the panel.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {string} key The field's key.
   * @param {{ highlight?: boolean }} [options]
   * @returns {object}
   */
  text(t, id, key, { highlight = false } = {}) {
    return TextField(t, `${id}-in-${key}`, this.inputs?.[key] ?? null, {
      text: this.display(key),
      placeholder: PLACEHOLDERS[key] ?? "",
      highlight,
      onMount: (cx) => this.ensureInputs(cx),
      onStale: () => {
        this.inputs = null;
      },
    });
  }

  /**
   * The Workspace field: "This workspace" on a workspace's layout, then a dropdown of the
   * workspaces the source can read.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {{ label: string, current: string | null | "shown", choices: string[], allLabel?: string,
   *   highlight: boolean, onPick(value: "shown" | "all" | string, cx: object): void, all?: boolean }} options
   *   `current`: "shown" for the shown workspace, "all" for every repo in scope, a name, or null
   *   for none picked yet; `all` offers "All repos".
   * @returns {object}
   */
  workspaceField(t, id, { label, current, choices, highlight, onPick, all = false }) {
    const shown = scopeWorkspace(this.scope, this.config);
    const named = current && current !== "shown" && current !== "all" ? current : null;
    const options = [];
    if (all)
      options.push({ value: "all", label: "All repos", tooltip: "Every repo in scope, as your lists do on All repos" });
    if (shown)
      options.push({ value: "shown", label: "This workspace", tooltip: `The workspace on show: ${shown.name}` });
    const gone = named && !choices.includes(named);
    options.push({
      value: named ?? "__pick",
      label: `${named ?? (shown ? "Another" : "Pick a workspace")} ▾`,
      tooltip: gone ? `No workspace named "${named}" in Settings` : "Pick a workspace",
    });
    const pills = Pills(
      t,
      `${id}-ws`,
      options,
      named ? named : current,
      (value, cx) => {
        if (value === "all" || value === "shown") {
          this.open = null;
          onPick(value, cx);
        } else this.open = this.open === "workspace" ? null : "workspace";
        cx.notify();
      },
      { highlight },
    );
    const list =
      this.open === "workspace"
        ? v_flex()
            .w_full()
            .p(4)
            .gap(1)
            .rounded(6)
            .border_1()
            .border_color(t.border)
            .bg(t.background)
            .when(!choices.length, (el) =>
              el.child(
                div().px(6).py(4).text_size(TYPE.small).text_color(t.dim).child("No workspace can feed this widget."),
              ),
            )
            .children(
              choices.map((name, index) =>
                h_flex()
                  .id(`${id}-ws-opt-${index}`)
                  .h(24)
                  .px(6)
                  .items_center()
                  .rounded(5)
                  .text_size(TYPE.body)
                  .text_color(name === named ? t.accent : t.foreground)
                  .cursor_pointer()
                  .hover((style) => style.bg(t.hover))
                  .on_click((_event, cx) => {
                    cx.stop_propagation();
                    this.open = null;
                    onPick(name, cx);
                    cx.notify();
                  })
                  .child(name),
              ),
            )
        : null;
    return Field(
      t,
      label,
      v_flex()
        .w_full()
        .gap(4)
        .child(pills)
        .when(Boolean(list), (el) => el.child(list)),
      {
        note: highlight ? (shown ? "pick one" : "needed on All repos") : gone ? "gone from Settings" : undefined,
        highlight: highlight || Boolean(gone),
      },
    );
  }

  /**
   * The Workspace field for a board, workflow or milestone source: its `workspace`, or the shown one.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {boolean} highlight Whether it is needed first.
   * @returns {object}
   */
  sourceWorkspace(t, id, highlight) {
    const source = this.source();
    const shown = scopeWorkspace(this.scope, this.config);
    return this.workspaceField(t, id, {
      label: "Workspace",
      current: source.workspace ?? (shown ? "shown" : null),
      choices: workspaceChoices(this.config, source.kind),
      highlight,
      onPick: (value) => {
        const next = { ...this.source() };
        if (value === "shown") delete next.workspace;
        else next.workspace = value;
        this.draft.source = next;
      },
    });
  }

  /**
   * Where a search looks: All repos, This workspace, or a picked one.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {boolean} highlight Whether it is needed first.
   * @returns {object}
   */
  whereField(t, id, highlight) {
    const where = whereOf(this.source(), this.scope);
    const shown = scopeWorkspace(this.scope, this.config);
    const current = where === "all" ? "all" : where === "workspace" ? (shown ? "shown" : null) : where.workspace;
    return this.workspaceField(t, id, {
      label: "Where",
      all: true,
      current,
      choices: workspaceChoices(this.config, "search"),
      highlight,
      onPick: (value) =>
        this.setSource({ where: value === "all" ? "all" : value === "shown" ? "workspace" : { workspace: value } }),
    });
  }

  /**
   * The Filter section (DashFilters): the Filter field, a dropdown of the filters this type can
   * draw (Alp's, yours, New filter…) with "Edit filter" beside it for a saved one; for a search of
   * the widget's own (or New filter… under way), its chips, raw search and Where under it, then
   * Save as filter or Use only here (or "Save as filter…" for one kept here).
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {{ onOpenFilter?: (widget: object, cx: object) => void, onEditFilter?: (id: string, cx: object) => void,
   *   wsFirst: boolean }} options
   * @returns {object[]}
   */
  filterFields(t, id, { onOpenFilter, onEditFilter, wsFirst }) {
    const type = this.draft.type;
    const label = sourceLabel(this.draft.source, this.stored);
    const making = Boolean(this.making);
    const filter = label.filter ?? null;
    const open = this.open === "filter";
    const missing = label.kind === "none" || label.kind === "gone";
    const toggle = (cx) => {
      this.open = open ? null : "filter";
      this.focusFilter = false;
      this.find = "";
      this.syncInputs();
      cx.notify();
    };
    const row = h_flex()
      .w_full()
      .gap(6)
      .items_center()
      .child(
        FilterTrigger(t, `${id}-filter`, {
          label: making ? "New filter" : label.label,
          open,
          onToggle: toggle,
          highlight: this.focusFilter || missing,
          locked: Boolean(filter?.builtin) && !making,
          dim: missing,
          focus: this.filterHandle,
        }),
      )
      .when(Boolean(filter) && !making && Boolean(onEditFilter), (el) =>
        el.child(
          Button(t, `${id}-edit-filter`, "Edit filter", (cx) => onEditFilter(filter.id, cx), {
            kind: "quiet",
            icon: ICONS.edit,
            tooltip: "Edit this filter: every widget and view on it changes",
          }),
        ),
      );
    const menu = open
      ? FilterMenu(t, `${id}-fm`, {
          groups: pickerGroups({
            stored: this.stored,
            type,
            config: this.config,
            query: this.find,
            current: savedFilterId(this.draft.source),
          }),
          find: this.text(t, id, "find"),
          onPick: (filterId, cx) => {
            this.pickFilter(filterId);
            cx.notify();
          },
          onNew: (cx) => {
            this.startNewFilter();
            cx.notify();
          },
        })
      : null;
    const used = filter ? usedBy(withStored(this.config, this.stored), filter.id).length : 0;
    const note = making
      ? "new"
      : filter
        ? filter.builtin
          ? isEdited(this.stored, filter.id)
            ? "Alp's · edited"
            : "Alp's"
          : "yours"
        : label.kind === "own"
          ? "own search"
          : label.kind === "gone"
            ? "its filter is gone"
            : this.focusFilter
              ? "pick one"
              : undefined;
    const parts = [
      Field(
        t,
        "Filter",
        v_flex()
          .w_full()
          .gap(4)
          .child(row)
          .when(Boolean(menu), (el) => el.child(menu)),
        {
          note,
          highlight: this.focusFilter || missing || making,
          hint:
            filter && !open && !making
              ? `${RETURNS_LABELS[filter.returns] ?? filter.returns} · ${usedLabel(used)}. Its search and Where are the filter's.`
              : label.kind === "gone"
                ? "Pick a filter in its settings: the one it had was removed."
                : undefined,
        },
      ),
    ];
    if (making || label.kind === "own") {
      parts.push(...this.kindFields(t, id, { onOpenFilter, wsFirst }));
      if (making) {
        parts.push(
          SaveChoice(t, `${id}-keep`, {
            mode: this.making.mode,
            onMode: (mode, cx) => {
              this.making = { mode };
              this.nameWanted = false;
              this.syncInputs();
              cx.notify();
            },
            nameField: this.text(t, id, "filterName", { highlight: this.nameWanted }),
          }),
        );
      } else {
        parts.push(
          h_flex().child(
            Button(
              t,
              `${id}-save-as`,
              "Save as filter…",
              (cx) => {
                this.making = { mode: "save" };
                this.newName = "";
                this.syncInputs();
                cx.notify();
              },
              { kind: "quiet", tooltip: "Keep this search in Your filters, for any widget or view" },
            ),
          ),
        );
      }
    }
    return parts;
  }

  /**
   * The Source section's fields: the Filter section for a type that takes a filter, else the
   * fields of the draft's kind (`kindFields`).
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {{ onOpenFilter?: (widget: object, cx: object) => void, onEditFilter?: (id: string, cx: object) => void,
   *   wsFirst: boolean }} options `wsFirst`: the Workspace field is drawn at the top of the panel instead.
   * @returns {object[]}
   */
  sourceFields(t, id, options) {
    return takesFilter(this.draft.type) ? this.filterFields(t, id, options) : this.kindFields(t, id, options);
  }

  /**
   * The fields for the draft's source kind: a search's chips, raw search and Where; a board's
   * workspace and filter; a workflow's; a milestone's.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {{ onOpenFilter?: (widget: object, cx: object) => void, wsFirst: boolean }} options
   *   `wsFirst`: the Workspace field is drawn at the top of the panel instead.
   * @returns {object[]}
   */
  kindFields(t, id, { onOpenFilter, wsFirst }) {
    const type = this.draft.type;
    const kinds = TYPES[type].sources;
    const kind = this.kind();
    const source = this.source();
    const parts = [];
    if (kinds.length > 1) {
      parts.push(
        Pills(
          t,
          `${id}-kind`,
          kinds.map((each) => ({ value: each, label: KIND_LABELS[each] })),
          kind,
          (value, cx) => {
            this.draft.source = value === "branches" ? { kind: value } : emptySource(value, this.scope);
            this.open = null;
            this.syncInputs();
            cx.notify();
          },
        ),
      );
    }
    const filterLink = onOpenFilter
      ? Button(t, `${id}-dialog`, "Edit in the filter dialog", (cx) => onOpenFilter(this.widget(), cx), {
          kind: "quiet",
          icon: ICONS.filter,
          tooltip: "The same filter dialog as the widget's funnel: chips, the search and a live count",
        })
      : null;
    if (kind === "search") {
      const query = source.query ?? "";
      const chips = searchChips(type, query);
      if (typeof source.labelMatch === "string") {
        parts.push(
          Field(t, "Label contains", this.text(t, id, "labelMatch"), {
            hint: "Counts open issues with a label whose name has this in it.",
          }),
        );
      } else {
        // Each chip turns one term of the search on or off, as in the card filter.
        const field = Field(
          t,
          "Search",
          v_flex()
            .w_full()
            .gap(6)
            .child(
              h_flex()
                .flex_wrap()
                .gap(2)
                .children(
                  chips.map((chip, index) =>
                    Toggle(
                      `${id}-chip-${index}`,
                      chip.label,
                      chip.on,
                      (cx) => {
                        this.setSource({ query: toggleTerm(this.source().query ?? "", chip.term) });
                        this.syncInputs();
                        cx.notify();
                      },
                      chip.term,
                    ),
                  ),
                ),
            )
            .child(this.text(t, id, "query", { highlight: !query.trim() })),
          { hint: "Chips and the raw GitHub search, as in the card filter. Tokens: {workspace}, {milestone}, @me." },
        );
        parts.push(field);
      }
      if (!wsFirst) parts.push(this.whereField(t, id, false));
      if (filterLink) parts.push(h_flex().child(filterLink));
    } else if (kind === "board") {
      if (!wsFirst) parts.push(this.sourceWorkspace(t, id, false));
      parts.push(
        Field(t, "Filter", this.text(t, id, "filter"), {
          hint: "In the Board's syntax: milestone:@next, no:milestone, assignee:@me, status:…",
        }),
      );
      if (filterLink) parts.push(h_flex().child(filterLink));
    } else if (kind === "workflow") {
      if (!wsFirst) parts.push(this.sourceWorkspace(t, id, false));
      parts.push(
        Field(t, "Workflow file", this.text(t, id, "workflow", { highlight: !source.workflow }), {
          hint: "In .github/workflows, such as deploy.yml",
        }),
      );
      parts.push(Field(t, "Branch", this.text(t, id, "branch")));
      parts.push(
        Field(
          t,
          "Counts when",
          Toggles(`${id}-ev`, WORKFLOW_EVENTS, source.events ?? [], (values, cx) => {
            this.setSource({ events: values });
            cx.notify();
          }),
          { hint: "The runs started by these events. None: schedule." },
        ),
      );
      parts.push(Field(t, "Jobs", this.text(t, id, "jobs"), { hint: "Left empty, every job counts." }));
    } else if (kind === "milestone") {
      if (!wsFirst) parts.push(this.sourceWorkspace(t, id, false));
      const shown = scopeWorkspace(this.scope, this.config);
      const wsName = source.workspace ?? shown?.name ?? null;
      const titles = wsName && this.milestones ? (this.milestones(wsName) ?? []) : [];
      const pick = source.pick ?? "next";
      const options = [
        { value: "next", label: "Next", tooltip: "The open milestone due soonest; moves on by itself" },
        ...titles.map((title) => ({ value: title, label: title })),
        { value: "", label: "No milestone", tooltip: "Open issues in no milestone" },
      ];
      parts.push(
        Field(
          t,
          "Milestone",
          v_flex()
            .w_full()
            .gap(6)
            .child(
              Pills(t, `${id}-pick`, options, pick, (value, cx) => {
                this.setSource({ pick: value });
                this.syncInputs();
                cx.notify();
              }),
            )
            .child(this.text(t, id, "title")),
          {
            hint:
              source.pick === undefined
                ? "Not set here: the widget's own menu picks it."
                : "Set here, it wins over the widget's menu.",
          },
        ),
      );
    } else if (kind === "branches") {
      parts.push(
        div()
          .text_size(TYPE.small)
          .text_color(t.dim)
          .child("Every default branch in scope, by its checks: nothing to set."),
      );
    } else {
      parts.push(
        div()
          .text_size(TYPE.small)
          .text_color(t.dim)
          .child(`${KIND_LABELS[kind] ?? "Its own data"}: nothing to set.`),
      );
    }
    return parts;
  }

  /**
   * The Show section: the type's own options.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @returns {object[]}
   */
  showFields(t, id) {
    const show = this.show();
    const set = (patch) => (_value, cx) => {
      this.setShow(typeof patch === "function" ? patch(_value) : patch);
      this.syncInputs();
      cx.notify();
    };
    const pick = (key) => (value, cx) => set({ [key]: value })(value, cx);
    const list = (key) => (values, cx) => set({ [key]: values })(values, cx);
    switch (this.draft.type) {
      case "prList":
        return [
          Field(t, "Columns", Toggles(`${id}-cols`, PR_COLUMNS, show.columns, list("columns"))),
          Field(
            t,
            "Sort",
            Pills(
              t,
              `${id}-sort`,
              [
                { value: "updated", label: "Updated" },
                { value: "oldest", label: "Oldest" },
                { value: "created", label: "Created" },
              ],
              show.sort,
              pick("sort"),
            ),
          ),
          Field(
            t,
            "Row action",
            Pills(
              t,
              `${id}-act`,
              [
                { value: "review", label: "Claude Review" },
                { value: null, label: "None" },
              ],
              show.rowAction,
              pick("rowAction"),
            ),
          ),
          Field(
            t,
            "Old after",
            Stepper(t, `${id}-old`, show.oldAfterDays ?? 7, { min: 1, max: 60, suffix: "days" }, pick("oldAfterDays")),
            { hint: "The age turns orange after it." },
          ),
        ];
      case "issueList": {
        // The board's statuses: the workspace the source names (a saved filter's board's), else
        // the one on show.
        const named = withSourceOf(this.draft, this.stored).source?.workspace;
        const ws =
          (named && this.config?.workspaces?.find((each) => each.name === named)) ||
          scopeWorkspace(this.scope, this.config);
        const boardStatuses = ws?.statuses ?? [...DEFAULT_STATUSES];
        const roles = guessRoles(boardStatuses);
        const statuses = [...new Set([...boardStatuses, "No status"])];
        const custom = Array.isArray(show.hideGroups);
        const only = Array.isArray(show.statuses);
        // Kept statuses in the board's order, those it doesn't know after them.
        const keep = (values) => [
          ...boardStatuses.filter((status) => values.includes(status)),
          ...values.filter((status) => !boardStatuses.includes(status)),
        ];
        const keptFields = [
          Field(
            t,
            "Statuses",
            v_flex()
              .w_full()
              .gap(6)
              .child(
                Pills(
                  t,
                  `${id}-only`,
                  [
                    { value: false, label: "Every status" },
                    { value: true, label: "Only these", tooltip: "Open issues in these statuses, in this order" },
                  ],
                  only,
                  (value, cx) => set({ statuses: value ? [...roles.inFlight] : null })(value, cx),
                ),
              )
              .when(only, (el) =>
                el.child(
                  Toggles(
                    `${id}-kept`,
                    [...new Set([...boardStatuses, ...(show.statuses ?? [])])].map((status) => ({
                      value: status,
                      label: status,
                    })),
                    show.statuses,
                    (values, cx) => set({ statuses: keep(values) })(values, cx),
                  ),
                ),
              ),
          ),
          Field(t, "Leave out types", this.text(t, id, "excludeTypes"), { hint: "Issue types, comma-separated." }),
          Field(
            t,
            "Sort",
            Pills(
              t,
              `${id}-sort`,
              [
                { value: null, label: "As the source gives them" },
                { value: "inStatus", label: "Longest in status" },
              ],
              show.sort,
              pick("sort"),
            ),
          ),
        ];
        return [
          Field(
            t,
            "Group by",
            Pills(
              t,
              `${id}-group`,
              [
                { value: "status", label: "Board status" },
                { value: "milestone", label: "Milestone" },
                { value: "assignee", label: "Assignee" },
                { value: "label", label: "Label" },
                { value: null, label: "None" },
              ],
              show.groupBy,
              pick("groupBy"),
            ),
          ),
          Field(
            t,
            "Hide groups",
            v_flex()
              .w_full()
              .gap(6)
              .child(
                Pills(
                  t,
                  `${id}-hide`,
                  [
                    {
                      value: false,
                      label: "Each board's",
                      tooltip:
                        "The statuses each workspace's board most likely means as not started or done, such as New and Done",
                    },
                    { value: true, label: "These" },
                  ],
                  custom,
                  (value, cx) => set({ hideGroups: value ? [...roles.mineHidden] : null })(value, cx),
                ),
              )
              .when(custom, (el) =>
                el.child(
                  Toggles(
                    `${id}-hidden`,
                    statuses.map((status) => ({ value: status, label: status })),
                    show.hideGroups,
                    list("hideGroups"),
                  ),
                ),
              ),
          ),
          ...keptFields,
          Field(t, "Rows show", Toggles(`${id}-rows`, ISSUE_ROWS, show.rows, list("rows"))),
          Field(
            t,
            "Row action",
            Pills(
              t,
              `${id}-act`,
              [
                { value: "start", label: "Claude Start" },
                { value: null, label: "None" },
              ],
              show.rowAction,
              pick("rowAction"),
            ),
          ),
        ];
      }
      case "count":
        return [
          Field(t, "Line", this.text(t, id, "line"), {
            hint: 'Your words under the number, such as "waiting on you".',
          }),
          Field(
            t,
            "With room, list",
            Pills(
              t,
              `${id}-wide`,
              [
                { value: "oldest", label: "Oldest" },
                { value: "newest", label: "Newest" },
                { value: "none", label: "Nothing" },
              ],
              show.wide,
              pick("wide"),
            ),
            { hint: "Two beside the number at 2×1; taller, as many under it as fit." },
          ),
          Field(
            t,
            "Turn red",
            h_flex()
              .gap(8)
              .items_center()
              .child(
                Pills(
                  t,
                  `${id}-red`,
                  [
                    { value: false, label: "Never" },
                    { value: true, label: "Above" },
                  ],
                  show.redAbove != null,
                  (value, cx) => set({ redAbove: value ? 0 : null })(value, cx),
                ),
              )
              .when(show.redAbove != null, (el) =>
                el.child(Stepper(t, `${id}-redn`, show.redAbove, { min: 0, max: 999 }, pick("redAbove"))),
              ),
          ),
        ];
      case "statistics": {
        const by = show.by?.kind ?? null;
        return [
          Field(
            t,
            "Break down by",
            v_flex()
              .w_full()
              .gap(6)
              .child(
                Pills(t, `${id}-by`, BREAKDOWNS, by, (value, cx) => {
                  const next =
                    value === "field"
                      ? { kind: "field", field: show.by?.field ?? "Priority" }
                      : value === "labelPrefix"
                        ? { kind: "labelPrefix", prefix: show.by?.prefix ?? "" }
                        : value
                          ? { kind: value }
                          : null;
                  set({ by: next, values: value === "field" ? show.values : null })(value, cx);
                }),
              )
              .when(by === "field", (el) => el.child(this.text(t, id, "field")))
              .when(by === "labelPrefix", (el) => el.child(this.text(t, id, "prefix"))),
          ),
          Field(
            t,
            "Order",
            Pills(
              t,
              `${id}-order`,
              [
                { value: "field", label: "The field's own" },
                { value: "count", label: "By count" },
              ],
              show.order,
              pick("order"),
            ),
          ),
          Field(t, "Turn red when", this.text(t, id, "redWhen"), {
            hint: "Values that turn it red above 0, comma-separated.",
          }),
        ];
      }
      case "action":
        return this.kind() === "workflow"
          ? [
              Field(
                t,
                "From 2 rows high",
                Stepper(
                  t,
                  `${id}-runs`,
                  show.runs ?? ACTION_RUNS_DEFAULT,
                  { min: 2, max: 30, suffix: "runs" },
                  pick("runs"),
                ),
                { hint: "The last runs, as a strip; with room, the earlier ones as a list too." },
              ),
            ]
          : [div().text_size(TYPE.small).text_color(t.dim).child("Nothing to choose: it shows each red branch.")];
      case "milestone": {
        // The board's statuses: the workspace the source names, else the one on show.
        const named = this.source().workspace;
        const ws =
          (named && this.config?.workspaces?.find((each) => each.name === named)) ||
          scopeWorkspace(this.scope, this.config);
        const focus = milestoneFocus(this.draft, ws);
        const holds = [
          ...(ws?.board ? ws.statuses : []).map((status) => ({ value: status, label: status })),
          { value: "", label: "None" },
        ];
        return [
          Field(
            t,
            "Group by",
            Pills(
              t,
              `${id}-group`,
              [
                { value: "status", label: "Board status" },
                { value: null, label: "None" },
              ],
              show.groupBy,
              pick("groupBy"),
            ),
          ),
          Field(
            t,
            "Closed",
            Pills(
              t,
              `${id}-closed`,
              [
                { value: "hidden", label: "Hidden" },
                { value: "bottom", label: "At the bottom" },
              ],
              show.closed,
              pick("closed"),
            ),
          ),
          Field(t, "Labels", this.text(t, id, "labels"), {
            hint: "Its open issues with one of these labels are listed under Issues, as are those with a priority.",
          }),
          Field(t, "Feature types", this.text(t, id, "featureTypes"), {
            hint: "Issue types always listed, in this order.",
          }),
          Field(t, "Priorities", this.text(t, id, "priorities"), { hint: "Most urgent first, comma-separated." }),
          ...(ws?.board
            ? [
                Field(t, "On hold", Pills(t, `${id}-hold`, holds, focus.holdStatus, pick("holdStatus")), {
                  hint: "Issues in this status are listed apart, under On hold.",
                }),
              ]
            : []),
        ];
      }
      case "today":
        return [
          Field(t, "Sections", Toggles(`${id}-sec`, TODAY_SECTIONS, show.sections, list("sections"))),
          Field(
            t,
            "Done items",
            Pills(
              t,
              `${id}-done`,
              [
                { value: "untilTomorrow", label: "Until tomorrow" },
                { value: "hide", label: "Hide" },
              ],
              show.done,
              pick("done"),
            ),
          ),
        ];
      case "repoList":
        return [
          Field(t, "Columns", Toggles(`${id}-cols`, REPO_COLUMNS, show.columns, list("columns"))),
          h_flex().child(
            Toggle(`${id}-active`, "Only with open work", Boolean(show.activeOnly), (cx) =>
              set({ activeOnly: !show.activeOnly })(null, cx),
            ),
          ),
        ];
      default:
        return [];
    }
  }

  /**
   * Draws the panel: the header, then (on All repos, when a workspace is needed) the Workspace
   * field first, Name, Source, Show, the size limits, and the footer with Change type…, Cancel
   * and Save. Opened over Add widget, its header starts with a back arrow to it.
   * @param {{ id: string, t?: object, onSave(widget: object, cx: object): void, onCancel(cx: object): void,
   *   onOpenFilter?(widget: object, cx: object): void, back?: string, onClose?(cx: object): void,
   *   onEditFilter?(id: string, cx: object): void, onSaveFilters?(stored: object[], cx: object): void }} props
   *   `onSave` gets the cleaned widget (its size may have changed with its type: re-place it with
   *   dashboard-grid.js's `resize`); `onOpenFilter` gets the draft as a widget, for the filter
   *   dialog (then call `takeSearch`). `back` names the panel under this one ("Add widget"): the
   *   header then starts with a back arrow, which cancels like Cancel and Esc, and × calls
   *   `onClose` (closing both) in place of `onCancel`. `onEditFilter` opens the filter editor on
   *   the saved filter picked; `onSaveFilters` writes the stored filters once Save as filter made
   *   one (before `onSave`).
   * @returns {object} The panel.
   */
  render({ id, t = theme(), onSave, onCancel, onOpenFilter, back, onClose, onEditFilter, onSaveFilters }) {
    const type = this.draft.type;
    const spec = TYPES[type];
    const kind = this.kind();
    const missing = savedFilterId(this.draft.source) ? null : resolveSource(this.widget(), this.scope, this.config);
    const wsFirst = missing?.missing === "workspace" && kind !== "focus" && kind !== "repos";
    const cancel = (cx) => {
      this.release(cx);
      onCancel?.(cx);
    };
    const close = (cx) => {
      this.release(cx);
      (back && onClose ? onClose : onCancel)?.(cx);
    };
    const save = (cx) => {
      if (this.making?.mode === "save" && !this.commitNewFilter(onSaveFilters, cx)) return;
      const widget = this.widget();
      this.release(cx);
      if (this.changed()) onSave?.(widget, cx);
      else onCancel?.(cx);
    };
    const fallback = this.fallbackName();
    const parts = changedParts(this.original, this.draft, this.stored);
    const body = [];
    if (wsFirst) body.push(kind === "search" ? this.whereField(t, id, true) : this.sourceWorkspace(t, id, true));
    body.push(
      Section(t, "Name", [
        this.text(t, id, "name"),
        this.renamed() || this.making?.mode === "save" || savedFilterId(this.draft.source)
          ? div()
              .text_size(TYPE.small)
              .text_color(t.dim)
              .child(
                this.renamed()
                  ? `Your own. Clear it to go back to "${fallback}".`
                  : this.making?.mode === "save"
                    ? "New filter until you name it."
                    : "The filter's name, until you rename it.",
              )
          : null,
      ]),
    );
    body.push(
      Section(
        t,
        takesFilter(type) ? "Filter" : "Source",
        this.sourceFields(t, id, { onOpenFilter, onEditFilter, wsFirst }),
      ),
    );
    body.push(Section(t, "Show", this.showFields(t, id)));
    body.push(
      Section(t, "Size", [
        div()
          .text_size(TYPE.small)
          .text_color(t.dim)
          .child(
            `${sized(spec.sizes.min)} to ${sized(spec.sizes.max)} · now ${sized(this.draft)}. Drag its corner to resize.`,
          ),
      ]),
    );
    if (this.changing) {
      const types = compatibleTypes(this.draft, this.layout, this.stored);
      body.push(
        Section(t, "Change type", [
          types.length
            ? Pills(
                t,
                `${id}-type`,
                types.map((each) => ({ value: each, label: TYPES[each].label })),
                null,
                (value, cx) => {
                  this.draft = changeType(this.draft, value, this.stored);
                  this.changing = false;
                  this.open = null;
                  this.syncInputs();
                  cx.notify();
                },
              )
            : div().text_size(TYPE.small).text_color(t.dim).child("No other type takes this source."),
          div()
            .text_size(TYPE.small)
            .text_color(t.dim)
            .child("Keeps the name and the filter, and switches the drawing."),
        ]),
      );
    }
    const header = h_flex()
      .w_full()
      .gap(8)
      .items_start()
      .when(Boolean(back), (el) =>
        el.child(
          IconButton(`${id}-back`, null, (cx) => cancel(cx), {
            mark: div().text_size(14).child("←"),
            tooltip: `Back to ${back}, without saving (Esc)`,
            label: "Back",
          }),
        ),
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .child(div().text_size(TYPE.heading).font_semibold().text_color(t.foreground).child("Widget settings"))
          .child(
            div()
              .truncate()
              .text_size(TYPE.small)
              .text_color(t.dim)
              .child(
                (this.draft.name?.trim() || fallback) === spec.label
                  ? spec.label
                  : `${spec.label} · ${this.draft.name?.trim() || fallback}`,
              ),
          ),
      )
      .child(
        IconButton(`${id}-close`, ICONS.close, (cx) => close(cx), {
          tooltip: back ? `Close, and ${back} with it, without saving` : "Close without saving (Esc)",
          label: "Close",
        }),
      );
    const footer = h_flex()
      .w_full()
      .gap(6)
      .items_center()
      .child(
        Button(
          t,
          `${id}-change-type`,
          this.changing ? "Keep the type" : "Change type…",
          (cx) => {
            this.changing = !this.changing;
            cx.notify();
          },
          { kind: "quiet", tooltip: "Show the same source as another type" },
        ),
      )
      .child(div().flex_1())
      .when(parts.length > 0, (el) =>
        el.child(div().flex_none().text_size(TYPE.small).text_color(t.dim).child(`${parts.length} changed`)),
      )
      .child(Button(t, `${id}-cancel`, "Cancel", (cx) => cancel(cx)))
      .child(
        Button(t, `${id}-save`, "Save", (cx) => save(cx), {
          kind: "primary",
          tooltip: "Save this widget with the layout",
        }),
      );
    return PanelFrame(t, id, header, body, footer)
      .on_size_change((_size, cx) => {
        this.ensureInputs(cx);
        this.ensureFocus(cx);
      })
      .on_key_down((event, cx) => {
        if (event.key !== "escape") return;
        cx.stop_propagation();
        if (this.open) {
          this.open = null;
          cx.notify();
        } else cancel(cx);
      });
  }
}

/**
 * The in-place rename of a widget's title in edit mode (DashTypes): an input in the title row,
 * its text selected. Enter commits, Esc cancels, and leaving the field commits; an empty name
 * commits null, back to the preset's name.
 * @param {{ id: string, value: string, onCommit(name: string | null, cx: object): void,
 *   onCancel(cx: object): void }} props `value` is the name it starts on.
 * @returns {object} The field, as tall as the title row.
 */
export function RenameField({ id, value, onCommit, onCancel }) {
  const t = theme();
  let entry = fields.get(id);
  // A field started on another name is left from a rename that ended some other way: start afresh.
  if (entry && entry.start !== (value ?? "")) {
    fields.delete(id);
    entry = null;
  }
  const commit = (text, cx) => {
    if (fields.get(id)?.done !== false) return;
    dropField(id, cx);
    const name = String(text ?? "").trim();
    onCommit?.(name || null, cx);
  };
  const cancel = (cx) => {
    if (!fields.has(id)) return;
    dropField(id, cx);
    onCancel?.(cx);
  };
  if (entry) entry.handlers = { submit: commit, blur: commit };
  return (
    div()
      .id(`${id}-wrap`)
      .flex_1()
      .min_w(0)
      // A press in the field places the caret; it doesn't start the widget's drag.
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      // Only Esc is caught: the field's own keys (⌫, arrows, Enter) are its bindings, handled before
      // this, and stopping a typed letter here would keep it out of the field.
      .on_key_down((event, cx) => {
        if (event.key !== "escape") return;
        cx.stop_propagation();
        cancel(cx);
      })
      .child(
        TextField(t, id, entry?.state ?? null, {
          text: value ?? "",
          height: 22,
          size: TYPE.body,
          highlight: true,
          onStale: () => fields.delete(id),
          onMount: (cx) =>
            mountField(
              id,
              { value: value ?? "", focus: true, selectAll: true, handlers: { submit: commit, blur: commit } },
              cx,
            ),
        }),
      )
  );
}
