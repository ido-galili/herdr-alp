// STUB, replaced at merge by part X's widget-panels.js (package 16, wave 3): the Add widget
// panel, a widget's settings panel and the rename field, with the exports the shared contract
// names, each drawing a minimal element so main.js compiles and its callbacks can be wired and
// tried. Nothing here is the design: X's file wins.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import { PRESETS, canAdd, presetWidget, widgetName } from "./widget-schema.js";
import { TextButton } from "./ui.js";

/**
 * A stub panel's frame: a bordered column with a title.
 * @param {object} t The theme.
 * @param {string} id A unique element id.
 * @param {string} title The panel's title.
 * @returns {object} The panel, to add children to.
 */
function Panel(t, id, title) {
  return v_flex()
    .id(id)
    .w_full()
    .p(10)
    .gap(4)
    .rounded(10)
    .border_1()
    .border_color(t.border)
    .bg(t.background)
    .text_size(12)
    .child(div().font_semibold().text_color(t.foreground).child(title));
}

/**
 * The Add widget drawer (stub): every preset that can go here, a click adds it.
 * @param {{ id: string, t?: object, layout: object[], scope: "*" | object, config: object,
 *   open?: string | null, query?: string, onQuery?: Function, onToggleType?: Function,
 *   onAdd: (widget: object, cx: object) => void, onClose: (cx: object) => void }} props
 * @returns {object} The panel.
 */
export function AddWidgetPanel({ id, t = theme(), layout, scope, config, onAdd, onClose }) {
  const ws = scope && typeof scope === "object" ? scope : null;
  const presets = PRESETS.filter((preset) => canAdd(layout, preset.type) && (!preset.needs || ws));
  return Panel(t, id, "Add widget")
    .child(TextButton(`${id}-close`, "Close", (cx) => onClose(cx)))
    .children(
      presets.map((preset) =>
        TextButton(`${id}-${preset.id}`, preset.name, (cx) => onAdd(presetWidget(preset.id, config, ws), cx)),
      ),
    );
}

/** A widget's settings panel (stub): its name, Filter…, Cancel and Done. */
export class WidgetSettings {
  /**
   * Starts editing a copy of a widget.
   * @param {object} widget The widget.
   * @param {{ config: object, scope: "*" | object }} options The settings and the layout's scope.
   */
  constructor(widget, { config, scope }) {
    this.widget = JSON.parse(JSON.stringify(widget));
    this.config = config;
    this.scope = scope;
  }

  /**
   * The panel.
   * @param {{ id: string, t?: object, onSave: Function, onCancel: Function, onOpenFilter: Function }} props
   * @returns {object} The panel.
   */
  render({ id, t = theme(), onSave, onCancel, onOpenFilter }) {
    const search = this.widget.source?.kind === "search" || this.widget.source?.kind === "board";
    return Panel(t, id, `${widgetName(this.widget)} settings`).child(
      h_flex()
        .gap(6)
        .when(search, (el) => el.child(TextButton(`${id}-filter`, "Filter…", (cx) => onOpenFilter(this.widget, cx))))
        .child(TextButton(`${id}-cancel`, "Cancel", (cx) => onCancel(cx)))
        .child(TextButton(`${id}-done`, "Done", (cx) => onSave(this.widget, cx))),
    );
  }
}

/**
 * The in-place rename of a widget's title (stub): its name, and a way back to the preset's.
 * @param {{ id: string, value: string, onCommit: (name: string | null, cx: object) => void,
 *   onCancel: (cx: object) => void }} props
 * @returns {object} The field.
 */
export function RenameField({ id, value, onCommit, onCancel }) {
  const t = theme();
  return h_flex()
    .id(id)
    .gap(6)
    .px(4)
    .items_center()
    .rounded(6)
    .border_1()
    .border_color(t.accent)
    .bg(t.background)
    .text_size(12)
    .child(div().text_color(t.foreground).child(value))
    .child(TextButton(`${id}-reset`, "Preset name", (cx) => onCommit(null, cx)))
    .child(TextButton(`${id}-cancel`, "Cancel", (cx) => onCancel(cx)));
}
