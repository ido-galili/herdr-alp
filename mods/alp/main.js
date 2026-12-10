// The Alp tab: the team lead's start-of-day view, as views you can add, rename, reorder and
// delete (views.js; the view bar in the header, view-bar.js), and its settings, which the
// Settings button shows in place of the view (Back returns to it). Each view has a layout:
//   Dashboard  widgets on a grid, one layout per workspace and All repos (the workspace switch),
//              or one layout without it. `dashboards` in settings.json keeps them by view id; the
//              Overview draws a default layout until it is edited. Edit moves, resizes, adds and
//              removes the widgets.
//   Board      a workspace's board items that match the view's filter (`boardView`), a column
//              per status, a draft with the orange dot until Save.
//   Table      a plain table of a search's or a board's issues and PRs (table-view.js), its
//              columns and sort a draft with the dot until Save.
//   Herds      your Claude Code sessions and how they are linked, on the Map or as Cards, in
//              every space or the ones the view picks.
// Alp starts with Overview, Board and Herds; without a `views` key in the settings, those.
// The Today list (pins and todos) is Basecamp's Today tab (the `alp-daypack` mod); the pins here
// add to it, in ~/.local/state/alp/focus.json.
//   Settings   everything in ~/.config/alp/settings.json, as a form: a copy opened with
//              props.tab "settings" shows only this. Not a view.
// It fetches one view at a time, the one you look at: when it comes into view (opened, picked in
// the view bar, its workspace switched, Alp swapped in) with data older than the layout's "Alp
// refresh" option (15 minutes unless set; "Only with Refresh" never), and from its Refresh.
// A view's sources are its layout's widgets, its table, or the boards; each distinct source is
// fetched once (sources.js). A source never fetched is fetched as it first shows. The results are
// kept by source, each with when it landed, in cache.json, so Alp draws at once when it opens.

import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import {
  checking,
  exec,
  focused,
  layout,
  layoutOptions,
  panes,
  props,
  readTextFile,
  run,
  setShared,
  shared,
  spaces,
  theme,
  watchFolder,
  window,
  writeTextFile,
} from "herdr";
import { Avatars } from "./avatars.js";
import { backTooltip, goBack, pinnedShown } from "./back-to-terminal.js";
import { BoardState } from "./board-state.js";
import { Board, COLUMN_PADDING, MoveToast, NoBoard } from "./board-view.js";
import {
  configPath,
  folderOf,
  loadConfig,
  normalizeConfig,
  normalizeDashboards,
  stateDir,
  withDashboardLayout,
  withFiltersDashboardsAndViews,
  withViewsAndDashboards,
} from "./config.js";
import { MODEL_VERSION, boardFilter, loadBoard, loadBoardView, loadPickStates } from "./data.js";
import { NEW_COLUMNS, UNITS, columnsOf, fromCells, place, resize, toCells } from "./dashboard-grid.js";
import { WIDE_PX as WIDE, limitsIn } from "./dashboard-drag.js";
import { migrateGrid } from "./migrate.js";
import { DashboardView, EditButton } from "./dashboard-view.js";
import { FocusStore, pickId } from "./focus.js";
import { FilterDialog, openFilterDialog } from "./filter-dialog.js";
import { FilterEditor } from "./filter-editor.js";
import { savedFilterId } from "./filter-picker.js";
import {
  BUILTIN_FILTERS,
  allFilters,
  filterById,
  inlineSource,
  saveFilter,
  sourceOf,
  withSourceOf,
} from "./filters.js";
import { demoSpaces, loadDemoHerds } from "./demo-herds.js";
import { demoBoardView, demoConfig, demoDiscovery, demoFocus, demoModel } from "./demo-data.js";
import { loadHerds, saveTabLink, sessionsDir } from "./herds-data.js";
import { Herds, liveTabs } from "./herds-view.js";
import { HerdsCanvas } from "./herds-canvas.js";
import { inFlightWords, milestoneTermOf, withAssigneeToggled, withMilestone } from "./in-flight.js";
import { boardTerm } from "./board-terms.js";
import { filterChips } from "./my-day.js";
import { summaryWords, toggleTerm, tokenize } from "./search-terms.js";
import { saveSettings } from "./settings-data.js";
import { SettingsForm } from "./settings-view.js";
import {
  collectSpecs,
  demoFetcher,
  demoLookupNext,
  fetchNextFirst,
  fetchOrder,
  knownFromModel,
  loadOne,
  loadSpecs,
  lookupNext,
  nextFromResults,
  resolveSource,
  sourceKey,
} from "./sources.js";
import {
  ALL_REPOS as ALL_SCOPE,
  OVERVIEW,
  TYPES,
  layoutFor,
  newWidgetId,
  presetById,
  presetWidget,
  scopeKey,
  showOf,
  widgetName,
} from "./widget-schema.js";
import { AddWidgetPanel, RenameField, WidgetSettings } from "./widget-panels.js";
import { effectiveTable, tableWidget } from "./table-model.js";
import { TableView } from "./table-view.js";
import { ViewBar } from "./view-bar.js";
import { ViewPanel } from "./view-panel.js";
import {
  SETTINGS_TAB,
  boardBase,
  boardDraft,
  boardFor,
  copyLayouts,
  dashboardLayouts,
  dashboardScope,
  herdsInSpaces,
  isSettingsTab,
  replacing,
  shownView,
  startingTab,
  tableDraft,
  viewsToWrite,
  withBoardFilter,
  withDefaultLayouts,
} from "./view-state.js";
import {
  STARTING_VIEWS,
  addView,
  deleteView,
  duplicateView,
  isUnsaved,
  moveView,
  newViewId,
  normalizeViews,
  renameView,
  undoDelete,
  updateView,
  viewNamed,
} from "./views.js";
import { addedFocus, withName } from "./widget-edit.js";
import { contentRows, renderWidget } from "./widgets.js";
import {
  Button,
  Card,
  Dropdown,
  FilterIcon,
  ICONS,
  Note,
  TYPE,
  ago,
  announceBackgroundTab,
  fillPrompt,
  filterTooltip,
  sessionName,
  tabIdsNamed,
  unzoomed,
  warningColor,
} from "./ui.js";

/** How old a view's data may be when it comes into view, unless the layout's `alp_refresh` says. */
const REFRESH_AFTER_MINUTES = 15;

/**
 * How old a view's data may be when it comes into view, from the layout's "Alp refresh" option
 * (`alp_refresh`: minutes, or "off"); 15 minutes in a layout without it.
 * @returns {number | null} Milliseconds, or null for "Only with Refresh".
 */
function refreshAfter() {
  const option = layoutOptions()?.alp_refresh;
  if (option === "off") return null;
  const minutes = Number(option);
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : REFRESH_AFTER_MINUTES) * 60000;
}

/**
 * A span of minutes in words: "15 minutes", "1 hour".
 * @param {number} ms The span, in milliseconds.
 * @returns {string}
 */
function minutes(ms) {
  const m = Math.round(ms / 60000);
  return m % 60 === 0 ? `${m / 60} hour${m === 60 ? "" : "s"}` : `${m} minute${m === 1 ? "" : "s"}`;
}
/** The pause after an agents folder changes before it is watched again: agents write often. */
const AGENT_WATCH_PAUSE = 3000;
/**
 * The header's room, in unzoomed pixels (ui.js `unzoomed`, as `WIDE` is), from which it shows
 * New view's label (`header`); under it, the label goes.
 */
const HEADER_FULL = 390;
/** The view's room, in unzoomed pixels, from which its Refresh shows "Updated 3m ago ·". */
const ROW_WHEN = 440;
/** How many boards fetched for Board views' own filters are kept (`viewBoards`). */
const VIEW_BOARDS_KEPT = 8;
/** The remembered view (its id), per copy. */
const TAB_KEY = "alp.tab";
/** Set after the settings file is saved, so every other copy fetches with the new settings. */
const SETTINGS_STAMP_KEY = "alp.settingsStamp";
const WORKSPACE_KEY = "alp.workspace";
/** The Milestone card's pick, as a JSON object of workspace name to a milestone's title, or "" for No milestone; Next when absent. */
const MILESTONE_PICK_KEY = "alp.milestonePick";
/** The Repos card's "With open work" switch on All repos: "true" when it is on. */
const REPOS_ACTIVE_ONLY_KEY = "alp.reposActiveOnly";
/** The Dashboard switch's value for your GitHub as a whole. */
const ALL_REPOS = "";
const FOCUS_STAMP_KEY = "alp.focusStamp";
/** The first run's "Add a workspace" card on All repos: "true" once "Not now" hid it. */
const ADD_WORKSPACE_DISMISSED_KEY = "alp.addWorkspaceDismissed";
/** Set by Basecamp's Today tab to ask the pinned Alp to show Settings in place. */
const OPEN_SETTINGS_KEY = "alp.openSettings";
/** Bumped after a filter dialog saved, so the copy that opened it redraws. */
const FILTER_STAMP_KEY = "alp.filterStamp";
/** What the mod kept in localStorage while it was named `alpmeister`, under `alpmeister.<name>`. */
const OLD_KEYS = [
  "tab",
  "workspace",
  "milestonePick",
  "reposActiveOnly",
  "addWorkspaceDismissed",
  "boardPeople",
  "herds.canvas",
];
const cachePath = () => `${stateDir()}/cache.json`;

/**
 * cache.json's shape: `{ version, fetchedAt, model, results }`, the boards' model and every
 * widget source's last result by its key. A cache of another version is ignored.
 */
const CACHE_VERSION = 4;

/** Set after a dashboard layout is written, so every other copy reads the settings again. */
const LAYOUT_STAMP_KEY = "alp.layoutStamp";

/**
 * How wide the edit pane is, where Add widget and a widget's settings open: beside the grid on a
 * wide tab, or over it on a narrow one. The grid keeps the columns the tab's own width gives it, so
 * opening the pane never rearranges the layout; it only gets narrower.
 */
const PANE_WIDTH = 340;

/** The filter dialog's chips for a widget's search, by its preset (my-day.js `filterChips`). */
const CHIP_KEYS = {
  reviews: "review",
  reviewCount: "review",
  myPrs: "myPrs",
  myPrsCount: "myPrs",
  yourFailingPrs: "myPrs",
  waitingOnCi: "myPrs",
  myPrsByDecision: "myPrs",
  mine: "mine",
  mineCount: "mine",
  mineByStatus: "mine",
  openBugs: "bugs",
  triage: "triage",
};

/**
 * Which part of a widget's source its filter edits: the search, the part of a label's name
 * (Customer issues), or a board's filter. A widget on a saved filter edits that filter's
 * (`filterId` says which). Null for a source with no filter.
 * @param {object} widget The widget.
 * @param {object[]} [stored] The saved filters, for a widget on one.
 * @returns {{ field: "query" | "labelMatch" | "filter", mode: "search" | "customer" | "board", value: string,
 *   filterId: string | null } | null}
 */
function filterField(widget, stored = []) {
  const filterId = savedFilterId(widget?.source);
  const source = filterId ? sourceOf(widget, stored) : widget?.source;
  if (source?.kind === "search" && typeof source.labelMatch === "string") {
    return { field: "labelMatch", mode: "customer", value: source.labelMatch, filterId };
  }
  if (source?.kind === "search") return { field: "query", mode: "search", value: source.query ?? "", filterId };
  if (source?.kind === "board") return { field: "filter", mode: "board", value: source.filter ?? "", filterId };
  return null;
}

/**
 * A saved filter with the part the filter dialog edits changed (`filterField`'s `field`).
 * @param {object} filter The filter.
 * @param {string} field "query", "labelMatch" or "filter" (a board's).
 * @param {string} value The new value.
 * @returns {object} A new filter.
 */
const withFilterField = (filter, field, value) =>
  field === "filter" ? { ...filter, board: { ...filter.board, filter: value } } : { ...filter, [field]: value };

/**
 * A widget with one field of its source changed.
 * @param {object} widget The widget.
 * @param {string} field The source's field, from `filterField`.
 * @param {string} value Its new value.
 * @returns {object} A new widget.
 */
const withSourceField = (widget, field, value) => ({ ...widget, source: { ...widget.source, [field]: value } });

/**
 * A fetched result as a number, for the filter dialog: a count, a total, or how many rows or items.
 * @param {any} data A source's data.
 * @returns {number | null}
 */
function countOf(data) {
  if (!data || typeof data !== "object") return null;
  if (Number.isFinite(data.count)) return data.count;
  if (Number.isFinite(data.total)) return data.total;
  if (Array.isArray(data.rows)) return data.rows.length;
  if (Array.isArray(data.items)) return data.items.length;
  return null;
}

/**
 * What a workspace covers, under its name in the workspace dropdown: "repo owner/name · board
 * Title #3".
 * @param {object | null} ws The workspace, or null for All repos.
 * @returns {string} The line.
 */
function scopeLine(ws) {
  if (!ws) return "every repository in scope";
  const board = ws.board ? `board ${ws.board.title || ws.board.owner} #${ws.board.number}` : null;
  return [ws.repo ? `repo ${ws.repo}` : null, board].filter(Boolean).join(" · ");
}

/**
 * The view this copy showed last, by its id (view-state.js `startingTab` reads it; Settings
 * opens in its own copy only).
 * @returns {string | null} The id, or null when nothing is remembered.
 */
function rememberedTab() {
  try {
    return localStorage.getItem(TAB_KEY);
  } catch (error) {
    console.log(`alp: no remembered tab: ${error}`);
    return null;
  }
}

/**
 * A Board view's board's key in `viewBoards`: its workspace and the filter it is fetched with.
 * @param {object} ws The workspace, its filter as the board reads it.
 * @returns {string}
 */
const viewBoardKey = (ws) => `${ws.name}\n${boardFilter(ws)}`;

/** The workspace this copy's Dashboard showed last, or All repos. */
function rememberedWorkspace() {
  try {
    return localStorage.getItem(WORKSPACE_KEY) ?? ALL_REPOS;
  } catch (error) {
    console.log(`alp: no remembered workspace: ${error}`);
    return ALL_REPOS;
  }
}

/**
 * A remembered choice per workspace: a JSON object of workspace name to a string.
 * @param {string} key The local storage key.
 * @returns {Record<string, string> | null} The choices; null when nothing is remembered.
 */
function rememberedChoices(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!saved || typeof saved !== "object") return null;
    return Object.fromEntries(Object.entries(saved).filter(([, value]) => typeof value === "string"));
  } catch (error) {
    console.log(`alp: no remembered ${key}: ${error}`);
    return null;
  }
}

/**
 * Remembers a choice per workspace.
 * @param {string} key The local storage key.
 * @param {Record<string, string>} choices Workspace name to its choice.
 * @returns {void}
 */
function rememberChoices(key, choices) {
  try {
    localStorage.setItem(key, JSON.stringify(choices));
  } catch (error) {
    console.log(`alp: ${key} not remembered: ${error}`);
  }
}

/**
 * Whether a switch stored as "true" in this copy's storage is on.
 * @param {string} key The storage key.
 * @returns {boolean} True when it is; false when nothing is remembered.
 */
function rememberedFlag(key) {
  try {
    return localStorage.getItem(key) === "true";
  } catch (error) {
    console.log(`alp: ${key} not read: ${error}`);
    return false;
  }
}

/**
 * Whether the Repos widgets showed only repositories with open work, as remembered.
 * @returns {boolean | null} True when they did, false when they didn't; null when nothing is
 *   remembered (each widget's own "With open work" option then).
 */
function rememberedReposActiveOnly() {
  try {
    const value = localStorage.getItem(REPOS_ACTIVE_ONLY_KEY);
    return value === null ? null : value === "true";
  } catch (error) {
    console.log(`alp: no remembered repos switch: ${error}`);
    return null;
  }
}

/**
 * Moves what this copy remembered as `alpmeister.<name>` to `alp.<name>`, unless that's already
 * set. sync.sh moved Herdr's data folder from the old mod's name; this renames the keys in it.
 * @returns {void}
 */
function moveOldKeys() {
  for (const name of OLD_KEYS) {
    const old = localStorage.getItem(`alpmeister.${name}`);
    if (old === null) continue;
    if (localStorage.getItem(`alp.${name}`) === null) localStorage.setItem(`alp.${name}`, old);
    localStorage.removeItem(`alpmeister.${name}`);
  }
}

export default class AlpView extends View {
  init(_props, cx) {
    moveOldKeys();
    // A copy opened with `props.part` "filter" is the filter dialog another copy opened.
    this.dialog = props()?.part === "filter" ? new FilterDialog(cx) : null;
    if (this.dialog) return;
    this.config = null;
    this.configError = null;
    // The boards (the Board tab's items, iteration and errors): `{ version, fetchedAt, errors,
    // workspaces }`, each workspace's part as `loadWorkspace` gives it without its repository's
    // parts: see `loadBoards`.
    this.model = null;
    // Every widget source's last result, `{ data }`, `{ error }` or both, by its key
    // (sources.js `sourceKey`); the spec each key stands for; and the keys being fetched.
    this.results = new Map();
    this.specs = new Map();
    this.pending = new Set();
    // What the loaded data tells sources.js (`known`), worked out again when it changes; and the
    // next milestones looked up for workspaces no Milestone widget reads (`fetchResolved`), by
    // workspace name, kept in the cache with the results.
    this.knownMemo = null;
    this.nextLooked = {};
    // When the last Refresh fetched the shown layout.
    this.fetchedAt = null;
    // The Dashboard views' grid, and its edit mode: `{ viewId, key, scope, draft, start, prev,
    // newId, undo, add, settings, renaming, saving, error }` while a layout is being edited (see
    // `startEdit`).
    this.dashView = new DashboardView();
    this.edit = null;
    // Module state is shared by every copy of the mod: the panels' text fields are kept by id,
    // so each copy's ids carry this.
    this.copyId = Math.random().toString(36).slice(2, 8);
    // The demo's edited layouts and views, kept for this copy only: the demo writes no settings.
    this.demoDashboards = null;
    this.demoViews = null;
    // The demo's saved filters once changed here (nothing is written in the demo).
    this.demoFilters = null;
    // The view bar; each view's unsaved draft by view id (a Board view's `{ boardView }`, a
    // Table view's `{ source?, columns?, sort? }`), which the orange dot shows; each Table view's
    // table; the boards fetched for Board views' own filters, by `viewBoardKey`
    // (`{ boardView, error, fetchedAt, loading, stale }`); New view or View settings while open;
    // the last delete, `{ name, undo }`, for the Undo strip; and a write of the views that failed.
    this.viewBar = new ViewBar();
    this.viewDrafts = new Map();
    this.tables = new Map();
    this.viewBoards = new Map();
    this.viewPanel = null;
    // The saved-filter editor over a view: a Table view's Filter on a saved filter, or View
    // settings' Edit filter (`panel`, which it goes back to). `{ editor, viewId, panel }` or null.
    this.viewFilterEditor = null;
    this.deleted = null;
    this.viewsError = null;
    // The Herds view and mode whose own Map or Cards the canvas took last ("<id>:<mode>",
    // `herdsCanvas.useMode`).
    this.herdsModeFor = null;
    this.layoutStamp = shared(LAYOUT_STAMP_KEY) ?? null;
    // A widget change written at once (a Milestone pick) that failed, said over the grid.
    this.layoutError = null;
    this.loading = false;
    this.refreshAgain = false;
    this.configText = null;
    // `props.workspace` opens a copy on that workspace's Dashboard; "" is All repos.
    this.workspaceName = typeof props()?.workspace === "string" ? props().workspace : rememberedWorkspace();
    this.reposActiveOnly = rememberedReposActiveOnly();
    this.addWorkspaceDismissed = rememberedFlag(ADD_WORKSPACE_DISMISSED_KEY);
    this.failure = null;
    // Per workspace: the Milestone widgets' pick (absent: Next), for those whose own settings
    // pick none. A title, or "" for No milestone.
    this.milestonePick = props()?.demo === true ? {} : (rememberedChoices(MILESTONE_PICK_KEY) ?? {});
    this.avatars = new Avatars();
    this.boardState = new BoardState(this);
    this.width = 1200;
    this.height = 800;
    this.cacheSnapshot = null;
    // `props.tab` opens a copy on a view, by its id or its name: tab.new {mod: "alp", props:
    // {tab: "herds"}}; "overview" and "today" open the Overview, and "settings" makes this the
    // settings copy. Else the view this copy showed last. `this.tab` is a view's id once the
    // settings are read (`view`), or "settings".
    const tab = startingTab(props()?.tab, rememberedTab());
    this.tab = isSettingsTab(tab) ? SETTINGS_TAB : tab;
    // `props.demo` shows made-up data on every tab, for demos and screenshots: a herd on Herds
    // (`demo-herds.js`), and settings, GitHub data and a focus list everywhere else (`demo-data.js`).
    // It calls no GitHub and writes nothing: not the settings, the cache or the focus list.
    this.demo = props()?.demo === true;
    // With `props.firstRun` too, the demo is a first run: no settings file, so no workspace.
    this.demoFirstRun = this.demo && props()?.firstRun === true;
    this.herds = null;
    this.herdsLoading = false;
    this.herdsAgain = false;
    this.herdsWatching = false;
    this.agentWatches = new Map();
    this.expandedAgents = new Set();
    this.herdsFailure = null;
    this.picking = null;
    // `props.herdsView` ("map" or "cards") and `props.herdsFull` open Herds on that view, for demos
    // and screenshots; otherwise it opens on Cards in a tab and on the Map in full tab.
    this.herdsCanvas = new HerdsCanvas({ view: props()?.herdsView, full: props()?.herdsFull === true });
    this.focus = new FocusStore(this.demo ? demoFocus() : null);
    this.focusStamp = shared(FOCUS_STAMP_KEY) ?? null;
    // What a filter dialog (another copy) left for this copy's own context: see `runQueued`.
    this.queued = [];
    this.settings = new SettingsForm((cx) => this.announceSettings(cx));
    // Settings › GitHub › Filters reads the library and writes it at once, through this copy.
    this.settings.filterHost = {
      stored: () => this.filters(),
      config: () => this.config,
      write: (stored, extra) => this.writeFilters(stored, extra),
    };
    if (this.demo) this.settings.useDemo(demoDiscovery(demoConfig().config));
    this.settingsStamp = shared(SETTINGS_STAMP_KEY) ?? null;
    this.openSettingsStamp = shared(OPEN_SETTINGS_KEY) ?? null;
    // Settings shown in place of the view, with "Back to <view>"; its edits stay while Alp is open.
    this.inSettings = false;
    // A save while Settings shows in place fetches again on Back.
    this.fetchOnBack = false;
    // "top" once drawn scrolls the view, or Settings' page, back to its top.
    this.scrollTo = null;
    this.scrollTask = null;
    this.scroll = ScrollHandle.new();
    // A widget just added, `{ id, phase }`, to scroll into view once drawn (`revealAnchor`), and
    // what is measured to find it: the header's height and what sits over the grid, in unzoomed
    // pixels.
    this.reveal = null;
    this.revealTask = null;
    this.headerHeight = 0;
    this.aboveGridHeight = 0;
    // Which workspace picker is open: "overview", "board" or null, and when a press outside closed it.
    this.pickerOpen = null;
    this.pickerClosedAt = 0;
    // What was in view at the last draw (`mountCheck`): a view coming into view checks its age.
    this.mounted = undefined;
    // Whether the settings and the cache are read, so the first view in view can check its age.
    this.ready = false;
    if (checking()) return;
    if (this.tab === SETTINGS_TAB) {
      // The settings copy edits the file; it fetches nothing from GitHub itself.
      cx.spawn(async (cx) => {
        await this.loadSettings();
        cx.notify();
      });
      return;
    }
    cx.spawn(async (cx) => {
      await this.loadSettings();
      await this.focus.load();
      await this.loadCache();
      this.ready = true;
      cx.notify();
      if (this.view()?.layout === "herds") this.watchHerds(cx);
    });
  }

  /**
   * The views, in order: the settings' (the three starting views when they have none).
   * @returns {object[]}
   */
  views() {
    return this.config?.views ?? STARTING_VIEWS;
  }

  /**
   * A view by its id.
   * @param {string} id The view's id.
   * @returns {object | null}
   */
  viewById(id) {
    return this.views().find((view) => view.id === id) ?? null;
  }

  /**
   * The view shown: the one `this.tab` names, else the first (after the one it named was
   * deleted). Once the settings are read, a tab named by a view's name or an old tab's name
   * becomes that view's id, so a rename keeps it.
   * @returns {object | null} The view; null in the settings copy.
   */
  view() {
    if (this.tab === SETTINGS_TAB) return null;
    const views = this.views();
    if (this.config && !views.some((view) => view.id === this.tab)) {
      const named = viewNamed(views, this.tab);
      if (named) this.tab = named.id;
    }
    return shownView(views, this.tab);
  }

  /**
   * The Dashboard view whose layouts the widgets' own writes go to: the shown view when it is a
   * Dashboard, else the Overview.
   * @returns {string} The view's id.
   */
  dashId() {
    const view = this.view();
    return view?.layout === "dashboard" ? view.id : OVERVIEW;
  }

  /**
   * The layout's scope a Dashboard view shows: All repos without the workspace switch, else the
   * workspace the switch shows.
   * @param {object} view The Dashboard view.
   * @returns {"*" | object}
   */
  dashScope(view) {
    return dashboardScope(view, this.shownWorkspace());
  }

  /**
   * Reads the herds again. A call while a read runs asks for one more read after it, so the
   * latest change is never missed and reads never pile up.
   */
  reloadHerds(cx) {
    if (this.herdsLoading) {
      this.herdsAgain = true;
      return;
    }
    this.herdsLoading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      do {
        this.herdsAgain = false;
        try {
          this.herds = this.demo ? await loadDemoHerds() : await loadHerds();
          this.herdsFailure = null;
          this.watchAgents(cx);
        } catch (error) {
          this.herdsFailure = String(error?.message ?? error);
          console.log(`alp: herds failed: ${this.herdsFailure}`);
        }
      } while (this.herdsAgain);
      this.herdsLoading = false;
      cx.notify();
    });
  }

  /**
   * Reads the herds, then again whenever Claude Code's session registry changes: a session
   * starting, ending, or changing status. Started once, the first time the Herds tab shows.
   */
  watchHerds(cx) {
    this.reloadHerds(cx);
    if (this.herdsWatching || this.demo) return;
    this.herdsWatching = true;
    cx.spawn(async (cx) => {
      for (;;) {
        await watchFolder(sessionsDir());
        this.reloadHerds(cx);
      }
    });
  }

  /**
   * Reads the herds again whenever an agent folder changes: an agent starting, stepping or
   * finishing. One watch per folder, while its session is live; after each change it waits
   * AGENT_WATCH_PAUSE, so a busy agent redraws the tab every few seconds, not on every write.
   */
  watchAgents(cx) {
    for (const folder of this.herds?.agentFolders ?? []) {
      if (this.agentWatches.has(folder)) continue;
      this.agentWatches.set(folder, null);
      cx.spawn(async (cx) => {
        while (this.herds?.agentFolders?.includes(folder)) {
          await watchFolder(folder);
          this.reloadHerds(cx);
          await new Promise((resolve) => {
            // Kept on the view: a dropped task would not fire.
            this.agentWatches.set(
              folder,
              cx.timer.after(AGENT_WATCH_PAUSE, () => resolve()),
            );
          });
        }
        this.agentWatches.delete(folder);
      });
    }
  }

  /** Shows or folds the agents a session finished a while ago. */
  toggleAgents(sessionId, cx) {
    if (this.expandedAgents.has(sessionId)) this.expandedAgents.delete(sessionId);
    else this.expandedAgents.add(sessionId);
    cx.notify();
  }

  /** Links a background session to the tab that shows it (or unlinks it), then redraws. */
  linkTab(sessionId, address, cx) {
    this.picking = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await saveTabLink(sessionId, address);
      } catch (error) {
        console.log(`alp: tab link not saved: ${error}`);
      }
      this.reloadHerds(cx);
    });
  }

  /**
   * Reads the settings file. The Settings form takes the new version too, unless it holds
   * unsaved edits.
   */
  async loadSettings() {
    const { config, error, text, migrated } = this.demo ? this.demoSettings() : await loadConfig();
    this.config = config ?? null;
    this.configError = error ?? null;
    this.configText = text;
    this.knownMemo = null;
    const written = config && migrated && !checking() ? await this.writeMigrated(config, text) : text;
    if (config && !this.settings.dirty()) this.settings.load(config, written);
    return config ?? null;
  }

  /**
   * Writes the settings once in the new shape, after `loadConfig` moved the searches an older
   * file kept into the widgets and views (migrate.js), keeping the old file as
   * settings.json.bak. When another copy wrote it first, the file as that copy wrote it is taken;
   * when the write fails, the next load tries again.
   * @param {object} config The settings, as `loadConfig` gave them.
   * @param {string | null} text The file's text as read.
   * @returns {Promise<string | null>} The file's text now.
   */
  async writeMigrated(config, text) {
    try {
      const written = await saveSettings(config, text);
      this.configText = written;
      console.log(
        "alp: moved the settings' searches into the widgets and views (settings.json.bak keeps the old file)",
      );
      return written;
    } catch (error) {
      // Most likely another copy wrote it first: take the file as it is now.
      console.log(`alp: the moved settings were not written here: ${error?.message ?? error}`);
      const now = await loadConfig();
      if (now.config && !now.migrated) this.configText = now.text;
      return this.configText;
    }
  }

  /**
   * The demo's settings. With `props.firstRun` too, the demo is a first run: no settings file,
   * so no workspaces, and Overview's All repos shows the "Add a workspace" card.
   * @returns {{ config: object, text: string | null }}
   */
  demoSettings() {
    const demo = demoConfig();
    if (this.demoFirstRun) {
      const views = normalizeViews(null);
      return { config: { ...demo.config, workspaces: [], dashboards: {}, views, viewsSaved: false }, text: null };
    }
    if (!this.demoDashboards && !this.demoViews && !this.demoFilters) return demo;
    const config = { ...demo.config };
    if (this.demoDashboards) config.dashboards = this.demoDashboards;
    if (this.demoViews) config.views = this.demoViews;
    if (this.demoFilters) config.filters = this.demoFilters;
    return { ...demo, config };
  }

  /**
   * Takes settings this copy just wrote outside the form, then tells the other copies: after a
   * dashboard layout only, they read the settings again and fetch only the widgets that changed;
   * otherwise they fetch everything again.
   * @param {object} config The settings written.
   * @param {string | null} text The file's text now.
   * @param {{ layout?: boolean }} [options] `layout`: only dashboard layouts or the views
   *   changed (Settings' unsaved edits stay, `takeWritten`).
   */
  settingsSaved(config, text, { layout = false } = {}) {
    this.config = config;
    this.configText = text;
    this.knownMemo = null;
    if (layout) this.settings.takeWritten(config, text);
    else if (!this.settings.dirty()) this.settings.load(config, text);
    if (layout) {
      this.layoutStamp = Date.now();
      setShared(LAYOUT_STAMP_KEY, this.layoutStamp);
      return;
    }
    this.settingsStamp = Date.now();
    setShared(SETTINGS_STAMP_KEY, this.settingsStamp);
  }

  /**
   * Tells the other copies the settings file changed, after a save here. Settings shown in
   * place fetches again on Back; the settings copy fetches nothing.
   * @param {object} cx The context.
   * @returns {void}
   */
  announceSettings(cx) {
    this.settingsStamp = Date.now();
    setShared(SETTINGS_STAMP_KEY, this.settingsStamp);
    if (this.inSettings) this.fetchOnBack = true;
    else if (this.tab !== SETTINGS_TAB) this.refresh(cx);
  }

  /**
   * Fetches again with the new settings when another copy saved them. Called from `render`.
   * @param {object} cx The render's context.
   * @returns {void}
   */
  syncSettings(cx) {
    const layoutStamp = shared(LAYOUT_STAMP_KEY) ?? null;
    if (layoutStamp !== this.layoutStamp) {
      this.layoutStamp = layoutStamp;
      // A layout written elsewhere: its new widgets fetch as they show (`ensureFetched`).
      cx.spawn(async (cx) => {
        await this.loadSettings();
        cx.notify();
      });
    }
    const stamp = shared(SETTINGS_STAMP_KEY) ?? null;
    if (stamp === this.settingsStamp) return;
    this.settingsStamp = stamp;
    if (this.tab !== SETTINGS_TAB) this.refreshSoon(cx);
  }

  /**
   * Shows Settings in place when Basecamp's Today tab asked for it (a dashed Claude button or the
   * key's "set it in Settings" there), in the pinned Alp only. Called from `render`.
   * @param {object} cx The render's context.
   * @returns {void}
   */
  syncOpenSettings(cx) {
    const stamp = shared(OPEN_SETTINGS_KEY) ?? null;
    if (stamp === this.openSettingsStamp) return;
    this.openSettingsStamp = stamp;
    if (!props()?.pane && this.tab !== SETTINGS_TAB && !this.inSettings) this.openSettings({}, cx);
  }

  /**
   * Fetches again right after this draw: `render` may not redraw, and a fetch redraws at once.
   * @param {object} cx The render's context.
   * @returns {void}
   */
  refreshSoon(cx) {
    // Kept on the view: a dropped task would not fire.
    this.refreshTask = cx.timer.after(0, (cx) => this.refresh(cx));
  }

  /**
   * Shows Settings in place of the view, with "Back to <view>", on the page it showed last.
   * Edits not saved yet are still there. Given a workspace, Settings opens on its page, with one
   * of its dropdowns open when `picker` names one ("ws-board" for the board picker); given a
   * `page` (and a `tab`), on that page, such as Agents › Claude. The settings copy shows Settings
   * already.
   * @param {{ workspace?: string | null, picker?: string, page?: string, tab?: string }} [options] Where Settings opens.
   * @param {object} [cx] The context, to redraw.
   * @returns {void}
   */
  openSettings({ workspace, picker, page, tab } = {}, cx) {
    if (this.tab === SETTINGS_TAB) return;
    this.inSettings = true;
    this.pickerOpen = null;
    if (workspace != null) this.settings.showWorkspace(workspace, { picker });
    else if (page) this.settings.showPage(page, null, tab);
    this.scrollTo = "top";
    cx?.notify();
  }

  /**
   * Leaves Settings for the view it was opened from, keeping unsaved edits. After a save there,
   * fetches again with the new settings.
   * @param {object} cx The context.
   * @returns {void}
   */
  closeSettings(cx) {
    this.inSettings = false;
    this.settings.open = null;
    this.scrollTo = "top";
    if (this.settings.message && !this.settings.message.error) this.settings.message = null;
    if (this.fetchOnBack) {
      this.fetchOnBack = false;
      this.refresh(cx);
    }
    cx.notify();
  }

  /**
   * Draws the last results at once, before the first refresh returns: every widget source's
   * result and the boards, as cache.json kept them. A cache of another version is ignored, and
   * the refresh fills the Overview instead.
   * @returns {Promise<void>}
   */
  async loadCache() {
    if (this.demo) return;
    const text = await readTextFile(cachePath());
    this.cacheSnapshot = text;
    try {
      const cached = text ? JSON.parse(text) : null;
      if (cached?.version !== CACHE_VERSION) return;
      if (!this.model && cached.model?.version === MODEL_VERSION) this.model = cached.model;
      if (!this.results.size && cached.results && typeof cached.results === "object") {
        const at = Number.isFinite(cached.fetchedAt) ? cached.fetchedAt : 0;
        this.results = new Map(
          Object.entries(cached.results).map(([key, result]) => [key, { ...result, at: result?.at ?? at }]),
        );
      }
      this.fetchedAt ??= Number.isFinite(cached.fetchedAt) ? cached.fetchedAt : null;
      if (cached.looked && typeof cached.looked === "object")
        this.nextLooked = { ...cached.looked, ...this.nextLooked };
      this.knownMemo = null;
    } catch (error) {
      console.log(`alp: cache unreadable, ignoring it: ${error}`);
    }
  }

  /**
   * Keeps the latest results for the next first paint: the boards and the results of the
   * sources some layout still uses (the others are dropped, so the file doesn't grow).
   * @param {object} [model] The boards' model; this copy's by default.
   * @returns {Promise<void>}
   */
  async saveCache(model = this.model) {
    if (this.demo) return;
    const used = this.config ? new Set(this.allSpecs(this.config).keys()) : null;
    const results = Object.fromEntries(
      [...this.results].filter(([key, result]) => (!used || used.has(key)) && result && "data" in result),
    );
    const text = JSON.stringify({
      version: CACHE_VERSION,
      fetchedAt: this.fetchedAt,
      model,
      results,
      looked: this.nextLooked,
    });
    await exec("mkdir", ["-p", stateDir()]);
    try {
      await writeTextFile(cachePath(), text, this.cacheSnapshot);
    } catch (error) {
      console.log(`alp: cache changed elsewhere, overwriting: ${error}`);
      await writeTextFile(cachePath(), text, await readTextFile(cachePath()));
    }
    this.cacheSnapshot = text;
  }

  /**
   * Fetches the boards: each workspace's board, its iteration, its issues in flight and the
   * items the starting Board's filter keeps (data.js `loadBoard`, view-state.js `boardBase`). A
   * workspace without a board has an empty part. In the demo, the made-up model.
   * @param {object} config The settings.
   * @returns {Promise<void>}
   */
  async loadBoards(config) {
    if (this.demo) {
      this.model = demoModel(config);
      this.knownMemo = null;
      return;
    }
    const now = Date.now();
    const parts = await Promise.all(
      config.workspaces.map((ws) =>
        ws.board
          ? loadBoard(boardBase(ws, config)).catch((error) => ({
              fetchedAt: Date.now(),
              errors: { board: String(error?.message ?? error) },
            }))
          : { fetchedAt: now, errors: {} },
      ),
    );
    this.model = {
      version: MODEL_VERSION,
      fetchedAt: Date.now(),
      errors: {},
      workspaces: Object.fromEntries(config.workspaces.map((ws, index) => [ws.name, parts[index]])),
    };
    this.knownMemo = null;
  }

  /**
   * Reads the settings, then fetches the shown view again, and only it: on a Board view the
   * boards (and the board its own filter shows), else its sources (a layout's widgets, or a
   * table; Refresh reads "Refreshing…" until they land, each updating as its source does). The
   * boards are fetched too when none were ever read, since some widgets draw from them. The
   * other views fetch as they come into view (`mountCheck`). A call while one runs asks for one
   * more after it, so a save is never fetched with the old settings.
   * @param {object} cx The context.
   * @returns {void}
   */
  refresh(cx) {
    if (this.loading) {
      this.refreshAgain = true;
      return;
    }
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      let config = null;
      const redraw = () => cx.notify();
      do {
        this.refreshAgain = false;
        try {
          config = await this.loadSettings();
          if (config) {
            // The boards Board views fetched with their own filters fetch again as they show.
            for (const entry of this.viewBoards.values()) entry.stale = true;
            if (this.view()?.layout === "board") {
              await this.loadBoards(config);
              await this.loadShownViewBoard(config);
            }
            await this.fetchResolved(() => this.shownSpecs(config), redraw, { again: true });
            this.fetchedAt = Date.now();
            this.failure = null;
          }
        } catch (error) {
          this.failure = String(error?.message ?? error);
          console.log(`alp: refresh failed: ${this.failure}`);
        }
      } while (this.refreshAgain);
      this.loading = false;
      cx.notify();
      if (!config) return;
      try {
        if (!this.model) await this.loadBoards(config);
        cx.notify();
        if (!this.demo) {
          await this.saveCache();
          await this.checkPicks(config);
        }
      } catch (error) {
        console.log(`alp: background refresh failed: ${error?.message ?? error}`);
      }
      cx.notify();
    });
  }

  /**
   * What the loaded data tells sources.js `resolveSource`: each workspace's next milestone (from
   * its Milestone widgets' results, else as looked up) and a board-only workspace's repositories
   * (from its board). Worked out again after anything lands.
   * @returns {{ next: Record<string, string | null>, repos: Record<string, string[]> }}
   */
  known() {
    if (this.knownMemo) return this.knownMemo;
    const known = knownFromModel(this.model);
    Object.assign(known.next, this.nextLooked, nextFromResults(this.results));
    this.knownMemo = known;
    return known;
  }

  /**
   * A widget's spec on a layout (sources.js `resolveSource`), noted by its key so its result can
   * be found and fetched.
   * @param {object} widget The widget.
   * @param {"*" | object} scope All repos, or the workspace.
   * @param {object} [config] The settings; this copy's by default.
   * @returns {object} The spec, or `{ missing, message }`.
   */
  specFor(widget, scope, config = this.config) {
    const spec = resolveSource(widget, scope, config, this.known());
    const key = sourceKey(spec);
    if (key) this.specs.set(key, spec);
    return spec;
  }

  /**
   * Every source a layout's widgets need, each once: their own, and "No milestone"'s issues for a
   * Milestone widget showing No milestone by the remembered pick.
   * @param {object[]} widgets The layout.
   * @param {"*" | object} scope All repos, or the workspace.
   * @param {object} config The settings.
   * @returns {Map<string, object>} The specs by key.
   */
  layoutSpecs(widgets, scope, config) {
    const specs = collectSpecs(widgets, scope, config, this.known());
    for (const widget of widgets) {
      const none = this.noMilestoneSpec(widget, scope, config);
      if (none) specs.set(sourceKey(none), none);
    }
    for (const [key, spec] of specs) this.specs.set(key, spec);
    return specs;
  }

  /**
   * Every layout of every Dashboard view: All repos and each workspace's (one layout for a view
   * without the workspace switch), saved or default, with the draft in place of the layout
   * being edited.
   * @param {object} config The settings.
   * @returns {{ viewId: string, scope: "*" | object, widgets: object[] }[]}
   */
  layouts(config) {
    return dashboardLayouts(config.views ?? STARTING_VIEWS, config, this.edit);
  }

  /**
   * A Table view's rows' spec (sources.js `resolveSource` of its `table: true` flavour), its
   * draft's source in place of its own when given, noted by its key.
   * @param {object} view The Table view.
   * @param {object | null} draft Its unsaved changes, or null for the view as saved.
   * @param {object} [config] The settings; this copy's by default.
   * @returns {object} The spec, or `{ missing, message }`.
   */
  tableSpec(view, draft, config = this.config) {
    const { source } = effectiveTable(view, draft, config);
    const spec = resolveSource(tableWidget({ id: view.id, source }), ALL_SCOPE, config, this.known());
    const key = sourceKey(spec);
    if (key) this.specs.set(key, spec);
    return spec;
  }

  /**
   * The Table views' rows' specs, each once, as the views are saved.
   * @param {object} config The settings.
   * @returns {Map<string, object>} The specs by key.
   */
  tableSpecs(config) {
    const specs = new Map();
    for (const view of config.views ?? []) {
      if (view.layout !== "table") continue;
      const spec = this.tableSpec(view, null, config);
      const key = sourceKey(spec);
      if (key) specs.set(key, spec);
    }
    return specs;
  }

  /**
   * The shown view's sources: a Dashboard view's shown layout's widgets, or a Table view's rows
   * as its draft has them. A Board or Herds view has none (the boards are fetched apart).
   * @param {object} config The settings.
   * @returns {Map<string, object>} The specs by key.
   */
  shownSpecs(config) {
    const view = this.view();
    if (view?.layout === "table") {
      const spec = this.tableSpec(view, this.viewDrafts.get(view.id) ?? null, config);
      const key = sourceKey(spec);
      return key ? new Map([[key, spec]]) : new Map();
    }
    if (view?.layout !== "dashboard") return new Map();
    const scope = this.dashScope(view);
    const editing = this.edit?.viewId === view.id && this.edit.key === scopeKey(scope);
    const widgets = editing ? this.edit.draft : layoutFor(config, view.id, scope);
    return this.layoutSpecs(widgets, scope, config);
  }

  /**
   * Every source a view shows, the shown view's first (D6), each once: every Dashboard view's
   * layouts, then the Table views' rows.
   * @param {object} config The settings.
   * @returns {Map<string, object>} The specs by key, in fetch order.
   */
  allSpecs(config) {
    const others = this.layouts(config).map(({ scope, widgets }) => this.layoutSpecs(widgets, scope, config));
    return fetchOrder(this.shownSpecs(config), [...others, this.tableSpecs(config)]);
  }

  /**
   * The specs that have no result yet and aren't being fetched.
   * @param {Map<string, object>} specs The specs by key.
   * @returns {Map<string, object>}
   */
  unfetched(specs) {
    return new Map([...specs].filter(([key]) => !this.results.has(key) && !this.pending.has(key)));
  }

  /**
   * Fetches specs a few at a time (sources.js `loadSpecs`; `demoFetcher` in the demo), each
   * result kept as it lands. A spec being fetched already is left to that fetch. A failed one
   * keeps its last data beside the error, so the widget shows both.
   * @param {Map<string, object>} specs The specs by key, in the order to fetch them.
   * @param {() => void} redraw Called as each lands.
   * @returns {Promise<Map<string, { data?: any, error?: string }>>} What this call fetched, by key.
   */
  async fetchSpecs(specs, redraw) {
    const todo = new Map([...specs].filter(([key]) => !this.pending.has(key)));
    if (!todo.size || !this.config) return new Map();
    for (const key of todo.keys()) this.pending.add(key);
    try {
      return await loadSpecs(todo, this.config, {
        concurrency: 3,
        fetcher: this.demo ? demoFetcher : loadOne,
        onResult: (key, result) => {
          this.pending.delete(key);
          const before = this.results.get(key);
          const kept = {
            ...(result.error && before && "data" in before ? { data: before.data, error: result.error } : result),
            at: Date.now(),
          };
          this.results.set(key, kept);
          this.knownMemo = null;
          redraw();
        },
      });
    } finally {
      for (const key of todo.keys()) this.pending.delete(key);
    }
  }

  /**
   * Fetches specs with the next milestones they wait for known first (sources.js
   * `fetchNextFirst`), so a widget reading `{milestone}` is fetched once, under the key it keeps:
   * the Milestone widgets' specs of those workspaces first, a lookup for a workspace no Milestone
   * widget reads, then the rest, resolved again.
   * @param {() => Map<string, object>} specsOf The specs by key, resolved with what is known now.
   * @param {() => void} redraw Called as each lands.
   * @param {{ again?: boolean }} [options] `again`: look up again the next milestones found by a
   *   lookup before (Refresh), in case they changed.
   * @returns {Promise<void>}
   */
  async fetchResolved(specsOf, redraw, { again = false } = {}) {
    await fetchNextFirst(specsOf, this.config, {
      fetch: (specs) => this.fetchSpecs(specs, redraw),
      lookupNext: (repo) => (this.demo ? demoLookupNext(repo, this.config) : lookupNext(repo)),
      learn: (name, next) => {
        this.nextLooked[name] = next;
        this.knownMemo = null;
      },
      again: again ? Object.keys(this.nextLooked) : [],
    });
  }

  /**
   * Fetches the shown layout's sources that have no result yet: a widget just added, one whose
   * search or settings changed, a layout shown for the first time, or a source that what landed
   * changed. Called from `render`; the fetch starts after it.
   * @param {Map<string, object>} specs The shown layout's specs.
   * @param {object} cx The render's context.
   * @returns {void}
   */
  ensureFetched(specs, cx) {
    if (this.loading || !this.config) return;
    const todo = this.unfetched(specs);
    if (!todo.size) return;
    // Kept on the view: a dropped task would not fire.
    this.ensureTask = cx.timer.after(0, (cx) => {
      cx.spawn(async (cx) => {
        if (!this.config) return;
        const config = this.config;
        await this.fetchResolved(
          () => this.unfetched(this.shownSpecs(config)),
          () => cx.notify(),
        );
        cx.notify();
        if (!this.demo) await this.saveCache();
      });
    });
  }

  /**
   * A workspace's open milestones, from the last result of a Milestone widget that reads it.
   * @param {string} name The workspace's name.
   * @returns {{ list: object[], next: string | null } | null} The milestones, or null when none is loaded.
   */
  milestonesOf(name) {
    for (const [key, spec] of this.specs) {
      if (spec.kind !== "milestone" || spec.none || spec.workspace !== name) continue;
      const data = this.results.get(key)?.data;
      if (data && Array.isArray(data.list)) return data;
    }
    return null;
  }

  /**
   * A workspace's issues in flight and its next milestone, from the loaded data (the made-up
   * data in a demo copy that has loaded nothing), for Team in flight's filter.
   * @param {object | null} ws The workspace.
   * @param {object[]} [items] The issues, when a widget's result gives them; else the board's in flight.
   * @returns {{ items: object[], next: string | null, milestones: string[] }} `milestones`: the
   *   open milestones by due date, else the ones the issues in flight are in.
   */
  inFlightPart(ws, items) {
    const base = this.model ?? (this.demo && this.config ? demoModel(this.config) : null);
    const wsModel = ws ? base?.workspaces?.[ws.name] : null;
    const shown = items ?? wsModel?.inFlight ?? [];
    const milestones = (ws ? this.milestonesOf(ws.name) : null) ?? wsModel?.milestones ?? null;
    const listed = milestones?.list?.map((milestone) => milestone.title);
    const inItems = [...new Set(shown.map((item) => item.milestone).filter(Boolean))].sort((first, second) =>
      first.localeCompare(second, undefined, { numeric: true }),
    );
    const next = milestones?.next ?? (ws ? (this.known().next[ws.name] ?? null) : null);
    return { items: shown, next, milestones: listed ?? inItems };
  }

  /**
   * The filter dialog for a search: the chips (the search's own under Show, its labels and
   * "+ Label" under Labels), the field and the count now. Customer issues filters by part of a
   * label's name, not a search, so it has no chips.
   * @param {{ query: string }} draft The dialog's edit.
   * @param {string} prefix Keeps the chips' ids unique.
   * @param {{ chipKey: string, customer: boolean, title: string, noun: [string, string], now: number | null }} options
   *   `chipKey`: my-day.js `filterChips`'s key for the chips under Show.
   * @returns {import("./filter-dialog.js").DialogSpec}
   */
  searchSpec(draft, prefix, { chipKey, customer, title, noun, now }) {
    const chips = customer ? [] : filterChips(chipKey, draft.query);
    const own = chips.filter((entry) => !entry.term.startsWith("label:"));
    const labels = chips.filter((entry) => entry.term.startsWith("label:"));
    const chip = (entry, index) => ({
      id: `${prefix}-chip-${index}`,
      label: entry.label,
      on: entry.on,
      tooltip: entry.term,
      press: (edit) => ({ ...edit, query: toggleTerm(edit.query, entry.term) }),
    });
    const groups = customer
      ? []
      : [
          { label: "Show", chips: own.map(chip) },
          {
            label: "Labels",
            chips: [
              ...labels.map((entry, index) => chip(entry, own.length + index)),
              { id: `${prefix}-label`, label: "+ Label", on: false, add: true, press: "label" },
            ],
          },
        ];
    return {
      title,
      groups,
      inputLabel: customer ? "Label contains" : "GitHub search",
      placeholder: customer
        ? "Part of a label's name, such as customer"
        : "A GitHub search, such as is:issue is:open type:Bug",
      hint: customer
        ? "Counts open issues with a label whose name has this in it. Enter updates the preview."
        : "The chips write this. Enter updates the preview.",
      noun,
      now,
      saveLabel: "Save for this card",
      demo: this.demo,
    };
  }

  /**
   * The filter dialog for Team in flight, or any board widget: Milestone chips (Next milestone,
   * each open milestone, No milestone, Any milestone; one at a time) and People chips (whoever
   * has an issue in flight, any of them, and Unassigned), over the filter in the Board's syntax.
   * @param {{ items: object[], next: string | null, milestones: string[] }} part The issues, the
   *   next milestone and the open ones (`inFlightPart`).
   * @param {{ query: string }} draft The dialog's edit.
   * @param {string} prefix Keeps the chips' ids unique.
   * @param {{ title: string, now: number | null }} options The dialog's title and the count now.
   * @returns {import("./filter-dialog.js").DialogSpec}
   */
  inFlightSpec(part, draft, prefix, { title, now }) {
    const { items, next, milestones } = part;
    const terms = tokenize(draft.query).map(boardTerm);
    const milestoneValues = terms
      .filter((term) => term.field === "milestone" && !term.negated)
      .flatMap((term) => term.values);
    const none = terms.some((term) => term.field === "no" && !term.negated && term.values.includes("milestone"));
    const anyMilestone = !milestoneValues.length && !none && !terms.some((term) => term.field === "milestone");
    const people = [
      ...new Set(
        items.flatMap((item) => (item.assignees ?? []).map((who) => (typeof who === "string" ? who : who.login))),
      ),
    ].sort();
    const assignees = terms.filter((term) => term.field === "assignee" && !term.negated).flatMap((term) => term.values);
    const unassigned = terms.some((term) => term.field === "no" && !term.negated && term.values.includes("assignee"));
    const milestoneChip = (key, label, on, term, tooltip) => ({
      id: `${prefix}-ms-${key}`,
      label,
      on,
      tooltip,
      press: (edit) => ({ ...edit, query: withMilestone(edit.query, on ? null : term) }),
    });
    return {
      title,
      groups: [
        {
          label: "Milestone",
          chips: [
            milestoneChip(
              "next",
              next ? `Next milestone · ${next}` : "Next milestone",
              milestoneValues.includes("@next"),
              "milestone:@next",
              "milestone:@next: the open milestone due soonest, whichever that is",
            ),
            ...milestones.map((title, index) =>
              milestoneChip(
                `m${index}`,
                title,
                milestoneValues.includes(title),
                milestoneTermOf(title),
                milestoneTermOf(title),
              ),
            ),
            milestoneChip("none", "No milestone", none, "no:milestone", "no:milestone"),
            {
              id: `${prefix}-ms-any`,
              label: "Any milestone",
              on: anyMilestone,
              tooltip: "No milestone term",
              press: (edit) => ({ ...edit, query: withMilestone(edit.query, null) }),
            },
          ],
        },
        {
          label: "People",
          chips: [
            ...people.map((login, index) => ({
              id: `${prefix}-who-${index}`,
              label: login,
              on: assignees.includes(login),
              tooltip: `assignee:${login}`,
              press: (edit) => ({ ...edit, query: withAssigneeToggled(edit.query, login) }),
            })),
            {
              id: `${prefix}-who-none`,
              label: "Unassigned",
              on: unassigned,
              tooltip: "no:assignee",
              press: (edit) => ({ ...edit, query: toggleTerm(edit.query, "no:assignee") }),
            },
          ],
        },
      ],
      inputLabel: "Filter",
      placeholder: "Such as milestone:@next assignee:lena-k",
      hint: "In the Board's syntax: milestone:, no:milestone, assignee:, no:assignee. The chips write it.",
      noun: ["issue", "issues"],
      now,
      saveLabel: "Save for this card",
      demo: this.demo,
    };
  }

  /**
   * A layout's scope as the dashboards read it, from what Settings or a widget names.
   * @param {"*" | string | object | null | undefined} scope All repos ("*"), a workspace or its name.
   * @returns {"*" | object | null} All repos, the workspace, or null for a workspace no longer in the settings.
   */
  scopeNamed(scope) {
    if (scope == null || scope === ALL_SCOPE) return ALL_SCOPE;
    if (typeof scope === "object") return scope;
    return this.config?.workspaces.find((ws) => ws.name === scope) ?? null;
  }

  /**
   * The workspace a layout's scope is, or null on All repos.
   * @param {"*" | object} scope The scope.
   * @returns {object | null}
   */
  wsOf(scope) {
    return scope && typeof scope === "object" ? scope : null;
  }

  /**
   * A widget's last result on a layout.
   * @param {object} widget The widget.
   * @param {"*" | object} scope The layout's scope.
   * @returns {{ data?: any, error?: string } | undefined} The result, or undefined before one.
   */
  resultOf(widget, scope) {
    const key = sourceKey(this.specFor(widget, scope));
    return key ? this.results.get(key) : undefined;
  }

  /**
   * What a widget's filter goes back to: for a widget on one of Alp's filters, that filter as Alp
   * ships it; else its preset's search with the settings as they are, or null for a widget from
   * no preset.
   * @param {"*" | object} scope The layout's scope.
   * @param {object} widget The widget.
   * @returns {string | null}
   */
  filterFallback(scope, widget) {
    const saved = savedFilterId(widget.source);
    if (saved) {
      const builtin = BUILTIN_FILTERS.find((filter) => filter.id === saved);
      return builtin ? (filterField({ source: inlineSource(builtin) })?.value ?? null) : null;
    }
    if (!presetById(widget.preset) || !this.config) return null;
    try {
      return filterField(presetWidget(widget.preset, this.config, this.wsOf(scope)))?.value ?? null;
    } catch (error) {
      console.log(`alp: no default filter for ${widget.preset}: ${error?.message ?? error}`);
      return null;
    }
  }

  /**
   * A widget's filter in words, for its icon's tooltip: "bugs only · open"; Customer issues
   * filters by part of a label's name ("labels with customer"), Team in flight by the Board's syntax.
   * @param {"*" | object} scope The layout's scope.
   * @param {{ mode: string, value: string }} target What the filter edits (`filterField`).
   * @returns {string}
   */
  widgetFilterWords(scope, target) {
    if (target.mode === "board") return inFlightWords(target.value, this.inFlightPart(this.wsOf(scope)).next);
    if (target.mode === "customer") return target.value ? `labels with ${target.value}` : "any label";
    return summaryWords(target.value);
  }

  /**
   * A widget's filter icon, in view mode: it opens the filter dialog on the widget's search, has
   * a dot when the search isn't its preset's, and says the search on hover. None for a widget
   * whose source has no search.
   * @param {"*" | object} scope The layout's scope.
   * @param {object} widget The widget.
   * @param {string} [viewId] The Dashboard view whose layout it is; the shown one by default.
   * @returns {object | null} The icon button.
   */
  widgetFilterIcon(scope, widget, viewId = this.dashId()) {
    const target = filterField(widget, this.filters());
    if (!target) return null;
    const fallback = this.filterFallback(scope, widget);
    const saved = fallback !== null && target.value !== fallback;
    return FilterIcon(`wf-${scopeKey(scope)}-${widget.id}`.replace(/[^\w-]/g, "_"), {
      saved,
      tooltip: filterTooltip(this.widgetFilterWords(scope, target), saved),
      onOpen: () => this.openWidgetFilter(scope, widget.id, { viewId }),
    });
  }

  /**
   * Opens the filter dialog on a widget's search (or a board widget's filter, or Customer
   * issues' part of a label's name). Its Save writes the widget's source into its layout at once
   * (a default layout is written whole first) and fetches only that widget again. From a
   * widget's settings panel in edit mode (`draftWidget`, the panel's draft, and `settingsForm`,
   * the panel), Save hands the search to the panel (`takeSearch`) instead, and nothing is written
   * until Done.
   * @param {"*" | string | object} scope The layout's scope: All repos, a workspace or its name.
   * @param {string} id The widget.
   * @param {{ start?: string, after?(query: string, written: string | null): void, draftWidget?: object,
   *   settingsForm?: { takeSearch(text: string): void }, viewId?: string }} [options] `viewId`: the
   *   Dashboard view whose layout the widget is on (the shown one by default).
   * @returns {void}
   */
  openWidgetFilter(scope, id, { start, after, draftWidget, settingsForm, viewId = this.dashId() } = {}) {
    const shown = this.scopeNamed(scope);
    if (!shown || !this.config) return;
    const widget = draftWidget ?? layoutFor(this.config, viewId, shown).find((each) => each.id === id);
    const target = widget ? filterField(widget, this.filters()) : null;
    if (!target) return;
    openFilterDialog({
      start: { query: start ?? target.value },
      fallback: { query: this.filterFallback(shown, widget) ?? target.value },
      spec: (draft) => this.widgetFilterSpec(shown, widget, target, draft),
      count: (draft) => this.widgetFilterCount(shown, widget, target, draft.query.trim()),
      save: async (draft) => {
        let written = null;
        if (settingsForm) settingsForm.takeSearch(draft.query);
        else written = await this.saveWidgetFilter(shown, id, target, draft.query, viewId);
        after?.(draft.query, written);
        this.filterDone();
      },
    });
  }

  /**
   * What the filter dialog draws for a widget: a search's chips (`searchSpec`), or Team in
   * flight's milestone and people chips for a board widget, with the widget's count now.
   * @param {"*" | object} scope The layout's scope.
   * @param {object} widget The widget.
   * @param {{ mode: string }} target What the filter edits.
   * @param {{ query: string }} draft The dialog's edit.
   * @returns {import("./filter-dialog.js").DialogSpec}
   */
  widgetFilterSpec(scope, widget, target, draft) {
    const ws = this.wsOf(scope);
    const where = this.inSettings || this.tab === SETTINGS_TAB ? ` · ${ws?.name ?? "All repos"}` : "";
    const title = `Filter: ${widgetName(widget, allFilters(this.filters()))}${where}`;
    const result = this.resultOf(widget, scope);
    const now = countOf(result?.data);
    const prefix = `wf-${widget.id}`.replace(/[^\w-]/g, "_");
    if (target.mode === "board") {
      return this.inFlightSpec(this.inFlightPart(ws, result?.data?.items), draft, prefix, { title, now });
    }
    const chipKey = CHIP_KEYS[widget.preset] ?? (widget.type === "prList" ? "myPrs" : "bugs");
    const prs = widget.type === "prList" || chipKey === "review" || chipKey === "myPrs";
    return this.searchSpec(draft, prefix, {
      chipKey,
      customer: target.mode === "customer",
      title,
      noun: prs ? ["PR", "PRs"] : ["issue", "issues"],
      now,
    });
  }

  /**
   * Counts what a widget would show with its filter changed, for the filter dialog, by fetching
   * its source with the change (made-up data in the demo).
   * @param {"*" | object} scope The layout's scope.
   * @param {object} widget The widget.
   * @param {{ field: string }} target What the filter edits.
   * @param {string} value The filter.
   * @returns {Promise<number>}
   * @throws {Error} When the widget can't be fetched, or with GitHub's message.
   */
  async widgetFilterCount(scope, widget, target, value) {
    if (!this.config) throw new Error("The settings aren't read yet.");
    // A widget on a saved filter counts the filter's search with the change: its `{ filter }`
    // would resolve to the search as saved.
    const base = withSourceOf(widget, this.filters());
    const spec = resolveSource(withSourceField(base, target.field, value), scope, this.config, this.known());
    if (spec.missing) throw new Error(spec.message);
    const data = this.demo ? await demoFetcher(spec, this.config) : await loadOne(spec, this.config);
    return countOf(data) ?? 0;
  }

  /**
   * The filter dialog's Save for a widget in view mode: writes its source into its layout (a
   * default layout is written whole first), then fetches only that widget again. Unchanged,
   * nothing is written.
   * @param {"*" | object} scope The layout's scope.
   * @param {string} id The widget.
   * @param {{ field: string, value: string }} target What the filter edits, as it was.
   * @param {string} value The filter saved.
   * @param {string} [viewId] The Dashboard view whose layout it is; the shown one by default.
   * @returns {Promise<string | null>} The file's text after the write, or null when nothing was written.
   * @throws {Error} When the write fails.
   */
  async saveWidgetFilter(scope, id, target, value, viewId = this.dashId()) {
    if (value === target.value) return null;
    // A widget on a saved filter changes the filter, so every widget and view on it follows (F1).
    if (target.filterId) {
      const filter = filterById(this.filters(), target.filterId);
      if (!filter) return null;
      const written = await this.writeFilters(saveFilter(this.filters(), withFilterField(filter, target.field, value)));
      const widget = layoutFor(this.config, viewId, scope).find((each) => each.id === id);
      if (widget) await this.refetchWidget(widget, scope, () => this.filterDone());
      return written;
    }
    const { widget, written } = await this.updateSavedWidget(
      scope,
      id,
      (each) => withSourceField(each, target.field, value),
      viewId,
    );
    if (widget) await this.refetchWidget(widget, scope, () => this.filterDone());
    return written;
  }

  /**
   * Changes one widget of a saved layout and writes the layout at once: a default layout is
   * written whole, so it is saved from then on.
   * @param {"*" | object} scope The layout's scope.
   * @param {string} id The widget.
   * @param {(widget: object) => object} change The widget changed.
   * @param {string} [viewId] The Dashboard view whose layout it is; the shown one by default.
   * @returns {Promise<{ widget: object | undefined, written: string | null }>} The widget as saved,
   *   and the file's text after the write (null in the demo).
   * @throws {Error} When the write fails.
   */
  async updateSavedWidget(scope, id, change, viewId = this.dashId()) {
    const layout = layoutFor(this.config, viewId, scope).map((widget) => (widget.id === id ? change(widget) : widget));
    const written = await this.writeLayout(scopeKey(scope), layout, viewId);
    return { widget: layout.find((widget) => widget.id === id), written };
  }

  /**
   * Fetches one widget's sources again, even when they have a result, then keeps the cache.
   * @param {object} widget The widget.
   * @param {"*" | object} scope The layout's scope.
   * @param {() => void} redraw Called as each lands.
   * @returns {Promise<void>}
   */
  async refetchWidget(widget, scope, redraw) {
    await this.fetchSpecs(this.layoutSpecs([widget], scope, this.config), redraw);
    redraw();
    if (!this.demo) await this.saveCache();
  }

  /**
   * Writes one Dashboard view's layout to the settings file under `dashboards`, through
   * `saveSettings` (which keeps the old file as settings.json.bak), or removes it so its scope
   * goes back to its default layout (empty, but on the Overview). Everything else in the file
   * stays as it was. In the demo the layout changes for this copy only, and nothing is written.
   * @param {string} key The scope's key: "*" for All repos, else the workspace's name.
   * @param {object[] | null} layout The layout, or null for the default.
   * @param {string} [viewId] The Dashboard view; the shown one by default.
   * @returns {Promise<string | null>} The file's text now, or null in the demo.
   * @throws {Error} When the file can't be read or changed on disk meanwhile.
   */
  async writeLayout(key, layout, viewId = this.dashId()) {
    if (this.demo) {
      // The demo's layouts are in 120ths already (`gridUnits`), so none moves as it is written.
      const next = withDashboardLayout({ gridUnits: UNITS, dashboards: this.config.dashboards }, viewId, key, layout);
      this.demoDashboards = normalizeDashboards(next.dashboards);
      this.config = { ...this.config, dashboards: this.demoDashboards };
      this.knownMemo = null;
      return null;
    }
    const text = await readTextFile(configPath());
    let raw = {};
    try {
      raw = text ? JSON.parse(text) : {};
    } catch (error) {
      throw new Error(`${configPath()} is not valid JSON: ${error}`);
    }
    const next = withDashboardLayout(raw ?? {}, viewId, key, layout);
    const written = await saveSettings(next, text);
    this.settingsSaved(normalizeConfig(next), written, { layout: true });
    return written;
  }

  /**
   * The saved filters as stored (the settings' `filters`: yours, and Alp's you edited or removed).
   * @returns {object[]}
   */
  filters() {
    return this.config?.filters ?? [];
  }

  /**
   * Writes the saved filters to the settings file at once, as the filter dialog writes a card's
   * search (the old file kept as settings.json.bak), and with them the layouts and views when a
   * removed filter moved their widgets to another (filters.js `removeFilter`). Everything else in
   * the file stays. Only filters there are any of are written: an empty list removes the key. In
   * the demo they change for this copy only, and nothing is written.
   * @param {object[]} stored The stored filters.
   * @param {{ dashboards?: object | null, views?: object[] | null }} [extra] The whole new
   *   `dashboards` and views, when they changed too.
   * @returns {Promise<string | null>} The file's text now, or null in the demo.
   * @throws {Error} When the file can't be read, or changed on disk meanwhile.
   */
  async writeFilters(stored, { dashboards = null, views = null } = {}) {
    const filters = stored ?? [];
    if (this.demo) {
      this.demoFilters = filters;
      const config = { ...this.config, filters };
      if (dashboards) config.dashboards = this.demoDashboards = normalizeDashboards(dashboards);
      if (views) config.views = this.demoViews = views;
      this.config = config;
      this.knownMemo = null;
      this.settings.takeWritten(config, this.configText);
      return null;
    }
    const text = await readTextFile(configPath());
    let raw = {};
    try {
      raw = text ? JSON.parse(text) : {};
    } catch (error) {
      throw new Error(`${configPath()} is not valid JSON: ${error}`);
    }
    const next = withFiltersDashboardsAndViews(raw ?? {}, {
      filters,
      dashboards,
      views: views ? viewsToWrite(views) : null,
    });
    const written = await saveSettings(next, text);
    this.settingsSaved(normalizeConfig(next), written, { layout: true });
    return written;
  }

  /**
   * Writes the saved filters (`writeFilters`) from a panel, showing a failure as a note in edit
   * mode's bar or the console, and redraws.
   * @param {object[]} stored The stored filters.
   * @param {object} cx The context.
   * @param {{ dashboards?: object | null, views?: object[] | null }} [extra] Layouts and views too.
   * @returns {void}
   */
  saveFilters(stored, cx, extra = {}) {
    cx.spawn(async (cx) => {
      try {
        await this.writeFilters(stored, extra);
      } catch (error) {
        const message = String(error?.message ?? error);
        if (this.edit) this.edit.error = message;
        console.log(`alp: filters not saved: ${message}`);
      }
      this.edit?.settings?.form.takeFilters(this.filters());
      this.edit?.filterEditor?.editor.takeFilters(this.filters(), this.config);
      this.viewPanel?.takeFilters(this.filters());
      this.viewFilterEditor?.editor.takeFilters(this.filters(), this.config);
      cx.notify();
    });
    cx.notify();
  }

  /**
   * Redraws this copy after its filter dialog saved: the dialog is another copy, so it can't
   * redraw this one; shared state changing redraws every copy.
   * @returns {void}
   */
  filterDone() {
    setShared(FILTER_STAMP_KEY, Date.now());
  }

  /**
   * Runs what the filter dialog left for this copy's own context, such as keeping the Board's
   * people on this computer. Called from `render`.
   * @param {object} _cx The render's context.
   * @returns {void}
   */
  runQueued(_cx) {
    shared(FILTER_STAMP_KEY);
    const queued = this.queued.splice(0);
    for (const task of queued) task();
  }

  /**
   * Updates today's GitHub picks, checked ones too: the issue or PR state, an issue's board status
   * and a PR's review decision, kept on the item so the card shows them before the next refresh.
   * Checks an open pick whose issue closed or PR merged; never unchecks one.
   */
  async checkPicks(config) {
    const picks = this.focus.items().filter((item) => item.kind !== "todo" && item.repo);
    if (!picks.length) return;
    const states = await loadPickStates(config, picks);
    let changed = false;
    for (const item of picks) {
      const found = states[`${item.repo}#${item.number}`];
      if (!found) continue;
      const changes = {};
      if (!item.done && (found.state === "CLOSED" || found.state === "MERGED")) changes.done = true;
      if (found.state && found.state !== item.state) changes.state = found.state;
      if (item.kind === "issue" && found.status !== (item.status ?? null)) changes.status = found.status;
      if (item.kind === "pr" && found.review !== (item.review ?? null)) changes.review = found.review;
      if (Object.keys(changes).length) {
        this.focus.update(item.id, changes);
        changed = true;
      }
    }
    if (changed) {
      await this.focus.save();
      this.announceFocus();
    }
  }

  /** Tells Basecamp's Today tab (and its count) that the focus list changed on disk. */
  announceFocus() {
    if (this.demo) return;
    this.focusStamp = Date.now();
    setShared(FOCUS_STAMP_KEY, this.focusStamp);
  }

  /** Reloads the focus list when Basecamp's Today tab changed it, so the pins show lit. */
  syncFocus(cx) {
    if (this.demo) return;
    const stamp = shared(FOCUS_STAMP_KEY) ?? null;
    if (stamp === this.focusStamp) return;
    this.focusStamp = stamp;
    cx.spawn(async (cx) => {
      await this.focus.load();
      cx.notify();
    });
  }

  /**
   * Saves the focus list, tells Basecamp's Today tab, then redraws.
   * @param {object} cx The context.
   * @returns {void}
   */
  persist(cx) {
    cx.spawn(async (cx) => {
      await this.focus.save();
      this.announceFocus();
      cx.notify();
    });
    cx.notify();
  }

  /**
   * A pin control for a row: "Pin to Today" (the list in Basecamp's Today tab), or, lit in the
   * accent color, "Unpin from Today" for an item already on it.
   * @param {string} prefix Keeps ids unique when an item shows in two widgets.
   * @returns {(item: object) => object} Draws the pin for an item.
   */
  pinFor(prefix) {
    return (item) => {
      const pinned = this.focus.has(item.kind, item.repo, item.number);
      return Button(`${prefix}-pin-${item.repo}#${item.number}`, {
        variant: "icon",
        size: "sm",
        icon: ICONS.pin,
        label: pinned ? "Unpin" : "Pin",
        tooltip: pinned ? "Unpin from Today" : "Pin to Today",
        color: pinned ? theme().accent : undefined,
        onPress: (cx) => {
          if (pinned) this.focus.remove(pickId(item.kind, item.repo, item.number));
          else {
            this.focus.add({
              kind: item.kind,
              repo: item.repo,
              number: item.number,
              title: item.title,
              url: item.url,
              ...(item.kind === "issue" && item.status ? { status: item.status } : {}),
              ...(item.kind === "pr" && item.reviewDecision ? { review: item.reviewDecision } : {}),
            });
          }
          this.persist(cx);
        },
      });
    };
  }

  /**
   * The Claude prompt for an issue or a PR, or "" when the button is off.
   * @param {string} kind "issue" or "pr".
   * @returns {string}
   */
  prompt(kind) {
    const launch = this.config?.account.launch ?? {};
    return (kind === "pr" ? launch.pr : launch.issue) ?? "";
  }

  /**
   * Opens a Claude tab on an issue or PR in the space you are in. It starts in the live folder of
   * that space's first tab when it is the repository's local clone or inside it, such as a
   * worktree, else in the clone, else in the space's own folder. A background tab opens without
   * taking focus, and a notification says so.
   * @param {{ kind: string, repo: string, number: number }} item The issue or PR.
   * @param {{ background?: boolean, cx?: object }} [options] `cx`: the click's context, needed in the background.
   */
  launch(item, { background = false, cx } = {}) {
    // The demo's repositories are made up: there is nothing to start Claude on.
    if (this.demo) return;
    const clone = folderOf(this.config, item.repo);
    const space = spaces().find((candidate) => candidate.active);
    const firstTab = space?.tabs?.[0]?.id;
    const liveFolder = panes().find((pane) => pane.tab === firstTab && pane.cwd)?.cwd ?? space?.folder;
    const spaceFolder = liveFolder?.replace(/\/+$/, "");
    const inRepo = Boolean(clone && spaceFolder && (spaceFolder === clone || spaceFolder.startsWith(`${clone}/`)));
    const folder = inRepo ? spaceFolder : clone;
    const before = tabIdsNamed(space?.id, sessionName(item));
    run("tab.new", {
      name: sessionName(item),
      ...(space ? { space: space.id } : {}),
      ...(folder ? { folder } : {}),
      argv: ["claude"],
      task: fillPrompt(this.prompt(item.kind), item),
      focus: !background,
    });
    if (background) announceBackgroundTab(item, space?.id, before, cx);
  }

  /**
   * The actions every row with a Claude button needs. `openSettings` is for a Claude button
   * whose prompt is not set.
   * @returns {{ launch: Function, prompt: Function, openSettings: Function }}
   */
  launchActions() {
    return {
      launch: (item, options) => this.launch(item, options),
      prompt: (kind) => this.prompt(kind),
      openSettings: (cx) => this.openSettings({ page: "agents", tab: "claude" }, cx),
    };
  }

  /** The workspace the Dashboard shows, or null for All repos. */
  shownWorkspace() {
    return this.config?.workspaces.find((ws) => ws.name === this.workspaceName) ?? null;
  }

  /** Shows a workspace on the Dashboard, or All repos, and remembers it for this copy. */
  selectWorkspace(name, cx) {
    this.workspaceName = name;
    if (this.demo) return cx.notify();
    try {
      localStorage.setItem(WORKSPACE_KEY, name);
    } catch (error) {
      console.log(`alp: workspace not remembered: ${error}`);
    }
    cx.notify();
  }

  /**
   * Switches the Repos widgets between every repository and those with open work, and remembers it.
   * @param {object} cx The context.
   * @param {boolean} [current] Whether they show only those now; this copy's switch by default.
   */
  toggleReposActiveOnly(cx, current = this.reposActiveOnly) {
    this.reposActiveOnly = !current;
    if (this.demo) return cx.notify();
    try {
      localStorage.setItem(REPOS_ACTIVE_ONLY_KEY, String(this.reposActiveOnly));
    } catch (error) {
      console.log(`alp: repos switch not remembered: ${error}`);
    }
    cx.notify();
  }

  /**
   * Opens or closes the Milestone card's milestone dropdown ("ms-card"). A press on the button that just closed it (outside the list) leaves it shut.
   * @param {string} key The dropdown.
   * @param {object} cx The context.
   */
  toggleMenu(key, cx) {
    const justClosed = Date.now() - (this.pickerClosedAt ?? 0) < 400;
    this.pickerOpen = this.pickerOpen === key || justClosed ? null : key;
    cx.notify();
  }

  /**
   * Closes a dropdown after a press outside it.
   * @param {string} key The dropdown.
   * @param {object} cx The context.
   */
  closeMenu(key, cx) {
    if (this.pickerOpen !== key) return;
    this.pickerOpen = null;
    this.pickerClosedAt = Date.now();
    cx.notify();
  }

  /**
   * Shows a milestone on a workspace's Milestone widgets (those whose settings pick none), and
   * remembers it for that workspace: null goes back to Next, "" is No milestone (its issues are
   * fetched then).
   * @param {object} ws The workspace.
   * @param {string | null} pick The milestone's title, "" or null.
   * @param {object} cx The context.
   */
  pickMilestone(ws, pick, cx) {
    this.pickerOpen = null;
    if (pick === null) delete this.milestonePick[ws.name];
    else this.milestonePick[ws.name] = pick;
    if (!this.demo) rememberChoices(MILESTONE_PICK_KEY, this.milestonePick);
    cx.notify();
  }

  /**
   * A Milestone widget's remembered pick, for one whose settings pick none: its workspace's, as
   * it applies to the widget's loaded milestones (a picked milestone that has closed goes back
   * to Next, remembered again).
   * @param {object} widget The widget.
   * @param {"*" | object} scope The layout's scope.
   * @returns {string | null} null for Next, "" for No milestone, else a title.
   */
  rememberedPick(widget, scope) {
    const name = widget.source?.workspace ?? this.wsOf(scope)?.name;
    if (!name) return null;
    let pick = this.milestonePick[name] ?? null;
    const list = pick ? this.resultOf(widget, scope)?.data?.list : null;
    if (Array.isArray(list) && !list.some((milestone) => milestone.title === pick)) {
      delete this.milestonePick[name];
      if (!this.demo) rememberChoices(MILESTONE_PICK_KEY, this.milestonePick);
      pick = null;
    }
    return pick;
  }

  /**
   * The source of "No milestone"'s issues for a Milestone widget that shows No milestone by its
   * workspace's remembered pick (its own source fetches the milestones).
   * @param {object} widget The widget.
   * @param {"*" | object} scope The layout's scope.
   * @param {object} config The settings.
   * @returns {object | null} The spec, or null when the widget needs none.
   */
  noMilestoneSpec(widget, scope, config) {
    if (widget?.type !== "milestone" || widget.source?.kind !== "milestone" || widget.source.pick !== undefined) {
      return null;
    }
    const name = widget.source.workspace ?? this.wsOf(scope)?.name;
    if (!name || this.milestonePick[name] !== "") return null;
    const spec = resolveSource(widget, scope, config, this.known());
    if (spec.missing || spec.none) return null;
    return { ...spec, none: true };
  }

  /**
   * "No milestone"'s issues for a Milestone widget showing it by the remembered pick, as widgets.js
   * reads them (`ctx.milestone.noMilestone`).
   * @param {object} widget The widget.
   * @param {"*" | object} scope The layout's scope.
   * @returns {{ parts?: object, error?: string } | null} What is known so far.
   */
  noMilestoneOf(widget, scope) {
    const spec = this.config ? this.noMilestoneSpec(widget, scope, this.config) : null;
    if (!spec) return null;
    const key = sourceKey(spec);
    this.specs.set(key, spec);
    const result = this.results.get(key);
    if (!result) return null;
    return "data" in result ? { parts: result.data } : { error: result.error };
  }

  /**
   * A Milestone widget's dropdown pick. A widget whose settings pick a milestone changes its own
   * source (its layout is written at once, and only it fetched again); the others share their
   * workspace's remembered pick.
   * @param {"*" | object} scope The layout's scope.
   * @param {object} widget The widget.
   * @param {string | null} pick null for Next, "" for No milestone, else a title.
   * @param {object} cx The context.
   * @param {string} [viewId] The Dashboard view whose layout it is; the shown one by default.
   * @returns {void}
   */
  pickWidgetMilestone(scope, widget, pick, cx, viewId = this.dashId()) {
    this.pickerOpen = null;
    if (widget.source?.pick !== undefined) {
      const value = pick === null ? "next" : pick;
      cx.spawn(async (cx) => {
        try {
          const { widget: saved } = await this.updateSavedWidget(
            scope,
            widget.id,
            (each) => withSourceField(each, "pick", value),
            viewId,
          );
          if (saved) await this.refetchWidget(saved, scope, () => cx.notify());
        } catch (error) {
          this.layoutError = String(error?.message ?? error);
        }
        cx.notify();
      });
      cx.notify();
      return;
    }
    const name = widget.source?.workspace ?? this.wsOf(scope)?.name;
    if (name) this.pickMilestone({ name }, pick, cx);
    else cx.notify();
  }

  //#region Views

  /**
   * Shows a view and remembers it for this copy (not in the demo). Leaving a view ends the last
   * delete's Undo strip; a Herds view takes its own Map or Cards as it opens.
   * @param {string} id The view's id.
   * @param {object} cx The context.
   * @returns {void}
   */
  selectView(id, cx) {
    const view = this.viewById(id);
    if (!view) return;
    if (view.id !== this.view()?.id) this.deleted = null;
    this.tab = view.id;
    this.pickerOpen = null;
    this.herdsModeFor = null;
    if (view.layout === "herds") this.watchHerds(cx);
    if (!this.demo) {
      try {
        localStorage.setItem(TAB_KEY, view.id);
      } catch (error) {
        console.log(`alp: tab not remembered: ${error}`);
      }
    }
    cx.notify();
  }

  /**
   * A view's unsaved draft, or none.
   * @param {string} id The view's id.
   * @param {object | null} draft The draft; null drops it (the view as saved again).
   * @returns {void}
   */
  setDraft(id, draft) {
    if (draft) this.viewDrafts.set(id, draft);
    else this.viewDrafts.delete(id);
  }

  /**
   * The views that show the orange unsaved dot: a Board or Table view whose draft differs from
   * what is saved (views.js `isUnsaved`).
   * @returns {Set<string>} Their ids.
   */
  unsavedViews() {
    const ids = new Set();
    for (const view of this.views()) if (isUnsaved(view, this.viewDrafts.get(view.id))) ids.add(view.id);
    return ids;
  }

  /**
   * Changes the views, and their dashboard layouts when the change says, and writes them to the
   * settings file at once through `saveSettings` (the old file kept as settings.json.bak), as
   * the bar's rename, reorder, duplicate and delete do. The change works on the file's own
   * views and layouts, so layouts this version can't read stay as they are. Views that are the
   * three starting ones as Alp ships them leave the file without `views`. In the demo the views
   * change for this copy only, and nothing is written.
   * @param {(views: object[], dashboards: Record<string, object>) => ({ views: object[],
   *   dashboards?: Record<string, object> | null } | null)} change The new views, and the whole
   *   new `dashboards` (left out or null: as they are); null changes nothing.
   * @returns {Promise<object | null>} What `change` gave, or null when it changed nothing.
   * @throws {Error} When the file can't be read, or changed on disk meanwhile.
   */
  async changeViews(change) {
    if (this.demo) {
      const result = change(this.views(), this.config?.dashboards ?? {});
      if (result) this.showViews(result);
      return result;
    }
    const text = await readTextFile(configPath());
    let raw = {};
    try {
      raw = text ? JSON.parse(text) : {};
    } catch (error) {
      throw new Error(`${configPath()} is not valid JSON: ${error}`);
    }
    // Layouts still in 4 columns move into 120ths first, so a change that copies them copies those.
    raw = migrateGrid(raw ?? {}).raw;
    const result = change(normalizeViews(raw?.views), raw?.dashboards ?? {});
    if (!result) return null;
    const next = withViewsAndDashboards(raw ?? {}, viewsToWrite(result.views), result.dashboards ?? null);
    const written = await saveSettings(next, text);
    this.settingsSaved(normalizeConfig(next), written, { layout: true });
    return result;
  }

  /**
   * Shows views, and their layouts when given, in this copy at once, without writing them: the
   * demo's whole change, and New view's before its write lands (the next read of the settings
   * file replaces them).
   * @param {{ views: object[], dashboards?: Record<string, object> | null }} result The views,
   *   and the whole `dashboards` as the file would hold them (null: as they are).
   * @returns {void}
   */
  showViews(result) {
    const config = { ...this.config, views: result.views };
    if (result.dashboards) config.dashboards = normalizeDashboards(result.dashboards);
    this.config = config;
    if (this.demo) {
      this.demoViews = config.views;
      if (result.dashboards) this.demoDashboards = config.dashboards;
    }
    this.knownMemo = null;
  }

  /**
   * Runs `changeViews` from an event: a failed write shows over the view ("Views not saved").
   * @param {object} cx The context.
   * @param {Parameters<AlpView["changeViews"]>[0]} change The change.
   * @param {(result: object | null, cx: object) => void} [then] Called once written, with what
   *   `change` gave (null when it changed nothing).
   * @returns {void}
   */
  runViewChange(cx, change, then) {
    cx.spawn(async (cx) => {
      try {
        const result = await this.changeViews(change);
        this.viewsError = null;
        then?.(result, cx);
      } catch (error) {
        this.viewsError = String(error?.message ?? error);
        console.log(`alp: views not saved: ${this.viewsError}`);
      }
      cx.notify();
    });
  }

  /**
   * Renames a view, from its tab: the name made unique, saved at once.
   * @param {string} id The view.
   * @param {string} name The new name.
   * @param {object} cx The context.
   * @returns {void}
   */
  renameViewTo(id, name, cx) {
    this.runViewChange(cx, (views) => {
      const next = renameView(views, id, name);
      return next === views ? null : { views: next };
    });
  }

  /**
   * Moves a view to another place, from a tab dragged or Move left and right: saved at once.
   * @param {string} id The view.
   * @param {number} toIndex Its place afterwards.
   * @param {object} cx The context.
   * @returns {void}
   */
  moveViewTo(id, toIndex, cx) {
    this.runViewChange(cx, (views) => {
      const next = moveView(views, id, toIndex);
      return next === views ? null : { views: next };
    });
  }

  /**
   * Duplicate view: a copy right after it, "<name> copy", with its dashboard layouts (the
   * Overview's default ones written out for the copy, so it doesn't start empty), saved at once
   * and shown.
   * @param {string} id The view.
   * @param {object} cx The context.
   * @returns {void}
   */
  duplicateViewOf(id, cx) {
    const config = this.config;
    this.runViewChange(
      cx,
      (views, dashboards) => {
        const view = views.find((each) => each.id === id);
        if (!view) return null;
        const filled = view.layout === "dashboard" ? withDefaultLayouts(dashboards, view, config) : dashboards;
        const result = duplicateView(views, id, filled);
        if (!result) return null;
        // The view copied keeps its layouts as they were: only the copy's are written out.
        if (dashboards[id] === undefined) delete result.dashboards[id];
        else result.dashboards[id] = dashboards[id];
        return result;
      },
      (result, cx) => {
        if (result) this.selectView(result.id, cx);
      },
    );
  }

  /**
   * Delete view: goes at once, its layouts too, with "Deleted "<name>" · Undo" over the view
   * until another view is shown. The view next to it shows. The last view can't be deleted.
   * @param {string} id The view.
   * @param {object} cx The context.
   * @returns {void}
   */
  deleteViewOf(id, cx) {
    const shown = this.view()?.id === id;
    this.runViewChange(
      cx,
      (views, dashboards) => deleteView(views, id, dashboards),
      (result, cx) => {
        if (!result) return;
        this.viewDrafts.delete(id);
        this.tables.delete(id);
        if (this.edit?.viewId === id) this.cancelEdit(cx);
        if (shown) {
          const next = result.views[Math.min(result.undo.index, result.views.length - 1)];
          if (next) this.selectView(next.id, cx);
        }
        this.deleted = { name: result.undo.view.name, undo: result.undo };
      },
    );
  }

  /**
   * Undo, from the strip after a delete: the view back at its place, with its layouts, shown.
   * @param {object} cx The context.
   * @returns {void}
   */
  undoDeleteView(cx) {
    const deleted = this.deleted;
    if (!deleted) return;
    this.runViewChange(
      cx,
      (views, dashboards) => undoDelete(views, dashboards, deleted.undo),
      (result, cx) => {
        this.deleted = null;
        const back = result?.views[Math.min(deleted.undo.index, result.views.length - 1)];
        if (back) this.selectView(back.id, cx);
      },
    );
  }

  /**
   * A Board or Table view's Save: writes its draft (the filter and columns, or the rows, columns
   * and sort) into the view, and the dot goes.
   * @param {string} id The view.
   * @param {object} cx The context.
   * @returns {void}
   */
  saveViewDraft(id, cx) {
    const draft = this.viewDrafts.get(id);
    if (!draft) return;
    this.runViewChange(
      cx,
      (views) => {
        const view = views.find((each) => each.id === id);
        if (!view) return null;
        const patch = view.layout === "board" ? { boardView: draft.boardView } : { ...draft };
        const next = updateView(views, id, patch);
        return next === views ? null : { views: next };
      },
      () => {
        if (this.viewDrafts.get(id) === draft) this.viewDrafts.delete(id);
      },
    );
  }

  /**
   * A Board or Table view's Discard: drops its draft, so it shows as saved again.
   * @param {string} id The view.
   * @param {object} cx The context.
   * @returns {void}
   */
  discardViewDraft(id, cx) {
    this.viewDrafts.delete(id);
    cx.notify();
  }

  /**
   * Edit layout, from a Dashboard view's menu: shows the view and turns its edit mode on.
   * @param {string} id The view.
   * @param {object} cx The context.
   * @returns {void}
   */
  editViewLayout(id, cx) {
    if (this.view()?.id !== id) this.selectView(id, cx);
    if (this.edit?.viewId !== id) this.startEdit(cx);
  }

  /**
   * Opens New view, or View settings for a view: the panel, drawn over the view.
   * @param {"new" | "settings"} mode Which.
   * @param {string | null} id The view, for View settings.
   * @param {object} cx The context.
   * @returns {void}
   */
  openViewPanel(mode, id, cx) {
    this.closeViewPanel(cx);
    const view = id ? this.viewById(id) : null;
    if (mode === "settings" && !view) return;
    this.viewPanel = new ViewPanel({
      mode,
      view,
      views: this.views(),
      config: this.config,
      spaces: this.demo ? demoSpaces() : null,
      filters: this.filters(),
    });
    this.viewBar.closeMenus(cx);
    cx.notify();
  }

  /**
   * Closes New view or View settings, letting go of its text fields.
   * @param {object} cx The context.
   * @returns {void}
   */
  closeViewPanel(cx) {
    const panel = this.viewPanel;
    if (!panel) return;
    if (this.viewFilterEditor?.panel === panel) this.dropViewFilterEditor(cx);
    this.viewPanel = null;
    panel.release(cx);
    cx.notify();
  }

  /**
   * Opens the saved-filter editor over the view, the same one a widget's settings open: from a
   * Table view's Filter on a saved filter, or from View settings' Edit filter (`panel`, which its
   * back arrow goes back to). Its Save writes the filter at once, so every widget and view on it
   * follows.
   * @param {string} filterId The filter.
   * @param {string | null} viewId The view it was opened for ("this one" in its Used by).
   * @param {object} cx The context.
   * @param {{ panel?: ViewPanel | null }} [options] View settings, when opened from there.
   * @returns {void}
   */
  openViewFilterEditor(filterId, viewId, cx, { panel = null } = {}) {
    if (!filterById(this.filters(), filterId)) return;
    this.dropViewFilterEditor(cx);
    this.viewFilterEditor = {
      editor: new FilterEditor(filterId, {
        stored: this.filters(),
        config: this.config,
        from: viewId ? { viewId, scope: null, widgetId: null } : null,
      }),
      viewId,
      panel,
    };
    cx.notify();
  }

  /**
   * Closes the saved-filter editor over the view, letting go of its text fields: View settings
   * show again when it was opened from there.
   * @param {object} cx The context.
   * @returns {void}
   */
  dropViewFilterEditor(cx) {
    const open = this.viewFilterEditor;
    if (!open) return;
    this.viewFilterEditor = null;
    open.editor.release(cx);
    cx.notify();
  }

  /**
   * Points a Table view's draft at another saved filter, as a change of its rows: the dot shows
   * until the view is saved.
   * @param {string} viewId The Table view.
   * @param {string} filterId The filter.
   * @returns {void}
   */
  tableDraftOn(viewId, filterId) {
    const saved = this.viewById(viewId);
    if (saved?.layout !== "table") return;
    const now = effectiveTable(saved, this.viewDrafts.get(viewId), this.config);
    this.setDraft(viewId, tableDraft(saved, { ...now, source: { filter: filterId } }, this.config));
  }

  /**
   * The saved-filter editor's callbacks over a view: each writes the filters at once. The view
   * it was opened for follows: Duplicate and edit moves it onto the copy, and Remove's
   * replacement too (View settings' draft, saved with Save; a Table view's draft, with the dot).
   * @returns {object} The editor's `render` props, less `id`, `t` and `frame`.
   */
  viewFilterEditorProps() {
    const open = this.viewFilterEditor;
    const { panel, viewId } = open;
    return {
      back: panel ? "View settings" : undefined,
      onCancel: (cx) => this.dropViewFilterEditor(cx),
      onSave: (stored, _id, cx) => {
        panel?.takeFilters(stored);
        this.saveFilters(stored, cx);
        this.dropViewFilterEditor(cx);
      },
      onDuplicate: (stored, id, cx) => {
        if (panel) {
          panel.takeFilters(stored);
          panel.pickFilter(id);
        } else if (viewId) this.tableDraftOn(viewId, id);
        this.saveFilters(stored, cx);
      },
      onRemove: (result, cx) => {
        const removed = open.editor.id;
        const to = open.editor.replaceWith;
        panel?.takeFilters(result.stored);
        if (to && panel && savedFilterId(panel.draft.source) === removed) panel.pickFilter(to);
        const draft = viewId ? this.viewDrafts.get(viewId) : null;
        if (to && draft && savedFilterId(draft.source) === removed) this.tableDraftOn(viewId, to);
        this.saveFilters(result.stored, cx, { dashboards: result.dashboards, views: result.views });
        this.dropViewFilterEditor(cx);
      },
    };
  }

  /**
   * New view's Create: adds the view at the end (its layouts copied when it starts as a copy of
   * another Dashboard) and shows it at once, its name ready to rename (a Blank Dashboard in edit
   * mode with Add widget open, which wants this press's context for the keyboard), then saves
   * it. Its id is picked first, so what shows and what is written are the same view.
   * @param {object} view The view, without an id.
   * @param {{ copyLayoutsFrom?: string }} options The Dashboard view it copies, if any.
   * @param {object} cx The context.
   * @returns {void}
   */
  createView(view, { copyLayoutsFrom } = {}, cx) {
    const config = this.config;
    const blank = view.layout === "dashboard" && !copyLayoutsFrom;
    const id = newViewId([...this.views(), ...Object.keys(config?.dashboards ?? {})]);
    /**
     * The views with the new one, as shown here and as written to the file.
     * @param {object[]} views The views.
     * @param {Record<string, object>} dashboards The layouts by view id.
     * @returns {{ views: object[], dashboards: Record<string, object> | null, id: string }}
     */
    const change = (views, dashboards) => {
      const from = copyLayoutsFrom ? views.find((each) => each.id === copyLayoutsFrom) : null;
      // A new Dashboard starts on 12 columns; a copy of one takes its count.
      const grid = view.layout === "dashboard" ? { gridColumns: from ? columnsOf(from.gridColumns) : NEW_COLUMNS } : {};
      const next = addView(views, { ...view, ...grid, id });
      const added = next[next.length - 1];
      return { views: next, dashboards: from ? copyLayouts(dashboards, from, added.id, config) : null, id: added.id };
    };
    const shown = change(this.views(), config?.dashboards ?? {});
    this.showViews(shown);
    this.closeViewPanel(cx);
    this.selectView(shown.id, cx);
    if (blank) this.startEdit(cx, { add: true });
    this.viewBar.startRename(shown.id, cx);
    if (!this.demo) this.runViewChange(cx, change);
  }

  /**
   * View settings' Save: the view becomes what the panel holds (a field it cleared goes), saved
   * at once. Its draft goes too: the panel saved its filter or rows.
   * @param {object} view The view, its id kept.
   * @param {object} cx The context.
   * @returns {void}
   */
  saveViewSettings(view, cx) {
    this.runViewChange(
      cx,
      (views) => {
        const old = views.find((each) => each.id === view.id);
        if (!old) return null;
        const next = updateView(views, view.id, replacing(old, view));
        return next === views ? null : { views: next };
      },
      (_result, cx) => {
        this.viewDrafts.delete(view.id);
        if (this.view()?.id === view.id) this.herdsModeFor = null;
        this.closeViewPanel(cx);
      },
    );
  }

  /**
   * The panel's Filter…: the filter dialog on what the panel edits. A Board view's filter opens
   * the Board's dialog (its types, columns and people) on the workspace it names, or the shown
   * one; a table's rows open a search's or a board filter's dialog. Its Save hands the filter to
   * the panel (`takeFilter`); nothing is written. A table on a saved filter opens the filter
   * editor instead (View settings' Edit filter), which writes the filter.
   * @param {ViewPanel} panel The panel.
   * @param {{ kind: "board" | "search", workspace?: string, query: string, statuses?: string[] } | null} start
   *   What the dialog starts on (view-bar-model.js `filterStart`).
   * @param {object} cx The context.
   * @returns {void}
   */
  openPanelFilter(panel, start, cx) {
    const saved = panel.draft.layout === "table" ? savedFilterId(panel.draft.source) : null;
    if (saved) {
      this.openViewFilterEditor(saved, panel.view?.id ?? null, cx, { panel });
      return;
    }
    if (!this.config || !start) return;
    if (panel.draft.layout === "board") {
      const named = { id: "panel", workspace: start.workspace };
      const { base } = boardFor(named, this.config, this.workspaceName);
      if (!base) return;
      const ws = withBoardFilter(base, { query: start.query, statuses: start.statuses });
      this.boardState.openFilter(
        ws,
        { query: start.query, statuses: start.statuses ?? [] },
        {
          save: async (filter) => {
            panel.takeFilter(filter);
          },
          current: () => ws,
        },
      );
      return;
    }
    const source =
      start.kind === "board"
        ? { kind: "board", workspace: start.workspace, filter: start.query }
        : { kind: "search", query: start.query };
    this.openSourceFilter(source, String(panel.draft.name ?? "").trim() || "New view", async (query) =>
      panel.takeFilter({ query }),
    );
  }

  /**
   * The filter dialog on a table's rows: a search's chips, or a board filter's milestone and
   * people chips, with how many it finds now. Save hands the filter to `save`.
   * @param {{ kind: "search", query: string } | { kind: "board", workspace?: string, filter: string }} source
   *   The rows' source.
   * @param {string} title The dialog's title after "Filter:".
   * @param {(query: string) => Promise<void>} save Takes the filter saved.
   * @returns {void}
   */
  openSourceFilter(source, title, save) {
    const board = source.kind === "board";
    const scope = board ? (this.scopeNamed(source.workspace) ?? ALL_SCOPE) : ALL_SCOPE;
    // A pseudo-widget the widgets' dialog reads: a count for a search, a board's items.
    const widget = { id: "table", type: board ? "issueList" : "count", name: title, source };
    const target = filterField(widget, this.filters());
    if (!target) return;
    openFilterDialog({
      start: { query: target.value },
      fallback: { query: target.value },
      spec: (draft) => this.widgetFilterSpec(scope, widget, target, draft),
      count: (draft) => this.widgetFilterCount(scope, widget, target, draft.query.trim()),
      save: async (draft) => {
        await save(draft.query.trim());
        this.filterDone();
      },
    });
  }

  /**
   * A Table view's Filter. On a saved filter, the filter editor opens over the view: an edit
   * changes the filter, for every widget and view on it. On a search or board filter of its own,
   * the dialog opens on its rows as the draft has them; Save changes the draft's rows (the dot
   * shows until the view is saved), and they fetch as they show.
   * @param {object} view The Table view.
   * @param {object} cx The context.
   * @returns {void}
   */
  openTableFilter(view, cx) {
    const { source } = effectiveTable(view, this.viewDrafts.get(view.id), this.config);
    if (!source) return;
    const saved = savedFilterId(source);
    if (saved) {
      this.openViewFilterEditor(saved, view.id, cx);
      return;
    }
    this.openSourceFilter(source, view.name, async (query) => {
      const saved = this.viewById(view.id) ?? view;
      const now = effectiveTable(saved, this.viewDrafts.get(view.id), this.config);
      const rows = now.source.kind === "board" ? { ...now.source, filter: query } : { ...now.source, query };
      this.setDraft(view.id, tableDraft(saved, { ...now, source: rows }, this.config));
    });
  }

  /**
   * The view bar, in the header where the tabs were: a tab per view, its menu, New view and
   * "▾ N more" (view-bar.js).
   * @param {object} t The theme.
   * @param {boolean} narrow Whether New view shrinks to its +.
   * @param {number} room About how wide the bar is, until it has measured itself.
   * @returns {object} The bar.
   */
  viewBarFor(t, narrow, room) {
    return this.viewBar.render({
      id: `vb-${this.copyId}`,
      t,
      views: this.views(),
      activeId: this.view()?.id ?? null,
      unsaved: this.unsavedViews(),
      narrow,
      width: room,
      onSelect: (id, cx) => this.selectView(id, cx),
      onRename: (id, name, cx) => this.renameViewTo(id, name, cx),
      onMove: (id, toIndex, cx) => this.moveViewTo(id, toIndex, cx),
      onDuplicate: (id, cx) => this.duplicateViewOf(id, cx),
      onDelete: (id, cx) => this.deleteViewOf(id, cx),
      onEditLayout: (id, cx) => this.editViewLayout(id, cx),
      onViewSettings: (id, cx) => this.openViewPanel("settings", id, cx),
      onSave: (id, cx) => this.saveViewDraft(id, cx),
      onDiscard: (id, cx) => this.discardViewDraft(id, cx),
      onNewView: (cx) => this.openViewPanel("new", null, cx),
    });
  }

  /**
   * The strip after a delete: "Deleted "<name>" · Undo", until another view shows.
   * @param {object} t The theme.
   * @returns {object | null} The strip, or null after no delete.
   */
  deletedStrip(t) {
    const deleted = this.deleted;
    if (!deleted) return null;
    return h_flex()
      .id("view-deleted")
      .w_full()
      .h(34)
      .px(12)
      .gap(8)
      .items_center()
      .rounded(8)
      .border_1()
      .border_color(t.border)
      .bg(t.background)
      .text_size(TYPE.body)
      .child(div().min_w(0).truncate().text_color(t.foreground).child(`Deleted "${deleted.name}"`))
      .child(div().text_color(t.dim).child("·"))
      .child(
        Button("view-undo", {
          label: "Undo",
          variant: "text",
          size: "sm",
          color: t.accent,
          tooltip: "Put the view back where it was",
          onPress: (cx) => this.undoDeleteView(cx),
        }),
      )
      .child(div().flex_1())
      .child(
        Button("view-deleted-close", {
          variant: "icon",
          size: "sm",
          icon: ICONS.close,
          tooltip: "Hide this",
          onPress: (cx) => {
            this.deleted = null;
            cx.notify();
          },
        }),
      );
  }

  /**
   * New view or View settings, drawn over the view under the header, centred, in a scroll area
   * of its own; a press beside it does nothing (Cancel, × or Esc close it). The saved-filter
   * editor over a view (`viewFilterEditor`) takes its place while open.
   * @param {object} t The theme.
   * @returns {object | null} The overlay, or null when neither is open.
   */
  panelOverlay(t) {
    const panel = this.viewPanel;
    const filterEditor = this.viewFilterEditor;
    if (!panel && !filterEditor) return null;
    const top = 18 + (this.headerHeight || 40) + 8;
    return div()
      .id("view-panel-overlay")
      .absolute()
      .top(top)
      .left(0)
      .right(0)
      .bottom(0)
      .bg(`${t.canvas}e6`)
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .on_scroll_wheel((_event, cx) => cx.stop_propagation())
      .child(
        v_flex()
          .id(`view-panel-scroll-${this.copyId}`)
          .size_full()
          .overflow_y_scrollbar()
          .px(18)
          .pt(8)
          .pb(24)
          .items_center()
          .when(Boolean(filterEditor), (el) =>
            el.child(
              filterEditor.editor.render({
                id: `view-filter-editor-${this.copyId}`,
                t,
                frame: "card",
                ...this.viewFilterEditorProps(),
              }),
            ),
          )
          .when(!filterEditor, (el) =>
            el.child(
              panel.render({
                id: `vp-${this.copyId}`,
                t,
                onCreate: (view, options, cx) => this.createView(view, options, cx),
                onSave: (view, cx) => this.saveViewSettings(view, cx),
                onCancel: (cx) => this.closeViewPanel(cx),
                onOpenFilter: (start, cx) => this.openPanelFilter(panel, start, cx),
                onSaveFilters: (stored, cx) => this.saveFilters(stored, cx),
                onEditFilter: (filterId, cx) =>
                  this.openViewFilterEditor(filterId, panel.view?.id ?? null, cx, { panel }),
              }),
            ),
          ),
      );
  }

  //#endregion

  /**
   * The shown view's "Updated 3h ago · Refresh", for its own row: the Dashboard's beside Edit,
   * the Board's, the Table's and Herds' toolbars. On a Herds view it reads the sessions again;
   * elsewhere it fetches the shown view again, and only it.
   * @param {object} t The theme.
   * @returns {object} The button.
   */
  refreshButton(t) {
    const layout = this.view()?.layout;
    const herds = layout === "herds";
    const fetchedAt = herds ? this.herds?.loadedAt : this.viewFetchedAt();
    const busy = herds ? this.herdsLoading : this.loading;
    return this.updated(
      t,
      fetchedAt,
      busy,
      (cx) => (herds ? this.reloadHerds(cx) : this.refresh(cx)),
      unzoomed(this.width) - 36 >= ROW_WHEN,
      herds ? "Read the sessions again" : "Fetch this view again",
    );
  }

  /**
   * "Updated 3h ago · Refresh" as one button: orange once the data is older than the layout's
   * "Alp refresh" (15 minutes when it is off or unset).
   * @param {object} t The theme.
   * @param {number | null | undefined} fetchedAt When the shown view's data was read.
   * @param {boolean} busy Whether a read runs now.
   * @param {(cx: object) => void} onRefresh Reads again.
   * @param {boolean} [showWhen] Whether "Updated 3h ago ·" shows; without (a narrow tab), it is
   *   the tooltip.
   * @param {string} [scope] The tooltip's words on what Refresh fetches.
   * @returns {object} The button.
   */
  updated(t, fetchedAt, busy, onRefresh, showWhen = true, scope = "Fetch again") {
    const age = fetchedAt ? Date.now() - fetchedAt : null;
    const limit = refreshAfter() ?? REFRESH_AFTER_MINUTES * 60000;
    const stale = age != null && age > limit;
    const when = age == null ? null : age < 60000 ? "Updated just now" : `Updated ${ago(age)} ago`;
    const what = `${showWhen || !when ? "" : `${when}. `}`;
    const tooltip = busy
      ? undefined
      : stale
        ? `${what}Over ${minutes(limit)} old: Refresh fetches it again`
        : `${what}${scope}`;
    return Button("refresh", {
      variant: "text",
      size: "sm",
      tooltip,
      onPress: (cx) => {
        if (!busy) onRefresh(cx);
      },
      children: [
        when && !busy && showWhen
          ? div()
              .text_color(stale ? warningColor(t) : t.dim)
              .child(`${when} ·`)
          : null,
        div()
          .font_medium()
          // Without "Updated 3h ago", Refresh itself turns orange when the data is old.
          .text_color(stale && !busy && !showWhen ? warningColor(t) : t.accent)
          .child(busy ? "Refreshing…" : "Refresh"),
      ],
    }).gap(4);
  }

  /**
   * The Settings button: the gear alone, its tooltip "Alp settings" ("Alp settings · 2 unsaved",
   * and the gear orange, while Settings holds edits not saved yet).
   * @param {object} t The theme.
   * @returns {object} The button.
   */
  settingsButton(t) {
    const changes = this.settings.changeCount();
    return Button("open-settings", {
      variant: "icon",
      size: "sm",
      icon: ICONS.settings,
      iconColor: changes ? warningColor(t) : t.muted,
      tooltip: changes ? `Alp settings · ${changes} unsaved` : "Alp settings",
      onPress: (cx) => this.openSettings({}, cx),
    });
  }

  /**
   * Whether this copy is the Alp layout's, in place of the terminals: its block drags the window
   * (`window_drag`, with `props.windowDrag`), since the tab bar that did goes away while it shows.
   * A press reaches the block only from the header's blank parts (`dragArea`); every other press
   * stops at the root, and the header's controls keep theirs (`keepPress`).
   * @returns {boolean}
   */
  windowDrag() {
    return Boolean(props()?.windowDrag) && !props()?.overlay && this.tab !== SETTINGS_TAB;
  }

  /**
   * A part of the header whose blank room drags the window, in the Alp layout's copy: its press
   * is marked so the root lets it through to the block.
   * @param {object} el The element.
   * @returns {object} The element.
   */
  dragArea(el) {
    return this.windowDrag()
      ? el.on_mouse_down("left", () => {
          this.dragPress = true;
        })
      : el;
  }

  /**
   * A part of the header with controls, in the Alp layout's copy: its presses don't drag the window.
   * @param {object} el The element.
   * @returns {object} The element.
   */
  keepPress(el) {
    return this.windowDrag() ? el.on_mouse_down("left", (_event, cx) => cx.stop_propagation()) : el;
  }

  /**
   * "Go Back", plain words left of the gear while Alp shows in place of the terminals: a text
   * button (no fill, no frame, no icon). The terminals show again, on the terminal
   * you came from (Herdr's focus stayed on it), as the sidebar's Alp entry does when clicked
   * again; the tooltip names it. Only in the Alp layout's copy while it shows; an Alp tab in a
   * space has none.
   * @returns {object | null} The button, or null for none.
   */
  backButton() {
    if (!this.windowDrag() || !pinnedShown(layout())) return null;
    return Button("back-terminal", {
      label: "Go Back",
      variant: "text",
      size: "sm",
      tooltip: backTooltip(focused(), panes(), spaces()),
      keepPress: true,
      onPress: () => goBack(run),
    });
  }

  /**
   * The window's minimize, maximize and close, at the header's end in the Alp layout's copy where
   * the system draws none (Linux, Windows): the tab bar that has them goes away while Alp shows.
   * The same drawings as the tab bar's.
   * @param {object} t The theme.
   * @returns {object | null} The buttons, or null for none.
   */
  windowButtons(t) {
    const w = window();
    if (!this.windowDrag() || !w?.buttons) return null;
    const windows = w.platform === "windows";
    /**
     * One of the three, a small icon button.
     * @param {string} id Its id.
     * @param {string} tooltip What it does.
     * @param {string | null} icon Its drawing, or null for `glyph`.
     * @param {string} glyph The words drawn without an icon.
     * @param {string} command The window command it runs.
     * @returns {object}
     */
    const button = (id, tooltip, icon, glyph, command) =>
      Button(id, {
        variant: "icon",
        size: "sm",
        icon: icon ?? undefined,
        mark: icon ? undefined : div().text_size(TYPE.body).child(glyph),
        tooltip,
        keepPress: true,
        onPress: () => run(command),
      });
    return h_flex()
      .flex_none()
      .items_center()
      .gap(2)
      .child(button("window-minimize", "Minimize", windows ? "mods/alp/win-min.svg" : null, "−", "window.minimize"))
      .child(
        button(
          "window-maximize",
          w.maximized ? "Restore" : "Maximize",
          windows ? `mods/alp/${w.maximized ? "win-restore" : "win-max"}.svg` : null,
          "□",
          "window.maximize",
        ),
      )
      .child(
        button("window-close", "Close", windows ? "mods/alp/win-close.svg" : "mods/pane/close.svg", "", "window.close"),
      );
  }

  /**
   * The header. In a view: the llama and "Alp", the view bar (a tab per view, New view, and "▾ N
   * more" for those that don't fit), then in the Alp layout's copy "Go Back" (`backButton`), the
   * Settings gear and, where the system draws none, the window's buttons (`windowButtons`); a
   * narrow tab shrinks New view to its +. In the Alp layout's copy its blank room drags the
   * window. "Updated · Refresh" is the view's own (`refreshButton`). With Settings in place: "Back to
   * <view>" and "Alp settings". The settings copy shows its title alone.
   * @param {object} t The theme.
   * @returns {object} The header row.
   */
  header(t) {
    /**
     * The page's title, 18 px semibold.
     * @param {string} text The title.
     * @returns {object}
     */
    const title = (text) => div().text_size(TYPE.title).font_semibold().text_color(t.foreground).child(text);
    if (this.tab === SETTINGS_TAB) {
      return h_flex()
        .items_center()
        .gap(10)
        .child(svg(ICONS.settings).size(16).text_color(t.muted))
        .child(title("Alp settings"));
    }
    if (this.inSettings) {
      return h_flex()
        .items_center()
        .gap(12)
        .pb(10)
        .border_b_1()
        .border_color(t.border)
        .child(
          this.keepPress(
            Button("settings-back", {
              children: [div().text_color(t.muted).child("←"), `Back to ${this.view()?.name ?? "Overview"}`],
              onPress: (cx) => this.closeSettings(cx),
            }).text_size(TYPE.cardTitle),
          ),
        )
        .child(title("Alp settings"))
        .child(div().flex_1())
        .children([this.backButton(), this.windowButtons(t)].filter(Boolean));
    }
    // A narrow tab drops New view's label before it cuts off a button. Views that don't fit go
    // into the bar's "▾ N more".
    const room = unzoomed(this.width) - 36;
    const fit = { when: room >= HEADER_FULL };
    const back = this.backButton();
    const buttons = this.windowButtons(t);
    const right = 34 + (back ? 80 : 0) + (buttons ? 84 : 0);
    return (
      h_flex()
        .items_center()
        .gap(18)
        .border_b_1()
        .border_color(t.border)
        .child(
          h_flex().flex_none().items_center().gap(9).child(image(ICONS.llama).size(30).flex_none()).child(title("Alp")),
        )
        // The llama takes 39 px more than the title did.
        .child(this.keepPress(this.viewBarFor(t, !fit.when, Math.max(120, room - 99 - right))))
        .child(
          this.keepPress(
            h_flex()
              .flex_none()
              .items_center()
              .gap(8)
              .when(Boolean(back), (el) => el.child(back))
              .child(this.settingsButton(t))
              .when(Boolean(buttons), (el) => el.child(buttons)),
          ),
        )
    );
  }

  /**
   * The workspace picker: "Workspace: Herdr core ▾", a dropdown whose rows say what each
   * workspace covers. The Overview's lists All repos first, then every workspace,
   * and hides with no workspaces. The Board's lists the workspaces with a board and hides with one.
   * @param {object} t The theme.
   * @param {{ boards?: object[], shown?: string }} [board] The Board tab's workspaces and the shown one.
   * @returns {object | null}
   */
  workspaceSwitch(t, board) {
    const workspaces = board?.boards ?? this.config?.workspaces ?? [];
    if (board ? workspaces.length < 2 : !workspaces.length) return null;
    const key = board ? "board" : "overview";
    const shownName = board?.shown ?? this.shownWorkspace()?.name ?? ALL_REPOS;
    const shown = workspaces.find((ws) => ws.name === shownName) ?? null;
    const options = board ? [] : [{ value: ALL_REPOS, label: "All repos", note: scopeLine(null) }];
    for (const ws of workspaces) options.push({ value: ws.name, label: ws.name, note: scopeLine(ws) });
    return Dropdown(`ws-pick-${key}`, {
      prefix: "Workspace",
      options,
      value: shownName,
      label: shown?.name ?? "All repos",
      open: this.pickerOpen === key,
      onOpenChange: (open) => {
        this.pickerOpen = open ? key : null;
      },
      onPick: (name, cx) => this.selectWorkspace(name, cx),
    });
  }

  /**
   * A dim line that ends in "Open Settings →", the gear on its left; a click opens Settings on a workspace.
   * @param {object} t The theme.
   * @param {string} id The element id.
   * @param {string} text The line.
   * @param {string | null} workspace The workspace Settings opens on.
   * @returns {object} The line.
   */
  settingsLine(t, id, text, workspace) {
    return h_flex()
      .id(id)
      .flex_wrap()
      .gap(6)
      .items_center()
      .cursor_pointer()
      .on_click((_event, cx) => this.openSettings({ workspace }, cx))
      .child(div().text_size(TYPE.body).text_color(t.dim).child(text))
      .child(
        Button(`${id}-open`, {
          label: "Open Settings →",
          variant: "text",
          size: "sm",
          icon: ICONS.settings,
          color: t.accent,
          onPress: (cx) => this.openSettings({ workspace }, cx),
        }),
      );
  }

  /**
   * Opens Settings on a new workspace's page, with one of its dropdowns open when `picker` names
   * one. Like "+ Add workspace" there, it is an unsaved change until Save.
   * @param {{ picker?: string }} options The dropdown to open, such as "ws-repo".
   * @param {object} cx The context.
   * @returns {void}
   */
  addWorkspace({ picker } = {}, cx) {
    this.openSettings({}, cx);
    if (this.inSettings || this.tab === SETTINGS_TAB) this.settings.addWorkspace(cx, { picker });
  }

  /**
   * The first run's card on All repos, while there is no workspace: what All repos is, "Add a
   * workspace" and "Not now", which hides it for good on this computer (for this copy, in the demo).
   * @param {object} t The theme.
   * @returns {object | null} The card, or null once dismissed or with a workspace.
   */
  firstRunCard(t) {
    if (this.addWorkspaceDismissed || (this.config?.workspaces.length ?? 0) > 0) return null;
    const dismiss = (cx) => {
      this.addWorkspaceDismissed = true;
      if (!this.demo) {
        try {
          localStorage.setItem(ADD_WORKSPACE_DISMISSED_KEY, "true");
        } catch (error) {
          console.log(`alp: "Not now" not remembered: ${error}`);
        }
      }
      cx.notify();
    };
    return h_flex()
      .id("first-run")
      .w_full()
      .p(14)
      .gap(14)
      .items_center()
      .rounded(10)
      .border_1()
      .border_color(t.accent)
      .bg(t.selected)
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(3)
          .child(
            div()
              .text_size(TYPE.subheading)
              .font_semibold()
              .text_color(t.foreground)
              .child("This is every repo you can reach."),
          )
          .child(
            div()
              .text_size(TYPE.body)
              .text_color(t.muted)
              .child("Add a workspace to see one team's board, bugs and milestones."),
          ),
      )
      .child(
        Button("first-run-add", {
          label: "Add a workspace",
          variant: "primary",
          icon: ICONS.settings,
          onPress: (cx) => this.addWorkspace({ picker: "ws-repo" }, cx),
        }),
      )
      .child(
        Button("first-run-dismiss", {
          label: "Not now",
          variant: "text",
          size: "sm",
          tooltip: "Hide this; Settings adds a workspace any time",
          onPress: dismiss,
        }),
      );
  }

  /**
   * Opens Settings at the board picker of a workspace without a board: the one the Overview shows
   * when it has none, else the first one; with no workspace yet, on a new one.
   * @param {object} cx The context.
   * @returns {void}
   */
  addBoard(cx) {
    const workspaces = this.config?.workspaces ?? [];
    const shown = this.shownWorkspace();
    const target = shown && !shown.board ? shown : (workspaces.find((ws) => !ws.board) ?? workspaces[0]);
    if (target) this.openSettings({ workspace: target.name, picker: "ws-board" }, cx);
    else this.addWorkspace({ picker: "ws-board" }, cx);
  }

  /**
   * A Board view: its workspace's board (the view's own workspace, else the shown one, else the
   * first with a board), with the view's own filter over the workspace's, and its draft over
   * that. The workspace switch shows unless the view keeps to its own workspace. A Board view
   * with a filter of its own shows Discard and Save beside the filter while its draft differs.
   * It downloads the avatars its cards lack, then draws them. With no board anywhere, an "Add a
   * board" button that opens Settings at a board picker.
   * @param {object} view The Board view.
   * @param {object} cx The render's context.
   * @returns {object} The view's content.
   */
  board(view, cx) {
    const state = this.boardState;
    const target = boardFor(view, this.config, this.workspaceName, this.viewDrafts.get(view.id));
    const ws = target.ws;
    if (!ws) return NoBoard((cx) => this.addBoard(cx));
    const t = theme();
    const switcher = target.pinned ? null : this.workspaceSwitch(t, { boards: target.boards, shown: ws.name });
    this.ensureViewBoard(ws, cx);
    const wsModel = this.boardPart(ws);
    const people = (wsModel?.boardView?.items ?? []).flatMap((item) => item.assignees);
    if (this.avatars.missing(people).length) {
      cx.spawn(async (cx) => {
        await this.avatars.load(people);
        cx.notify();
      });
    }
    const owner = {
      save: (filter) => this.previewBoardFilter(view.id, filter),
      current: () => {
        const now = this.viewById(view.id) ?? view;
        return boardFor(now, this.config, this.workspaceName, this.viewDrafts.get(view.id)).ws;
      },
    };
    const options = state.options(ws, owner);
    if (isUnsaved(view, this.viewDrafts.get(view.id))) {
      options.filter = h_flex().gap(6).items_center().child(options.filter).children(this.draftButtons(t, view.id));
    }
    const loading = this.loading || Boolean(this.viewBoards.get(viewBoardKey(ws))?.loading);
    return v_flex()
      .gap(14)
      .when(Boolean(target.lost), (el) =>
        el.child(Note(`${target.lost} has no board in the settings: this view shows ${ws.name}'s.`, warningColor(t))),
      )
      .when(Boolean(switcher), (el) => el.child(switcher))
      .child(
        Board(ws, wsModel, {
          ...this.launchActions(),
          loading,
          avatarPath: (login) => this.avatars.path(login),
          ...options,
          pinFor: (prefix) => this.pinFor(prefix),
          refresh: this.refreshButton(t),
        }),
      );
  }

  /**
   * Discard and Save for a view's draft, beside a Board view's filter.
   * @param {object} t The theme.
   * @param {string} id The view.
   * @returns {object[]} The two buttons.
   */
  draftButtons(t, id) {
    /**
     * A button's element id, safe for any view id.
     * @param {string} name The button's name ("save", "discard").
     * @returns {string}
     */
    const key = (name) => `view-${name}-${id}`.replace(/[^\w-]/g, "_");
    return [
      Button(key("discard"), {
        label: "Discard",
        variant: "quiet",
        size: "sm",
        tooltip: "Go back to the view's saved filter",
        onPress: (cx) => this.discardViewDraft(id, cx),
      }),
      Button(key("save"), {
        label: "Save",
        variant: "primary",
        size: "sm",
        tooltip: "Save this filter in the view",
        onPress: (cx) => this.saveViewDraft(id, cx),
      }),
    ];
  }

  /**
   * A workspace as the boards' model fetched it (`boardBase`: the starting Board's filter), by name.
   * @param {string} name The workspace's name.
   * @returns {object | null} The workspace, or null when the settings have none with a board.
   */
  modelBoard(name) {
    const ws = this.config?.workspaces.find((each) => each.name === name);
    return ws?.board ? boardBase(ws, this.config) : null;
  }

  /**
   * The board shown for a workspace whose filter is laid over: the model's when it is the
   * filter the model was fetched with (the starting Board's), else the one fetched for that
   * filter (`viewBoards`). BoardState reads it to find the cards it moves.
   * @param {object} ws The workspace, its filter as the board reads it.
   * @returns {object | null | undefined} `loadBoardView()`'s result, or nothing before it loads.
   */
  boardViewOf(ws) {
    const base = this.modelBoard(ws.name);
    if (!base || boardFilter(ws) === boardFilter(base)) return this.model?.workspaces?.[ws.name]?.boardView;
    return this.viewBoards.get(viewBoardKey(ws))?.boardView ?? null;
  }

  /**
   * A workspace's part of the model as the Board draws it, its board fetched with the filter
   * laid over (`boardViewOf`), and that fetch's error in place of the workspace's own.
   * @param {object} ws The workspace, its filter as the board reads it.
   * @returns {object} The part.
   */
  boardPart(ws) {
    const part = this.model?.workspaces?.[ws.name] ?? { errors: {} };
    const base = this.modelBoard(ws.name);
    if (!base || boardFilter(ws) === boardFilter(base)) return part;
    const entry = this.viewBoards.get(viewBoardKey(ws));
    const { boardView: _own, ...errors } = part.errors ?? {};
    return {
      ...part,
      boardView: entry?.boardView ?? null,
      errors: entry?.error && !entry.boardView ? { ...errors, boardView: entry.error } : errors,
    };
  }

  /**
   * Fetches the board for a filter laid over a workspace's (made up in the demo), and keeps it
   * in `viewBoards`, the oldest dropped past VIEW_BOARDS_KEPT. A failed fetch keeps the last
   * board with the error.
   * @param {object} ws The workspace, its filter as the board reads it.
   * @param {{ throwing?: boolean }} [options] `throwing`: a refused filter throws (the filter
   *   dialog's Save shows GitHub's error) and keeps nothing.
   * @returns {Promise<void>}
   * @throws {Error} With GitHub's message, when `throwing`.
   */
  async loadViewBoard(ws, { throwing = false } = {}) {
    const key = viewBoardKey(ws);
    const before = this.viewBoards.get(key) ?? {};
    this.viewBoards.set(key, { ...before, loading: true });
    try {
      const boardView = this.demo ? demoBoardView(ws) : await loadBoardView(ws);
      this.viewBoards.delete(key);
      this.viewBoards.set(key, { boardView, error: null, fetchedAt: Date.now(), loading: false, stale: false });
      while (this.viewBoards.size > VIEW_BOARDS_KEPT) this.viewBoards.delete(this.viewBoards.keys().next().value);
    } catch (error) {
      if (throwing) {
        if (before.boardView || before.error) this.viewBoards.set(key, { ...before, loading: false });
        else this.viewBoards.delete(key);
        throw error;
      }
      this.viewBoards.set(key, {
        ...before,
        error: String(error?.message ?? error),
        fetchedAt: Date.now(),
        loading: false,
        stale: false,
      });
    }
  }

  /**
   * Fetches the shown Board view's board when its filter isn't the one the model was fetched
   * with and it has none yet, or only one from before a Refresh. Called from `render`; the fetch
   * starts after it.
   * @param {object} ws The workspace, its filter as the board reads it.
   * @param {object} cx The render's context.
   * @returns {void}
   */
  ensureViewBoard(ws, cx) {
    const base = this.modelBoard(ws.name);
    if (!base || boardFilter(ws) === boardFilter(base)) return;
    const entry = this.viewBoards.get(viewBoardKey(ws));
    if (entry?.loading || (entry && !entry.stale)) return;
    this.viewBoards.set(viewBoardKey(ws), { ...entry, loading: true });
    // Kept on the view: a dropped task would not fire.
    this.viewBoardTask = cx.timer.after(0, (cx) => {
      cx.spawn(async (cx) => {
        await this.loadViewBoard(ws);
        cx.notify();
      });
    });
  }

  /**
   * Refresh's first part on a Board view: its board, when its filter isn't the model's.
   * @param {object} config The settings.
   * @returns {Promise<void>}
   */
  async loadShownViewBoard(config) {
    const view = this.view();
    if (view?.layout !== "board") return;
    const { ws, base } = boardFor(view, config, this.workspaceName, this.viewDrafts.get(view.id));
    if (ws && base && boardFilter(ws) !== boardFilter(base)) await this.loadViewBoard(ws);
  }

  /**
   * The filter dialog's Save on a Board view: the filter becomes the view's draft (the dot shows until Save), and its board is fetched with it first, so a filter
   * GitHub refuses stays in the dialog with GitHub's error. Nothing is written.
   * @param {string} id The view.
   * @param {{ query: string, statuses: string[] }} filter What the dialog saved.
   * @returns {Promise<void>}
   * @throws {Error} With GitHub's message when it refuses the filter.
   */
  async previewBoardFilter(id, filter) {
    const view = this.viewById(id);
    if (!view || !this.config) return;
    const { base } = boardFor(view, this.config, this.workspaceName);
    if (!base) return;
    const draft = boardDraft(view, base, filter);
    const { ws } = boardFor(view, this.config, this.workspaceName, draft);
    if (ws && boardFilter(ws) !== boardFilter(base)) await this.loadViewBoard(ws, { throwing: true });
    this.setDraft(id, draft);
  }

  /**
   * A Table view: its rows (as its draft has them) fetched through the widgets' loader, in a
   * plain table with its own toolbar, Columns, header sort, and Save and Discard while the draft
   * differs (table-view.js).
   * @param {object} view The Table view.
   * @param {object} config The settings.
   * @param {boolean} wide Whether the tab is wide.
   * @param {object} cx The render's context.
   * @returns {object} The view's content.
   */
  table(view, config, wide, cx) {
    const draft = this.viewDrafts.get(view.id) ?? null;
    const spec = this.tableSpec(view, draft, config);
    const missing = spec.missing ? spec : null;
    const key = missing ? null : sourceKey(spec);
    if (key) this.ensureFetched(new Map([[key, spec]]), cx);
    let table = this.tables.get(view.id);
    if (!table) {
      table = new TableView();
      this.tables.set(view.id, table);
    }
    return table.render({
      id: `table-${this.copyId}-${view.id}`.replace(/[^\w-]/g, "_"),
      t: theme(),
      view,
      draft,
      result: key ? this.results.get(key) : null,
      missing,
      unsaved: isUnsaved(view, draft),
      config,
      wide,
      width: unzoomed(this.width) - 36,
      refresh: this.refreshButton(theme()),
      ctx: { ...this.widgetContext(ALL_SCOPE), now: Date.now() },
      onDraft: (next, cx) => {
        this.setDraft(view.id, tableDraft(this.viewById(view.id) ?? view, next, this.config));
        cx.notify();
      },
      onSave: (cx) => this.saveViewDraft(view.id, cx),
      onDiscard: (cx) => this.discardViewDraft(view.id, cx),
      onOpenFilter: (cx) => this.openTableFilter(view, cx),
    });
  }

  /**
   * Turns the shown Dashboard view's shown layout's edit mode on: a draft of it to change, the
   * keyboard on its first widget. Given a widget, its settings open too (a widget missing its
   * source or workspace); with `add`, Add widget opens (a Blank view just made).
   * @param {object} cx The context.
   * @param {{ settingsFor?: string, add?: boolean }} [options] The widget whose settings open,
   *   and whether Add widget opens.
   * @returns {void}
   */
  startEdit(cx, { settingsFor, add = false } = {}) {
    const view = this.view();
    if (!this.config || view?.layout !== "dashboard") return;
    const scope = this.dashScope(view);
    const draft = layoutFor(this.config, view.id, scope).map((widget) => ({ ...widget }));
    this.edit = {
      viewId: view.id,
      key: scopeKey(scope),
      scope,
      draft,
      start: JSON.stringify(draft),
      // The view's column count, picked in the edit bar and saved on Done.
      columns: columnsOf(view.gridColumns),
      startColumns: columnsOf(view.gridColumns),
      prev: null,
      newId: null,
      undo: null,
      add: add ? { query: "" } : null,
      settings: null,
      filterEditor: null,
      addedType: null,
      renaming: null,
      saving: false,
      error: null,
    };
    this.pickerOpen = null;
    this.dashView.focus(cx);
    if (settingsFor) this.openWidgetSettings(settingsFor, cx);
    cx.notify();
  }

  /**
   * Takes the view's draft after a move, resize or removal. The new widget's ring and the undo
   * note last until the next change.
   * @param {object[]} next The new draft.
   * @param {object} cx The context.
   * @returns {void}
   */
  editChanged(next, cx) {
    if (!this.edit) return;
    this.edit.prev = this.edit.draft;
    this.edit.draft = next;
    this.edit.newId = null;
    this.edit.undo = null;
    cx.notify();
  }

  /**
   * After × or ⌫ took a widget off the draft: "Removed <name> · Undo", and its settings close.
   * @param {string} id The widget.
   * @param {object} cx The context.
   * @returns {void}
   */
  widgetRemoved(id, cx) {
    const edit = this.edit;
    if (!edit) return;
    const removed = edit.prev?.find((widget) => widget.id === id);
    if (removed) edit.undo = { note: `Removed ${widgetName(removed, allFilters(this.filters()))}`, layout: edit.prev };
    if (edit.settings?.id === id) this.dropWidgetSettings(cx);
    if (edit.renaming === id) edit.renaming = null;
    cx.notify();
  }

  /**
   * After Tidy up packed the draft: "Tidied up · Undo" puts the gaps back.
   * @param {object} cx The context.
   * @returns {void}
   */
  layoutTidied(cx) {
    const edit = this.edit;
    if (!edit?.prev) return;
    edit.undo = { note: "Tidied up", layout: edit.prev };
    cx.notify();
  }

  /**
   * Adds a widget to the draft from Add widget, in the first free spot its size fits (else under
   * everything; a gap the others leave counts), with the purple ring and "Added <name> · Undo", and scrolls it into view (it may
   * land under everything, below the fold). Its source fetches as it shows. Its settings open at
   * Filter for a type that takes one, or at Workspace for one that needs a workspace picked (on
   * All repos), with a back arrow to Add widget (widget-edit.js `addedFocus`).
   * @param {object} widget The widget, not placed yet and without an id.
   * @param {object} cx The context.
   * @returns {void}
   */
  addWidget(widget, cx) {
    const edit = this.edit;
    if (!edit) return;
    const id = newWidgetId(edit.draft);
    const before = edit.draft;
    // Placed in whole cells of the dashboard's columns, then stored in 120ths of the row.
    const columns = edit.columns;
    const cells = toCells(before, columns);
    const w = Math.min(columns, Math.max(1, Math.round((widget.w * columns) / UNITS)));
    const placed = place(cells, { ...widget, id, w }, columns, { free: true });
    edit.draft = fromCells(placed, cells, before, columns);
    edit.prev = before;
    edit.newId = id;
    edit.undo = { note: `Added ${widgetName(widget, allFilters(this.filters()))}`, layout: before };
    this.reveal = { id, phase: "measure" };
    edit.addedType = widget.type;
    const added = edit.draft.find((each) => each.id === id);
    const focus = added ? addedFocus(added, edit.scope, this.config) : null;
    if (focus) this.openWidgetSettings(id, cx, { focus });
    cx.notify();
  }

  /**
   * Undoes the last add, removal or Tidy up.
   * @param {object} cx The context.
   * @returns {void}
   */
  undoEdit(cx) {
    const edit = this.edit;
    if (!edit?.undo) return;
    edit.draft = edit.undo.layout;
    edit.undo = null;
    edit.newId = null;
    if (edit.settings && !edit.draft.some((widget) => widget.id === edit.settings.id)) this.dropWidgetSettings(cx);
    cx.notify();
  }

  /**
   * Cancel: drops every change since Edit.
   * @param {object} cx The context.
   * @returns {void}
   */
  cancelEdit(cx) {
    this.dropWidgetSettings(cx);
    this.edit = null;
    cx.notify();
  }

  /**
   * Done: writes the draft to settings.json once, then leaves edit mode. Unchanged, nothing is
   * written. It fetches nothing: every widget on the draft has fetched already. A failed write
   * keeps edit mode, with the error over the bar.
   * @param {object[]} layout The draft, from the view.
   * @param {object} cx The context.
   * @returns {void}
   */
  finishEdit(layout, cx) {
    const edit = this.edit;
    if (!edit || edit.saving) return;
    const columnsChanged = edit.columns !== edit.startColumns;
    if (JSON.stringify(layout) === edit.start && !columnsChanged) {
      this.dropWidgetSettings(cx);
      this.edit = null;
      cx.notify();
      return;
    }
    this.dropWidgetSettings(cx);
    edit.saving = true;
    edit.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (JSON.stringify(layout) !== edit.start) await this.writeLayout(edit.key, layout, edit.viewId);
        // The column count is the view's: every scope of it draws with it.
        if (columnsChanged) {
          await this.changeViews((views) => {
            const next = updateView(views, edit.viewId, { gridColumns: edit.columns });
            return next === views ? null : { views: next };
          });
        }
        if (this.edit === edit) this.edit = null;
      } catch (error) {
        edit.error = String(error?.message ?? error);
      }
      edit.saving = false;
      cx.notify();
    });
  }

  /**
   * Reset to default, after the bar's own confirm: writes null for this scope at once, so the
   * layout Alp ships shows, and goes on editing from it.
   * @param {object} cx The context.
   * @returns {void}
   */
  resetLayout(cx) {
    const edit = this.edit;
    if (!edit) return;
    this.dropWidgetSettings(cx);
    edit.saving = true;
    cx.spawn(async (cx) => {
      try {
        await this.writeLayout(edit.key, null, edit.viewId);
        const draft = layoutFor(this.config, edit.viewId, edit.scope).map((widget) => ({ ...widget }));
        Object.assign(edit, {
          draft,
          start: JSON.stringify(draft),
          prev: null,
          newId: null,
          undo: null,
          settings: null,
          renaming: null,
          error: null,
        });
      } catch (error) {
        edit.error = String(error?.message ?? error);
      }
      edit.saving = false;
      cx.notify();
    });
  }

  /**
   * Opens a widget's settings panel (the gear, ↵, or a widget missing its source), in edit mode.
   * @param {string} id The widget.
   * @param {object} cx The context.
   * @param {{ focus?: string | null }} [options] "filter" opens it at the Filter field (a widget
   *   just added).
   * @returns {void}
   */
  openWidgetSettings(id, cx, { focus = null } = {}) {
    if (!this.edit) {
      this.startEdit(cx, { settingsFor: id });
      return;
    }
    const widget = this.edit.draft.find((each) => each.id === id);
    if (!widget) return;
    this.dropWidgetSettings(cx);
    this.edit.settings = {
      id,
      form: new WidgetSettings(widget, {
        config: this.config,
        scope: this.edit.scope,
        layout: this.edit.draft,
        milestones: (name) => (this.milestonesOf(name)?.list ?? []).map((milestone) => milestone.title),
        filters: this.filters(),
        focus: focus === "filter" ? "filter" : null,
        columns: this.edit.columns,
      }),
    };
    this.edit.renaming = null;
    cx.notify();
  }

  /**
   * Closes a widget's settings panel some other way than its own Save or Cancel (Esc, the widget
   * removed, edit mode left), freeing its text fields.
   * @param {object} cx The context.
   * @returns {void}
   */
  dropWidgetSettings(cx) {
    this.dropFilterEditor(cx);
    const open = this.edit?.settings;
    if (!open) return;
    this.edit.settings = null;
    try {
      open.form.release(cx);
    } catch (error) {
      console.log(`alp: widget settings not released: ${error?.message ?? error}`);
    }
  }

  /**
   * Opens the saved-filter editor in the edit pane over a widget's settings ("Edit filter"), with
   * a back arrow to them.
   * @param {string} filterId The filter.
   * @param {object} cx The context.
   * @returns {void}
   */
  openFilterEditor(filterId, cx) {
    const edit = this.edit;
    if (!edit?.settings) return;
    this.dropFilterEditor(cx);
    edit.filterEditor = {
      editor: new FilterEditor(filterId, {
        stored: this.filters(),
        config: this.config,
        from: { viewId: edit.viewId, scope: edit.key, widgetId: edit.settings.id },
      }),
    };
    cx.notify();
  }

  /**
   * Closes the saved-filter editor in the edit pane, letting go of its text fields: the widget's
   * settings show again.
   * @param {object} cx The context.
   * @returns {void}
   */
  dropFilterEditor(cx) {
    const open = this.edit?.filterEditor;
    if (!open) return;
    this.edit.filterEditor = null;
    open.editor.release(cx);
    cx.notify();
  }

  /**
   * The saved-filter editor's callbacks in the edit pane: each writes the filters at once, and the
   * widget whose settings are open follows (Duplicate and edit moves it onto the copy; Remove's
   * replacement moves it too).
   * @returns {object} The editor's `render` props, less `id` and `t`.
   */
  filterEditorProps() {
    const edit = this.edit;
    const form = () => edit.settings?.form;
    return {
      back: "Widget settings",
      onCancel: (cx) => this.dropFilterEditor(cx),
      onSave: (stored, _id, cx) => {
        form()?.takeFilters(stored);
        this.saveFilters(stored, cx);
        this.dropFilterEditor(cx);
      },
      onDuplicate: (stored, id, cx) => {
        form()?.takeFilters(stored);
        form()?.pickFilter(id);
        this.saveFilters(stored, cx);
      },
      onRemove: (result, cx) => {
        const panel = form();
        const removed = edit.filterEditor?.editor.id;
        const to = edit.filterEditor?.editor.replaceWith;
        panel?.takeFilters(result.stored);
        // The layout being edited is a draft: its widgets on the removed filter move here too,
        // and are saved with it on Done.
        if (to) {
          edit.draft = edit.draft.map((widget) =>
            savedFilterId(widget.source) === removed ? { ...widget, source: { filter: to } } : widget,
          );
        }
        if (panel && savedFilterId(panel.draft.source) === removed && to) panel.pickFilter(to);
        this.saveFilters(result.stored, cx, { dashboards: result.dashboards, views: result.views });
        this.dropFilterEditor(cx);
      },
    };
  }

  /**
   * Takes a widget back from its settings panel into the draft: saved with the layout on Done.
   * Change type may have clamped its size, so it goes back through `resize`, and its neighbours
   * move out of its way. Its source fetches as it shows when it changed.
   * @param {object} widget The widget, as the panel left it.
   * @param {object} cx The context.
   * @returns {void}
   */
  saveWidgetSettings(widget, cx) {
    const edit = this.edit;
    if (!edit) return;
    const before = edit.draft;
    const old = before.find((each) => each.id === widget.id);
    if (!old) return;
    let next = before.map((each) => (each.id === widget.id ? { ...widget, x: old.x, y: old.y } : each));
    const limits = TYPES[widget.type]?.sizes;
    if (limits) {
      // Kept inside its new type's limits, in whole cells of the dashboard's columns.
      const columns = edit.columns;
      const cells = toCells(next, columns);
      const me = cells.find((each) => each.id === widget.id);
      const resized = resize(cells, widget.id, me.w, me.h, columns, limitsIn(limits, columns), { free: true });
      next = fromCells(resized, cells, next, columns);
    }
    edit.prev = before;
    edit.draft = next;
    edit.settings = null;
    edit.undo = null;
    cx.notify();
  }

  /**
   * Renames a widget in the draft, from the field over its title: null goes back to its preset's name.
   * @param {string} id The widget.
   * @param {string | null} name The new name.
   * @param {object} cx The context.
   * @returns {void}
   */
  renameWidget(id, name, cx) {
    const edit = this.edit;
    if (!edit) return;
    edit.prev = edit.draft;
    edit.draft = edit.draft.map((widget) => (widget.id === id ? withName(widget, name, this.filters()) : widget));
    edit.renaming = null;
    cx.notify();
  }

  /**
   * What every widget is drawn with (widgets.js `WidgetContext`): the settings, the shown
   * workspace, pins, Claude, the filter icon, the Milestone dropdown, the Repos switch and Today.
   * @param {"*" | object} scope The layout's scope.
   * @param {string} [viewId] The Dashboard view drawn; the shown one by default.
   * @returns {object} The context.
   */
  widgetContext(scope, viewId = this.dashId()) {
    const ws = this.wsOf(scope);
    return {
      config: this.config,
      workspace: ws,
      theme: theme(),
      pinButton: (prefix) => this.pinFor(prefix),
      launch: (item, options) => this.launch(item, options),
      prompt: (kind) => this.prompt(kind),
      openSettings: (cx, options = {}) => this.openSettings(options, cx),
      openWidgetSettings: (widget, cx) => this.openWidgetSettings(widget.id, cx),
      filter: (widget) => this.widgetFilterIcon(scope, widget, viewId),
      avatarPath: (login) => this.avatars.path(login),
      milestone: {
        pick: (widget) => (widget.source?.pick !== undefined ? undefined : this.rememberedPick(widget, scope)),
        menuOpen: (widget) => this.pickerOpen === `ms-${widget.id}`,
        onToggleMenu: (widget, cx) => this.toggleMenu(`ms-${widget.id}`, cx),
        onCloseMenu: (widget, cx) => this.closeMenu(`ms-${widget.id}`, cx),
        onPick: (widget, pick, cx) => this.pickWidgetMilestone(scope, widget, pick, cx, viewId),
        noMilestone: (widget) => this.noMilestoneOf(widget, scope),
      },
      repos: {
        activeOnly: () => this.reposActiveOnly ?? undefined,
        onToggleActive: (widget, cx) =>
          this.toggleReposActiveOnly(cx, this.reposActiveOnly ?? showOf(widget).activeOnly),
      },
      today: {
        items: () => this.focus.items(),
        toggle: (item, cx) => {
          this.focus.update(item.id, { done: !item.done });
          this.persist(cx);
        },
      },
    };
  }

  /**
   * One widget drawn at a size, with its source's result (or what it is missing).
   * @param {object} widget The widget.
   * @param {{ w: number, h: number, wide: boolean, editing: boolean }} size The size to draw at.
   * @param {"*" | object} scope The layout's scope.
   * @param {object} ctx The widgets' context (`widgetContext`).
   * @returns {object} The widget.
   */
  drawWidget(widget, size, scope, ctx) {
    const spec = this.specFor(widget, scope);
    const missing = spec.missing ? spec : null;
    const result = missing ? undefined : this.results.get(sourceKey(spec));
    return renderWidget(widget, { ...size, result, missing, ctx });
  }

  /**
   * The workspace row in view mode: the workspace switch (when the view has one and there are
   * workspaces), then "Updated 3m ago · Refresh" and Edit.
   * @param {object} t The theme.
   * @param {object} view The Dashboard view.
   * @returns {object} The row.
   */
  workspaceRow(t, view) {
    const switcher = view.switch === false ? null : this.workspaceSwitch(t);
    return h_flex()
      .w_full()
      .items_center()
      .gap(10)
      .when(Boolean(switcher), (el) => el.child(switcher))
      .child(div().flex_1())
      .child(this.refreshButton(t))
      .child(EditButton("dash-edit", (cx) => this.startEdit(cx)));
  }

  /**
   * The panel the edit pane shows: a widget's settings, else Add widget, which stays open while
   * widgets are added. Settings opened while Add widget is open take its place, with a back
   * arrow to it; closing them shows Add widget again as it was.
   * @param {object} t The theme.
   * @param {object[]} layout The draft.
   * @returns {object | null} The panel, or null when neither is open.
   */
  editPanel(t, layout) {
    const edit = this.edit;
    if (edit.settings && edit.filterEditor) {
      return edit.filterEditor.editor.render({
        id: `dash-filter-editor-${this.copyId}`,
        t,
        ...this.filterEditorProps(),
      });
    }
    if (edit.settings) {
      return edit.settings.form.render({
        id: "dash-widget-settings",
        t,
        back: edit.add ? "Add widget" : undefined,
        onSave: (widget, cx) => this.saveWidgetSettings(widget, cx),
        onCancel: (cx) => {
          edit.settings = null;
          cx.notify();
        },
        onClose: (cx) => {
          edit.settings = null;
          edit.add = null;
          cx.notify();
        },
        onOpenFilter: (widget) =>
          this.openWidgetFilter(edit.scope, widget.id, { draftWidget: widget, settingsForm: edit.settings.form }),
        onEditFilter: (filterId, cx) => this.openFilterEditor(filterId, cx),
        onSaveFilters: (stored, cx) => this.saveFilters(stored, cx),
      });
    }
    if (edit.add) {
      return AddWidgetPanel({
        id: `dash-add-${this.copyId}`,
        t,
        viewName: this.viewById(edit.viewId)?.name ?? "Overview",
        layout,
        scope: edit.scope,
        config: this.config,
        query: edit.add.query,
        added: edit.newId ? edit.addedType : null,
        columns: edit.columns,
        onQuery: (text, cx) => {
          edit.add.query = text;
          cx.notify();
        },
        onAdd: (widget, cx) => this.addWidget(widget, cx),
        onClose: (cx) => {
          edit.add = null;
          cx.notify();
        },
      });
    }
    return null;
  }

  /**
   * The layout being edited, when it is the one the shown view shows: a Dashboard view, its id
   * and its scope (the workspace its switch shows) the edit's.
   * @param {object | null} view The shown view.
   * @returns {object | null} The edit, or null when the view shows no layout being edited.
   */
  shownEdit(view) {
    const edit = this.edit;
    if (!edit || view?.layout !== "dashboard" || edit.viewId !== view.id) return null;
    return edit.key === scopeKey(this.dashScope(view)) ? edit : null;
  }

  /**
   * The edit pane: Add widget or a widget's settings (`editPanel`) in a column at the right of
   * Alp's content, from under the header to the bottom of the tab. It scrolls on its own, not with
   * the grid. Beside the grid on a wide tab; on a narrow one it lies over the grid's right side,
   * so the grid keeps its width.
   * @param {object} t The theme.
   * @returns {object | null} The pane, or null when edit mode shows no panel.
   */
  editPane(t) {
    const edit = this.shownEdit(this.view());
    if (!edit) return null;
    const panel = this.editPanel(t, edit.draft);
    if (!panel) return null;
    const over = unzoomed(this.width) < WIDE;
    return (
      v_flex()
        .id("dash-pane")
        .flex_none()
        .w(Math.min(PANE_WIDTH, unzoomed(this.width)))
        .h_full()
        .min_h(0)
        // A card with the page's own 18 px margin on the right and at the bottom, so it lines up
        // with the header and the grid instead of touching the tab's edge.
        .border_1()
        .rounded(10)
        .overflow_hidden()
        .border_color(t.border)
        .bg(t.background)
        .when(!over, (el) => el.mr(18).mb(18))
        .when(over, (el) =>
          el
            .absolute()
            .top(0)
            .right(18)
            .bottom(18)
            .shadow_lg()
            // A press or a scroll over the pane stays off the grid under it.
            .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
            .on_scroll_wheel((_event, cx) => cx.stop_propagation()),
        )
        .on_key_down((event, cx) => this.editEscape(event, cx))
        .child(panel)
    );
  }

  /**
   * Esc in edit mode that nothing under it took (no drag to cancel, no dropdown to close) closes a
   * panel: New view or View settings over the view (when the keyboard stayed under it), then the
   * rename field, then a widget's settings, then Add widget. It never throws edits away.
   * @param {object} event The key event.
   * @param {object} cx The event's context.
   * @returns {void}
   */
  editEscape(event, cx) {
    if (event.key !== "escape" || !this.edit) return;
    if (this.viewFilterEditor) {
      cx.stop_propagation();
      this.dropViewFilterEditor(cx);
      return;
    }
    if (this.viewPanel) {
      cx.stop_propagation();
      this.closeViewPanel(cx);
      return;
    }
    const open = this.edit;
    if (open.renaming) open.renaming = null;
    else if (open.filterEditor) this.dropFilterEditor(cx);
    else if (open.settings) this.dropWidgetSettings(cx);
    else if (open.add) open.add = null;
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  /**
   * A note over the grid when every source the shown layout fetched failed, as when gh isn't
   * signed in: one line in place of the same error on each widget.
   * @param {object} t The theme.
   * @param {Map<string, object>} specs The shown layout's specs.
   * @returns {object | null} The note.
   */
  githubNote(t, specs) {
    const results = [...specs.keys()].map((key) => this.results.get(key)).filter(Boolean);
    if (!results.length || results.some((result) => "data" in result)) return null;
    return Note(`GitHub: ${results[0].error}. Try gh auth status.`, t.blocked);
  }

  /**
   * Downloads the avatars the shown widgets' people lack, then redraws.
   * @param {Map<string, object>} specs The shown layout's specs.
   * @param {object} cx The render's context.
   * @returns {void}
   */
  loadAvatars(specs, cx) {
    const people = [];
    for (const key of specs.keys()) {
      const data = this.results.get(key)?.data;
      for (const item of [...(data?.items ?? []), ...(data?.rows ?? [])]) {
        for (const who of item?.assignees ?? []) if (who && typeof who === "object") people.push(who);
      }
    }
    if (!this.avatars.missing(people).length) return;
    cx.spawn(async (cx) => {
      await this.avatars.load(people);
      cx.notify();
    });
  }

  /**
   * A Dashboard view: the workspace row (the switch, when the view has one, and Edit) or, in
   * edit mode, the edit bar; the first run's card and GitHub's errors; then the shown layout's
   * widgets on the grid. In edit mode Add widget and a widget's settings open in the edit pane
   * (`editPane`), not here.
   * @param {object} view The Dashboard view.
   * @param {object} config The settings.
   * @param {boolean} wide Whether the grid has room for 4 columns (the edit pane's width taken off).
   * @param {object} cx The render's context, to fetch what the shown widgets lack.
   * @returns {object} The view's content.
   */
  dashboard(view, config, wide, cx) {
    const t = theme();
    const scope = this.dashScope(view);
    const ws = this.wsOf(scope);
    const edit = this.shownEdit(view);
    const layout = edit ? edit.draft : layoutFor(config, view.id, scope);
    const specs = this.layoutSpecs(layout, scope, config);
    this.ensureFetched(specs, cx);
    this.loadAvatars(specs, cx);
    const ctx = this.widgetContext(scope, view.id);
    const props = {
      id: "dash",
      layout,
      editing: Boolean(edit),
      wide,
      // The view's column count (4 for one that never picked); in edit mode, the one being picked.
      columns: edit ? edit.columns : columnsOf(view.gridColumns),
      onColumns: (columns, cx) => {
        if (!this.edit) return;
        this.edit.columns = columns;
        cx.notify();
      },
      title: view.name,
      subtitle: view.switch === false ? undefined : ws ? ws.name : "All repos",
      renderWidget: (widget, size) => this.drawWidget(widget, size, scope, ctx),
      contentRows: (widget, { w }) => contentRows(widget, this.resultOf(widget, scope), w, ctx),
      newId: edit?.newId ?? null,
      undoNote: edit?.undo?.note ?? null,
      renaming: edit?.renaming ?? null,
      renameField: (widget) =>
        RenameField({
          id: `dash-rename-${this.copyId}-${widget.id}`,
          value: widgetName(widget, allFilters(this.filters())),
          onCommit: (name, cx) => this.renameWidget(widget.id, name, cx),
          onCancel: (cx) => {
            if (this.edit) this.edit.renaming = null;
            cx.notify();
          },
        }),
      onTitleClick: (id, cx) => {
        if (!this.edit) return;
        this.edit.renaming = id;
        this.edit.settings = null;
        cx.notify();
      },
      onChange: (next, cx) => this.editChanged(next, cx),
      onOpenSettings: (id, cx) => this.openWidgetSettings(id, cx),
      onRemove: (id, cx) => this.widgetRemoved(id, cx),
      onTidy: (cx) => this.layoutTidied(cx),
      onAddWidget: (cx) => {
        if (!this.edit) return;
        this.edit.add = this.edit.add ? null : { open: null, query: "" };
        cx.notify();
      },
      onReset: (cx) => this.resetLayout(cx),
      onCancel: (cx) => this.cancelEdit(cx),
      onDone: (next, cx) => this.finishEdit(next, cx),
      onUndo: (cx) => this.undoEdit(cx),
    };
    // In edit mode, Esc that the grid passes on (no drag to cancel) closes a panel (`editEscape`).
    let content = v_flex()
      .id("dash-page")
      .gap(14)
      .when(Boolean(edit), (el) => el.on_key_down((event, cx) => this.editEscape(event, cx)));
    // What sits over the grid, measured so a widget just added can be scrolled into view
    // (`revealAnchor`).
    let above = v_flex()
      .id("dash-above")
      .w_full()
      .gap(14)
      .on_size_change((size) => {
        this.aboveGridHeight = unzoomed(size.height);
      })
      .child(edit ? this.dashView.editBar(props) : this.workspaceRow(t, view));
    if (edit?.error) above = above.child(Note(`Not saved: ${edit.error}`, t.blocked));
    if (this.layoutError) above = above.child(Note(`Not saved: ${this.layoutError}`, t.blocked));
    if (!edit && !layout.length) {
      above = above.child(Note("No widgets here yet: Edit adds them.", t.dim));
    }
    if (!ws) {
      const firstRun = view.id === OVERVIEW ? this.firstRunCard(t) : null;
      if (firstRun) above = above.child(firstRun);
    } else {
      for (const [part, error] of Object.entries(this.model?.workspaces?.[ws.name]?.errors ?? {})) {
        if (part === "github" || part === "board") above = above.child(Note(`GitHub (${part}): ${error}`, t.blocked));
      }
    }
    const note = this.githubNote(t, specs);
    if (note) above = above.child(note);
    content = content.child(above).child(this.dashView.render(props));
    if (ws && !ws.repo) {
      content = content.child(
        this.settingsLine(
          t,
          "add-repo",
          "Add a repository to this workspace to see bugs, milestones and the nightly.",
          ws.name,
        ),
      );
    }
    return content;
  }

  /** Starts the Settings form over from the file, dropping unsaved edits. */
  revertSettings(cx) {
    cx.spawn(async (cx) => {
      const { config, error, text } = this.demo ? this.demoSettings() : await loadConfig();
      this.config = config ?? this.config;
      this.configError = error ?? null;
      if (config) this.settings.load(config, text);
      this.settings.message = null;
      cx.notify();
    });
  }

  /**
   * When the shown view's data was fetched: the boards' time on a Board view, else the oldest
   * of its sources' (a source never fetched doesn't count: it fetches as it shows).
   * @returns {number | null} The time, or null when none of it was ever fetched.
   */
  viewFetchedAt() {
    const view = this.view();
    if (view?.layout === "board") return this.model?.fetchedAt ?? null;
    if (!this.config) return null;
    const times = [...this.shownSpecs(this.config).keys()]
      .map((key) => this.results.get(key)?.at)
      .filter((at) => Number.isFinite(at));
    return times.length ? Math.min(...times) : null;
  }

  /**
   * Fetches the shown view when it comes into view with data older than the layout's "Alp
   * refresh": opened, picked in the view bar, its workspace switched, back from Settings in
   * place, or the Alp layout's Alp swapped in. Only then: a view left open doesn't fetch as it
   * ages, and Refresh fetches it at will. A Board view with no boards at all fetches them; a
   * Dashboard's or a Table's sources never fetched fetch as they show (`ensureFetched`). Herds
   * read their sessions live. Called from `render`.
   * @param {object} cx The render's context.
   * @returns {void}
   */
  mountCheck(cx) {
    if (!this.ready || this.demo || this.tab === SETTINGS_TAB) return;
    const view = this.view();
    const shown =
      !this.inSettings &&
      window()?.visible !== false &&
      (!props()?.windowDrag || props()?.overlay || pinnedShown(layout()));
    const scope = view?.layout === "dashboard" ? scopeKey(this.dashScope(view)) : "";
    const mounted = shown && view ? `${view.id}:${scope}` : null;
    if (mounted === this.mounted) return;
    this.mounted = mounted;
    if (!mounted || view.layout === "herds") return;
    const fetchedAt = this.viewFetchedAt();
    if (fetchedAt == null) {
      if (view.layout === "board") this.refreshSoon(cx);
      return;
    }
    const limit = refreshAfter();
    if (limit != null && Date.now() - fetchedAt > limit) this.refreshSoon(cx);
  }

  /**
   * Settings under the header, for Settings in place and the settings copy: the side list, the
   * page in the scroll area, and the save bar.
   * @param {object} cx The context.
   * @returns {object} The element.
   */
  settingsView(cx) {
    return this.settings.view(cx, {
      scroll: this.scroll,
      configError: this.configError,
      onRevert: (cx) => this.revertSettings(cx),
      onReset: (cx) => {
        this.settings.load(normalizeConfig({}), this.configText ?? null);
        cx.notify();
      },
    });
  }

  /**
   * Scrolls Settings to the part asked for once it is drawn. The second request, after a frame,
   * brings a part taller than the window to its top.
   * @param {number} index The part's index among the scroll area's children.
   * @param {object} cx The context.
   * @returns {void}
   */
  scrollToPart(index, cx) {
    this.scrollTo = null;
    this.scroll.scroll_to_item(index);
    // Kept on the view: a dropped task would not fire.
    this.scrollTask = cx.timer.after(40, (cx) => {
      this.scroll.scroll_to_item(index);
      cx.notify();
    });
  }

  /**
   * Forgets a filter dialog's session once its copy closes.
   * @returns {Promise<void>}
   */
  async close() {
    this.dialog?.close();
  }

  /**
   * The Board's toast after a move, floating at the bottom left of what Alp's view shows (over
   * the scroll area, not in it), so it stays in view on a board taller than the window. Its left
   * edge lines up with the board's columns.
   * @param {object} t The theme.
   * @returns {object | null} The overlay, or null when the Board shows no toast.
   */
  toastOverlay(t) {
    const state = this.boardState;
    if (this.view()?.layout !== "board" || !state.toast) return null;
    const toast = MoveToast(t, state.toast, (cx) => state.toast?.undo?.(cx));
    // The page's padding, the card's border and padding, and a column's padding. The toast's own
    // fill is see-through, so an opaque one under it keeps the cards behind from showing; a
    // press on it stays off the cards under it.
    return div()
      .id("toast-overlay")
      .absolute()
      .left(18 + 1 + 14 + COLUMN_PADDING)
      .bottom(18)
      .rounded(8)
      .bg(t.canvas)
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
      .child(toast);
  }

  /**
   * Where a widget just added is on the page, for the page to scroll to: the ScrollHandle only
   * reveals the scroll area's direct children, and the grid's widgets sit deep inside it, so the
   * page draws an empty box over the widget as its second child and asks the handle for it. The
   * box's top is what sits over the grid and the widget's place in it (in edit mode the header
   * sits over the page, not in it, and the page has no top padding); its height is the widget's, up to a screenful, so its top shows. It waits a frame
   * first, so what sits over the grid is measured with the add's "Added … · Undo" in it, and the
   * box goes a frame after the scroll is asked for.
   * @param {object} cx The render's context.
   * @returns {{ top: number, height: number } | null} The box, or null when nothing is to be revealed now.
   */
  revealAnchor(cx) {
    const reveal = this.reveal;
    if (!reveal) return null;
    const shown = this.view()?.id === this.edit?.viewId;
    if (!this.edit || !shown || !this.edit.draft.some((widget) => widget.id === reveal.id)) {
      this.reveal = null;
      return null;
    }
    if (reveal.phase === "measure") {
      // Kept on the view: a dropped task would not fire.
      if (!this.revealTask) {
        this.revealTask = cx.timer.after(40, (cx) => {
          this.revealTask = null;
          if (this.reveal === reveal) reveal.phase = "scroll";
          cx.notify();
        });
      }
      return null;
    }
    const box = this.dashView.boxOf(reveal.id);
    if (!box || !this.headerHeight) return null;
    if (reveal.phase === "scroll") {
      reveal.phase = "shown";
      this.scroll.scroll_to_item(1);
      this.revealTask = cx.timer.after(60, (cx) => {
        this.revealTask = null;
        if (this.reveal === reveal) this.reveal = null;
        cx.notify();
      });
    }
    const top = this.aboveGridHeight + 14 + box.top;
    const screen = unzoomed(this.height);
    return { top, height: Math.max(40, Math.min(box.height, screen - 80)) };
  }

  /**
   * Draws the header and the shown view by its layout (Dashboard, Board, Table or Herds), or
   * Settings in place of it. Settings scrolls only its page: the header, its side list and its
   * save bar stay put. The Board's toast after a move floats over the scroll area
   * (`toastOverlay`), and New view or View settings over the view (`panelOverlay`).
   * @param {object} cx The render's context.
   * @returns {object} The tab.
   */
  render(cx) {
    if (this.dialog) return this.dialog.render(cx);
    this.runQueued(cx);
    this.syncFocus(cx);
    this.syncSettings(cx);
    this.syncOpenSettings(cx);
    this.mountCheck(cx);
    const t = theme();
    const config = this.config;
    const model = this.model;
    let root = v_flex()
      .id("alp")
      .relative()
      .size_full()
      .bg(t.canvas)
      // In the Alp layout's copy, only a press on the header's blank room drags the window.
      .when(this.windowDrag(), (el) =>
        el.on_mouse_down("left", (_event, cx) => {
          if (!this.dragPress) cx.stop_propagation();
          this.dragPress = false;
        }),
      )
      .on_size_change((size, cx) => {
        if (Math.abs(size.width - this.width) > 1 || Math.abs(size.height - this.height) > 1) {
          this.width = size.width;
          this.height = size.height;
          cx.notify();
        }
      });
    if (this.scrollTo || this.settings.scrollTop) {
      this.settings.scrollTop = false;
      this.scrollToPart(0, cx);
    }
    if (this.tab === SETTINGS_TAB || this.inSettings) {
      return root
        .child(
          this.dragArea(
            div()
              .flex_none()
              .px(18)
              .pt(18)
              .pb(this.inSettings ? 0 : 10)
              .child(this.header(t)),
          ),
        )
        .child(this.settingsView(cx));
    }
    const page = v_flex().id("alp-page").size_full().overflow_y_scrollbar().track_scroll(this.scroll);
    const view = this.view();
    const layout = view?.layout ?? "dashboard";
    const herdsMode = layout === "herds" ? `${view.id}:${view.herds?.mode ?? ""}` : null;
    if (herdsMode && this.herdsModeFor !== herdsMode) {
      // A Herds view's own Map or Cards, as it opens (or once the settings that set it are
      // read); the switch changes it while it shows.
      this.herdsCanvas.useMode(view.herds?.mode);
      this.herdsModeFor = herdsMode;
    }
    // In a Dashboard view's edit mode the header (the view bar with it) stays over the page, and
    // the edit pane runs beside it (`editPane`): the grid gets the width the pane leaves.
    const editing = Boolean(this.shownEdit(view));
    const pane = editing ? this.editPane(t) : null;
    // The tab's own width picks the columns: the pane narrows the grid but doesn't reflow it.
    const wide = unzoomed(this.width) >= WIDE;
    // The Herds canvas in full tab hides the header too: the canvas takes the whole tab.
    const fullCanvas = layout === "herds" && this.herdsCanvas.full;
    const header = this.dragArea(
      div()
        .id("alp-header")
        .w_full()
        .on_size_change((size) => {
          this.headerHeight = unzoomed(size.height);
        })
        .child(this.header(t)),
    );
    let content = v_flex()
      .w_full()
      .p(18)
      .gap(14)
      .when(editing, (el) => el.pt(0))
      .when(!fullCanvas && !editing, (el) => el.child(header));
    if (this.viewsError) content = content.child(Note(`Views not saved: ${this.viewsError}`, t.blocked));
    const strip = fullCanvas ? null : this.deletedStrip(t);
    if (strip) content = content.child(strip);
    if (layout === "herds") {
      if (this.herdsFailure) content = content.child(Note(`Reading sessions failed: ${this.herdsFailure}`, t.blocked));
      // A view of some spaces shows the sessions whose tab is in one of them.
      const live = liveTabs(this.herds);
      const herds = herdsInSpaces(this.herds, view.herds?.spaces, (terminal) => live.get(terminal)?.space_name);
      content = content.child(
        Herds(herds, {
          model: herds,
          loading: this.herdsLoading,
          picking: this.picking,
          pick: (sessionId, cx) => {
            this.picking = sessionId;
            cx.notify();
          },
          link: (sessionId, address, cx) => this.linkTab(sessionId, address, cx),
          refresh: this.refreshButton(t),
          expandedAgents: this.expandedAgents,
          toggleAgents: (sessionId, cx) => this.toggleAgents(sessionId, cx),
          canvas: this.herdsCanvas,
          // The map takes the room under the header and the Herds toolbar (the tab's padding,
          // the header, the card's padding, the toolbar and the gaps); in full tab, all the room
          // under the toolbar. Herds takes the key's row off both while the key shows. The size
          // comes in px at the app's zoom; heights take unzoomed px.
          canvasHeight: Math.max(260, unzoomed(this.height) - 36 - 32 - 14 - 28 - 26 - 12),
          fullHeight: Math.max(300, unzoomed(this.height) - 36 - 26 - 12),
        }),
      );
    } else {
      if (this.configError) {
        content = content.child(
          Card(
            "settings",
            "Settings",
            [
              Button("open-settings-card", {
                label: "Open Settings",
                variant: "text",
                size: "sm",
                icon: ICONS.settings,
                onPress: (cx) => this.openSettings({}, cx),
              }),
            ],
            Note(this.configError, t.blocked),
          ),
        );
      }
      if (this.failure) content = content.child(Note(`Refresh failed: ${this.failure}`, t.blocked));
      // A Dashboard or a Table draws from the settings at once (each widget, or the table, says
      // it's loading); a Board needs the boards fetched.
      if (!config || (layout === "board" && !model)) {
        if (!this.configError) content = content.child(Note(this.loading ? "Loading from GitHub…" : "No data yet."));
      } else if (layout === "board") {
        content = content.child(this.board(view, cx));
      } else if (layout === "table") {
        content = content.child(this.table(view, config, wide, cx));
      } else {
        content = content.child(this.dashboard(view, config, wide, cx));
      }
    }
    const toast = this.toastOverlay(t);
    const anchor = this.revealAnchor(cx);
    const overlay = this.panelOverlay(t);
    const scrolled = page
      .child(content)
      // The page's second child, which `revealAnchor` scrolls to: where the new widget is.
      .when(Boolean(anchor), (el) => el.child(div().absolute().left(0).top(anchor.top).w(1).h(anchor.height)));
    if (editing) {
      root = root.child(div().flex_none().px(18).pt(18).pb(14).child(header)).child(
        h_flex()
          .relative()
          .flex_1()
          .min_h(0)
          .w_full()
          .child(scrolled.flex_1().min_w(0))
          .when(Boolean(pane), (el) => el.child(pane)),
      );
    } else {
      root = root.child(scrolled);
    }
    return root.when(Boolean(toast), (el) => el.child(toast)).when(Boolean(overlay), (el) => el.child(overlay));
  }
}
