// The sidebar's Alp row, between the usage limits and Herdr's Spaces list (the alp layout's
// `alp-entry` block): the Alp entry, then Today and Run, two icons that open Basecamp (Herdr's
// side panel) on that tab, or close it from there, lit while it shows them. The entry shows Alp in place of the terminals: the layout's `work-stack`
// swaps to its `alp-view`. It is lit while Alp shows. Clicked again, it goes back to the
// terminal you were in: the stack swaps back, and Herdr's focus, which stayed on it, shows it.
// Picking another space, tab or pane while Alp shows (in Herdr's sidebar, its tab bar or with a
// key) shows the terminals again too. On the rail it's Alp's icon alone, without Today and Run.
//
// It is always on screen, so it also carries the alp layout's commands, for the palette (see
// mod.json) and for keys.json (`"alp-entry.runs"` and the others):
// - `alp`: show Alp, or go back to the terminals;
// - `runs`: show or hide the runs' output (the layout's `bottom-panel`), as the Output button
//   in Basecamp's Run tab does;
// - `today`, `run`: open Basecamp (Herdr's side panel) on Today or Run, or close it from there;
// - `browser`, `browser-tab`: open terminal-browser to the right of the focused pane, or in a new
//   tab (browser.js); `browser-help` opens its page, from the notice when it isn't installed.
//
// And it adds Today and Run to the panels Herdr's tab bar restores per space
// (`shared("workspace.panels")`): Herdr's `sheet-tabs` brings back only a panel named there.
// Once, it adds terminal-browser to Herdr's programs.json (programs.js), for Herdr's + menu.

import { View, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  theme,
  run,
  shared,
  setShared,
  layout,
  focused,
  panes,
  spaces,
  terminals,
  nextCommand,
  exec,
  notify,
  window,
  checking,
  appHome,
  readTextFile,
  writeTextFile,
} from "herdr";
import { ALP_VIEW, WORK_STACK, backTooltip, findNode, goBack, pinnedShown } from "./back-to-terminal.js";
import { isLocal, openBrowser, openPage } from "./browser.js";
import { addBrowserProgram } from "./programs.js";

/** Alp's llama, from the Alp mod: a colour picture, so it's drawn with image() and never tinted. */
const ALP_ICON = "mods/alp/alp.png";

/** The layout's runs' output, under the terminals. */
const RUNS_PANEL = "bottom-panel";

/** Herdr's side panel, and the stack of what it shows. */
const PANEL = "panel";
const PANEL_BODY = "panel-body";

/** Basecamp's children that Herdr's tab bar has no button for, by command. */
const BASECAMP = { today: "basecamp-daypack", run: "basecamp-run" };

/** The row's Basecamp icons, after the entry. */
const ICONS = [
  { command: "today", label: "Today", icon: "mods/alp-daypack/backpack.svg" },
  { command: "run", label: "Run", icon: "mods/alp-runs/play.svg" },
];

/** What Herdr's tab bar shows panels for when the welcome hasn't picked any. */
const HERDR_PANELS = ["files", "changes"];

/**
 * Whether the sidebar is the rail: it goes by width, as Herdr's sheet-side does.
 * @returns {boolean}
 */
const narrow = () => (findNode(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

/**
 * Adds Today and Run to the panels Herdr's tab bar restores on a space switch, keeping the
 * ones the welcome picked (Files and Changes when it picked none).
 * @returns {void}
 */
function keepPanels() {
  const now = shared("workspace.panels");
  const base = Array.isArray(now) ? now : HERDR_PANELS;
  const missing = Object.values(BASECAMP).filter((id) => !base.includes(id));
  if (missing.length) setShared("workspace.panels", [...base, ...missing]);
}

/**
 * Opens Basecamp on one of its children, or closes it when that child already shows.
 * @param {string} child The `panel-body` child.
 * @returns {void}
 */
function toggleBasecamp(child) {
  const tree = layout();
  const panel = findNode(tree, PANEL);
  if (!panel || !findNode(tree, child)) return;
  if (!panel.hidden && findNode(tree, PANEL_BODY)?.active === child) {
    run("layout.hide", { id: PANEL });
    return;
  }
  run("layout.select", { stack: PANEL_BODY, child });
  run("layout.show", { id: PANEL });
}

/**
 * Opens terminal-browser to the right of the focused pane, or in a new tab when no pane has focus.
 * @returns {Promise<unknown>}
 */
function browserBeside() {
  const pane = focused()?.pane ?? null;
  if (!pane) return browserTab();
  return openBrowser({ exec, run, notify }, "beside", { pane, local: isLocal(pane) });
}

/**
 * Opens terminal-browser in a new tab of the shown space.
 * @returns {Promise<unknown>}
 */
function browserTab() {
  const space = spaces().find((each) => each.active);
  return openBrowser({ exec, run, notify }, "tab", { local: !space?.machine });
}

/**
 * Shows Alp in place of the terminals, or goes back to them.
 * @returns {void}
 */
function toggleAlp() {
  if (pinnedShown(layout())) goBack(run);
  else run("layout.select", { stack: WORK_STACK, child: ALP_VIEW });
}

export default class AlpEntry extends View {
  /**
   * Adds Today and Run to Herdr's panels and Browser to its programs, and runs the commands the
   * palette and keys send.
   * @param {object} _props The props.
   * @param {object} cx The view's context.
   */
  init(_props, cx) {
    keepPanels();
    if (!checking()) {
      addBrowserProgram({ readTextFile, writeTextFile, storage: localStorage }, `${appHome()}/programs.json`).catch(
        () => null,
      );
    }
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "alp") toggleAlp();
        else if (command === "runs" && findNode(layout(), RUNS_PANEL)) run("layout.toggle", { id: RUNS_PANEL });
        else if (BASECAMP[command]) toggleBasecamp(BASECAMP[command]);
        else if (command === "browser") browserBeside();
        else if (command === "browser-tab") browserTab();
        else if (command === "browser-help") openPage(exec, window()?.platform);
        cx.notify();
      }
    });
  }

  /**
   * Where the terminals are: the active space, its active tab and the focused pane. When it
   * changes while Alp shows, the person picked something in Herdr's sidebar or tab bar.
   * @returns {string}
   */
  where() {
    const space = spaces().find((each) => each.active);
    const tab = space?.tabs?.find((each) => each.active);
    return `${space?.id}:${tab?.id}:${focused()?.pane ?? ""}`;
  }

  /**
   * One of the row's Basecamp icons: a 28px square, lit while Basecamp shows that tab. Run's
   * tooltip counts the runs still running.
   * @param {Record<string, string>} t The theme.
   * @param {{ command: string, label: string, icon: string }} item One of ICONS.
   * @param {any} tree The shown layout.
   * @returns {object}
   */
  basecampIcon(t, item, tree) {
    const child = BASECAMP[item.command];
    const on = findNode(tree, PANEL)?.hidden === false && findNode(tree, PANEL_BODY)?.active === child;
    const running =
      item.command === "run"
        ? terminals().filter(
            (each) => each.state === "live" && each.labels?.["alp.run"] && !each.labels["alp.run.exit"],
          ).length
        : 0;
    const tip = `${on ? "Hide" : "Show"} ${item.label}${running ? ` (${running} running)` : ""}`;
    return h_flex()
      .id(`alp-entry-${item.command}`)
      .size(28)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(8)
      .cursor_pointer()
      .text_color(on ? t.foreground : t.muted)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .tooltip(tip)
      .on_click(() => toggleBasecamp(child))
      .child(svg(item.icon).size(14));
  }

  /**
   * The row: the entry (Alp's icon and "Alp", lit while Alp shows; its tooltip names the
   * terminal a click goes back to), then Today and Run while the sidebar isn't the rail.
   * @returns {object}
   */
  render() {
    const t = theme();
    const collapsed = narrow();
    const tree = layout();
    const on = pinnedShown(tree);
    const where = this.where();
    const moved = this.last !== undefined && where !== this.last;
    this.last = where;
    if (on && moved) goBack(run);
    const tip = on ? backTooltip(focused(), panes(), spaces()) : "Show Alp";
    // Between the usage limits (whose own 1px `border` line is over it) and Spaces: a 1px
    // `border` line under it sets it apart from the Spaces list.
    return v_flex()
      .size_full()
      .bg(t.chrome)
      .px(8)
      .justify_center()
      .border_b(1)
      .border_color(t.border)
      .text_size(13)
      .when(collapsed, (el) => el.px(0).items_center())
      .child(
        h_flex()
          .gap(2)
          .items_center()
          .when(collapsed, (el) => el.justify_center())
          .child(this.entry(t, on, tip, collapsed))
          .when(!collapsed, (el) => el.children(ICONS.map((item) => this.basecampIcon(t, item, tree)))),
      );
  }

  /**
   * The Alp entry itself.
   * @param {Record<string, string>} t The theme.
   * @param {boolean} on Whether Alp shows.
   * @param {string} tip Its tooltip.
   * @param {boolean} collapsed Whether the sidebar is the rail.
   * @returns {object}
   */
  entry(t, on, tip, collapsed) {
    return h_flex()
      .id("alp-entry")
      .flex_1()
      .h(28)
      .px(8)
      .gap(9)
      .items_center()
      .rounded(8)
      .when(collapsed, (el) => el.w(32).px(0).justify_center())
      .text_color(on ? t.foreground : t.muted)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .cursor_pointer()
      .tooltip(tip)
      .on_click(toggleAlp)
      .child(image(ALP_ICON).size(16).flex_none())
      .when(!collapsed, (el) => el.child("Alp"));
  }
}
