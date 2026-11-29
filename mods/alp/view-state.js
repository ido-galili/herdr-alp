// What main.js works out about the shown view, kept apart from what draws it so it can be
// tested: which view a tab name opens, the board a Board view shows (its workspace, and its own
// filter over the default), the drafts behind a Board's or a Table's unsaved dot, which
// sessions a Herds view shows, and the dashboard layouts every Dashboard view keeps.
//
// Nothing here reads Herdr: it takes plain views, settings and sessions (views.js has the views'
// own model, table-model.js the table's).

import { DEFAULT_BOARD_VIEW } from "./defaults.js";
import { sourceOf } from "./filters.js";
import { savedFilterId } from "./filter-picker.js";
import { STARTING_VIEWS, viewNamed } from "./views.js";
import { shownColumns } from "./table-model.js";
import { ALL_REPOS, OVERVIEW, defaultLayout, layoutFor, scopeKey } from "./widget-schema.js";

/** The tab name that opens Settings, which is the header's button and never a view. */
export const SETTINGS_TAB = "settings";

/** The starting Board's id: the boards' model is fetched with its filter (`boardBase`). */
const STARTING_BOARD = "board";

/**
 * Whether two plain values hold the same data, whatever their keys' order; undefined and null
 * read as nothing, so a field left out equals one set to null.
 * @param {unknown} one A value.
 * @param {unknown} other Another value.
 * @returns {boolean}
 */
export function same(one, other) {
  return canonical(one) === canonical(other);
}

/**
 * Plain data written the same way whatever its keys' order, with undefined and null left out.
 * @param {unknown} value Any JSON data.
 * @returns {string} The canonical text; "" for undefined and null.
 */
function canonical(value) {
  if (value === undefined || value === null) return "";
  if (Array.isArray(value)) return `[${value.map((each) => canonical(each) || "null").join(",")}]`;
  if (typeof value === "object") {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined && value[key] !== null)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Whether a tab name opens Settings: "settings", in any case.
 * @param {unknown} name A tab's name, from `props.tab` or the remembered tab.
 * @returns {boolean}
 */
export const isSettingsTab = (name) => typeof name === "string" && name.trim().toLowerCase() === SETTINGS_TAB;

/**
 * The tab a copy opens on: `props.tab` when given (a view's id or name, an old tab's name, or
 * "settings"), else the one it showed last (never Settings, which opens in its own copy only),
 * else the Overview. The name is kept as it is, so a view the settings haven't been read for yet
 * still opens once they are (`shownView`).
 * @param {unknown} propsTab `props.tab`.
 * @param {unknown} remembered The remembered tab (`alp.tab`).
 * @returns {string} The tab's name.
 */
export function startingTab(propsTab, remembered) {
  if (typeof propsTab === "string" && propsTab.trim()) return propsTab.trim();
  if (typeof remembered === "string" && remembered.trim() && !isSettingsTab(remembered)) return remembered.trim();
  return OVERVIEW;
}

/**
 * The view a tab name shows: the view it names (views.js `viewNamed`: by id, by name, or an old
 * tab's name), else the first view, as after the view it named was deleted.
 * @param {object[]} views The views, at least one.
 * @param {string} tab The tab's name.
 * @returns {object | null} The view; null only when there are no views.
 */
export function shownView(views, tab) {
  return viewNamed(views, tab) ?? views?.[0] ?? null;
}

/**
 * A workspace as the Board reads it, with a Board filter laid over the one it carries (the
 * default, `iteration:@current` and every status, when it carries none): the parts the filter
 * has (its search, its columns) in place of those. The settings' workspaces carry no filter; each
 * Board view has its own (`boardView`).
 * @param {object} ws The workspace, with `boardView` or without.
 * @param {{ query?: string, statuses?: string[] } | null | undefined} filter The filter.
 * @returns {object} A copy with `boardView` set; `ws` is not changed.
 */
export function withBoardFilter(ws, filter) {
  const own = ws.boardView ?? {};
  const query = typeof own.query === "string" ? own.query : DEFAULT_BOARD_VIEW.query;
  const statuses = Array.isArray(own.statuses) ? own.statuses : [...DEFAULT_BOARD_VIEW.statuses];
  return {
    ...ws,
    boardView: {
      ...own,
      query: typeof filter?.query === "string" ? filter.query : query,
      statuses: Array.isArray(filter?.statuses) ? filter.statuses : statuses,
    },
  };
}

/**
 * The starting Board's own filter: the boards' model (each workspace's board fetched at
 * Refresh) is fetched with it, so the starting Board draws from the model and any other Board
 * view's filter is fetched apart.
 * @param {object | null} config The settings.
 * @returns {{ query?: string, statuses?: string[] } | null}
 */
export function startingBoardFilter(config) {
  const views = config?.views ?? STARTING_VIEWS;
  return views.find((view) => view.id === STARTING_BOARD && view.layout === "board")?.boardView ?? null;
}

/**
 * A workspace as the boards' model fetches it: the starting Board's filter over the default.
 * @param {object} ws The workspace, as the settings have it.
 * @param {object | null} config The settings.
 * @returns {object} A copy with `boardView`.
 */
export const boardBase = (ws, config) => withBoardFilter(ws, startingBoardFilter(config));

/**
 * The board a Board view shows. Its workspace is the view's `workspace` when that has a board;
 * without one, the workspace shown (the starting Board's way), else the first with a board. Its
 * filter is the draft's, else the view's own `boardView` (each part it has), else the default. A
 * view on a saved board filter (`source: { filter }`) takes that filter's search, and its
 * workspace when the view names none.
 *
 * `owned` is always true: the filter dialog's Save keeps the change as the view's draft (the
 * orange dot) until Save writes it to the view, the starting Board's too.
 * @param {object} view The Board view.
 * @param {object | null} config The settings.
 * @param {string | null | undefined} shownName The workspace the header's switch shows.
 * @param {{ boardView?: object } | null} [draft] The view's unsaved filter, if any.
 * @returns {{ boards: object[], ws: object | null, base: object | null, owned: boolean,
 *   pinned: boolean, lost: string | null }} `boards`: the workspaces with a board, for the
 *   switch. `ws`: the workspace as the board reads it, the filter laid over; `base`: as the
 *   settings have it. `pinned`: the view keeps to its own workspace (no switch). `lost`: the
 *   workspace the view names when the settings have no board for it.
 */
export function boardFor(view, config, shownName, draft = null) {
  const boards = (config?.workspaces ?? []).filter((ws) => ws.board);
  const saved = savedFilterId(view?.source) ? sourceOf(view, config?.filters ?? []) : null;
  const own = saved?.kind === "board" ? { ...view?.boardView, query: saved.filter ?? "" } : view?.boardView;
  const named =
    typeof view?.workspace === "string" && view.workspace
      ? view.workspace
      : saved?.kind === "board" && typeof saved.workspace === "string" && saved.workspace
        ? saved.workspace
        : null;
  const pinned = named ? (boards.find((ws) => ws.name === named) ?? null) : null;
  const found = pinned ?? boards.find((ws) => ws.name === shownName) ?? boards[0] ?? null;
  const base = found ? boardBase(found, config) : null;
  const owned = true;
  const lost = named && !pinned ? named : null;
  const ws = base ? withBoardFilter(withBoardFilter(found, own), draft?.boardView) : null;
  return { boards, ws, base, owned, pinned: Boolean(pinned), lost };
}

/**
 * The draft a Board view keeps after the filter dialog saved: the filter and columns, or null
 * when they are what the view saves already (its own filter over the default), so the dot
 * shows only for a real change.
 * @param {object} view The Board view, as saved.
 * @param {object} base The workspace (`boardFor`'s `base`; the filter it carries is not read).
 * @param {{ query: string, statuses?: string[] }} filter What the dialog saved.
 * @returns {{ boardView: { query: string, statuses: string[] } } | null}
 */
export function boardDraft(view, base, filter) {
  // The view's own filter over the default, not over the filter `base` carries.
  const { boardView: _carried, ...ws } = base ?? {};
  const saved = withBoardFilter(ws, view?.boardView).boardView;
  const next = {
    query: String(filter?.query ?? "").trim(),
    statuses: Array.isArray(filter?.statuses) ? [...filter.statuses] : [...(saved.statuses ?? [])],
  };
  const unchanged = next.query === String(saved.query ?? "").trim() && same(next.statuses, saved.statuses ?? []);
  return unchanged ? null : { boardView: next };
}

/**
 * The draft a Table view keeps after a change (table-view.js `onDraft` gives the whole table):
 * only the parts that differ from the view as saved, so a view on the default columns doesn't
 * show the dot for them. Null once nothing differs.
 * @param {{ source?: object, columns?: string[], sort?: object | null }} view The Table view, as saved.
 * @param {{ source?: object, columns?: string[], sort?: object | null } | null} next The table as it now stands.
 * @param {object} [config] The settings, for a saved filter's default columns.
 * @returns {{ source?: object, columns?: string[], sort?: object | null } | null}
 */
export function tableDraft(view, next, config) {
  if (!next) return null;
  const draft = {};
  if ("source" in next && !same(next.source, view?.source)) draft.source = next.source;
  const source = "source" in draft ? draft.source : view?.source;
  if ("columns" in next && !same(next.columns, shownColumns(view?.columns, source, config)))
    draft.columns = next.columns;
  if ("sort" in next && !same(next.sort, view?.sort)) draft.sort = next.sort ?? null;
  return Object.keys(draft).length ? draft : null;
}

/**
 * The sessions a Herds view shows: all of them, or those whose tab is in one of the view's
 * spaces (by name). A session with no tab is in no space, so a view of picked spaces leaves it
 * out; the links and herds among the rest are worked out from what is kept (herds-data.js).
 * @param {object | null} model The herds, as `loadHerds()` gives them.
 * @param {"all" | string[] | undefined} spaces The view's `herds.spaces`.
 * @param {(terminal: string | null) => string | undefined} spaceOf A terminal's space name.
 * @returns {object | null} The model, or a copy with fewer sessions.
 */
export function herdsInSpaces(model, spaces, spaceOf) {
  if (!model || !Array.isArray(spaces)) return model;
  const names = new Set(spaces);
  const sessions = (model.sessions ?? []).filter((session) => names.has(spaceOf(session.terminal ?? null)));
  return { ...model, sessions };
}

/**
 * The scopes a Dashboard view keeps a layout for: All repos and each workspace when it has the
 * workspace switch, else All repos alone (one layout).
 * @param {object} view The Dashboard view.
 * @param {object | null} config The settings.
 * @returns {Array<"*" | object>} The scopes: "*" or a workspace.
 */
export function dashboardScopes(view, config) {
  return view?.switch === false ? [ALL_REPOS] : [ALL_REPOS, ...(config?.workspaces ?? [])];
}

/**
 * The layout a Dashboard view shows: All repos without the switch, else the workspace shown.
 * @param {object} view The Dashboard view.
 * @param {object | null} shown The workspace the switch shows, or null for All repos.
 * @returns {"*" | object} The scope.
 */
export const dashboardScope = (view, shown) => (view?.switch === false || !shown ? ALL_REPOS : shown);

/**
 * Every layout of every Dashboard view (D6 fetches them all, the shown one first): each scope's
 * stored layout or default, the layout being edited as its draft.
 * @param {object[]} views The views.
 * @param {object} config The settings.
 * @param {{ viewId: string, key: string, draft: object[] } | null} [edit] The layout in edit mode.
 * @returns {{ viewId: string, scope: "*" | object, widgets: object[] }[]}
 */
export function dashboardLayouts(views, config, edit = null) {
  const layouts = [];
  for (const view of views ?? []) {
    if (view.layout !== "dashboard") continue;
    for (const scope of dashboardScopes(view, config)) {
      const editing = edit && edit.viewId === view.id && edit.key === scopeKey(scope);
      layouts.push({ viewId: view.id, scope, widgets: editing ? edit.draft : layoutFor(config, view.id, scope) });
    }
  }
  return layouts;
}

/**
 * The settings file's `dashboards` with the layouts a Dashboard view draws by default written
 * out: only the Overview has default layouts, so a copy of it (Duplicate, or New view's Copy of
 * a view) starts from what the Overview shows, not empty. Stored layouts stay as they are.
 * @param {Record<string, object> | null | undefined} dashboards The file's `dashboards`.
 * @param {object} view The Dashboard view being copied.
 * @param {object} config The settings.
 * @returns {Record<string, object>} A new object; `dashboards` is not changed.
 */
export function withDefaultLayouts(dashboards, view, config) {
  const next = { ...dashboards };
  if (view?.id !== OVERVIEW || view.layout !== "dashboard") return next;
  const scopes = { ...next[view.id] };
  for (const scope of dashboardScopes(view, config)) {
    const key = scopeKey(scope);
    if (Array.isArray(scopes[key])) continue;
    const widgets = defaultLayout(scope, config);
    if (widgets.length) scopes[key] = JSON.parse(JSON.stringify(widgets));
  }
  next[view.id] = scopes;
  return next;
}

/**
 * The layouts of one view copied under another's id, the Overview's defaults written out first
 * (`withDefaultLayouts`). The layouts of the view copied stay as the file has them.
 * @param {Record<string, object> | null | undefined} dashboards The file's `dashboards`.
 * @param {object} from The Dashboard view copied.
 * @param {string} toId The copy's id.
 * @param {object} config The settings.
 * @returns {Record<string, object>} A new object.
 */
export function copyLayouts(dashboards, from, toId, config) {
  const filled = withDefaultLayouts(dashboards, from, config);
  const next = { ...dashboards };
  if (filled[from.id] !== undefined) next[toId] = JSON.parse(JSON.stringify(filled[from.id]));
  return next;
}

/**
 * The views as the settings file should hold them: null (no `views` key) while they are the
 * starting views as Alp ships them, so nothing is written until a view really changed.
 * @param {object[]} views The views.
 * @returns {object[] | null}
 */
export const viewsToWrite = (views) => (same(views, STARTING_VIEWS) ? null : views);

/**
 * The patch views.js `updateView` takes to make a view what View settings saved: every field the
 * saved view no longer has is removed, the others set.
 * @param {object} old The view as it was.
 * @param {object} next The view View settings handed over, its id kept.
 * @returns {object} The patch.
 */
export function replacing(old, next) {
  const patch = {};
  for (const key of Object.keys(old ?? {})) if (!(key in next)) patch[key] = undefined;
  return { ...patch, ...next };
}
