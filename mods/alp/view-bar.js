// The view bar (DashViews, task 17.2): Alp's views as underlined tabs in the header, between the
// "Alp" title and "Updated · Refresh" and Settings (which stay main.js's). Each tab shows its
// layout's icon and its name, the open one underlined. The ⋯ on the open tab, or a right-click on
// any tab, opens the view's menu: Rename, Edit layout (Dashboard) or Save and Discard (Board,
// Table), View settings…, Duplicate view, Move left and right, Delete view. A Board or Table view whose
// filter, columns or sort differ from what is saved shows an orange dot. New view sits after the
// last tab, only its + on a narrow tab. Tabs that don't fit go into "▾ N more", in order; the
// open one always stays in the bar.
//
// A tab is dragged to reorder: it lifts after 4 px (the widgets' rule) and a purple line shows
// where it goes. A double-click on a tab, or Rename in its menu, renames it in place: Enter saves,
// Esc cancels.
//
// Mounting it (main.js does): keep one `ViewBar` per copy and draw `render(props)` in the header
// where the tabs were, in place of the spacer after them: the bar takes the room left (flex 1) and
// measures it, so `width` is only its first guess. It keeps nothing about the views: every change
// goes out through the callbacks, and the next render's props show it.

import { div, svg } from "gpui-kit";
import { h_flex, Popup } from "gpui-base";
import { settings, theme } from "herdr";
import {
  CARET,
  ICONS,
  Menu,
  MenuHeading,
  MenuItem,
  MenuSeparator,
  TYPE,
  pressOnKey,
  unzoomed,
  warningColor,
} from "./ui.js";
import { RenameField } from "./widget-panels.js";
import {
  BAR,
  dropSlot,
  estimateLabel,
  fitTabs,
  layoutIcon,
  lifts,
  menuHeading,
  menuItems,
  moveTarget,
  slotOffset,
  tabWidth,
} from "./view-bar-model.js";

/** The tabs' height, as the header's tabs had it. */
const TAB_H = 34;
/** How wide a view's name may grow before it is cut with "…". */
const NAME_MAX = 180;
/** How wide the rename field is. */
const RENAME_W = 140;
const MENU_W = 230;
/** A press outside a menu closed it this recently: the same press on its trigger doesn't open it again. */
const REOPEN_PAUSE = 400;

/**
 * The app's zoom, which pointer positions carry and style lengths don't: a drag's slop is
 * measured with it (`lifts`). Widths and positions go through `unzoomed`.
 * @returns {number}
 */
const zoom = () => Number(settings()?.zoom) || 1;

/**
 * A press that goes no further, so a button in a tab doesn't select or drag it.
 * @param {object} _event The press.
 * @param {object} cx The context.
 * @returns {void}
 */
const keep = (_event, cx) => cx.stop_propagation();

/**
 * The view bar. Keep one per copy of the mod: it holds the open menu, the rename, the drag and
 * the tabs' measured widths.
 */
export class ViewBar {
  /** Starts with no menu open, nothing renamed or dragged, and nothing measured. */
  constructor() {
    /** The view whose menu is open, or null. */
    this.menu = null;
    /** Whether "▾ N more" is open. */
    this.more = false;
    /** When a press outside closed a menu (see REOPEN_PAUSE). */
    this.closedAt = 0;
    /** The view renamed in place, or null. */
    this.renaming = null;
    /** The press or drag on a tab: `{ id, start, grab, x, moved }`, in unzoomed pixels but `start`. */
    this.drag = null;
    /** Each tab's label width, measured, by view id (unzoomed pixels). */
    this.labels = new Map();
    /** The bar's width, measured (unzoomed pixels), or null before it is drawn. */
    this.room = null;
    /** What the last render laid out: the props, the ids shown and their widths. */
    this.props = null;
    this.shown = [];
    this.widths = [];
  }

  /**
   * Renames a view in place: its tab shows a field with the name selected. Enter saves (through
   * `onRename`), Esc or an empty name cancels. Called on a double-click, from the menu's Rename,
   * and by main.js after Create.
   * @param {string} id The view.
   * @param {object} [cx] The context, to redraw.
   * @returns {void}
   */
  startRename(id, cx) {
    this.renaming = id;
    this.menu = null;
    this.more = false;
    this.drag = null;
    cx?.notify();
  }

  /**
   * Closes the view menu and "▾ N more".
   * @param {object} cx The context.
   * @param {boolean} [outside] Whether a press outside closed it (so it doesn't reopen at once).
   * @returns {void}
   */
  closeMenus(cx, outside = false) {
    if (!this.menu && !this.more) return;
    this.menu = null;
    this.more = false;
    if (outside) this.closedAt = Date.now();
    cx.notify();
  }

  /**
   * Opens or closes a view's menu (the open tab's ⋯).
   * @param {string} id The view.
   * @param {object} cx The context.
   * @returns {void}
   */
  toggleMenu(id, cx) {
    const justClosed = Date.now() - this.closedAt < REOPEN_PAUSE;
    this.menu = this.menu === id || justClosed ? null : id;
    this.more = false;
    cx.notify();
  }

  /**
   * Opens a view's menu at its tab, on a right-click: a press outside has just closed any menu
   * open, so it opens even right after one closed. Not on a tab being renamed or during a drag.
   * @param {string} id The view.
   * @param {object} cx The context.
   * @returns {void}
   */
  openMenu(id, cx) {
    if (this.renaming === id || this.drag) return;
    this.menu = id;
    this.more = false;
    cx.notify();
  }

  /**
   * Opens or closes "▾ N more".
   * @param {object} cx The context.
   * @returns {void}
   */
  toggleMore(cx) {
    const justClosed = Date.now() - this.closedAt < REOPEN_PAUSE;
    this.more = !this.more && !justClosed;
    this.menu = null;
    cx.notify();
  }

  /**
   * Takes a tab label's measured width.
   * @param {string} id The view.
   * @param {number} width The width, zoomed.
   * @param {object} cx The context.
   * @returns {void}
   */
  measured(id, width, cx) {
    if (this.renaming === id) return;
    const next = unzoomed(width);
    if (Math.abs((this.labels.get(id) ?? -1) - next) < 0.5) return;
    this.labels.set(id, next);
    cx.notify();
  }

  /**
   * A tab label's width: measured, or guessed from its name before it is drawn; the rename
   * field's while it is renamed.
   * @param {{ id: string, name: string }} view The view.
   * @param {boolean} unsaved Whether it shows the dot.
   * @returns {number} The width in unzoomed pixels.
   */
  labelOf(view, unsaved) {
    if (this.renaming === view.id) return BAR.icon + BAR.inner + RENAME_W + (unsaved ? BAR.inner + BAR.dot : 0);
    return this.labels.get(view.id) ?? Math.min(estimateLabel(view.name, unsaved), NAME_MAX + 40);
  }

  /**
   * Starts a press on a tab: a double-click renames it; otherwise it selects on release, or
   * lifts once the pointer has gone 4 px.
   * @param {string} id The view.
   * @param {object} event The mouse-down event.
   * @param {object} cx The context.
   * @returns {void}
   */
  press(id, event, cx) {
    if (this.renaming === id) return;
    if (event.click_count >= 2) {
      this.startRename(id, cx);
      return;
    }
    this.menu = null;
    this.more = false;
    this.drag = { id, start: event.position, grab: unzoomed(event.local_position?.x ?? 0), x: 0, moved: false };
    cx.notify();
  }

  /**
   * Follows the pointer during a press: the tab lifts after 4 px, then moves with it.
   * @param {object} event The window's mouse-move event, its `local_position` on the bar.
   * @param {object} cx The context.
   * @returns {void}
   */
  follow(event, cx) {
    const drag = this.drag;
    if (!drag) return;
    if (!drag.moved && !lifts(drag.start, event.position, zoom())) return;
    drag.moved = true;
    drag.x = unzoomed(event.local_position?.x ?? 0);
    cx.notify();
  }

  /**
   * Where the dragged tab would move to in the whole list, or null for nowhere new.
   * @returns {number | null}
   */
  target() {
    const drag = this.drag;
    if (!drag?.moved || !this.props) return null;
    const ids = (this.props.views ?? []).map((view) => view.id);
    return moveTarget(ids, this.shown, drag.id, dropSlot(this.widths, drag.x));
  }

  /**
   * Ends a press on release: a press that didn't move selects the tab, a drag moves the view to
   * where the purple line was.
   * @param {object} cx The context.
   * @returns {void}
   */
  drop(cx) {
    const drag = this.drag;
    if (!drag) return;
    const to = this.target();
    this.drag = null;
    const props = this.props;
    if (!drag.moved) {
      if (drag.id !== props?.activeId) props?.onSelect?.(drag.id, cx);
    } else if (to !== null) props?.onMove?.(drag.id, to, cx);
    cx.notify();
  }

  /**
   * Runs a menu row.
   * @param {object} view The view.
   * @param {string} action The row's id (`menuItems`).
   * @param {number} index The view's place.
   * @param {object} cx The context.
   * @returns {void}
   */
  run(view, action, index, cx) {
    const props = this.props;
    this.menu = null;
    switch (action) {
      case "rename":
        return this.startRename(view.id, cx);
      case "editLayout":
        props.onEditLayout?.(view.id, cx);
        break;
      case "save":
        props.onSave?.(view.id, cx);
        break;
      case "discard":
        props.onDiscard?.(view.id, cx);
        break;
      case "viewSettings":
        props.onViewSettings?.(view.id, cx);
        break;
      case "duplicate":
        props.onDuplicate?.(view.id, cx);
        break;
      case "moveLeft":
        props.onMove?.(view.id, index - 1, cx);
        break;
      case "moveRight":
        props.onMove?.(view.id, index + 1, cx);
        break;
      case "delete":
        props.onDelete?.(view.id, cx);
        break;
    }
    cx.notify();
  }

  /**
   * The bar: the tabs that fit, "▾ N more" for the rest, New view; during a drag, the purple
   * line and the lifted tab.
   * @param {{ id: string, t?: object, views: object[], activeId: string | null,
   *   unsaved?: Set<string>, narrow?: boolean, width?: number,
   *   onSelect(id: string, cx: object): void, onRename(id: string, name: string, cx: object): void,
   *   onMove(id: string, toIndex: number, cx: object): void, onDuplicate(id: string, cx: object): void,
   *   onDelete(id: string, cx: object): void, onEditLayout(id: string, cx: object): void,
   *   onViewSettings(id: string, cx: object): void, onSave(id: string, cx: object): void,
   *   onDiscard(id: string, cx: object): void, onNewView(cx: object): void }} props
   *   `id` prefixes every element id (give it the copy's own id); `unsaved` holds the views that
   *   show the orange dot; `narrow` shrinks New view to its +; `width` is the bar's room in
   *   unzoomed pixels until it has measured its own.
   * @returns {object} The bar, which grows to the room it is given.
   */
  render(props) {
    this.props = props;
    const { id = "views", t = theme(), views = [], activeId = null, narrow = false } = props;
    const unsaved = new Set(props.unsaved ?? []);
    if (this.renaming && !views.some((view) => view.id === this.renaming)) this.renaming = null;
    if (this.menu && !views.some((view) => view.id === this.menu)) this.menu = null;
    const byId = new Map(views.map((view) => [view.id, view]));
    const widthOf = (viewId) => tabWidth(this.labelOf(byId.get(viewId), unsaved.has(viewId)), viewId === activeId);
    const room = this.room ?? props.width ?? Number.POSITIVE_INFINITY;
    const fit = fitTabs(views, activeId, widthOf, room, { newWidth: narrow ? BAR.plus : BAR.newView });
    this.shown = fit.shown;
    this.widths = fit.shown.map(widthOf);
    const drag = this.drag?.moved ? this.drag : null;
    const to = drag ? this.target() : null;
    const count = views.length;
    const indexOf = new Map(views.map((view, index) => [view.id, index]));
    return (
      h_flex()
        .id(`${id}-bar`)
        .relative()
        .flex_1()
        .min_w(0)
        .h(TAB_H)
        .gap(BAR.gap)
        .items_center()
        .overflow_x_hidden()
        .on_size_change((size, cx) => {
          const next = unzoomed(size.width);
          if (Math.abs((this.room ?? -1) - next) > 1) {
            this.room = next;
            cx.notify();
          }
        })
        .when(Boolean(this.drag), (el) =>
          el
            .on_window_mouse_move((event, cx) => this.follow(event, cx))
            .on_window_mouse_up("left", (_event, cx) => this.drop(cx)),
        )
        .when(Boolean(drag), (el) => el.cursor_grabbing())
        .children(
          fit.shown.map((viewId) =>
            this.tab(t, id, byId.get(viewId), {
              active: viewId === activeId,
              unsaved: unsaved.has(viewId),
              index: indexOf.get(viewId),
              count,
              lifted: drag?.id === viewId,
            }),
          ),
        )
        .when(fit.more.length > 0, (el) =>
          el.child(
            this.moreButton(
              t,
              id,
              fit.more.map((viewId) => byId.get(viewId)),
              unsaved,
            ),
          ),
        )
        .child(this.newButton(t, id, narrow))
        .when(Boolean(drag), (el) => el.child(this.liftedTab(t, id, byId.get(drag.id), unsaved.has(drag.id))))
        // Over the lifted tab, so it shows wherever the tab is held.
        .when(Boolean(drag) && to !== null, (el) =>
          el.child(
            div()
              .absolute()
              .top(4)
              .left(slotOffset(this.widths, dropSlot(this.widths, drag.x)) - 1)
              .w(2)
              .h(TAB_H - 8)
              .rounded(1)
              .bg(t.accent),
          ),
        )
    );
  }

  /**
   * A view's tab: its layout's icon, its name (or the rename field), the unsaved dot and, on the
   * open view, the ⋯, which opens its menu below it. A right-click on any tab opens it too.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {object} view The view.
   * @param {{ active: boolean, unsaved: boolean, index: number, count: number, lifted: boolean }}
   *   state Whether it is open (and shows the ⋯), unsaved and being dragged (dimmed in its
   *   place), and its place among `count` views.
   * @returns {object} The tab, inside the popup that holds its menu.
   */
  tab(t, id, view, { active, unsaved, index, count, lifted }) {
    const renaming = this.renaming === view.id;
    const menuOpen = this.menu === view.id;
    const props = this.props;
    const tab = h_flex()
      .id(`${id}-tab-${view.id}`)
      .flex_none()
      .h(TAB_H)
      .px(BAR.pad)
      .gap(BAR.inner)
      .items_center()
      .border_b_2()
      .border_color(active ? t.accent : "#00000000")
      .text_size(TYPE.cardTitle)
      .font_medium()
      .cursor_pointer()
      .text_color(active ? t.foreground : t.muted)
      .hover((style) => style.text_color(t.foreground))
      // Not while renamed: the field takes the keys (a Space here would select the tab).
      .when(!renaming, (el) => el.tab_index(0).on_key_down(pressOnKey((cx) => props?.onSelect?.(view.id, cx))))
      .on_mouse_down("left", (event, cx) => this.press(view.id, event, cx))
      .on_mouse_down("right", (_event, cx) => {
        cx.stop_propagation();
        this.openMenu(view.id, cx);
      })
      .when(lifted, (el) => el.opacity(0.35))
      .child(this.label(t, id, view, { unsaved, renaming }))
      // The ⋯, as Herdr's tab bar draws it on the selected tab: 14px, muted.
      .when(active && !renaming, (el) =>
        el.child(
          h_flex()
            .id(`${id}-menu-button-${view.id}`)
            .flex_none()
            .size(BAR.menu)
            .items_center()
            .justify_center()
            .rounded(4)
            .when(menuOpen, (button) => button.bg(t.selected))
            .text_color(menuOpen ? t.foreground : t.muted)
            .hover((style) => style.bg(t.hover).text_color(t.foreground))
            .on_mouse_down("left", keep)
            .on_click((_event, cx) => {
              cx.stop_propagation();
              this.toggleMenu(view.id, cx);
            })
            .tooltip("View menu")
            .child(svg(ICONS.more).size(14).flex_none()),
        ),
      );
    return Popup.new(`${id}-tab-popup-${view.id}`, tab)
      .flex_none()
      .anchor("top_left")
      .when(menuOpen, (el) => el.content(this.menuPanel(t, id, view, { index, count, unsaved })));
  }

  /**
   * A tab's label, the part that is measured: the icon, the name or the rename field, and the dot.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {object} view The view.
   * @param {{ unsaved: boolean, renaming: boolean }} state
   * @returns {object} The label.
   */
  label(t, id, view, { unsaved, renaming }) {
    return (
      h_flex()
        .id(`${id}-label-${view.id}`)
        .flex_none()
        .gap(BAR.inner)
        .items_center()
        .on_size_change((size, cx) => this.measured(view.id, size.width, cx))
        // The icon takes the label's color, dim when the view isn't open.
        .child(svg(layoutIcon(view.layout)).size(BAR.icon).flex_none())
        .child(
          renaming
            ? div()
                .w(RENAME_W)
                .flex_none()
                .child(
                  RenameField({
                    id: `${id}-rename-${view.id}`,
                    value: view.name,
                    onCommit: (name, cx) => {
                      this.renaming = null;
                      if (name && name !== view.name) this.props?.onRename?.(view.id, name, cx);
                      cx.notify();
                    },
                    onCancel: (cx) => {
                      this.renaming = null;
                      cx.notify();
                    },
                  }),
                )
            : div().max_w(NAME_MAX).truncate().child(view.name),
        )
        .when(unsaved, (el) =>
          el.child(
            div()
              .id(`${id}-dot-${view.id}`)
              .flex_none()
              .size(BAR.dot)
              .rounded_full()
              .bg(warningColor(t))
              .tooltip(view.layout === "table" ? "Unsaved columns, sort or filter" : "Unsaved filter"),
          ),
        )
    );
  }

  /**
   * The view menu: the view's name and layout, then its rows (`menuItems`).
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {object} view The view.
   * @param {{ index: number, count: number, unsaved: boolean }} where
   * @returns {object} The menu, below the tab.
   */
  menuPanel(t, id, view, { index, count, unsaved }) {
    const rows = menuItems(view, { index, count, unsaved }).map((item, row) => {
      if (item.separator) return MenuSeparator();
      return MenuItem(`${id}-menu-${view.id}-${item.id ?? row}`, {
        label: item.label,
        hint: item.note,
        tone: item.danger ? "danger" : undefined,
        disabled: item.disabled,
        tooltip: item.tooltip,
        onPress: (cx) => this.run(view, item.id, index, cx),
      }).on_mouse_down("left", keep);
    });
    const heading = MenuHeading(menuHeading(view)).truncate();
    return this.menuFrame(`${id}-menu-${view.id}`, [heading, ...rows], { width: MENU_W });
  }

  /**
   * A menu below its trigger (ui.js `Menu`), closed by a press outside it or Esc.
   * @param {string} id The element id.
   * @param {object[]} items Its rows.
   * @param {{ width?: number, minWidth?: number }} [size] Its width, or its least width.
   * @returns {object} The menu.
   */
  menuFrame(id, items, size = {}) {
    return Menu(id, items, size)
      .mt(2)
      .on_mouse_down_out((_event, cx) => this.closeMenus(cx, true))
      .on_key_down((event, cx) => {
        if (event.key !== "escape") return;
        cx.stop_propagation();
        this.closeMenus(cx);
      });
  }

  /**
   * "▾ N more": the views out of sight, in order, as a menu; a click opens one.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {object[]} hidden The views in it.
   * @param {Set<string>} unsaved The views that show the dot.
   * @returns {object} The button, inside the popup that holds its menu.
   */
  moreButton(t, id, hidden, unsaved) {
    const button = h_flex()
      .id(`${id}-more`)
      .flex_none()
      .h(TAB_H)
      .px(BAR.pad)
      .gap(4)
      .items_center()
      .text_size(TYPE.cardTitle)
      .font_medium()
      .text_color(this.more ? t.foreground : t.dim)
      .cursor_pointer()
      .hover((style) => style.text_color(t.foreground))
      .tab_index(0)
      .on_key_down(pressOnKey((cx) => this.toggleMore(cx)))
      .on_click((_event, cx) => this.toggleMore(cx))
      .tooltip(hidden.map((view) => view.name).join(" · "))
      .child(`${CARET.menu} ${hidden.length} more`);
    const rows = hidden.map((view) =>
      MenuItem(`${id}-more-${view.id}`, {
        label: view.name,
        icon: layoutIcon(view.layout),
        children: [unsaved.has(view.id) ? div().flex_none().size(BAR.dot).rounded_full().bg(warningColor(t)) : null],
        onPress: (cx) => {
          this.more = false;
          this.props?.onSelect?.(view.id, cx);
          cx.notify();
        },
      }).on_mouse_down("left", keep),
    );
    const list = this.menuFrame(`${id}-more-list`, rows, { minWidth: 200 }).max_w(280);
    return Popup.new(`${id}-more-popup`, button)
      .flex_none()
      .anchor("top_left")
      .when(this.more, (el) => el.content(list));
  }

  /**
   * New view, after the last tab: "+ New view", or its + alone on a narrow tab.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {boolean} narrow Whether only the + shows.
   * @returns {object} The button.
   */
  newButton(t, id, narrow) {
    const open = (cx) => {
      this.closeMenus(cx);
      this.props?.onNewView?.(cx);
    };
    return h_flex()
      .id(`${id}-new`)
      .flex_none()
      .h(TAB_H)
      .px(BAR.pad)
      .gap(5)
      .items_center()
      .text_size(TYPE.cardTitle)
      .font_medium()
      .text_color(t.dim)
      .cursor_pointer()
      .hover((style) => style.text_color(t.foreground))
      .tab_index(0)
      .on_key_down(pressOnKey(open))
      .on_click((_event, cx) => open(cx))
      .tooltip("New view: a dashboard, board, table or herds")
      .child(div().text_size(TYPE.heading).child("+"))
      .when(!narrow, (el) => el.child("New view"));
  }

  /**
   * The tab being dragged, lifted: it follows the pointer, in the accent.
   * @param {object} t The theme.
   * @param {string} id The ids' prefix.
   * @param {object} view The view.
   * @param {boolean} unsaved Whether it shows the dot.
   * @returns {object} The lifted tab.
   */
  liftedTab(t, id, view, unsaved) {
    // A little wider than the tab, for its frame.
    const width = (this.widths[this.shown.indexOf(view.id)] ?? tabWidth(this.labelOf(view, unsaved), false)) + 6;
    // A solid frame, so the tabs under it don't show through, tinted with the accent.
    return div()
      .id(`${id}-lifted`)
      .absolute()
      .top(4)
      .left(this.drag.x - this.drag.grab)
      .w(width)
      .h(TAB_H - 6)
      .rounded(7)
      .border_1()
      .border_color(t.accent)
      .bg(t.background)
      .shadow_lg()
      .overflow_hidden()
      .child(
        h_flex()
          .size_full()
          .px(BAR.pad)
          .gap(BAR.inner)
          .items_center()
          .bg(`${t.accent}26`)
          .text_size(TYPE.cardTitle)
          .font_medium()
          .text_color(t.foreground)
          .child(svg(layoutIcon(view.layout)).size(BAR.icon).flex_none())
          .child(div().flex_1().min_w(0).truncate().child(view.name))
          .when(unsaved, (el) => el.child(div().flex_none().size(BAR.dot).rounded_full().bg(warningColor(t)))),
      );
  }
}
