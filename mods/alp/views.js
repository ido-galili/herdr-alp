// The Alp tab's views, as data: each tab is a name plus a layout (Dashboard, Board, Table or
// Herds), and you can add, rename, duplicate, reorder and delete them. No UI, no Herdr: every
// function here takes views and gives back new ones, never changing what it was given.
//
// settings.json keeps them under `views`; without that key Alp shows the three starting views,
// which keep the old tab ids ("dashboard", "board", "herds") so links and the remembered tab keep
// working. A view's dashboard layouts are under `dashboards[<view id>]` (config.js).
//
//   { id, name, layout: "dashboard", switch, gridColumns? }    switch: a layout per workspace;
//                                                               gridColumns: 4, 6, 8, 10 or 12, its
//                                                               grid's columns (none: 4, as before)
//   { id, name, layout: "board", workspace?, boardView?, source? }  boardView overrides the workspace's;
//                                                               source { filter } names the saved board filter
//                                                               boardView.query was copied from
//   { id, name, layout: "table", source?, columns?, sort? }    source as a widget's: a filter or its own
//   { id, name, layout: "herds", herds?: { mode?, spaces? } }
//
// Any other field a view has (from a newer Alp, say) is kept as it is.

/**
 * The four layouts a view can have, in the order New view lists them, each with its label and
 * the icon its tabs show (a view has no icon of its own).
 * @type {Readonly<Record<"dashboard" | "board" | "table" | "herds", { id: string, label: string, icon: string }>>}
 */
export const LAYOUTS = Object.freeze({
  dashboard: Object.freeze({ id: "dashboard", label: "Dashboard", icon: "view-overview.svg" }),
  board: Object.freeze({ id: "board", label: "Board", icon: "view-board.svg" }),
  table: Object.freeze({ id: "table", label: "Table", icon: "view-table.svg" }),
  herds: Object.freeze({ id: "herds", label: "Herds", icon: "view-herds.svg" }),
});

/** The views Alp starts with, in order, with their default settings. */
export const STARTING_VIEWS = Object.freeze([
  Object.freeze({ id: "dashboard", name: "Overview", layout: "dashboard", switch: true }),
  Object.freeze({ id: "board", name: "Board", layout: "board" }),
  Object.freeze({ id: "herds", name: "Herds", layout: "herds" }),
]);

/**
 * The other names `props.tab` and a remembered tab take for a starting view: the Overview was
 * the Dashboard tab, and the old Today view's lists are on the Overview now.
 */
const STARTING_ALIASES = new Map([
  ["dashboard", "dashboard"],
  ["overview", "dashboard"],
  ["today", "dashboard"],
  ["board", "board"],
  ["herds", "herds"],
]);

/** The name that opens Settings, which is the header's button and never a view. */
const SETTINGS = "settings";

/** The characters a new view id is made of. */
const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

/** The sorts a Table view knows. */
const SORT_DIRS = ["asc", "desc"];

/** The ways the Herds layout draws your sessions. */
const HERDS_MODES = ["map", "cards"];

/**
 * A deep copy of plain JSON data.
 * @param {any} value Data that JSON can hold.
 * @returns {any} The copy.
 */
const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/**
 * Whether a value is a plain object, not an array or null.
 * @param {unknown} value Any value.
 * @returns {boolean} True for `{ ... }`.
 */
const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Whether a value is a list of strings.
 * @param {unknown} value Any value.
 * @returns {boolean} True for `string[]`, empty included.
 */
const strings = (value) => Array.isArray(value) && value.every((each) => typeof each === "string");

/**
 * A name as views compare them: names differ by more than case.
 * @param {string} name A view's name.
 * @returns {string} The key.
 */
const nameKey = (name) => name.trim().toLowerCase();

/**
 * The name a view gets when it has none: a starting view's own name, else its layout's label.
 * @param {string} id The view's id.
 * @param {string} layout The view's layout.
 * @returns {string} The name.
 */
function defaultName(id, layout) {
  return STARTING_VIEWS.find((view) => view.id === id)?.name ?? LAYOUTS[layout]?.label ?? "View";
}

/**
 * One view's fields checked for its layout: a field of the wrong shape is left out, so the view
 * reads as if it had none (a Board view without `boardView` shows the workspace's own filter),
 * and a Dashboard view's `switch` is true unless it is false. Fields of another layout and fields
 * Alp doesn't know are kept. The id and name are trimmed but not filled in or made unique.
 * @param {unknown} entry One stored view.
 * @returns {object | null} A new view, or null when it has no layout Alp knows.
 */
function normalizeView(entry) {
  if (!plain(entry) || !Object.hasOwn(LAYOUTS, entry.layout)) return null;
  const { id, name, layout, ...rest } = copy(entry);
  const view = {
    id: typeof id === "string" ? id.trim() : "",
    name: typeof name === "string" ? name.trim() : "",
    layout,
    ...rest,
  };
  if (layout === "dashboard") {
    view.switch = view.switch !== false;
    // Its grid's column count (dashboard-grid.js `COLUMN_CHOICES`); without one it has 4.
    if (![4, 6, 8, 10, 12].includes(view.gridColumns)) delete view.gridColumns;
  }
  if (layout === "board") {
    if (typeof view.workspace !== "string" || !view.workspace.trim()) delete view.workspace;
    if (plain(view.boardView)) {
      if (typeof view.boardView.query !== "string") delete view.boardView.query;
      if (!strings(view.boardView.statuses)) delete view.boardView.statuses;
    } else delete view.boardView;
  }
  if (layout === "table") {
    const source = view.source;
    // A saved filter (filters.js), a search of its own, or a board's items.
    const known =
      plain(source) &&
      ((source.kind === undefined && typeof source.filter === "string" && source.filter.length > 0) ||
        (source.kind === "search" && typeof source.query === "string") ||
        (source.kind === "board" && typeof source.workspace === "string"));
    if (!known) delete view.source;
    if (Array.isArray(view.columns)) {
      const ids = view.columns.filter((column) => typeof column === "string" && column && column !== "title");
      view.columns = ["title", ...new Set(ids)];
    } else delete view.columns;
    const sort = view.sort;
    const sortable = plain(sort) && typeof sort.by === "string" && sort.by && SORT_DIRS.includes(sort.dir);
    if (sort !== null && !sortable) delete view.sort;
  }
  if (layout === "herds") {
    if (plain(view.herds)) {
      if (!HERDS_MODES.includes(view.herds.mode)) delete view.herds.mode;
      if (view.herds.spaces !== "all" && !strings(view.herds.spaces)) delete view.herds.spaces;
    } else delete view.herds;
  }
  return view;
}

/**
 * The views from the settings file's `views`: the starting views when it is missing, not a list,
 * or holds no view Alp can draw. An entry without a layout Alp knows is dropped; an id that is
 * missing, "settings" or already taken gets a new one (the same each time the file is read); a
 * name that is empty becomes the layout's label, and a name another view has (in any case) gets
 * " 2", " 3"…
 * @param {unknown} raw The file's `views`.
 * @returns {object[]} The views, at least one; new objects, `raw` is not changed.
 */
export function normalizeViews(raw) {
  const entries = Array.isArray(raw) ? raw.map(normalizeView).filter(Boolean) : [];
  if (!entries.length) return copy(STARTING_VIEWS);
  const ids = new Set();
  const views = [];
  for (const view of entries) {
    let id = view.id && view.id !== SETTINGS ? view.id : "";
    if (!id || ids.has(id)) {
      // A missing id is "view-1", "view-2"…; a taken one "board-2": the same each time the file is read.
      const base = id || "view";
      let n = id ? 2 : 1;
      while (ids.has(`${base}-${n}`)) n += 1;
      id = `${base}-${n}`;
    }
    ids.add(id);
    const name = uniqueName(views, view.name || defaultName(id, view.layout));
    views.push({ ...view, id, name });
  }
  return views;
}

/**
 * The view a name stands for, as `props.tab` and the remembered tab give it: by id, then by name
 * (in any case), then an old tab's name: "dashboard", "overview" and "today" are the Overview,
 * "board" and "herds" theirs. When that starting view was deleted, the first view with its
 * layout stands in. "settings" is never a view (the caller opens Settings in place).
 * @param {object[]} views The views.
 * @param {unknown} nameOrId A view's id or name, or an old tab's name.
 * @returns {object | null} The view, or null when the name is no view.
 */
export function viewNamed(views, nameOrId) {
  if (typeof nameOrId !== "string" || !nameOrId.trim()) return null;
  const key = nameKey(nameOrId);
  if (key === SETTINGS) return null;
  const list = views ?? [];
  const byId = list.find((view) => view.id === nameOrId.trim());
  if (byId) return byId;
  const byName = list.find((view) => nameKey(view.name) === key);
  if (byName) return byName;
  const startId = STARTING_ALIASES.get(key);
  if (!startId) return null;
  const start = STARTING_VIEWS.find((view) => view.id === startId);
  return list.find((view) => view.id === startId) ?? list.find((view) => view.layout === start.layout) ?? null;
}

/**
 * A name no other view has, in any case: the name itself when it is free, else with " 2", " 3"…
 * (a name already ending in a number counts on from it: "Board 2" becomes "Board 3").
 * @param {object[]} views The views.
 * @param {string} name The name wanted; an empty one reads as "View".
 * @param {string} [exceptId] The view being renamed, whose own name doesn't count.
 * @returns {string} The name, trimmed.
 */
export function uniqueName(views, name, exceptId) {
  const wanted = String(name ?? "").trim() || "View";
  const taken = new Set((views ?? []).filter((view) => view.id !== exceptId).map((view) => nameKey(view.name)));
  if (!taken.has(nameKey(wanted))) return wanted;
  const numbered = /^(.*\S)\s+(\d+)$/.exec(wanted);
  const base = numbered ? numbered[1] : wanted;
  let n = numbered ? Number(numbered[2]) + 1 : 2;
  while (taken.has(nameKey(`${base} ${n}`))) n += 1;
  return `${base} ${n}`;
}

/**
 * A new view id, short and random ("v7k2"), that no view has and that isn't a starting view's
 * id, an old tab's name or "settings".
 * @param {Array<{ id: string } | string>} views The views, or ids already taken (a layout's, say).
 * @param {() => number} [random] A source of numbers in [0, 1), Math.random by default.
 * @returns {string} The id.
 */
export function newViewId(views, random = Math.random) {
  const taken = new Set([
    SETTINGS,
    ...STARTING_ALIASES.keys(),
    ...(views ?? []).map((each) => (typeof each === "string" ? each : each?.id)),
  ]);
  for (let length = 3; ; length += 1) {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      let id = "v";
      for (let i = 0; i < length; i += 1) id += ID_CHARS[Math.floor(random() * ID_CHARS.length)];
      if (!taken.has(id)) return id;
    }
  }
}

/**
 * The views with one renamed. The name is trimmed and made unique; an empty name changes nothing.
 * @param {object[]} views The views.
 * @param {string} id The view to rename.
 * @param {string} name Its new name.
 * @returns {object[]} New views, or `views` itself when nothing changed.
 */
export function renameView(views, id, name) {
  const index = views.findIndex((view) => view.id === id);
  if (index < 0 || !String(name ?? "").trim()) return views;
  const unique = uniqueName(views, name, id);
  if (unique === views[index].name) return views;
  return views.map((view, at) => (at === index ? { ...view, name: unique } : view));
}

/**
 * The views with one moved to another place.
 * @param {object[]} views The views.
 * @param {string} id The view to move.
 * @param {number} toIndex Its place afterwards, from 0; one past either end is the end.
 * @returns {object[]} New views, or `views` itself when nothing moved.
 */
export function moveView(views, id, toIndex) {
  const from = views.findIndex((view) => view.id === id);
  if (from < 0 || !Number.isFinite(toIndex)) return views;
  const to = Math.min(views.length - 1, Math.max(0, Math.trunc(toIndex)));
  if (to === from) return views;
  const next = views.filter((view) => view.id !== id);
  next.splice(to, 0, views[from]);
  return next;
}

/**
 * The views with a copy of one right after it, named "<name> copy" (made unique) under a new id,
 * and its dashboard layouts copied under that id. (A view whose layouts were never edited has
 * none to copy: only the Overview draws a default layout, so the caller copies that in first.)
 * @param {object[]} views The views.
 * @param {string} id The view to copy.
 * @param {Record<string, object> | null | undefined} dashboards The layouts by view id (config.js).
 * @returns {{ views: object[], dashboards: Record<string, object>, id: string } | null} New views
 *   and layouts and the copy's id, or null when there is no such view.
 */
export function duplicateView(views, id, dashboards) {
  const index = views.findIndex((view) => view.id === id);
  if (index < 0) return null;
  const layouts = dashboards ?? {};
  const newId = newViewId([...views, ...Object.keys(layouts)]);
  const original = views[index];
  const view = { ...copy(original), id: newId, name: uniqueName(views, `${original.name} copy`) };
  const next = [...views.slice(0, index + 1), view, ...views.slice(index + 1)];
  const nextLayouts = { ...layouts };
  if (layouts[id] !== undefined) nextLayouts[newId] = copy(layouts[id]);
  return { views: next, dashboards: nextLayouts, id: newId };
}

/**
 * The views with one deleted, its dashboard layouts too, and what Undo needs to put both back.
 * The last view can't be deleted.
 * @param {object[]} views The views.
 * @param {string} id The view to delete.
 * @param {Record<string, object> | null | undefined} dashboards The layouts by view id.
 * @returns {{ views: object[], dashboards: Record<string, object>,
 *   undo: { view: object, index: number, layouts: object | null } } | null} New views and layouts,
 *   or null when it is the last view or there is no such view.
 */
export function deleteView(views, id, dashboards) {
  const index = views.findIndex((view) => view.id === id);
  if (index < 0 || views.length <= 1) return null;
  const { [id]: layouts = null, ...rest } = dashboards ?? {};
  return {
    views: views.filter((view) => view.id !== id),
    dashboards: rest,
    undo: { view: views[index], index, layouts },
  };
}

/**
 * The views with a deleted one put back at its place, and its layouts too. Should a view added
 * since have taken its id or its name, it comes back under a new id or with " 2".
 * @param {object[]} views The views.
 * @param {Record<string, object> | null | undefined} dashboards The layouts by view id.
 * @param {{ view: object, index: number, layouts: object | null }} undo What `deleteView` gave.
 * @returns {{ views: object[], dashboards: Record<string, object> }} New views and layouts.
 */
export function undoDelete(views, dashboards, undo) {
  const layouts = { ...dashboards };
  const clash = views.some((view) => view.id === undo.view.id);
  const id = clash ? newViewId([...views, ...Object.keys(layouts)]) : undo.view.id;
  const view = { ...undo.view, id, name: uniqueName(views, undo.view.name) };
  const next = [...views];
  next.splice(Math.min(Math.max(0, undo.index), next.length), 0, view);
  if (undo.layouts) layouts[id] = copy(undo.layouts);
  return { views: next, dashboards: layouts };
}

/**
 * The views with a new one at the end: its fields checked as `normalizeViews` does, an id given
 * when it has none (or one that is taken), and its name made unique (its layout's label when empty).
 * @param {object[]} views The views.
 * @param {object} view The new view, with at least a `layout`.
 * @returns {object[]} New views; the added view is the last one.
 * @throws {Error} When the view has no layout Alp knows.
 */
export function addView(views, view) {
  const checked = normalizeView(view);
  if (!checked) throw new Error(`A view needs a layout: ${Object.keys(LAYOUTS).join(", ")}.`);
  const taken = !checked.id || checked.id === SETTINGS || views.some((each) => each.id === checked.id);
  const id = taken ? newViewId(views) : checked.id;
  const name = uniqueName(views, checked.name || LAYOUTS[checked.layout].label);
  return [...views, { ...checked, id, name }];
}

/**
 * The views with one changed by a patch of its fields: a field set to undefined is removed (a
 * Board view without `boardView` shows the workspace's own), the id stays, a name is made unique
 * (an empty one is ignored), and the result is checked as `normalizeViews` does.
 * @param {object[]} views The views.
 * @param {string} id The view to change.
 * @param {object} patch The fields to set.
 * @returns {object[]} New views, or `views` itself when there is no such view or the patch
 *   would leave it without a layout Alp knows.
 */
export function updateView(views, id, patch) {
  const index = views.findIndex((view) => view.id === id);
  if (index < 0 || !plain(patch)) return views;
  const merged = { ...views[index], ...patch, id };
  for (const [key, value] of Object.entries(patch)) if (value === undefined) delete merged[key];
  const checked = normalizeView(merged);
  if (!checked) return views;
  checked.name = checked.name ? uniqueName(views, checked.name, id) : views[index].name;
  return views.map((view, at) => (at === index ? checked : view));
}

/**
 * The starting views that aren't among the views (by id), with their default settings, for
 * Settings › Views › Restore default views.
 * @param {object[]} views The views.
 * @returns {object[]} New copies of the missing starting views, in their order; empty when none.
 */
export function missingStartingViews(views) {
  const ids = new Set((views ?? []).map((view) => view.id));
  return copy(STARTING_VIEWS.filter((view) => !ids.has(view.id)));
}

/**
 * The views with every missing starting view added back with its default settings, each at the
 * place it had among the starting views (the Overview first, then Board, then Herds), as far as
 * the list reaches. Other views stay as they are; a restored view whose name another view has
 * now gets " 2".
 * @param {object[]} views The views.
 * @returns {object[]} New views, or `views` itself when none was missing.
 */
export function restoreDefaultViews(views) {
  const missing = new Set(missingStartingViews(views).map((view) => view.id));
  if (!missing.size) return views;
  const next = [...views];
  STARTING_VIEWS.forEach((start, index) => {
    if (!missing.has(start.id)) return;
    next.splice(Math.min(index, next.length), 0, { ...copy(start), name: uniqueName(next, start.name) });
  });
  return next;
}

/**
 * Plain JSON data written the same way whatever its keys' order, with undefined and null left
 * out, to tell whether two values say the same.
 * @param {unknown} value Any JSON data.
 * @returns {string} The canonical text; "" for undefined and null.
 */
function canonical(value) {
  if (value === undefined || value === null) return "";
  if (Array.isArray(value)) return `[${value.map((each) => canonical(each) || "null").join(",")}]`;
  if (plain(value)) {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined && value[key] !== null)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** The fields a draft of each layout can change before Save, as `isUnsaved` compares them. */
const DRAFT_FIELDS = { board: ["boardView"], table: ["columns", "sort", "source"] };

/**
 * Whether a Board or Table view's draft (its filter, columns, sort or rows, changed in place and
 * not saved yet) differs from the view, for the orange unsaved dot. Only the fields the draft has
 * are compared: `boardView` for a Board view, `columns`, `sort` and `source` for a Table view. A
 * field the view lacks is the same as null or undefined in the draft; keys' order doesn't count,
 * a list's order does. Dashboard and Herds views are never unsaved.
 * @param {object} view The view, as saved.
 * @param {object | null | undefined} draft The draft, or nothing when it hasn't been changed.
 * @returns {boolean} True when the draft has a change to save.
 */
export function isUnsaved(view, draft) {
  const fields = DRAFT_FIELDS[view?.layout];
  if (!fields || !plain(draft)) return false;
  return fields.some((field) => field in draft && canonical(draft[field]) !== canonical(view[field]));
}
