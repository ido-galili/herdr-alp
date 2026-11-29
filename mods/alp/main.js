// The Alp tab: the team lead's start-of-day view, in three views, and its settings, which the
// Settings button shows in place of the view (Back returns to it).
//   Overview   a dashboard of widgets for one workspace at a time, or All repos: your GitHub as a
//              whole. Each scope has its own layout (`dashboards` in settings.json, the default
//              layout until it is edited); Edit moves, resizes, adds and removes its widgets.
//   Board      a workspace's board items that match its Board tab filter, a column per status.
//   Herds      your Claude Code sessions and how they are linked.
// The Today list (pins and todos) is Basecamp's Today tab (the `alp-daypack` mod); the pins here
// add to it, in ~/.local/state/alp/focus.json.
//   Settings   everything in ~/.config/alp/settings.json, as a form: a copy opened with
//              props.tab "settings" shows only this.
// It fetches when it opens, when it is shown with data over 2 hours old, and from Refresh: the
// shown layout's widgets first, then every other layout's and the boards in the background, each
// distinct source once (sources.js). The results are kept by source in cache.json, so Alp draws
// at once when it opens.

import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Popup, ScrollHandle } from "gpui-base";
import {
  checking,
  exec,
  panes,
  props,
  readTextFile,
  run,
  setShared,
  settings,
  shared,
  spaces,
  theme,
  watchFolder,
  window,
  writeTextFile,
} from "herdr";
import { Avatars } from "./avatars.js";
import { BoardState } from "./board-state.js";
import { Board, COLUMN_PADDING, MoveToast, NoBoard } from "./board-view.js";
import {
  DEFAULT_QUERIES,
  WORKSPACE_FILTER_DEFAULTS,
  configPath,
  folderOf,
  loadConfig,
  normalizeConfig,
  normalizeDashboards,
  stateDir,
  withCardFilter,
  withDashboardLayout,
  withWorkspaceFilter,
  withWorkspaceSearch,
  workspaceFilter,
} from "./config.js";
import { MODEL_VERSION, loadCardSearch, loadPickStates, loadWorkspace, loadWorkspaceCard } from "./data.js";
import { COLUMNS, place, resize } from "./dashboard-grid.js";
import { DashboardView, EditButton } from "./dashboard-view.js";
import { FocusStore, pickId } from "./focus.js";
import { FilterDialog, openFilterDialog } from "./filter-dialog.js";
import { loadDemoHerds } from "./demo-herds.js";
import { demoCardSearch, demoConfig, demoDiscovery, demoFocus, demoModel, demoWorkspaceCard } from "./demo-data.js";
import { loadHerds, saveTabLink, sessionsDir } from "./herds-data.js";
import { Herds } from "./herds-view.js";
import { HerdsCanvas } from "./herds-canvas.js";
import { inFlightMatches, inFlightWords, milestoneTermOf, withAssigneeToggled, withMilestone } from "./in-flight.js";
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
import { needsSettings, withName, withWidgetSearch } from "./widget-edit.js";
import { contentRows, renderWidget } from "./widgets.js";
import {
  Card,
  FilterIcon,
  ICONS,
  IconButton,
  LinkLabel,
  Note,
  TextButton,
  ago,
  announceBackgroundTab,
  fillPrompt,
  filterTooltip,
  sessionName,
  tabIdsNamed,
  warningColor,
} from "./ui.js";

const STALE_AFTER = 2 * 3600000;
/** The pause after an agents folder changes before it is watched again: agents write often. */
const AGENT_WATCH_PAUSE = 3000;
const WIDE = 1000;
/**
 * The header's room, in unzoomed pixels, from which it shows "Updated 3m ago ·", Settings' label
 * and the views' names (`header`); under each, that goes.
 */
const HEADER_FULL = 560;
const HEADER_NO_WHEN = 440;
const HEADER_ICONS = 380;
const TABS = { dashboard: "dashboard", board: "board", herds: "herds", settings: "settings" };
/**
 * Other names `props.tab` (and a remembered tab) takes for a tab: the Dashboard is shown as
 * Overview, and the old Today view, whose lists are on the Overview now, opens the Overview.
 */
const TAB_ALIASES = new Map([
  ["overview", TABS.dashboard],
  ["today", TABS.dashboard],
]);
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
/** The views' names, as the header's tabs and Settings' "Back to <view>" show them. */
const VIEW_NAMES = { [TABS.dashboard]: "Overview", [TABS.board]: "Board", [TABS.herds]: "Herds" };
/** The views' icons, left of their names on the header's tabs. */
const VIEW_ICONS = {
  [TABS.dashboard]: ICONS.viewOverview,
  [TABS.board]: ICONS.viewBoard,
  [TABS.herds]: ICONS.viewHerds,
};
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
/** Where each of your lists' count sits in the account's `counts`, by its search's key. */
const CARD_LISTS = { review: "reviews", myPrs: "myPrs", mine: "mine" };
/** Each filtered card's name, as its title and the filter dialog's title say it. */
const CARD_NAMES = {
  review: "Waiting for your review",
  myPrs: "Your open PRs",
  mine: "Your issues",
  bugs: "Open bugs",
  triage: "Triage bugs",
  customer: "Customer issues",
  inFlight: "Team in flight",
};

/**
 * The count a workspace's Overview card shows, from the workspace's model.
 * @param {object | undefined} wsModel The workspace's model.
 * @param {"bugs" | "triage" | "customer"} key The card.
 * @returns {number | null} The count, or null before the card is loaded.
 */
function workspaceCardCount(wsModel, key) {
  if (!wsModel) return null;
  if (key === "bugs") return wsModel.bugs?.total ?? null;
  if (key === "triage") return wsModel.counts?.triage ?? null;
  if (key === "customer") return wsModel.customer?.count ?? null;
  return null;
}

/**
 * The id of a workspace Overview card's filter, as `filterTarget` reads it.
 * @param {string} name The workspace's name.
 * @param {"bugs" | "triage" | "customer"} key The card.
 * @returns {string} Such as "ws:Website:bugs".
 */
const wsFilterId = (name, key) => `ws:${name}:${key}`;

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
 * (Customer issues), or a board's filter. Null for a source with no filter.
 * @param {object} widget The widget.
 * @returns {{ field: "query" | "labelMatch" | "filter", mode: "search" | "customer" | "board", value: string } | null}
 */
function filterField(widget) {
  const source = widget?.source;
  if (source?.kind === "search" && typeof source.labelMatch === "string") {
    return { field: "labelMatch", mode: "customer", value: source.labelMatch };
  }
  if (source?.kind === "search") return { field: "query", mode: "search", value: source.query ?? "" };
  if (source?.kind === "board") return { field: "filter", mode: "board", value: source.filter ?? "" };
  return null;
}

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
 * The tab a name stands for: one of TABS' values, or an alias such as "overview".
 * @param {unknown} name The name, from `props.tab` or the remembered tab.
 * @returns {string | null} The TABS value, or null when the name is no tab.
 */
function tabNamed(name) {
  if (Object.values(TABS).includes(name)) return name;
  return TAB_ALIASES.get(name) ?? null;
}

/**
 * The tab this copy showed last, or the dashboard. Settings opens in its own copy only.
 * @returns {string} A TABS value.
 */
function rememberedTab() {
  try {
    const tab = tabNamed(localStorage.getItem(TAB_KEY));
    return tab && tab !== TABS.settings ? tab : TABS.dashboard;
  } catch (error) {
    console.log(`alp: no remembered tab: ${error}`);
    return TABS.dashboard;
  }
}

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
    // The Overview's grid, and its edit mode: `{ key, scope, draft, start, prev, newId, undo,
    // add, settings, renaming, saving, error }` while a layout is being edited (see `startEdit`).
    this.dashView = new DashboardView();
    this.edit = null;
    // Module state is shared by every copy of the mod: the panels' text fields are kept by id,
    // so each copy's ids carry this.
    this.copyId = Math.random().toString(36).slice(2, 8);
    // The demo's edited layouts, kept for this copy only: the demo writes no settings.
    this.demoDashboards = null;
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
    // `props.tab` opens a copy on that tab: tab.new {mod: "alp", props: {tab: "herds"}}.
    // "overview" is another name for "dashboard".
    this.tab = tabNamed(props()?.tab) ?? rememberedTab();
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
    // Settings › Card filters' Edit opens the same dialog as the widgets; its Save writes at once.
    // The old settings keys (which the default layouts read), then each saved layout's widgets.
    this.settings.onEditFilter = (row) =>
      this.openFilter(row.workspace === null ? row.key : wsFilterId(row.workspace, row.key), {
        start: row.value,
        after: (query, written) => this.settings.filterSaved(row.id, query, written),
      });
    this.settings.onEditWidgetFilter = (row) => this.openRowFilter(row);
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
    // The fetch time of the data a stale fetch was started for, so a failed one is not retried on every draw.
    this.staleFetchFor = null;
    if (checking()) return;
    if (this.tab === TABS.settings) {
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
      cx.notify();
      this.refresh(cx);
      if (this.tab === TABS.herds) this.watchHerds(cx);
    });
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
    const { config, error, text } = this.demo ? this.demoSettings() : await loadConfig();
    this.config = config ?? null;
    this.configError = error ?? null;
    this.configText = text;
    this.knownMemo = null;
    if (config && !this.settings.dirty()) this.settings.load(config, text);
    return config ?? null;
  }

  /**
   * The demo's settings. With `props.firstRun` too, the demo is a first run: no settings file,
   * so no workspaces, and Overview's All repos shows the "Add a workspace" card.
   * @returns {{ config: object, text: string | null }}
   */
  demoSettings() {
    const demo = demoConfig();
    if (this.demoFirstRun) return { config: { ...demo.config, workspaces: [], dashboards: {} }, text: null };
    if (!this.demoDashboards) return demo;
    return { ...demo, config: { ...demo.config, dashboards: this.demoDashboards } };
  }

  /**
   * Takes settings this copy just wrote outside the form, then tells the other copies: after a
   * dashboard layout only, they read the settings again and fetch only the widgets that changed;
   * otherwise they fetch everything again.
   * @param {object} config The settings written.
   * @param {string | null} text The file's text now.
   * @param {{ layout?: boolean }} [options] `layout`: only a dashboard layout changed.
   */
  settingsSaved(config, text, { layout = false } = {}) {
    this.config = config;
    this.configText = text;
    this.knownMemo = null;
    if (!this.settings.dirty()) this.settings.load(config, text);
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
    else if (this.tab !== TABS.settings) this.refresh(cx);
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
    if (this.tab !== TABS.settings) this.refreshSoon(cx);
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
    if (!props()?.pane && this.tab !== TABS.settings && !this.inSettings) this.openSettings({}, cx);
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
   * of its dropdowns open when `picker` names one ("ws-board" for the board picker) and one of
   * its sections unfolded when `section` names one ("nightly"). The settings copy shows Settings
   * already.
   * @param {{ workspace?: string | null, picker?: string, section?: string }} [options] Where Settings opens.
   * @param {object} [cx] The context, to redraw.
   * @returns {void}
   */
  openSettings({ workspace, picker, section } = {}, cx) {
    if (this.tab === TABS.settings) return;
    this.inSettings = true;
    this.pickerOpen = null;
    if (workspace != null) this.settings.showWorkspace(workspace, { picker, section });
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
        this.results = new Map(Object.entries(cached.results));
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
   * Fetches the boards: each workspace's board, its iteration and the Board tab's items
   * (`loadWorkspace` without the repository's parts, which the Overview's widgets fetch now). A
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
          ? loadWorkspace({ ...ws, repo: null }).catch((error) => ({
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
   * Reads the settings, then fetches again as D6 says: the boards first on the Board tab, the
   * shown layout's widgets (Refresh reads "Refreshing…" until they land, each widget updating
   * as its source does), then in the background the boards, every other layout's widgets (All
   * repos and each workspace's Overview, saved or default) and any source that what landed
   * changed (a next milestone, a board-only workspace's repositories). Each source is fetched
   * once. A call while the shown layout is fetched asks for one more after it, so a save is
   * never fetched with the old settings.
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
            if (this.tab === TABS.board) await this.loadBoards(config);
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
        if (this.tab !== TABS.board) await this.loadBoards(config);
        cx.notify();
        const shown = new Set(this.shownSpecs(config).keys());
        await this.fetchResolved(() => new Map([...this.allSpecs(config)].filter(([key]) => !shown.has(key))), redraw);
        await this.fetchResolved(() => this.unfetched(this.allSpecs(config)), redraw);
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
   * Every layout of the Overview: All repos and each workspace's, saved or default, with the
   * draft in place of the layout being edited.
   * @param {object} config The settings.
   * @returns {{ scope: "*" | object, widgets: object[] }[]}
   */
  layouts(config) {
    const scopes = [ALL_SCOPE, ...config.workspaces];
    return scopes.map((scope) => ({
      scope,
      widgets: this.edit?.key === scopeKey(scope) ? this.edit.draft : layoutFor(config, OVERVIEW, scope),
    }));
  }

  /**
   * The shown layout's sources.
   * @param {object} config The settings.
   * @returns {Map<string, object>} The specs by key.
   */
  shownSpecs(config) {
    const scope = this.shownWorkspace() ?? ALL_SCOPE;
    const layout = this.layouts(config).find((each) => scopeKey(each.scope) === scopeKey(scope));
    return this.layoutSpecs(layout?.widgets ?? [], scope, config);
  }

  /**
   * Every layout's sources, the shown layout's first (D6), each once.
   * @param {object} config The settings.
   * @returns {Map<string, object>} The specs by key, in fetch order.
   */
  allSpecs(config) {
    const others = this.layouts(config).map(({ scope, widgets }) => this.layoutSpecs(widgets, scope, config));
    return fetchOrder(this.shownSpecs(config), others);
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
          const kept = result.error && before && "data" in before ? { data: before.data, error: result.error } : result;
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
   * What a card's filter edits: one of your lists' searches (`account.queries`, the same on All
   * repos and on a workspace), or one of a workspace's Overview cards (`ws:<workspace>:<key>`).
   * @param {string} id The filter's id: "review", "myPrs", "mine", or `wsFilterId(name, key)`.
   * @returns {{ ws: object | null, key: string, saved: string, fallback: string }} The workspace
   *   (null for one of your lists), the card's key, the search the settings hold, and the default.
   */
  filterTarget(id) {
    if (!id.startsWith("ws:")) {
      return {
        ws: null,
        key: id,
        saved: this.config?.account.queries[id] ?? DEFAULT_QUERIES[id],
        fallback: DEFAULT_QUERIES[id],
      };
    }
    const key = id.slice(id.lastIndexOf(":") + 1);
    const name = id.slice(3, id.lastIndexOf(":"));
    const ws = this.config?.workspaces.find((each) => each.name === name) ?? null;
    const fallback = WORKSPACE_FILTER_DEFAULTS[key];
    return { ws, key, saved: ws ? workspaceFilter(ws, key) : fallback, fallback };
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
   * The count a card shows now, from the loaded data.
   * @param {string} id The filter's id.
   * @returns {number | null} The count, or null before the card is loaded.
   */
  cardCount(id) {
    const { ws, key, saved } = this.filterTarget(id);
    if (!ws) return this.model?.account?.counts?.[CARD_LISTS[key]] ?? null;
    if (key === "inFlight") {
      const { items, next } = this.inFlightPart(ws);
      return items.filter((item) => inFlightMatches(item, saved, next)).length;
    }
    return workspaceCardCount(this.model?.workspaces?.[ws.name], key);
  }

  /**
   * What the filter dialog draws for a card: its title, the chips (the card's own under Show, the
   * search's labels and "+ Label" under Labels), the field and the card's count now. Customer
   * issues filters by part of a label's name, not a search, so it has no chips.
   * @param {string} id The filter's id.
   * @param {{ query: string }} draft The dialog's edit.
   * @returns {import("./filter-dialog.js").DialogSpec}
   */
  filterSpec(id, draft) {
    const { ws, key } = this.filterTarget(id);
    const prefix = id.replace(/[^\w-]/g, "_");
    // Settings lists every workspace's cards, so its dialog names the workspace too.
    const where = ws && (this.inSettings || this.tab === TABS.settings) ? ` · ${ws.name}` : "";
    if (key === "inFlight") {
      return this.inFlightSpec(this.inFlightPart(ws), draft, prefix, {
        title: `Filter: ${CARD_NAMES.inFlight}${where}`,
        now: this.cardCount(id),
      });
    }
    return this.searchSpec(draft, prefix, {
      chipKey: key,
      customer: key === "customer",
      title: `Filter: ${CARD_NAMES[key]}${where}`,
      noun: ["review", "myPrs"].includes(key) ? ["PR", "PRs"] : ["issue", "issues"],
      now: this.cardCount(id),
    });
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
   * Counts what a card would show with a search, for the filter dialog, without touching the
   * card. In the demo it counts the made-up items. A copy that has loaded nothing (the Settings
   * tab) counts with GitHub's search alone.
   * @param {string} id The filter's id.
   * @param {string} query The search.
   * @returns {Promise<number>}
   * @throws {Error} With GitHub's message when it refuses the search.
   */
  async filterCount(id, query) {
    const { ws, key } = this.filterTarget(id);
    const config = this.config;
    if (!config) throw new Error("The settings aren't read yet.");
    if (id.startsWith("ws:") && !ws) throw new Error("This workspace isn't in the settings file yet.");
    if (key === "inFlight") {
      const { items, next } = this.inFlightPart(ws);
      return items.filter((item) => inFlightMatches(item, query, next)).length;
    }
    const base = this.model ?? (this.demo ? demoModel(config) : null);
    if (!ws) {
      const picked = Array.isArray(config.account.repos) ? config.account.repos : [];
      const account = base?.account ?? { repos: picked.map((repo) => ({ repo })), counts: {}, queries: {} };
      const next = this.demo ? demoCardSearch(account, key, query) : await loadCardSearch(config, account, key, query);
      return next.counts[CARD_LISTS[key]] ?? 0;
    }
    const wsModel = base?.workspaces?.[ws.name] ?? { queries: {}, errors: {}, counts: {} };
    const edited = withWorkspaceSearch(ws, key, query);
    const next = this.demo ? demoWorkspaceCard(edited, wsModel, key) : await loadWorkspaceCard(edited, wsModel, key);
    return workspaceCardCount(next, key) ?? 0;
  }

  /**
   * Writes one card's search to the settings file, through `saveSettings` (which keeps the old
   * file as settings.json.bak), or removes it so the card goes back to its default. Everything
   * else in the file stays as it was.
   * @param {string} id The filter's id.
   * @param {string | null} query The search to save, or null to remove it.
   * @returns {Promise<string>} The file's text now.
   * @throws {Error} When the file can't be read, has lost the workspace, or changed on disk meanwhile.
   */
  async writeCardFilter(id, query) {
    const { ws, key } = this.filterTarget(id);
    const text = await readTextFile(configPath());
    let raw = {};
    try {
      raw = text ? JSON.parse(text) : {};
    } catch (error) {
      throw new Error(`${configPath()} is not valid JSON: ${error}`);
    }
    const index = ws ? this.config.workspaces.findIndex((each) => each.name === ws.name) : -1;
    const next = ws ? withWorkspaceFilter(raw ?? {}, index, key, query) : withCardFilter(raw ?? {}, key, query);
    const written = await saveSettings(next, text);
    this.settingsSaved(normalizeConfig(next), written);
    return written;
  }

  /**
   * The filter dialog's Save: writes the card's search to the settings file at once (only that
   * card's key; the default removes it); a default layout's widget that reads it fetches again
   * as it shows. Unchanged, nothing is written. In the demo the settings change for this copy
   * only, and nothing is written.
   * @param {string} id The filter's id.
   * @param {string} query The search.
   * @returns {Promise<string | null>} The file's text after the write, or null when nothing was written.
   * @throws {Error} When the workspace isn't saved yet, or the write fails.
   */
  async saveCardFilter(id, query) {
    const { ws, key, saved, fallback } = this.filterTarget(id);
    if (id.startsWith("ws:") && !ws)
      throw new Error("Save this workspace in Settings first: it isn't in the settings file yet.");
    if (query === saved) return null;
    let written = null;
    if (this.demo) {
      const config = this.config;
      this.config = ws
        ? {
            ...config,
            workspaces: config.workspaces.map((each) =>
              each.name === ws.name ? withWorkspaceSearch(each, key, query) : each,
            ),
          }
        : { ...config, account: { ...config.account, queries: { ...config.account.queries, [key]: query } } };
    } else {
      written = await this.writeCardFilter(id, query === fallback ? null : query);
    }
    // The default layouts read the card's key: a widget whose search changed fetches as it shows.
    this.knownMemo = null;
    return written;
  }

  /**
   * Opens the filter dialog on a card. It starts on the saved filter, or on `start`; Save writes
   * it and `after` then hears what was saved (Settings › Card filters keeps its draft in step).
   * @param {string} id The filter's id.
   * @param {{ start?: string, after?(query: string, written: string | null): void }} [options]
   * @returns {void}
   */
  openFilter(id, { start, after } = {}) {
    const { saved, fallback } = this.filterTarget(id);
    openFilterDialog({
      start: { query: start ?? saved },
      fallback: { query: fallback },
      spec: (draft) => this.filterSpec(id, draft),
      count: (draft) => this.filterCount(id, draft.query.trim()),
      save: async (draft) => {
        const written = await this.saveCardFilter(id, draft.query);
        after?.(draft.query, written);
        this.filterDone();
      },
    });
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
   * What a widget's filter goes back to: its preset's search with the settings as they are, or
   * null for a widget from no preset.
   * @param {"*" | object} scope The layout's scope.
   * @param {object} widget The widget.
   * @returns {string | null}
   */
  filterFallback(scope, widget) {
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
   * @returns {object | null} The icon button.
   */
  widgetFilterIcon(scope, widget) {
    const target = filterField(widget);
    if (!target) return null;
    const fallback = this.filterFallback(scope, widget);
    const saved = fallback !== null && target.value !== fallback;
    return FilterIcon(`wf-${scopeKey(scope)}-${widget.id}`.replace(/[^\w-]/g, "_"), {
      saved,
      tooltip: filterTooltip(this.widgetFilterWords(scope, target), saved),
      onOpen: () => this.openWidgetFilter(scope, widget.id),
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
   *   settingsForm?: { takeSearch(text: string): void } }} [options]
   * @returns {void}
   */
  openWidgetFilter(scope, id, { start, after, draftWidget, settingsForm } = {}) {
    const shown = this.scopeNamed(scope);
    if (!shown || !this.config) return;
    const widget = draftWidget ?? layoutFor(this.config, OVERVIEW, shown).find((each) => each.id === id);
    const target = widget ? filterField(widget) : null;
    if (!target) return;
    openFilterDialog({
      start: { query: start ?? target.value },
      fallback: { query: this.filterFallback(shown, widget) ?? target.value },
      spec: (draft) => this.widgetFilterSpec(shown, widget, target, draft),
      count: (draft) => this.widgetFilterCount(shown, widget, target, draft.query.trim()),
      save: async (draft) => {
        let written = null;
        if (settingsForm) settingsForm.takeSearch(draft.query);
        else written = await this.saveWidgetFilter(shown, id, target, draft.query);
        after?.(draft.query, written);
        this.filterDone();
      },
    });
  }

  /**
   * Opens the filter dialog from a Settings › Card filters row for a saved layout's widget
   * (settings-view.js `widgetFilterRows`). Its Save writes the widget's search into its layout
   * (widget-edit.js `withWidgetSearch`), tells the form (`widgetFilterSaved`), then fetches only
   * that widget again. In the demo nothing is written.
   * @param {{ id: string, viewId: string, scopeKey: string, widgetId: string, widget: object, value: string }} row
   * @returns {void}
   */
  openRowFilter(row) {
    const scope = this.scopeNamed(row.scopeKey);
    const target = filterField(row.widget);
    if (!scope || !target || !this.config) return;
    openFilterDialog({
      start: { query: row.value },
      fallback: { query: this.filterFallback(scope, row.widget) ?? row.value },
      spec: (draft) => this.widgetFilterSpec(scope, row.widget, target, draft),
      count: (draft) => this.widgetFilterCount(scope, row.widget, target, draft.query.trim()),
      save: async (draft) => {
        const query = draft.query;
        let written = null;
        if (this.demo) {
          const next = withWidgetSearch(
            { dashboards: this.config.dashboards },
            row.viewId,
            row.scopeKey,
            row.widgetId,
            query,
          );
          this.demoDashboards = normalizeDashboards(next.dashboards);
          this.config = { ...this.config, dashboards: this.demoDashboards };
        } else {
          const text = await readTextFile(configPath());
          let raw = {};
          try {
            raw = text ? JSON.parse(text) : {};
          } catch (error) {
            throw new Error(`${configPath()} is not valid JSON: ${error}`);
          }
          const next = withWidgetSearch(raw ?? {}, row.viewId, row.scopeKey, row.widgetId, query);
          written = await saveSettings(next, text);
          this.settingsSaved(normalizeConfig(next), written, { layout: true });
        }
        this.settings.widgetFilterSaved(row.id, query, written);
        const widget =
          row.viewId === OVERVIEW
            ? layoutFor(this.config, OVERVIEW, scope).find((each) => each.id === row.widgetId)
            : null;
        if (widget) await this.refetchWidget(widget, scope, () => this.filterDone());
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
    const where = this.inSettings || this.tab === TABS.settings ? ` · ${ws?.name ?? "All repos"}` : "";
    const title = `Filter: ${widgetName(widget)}${where}`;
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
    const spec = resolveSource(withSourceField(widget, target.field, value), scope, this.config, this.known());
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
   * @returns {Promise<string | null>} The file's text after the write, or null when nothing was written.
   * @throws {Error} When the write fails.
   */
  async saveWidgetFilter(scope, id, target, value) {
    if (value === target.value) return null;
    const { widget, written } = await this.updateSavedWidget(scope, id, (each) =>
      withSourceField(each, target.field, value),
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
   * @returns {Promise<{ widget: object | undefined, written: string | null }>} The widget as saved,
   *   and the file's text after the write (null in the demo).
   * @throws {Error} When the write fails.
   */
  async updateSavedWidget(scope, id, change) {
    const layout = layoutFor(this.config, OVERVIEW, scope).map((widget) =>
      widget.id === id ? change(widget) : widget,
    );
    const written = await this.writeLayout(scopeKey(scope), layout);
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
   * Writes one Overview layout to the settings file under `dashboards`, through `saveSettings`
   * (which keeps the old file as settings.json.bak), or removes it so its scope goes back to its
   * default layout. Everything else in the file stays as it was. In the demo the layout changes
   * for this copy only, and nothing is written.
   * @param {string} key The scope's key: "*" for All repos, else the workspace's name.
   * @param {object[] | null} layout The layout, or null for the default.
   * @returns {Promise<string | null>} The file's text now, or null in the demo.
   * @throws {Error} When the file can't be read or changed on disk meanwhile.
   */
  async writeLayout(key, layout) {
    if (this.demo) {
      const next = withDashboardLayout({ dashboards: this.config.dashboards }, OVERVIEW, key, layout);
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
    const next = withDashboardLayout(raw ?? {}, OVERVIEW, key, layout);
    const written = await saveSettings(next, text);
    this.settingsSaved(normalizeConfig(next), written, { layout: true });
    return written;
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
      return IconButton(
        `${prefix}-pin-${item.repo}#${item.number}`,
        ICONS.pin,
        (cx) => {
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
        {
          tooltip: pinned ? "Unpin from Today" : "Pin to Today",
          color: pinned ? theme().accent : undefined,
          label: pinned ? "Unpin" : "Pin",
        },
      );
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
      openSettings: (cx) => this.openSettings({}, cx),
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
   * @returns {void}
   */
  pickWidgetMilestone(scope, widget, pick, cx) {
    this.pickerOpen = null;
    if (widget.source?.pick !== undefined) {
      const value = pick === null ? "next" : pick;
      cx.spawn(async (cx) => {
        try {
          const { widget: saved } = await this.updateSavedWidget(scope, widget.id, (each) =>
            withSourceField(each, "pick", value),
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

  /** Shows one of the tabs and remembers it for this copy. */
  selectTab(tab, cx) {
    this.tab = tab;
    if (tab === TABS.herds) this.watchHerds(cx);
    if (this.demo) return cx.notify();
    try {
      localStorage.setItem(TAB_KEY, tab);
    } catch (error) {
      console.log(`alp: tab not remembered: ${error}`);
    }
    cx.notify();
  }

  /**
   * The views as underlined tabs, each with its icon: Overview (a grid), Board (columns) and Herds.
   * @param {object} t The theme.
   * @param {boolean} [names] Whether each tab shows its name; without, the icon alone and the
   *   name as its tooltip (a narrow tab).
   * @returns {object} The row of tabs.
   */
  tabs(t, names = true) {
    const tab = (name) => {
      const on = this.tab === name;
      return (
        h_flex()
          .id(`tab-${name}`)
          .h(34)
          .px(4)
          .gap(6)
          .items_center()
          .border_b_2()
          .border_color(on ? t.accent : "#00000000")
          .text_size(12.5)
          .font_medium()
          .cursor_pointer()
          .text_color(on ? t.foreground : t.muted)
          .hover((style) => style.text_color(t.foreground))
          .on_click((_event, cx) => this.selectTab(name, cx))
          // The icon takes the label's color, dim when the view isn't shown.
          .child(svg(VIEW_ICONS[name]).size(13).flex_none())
          .when(names, (el) => el.child(VIEW_NAMES[name]))
          .when(!names, (el) => el.tooltip(VIEW_NAMES[name]))
      );
    };
    return h_flex()
      .flex_none()
      .gap(14)
      .items_center()
      .child(tab(TABS.dashboard))
      .child(tab(TABS.board))
      .child(tab(TABS.herds));
  }

  /**
   * "Updated 3h ago · Refresh" as one button: orange once the data is over 2 hours old.
   * @param {object} t The theme.
   * @param {number | null | undefined} fetchedAt When the shown view's data was read.
   * @param {boolean} busy Whether a read runs now.
   * @param {(cx: object) => void} onRefresh Reads again.
   * @param {boolean} [showWhen] Whether "Updated 3h ago ·" shows; without (a narrow tab), it is
   *   the tooltip.
   * @returns {object} The button.
   */
  updated(t, fetchedAt, busy, onRefresh, showWhen = true) {
    const age = fetchedAt ? Date.now() - fetchedAt : null;
    const stale = age != null && age > STALE_AFTER;
    const when = age == null ? null : age < 60000 ? "Updated just now" : `Updated ${ago(age)} ago`;
    return h_flex()
      .id("refresh")
      .flex_none()
      .h(24)
      .px(6)
      .gap(4)
      .items_center()
      .rounded(5)
      .text_size(11.5)
      .cursor_pointer()
      .hover((style) => style.bg(t.hover))
      .on_click((_event, cx) => {
        if (!busy) onRefresh(cx);
      })
      .when(Boolean(when) && !busy && showWhen, (el) =>
        el.child(
          div()
            .text_color(stale ? warningColor(t) : t.dim)
            .child(`${when} ·`),
        ),
      )
      .child(
        div()
          .font_medium()
          // Without "Updated 3h ago", Refresh itself turns orange when the data is old.
          .text_color(stale && !busy && !showWhen ? warningColor(t) : t.accent)
          .child(busy ? "Refreshing…" : "Refresh"),
      )
      .when(stale && !busy, (el) =>
        el.tooltip(`${showWhen ? "" : `${when}. `}Over 2 hours old: Refresh fetches it again`),
      )
      .when(!stale && !busy && Boolean(when) && !showWhen, (el) => el.tooltip(when));
  }

  /**
   * The Settings button: "Settings", or "Settings · 2 unsaved" in orange while Settings holds
   * edits not saved yet.
   * @param {object} t The theme.
   * @param {boolean} [label] Whether it shows its words; without (a narrow tab), the gear alone,
   *   orange with edits not saved.
   * @returns {object} The button.
   */
  settingsButton(t, label = true) {
    const changes = this.settings.changeCount();
    const warn = warningColor(t);
    return h_flex()
      .id("open-settings")
      .flex_none()
      .h(24)
      .px(9)
      .gap(6)
      .items_center()
      .rounded(6)
      .border_1()
      .border_color(changes ? warn : t.border)
      .text_size(11.5)
      .text_color(t.foreground)
      .cursor_pointer()
      .hover((style) => style.bg(t.hover))
      .on_click((_event, cx) => this.openSettings({}, cx))
      .child(
        svg(ICONS.settings)
          .size(12)
          .flex_none()
          .text_color(changes && !label ? warn : t.muted),
      )
      .when(label, (el) => el.child("Settings"))
      .when(label && changes > 0, (el) => el.child(div().text_color(warn).child(`· ${changes} unsaved`)))
      .tooltip(changes ? "Settings, with your edits not saved yet" : "Alp settings");
  }

  /**
   * The header. In a view: the llama and "Alp", the views as underlined tabs, "Updated · Refresh" and
   * Settings; a narrow tab drops their words before it cuts off a button. On Herds, Refresh reads
   * the sessions again; elsewhere it fetches from GitHub. With Settings in place: "Back to <view>"
   * and "Alp settings". The settings copy shows its title alone.
   * @param {object} t The theme.
   * @returns {object} The header row.
   */
  header(t) {
    const title = (text) => div().text_size(18).font_semibold().text_color(t.foreground).child(text);
    if (this.tab === TABS.settings) {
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
          h_flex()
            .id("settings-back")
            .flex_none()
            .h(26)
            .pl(7)
            .pr(10)
            .gap(6)
            .items_center()
            .rounded(6)
            .bg(t.hover)
            .text_size(12.5)
            .text_color(t.foreground)
            .cursor_pointer()
            .hover((style) => style.bg(t.selected))
            .on_click((_event, cx) => this.closeSettings(cx))
            .child(div().text_color(t.muted).child("←"))
            .child(`Back to ${VIEW_NAMES[this.tab] ?? "Overview"}`),
        )
        .child(title("Alp settings"));
    }
    const herds = this.tab === TABS.herds;
    const fetchedAt = herds
      ? this.herds?.loadedAt
      : this.tab === TABS.board
        ? this.model?.fetchedAt
        : (this.fetchedAt ?? this.model?.fetchedAt);
    const busy = herds ? this.herdsLoading : this.loading;
    // A narrow tab drops words before it cuts off a button: first "Updated 3m ago ·" (its
    // tooltip keeps it), then Settings' label, then the views' names.
    const room = this.width / (Number(settings().zoom) || 1) - 36;
    const fit = { when: room >= HEADER_FULL, settingsLabel: room >= HEADER_NO_WHEN, viewNames: room >= HEADER_ICONS };
    return h_flex()
      .items_center()
      .gap(18)
      .border_b_1()
      .border_color(t.border)
      .child(
        h_flex().flex_none().items_center().gap(9).child(image(ICONS.llama).size(30).flex_none()).child(title("Alp")),
      )
      .child(this.tabs(t, fit.viewNames))
      .child(div().flex_1())
      .child(
        h_flex()
          .min_w(0)
          .items_center()
          .gap(8)
          .child(this.updated(t, fetchedAt, busy, (cx) => (herds ? this.reloadHerds(cx) : this.refresh(cx)), fit.when))
          .child(this.settingsButton(t, fit.settingsLabel)),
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
    const options = board ? [] : [{ name: ALL_REPOS, label: "All repos", ws: null }];
    for (const ws of workspaces) options.push({ name: ws.name, label: ws.name, ws });
    const open = this.pickerOpen === key;
    const trigger = h_flex()
      .id(`ws-pick-${key}`)
      .h(28)
      .px(10)
      .gap(8)
      .items_center()
      .rounded(7)
      .border_1()
      .border_color(open ? t.accent : t.border)
      .bg(t.background)
      .cursor_pointer()
      .hover((style) => style.border_color(t.input))
      .on_click((_event, cx) => {
        // A press here while open already closed the list (outside it): don't open it again.
        const justClosed = Date.now() - (this.pickerClosedAt ?? 0) < 400;
        this.pickerOpen = open || justClosed ? null : key;
        cx.notify();
      })
      .text_size(12)
      .text_color(t.foreground)
      .child(shown?.name ?? "All repos")
      .child(div().text_size(11.5).text_color(t.dim).child("▾"));
    const list = v_flex()
      .id(`ws-list-${key}`)
      .mt(32)
      .min_w(240)
      .p(4)
      .gap(2)
      .rounded(8)
      .border_1()
      .border_color(t.border)
      .bg(t.background)
      .shadow_lg()
      .on_mouse_down_out((_event, cx) => {
        if (this.pickerOpen !== key) return;
        this.pickerOpen = null;
        this.pickerClosedAt = Date.now();
        cx.notify();
      })
      .children(
        options.map((option) =>
          v_flex()
            .id(`ws-${key}-${option.name || "all"}`)
            .px(8)
            .py(5)
            .rounded(5)
            .cursor_pointer()
            .hover((style) => style.bg(t.hover))
            .when(option.name === shownName, (el) => el.bg(t.selected))
            .on_click((_event, cx) => {
              this.pickerOpen = null;
              this.selectWorkspace(option.name, cx);
            })
            .child(
              div()
                .text_size(12)
                .text_color(option.name === shownName ? t.accent : t.foreground)
                .child(option.label),
            )
            .child(div().text_size(11.5).text_color(t.dim).child(scopeLine(option.ws))),
        ),
      );
    return h_flex()
      .gap(10)
      .items_center()
      .child(div().text_size(12).text_color(t.dim).child("Workspace"))
      .child(open ? Popup.new(`ws-popup-${key}`, trigger).anchor("top_left").content(list) : trigger);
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
      .child(div().text_size(12).text_color(t.dim).child(text))
      .child(
        div().text_size(12).font_medium().text_color(t.accent).child(LinkLabel(ICONS.settings, "Open Settings →")),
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
    if (this.inSettings || this.tab === TABS.settings) this.settings.addWorkspace(cx, { picker });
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
            div().text_size(13).font_semibold().text_color(t.foreground).child("This is every repo you can reach."),
          )
          .child(
            div()
              .text_size(12)
              .text_color(t.muted)
              .child("Add a workspace to see one team's board, bugs and milestones."),
          ),
      )
      .child(
        h_flex()
          .id("first-run-add")
          .flex_none()
          .h(28)
          .px(12)
          .items_center()
          .rounded(6)
          .bg(t.accent)
          .text_size(12)
          .font_semibold()
          .text_color(t.accent_foreground ?? t.background)
          .cursor_pointer()
          .hover((style) => style.opacity(0.85))
          .on_click((_event, cx) => this.addWorkspace({ picker: "ws-repo" }, cx))
          .child(LinkLabel(ICONS.settings, "Add a workspace")),
      )
      .child(
        TextButton("first-run-dismiss", "Not now", dismiss, {
          tooltip: "Hide this; Settings adds a workspace any time",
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
   * The Board tab: the shown workspace's board, or the first workspace with a board when the
   * shown one has none. It downloads the avatars its cards lack, then draws them. With no board
   * anywhere, an "Add a board" button that opens Settings at a board picker.
   * @param {object} model The fetched model.
   * @param {object} cx The render's context.
   * @returns {object} The tab's content.
   */
  board(model, cx) {
    const state = this.boardState;
    const { boards, ws } = state.workspace();
    if (!ws) return NoBoard((cx) => this.addBoard(cx));
    const t = theme();
    const switcher = this.workspaceSwitch(t, { boards, shown: ws.name });
    const wsModel = model.workspaces?.[ws.name];
    const people = (wsModel?.boardView?.items ?? []).flatMap((item) => item.assignees);
    if (this.avatars.missing(people).length) {
      cx.spawn(async (cx) => {
        await this.avatars.load(people);
        cx.notify();
      });
    }
    return v_flex()
      .gap(14)
      .when(Boolean(switcher), (el) => el.child(switcher))
      .child(
        Board(ws, wsModel, {
          ...this.launchActions(),
          loading: this.loading,
          avatarPath: (login) => this.avatars.path(login),
          ...state.options(ws),
          pinFor: (prefix) => this.pinFor(prefix),
        }),
      );
  }

  /**
   * Turns the shown layout's edit mode on: a draft of it to change, the keyboard on its first
   * widget. Given a widget, its settings open too (a widget missing its source or workspace).
   * @param {object} cx The context.
   * @param {{ settingsFor?: string }} [options] The widget whose settings open.
   * @returns {void}
   */
  startEdit(cx, { settingsFor } = {}) {
    if (!this.config) return;
    const scope = this.shownWorkspace() ?? ALL_SCOPE;
    const draft = layoutFor(this.config, OVERVIEW, scope).map((widget) => ({ ...widget }));
    this.edit = {
      key: scopeKey(scope),
      scope,
      draft,
      start: JSON.stringify(draft),
      prev: null,
      newId: null,
      undo: null,
      add: null,
      settings: null,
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
    if (removed) edit.undo = { note: `Removed ${widgetName(removed)}`, layout: edit.prev };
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
   * land under everything, below the fold). Its source fetches as it shows. A widget that needs a
   * workspace picked (on All repos) or a search set opens its settings.
   * @param {object} widget The widget, not placed yet and without an id.
   * @param {object} cx The context.
   * @returns {void}
   */
  addWidget(widget, cx) {
    const edit = this.edit;
    if (!edit) return;
    const id = newWidgetId(edit.draft);
    const before = edit.draft;
    edit.draft = place(before, { ...widget, id }, COLUMNS.wide, { free: true });
    edit.prev = before;
    edit.newId = id;
    edit.undo = { note: `Added ${widgetName(widget)}`, layout: before };
    this.reveal = { id, phase: "measure" };
    const added = edit.draft.find((each) => each.id === id);
    if (added && needsSettings(added, edit.scope, this.config)) this.openWidgetSettings(id, cx);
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
    if (JSON.stringify(layout) === edit.start) {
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
        await this.writeLayout(edit.key, layout);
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
        await this.writeLayout(edit.key, null);
        const draft = layoutFor(this.config, OVERVIEW, edit.scope).map((widget) => ({ ...widget }));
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
   * @returns {void}
   */
  openWidgetSettings(id, cx) {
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
    if (limits) next = resize(next, widget.id, widget.w, widget.h, COLUMNS.wide, limits, { free: true });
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
    edit.draft = edit.draft.map((widget) => (widget.id === id ? withName(widget, name) : widget));
    edit.renaming = null;
    cx.notify();
  }

  /**
   * What every widget is drawn with (widgets.js `WidgetContext`): the settings, the shown
   * workspace, pins, Claude, the filter icon, the Milestone dropdown, the Repos switch and Today.
   * @param {"*" | object} scope The layout's scope.
   * @returns {object} The context.
   */
  widgetContext(scope) {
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
      filter: (widget) => this.widgetFilterIcon(scope, widget),
      avatarPath: (login) => this.avatars.path(login),
      milestone: {
        pick: (widget) => (widget.source?.pick !== undefined ? undefined : this.rememberedPick(widget, scope)),
        menuOpen: (widget) => this.pickerOpen === `ms-${widget.id}`,
        onToggleMenu: (widget, cx) => this.toggleMenu(`ms-${widget.id}`, cx),
        onCloseMenu: (widget, cx) => this.closeMenu(`ms-${widget.id}`, cx),
        onPick: (widget, pick, cx) => this.pickWidgetMilestone(scope, widget, pick, cx),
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
   * The workspace row in view mode: the workspace switch (when there are workspaces), then Edit.
   * @param {object} t The theme.
   * @returns {object} The row.
   */
  workspaceRow(t) {
    const switcher = this.workspaceSwitch(t);
    return h_flex()
      .w_full()
      .items_center()
      .gap(10)
      .when(Boolean(switcher), (el) => el.child(switcher))
      .child(div().flex_1())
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
      });
    }
    if (edit.add) {
      return AddWidgetPanel({
        id: `dash-add-${this.copyId}`,
        t,
        layout,
        scope: edit.scope,
        config: this.config,
        open: edit.add.open,
        query: edit.add.query,
        onQuery: (text, cx) => {
          edit.add.query = text;
          cx.notify();
        },
        onToggleType: (type, cx) => {
          edit.add.open = edit.add.open === type ? null : type;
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
   * The edit pane: Add widget or a widget's settings (`editPanel`) in a column at the right of
   * Alp's content, from under the header to the bottom of the tab. It scrolls on its own, not with
   * the grid. Beside the grid on a wide tab; on a narrow one it lies over the grid's right side,
   * so the grid keeps its width.
   * @param {object} t The theme.
   * @returns {object | null} The pane, or null when edit mode shows no panel.
   */
  editPane(t) {
    const edit = this.edit;
    if (!edit || this.tab !== TABS.dashboard || edit.key !== scopeKey(this.shownWorkspace() ?? ALL_SCOPE)) return null;
    const panel = this.editPanel(t, edit.draft);
    if (!panel) return null;
    const over = this.width < WIDE;
    return (
      v_flex()
        .id("dash-pane")
        .flex_none()
        .w(Math.min(PANE_WIDTH, this.width / (Number(settings().zoom) || 1)))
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
   * panel: the rename field, then a widget's settings, then Add widget. It never throws edits away.
   * @param {object} event The key event.
   * @param {object} cx The event's context.
   * @returns {void}
   */
  editEscape(event, cx) {
    if (event.key !== "escape" || !this.edit) return;
    const open = this.edit;
    if (open.renaming) open.renaming = null;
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
   * The Overview: the workspace row (the switch and Edit) or, in edit mode, the edit bar; the
   * first run's card and GitHub's errors; then the shown layout's widgets on the grid. In edit
   * mode Add widget and a widget's settings open in the edit pane (`editPane`), not here.
   * @param {object} config The settings.
   * @param {boolean} wide Whether the grid has room for 4 columns (the edit pane's width taken off).
   * @param {object} cx The render's context, to fetch what the shown widgets lack.
   * @returns {object} The tab's content.
   */
  dashboard(config, wide, cx) {
    const t = theme();
    const ws = this.shownWorkspace();
    const scope = ws ?? ALL_SCOPE;
    const key = scopeKey(scope);
    const edit = this.edit?.key === key ? this.edit : null;
    const layout = edit ? edit.draft : layoutFor(config, OVERVIEW, scope);
    const specs = this.layoutSpecs(layout, scope, config);
    this.ensureFetched(specs, cx);
    this.loadAvatars(specs, cx);
    const ctx = this.widgetContext(scope);
    const props = {
      id: "dash",
      layout,
      editing: Boolean(edit),
      wide,
      title: "Overview",
      subtitle: ws ? ws.name : "All repos",
      renderWidget: (widget, size) => this.drawWidget(widget, size, scope, ctx),
      contentRows: (widget, { w }) => contentRows(widget, this.resultOf(widget, scope), w, ctx),
      newId: edit?.newId ?? null,
      undoNote: edit?.undo?.note ?? null,
      renaming: edit?.renaming ?? null,
      renameField: (widget) =>
        RenameField({
          id: `dash-rename-${this.copyId}-${widget.id}`,
          value: widgetName(widget),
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
        this.aboveGridHeight = size.height / (Number(settings().zoom) || 1);
      })
      .child(edit ? this.dashView.editBar(props) : this.workspaceRow(t));
    if (edit?.error) above = above.child(Note(`Not saved: ${edit.error}`, t.blocked));
    if (this.layoutError) above = above.child(Note(`Not saved: ${this.layoutError}`, t.blocked));
    if (!ws) {
      const firstRun = this.firstRunCard(t);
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
   * Fetches again when the shown data is over 2 hours old: on open, or when Alp shows again after
   * a while. Once per fetch time, so a failed fetch is not retried on every draw.
   * @param {object} cx The context.
   * @returns {void}
   */
  fetchIfStale(cx) {
    if (this.demo || this.loading || this.tab === TABS.settings || this.tab === TABS.herds) return;
    const fetchedAt = this.tab === TABS.board ? this.model?.fetchedAt : this.fetchedAt;
    if (!fetchedAt || Date.now() - fetchedAt <= STALE_AFTER || this.staleFetchFor === fetchedAt) return;
    if (window()?.visible === false) return;
    this.staleFetchFor = fetchedAt;
    this.refreshSoon(cx);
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
    if (this.tab !== TABS.board || !state.toast) return null;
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
    if (!this.edit || this.tab !== TABS.dashboard || !this.edit.draft.some((widget) => widget.id === reveal.id)) {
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
    const screen = this.height / (Number(settings().zoom) || 1);
    return { top, height: Math.max(40, Math.min(box.height, screen - 80)) };
  }

  /**
   * Draws the header and the shown view, or Settings in place of it. Settings scrolls only its
   * page: the header, its side list and its save bar stay put. The Board's toast after a move
   * floats over the scroll area (`toastOverlay`).
   * @param {object} cx The render's context.
   * @returns {object} The tab.
   */
  render(cx) {
    if (this.dialog) return this.dialog.render(cx);
    this.runQueued(cx);
    this.syncFocus(cx);
    this.syncSettings(cx);
    this.syncOpenSettings(cx);
    this.fetchIfStale(cx);
    const t = theme();
    // In the Overview's edit mode the header stays over the page, and the edit pane runs beside it
    // (`editPane`): the grid gets the width the pane leaves.
    const editing = this.tab === TABS.dashboard && Boolean(this.edit);
    const pane = editing ? this.editPane(t) : null;
    // The tab's own width picks the columns: the pane narrows the grid but doesn't reflow it.
    const wide = this.width >= WIDE;
    const config = this.config;
    const model = this.model;
    const root = v_flex()
      .id("alp")
      .relative()
      .size_full()
      .bg(t.canvas)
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
    if (this.tab === TABS.settings || this.inSettings) {
      return root
        .child(
          div()
            .flex_none()
            .px(18)
            .pt(18)
            .pb(this.inSettings ? 0 : 10)
            .child(this.header(t)),
        )
        .child(this.settingsView(cx));
    }
    const page = v_flex().id("alp-page").size_full().overflow_y_scrollbar().track_scroll(this.scroll);
    // The Herds canvas in full tab hides the header too: the canvas takes the whole tab.
    const fullCanvas = this.tab === TABS.herds && this.herdsCanvas.full;
    const header = div()
      .id("alp-header")
      .w_full()
      .on_size_change((size) => {
        this.headerHeight = size.height / (Number(settings().zoom) || 1);
      })
      .child(this.header(t));
    let content = v_flex()
      .w_full()
      .p(18)
      .gap(14)
      .when(editing, (el) => el.pt(0))
      .when(!fullCanvas && !editing, (el) => el.child(header));
    if (this.tab === TABS.herds) {
      if (this.herdsFailure) content = content.child(Note(`Reading sessions failed: ${this.herdsFailure}`, t.blocked));
      content = content.child(
        Herds(this.herds, {
          model: this.herds,
          loading: this.herdsLoading,
          picking: this.picking,
          pick: (sessionId, cx) => {
            this.picking = sessionId;
            cx.notify();
          },
          link: (sessionId, address, cx) => this.linkTab(sessionId, address, cx),
          expandedAgents: this.expandedAgents,
          toggleAgents: (sessionId, cx) => this.toggleAgents(sessionId, cx),
          canvas: this.herdsCanvas,
          // The map takes the room under the header and the Herds toolbar (the tab's padding,
          // the header, the card's padding, the toolbar and the gaps); in full tab, all the room
          // under the toolbar. Herds takes the key's row off both while the key shows. The size
          // comes in px at the app's zoom; heights take unzoomed px.
          canvasHeight: Math.max(260, this.height / (settings().zoom || 1) - 36 - 32 - 14 - 28 - 26 - 12),
          fullHeight: Math.max(300, this.height / (settings().zoom || 1) - 36 - 26 - 12),
        }),
      );
    } else {
      if (this.configError) {
        content = content.child(
          Card(
            "settings",
            "Settings",
            [
              TextButton("open-settings-card", "Open Settings", (cx) => this.openSettings({}, cx), {
                icon: ICONS.settings,
              }),
            ],
            Note(this.configError, t.blocked),
          ),
        );
      }
      if (this.failure) content = content.child(Note(`Refresh failed: ${this.failure}`, t.blocked));
      // The Overview draws from the settings at once (each widget says it's loading); the Board
      // needs the boards fetched.
      if (!config || (this.tab === TABS.board && !model)) {
        if (!this.configError) content = content.child(Note(this.loading ? "Loading from GitHub…" : "No data yet."));
      } else {
        content = content.child(this.tab === TABS.board ? this.board(model, cx) : this.dashboard(config, wide, cx));
      }
    }
    const toast = this.toastOverlay(t);
    const anchor = this.revealAnchor(cx);
    const scrolled = page
      .child(content)
      // The page's second child, which `revealAnchor` scrolls to: where the new widget is.
      .when(Boolean(anchor), (el) => el.child(div().absolute().left(0).top(anchor.top).w(1).h(anchor.height)));
    if (editing) {
      return root.child(div().flex_none().px(18).pt(18).pb(14).child(header)).child(
        h_flex()
          .relative()
          .flex_1()
          .min_h(0)
          .w_full()
          .child(scrolled.flex_1().min_w(0))
          .when(Boolean(pane), (el) => el.child(pane)),
      );
    }
    return root.child(scrolled).when(Boolean(toast), (el) => el.child(toast));
  }
}
