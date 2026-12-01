// The Alp tab's settings: which of your repositories it looks at, and its workspaces. They live
// outside this repo, in ~/.config/alp/settings.json, so no team's names ship with the mod.
// The Settings tab writes them; `settings.example.json` beside this file shows every key.
//
//   account     your GitHub as a whole: the repos in scope, the Claude prompts and your local
//               clones
//   workspaces  a repository, a project board, or both: its name, the board's Status and
//               Iteration fields and the statuses it was last read with, and the issue field
//               read as the priority. The Overview shows one at a time, or all your repos. What
//               each widget lists is the widget's own (`dashboards`), and each Board view's
//               filter the view's (`views`).
//   files       the Files editor's auto save (`autoSave`: "off", "afterDelay" or
//               "onFocusChange", as VS Code names them; `autoSaveDelay` in ms). alp-files reads it.
//   dashboards  the edited dashboard layouts, by view id and then by scope ("*" for All repos,
//               else a workspace's name). A layout that isn't there is the default one
//               (widget-schema.js draws those).
//   gridUnits   120: the layouts' `x` and `w` are in 120ths of the row. A file without it has
//               them in 4 columns, and they move into 120ths as it loads (migrate.js
//               `migrateGrid`). Each Dashboard view picks its own column count (`gridColumns`
//               on the view, views.js).
//   views       the Alp tab's views, in order (views.js). Without the key Alp shows the three
//               starting views, and nothing writes them until a view is changed.
//   filters     the filter library as you changed it (filters.js): your own filters, and Alp's
//               built-in ones you edited or removed, each with only what differs. Widgets and
//               views point at a filter by id. Written once you have any, or once the move below
//               put the widgets' searches into filters (it may be empty then: it marks the move done).
//
// A file in the earlier one-repo shape (top-level `repo` and `project`) reads as one workspace,
// and a file from before the widgets carried their own searches has them moved into the widgets
// and views, and then the widgets' searches into filters, as it loads (migrate.js); `loadConfig`
// says so, and the caller writes the file once.

import { home, readTextFile } from "herdr";
import { DEFAULT_PRIORITY_FIELD, DEFAULT_STATUSES } from "./defaults.js";
import { normalizeFilters } from "./filters.js";
import { hasInlineSearches, markGrid, migrateGrid, migrateSettings } from "./migrate.js";
import { normalizeViews } from "./views.js";

export const DEFAULT_ISSUE_PROMPT = "Work on GitHub issue {repo}#{number}: read it, plan, then implement.";
export const DEFAULT_PR_PROMPT = "Review GitHub PR {repo}#{number} and summarize what needs attention.";

const ACCOUNT_DEFAULTS = {
  repos: "all",
  exclude: [],
  archived: false,
  launch: { issue: DEFAULT_ISSUE_PROMPT, pr: DEFAULT_PR_PROMPT },
  folders: {},
};

const WORKSPACE_DEFAULTS = {
  name: "",
  repo: null,
  board: null,
  statuses: [...DEFAULT_STATUSES],
  priorityField: DEFAULT_PRIORITY_FIELD,
};

/** The Files editor's auto save choices, by the names VS Code's `files.autoSave` uses. */
export const AUTO_SAVE_MODES = ["off", "afterDelay", "onFocusChange"];

/** The shortest and longest auto save delay, in milliseconds. */
export const AUTO_SAVE_DELAY_RANGE = { min: 200, max: 60000 };

const FILES_DEFAULTS = { autoSave: "off", autoSaveDelay: 1000 };

const BOARD_DEFAULTS = { statusField: "Status", iterationField: "Iteration" };

/**
 * Where the settings file lives.
 * @returns {string} The absolute path of settings.json.
 */
export const configPath = () => `${home()}/.config/alp/settings.json`;

/**
 * Where the Alp tab keeps its own state: the last result and today's focus.
 * @returns {string} The absolute state folder.
 */
export const stateDir = () => `${home()}/.local/state/alp`;

/**
 * A path with a leading `~` made absolute.
 * @param {string | null | undefined} path A path, possibly starting with `~`.
 * @returns {string | null | undefined} The path with `~` replaced by the home folder.
 */
export const expandHome = (path) => (path?.startsWith("~") ? home() + path.slice(1) : path);

/**
 * A path under the home folder written with `~`, as the settings file keeps it.
 * @param {string} path An absolute path.
 * @returns {string} The same path, starting with `~` when it is under the home folder.
 */
export function tildePath(path) {
  const base = home();
  const trimmed = path.replace(/\/+$/, "");
  return trimmed === base || trimmed.startsWith(`${base}/`) ? `~${trimmed.slice(base.length)}` : trimmed;
}

/** A deep copy of plain JSON data. */
const copy = (value) => JSON.parse(JSON.stringify(value));

/** A list setting: the value when it is an array, else the fallback. */
const list = (value, fallback) => (Array.isArray(value) ? value : fallback);

/**
 * One workspace with every key filled in from the defaults: its name, repository, board (with
 * its Status and Iteration fields), the board's statuses and the priority field. Keys Alp doesn't
 * know are kept.
 * @param {object} raw A workspace as the file holds it.
 * @returns {object} The workspace with defaults, `repo` checked and `board` filled.
 */
export function normalizeWorkspace(raw) {
  const base = copy(WORKSPACE_DEFAULTS);
  const repo = typeof raw.repo === "string" && /^[^/\s]+\/[^/\s]+$/.test(raw.repo) ? raw.repo : null;
  const board = raw.board?.owner && Number.isInteger(raw.board?.number) ? { ...BOARD_DEFAULTS, ...raw.board } : null;
  return {
    ...base,
    ...raw,
    name: String(raw.name ?? "").trim() || board?.title || repo?.split("/")[1] || "Workspace",
    repo,
    board,
    statuses: list(raw.statuses, base.statuses),
    priorityField:
      typeof raw.priorityField === "string" && raw.priorityField.trim() ? raw.priorityField.trim() : base.priorityField,
  };
}

/**
 * The account section with every key filled in from the defaults.
 * @param {object} raw The account section as the file holds it.
 * @returns {object} The account settings.
 */
export function normalizeAccount(raw) {
  const base = copy(ACCOUNT_DEFAULTS);
  return {
    ...base,
    ...raw,
    repos: Array.isArray(raw.repos) ? raw.repos : "all",
    exclude: list(raw.exclude, base.exclude),
    archived: Boolean(raw.archived),
    launch: { ...base.launch, ...raw.launch },
    folders: { ...base.folders, ...raw.folders },
  };
}

/**
 * The Files section with every key filled in from the defaults: an unknown auto save choice
 * reads as off, and the delay is a whole number of milliseconds within AUTO_SAVE_DELAY_RANGE.
 * @param {object} raw The files section as the file holds it.
 * @returns {{ autoSave: string, autoSaveDelay: number }} The Files settings.
 */
export function normalizeFiles(raw) {
  const given = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const autoSave = AUTO_SAVE_MODES.includes(given.autoSave) ? given.autoSave : FILES_DEFAULTS.autoSave;
  const delay = Math.round(Number(given.autoSaveDelay));
  const { min, max } = AUTO_SAVE_DELAY_RANGE;
  return {
    ...given,
    autoSave,
    autoSaveDelay:
      Number.isFinite(delay) && delay > 0 ? Math.min(max, Math.max(min, delay)) : FILES_DEFAULTS.autoSaveDelay,
  };
}

/**
 * Reads a file in the one-repo shape as the workspaces one: its repository and board become one
 * workspace, `launch.folder` becomes that repository's folder, the @me searches move to the
 * account, and the triage and open PRs searches stay with the workspace, where migrate.js finds
 * them and moves them into the widgets.
 * @param {object} raw The parsed file.
 * @returns {object} `{ account, workspaces }` as the file would hold them.
 */
function upgradeOneRepo(raw) {
  const { repo, project, launch = {}, queries = {}, files, dashboards, views, filters, ...rest } = raw;
  const { folder, ...prompts } = launch;
  const { triage, prs, review, mine, myPrs } = queries;
  const workspace = {
    ...rest,
    repo,
    queries: Object.fromEntries(Object.entries({ triage, prs }).filter(([, value]) => value)),
  };
  if (project?.owner && Number.isInteger(project?.number)) workspace.board = project;
  return {
    account: {
      repos: "all",
      launch: prompts,
      folders: folder && repo ? { [repo]: folder } : {},
      queries: Object.fromEntries(Object.entries({ review, mine, myPrs }).filter(([, value]) => value)),
    },
    workspaces: repo || workspace.board ? [workspace] : [],
    ...(files === undefined ? {} : { files }),
    ...(dashboards === undefined ? {} : { dashboards }),
    ...(views === undefined ? {} : { views }),
    ...(filters === undefined ? {} : { filters }),
  };
}

/**
 * A parsed file in the workspaces shape: as it is, or upgraded from the one-repo shape.
 * @param {object} raw The parsed file, in either shape.
 * @returns {object} The file in the workspaces shape.
 */
const shapedOf = (raw) => (raw.repo || raw.project ? upgradeOneRepo(raw) : raw);

/**
 * Writes settings as the file holds them, for `JSON.stringify`: the views only when they were
 * saved (`viewsSaved`), so a save of other settings doesn't write the starting views; the filters
 * only when there are any or the file had them (`filtersSaved`: an empty list marks the
 * searches' move done, migrate.js); and never `viewsSaved` and `filtersSaved` themselves. It
 * reads `this`, so a copy made with `{ ...settings }` writes the same way.
 * @this {{ views: object[], viewsSaved: boolean, filters?: object[], filtersSaved?: boolean }}
 * @returns {object} The settings as the file holds them.
 */
function settingsToJSON() {
  const { toJSON: _toJSON, viewsSaved, views, filtersSaved, filters, ...rest } = this;
  // The layouts are in 120ths once read (migrate.js `migrateGrid`): written with the mark.
  const out = markGrid(viewsSaved ? { ...rest, views } : { ...rest });
  return filtersSaved || (Array.isArray(filters) && filters.length) ? { ...out, filters } : out;
}

/**
 * The settings from parsed file contents, in the current shape with every default filled in: a
 * file in the one-repo shape is read as one workspace, and the settings an older file kept for
 * the widgets and the Board are moved into them, the widgets' searches into filters
 * (migrate.js). `views` is always there (the starting views when the file has none);
 * `viewsSaved` says whether the file has them (or the move wrote them). `filters` is the stored
 * filter list (filters.js `normalizeFilters`; `[]` for none, filters.js `allFilters` gives the
 * whole library); `filtersSaved` says whether the file has the key. The result writes itself
 * without `viewsSaved` and `filtersSaved`, without `views` unless saved, and without `filters`
 * unless there are any or the file had them (a `toJSON` method), so a draft copied through
 * JSON and saved keeps a file with no `views` that way: set the draft's `views` to save them.
 * @param {object} raw The parsed file, in either shape.
 * @returns {{ account: object, workspaces: object[], files: object, dashboards: object,
 *   views: object[], viewsSaved: boolean, filters: object[], filtersSaved: boolean }} The
 *   settings; `dashboards` is `{}` until a layout is edited.
 */
export function normalizeConfig(raw) {
  return normalizeShaped(migrateSettings(shapedOf(raw)).raw);
}

/**
 * Whether reading a parsed file moves settings an older Alp kept (migrate.js), so the file
 * should be written once in the new shape.
 * @param {object} raw The parsed file, in either shape.
 * @returns {boolean}
 */
export function needsWrite(raw) {
  return Boolean(raw) && migrateSettings(shapedOf(raw)).changed;
}

/**
 * `normalizeConfig`'s second half: a file already in the workspaces shape and migrated.
 * @param {object} raw The parsed file, in the workspaces shape, migrated.
 * @returns {object} The settings, as `normalizeConfig` gives them.
 */
function normalizeShaped(raw) {
  const workspaces = list(raw.workspaces, []).map(normalizeWorkspace);
  // Names key the Dashboard switch and the cache, so they stay unique.
  const seen = new Set();
  for (const workspace of workspaces) {
    let name = workspace.name;
    for (let n = 2; seen.has(name); n += 1) name = `${workspace.name} ${n}`;
    workspace.name = name;
    seen.add(name);
  }
  return {
    account: normalizeAccount(raw.account ?? {}),
    workspaces,
    files: normalizeFiles(raw.files),
    dashboards: normalizeDashboards(raw.dashboards),
    views: normalizeViews(raw.views),
    viewsSaved: Array.isArray(raw.views),
    filters: normalizeFilters(raw.filters),
    filtersSaved: Array.isArray(raw.filters),
    toJSON: settingsToJSON,
  };
}

/**
 * The widget types this version of Alp draws. widget-schema.js describes each one; a stored
 * widget of any other type (from a newer Alp) is kept in the file but not drawn.
 */
export const WIDGET_TYPES = ["prList", "issueList", "count", "statistics", "action", "milestone", "today", "repoList"];

/**
 * Whether a value is a plain object, not an array or null.
 * @param {unknown} value Any value.
 * @returns {boolean} True for `{ ... }`.
 */
const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Whether a stored widget has what every widget needs, whatever its type: a non-empty `id` and
 * `type`, a cell (`x`, `y` whole numbers from 0) and a size (`w`, `h` whole numbers from 1).
 * @param {unknown} entry One entry of a stored layout.
 * @returns {boolean} True when the entry can be kept.
 */
function wellFormedWidget(entry) {
  if (!plain(entry)) return false;
  const { id, type, x, y, w, h } = entry;
  const cell = (n, least) => Number.isInteger(n) && n >= least;
  return (
    typeof id === "string" &&
    id.length > 0 &&
    typeof type === "string" &&
    type.length > 0 &&
    cell(x, 0) &&
    cell(y, 0) &&
    cell(w, 1) &&
    cell(h, 1)
  );
}

/**
 * The edited dashboard layouts, as `{ viewId: { scopeKey: Widget[] } }`. A view or scope that
 * isn't that shape, an entry without an id, a type, a cell and a size, and a second entry with an
 * id already in its layout are dropped. Every other entry is kept as the file has it, a type this
 * version doesn't know included, so it survives a save. An empty layout is kept: it is an edit.
 * @param {unknown} raw The file's `dashboards`.
 * @returns {Record<string, Record<string, object[]>>} The layouts; `{}` when there are none.
 */
export function normalizeDashboards(raw) {
  if (!plain(raw)) return {};
  const dashboards = {};
  for (const [viewId, scopes] of Object.entries(raw)) {
    if (!plain(scopes)) continue;
    const view = {};
    for (const [scopeKey, widgets] of Object.entries(scopes)) {
      if (!Array.isArray(widgets)) continue;
      const ids = new Set();
      view[scopeKey] = widgets
        .filter((entry) => {
          if (!wellFormedWidget(entry) || ids.has(entry.id)) return false;
          ids.add(entry.id);
          return true;
        })
        .map(copy);
    }
    if (Object.keys(view).length) dashboards[viewId] = view;
  }
  return dashboards;
}

/**
 * The settings file's contents with one dashboard layout written, or removed so that scope goes
 * back to its default layout (and a view left with no layout is removed, then `dashboards`
 * when it is empty). Entries of a type this version doesn't know (`WIDGET_TYPES`) that the
 * stored layout holds and `widgets` doesn't are kept after them, since nobody could see them to
 * remove them. Everything else stays as the file had it, in either shape.
 * @param {object} raw The parsed file.
 * @param {string} viewId The view, "dashboard" for the Overview.
 * @param {string} scopeKey "*" for All repos, else the workspace's name.
 * @param {object[] | null} widgets The layout to save, or null to remove it.
 * @returns {object} A new object to write; `raw` is not changed.
 */
export function withDashboardLayout(raw, viewId, scopeKey, widgets) {
  // A file still on 4 columns moves its other layouts into 120ths first, as the one written is.
  const next = copy(migrateGrid(raw ?? {}).raw);
  const dashboards = plain(next.dashboards) ? next.dashboards : {};
  const view = plain(dashboards[viewId]) ? dashboards[viewId] : {};
  if (widgets === null) delete view[scopeKey];
  else {
    const ids = new Set(widgets.map((widget) => widget.id));
    const stored = Array.isArray(view[scopeKey]) ? view[scopeKey] : [];
    const unknown = stored.filter((entry) => plain(entry) && !WIDGET_TYPES.includes(entry.type) && !ids.has(entry.id));
    view[scopeKey] = copy([...widgets, ...unknown]);
  }
  if (Object.keys(view).length) dashboards[viewId] = view;
  else delete dashboards[viewId];
  if (Object.keys(dashboards).length) next.dashboards = dashboards;
  else delete next.dashboards;
  return markedMoved(markGrid(next));
}

/**
 * A file about to be written, with `filters` set (to `[]`) when it has none and its layouts or
 * Table views hold a search of their own: such a search was kept there on purpose ("Use only
 * here"), and the key tells migrate.js the move into filters is done, so it stays.
 * @param {object} next The file to write; changed in place.
 * @returns {object} `next`.
 */
function markedMoved(next) {
  if (!Array.isArray(next.filters) && hasInlineSearches(next)) next.filters = [];
  return next;
}

/**
 * The settings file's contents with the views written, or removed so Alp shows the starting
 * views. Everything else stays as the file had it, in either shape.
 * @param {object} raw The parsed file.
 * @param {object[] | null} views The views to save (views.js), or null to remove the key.
 * @returns {object} A new object to write; `raw` is not changed.
 */
export function withViews(raw, views) {
  const next = copy(raw ?? {});
  if (views === null) delete next.views;
  else next.views = copy(views);
  return markedMoved(next);
}

/**
 * The settings file's contents with the filter list written (filters.js: your filters, and
 * Alp's you edited or removed). An empty list is written as `[]`, not removed: the key marks
 * the widgets' searches as moved into filters (migrate.js). Everything else stays as the file
 * had it, in either shape.
 * @param {object} raw The parsed file.
 * @param {object[]} stored The stored filter list (filters.js `saveFilter`, `removeFilter`…).
 * @returns {object} A new object to write; `raw` is not changed.
 */
export function withFilters(raw, stored) {
  const next = copy(raw ?? {});
  next.filters = normalizeFilters(stored);
  return next;
}

/**
 * The settings file's contents with the filters, the dashboard layouts and the views written in
 * one go, as removing a filter in use needs (filters.js `removeFilter` moves its widgets and
 * views to another): each part given replaces the file's (`dashboards` the whole of it, an empty
 * one removing the key), and each left out, null or undefined stays as the file has it.
 * @param {object} raw The parsed file.
 * @param {{ filters?: object[] | null, dashboards?: Record<string, object> | null,
 *   views?: object[] | null }} parts The parts to write.
 * @returns {object} A new object to write; `raw` is not changed.
 */
export function withFiltersDashboardsAndViews(raw, { filters = null, dashboards = null, views = null } = {}) {
  let next = copy(migrateGrid(raw ?? {}).raw);
  if (views !== null && views !== undefined) next = withViews(next, views);
  if (dashboards !== null && dashboards !== undefined) {
    if (plain(dashboards) && Object.keys(dashboards).length) next.dashboards = copy(dashboards);
    else delete next.dashboards;
  }
  if (filters !== null && filters !== undefined) next = withFilters(next, filters);
  return markedMoved(markGrid(next));
}

/**
 * The settings file's contents with the views and every dashboard layout written in one go, as
 * deleting a view (and its layouts), Undo and duplicating one need. `dashboards` replaces the
 * file's whole `dashboards` (an empty one removes the key); null leaves the file's as they are.
 * @param {object} raw The parsed file.
 * @param {object[] | null} views The views to save, or null to remove the key.
 * @param {Record<string, object> | null} dashboards The layouts by view id (views.js gives them),
 *   or null to leave them.
 * @returns {object} A new object to write; `raw` is not changed.
 */
export function withViewsAndDashboards(raw, views, dashboards) {
  const next = withViews(migrateGrid(raw ?? {}).raw, views);
  if (dashboards === null) return markGrid(next);
  if (plain(dashboards) && Object.keys(dashboards).length) next.dashboards = copy(dashboards);
  else delete next.dashboards;
  return markedMoved(markGrid(next));
}

/**
 * Notes each workspace's name as it was loaded, on the workspace itself (a property JSON leaves
 * out), so a save can tell a renamed workspace from a new one: see `withWorkspaceRenames`.
 * @param {object[]} workspaces The draft's workspaces, as the Settings form loaded them.
 * @returns {void}
 */
export function rememberWorkspaceNames(workspaces) {
  for (const ws of workspaces ?? []) {
    if (plain(ws)) Object.defineProperty(ws, "savedName", { value: ws.name, configurable: true, enumerable: false });
  }
}

/**
 * The settings with each renamed workspace's dashboard layouts moved to its new name, in every
 * view (`dashboards.<view>.<old name>` becomes `<new name>`), and the saved views that name it
 * (a Board view's `workspace`, a Table view's board rows) and the filters that name it (a
 * search's Where, a board filter's workspace) naming it by its new name. A renamed workspace's
 * layout wins over one already stored under its new name (a workspace that was removed, say);
 * names swapped between two workspaces swap their layouts.
 * @param {object} settings The settings to save (normalizeConfig), its workspaces in the draft's order.
 * @param {object[]} draftWorkspaces The draft's workspaces, with `savedName` from
 *   `rememberWorkspaceNames` (a workspace added since has none).
 * @returns {object} The settings, a new object when a layout, a view or a filter changed, else
 *   `settings` itself.
 */
export function withWorkspaceRenames(settings, draftWorkspaces) {
  const renames = new Map();
  (draftWorkspaces ?? []).forEach((ws, index) => {
    const now = settings.workspaces?.[index]?.name;
    if (typeof ws?.savedName === "string" && now && ws.savedName !== now) renames.set(ws.savedName, now);
  });
  if (!renames.size) return settings;
  const moved = withFilterRenames(withViewRenames(settings, renames), renames);
  if (!plain(moved.dashboards)) return moved;
  const targets = new Set(renames.values());
  const dashboards = {};
  for (const [viewId, scopes] of Object.entries(moved.dashboards)) {
    const view = {};
    for (const [key, widgets] of Object.entries(scopes ?? {})) {
      if (!renames.has(key) && !targets.has(key)) view[key] = widgets;
    }
    for (const [key, widgets] of Object.entries(scopes ?? {})) {
      if (renames.has(key)) view[renames.get(key)] = widgets;
    }
    dashboards[viewId] = view;
  }
  return { ...moved, dashboards };
}

/**
 * The settings with the stored filters that name a renamed workspace naming it by its new name:
 * a search's Where (`{ workspace }`) and a board filter's `board.workspace`.
 * @param {object} settings The settings (normalizeConfig).
 * @param {Map<string, string>} renames Old name to new name.
 * @returns {object} The settings, a new object when a filter changed, else `settings` itself.
 */
function withFilterRenames(settings, renames) {
  if (!Array.isArray(settings.filters)) return settings;
  let changed = false;
  const filters = settings.filters.map((filter) => {
    let next = filter;
    if (plain(filter?.where) && renames.has(filter.where.workspace)) {
      next = { ...next, where: { ...filter.where, workspace: renames.get(filter.where.workspace) } };
    }
    if (plain(filter?.board) && renames.has(filter.board.workspace)) {
      next = { ...next, board: { ...filter.board, workspace: renames.get(filter.board.workspace) } };
    }
    changed ||= next !== filter;
    return next;
  });
  return changed ? { ...settings, filters } : settings;
}

/**
 * The settings with the saved views that name a renamed workspace naming it by its new name: a
 * Board view's `workspace`, and a Table view's board rows (`source.workspace`). The starting
 * views, when not saved, name none.
 * @param {object} settings The settings (normalizeConfig).
 * @param {Map<string, string>} renames Old name to new name.
 * @returns {object} The settings, a new object when a view changed, else `settings` itself.
 */
function withViewRenames(settings, renames) {
  if (!settings.viewsSaved || !Array.isArray(settings.views)) return settings;
  let changed = false;
  const views = settings.views.map((view) => {
    if (view.layout === "board" && renames.has(view.workspace)) {
      changed = true;
      return { ...view, workspace: renames.get(view.workspace) };
    }
    if (view.layout === "table" && view.source?.kind === "board" && renames.has(view.source.workspace)) {
      changed = true;
      return { ...view, source: { ...view.source, workspace: renames.get(view.source.workspace) } };
    }
    return view;
  });
  return changed ? { ...settings, views } : settings;
}

/**
 * Reads the settings file. A missing file gives the defaults: every repository you can reach,
 * no workspaces. Resolves with `{ config, text, migrated }`, or `{ error, text }` when the file
 * cannot be read, so the view can say how to fix it. `text` is the file as read, for writing it
 * back; `migrated` says the file holds settings an older Alp kept (or the one-repo shape), which
 * `config` has moved, so the caller writes it once (settings-data.js `saveSettings`).
 * @returns {Promise<{ config?: object, error?: string, text: string | null, migrated?: boolean }>}
 */
export async function loadConfig() {
  const text = await readTextFile(configPath());
  if (!text) return { config: normalizeConfig({}), text, migrated: false };
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { error: `${configPath()} is not valid JSON: ${error}`, text };
  }
  return { config: normalizeConfig(raw ?? {}), text, migrated: needsWrite(raw ?? {}) };
}

/**
 * The local clone of a repository, from the account's folders.
 * @param {object} config The settings.
 * @param {string | null} repo `owner/name`.
 * @returns {string} The absolute folder, or "" when none is set.
 */
export function folderOf(config, repo) {
  return (expandHome(config.account.folders[repo ?? ""]) ?? "").replace(/\/+$/, "");
}

/**
 * Whether a repository is in the account's scope.
 * @param {object} account The account settings.
 * @param {{ nameWithOwner: string, isArchived?: boolean }} repo The repository.
 * @returns {boolean} True when the Dashboard and Daypack include it.
 */
export function inScope(account, repo) {
  if (account.exclude.includes(repo.nameWithOwner)) return false;
  if (Array.isArray(account.repos)) return account.repos.includes(repo.nameWithOwner);
  return account.archived || !repo.isArchived;
}

/**
 * The workspace a project board belongs to, if any.
 * @param {object} config The settings.
 * @param {string} owner The board owner's login.
 * @param {number} number The board number.
 * @returns {object | null} The first workspace on that board.
 */
export function workspaceOfBoard(config, owner, number) {
  return config.workspaces.find((ws) => ws.board?.owner === owner && ws.board?.number === number) ?? null;
}
