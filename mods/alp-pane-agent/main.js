// A pane's header: Herdr's `sheet-pane` (0.1.21), with the alp Claude Code plugin's chips.
//   { "tab": "active", "pane": { "header": { "content": { "mod": "alp-pane-agent" }, "program_background": true } } }
// Everything sheet-pane shows is kept as it draws it: the program's icon, the pane's name (a name
// you gave the pane first), the zoomed chip, "folder · branch", the status, and split, zoom and
// close on hover, in the program's own colours on a full-screen program.
// Added: for agents that report to ~/.local/state/herdr-agents/<terminal>.json (the alp plugin),
// a model chip ("Opus 5.5 · high") and the context bar, before the status. And the Files editor
// pane (alp-files) gets no header: it draws its own top line. And on hover, before split right, a
// globe that opens terminal-browser to the right of the pane (browser.js), on this computer's panes.
// The layout's "Pane buttons" option (Settings > Look) shows the buttons on hover, as Herdr does,
// always on the focused pane, or always.
// Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, theme, home, readTextFile, exec, notify, layoutOptions } from "herdr";
import { isLocal, openBrowser } from "./browser.js";

/** Agents (program keys) that write status files. Add one here once it reports. */
const REPORTING = new Set(["claude"]);

/**
 * Whether a pane header shows its buttons, by the layout's "Pane buttons" option: on hover (the
 * default, as Herdr), always on the focused pane, or always.
 * @param {string | boolean | undefined} option The option's value.
 * @param {boolean} hovered Whether the pointer is on the header.
 * @param {boolean} focused Whether the pane has focus.
 * @returns {boolean}
 */
function showButtons(option, hovered, focused) {
  if (option === "always") return true;
  if (option === "focused") return hovered || focused;
  return hovered;
}

/** A chip's height, as Alp's (mods/alp/ui.js `CONTROL.chip`). */
const CHIP_H = 20;

/**
 * The program's icon from Herdr's program table.
 * @param {{ icon?: string, tint?: boolean } | null} p The pane's program.
 * @param {number} size Its size, px.
 * @param {string} color The tint, for a one-colour glyph.
 * @returns {object | null} The icon, or null when the program has none.
 */
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

/**
 * A folder as the user reads it: "~" for home, "~/…" under it, else the full path.
 * @param {string | null} cwd The folder.
 * @returns {string} The folder, shortened.
 */
function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

/**
 * The theme for a header drawn on a program's own background: black or white text, whichever
 * reads better on it, and the hover and status colours mixed from that (as sheet-pane does).
 * @param {Record<string, string>} theme The theme.
 * @param {string} background The program's background, `#rrggbb`.
 * @returns {Record<string, string>} The theme to draw with.
 */
function programInk(theme, background) {
  const rgb = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
  const linear = (channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const black = (light + 0.05) / 0.05;
  const white = 1.05 / (light + 0.05);
  const ink = black >= white ? 0 : 255;
  const mix = (weight) =>
    "#" +
    rgb
      .map((channel) =>
        Math.round(channel + (ink - channel) * weight)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  const foreground = mix(1);
  return {
    ...theme,
    foreground,
    muted: foreground,
    dim: mix(0.78),
    hover: mix(0.12),
    accent: foreground,
    working: foreground,
    blocked: foreground,
    done: foreground,
  };
}

/**
 * A model id as people say it: "claude-sonnet-5-5" -> "Sonnet 5.5"; other names pass through.
 * @param {string | undefined} id The model id.
 * @returns {string | undefined} The name.
 */
function modelName(id) {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(\[.*\])?$/.exec(id ?? "");
  if (!m) return id;
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? "." + m[3] : ""}`;
}

/**
 * The theme's warning colour (orange): a theme may not carry `warning`, so fall back to Alp's.
 * @param {Record<string, string>} t The theme.
 * @returns {string} The warning colour.
 */
const warning = (t) => t.warning ?? "#ffb86c";

export default class Pane extends View {
  /**
   * Reads the agent's status file now and every 3 s.
   * @param {object} _props The props.
   * @param {object} cx The view context.
   */
  init(_props, cx) {
    this.hovered = false;
    this.info = null;
    const load = () => {
      const term = panes().find((p) => p.pane === props()?.pane)?.terminal;
      if (!term) return;
      readTextFile(`${home()}/.local/state/herdr-agents/${term}.json`).then((txt) => {
        let next = null;
        try {
          next = txt ? JSON.parse(txt) : null;
        } catch {
          next = null;
        }
        const pick = (i) => JSON.stringify([i?.agent, i?.model, i?.effort, i?.context_pct]);
        if (pick(next) !== pick(this.info)) {
          this.info = next;
          cx.notify();
        }
      });
    };
    load();
    cx.timer.every(3000, load);
  }

  /**
   * One header button that runs a pane command, as sheet-pane draws it.
   * @param {Record<string, string>} t The theme.
   * @param {string} id The element id.
   * @param {string} icon The shipped pane icon's name.
   * @param {string} command The pane command.
   * @param {object} args Its arguments.
   * @returns {object} The button.
   */
  button(t, id, icon, command, args) {
    return this.iconButton(t, id, `mods/pane/${icon}.svg`, () => run(command, args));
  }

  /**
   * A header button, as sheet-pane draws them; its click doesn't also focus the pane.
   * @param {Record<string, string>} t The theme.
   * @param {string} id The element id.
   * @param {string} path The icon's path.
   * @param {() => void} action What a click does.
   * @param {string} [tip] Its tooltip.
   * @returns {object} The button.
   */
  iconButton(t, id, path, action, tip) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action();
      })
      .child(svg(path).size(14));
  }

  /**
   * A small rounded label, as Alp's chip (mods/alp/ui.js `Chip`).
   * @param {Record<string, string>} t The theme.
   * @param {string} text The label.
   * @returns {object} The chip.
   */
  chip(t, text) {
    return div()
      .flex_none()
      .px(6)
      .h(CHIP_H)
      .flex()
      .items_center()
      .rounded(5)
      .bg(t.hover)
      .text_size(11.5)
      .text_color(t.foreground)
      .child(text);
  }

  /**
   * Context window usage: the word "context", a small bar and the percentage; orange from 70%
   * and red from 90%.
   * @param {Record<string, string>} t The theme.
   * @param {number} used Percent of the context window used.
   * @returns {object} The usage chip.
   */
  ctx(t, used) {
    const v = Math.max(0, Math.min(100, used));
    const color = v >= 90 ? t.blocked : v >= 70 ? warning(t) : t.accent;
    return h_flex()
      .flex_none()
      .items_center()
      .gap(6)
      .h(CHIP_H)
      .px(6)
      .rounded(5)
      .bg(t.hover)
      .child(div().text_size(11.5).text_color(t.muted).child("context"))
      .child(
        div()
          .w(44)
          .h(5)
          .rounded(3)
          .bg(t.border)
          .overflow_hidden()
          .child(div().h(5).w(`${v}%`).rounded(3).bg(color)),
      )
      .child(
        div()
          .text_size(11.5)
          .text_color(color)
          .child(`${Math.round(v)}%`),
      );
  }

  /**
   * The header: sheet-pane's row, with the model chip and the context bar before the status.
   * @returns {object} The header row.
   */
  render() {
    const pane = props()?.pane;
    const all = panes();
    const p = all.find((p) => p.pane === pane);
    if (!p) return div();
    const base = theme();
    // The Files editor pane draws its own top line (file, folder, Unsaved, Save, ✕).
    if (p.mod === "alp-files") return div().size_full().bg(base.background);
    const background = p.program_background;
    const t = background ? programInk(base, background) : base;
    // A program that sets no title leaves the terminal's address ("t16"): that isn't a name.
    const title = p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title : null;
    const name =
      p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || title || p.program?.name || "terminal";
    const pic = icon(p.program, 14, p.focused ? t.foreground : t.dim);
    const st = p.status;
    const key = p.program?.key;
    // The status file belongs to whatever ran in this terminal last: only trust it for the same agent.
    const info = REPORTING.has(key) && this.info?.agent === key ? this.info : null;
    const buttons = showButtons(layoutOptions()?.pane_buttons, this.hovered, p.focused);
    const model = [info?.model && modelName(info.model), info?.effort && String(info.effort).toLowerCase()]
      .filter(Boolean)
      .join(" · ");
    return h_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .px(14)
      .gap(8)
      .items_center()
      .when(!background, (el) => el.bg(t.background))
      .text_size(12.5)
      .on_hover((hovered, cx) => {
        this.hovered = hovered;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) =>
        el.child(
          div()
            .flex_none()
            .opacity(p.focused || background ? 1 : 0.6)
            .child(pic),
        ),
      )
      .child(
        div()
          .flex_none()
          .truncate()
          .max_w(260)
          .font_medium()
          .text_color(p.focused ? t.foreground : t.muted)
          .child(name),
      )
      .when(p.zoomed, (el) =>
        el.child(
          h_flex()
            .id(`ph-zoomed-${pane}`)
            .flex_none()
            .h(20)
            .px(7)
            .gap(5)
            .items_center()
            .rounded(6)
            .bg(t.accent + "24")
            .text_size(11)
            .font_medium()
            .text_color(t.accent)
            .cursor_pointer()
            .hover((s) => s.bg(t.accent + "38"))
            .tooltip("Show all panes")
            .on_click((_e, cx) => {
              cx.stop_propagation();
              run("pane.zoom", { pane });
            })
            .child(svg("mods/pane/unzoom.svg").size(12))
            .child(`Zoomed · ${all.filter((o) => o.tab === p.tab).length} panes`),
        ),
      )
      .child(
        div()
          .flex_1()
          .truncate()
          .text_color(t.dim)
          .child(p.branch ? `${folder(p.cwd)} · ${p.branch}` : folder(p.cwd)),
      )
      .when(Boolean(model), (el) => el.child(this.chip(t, model)))
      .when(info?.context_pct != null, (el) => el.child(this.ctx(t, info.context_pct)))
      .when(st === "working", (el) =>
        el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)),
      )
      .when(st === "blocked", (el) =>
        el.child(
          div()
            .flex_none()
            .px(6)
            .h(18)
            .flex()
            .items_center()
            .rounded(5)
            .bg(t.blocked + "26")
            .text_size(10.5)
            .font_semibold()
            .text_color(t.blocked)
            .child("Needs you"),
        ),
      )
      .when(st === "done", (el) => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(buttons && Boolean(p.terminal) && isLocal(pane), (el) =>
        el.child(
          this.iconButton(
            t,
            `ph-b-${pane}`,
            "mods/alp-pane-agent/globe.svg",
            () => openBrowser({ exec, run, notify }, "beside", { pane, local: true }),
            "Open a browser beside",
          ),
        ),
      )
      .when(buttons, (el) =>
        el
          .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
          .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
          .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
          .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })),
      );
  }
}
