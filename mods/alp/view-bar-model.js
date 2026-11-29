// The view bar's and the New view panel's sums, kept apart from what draws them (view-bar.js,
// view-panel.js) so they can be tested: which tabs fit in the bar and which go into "▾ N more"
// (the open view always stays), where a dragged tab drops, the ▾ menu's items for each layout,
// and the panel's draft: what each layout starts with, a copy of another view, and the view that
// Create or Save hands over.
//
// Nothing here reads Herdr or the views model (views.js): it takes plain views and settings.

import { DRAG_SLOP } from "./dashboard-drag.js";

/**
 * The saved filter a view's source points at: its `filter` when it has no `kind` (an inline board
 * source's `filter` is the Board's text). As filter-picker.js's, kept here so this model loads
 * without Herdr.
 * @param {object | null | undefined} source The source.
 * @returns {string | null} The filter's id.
 */
const savedFilterId = (source) =>
  source &&
  typeof source === "object" &&
  source.kind === undefined &&
  typeof source.filter === "string" &&
  source.filter
    ? source.filter
    : null;

/** The four layouts in the order the panel shows them, with their words and icons. */
export const LAYOUT_INFO = {
  dashboard: { label: "Dashboard", blurb: "Widgets on a grid", icon: "mods/alp/view-overview.svg" },
  board: { label: "Board", blurb: "A workspace's board, filtered", icon: "mods/alp/view-board.svg" },
  table: { label: "Table", blurb: "Issues or PRs as rows", icon: "mods/alp/view-table.svg", tag: "NEW" },
  herds: { label: "Herds", blurb: "Your sessions, Map or Cards", icon: "mods/alp/view-herds.svg" },
};

/** The layouts, in the panel's order. */
export const LAYOUT_ORDER = ["dashboard", "board", "table", "herds"];

/** How far a press must move before a tab lifts, the same rule as widgets. */
export const TAB_SLOP = DRAG_SLOP;

/**
 * The bar's measures in unzoomed pixels: the space between tabs, a tab's padding either side,
 * its icon and the gaps inside it, the unsaved dot, the ▾, and roughly how wide a letter of a
 * name is (12.5 px, medium). `more` is "▾ N more"'s width, `newView` and `plus` New view's, wide
 * and narrow. `spare` is kept free for the ▾ that shows on a hovered tab.
 */
export const BAR = {
  gap: 14,
  pad: 4,
  icon: 13,
  inner: 6,
  dot: 6,
  caret: 16,
  letter: 6.7,
  more: 70,
  newView: 82,
  plus: 22,
  spare: 22,
};

/**
 * A view's icon: its layout's (V4: a view has no icon of its own).
 * @param {string} layout The layout.
 * @returns {string} The icon's path; the Dashboard's for an unknown layout.
 */
export const layoutIcon = (layout) => (LAYOUT_INFO[layout] ?? LAYOUT_INFO.dashboard).icon;

/**
 * The width of a tab's label, the part measured: its icon, name and unsaved dot. Before a tab
 * is drawn it is guessed from its name.
 * @param {string} name The view's name.
 * @param {boolean} [unsaved] Whether it shows the orange dot.
 * @returns {number} The width in unzoomed pixels.
 */
export function estimateLabel(name, unsaved = false) {
  const text = Math.ceil(String(name ?? "").length * BAR.letter);
  return BAR.icon + BAR.inner + text + (unsaved ? BAR.inner + BAR.dot : 0);
}

/**
 * A whole tab's width from its label's: the padding, and the ▾ when it shows.
 * @param {number} label The label's width.
 * @param {boolean} caret Whether the ▾ shows (the open view, or a hovered one).
 * @returns {number} The width in unzoomed pixels.
 */
export const tabWidth = (label, caret) => label + 2 * BAR.pad + (caret ? BAR.inner + BAR.caret : 0);

/**
 * Which tabs the bar shows and which go into "▾ N more". Every tab shows when they all fit with
 * New view after them. Otherwise "▾ N more" takes its place too, the open view keeps its place,
 * and the others show in order while they fit; the rest are listed in "▾ N more", in order.
 * @param {{ id: string }[]} views The views, in order.
 * @param {string | null} activeId The open view.
 * @param {(id: string) => number} widthOf A tab's width, the ▾ included on the open one.
 * @param {number} room The bar's width.
 * @param {{ newWidth?: number }} [options] New view's width (narrow: its +).
 * @returns {{ shown: string[], more: string[] }} The ids shown in the bar and in "▾ N more", each in order.
 */
export function fitTabs(views, activeId, widthOf, room, { newWidth = BAR.newView } = {}) {
  const ids = views.map((view) => view.id);
  if (!ids.length) return { shown: [], more: [] };
  const sum = (list) => list.reduce((total, id) => total + widthOf(id) + BAR.gap, 0);
  if (sum(ids) + newWidth + BAR.spare <= room) return { shown: ids, more: [] };
  const active = ids.includes(activeId) ? activeId : ids[0];
  let left = room - BAR.spare - newWidth - BAR.more - BAR.gap - widthOf(active) - BAR.gap;
  const keep = new Set([active]);
  for (const id of ids) {
    if (id === active) continue;
    const need = widthOf(id) + BAR.gap;
    if (need > left) break;
    keep.add(id);
    left -= need;
  }
  return { shown: ids.filter((id) => keep.has(id)), more: ids.filter((id) => !keep.has(id)) };
}

/**
 * Where a dragged tab would go: the slot before the tab whose middle is right of the pointer,
 * counted among the tabs shown (0 is before the first, `widths.length` after the last).
 * @param {number[]} widths The shown tabs' widths, in order.
 * @param {number} x The pointer, from the bar's left edge.
 * @param {number} [gap] The space between tabs.
 * @returns {number} The slot.
 */
export function dropSlot(widths, x, gap = BAR.gap) {
  let left = 0;
  for (let index = 0; index < widths.length; index += 1) {
    if (x < left + widths[index] / 2) return index;
    left += widths[index] + gap;
  }
  return widths.length;
}

/**
 * Where the purple line for a slot sits: halfway into the space before the slot's tab (or after
 * the last one), from the bar's left edge.
 * @param {number[]} widths The shown tabs' widths, in order.
 * @param {number} slot The slot (`dropSlot`).
 * @param {number} [gap] The space between tabs.
 * @returns {number} The line's left edge.
 */
export function slotOffset(widths, slot, gap = BAR.gap) {
  let left = 0;
  for (let index = 0; index < slot && index < widths.length; index += 1) left += widths[index] + gap;
  return Math.max(0, left - gap / 2);
}

/**
 * The index a dragged view moves to in the whole list (as `moveView` takes it: its place once
 * moved) when dropped in a slot of the shown tabs, or null when the drop leaves it where it is.
 * @param {string[]} ids Every view's id, in order.
 * @param {string[]} shown The ids shown in the bar, in order (the dragged one among them).
 * @param {string} id The dragged view.
 * @param {number} slot The slot among the shown tabs (`dropSlot`).
 * @returns {number | null} The new index, or null for no move.
 */
export function moveTarget(ids, shown, id, slot) {
  const at = shown.indexOf(id);
  if (at < 0 || slot === at || slot === at + 1) return null;
  const rest = ids.filter((each) => each !== id);
  let index;
  if (slot < shown.length) index = rest.indexOf(shown[slot]);
  else {
    const last = shown.filter((each) => each !== id).at(-1);
    index = last === undefined ? rest.length : rest.indexOf(last) + 1;
  }
  if (index < 0) return null;
  return index === ids.indexOf(id) ? null : index;
}

/**
 * Whether a press has moved far enough to lift the tab.
 * @param {{ x: number, y: number }} start Where the press started.
 * @param {{ x: number, y: number }} now Where the pointer is.
 * @param {number} [zoom] The app's zoom: the slop is in unzoomed pixels.
 * @returns {boolean}
 */
export const lifts = (start, now, zoom = 1) => Math.hypot(now.x - start.x, now.y - start.y) >= TAB_SLOP * zoom;

/**
 * The ▾ menu's heading: the view's name and its layout, as the design writes it.
 * @param {{ name: string, layout: string }} view The view.
 * @returns {string} Such as "RELEASE WEEK · DASHBOARD".
 */
export const menuHeading = (view) =>
  `${view.name} · ${(LAYOUT_INFO[view.layout] ?? LAYOUT_INFO.dashboard).label}`.toUpperCase();

/**
 * The ▾ menu's rows for a view: Rename; Edit layout (Dashboard) or Save and Discard (Board,
 * Table; only while the view is unsaved); View settings…; Duplicate view; Move left and right
 * (not past the ends); Delete view (not the last view). `{ separator: true }` draws a line.
 * @param {{ layout: string }} view The view.
 * @param {{ index: number, count: number, unsaved?: boolean }} where Its place among `count`
 *   views, and whether it is unsaved.
 * @returns {({ id: string, label: string, note?: string, disabled?: boolean, danger?: boolean,
 *   tooltip?: string } | { separator: true })[]} The rows.
 */
export function menuItems(view, { index, count, unsaved = false }) {
  const items = [{ id: "rename", label: "Rename", note: "double-click" }];
  if (view.layout === "dashboard") items.push({ id: "editLayout", label: "Edit layout" });
  if (view.layout === "board" || view.layout === "table") {
    const what = view.layout === "board" ? "filter" : "columns, sort and filter";
    items.push(
      {
        id: "save",
        label: "Save changes",
        disabled: !unsaved,
        tooltip: unsaved ? `Keep this ${what} in the view` : "Nothing to save",
      },
      {
        id: "discard",
        label: "Discard changes",
        disabled: !unsaved,
        tooltip: unsaved ? "Put the saved view back" : "Nothing to discard",
      },
    );
  }
  items.push(
    { id: "viewSettings", label: "View settings…" },
    { id: "duplicate", label: "Duplicate view" },
    { separator: true },
    { id: "moveLeft", label: "Move left", disabled: index <= 0 },
    { id: "moveRight", label: "Move right", disabled: index >= count - 1 },
    { separator: true },
    {
      id: "delete",
      label: "Delete view",
      danger: true,
      disabled: count <= 1,
      tooltip: count <= 1 ? "The last view can't be deleted" : "Undo shows after it goes",
    },
  );
  return items;
}

/**
 * A name made unique among the views (" 2", " 3"… after a clash, compared without case), as the
 * views model does; the panel uses it to say what a clashing name will be saved as.
 * @param {{ id: string, name: string }[]} views The views.
 * @param {string} name The name wanted.
 * @param {string} [exceptId] A view not to compare with (the one being renamed).
 * @returns {string} The name, trimmed and unique; "" for an empty one.
 */
export function uniqueName(views, name, exceptId) {
  const base = String(name ?? "").trim();
  if (!base) return "";
  const taken = new Set(
    views.filter((view) => view.id !== exceptId).map((view) => String(view.name ?? "").toLowerCase()),
  );
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n += 1) {
    const next = `${base} ${n}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
}

/**
 * The workspaces that have a project board, which a Board view or a table's board rows can use.
 * @param {{ workspaces?: { name: string, board?: object | null }[] } | null} config The settings.
 * @returns {string[]} Their names, in the settings' order.
 */
export const boardWorkspaces = (config) => (config?.workspaces ?? []).filter((ws) => ws.board).map((ws) => ws.name);

/** The search a new Table view starts on. */
export const NEW_TABLE_QUERY = "is:issue is:open";

/**
 * The fields a layout starts with in the New view panel.
 * @param {string} layout The layout.
 * @returns {object} The layout's own fields.
 */
export function layoutDefaults(layout) {
  switch (layout) {
    case "dashboard":
      return { switch: true };
    case "board":
      return {};
    case "table":
      return { source: { kind: "search", query: NEW_TABLE_QUERY } };
    case "herds":
      return { herds: { mode: "map", spaces: "all" } };
    default:
      return {};
  }
}

/** Each layout's own fields, which a draft keeps only for its layout. */
const LAYOUT_FIELDS = {
  dashboard: ["switch"],
  board: ["workspace", "boardView", "source"],
  table: ["source", "columns", "sort"],
  herds: ["herds"],
};

/** Every layout's own field. */
const ALL_FIELDS = Object.values(LAYOUT_FIELDS).flat();

/**
 * A deep copy of plain JSON data.
 * @param {any} value The data.
 * @returns {any} The copy (undefined stays undefined).
 */
const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/**
 * The New view panel's first draft: no name, the Dashboard layout, from Blank.
 * @param {string} [layout] The layout it starts on.
 * @returns {{ name: string, layout: string, copyFrom: string | null }} The draft (with the
 *   layout's own fields).
 */
export const newDraft = (layout = "dashboard") => ({
  name: "",
  layout,
  copyFrom: null,
  ...layoutDefaults(layout),
});

/**
 * A View settings draft: a copy of the view.
 * @param {object} view The view.
 * @returns {object} The draft (`copyFrom` null).
 */
export const settingsDraft = (view) => ({ ...copy(view), copyFrom: null });

/**
 * The draft on another layout: its name stays, the old layout's fields go, the new one's
 * defaults come, and Start from goes back to Blank (a copy is of the same layout only).
 * @param {object} draft The draft.
 * @param {string} layout The layout picked.
 * @returns {object} The new draft.
 */
export function withLayout(draft, layout) {
  if (draft.layout === layout) return draft;
  const next = { ...draft, layout, copyFrom: null };
  for (const key of ALL_FIELDS) delete next[key];
  return { ...next, ...layoutDefaults(layout) };
}

/**
 * The views a new view can start as a copy of: those of the same layout.
 * @param {{ id: string, layout: string }[]} views The views.
 * @param {string} layout The draft's layout.
 * @param {string} [exceptId] A view to leave out (the one being edited).
 * @returns {object[]} The views, in order.
 */
export const copyChoices = (views, layout, exceptId) =>
  views.filter((view) => view.layout === layout && view.id !== exceptId);

/**
 * The draft started from a copy of a view: that view's own fields (a Dashboard's switch, a
 * Board's workspace and filter, a Table's rows, columns and sort, Herds' mode and spaces), its
 * name kept; or, for null, back to Blank with the layout's defaults.
 * @param {object} draft The draft.
 * @param {object | null} view The view to copy, of the draft's layout, or null for Blank.
 * @returns {object} The new draft.
 */
export function startFrom(draft, view) {
  const next = { ...draft };
  for (const key of ALL_FIELDS) delete next[key];
  if (!view) return { ...next, copyFrom: null, ...layoutDefaults(draft.layout) };
  for (const key of LAYOUT_FIELDS[draft.layout] ?? []) {
    if (view[key] !== undefined) next[key] = copy(view[key]);
  }
  return { ...next, copyFrom: view.id };
}

/**
 * The table source a draft shows: its source, or a search for a draft without one.
 * @param {object} draft The draft.
 * @returns {{ kind: "search", query: string } | { kind: "board", workspace?: string, filter: string }}
 */
export const tableSource = (draft) => draft.source ?? { kind: "search", query: NEW_TABLE_QUERY };

/**
 * A table draft's rows from the other kind of source: a search, or a workspace's board (the
 * first one with a board, on its filter).
 * @param {object} draft The draft.
 * @param {"search" | "board"} kind The source kind picked.
 * @param {object | null} config The settings.
 * @returns {object} The new draft.
 */
export function withRowsFrom(draft, kind, config) {
  const source = tableSource(draft);
  if (source.kind === kind) return draft;
  if (kind === "search") return { ...draft, source: { kind: "search", query: NEW_TABLE_QUERY } };
  const workspace = boardWorkspaces(config)[0];
  return { ...draft, source: { kind: "board", ...(workspace ? { workspace } : {}), filter: "" } };
}

/**
 * Why a draft can't be created or saved yet, or null when it can.
 * @param {object} draft The draft.
 * @param {object | null} config The settings.
 * @returns {string | null} The reason, as the panel's footer says it.
 */
export function draftProblem(draft, config) {
  if (!String(draft.name ?? "").trim()) return "A view needs a name";
  if (draft.layout === "table") {
    const source = tableSource(draft);
    if (source.kind === "search" && !String(source.query ?? "").trim()) return "Rows need a search";
    if (source.kind === "board" && !boardWorkspaces(config).includes(source.workspace))
      return "Pick a workspace with a board";
  }
  if (draft.layout === "herds" && Array.isArray(draft.herds?.spaces) && !draft.herds.spaces.length)
    return "Pick at least one space";
  return null;
}

/**
 * The view a draft makes: its name trimmed, its layout, and only that layout's own fields,
 * without empty ones (a Board's missing workspace is the shown one, a missing filter the
 * workspace's own). A View settings draft keeps its id and any field the panel doesn't edit.
 * @param {object} draft The draft.
 * @returns {object} The view (no `id` for a new one; the views model gives it one).
 */
export function draftView(draft) {
  const { copyFrom: _copyFrom, ...view } = copy(draft);
  view.name = String(view.name ?? "").trim();
  for (const key of ALL_FIELDS) {
    if (!(LAYOUT_FIELDS[view.layout] ?? []).includes(key)) delete view[key];
  }
  if (view.layout === "board") {
    if (!view.workspace) delete view.workspace;
    // A Board view's source is only ever a saved board filter (`{ filter }`).
    if (savedFilterId(view.source)) view.source = { filter: view.source.filter };
    else delete view.source;
    const boardView = view.boardView;
    if (boardView) {
      const clean = {};
      if (String(boardView.query ?? "").trim()) clean.query = boardView.query.trim();
      if (boardView.statuses?.length) clean.statuses = boardView.statuses;
      if (Object.keys(clean).length) view.boardView = { ...boardView, ...clean };
      else delete view.boardView;
    }
  }
  if (view.layout === "table") {
    const source = tableSource(view);
    view.source = savedFilterId(source)
      ? { filter: source.filter }
      : source.kind === "board"
        ? { ...source, filter: String(source.filter ?? "").trim() }
        : { ...source, query: String(source.query ?? "").trim() };
  }
  if (view.layout === "dashboard") view.switch = view.switch !== false;
  return view;
}

/**
 * Where the filter dialog starts for a draft: a Board's filter (its search and columns) or a
 * table's rows (the search, or the board filter), with the workspace it reads.
 * @param {object} draft The draft.
 * @returns {{ kind: "board" | "search", workspace?: string, query: string, statuses?: string[] } | null}
 *   What the panel's Filter… hands to `onOpenFilter`, or null for a layout without a filter and
 *   a table on a saved filter (the filter editor edits that).
 */
export function filterStart(draft) {
  if (draft.layout === "board") {
    return {
      kind: "board",
      ...(draft.workspace ? { workspace: draft.workspace } : {}),
      query: draft.boardView?.query ?? "",
      statuses: draft.boardView?.statuses ?? [],
    };
  }
  if (draft.layout === "table") {
    const source = tableSource(draft);
    if (savedFilterId(source)) return null;
    return source.kind === "board"
      ? { kind: "board", ...(source.workspace ? { workspace: source.workspace } : {}), query: source.filter ?? "" }
      : { kind: "search", query: source.query ?? "" };
  }
  return null;
}

/**
 * The draft with a filter the dialog saved: a Board's search and columns, or a table's search or
 * board filter. A table on a saved filter stays as it is: the filter editor changes that.
 * @param {object} draft The draft.
 * @param {{ query: string, statuses?: string[] }} filter What the dialog saved.
 * @returns {object} The new draft.
 */
export function withFilter(draft, { query, statuses }) {
  if (draft.layout === "board") {
    return {
      ...draft,
      boardView: { ...draft.boardView, query, ...(statuses ? { statuses } : {}) },
    };
  }
  if (draft.layout === "table") {
    const source = tableSource(draft);
    if (savedFilterId(source)) return draft;
    return { ...draft, source: source.kind === "board" ? { ...source, filter: query } : { ...source, query } };
  }
  return draft;
}
