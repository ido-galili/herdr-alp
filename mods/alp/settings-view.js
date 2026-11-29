// The Settings tab: every setting in ~/.config/alp/settings.json as a form, with the choices
// read from GitHub (your repositories, boards, a board's statuses and fields) and from your disk
// (local clones). Edits stay in a draft until Save.
//
// A side list picks the page: You (GitHub, Agents, Files), then a page per workspace, then
// Alp's Views and Updates (updates-view.js). GitHub and Agents have tabs inside them, drawn like
// the view bar (`tabStrip`): GitHub's Repositories (the repos in scope), Local folders (where
// they are cloned) and Filters (the saved-filter library), Agents' Claude (the prompts its
// buttons type). Each page remembers its tab on this computer. A workspace's page holds its repository, its board and the board's fields: what
// each widget lists is in the widget's own settings, and each Board view's filter is the view's.
// The save bar stays at the bottom, under the page, which scrolls; Updates has no settings to
// save, so it has none.
//
// Views lists the Alp tab's views (the view bar in the header adds, renames, reorders and deletes
// them, and saves at once) and has Restore default views, which puts back any starting view you
// deleted: a change to the draft, saved with the save bar like every other page's.
//
// GitHub › Filters (DashFilters) lists Alp's filters, then yours, each with what it returns, how
// many widgets use it, Edit (filter-editor.js, drawn in the page) and ⋯ (Rename, Duplicate,
// Remove), with Find a filter, + New filter and Restore default filters. Its changes are written
// at once, as the filter dialog and the view bar write theirs, through `filterHost` (main.js sets
// it): a filter is picked by widgets in layouts that are saved at once too, so it doesn't wait
// for the save bar.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, NumberInput } from "gpui-base";
import { pickFolder, theme } from "herdr";
import {
  AUTO_SAVE_DELAY_RANGE,
  DEFAULT_ISSUE_PROMPT,
  DEFAULT_PR_PROMPT,
  inScope,
  normalizeConfig,
  normalizeWorkspace,
  rememberWorkspaceNames,
  tildePath,
  withWorkspaceRenames,
} from "./config.js";
import { DEFAULT_PRIORITY_FIELD } from "./defaults.js";
import { FilterEditor } from "./filter-editor.js";
import { RETURNS_LABELS, settingsRows, withStored } from "./filter-picker.js";
import {
  allFilters,
  duplicateFilter,
  filterById,
  removeFilter,
  restoreDefaultFilters,
  saveFilter,
  uniqueFilterName,
  usedBy,
} from "./filters.js";
import { boardFields, discover, findClones, repoDetails, saveSettings } from "./settings-data.js";
import { Chip, ICONS, Note, TextButton, Toggle, pressOnKey, statusColor, warningColor } from "./ui.js";
import { BAR } from "./view-bar-model.js";
import { UpdatesPage } from "./updates-view.js";
import { LAYOUTS, missingStartingViews, normalizeViews, restoreDefaultViews } from "./views.js";

/** A deep copy of plain JSON data. */
const copy = (value) => JSON.parse(JSON.stringify(value));

/** How many options an open dropdown lists before asking you to type to narrow it. */
const PICKER_ROWS = 8;

/** A tab's height in a page's tab strip, as the view bar's. */
const TAB_H = 34;

/** Where each page's tab is remembered, per copy: a JSON object of page key to tab key. */
const TABS_KEY = "alp.settingsTabs";

/**
 * The text fields: which part of the settings each one edits. `account` fields edit the
 * account; `workspace` fields edit the workspace shown; `files` fields edit the Files section;
 * `ui` fields are the form's own.
 */
const FIELDS = {
  issuePrompt: {
    scope: "account",
    placeholder: "Empty: no Claude button on issues",
    get: (account) => account.launch.issue,
    set: (account, value) => (account.launch.issue = value),
  },
  prPrompt: {
    scope: "account",
    placeholder: "Empty: no Claude button on PRs",
    get: (account) => account.launch.pr,
    set: (account, value) => (account.launch.pr = value),
  },
  name: {
    scope: "workspace",
    placeholder: "Shown on the Overview switch",
    get: (ws) => ws.name,
    set: (ws, value) => (ws.name = value),
  },
  priorityField: {
    scope: "workspace",
    placeholder: DEFAULT_PRIORITY_FIELD,
    get: (ws) => ws.priorityField ?? DEFAULT_PRIORITY_FIELD,
    set: (ws, value) => (ws.priorityField = value.trim() || DEFAULT_PRIORITY_FIELD),
  },
  autoSaveDelay: {
    scope: "files",
    get: (files) => String(files.autoSaveDelay),
    set: (files, value) => {
      const delay = Number.parseInt(value, 10);
      if (Number.isFinite(delay)) files.autoSaveDelay = delay;
    },
  },
  filter: { scope: "ui", placeholder: "Filter" },
  filterFind: { scope: "ui", placeholder: "Find a filter" },
  filterRename: { scope: "ui", placeholder: "The filter's name" },
};

/** The side list's You pages, in order. */
const ACCOUNT_PAGES = [
  { key: "github", label: "GitHub" },
  { key: "agents", label: "Agents" },
  { key: "files", label: "Files" },
];

/**
 * The tabs inside a page, by the page's key, in order: each `{ key, label, icon }`. A page
 * without tabs isn't here; another tab is one more entry (and its case in `pageParts`).
 */
const PAGE_TABS = {
  github: [
    { key: "repos", label: "Repositories", icon: ICONS.github },
    { key: "folders", label: "Local folders", icon: ICONS.folder },
    { key: "filters", label: "Filters", icon: ICONS.filter },
  ],
  agents: [{ key: "claude", label: "Claude", icon: ICONS.claude }],
};

/** The pages of earlier Alps, by their key: the page and tab they are now. */
const MOVED_PAGES = {
  folders: ["github", "folders"],
  claude: ["agents", "claude"],
  filters: ["github", "filters"],
};

/**
 * The tab each page showed last in this copy, from localStorage.
 * @returns {Record<string, string>} Tab keys by page key; empty when none is remembered.
 */
function rememberedTabs() {
  try {
    const tabs = JSON.parse(localStorage.getItem(TABS_KEY) ?? "{}");
    return tabs && typeof tabs === "object" && !Array.isArray(tabs) ? tabs : {};
  } catch (error) {
    console.log(`alp: Settings' tabs not read: ${error}`);
    return {};
  }
}

/** The Files editor's auto save choices, as the Files page offers them. */
const AUTO_SAVE_CHOICES = [
  { value: "off", label: "Off", tooltip: "Save with Ctrl+S or the Save button" },
  { value: "afterDelay", label: "After a delay", tooltip: "Save a moment after you stop typing" },
  { value: "onFocusChange", label: "When you leave the file", tooltip: "Save when you click away or switch files" },
];

/**
 * A count and its word, plural when the count is not one.
 * @param {number} count How many.
 * @param {string} word The word, singular.
 * @param {string} [plural] The plural, when it is not the word and "s".
 * @returns {string} Such as "2 labels".
 */
const counted = (count, word, plural = `${word}s`) => `${count} ${count === 1 ? word : plural}`;

/** A board's key in the caches: "owner#number". */
const boardKey = (board) => `${board.owner}#${board.number}`;

/**
 * How many settings differ between two versions: each changed value counts once. Objects and
 * lists of objects of the same length are compared field by field; any other list counts as one.
 * @param {unknown} a One version.
 * @param {unknown} b The other.
 * @returns {number} The number of values that differ.
 */
function countChanges(a, b) {
  if (JSON.stringify(a) === JSON.stringify(b)) return 0;
  const plain = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  if (plain(a) && plain(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].reduce((sum, key) => sum + countChanges(a[key], b[key]), 0);
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every(plain)) {
    return a.reduce((sum, item, index) => sum + countChanges(item, b[index]), 0);
  }
  return 1;
}

export class SettingsForm {
  /**
   * Creates the form's text fields. Call from `init`: text state needs a live host call.
   * @param {(cx: object) => void} onSaved Called after the file is written.
   */
  constructor(onSaved) {
    this.onSaved = onSaved;
    /** The demo data the form shows instead of GitHub and the disk, or null. */
    this.demo = null;
    this.inputs = {};
    for (const [key, field] of Object.entries(FIELDS)) {
      const input = InputState.new({ placeholder: field.placeholder ?? "" });
      input.on("change", (_event, cx) => {
        this.fromInput(key);
        cx.notify();
      });
      this.inputs[key] = input;
    }
    this.inputs.filterRename.on("submit", (_event, cx) => this.commitRename(cx));
    // The delay is a number field: it steps by 100 ms and clamps to the range on blur.
    this.inputs.autoSaveDelay.set_step(100);
    this.inputs.autoSaveDelay.set_min(AUTO_SAVE_DELAY_RANGE.min);
    this.inputs.autoSaveDelay.set_max(AUTO_SAVE_DELAY_RANGE.max);
    this.draft = null;
    this.saved = null;
    this.snapshot = null;
    this.wsIndex = 0;
    this.open = null;
    this.discovery = null;
    this.discovering = false;
    this.discoverError = null;
    this.details = {};
    this.fields = {};
    this.clones = null;
    this.guessFor = null;
    this.saving = false;
    this.message = null;
    this.removeArmed = false;
    /** The page shown: one of ACCOUNT_PAGES' keys, "workspace" for the workspace at `wsIndex`, "views" or "updates". */
    this.page = "github";
    /** The Updates page, which edits no settings: it has its own buttons and no save bar. */
    this.updates = new UpdatesPage();
    /** The tab each page with tabs shows (`PAGE_TABS`), by the page's key, as this copy last left it. */
    this.tabs = rememberedTabs();
    /** Set when the page changes, so the view scrolls it back to its top. */
    this.scrollTop = false;
    /**
     * Where GitHub › Filters reads and writes the saved filters, set by main.js: `stored()`,
     * `config()` (for Used by) and `write(stored, { dashboards?, views? })`, which writes at once.
     */
    this.filterHost = null;
    /** The filter editor open on GitHub › Filters, or null. */
    this.filterEditor = null;
    /** The filter being renamed in its row, by id, or null. */
    this.renamingFilter = null;
    /** A line over the Filters list after a change (`{ text, undo? }`), Undo putting the stored list back. */
    this.filterNote = null;
  }

  /**
   * Starts editing a copy of the settings.
   * @param {object} config The settings as loaded.
   * @param {string | null} text The file's text as read, written back over on Save.
   */
  load(config, text) {
    this.draft = copy(config);
    // A workspace renamed here takes its dashboard layouts along on Save.
    rememberWorkspaceNames(this.draft.workspaces);
    this.saved = JSON.stringify(config);
    this.snapshot = text;
    this.wsIndex = Math.min(this.wsIndex, Math.max(0, config.workspaces.length - 1));
    if (this.page === "workspace" && !config.workspaces.length) this.page = "github";
    this.removeArmed = false;
    this.syncInputs();
  }

  /** Whether there is a draft to edit. */
  ready() {
    return Boolean(this.draft);
  }

  /**
   * Takes views and dashboard layouts this copy just wrote outside the form (the view bar, a
   * widget's filter, edit mode's Done): with no edits pending, the form starts over from the
   * file; with edits, the draft and what it is compared with take the new views and layouts, and
   * the file's text, so those edits still save and the views aren't written back as they were.
   * @param {object} config The settings written (normalizeConfig).
   * @param {string | null} text The file's text now.
   * @returns {void}
   */
  takeWritten(config, text) {
    if (!this.dirty()) {
      this.load(config, text);
      return;
    }
    const written = copy(config);
    const saved = JSON.parse(this.saved);
    for (const target of [this.draft, saved]) {
      target.dashboards = copy(written.dashboards ?? {});
      if ("views" in written) target.views = copy(written.views);
      else delete target.views;
      // Filters are written at once too (GitHub › Filters, a widget's Save as filter).
      if ("filters" in written) target.filters = copy(written.filters);
      else delete target.filters;
    }
    this.saved = JSON.stringify(saved);
    this.snapshot = text;
  }

  /** Whether the draft differs from the file. */
  dirty() {
    return Boolean(this.draft) && JSON.stringify(this.draft) !== this.saved;
  }

  /**
   * How many settings the draft changes, for "Settings · 2 unsaved".
   * @returns {number} 0 when nothing is unsaved; at least 1 when `dirty()`.
   */
  changeCount() {
    if (!this.dirty()) return 0;
    return Math.max(1, countChanges(this.draft, JSON.parse(this.saved)));
  }

  /**
   * Shows a workspace's page by its name, and optionally opens one of its dropdowns, such as the
   * board picker ("ws-board"). Unsaved edits stay.
   * @param {string} name The workspace's name.
   * @param {{ picker?: string }} [options] The dropdown to open.
   * @returns {boolean} Whether the draft has that workspace.
   */
  showWorkspace(name, { picker } = {}) {
    const index = this.draft?.workspaces.findIndex((ws) => ws.name === name) ?? -1;
    if (index < 0) return false;
    this.turnTo("workspace", index);
    this.open = picker ?? null;
    return true;
  }

  /**
   * Turns to a page, closing any dropdown and filter editor, and scrolls it to its top.
   * @param {string} page One of ACCOUNT_PAGES' keys, or "workspace".
   * @param {number} [index] The workspace's index, for "workspace".
   * @returns {void}
   */
  turnTo(page, index = this.wsIndex) {
    this.page = page;
    this.wsIndex = index;
    this.open = null;
    this.removeArmed = false;
    this.scrollTop = true;
    this.inputs.filter.set_value("");
    this.closeFilterEditor(null);
    this.renamingFilter = null;
    if (this.draft) this.syncInputs();
  }

  /**
   * Shows one of the You pages, on one of its tabs when `tab` names one, else on the tab it
   * showed last. A page of an earlier Alp ("folders", "claude", "filters") shows the page and tab
   * it is now.
   * @param {string} page One of ACCOUNT_PAGES' keys, "views" or "updates".
   * @param {object} [cx] The context, to redraw.
   * @param {string} [tab] One of the page's tabs (`PAGE_TABS`).
   * @returns {void}
   */
  showPage(page, cx, tab) {
    const [now, moved] = MOVED_PAGES[page] ?? [page, tab];
    this.turnTo(now);
    if (moved) this.pickTab(now, moved);
    cx?.notify();
  }

  /**
   * The tab a page shows: the one picked last, else its first. Null for a page without tabs.
   * @param {string} page The page's key.
   * @returns {string | null}
   */
  tabOf(page) {
    const tabs = PAGE_TABS[page];
    if (!tabs) return null;
    return tabs.some((tab) => tab.key === this.tabs[page]) ? this.tabs[page] : tabs[0].key;
  }

  /**
   * Shows one of a page's tabs and remembers it for this copy.
   * @param {string} page The page's key.
   * @param {string} tab The tab's key.
   * @returns {void}
   */
  pickTab(page, tab) {
    if (!PAGE_TABS[page]?.some((each) => each.key === tab)) return;
    this.tabs = { ...this.tabs, [page]: tab };
    this.open = null;
    this.inputs.filter.set_value("");
    this.closeFilterEditor(null);
    try {
      localStorage.setItem(TABS_KEY, JSON.stringify(this.tabs));
    } catch (error) {
      console.log(`alp: Settings' tab not remembered: ${error}`);
    }
  }

  /** The workspace shown, or null on a You page. */
  workspace() {
    return this.page === "workspace" ? (this.draft?.workspaces[this.wsIndex] ?? null) : null;
  }

  /** Puts the draft's values in the text fields. */
  syncInputs() {
    const ws = this.workspace();
    for (const [key, field] of Object.entries(FIELDS)) {
      if (field.scope === "account") this.inputs[key].set_value(field.get(this.draft.account) ?? "");
      if (field.scope === "workspace") this.inputs[key].set_value(ws ? (field.get(ws) ?? "") : "");
      if (field.scope === "files") this.inputs[key].set_value(field.get(this.draft.files) ?? "");
    }
  }

  /** Copies one text field into the draft. */
  fromInput(key) {
    const field = FIELDS[key];
    if (!this.draft || field.scope === "ui") return;
    const value = this.inputs[key].value();
    if (field.scope === "account") field.set(this.draft.account, value);
    if (field.scope === "files") field.set(this.draft.files, value);
    const ws = this.workspace();
    if (field.scope === "workspace" && ws) field.set(ws, value);
  }

  /**
   * Shows a workspace's page.
   * @param {number} index The workspace's index in the draft.
   * @param {object} cx The context, to redraw.
   * @returns {void}
   */
  selectWorkspace(index, cx) {
    this.turnTo("workspace", index);
    cx.notify();
  }

  /**
   * Adds an empty workspace and shows its page, with one of its dropdowns open when `picker`
   * names one.
   * @param {object} cx The context, to redraw.
   * @param {{ picker?: string }} [options] The dropdown to open, such as "ws-repo".
   * @returns {void}
   */
  addWorkspace(cx, { picker } = {}) {
    if (!this.draft) return;
    this.draft.workspaces.push(normalizeWorkspace({ name: `Workspace ${this.draft.workspaces.length + 1}` }));
    this.selectWorkspace(this.draft.workspaces.length - 1, cx);
    this.open = picker ?? null;
  }

  /**
   * Removes the workspace shown, on the second click, then shows the one before it, or the
   * GitHub page when none is left.
   * @param {object} cx The context, to redraw.
   * @returns {void}
   */
  removeWorkspace(cx) {
    if (!this.removeArmed) {
      this.removeArmed = true;
      cx.notify();
      return;
    }
    this.draft.workspaces.splice(this.wsIndex, 1);
    if (this.draft.workspaces.length) this.selectWorkspace(Math.max(0, this.wsIndex - 1), cx);
    else this.showPage("github", cx);
  }

  /**
   * Starts the reads the form shows that have not run yet: your repositories and boards, your
   * clones, the shown workspace's repository details and board fields. Safe to call on every draw.
   */
  ensureLoaded(cx) {
    if (this.demo) return;
    if (!this.discovery && !this.discovering && !this.discoverError) this.rediscover(cx);
    const ws = this.workspace();
    if (ws?.repo && !this.details[ws.repo]) {
      const repo = ws.repo;
      this.details[repo] = { loading: true };
      cx.spawn(async (cx) => {
        try {
          this.details[repo] = await repoDetails(repo);
        } catch (error) {
          this.details[repo] = { error: String(error?.message ?? error), boards: [], workflows: [] };
        }
        cx.notify();
      });
    }
    if (ws?.board && !this.fields[boardKey(ws.board)]) {
      const key = boardKey(ws.board);
      const { owner, number } = ws.board;
      this.fields[key] = { loading: true };
      cx.spawn(async (cx) => {
        try {
          this.fields[key] = await boardFields(owner, number);
          this.fitBoard(key);
        } catch (error) {
          this.fields[key] = { error: String(error?.message ?? error) };
        }
        cx.notify();
      });
    }
  }

  /** Reads your repositories, boards and clones again. */
  rediscover(cx) {
    if (this.demo) return this.useDemo(this.demo, cx);
    this.discovering = true;
    this.discoverError = null;
    this.details = {};
    this.fields = {};
    cx.spawn(async (cx) => {
      const [discovery, clones] = await Promise.all([
        discover().catch((error) => {
          this.discoverError = String(error?.message ?? error);
          return null;
        }),
        findClones().catch(() => ({})),
      ]);
      this.discovery = discovery;
      this.clones = clones;
      this.discovering = false;
      cx.notify();
    });
  }

  /**
   * Fits the workspaces on a board to its fields once they are read: a status or iteration
   * field that is not on the board is replaced, and a board just picked takes its statuses.
   */
  fitBoard(key) {
    const fields = this.fields[key];
    for (const ws of this.draft?.workspaces ?? []) {
      if (!ws.board || boardKey(ws.board) !== key) continue;
      ws.board.title = fields.title;
      const selects = fields.selects.map((field) => field.name);
      if (!selects.includes(ws.board.statusField)) {
        ws.board.statusField = selects.includes("Status") ? "Status" : (selects[0] ?? "Status");
      }
      if (!fields.iterations.includes(ws.board.iterationField)) ws.board.iterationField = fields.iterations[0] ?? "";
      if (this.guessFor === key) this.useBoardStatuses(ws);
    }
    if (this.guessFor === key) this.guessFor = null;
  }

  /** The status options of a workspace's board, once read; null before. */
  boardStatuses(ws) {
    const fields = ws.board ? this.fields[boardKey(ws.board)] : null;
    return fields?.selects?.find((field) => field.name === ws.board.statusField)?.options ?? null;
  }

  /**
   * Takes the board's statuses, in board order: the Board's columns and the widgets' status groups
   * follow them, and the widgets guess from their names which mean in flight, not started, done
   * and on hold (defaults.js `guessRoles`).
   * @param {object} ws The workspace's draft.
   * @returns {void}
   */
  useBoardStatuses(ws) {
    const options = this.boardStatuses(ws);
    if (options) ws.statuses = [...options];
  }

  /**
   * Fills the form's choices from made-up data instead of GitHub and the disk, for the demo. Its
   * Save then writes nothing.
   * @param {{ discovery: object, details: object, fields: object, clones: object }} data From `demoDiscovery()`.
   * @param {object} [cx] The view's context, to redraw.
   */
  useDemo(data, cx) {
    this.demo = data;
    this.discovery = data.discovery;
    this.details = { ...data.details };
    this.fields = { ...data.fields };
    this.clones = data.clones;
    this.discovering = false;
    this.discoverError = null;
    cx?.notify();
  }

  /** Writes the draft to the file. */
  save(cx) {
    if (this.demo) {
      this.message = { text: "Demo settings: nothing is saved.", error: false };
      cx.notify();
      return;
    }
    const missing = this.draft.workspaces.find((ws) => !ws.repo && !ws.board);
    if (missing) {
      this.message = { text: `"${missing.name || "A workspace"}" needs a repository or a board.`, error: true };
      cx.notify();
      return;
    }
    this.saving = true;
    this.message = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const settings = withWorkspaceRenames(normalizeConfig(this.draft), this.draft.workspaces);
        const text = await saveSettings(settings, this.snapshot);
        this.load(settings, text);
        this.message = { text: "Saved.", error: false };
        this.onSaved(cx);
      } catch (error) {
        this.message = { text: String(error?.message ?? error), error: true };
      }
      this.saving = false;
      cx.notify();
    });
  }

  /** Toggles a picker open or shut, clearing its filter. */
  togglePicker(key, cx) {
    this.open = this.open === key ? null : key;
    this.inputs.filter.set_value("");
    cx.notify();
  }

  // --- drawing ---------------------------------------------------------------------------------

  /**
   * Settings under the header: the side list, the page shown (in a scroll area tracked by
   * `options.scroll`), and the save bar fixed at the bottom. Before the settings are read, one
   * note instead.
   * @param {object} cx The view's context, for starting reads.
   * @param {{ configError: string | null, onRevert(cx: object): void, onReset(cx: object): void,
   *   scroll: object }} options `scroll` is the page's ScrollHandle.
   * @returns {object} The element, filling the room it is given.
   */
  view(cx, options) {
    const t = theme();
    if (!this.draft) {
      return v_flex()
        .p(18)
        .gap(10)
        .child(Note(options.configError ?? "Loading the settings…", options.configError ? t.blocked : t.dim))
        .when(Boolean(options.configError), (el) =>
          el.child(
            h_flex().child(
              TextButton("st-reset", "Start from the defaults", (cx) => options.onReset(cx), {
                tooltip: "Edit fresh settings; Save keeps the broken file as settings.json.bak",
              }),
            ),
          ),
        );
    }
    this.ensureLoaded(cx);
    if (this.page === "updates") this.updates.ensureLoaded(cx, Boolean(this.demo));
    return h_flex()
      .flex_1()
      .min_h(0)
      .w_full()
      .items_start()
      .child(this.sideList(t))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .h_full()
          .child(
            v_flex()
              .id("st-page")
              .flex_1()
              .min_h(0)
              .w_full()
              .overflow_y_scrollbar()
              .track_scroll(options.scroll)
              .p(18)
              .gap(14)
              .children(this.pageParts(t)),
          )
          .when(this.page !== "updates", (el) => el.child(this.saveBar(t, options))),
      );
  }

  /**
   * One entry of the side list.
   * @param {object} t The theme.
   * @param {string} id A unique element id.
   * @param {string} label The page's name.
   * @param {boolean} current Whether it is the page shown.
   * @param {(cx: object) => void} onClick Shows the page.
   * @param {{ accent?: boolean }} [options] `accent` draws an action, such as "+ Add workspace".
   * @returns {object} The entry.
   */
  navItem(t, id, label, current, onClick, { accent = false } = {}) {
    return h_flex()
      .id(id)
      .w_full()
      .flex_none()
      .h(28)
      .px(10)
      .items_center()
      .rounded(7)
      .text_size(12)
      .bg(current ? t.selected : t.canvas)
      .text_color(current ? t.foreground : accent ? t.accent : t.muted)
      .cursor_pointer()
      .hover((style) => style.bg(current ? t.selected : t.hover).text_color(accent ? t.accent : t.foreground))
      .on_click((_event, cx) => {
        cx.stop_propagation();
        onClick(cx);
      })
      .child(div().min_w(0).truncate().child(label));
  }

  /**
   * The side list: You (GitHub, Agents, Files), then each workspace
   * and "+ Add workspace"; at its foot, Reload choices.
   * @param {object} t The theme.
   * @returns {object} The list.
   */
  sideList(t) {
    const group = (text) => div().px(10).pt(12).pb(4).text_size(11.5).font_semibold().text_color(t.dim).child(text);
    return v_flex()
      .id("st-side")
      .flex_none()
      .w(184)
      .h_full()
      .p(8)
      .gap(2)
      .border_r_1()
      .border_color(t.border)
      .overflow_y_scrollbar()
      .child(group("You"))
      .children(
        ACCOUNT_PAGES.map((page) =>
          this.navItem(t, `st-nav-${page.key}`, page.label, this.page === page.key, (cx) =>
            this.showPage(page.key, cx),
          ),
        ),
      )
      .child(group("Workspaces"))
      .children(
        this.draft.workspaces.map((ws, index) =>
          this.navItem(
            t,
            `st-nav-ws-${index}`,
            ws.name || "Unnamed",
            this.page === "workspace" && index === this.wsIndex,
            (cx) => this.selectWorkspace(index, cx),
          ),
        ),
      )
      .child(this.navItem(t, "st-ws-add", "+ Add workspace", false, (cx) => this.addWorkspace(cx), { accent: true }))
      .child(group("Alp"))
      .child(this.navItem(t, "st-nav-views", "Views", this.page === "views", (cx) => this.showPage("views", cx)))
      .child(
        this.navItem(t, "st-nav-updates", "Updates", this.page === "updates", (cx) => this.showPage("updates", cx)),
      )
      .child(div().flex_1().min_h(16))
      .when(this.discovering, (el) => el.child(div().px(10).child(Note("Reading GitHub…"))))
      .child(
        h_flex()
          .px(4)
          .child(
            TextButton("st-rediscover", "Reload choices", (cx) => this.rediscover(cx), {
              tooltip: "Read your repositories, boards and local clones again",
            }),
          ),
      );
  }

  /**
   * The page shown, as the scroll area's children: its title first.
   * @param {object} t The theme.
   * @returns {object[]} The page's parts.
   */
  pageParts(t) {
    const ws = this.workspace();
    if (ws) return this.workspacePage(t, ws);
    if (this.page === "agents") return [this.pageTitle(t, "Agents"), this.tabStrip(t, "agents"), this.claudeSection(t)];
    if (this.page === "files") return [this.pageTitle(t, "Files"), this.filesSection(t)];
    if (this.page === "views") return [this.pageTitle(t, "Views"), this.viewsSection(t)];
    if (this.page === "updates") return this.updates.parts(t, this);
    return [
      this.pageTitle(t, "GitHub", [
        Chip(this.discovery ? `signed in as ${this.discovery.login}` : "gh", { color: t.dim }),
      ]),
      this.tabStrip(t, "github"),
      this.tabOf("github") === "folders"
        ? this.foldersSection(t)
        : this.tabOf("github") === "filters"
          ? this.filtersSection(t)
          : this.githubSection(t),
    ];
  }

  /**
   * A page's tabs (`PAGE_TABS`), drawn like the view bar: each its icon and label, the one shown
   * underlined in the accent, over a line the width of the page. A click shows that tab and
   * remembers it for this copy.
   * @param {object} t The theme.
   * @param {string} page The page's key.
   * @returns {object} The strip.
   */
  tabStrip(t, page) {
    const current = this.tabOf(page);
    return h_flex()
      .id(`st-tabs-${page}`)
      .w_full()
      .flex_none()
      .gap(BAR.gap)
      .border_b_1()
      .border_color(t.border)
      .children(
        (PAGE_TABS[page] ?? []).map((tab) => {
          const active = tab.key === current;
          return h_flex()
            .id(`st-tab-${page}-${tab.key}`)
            .flex_none()
            .h(TAB_H)
            .px(BAR.pad)
            .gap(BAR.inner)
            .items_center()
            .border_b_2()
            .border_color(active ? t.accent : "#00000000")
            .text_size(12.5)
            .font_medium()
            .cursor_pointer()
            .text_color(active ? t.foreground : t.muted)
            .hover((style) => style.text_color(t.foreground))
            .tab_index(0)
            .on_key_down(
              pressOnKey((cx) => {
                this.pickTab(page, tab.key);
                cx.notify();
              }),
            )
            .on_click((_event, cx) => {
              cx.stop_propagation();
              this.pickTab(page, tab.key);
              cx.notify();
            })
            .child(svg(tab.icon).size(BAR.icon).flex_none())
            .child(tab.label);
        }),
      );
  }

  /**
   * A page's title, with chips after it.
   * @param {object} t The theme.
   * @param {string} text The title.
   * @param {object[]} [extras] Chips after it.
   * @returns {object} The title row.
   */
  pageTitle(t, text, extras = []) {
    return h_flex()
      .gap(10)
      .items_center()
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child(text))
      .children(extras);
  }

  /**
   * The save bar, fixed under the page: "2 unsaved changes" in orange (the file's path while
   * nothing is unsaved), the last message, then Revert and Save.
   * @param {object} t The theme.
   * @param {{ onRevert: Function }} options What Revert calls.
   * @returns {object} The bar.
   */
  saveBar(t, options) {
    const changes = this.changeCount();
    const idle = this.demo ? "Demo settings: Save writes nothing" : "~/.config/alp/settings.json";
    return h_flex()
      .flex_none()
      .w_full()
      .h(46)
      .px(16)
      .gap(10)
      .items_center()
      .border_t_1()
      .border_color(t.border)
      .bg(t.background)
      .child(
        div()
          .flex_none()
          .text_size(12)
          .text_color(changes ? warningColor(t) : t.dim)
          .child(changes ? `${counted(changes, "unsaved change")}` : idle),
      )
      .when(Boolean(this.message), (el) =>
        el.child(
          div()
            .min_w(0)
            .truncate()
            .child(Note(this.message.text, this.message.error ? t.blocked : t.done)),
        ),
      )
      .child(div().flex_1())
      .when(changes > 0, (el) =>
        el.child(
          TextButton("st-revert", "Revert", (cx) => options.onRevert(cx), { tooltip: "Drop the unsaved changes" }),
        ),
      )
      .child(
        this.primaryButton(t, "st-save", this.saving ? "Saving…" : "Save", changes > 0 && !this.saving, (cx) =>
          this.save(cx),
        ),
      );
  }

  /** A filled button, dimmed while `enabled` is false. */
  primaryButton(t, id, label, enabled, onClick) {
    return h_flex()
      .id(id)
      .flex_none()
      .px(14)
      .h(28)
      .items_center()
      .rounded(6)
      .text_size(12)
      .font_semibold()
      .bg(enabled ? t.accent : t.hover)
      .text_color(enabled ? (t.accent_foreground ?? t.background) : t.dim)
      .when(enabled, (el) =>
        el.cursor_pointer().on_click((_event, cx) => {
          cx.stop_propagation();
          onClick(cx);
        }),
      )
      .child(label);
  }

  /**
   * A labelled row of the form: the label on the left, the control filling the rest.
   * @param {object} t The theme.
   * @param {string} label The label.
   * @param {object} control The control.
   * @param {string} [hint] A line under the control.
   * @returns {object} The row.
   */
  field(t, label, control, hint) {
    return h_flex()
      .w_full()
      .min_w(0)
      .gap(12)
      .items_start()
      .child(div().flex_none().w(150).pt(5).text_size(11.5).text_color(t.muted).child(label))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(4)
          .child(control)
          .when(Boolean(hint), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(hint))),
      );
  }

  /** A text field. */
  text(t, key) {
    return Input.new(this.inputs[key])
      .h(28)
      .px(8)
      .rounded(6)
      .border_1()
      .border_color(t.input)
      .bg(t.background)
      .text_size(12)
      .text_color(t.foreground);
  }

  /**
   * A section heading inside a card, in sentence case.
   * @param {object} t The theme.
   * @param {string} text The heading, as written.
   * @returns {object} The heading.
   */
  heading(t, text) {
    return div().pt(8).text_size(11.5).font_semibold().text_color(t.dim).child(text);
  }

  /**
   * A row of pills, one of them picked. `options`: `[{ value, label, tooltip? }]`.
   * @param {object} t The theme.
   * @param {string} id A unique element id prefix.
   * @param {object[]} options The pills.
   * @param {string} current The picked value.
   * @param {Function} onPick Called with the new value.
   * @returns {object} The row.
   */
  pills(t, id, options, current, onPick) {
    return h_flex()
      .flex_wrap()
      .gap(4)
      .children(
        options.map((option, index) => {
          const picked = option.value === current;
          const pill = h_flex()
            .id(`${id}-${index}`)
            .px(8)
            .h(22)
            .items_center()
            .rounded(6)
            .border_1()
            .border_color(picked ? t.accent : t.border)
            .bg(picked ? t.selected : t.background)
            .text_size(11.5)
            .text_color(picked ? t.foreground : t.dim)
            .cursor_pointer()
            .hover((style) => style.text_color(t.foreground))
            .on_click((_event, cx) => {
              cx.stop_propagation();
              onPick(option.value, cx);
            })
            .child(option.label);
          return option.tooltip ? pill.tooltip(option.tooltip) : pill;
        }),
      );
  }

  /** A 14px checkbox. */
  check(t, id, checked, onToggle, { disabled = false, tooltip } = {}) {
    const box = h_flex()
      .id(id)
      .flex_none()
      .size(14)
      .items_center()
      .justify_center()
      .rounded(4)
      .border_1()
      .border_color(checked ? t.accent : t.input)
      .bg(checked ? t.accent : t.background)
      .when(!disabled, (el) =>
        el.cursor_pointer().on_click((_event, cx) => {
          cx.stop_propagation();
          onToggle(cx);
        }),
      )
      .when(checked, (el) => el.child(div().text_size(10).text_color(t.background).child("✓")));
    return tooltip ? box.tooltip(tooltip) : box;
  }

  /**
   * A dropdown's open list. It never scrolls on its own, so it cannot fight the page's scroll:
   * it shows the first PICKER_ROWS matches of the filter, and says how many more there are.
   * @param {object} t The theme.
   * @param {string} key The dropdown's key, for row ids.
   * @param {{ value: any, label: string, sub?: string }[]} options Every option.
   * @param {(option: object, index: number) => object} row Draws one option's row.
   * @param {object[]} [footer] Elements under the rows, such as a Done button.
   * @returns {object}
   */
  optionList(t, key, options, row, footer = []) {
    const filter = this.inputs.filter.value().trim().toLowerCase();
    const matching = options.filter(
      (option) => !filter || `${option.label} ${option.sub ?? ""}`.toLowerCase().includes(filter),
    );
    const more = matching.length - PICKER_ROWS;
    return v_flex()
      .id(`pk-list-${key}`)
      .w_full()
      .p(4)
      .gap(2)
      .rounded(6)
      .border_1()
      .border_color(t.border)
      .bg(t.background)
      .when(options.length > PICKER_ROWS, (el) => el.child(this.text(t, "filter")))
      .when(!matching.length, (el) => el.child(div().px(6).py(4).child(Note("Nothing matches."))))
      .children(matching.slice(0, PICKER_ROWS).map(row))
      .when(more > 0, (el) =>
        el.child(
          div()
            .px(6)
            .py(4)
            .child(Note(`${more} more: type to narrow the list.`)),
        ),
      )
      .when(footer.length > 0, (el) => el.child(h_flex().pt(2).gap(6).children(footer)));
  }

  /**
   * One option row in a dropdown's list: an optional lead (a checkbox), the label, its note.
   * @param {object} t The theme.
   * @param {string} id A unique element id.
   * @param {object} option The option: its label, and an optional note in `sub`.
   * @param {{ lead?: object, accent?: boolean, onClick: Function }} row Its lead, whether it is in the accent color, and what a click does.
   * @returns {object} The row.
   */
  optionRow(t, id, option, { lead, accent = false, onClick }) {
    return h_flex()
      .id(id)
      .w_full()
      .flex_none()
      .h(26)
      .px(6)
      .gap(8)
      .items_center()
      .rounded(5)
      .text_size(12)
      .cursor_pointer()
      .text_color(accent ? t.accent : t.foreground)
      .hover((style) => style.bg(t.hover))
      .on_click((_event, cx) => {
        cx.stop_propagation();
        onClick(cx);
      })
      .when(Boolean(lead), (el) => el.child(lead))
      .child(div().flex_1().min_w(0).truncate().child(option.label))
      .when(Boolean(option.sub), (el) =>
        el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(option.sub)),
      );
  }

  /** A dropdown's trigger: the shown text and an arrow, accented while open. */
  trigger(t, key, text, { dim = false, width } = {}) {
    const open = this.open === key;
    return h_flex()
      .id(`pk-${key}`)
      .when(!width, (el) => el.w_full())
      .when(Boolean(width), (el) => el.w(width))
      .h(28)
      .px(8)
      .gap(6)
      .items_center()
      .rounded(6)
      .border_1()
      .border_color(open ? t.accent : t.input)
      .bg(t.background)
      .cursor_pointer()
      .on_click((_event, cx) => this.togglePicker(key, cx))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(12)
          .text_color(dim ? t.dim : t.foreground)
          .child(text),
      )
      .child(
        div()
          .text_size(10)
          .text_color(t.dim)
          .child(open ? "▲" : "▼"),
      );
  }

  /**
   * A dropdown: the current choice, and under it the options while open, with a filter when
   * there are many. `options`: `[{ value, label, sub? }]`; a null value is "none".
   */
  picker(t, key, current, options, onPick, { placeholder = "Choose…" } = {}) {
    const chosen = options.find((option) => JSON.stringify(option.value) === JSON.stringify(current));
    const label = chosen ? `${chosen.label}${chosen.sub ? `  ·  ${chosen.sub}` : ""}` : placeholder;
    return v_flex()
      .w_full()
      .gap(4)
      .child(this.trigger(t, key, label, { dim: !chosen }))
      .when(this.open === key, (el) =>
        el.child(
          this.optionList(t, key, options, (option, index) =>
            this.optionRow(t, `pk-${key}-${index}`, option, {
              accent: option === chosen,
              onClick: (cx) => {
                this.open = null;
                onPick(option.value, cx);
                cx.notify();
              },
            }),
          ),
        ),
      );
  }

  /**
   * A dropdown with a checkbox per option. It stays open while you tick, until Done.
   * @param {object} t The theme.
   * @param {string} key The dropdown's key.
   * @param {string} label The trigger's text.
   * @param {{ value: string, label: string, sub?: string }[]} options Every option.
   * @param {(value: string) => boolean} isChecked Whether an option is ticked.
   * @param {(value: string, cx: object) => void} onToggle Ticks or unticks one.
   * @returns {object}
   */
  multiPicker(t, key, label, options, isChecked, onToggle) {
    return v_flex()
      .w_full()
      .gap(4)
      .child(this.trigger(t, key, label, { dim: true, width: 220 }))
      .when(this.open === key, (el) =>
        el.child(
          this.optionList(
            t,
            key,
            options,
            (option, index) =>
              this.optionRow(t, `pk-${key}-${index}`, option, {
                lead: this.check(t, `pk-${key}-check-${index}`, isChecked(option.value), (cx) => {
                  onToggle(option.value, cx);
                  cx.notify();
                }),
                onClick: (cx) => {
                  onToggle(option.value, cx);
                  cx.notify();
                },
              }),
            [TextButton(`pk-${key}-done`, "Done", (cx) => this.togglePicker(key, cx))],
          ),
        ),
      );
  }

  /** A chip with a × that removes it. */
  removableChip(t, id, label, onRemove, tooltip) {
    const chip = h_flex()
      .id(id)
      .flex_none()
      .h(22)
      .pl(8)
      .pr(2)
      .gap(2)
      .items_center()
      .rounded(6)
      .bg(t.hover)
      .text_size(11.5)
      .text_color(t.foreground)
      .child(label)
      .child(
        h_flex()
          .id(`${id}-x`)
          .size(18)
          .items_center()
          .justify_center()
          .rounded(4)
          .text_color(t.dim)
          .cursor_pointer()
          .hover((style) => style.bg(t.selected).text_color(t.foreground))
          .on_click((_event, cx) => {
            cx.stop_propagation();
            onRemove(cx);
            cx.notify();
          })
          .child("×"),
      );
    return tooltip ? chip.tooltip(tooltip) : chip;
  }

  // --- account ---------------------------------------------------------------------------------

  /** Your repositories as the form lists them: discovered ones, then any named only in the settings. */
  knownRepos() {
    const found = this.discovery?.repos ?? [];
    const names = new Set(found.map((repo) => repo.repo));
    const account = this.draft.account;
    const extra = [
      ...(Array.isArray(account.repos) ? account.repos : []),
      ...account.exclude,
      ...Object.keys(account.folders),
    ].filter((repo) => !names.has(repo));
    return [
      ...found,
      ...[...new Set(extra)].map((repo) => ({ repo, isArchived: false, isPrivate: false, isFork: false })),
    ];
  }

  /** A repository as a dropdown option: its name, and what sets it apart. */
  repoOption(repo) {
    const notes = [repo.isPrivate && "private", repo.isFork && "fork", repo.isArchived && "archived"].filter(Boolean);
    return { value: repo.repo, label: repo.repo, sub: notes.join(", ") };
  }

  /** Puts a repository in or out of scope. */
  toggleScope(name) {
    const account = this.draft.account;
    const flip = (list) => (list.includes(name) ? list.filter((value) => value !== name) : [...list, name]);
    if (Array.isArray(account.repos)) account.repos = flip(account.repos);
    else account.exclude = flip(account.exclude);
  }

  /** Switches between every repository and only the picked ones, keeping what is in scope now. */
  setScopeMode(mode) {
    const account = this.draft.account;
    if (mode === "picked" && !Array.isArray(account.repos)) {
      account.repos = this.knownRepos()
        .filter((repo) => inScope(account, { nameWithOwner: repo.repo, isArchived: repo.isArchived }))
        .map((repo) => repo.repo);
    }
    if (mode === "all" && Array.isArray(account.repos)) {
      const picked = new Set(account.repos);
      account.repos = "all";
      account.exclude = this.knownRepos()
        .filter((repo) => !picked.has(repo.repo) && (account.archived || !repo.isArchived))
        .map((repo) => repo.repo);
    }
  }

  /**
   * The repositories in scope, as chips with a remove ×, and the dropdown that adds them. With
   * all your repositories in scope, the chips are the ones left out instead.
   * @param {object} t The theme.
   * @returns {object} The chips and the dropdown.
   */
  scopeChips(t) {
    const account = this.draft.account;
    const picked = Array.isArray(account.repos);
    const repos = this.knownRepos();
    const eligible = repos.filter((repo) => picked || account.archived || !repo.isArchived);
    const options = [...eligible.filter((repo) => !repo.isArchived), ...eligible.filter((repo) => repo.isArchived)].map(
      (repo) => this.repoOption(repo),
    );
    const chosen = picked ? account.repos : account.exclude;
    const chips = chosen.map((name) =>
      this.removableChip(
        t,
        `st-chip-${name}`,
        name,
        () => this.toggleScope(name),
        picked ? "Leave it out" : "Put it back in scope",
      ),
    );
    return v_flex()
      .gap(8)
      .when(!picked && chosen.length > 0, (el) => el.child(div().text_size(11.5).text_color(t.dim).child("Left out")))
      .when(chips.length > 0, (el) => el.child(h_flex().flex_wrap().gap(6).children(chips)))
      .when(picked && !chips.length, (el) => el.child(Note("No repositories picked yet.")))
      .child(
        this.multiPicker(
          t,
          "scope",
          picked ? "Add repos…" : "Leave repos out…",
          options,
          (name) => chosen.includes(name),
          (name) => this.toggleScope(name),
        ),
      );
  }

  /** Clones found on disk for repositories with no folder set. */
  suggestedFolders() {
    const folders = this.draft.account.folders;
    return Object.entries(this.clones ?? {}).filter(([repo]) => !folders[repo]);
  }

  /** Lets you pick a repository's folder with the system folder picker. */
  chooseFolder(repo, cx) {
    cx.spawn(async (cx) => {
      const chosen = await pickFolder({ prompt: "Use this folder" });
      if (chosen) {
        this.draft.account.folders[repo] = tildePath(chosen);
        cx.notify();
      }
    });
  }

  /**
   * One repository and its folder, or a clone found for it, with what can be done about it.
   * @param {object} t The theme.
   * @param {string} repo `owner/name`.
   * @param {string | null} folder The folder set, or null.
   * @param {string | null} found A clone found for it, when no folder is set.
   * @param {{ named?: boolean }} [options] `named`: the repository's name leads the row (false on
   *   its workspace's page, which names it already).
   * @returns {object} The row.
   */
  folderRow(t, repo, folder, found, { named = true } = {}) {
    const account = this.draft.account;
    return h_flex()
      .id(`st-folder-row-${repo}`)
      .w_full()
      .h(28)
      .px(6)
      .gap(10)
      .items_center()
      .rounded(6)
      .hover((style) => style.bg(t.hover))
      .when(named, (el) =>
        el.child(div().w(260).flex_none().truncate().text_size(12).text_color(t.foreground).child(repo)),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(11.5)
          .text_color(folder ? t.muted : t.dim)
          .child(folder ?? `found ${found}`),
      )
      .when(Boolean(found), (el) =>
        el.child(
          TextButton(
            `st-use-${repo}`,
            "Use",
            (cx) => {
              account.folders[repo] = found;
              cx.notify();
            },
            { tooltip: "A local clone of this repository" },
          ),
        ),
      )
      .when(Boolean(folder), (el) =>
        el.child(TextButton(`st-change-${repo}`, "Change", (cx) => this.chooseFolder(repo, cx))).child(
          TextButton(
            `st-forget-${repo}`,
            "×",
            (cx) => {
              delete account.folders[repo];
              cx.notify();
            },
            { tooltip: "Forget this folder" },
          ),
        ),
      );
  }

  /** Each repository's local clone: the ones set, clones found for others, and a dropdown to set one. */
  foldersSection(t) {
    const account = this.draft.account;
    const set = Object.entries(account.folders).sort(([first], [second]) => first.localeCompare(second));
    const suggestions = this.suggestedFolders();
    const without = this.knownRepos()
      .filter((repo) => !account.folders[repo.repo] && !repo.isArchived)
      .map((repo) => this.repoOption(repo));
    return v_flex()
      .gap(6)
      .child(
        Note(
          "Where each repository's Claude buttons open their tab. Without one, the tab opens in the space's folder.",
        ),
      )
      .children(set.map(([repo, folder]) => this.folderRow(t, repo, folder, null)))
      .children(suggestions.map(([repo, found]) => this.folderRow(t, repo, null, found)))
      .when(suggestions.length > 1, (el) =>
        el.child(
          h_flex().child(
            TextButton("st-use-all", `Use all ${suggestions.length} found`, (cx) => {
              for (const [repo, folder] of suggestions) account.folders[repo] = folder;
              cx.notify();
            }),
          ),
        ),
      )
      .child(
        div()
          .w(320)
          .child(
            this.picker(t, "folder-for", null, without, (repo, cx) => this.chooseFolder(repo, cx), {
              placeholder: "Set a folder for…",
            }),
          ),
      );
  }

  /**
   * The GitHub page: what reading GitHub said, and the repositories in scope.
   * @param {object} t The theme.
   * @returns {object} The page's body.
   */
  githubSection(t) {
    const account = this.draft.account;
    const picked = Array.isArray(account.repos);
    const scopedCount = this.knownRepos().filter((repo) =>
      inScope(account, { nameWithOwner: repo.repo, isArchived: repo.isArchived }),
    ).length;
    return v_flex()
      .gap(10)
      .when(Boolean(this.discoverError), (el) => el.child(Note(`GitHub: ${this.discoverError}`, t.blocked)))
      .when(Boolean(this.discovery?.warning), (el) => el.child(Note(this.discovery.warning, warningColor(t))))
      .when(this.discovering && !this.discovery, (el) => el.child(Note("Reading your repositories…")))
      .child(
        this.field(
          t,
          "Repos in scope",
          v_flex()
            .gap(8)
            .child(
              h_flex()
                .gap(10)
                .items_center()
                .child(
                  this.pills(
                    t,
                    "st-scope-mode",
                    [
                      {
                        value: "all",
                        label: "All my repos",
                        tooltip:
                          "Every repository you own, collaborate on or reach through an organization; new ones join on their own",
                      },
                      { value: "picked", label: "Only the ones I pick", tooltip: "Just the repositories you add" },
                    ],
                    picked ? "picked" : "all",
                    (mode, cx) => {
                      this.setScopeMode(mode);
                      cx.notify();
                    },
                  ),
                )
                .when(!picked, (el) =>
                  el.child(
                    Toggle("st-archived", "Include archived", account.archived, (cx) => {
                      account.archived = !account.archived;
                      cx.notify();
                    }),
                  ),
                )
                .child(div().flex_1())
                .child(Chip(`${scopedCount} in scope`, { color: t.muted })),
            )
            .child(this.scopeChips(t)),
          "The Overview's All repos view and your lists on it cover these.",
        ),
      );
  }

  /**
   * Agents › Claude: the prompt its buttons type on an issue and on a PR.
   * @param {object} t The theme.
   * @returns {object} The page's body.
   */
  claudeSection(t) {
    const account = this.draft.account;
    return v_flex()
      .gap(10)
      .child(
        this.field(
          t,
          "On an issue",
          this.text(t, "issuePrompt"),
          "Typed into a new Claude tab. {repo} and {number} are filled in; a /command works too.",
        ),
      )
      .child(this.field(t, "On a PR", this.text(t, "prPrompt")))
      .child(
        h_flex().child(
          TextButton("st-default-prompts", "Use the default prompts", (cx) => {
            account.launch.issue = DEFAULT_ISSUE_PROMPT;
            account.launch.pr = DEFAULT_PR_PROMPT;
            this.inputs.issuePrompt.set_value(DEFAULT_ISSUE_PROMPT);
            this.inputs.prPrompt.set_value(DEFAULT_PR_PROMPT);
            cx.notify();
          }),
        ),
      );
  }

  /**
   * The Files page: the Files editor's auto save (Off, After a delay, When you leave the file,
   * as VS Code's auto save) and its delay. alp-files reads them when the settings are saved.
   * @param {object} t The theme.
   * @returns {object} The page's body.
   */
  filesSection(t) {
    const files = this.draft.files;
    /**
     * A step button of the delay field.
     * @param {string} glyph Its text.
     * @returns {object} Its look, replayed onto the field's own button.
     */
    const step = (glyph) =>
      div()
        .w(24)
        .h_full()
        .flex()
        .items_center()
        .justify_center()
        .text_size(13)
        .text_color(t.muted)
        .cursor_pointer()
        .hover((style) => style.bg(t.hover).text_color(t.foreground))
        .child(glyph);
    const delay = h_flex()
      .gap(8)
      .items_center()
      .child(
        NumberInput.new(this.inputs.autoSaveDelay)
          .w(140)
          .h(28)
          .rounded(6)
          .border_1()
          .border_color(t.input)
          .bg(t.background)
          .text_size(12)
          .text_color(t.foreground)
          .decrement_button(step("−"))
          .increment_button(step("+")),
      )
      .child(div().text_size(12).text_color(t.muted).child("ms"));
    return v_flex()
      .gap(10)
      .child(
        this.field(
          t,
          "Auto save",
          this.pills(t, "st-autosave", AUTO_SAVE_CHOICES, files.autoSave, (value, cx) => {
            files.autoSave = value;
            cx.notify();
          }),
          "Saves your edits in the Files editor. A file that changed on disk is never overwritten: you still choose.",
        ),
      )
      .child(
        this.field(
          t,
          "Delay",
          delay,
          `For After a delay: how long after your last edit, at least ${AUTO_SAVE_DELAY_RANGE.min} ms`,
        ),
      );
  }

  /**
   * The Views page: the Alp tab's views in their order, each with its layout's icon and name,
   * and Restore default views, which adds back any starting view that was deleted (with its
   * default settings, at its old place) and leaves the others alone. It is a draft change, saved
   * with the save bar; with every starting view there it is off.
   * @param {object} t The theme.
   * @returns {object} The page's body.
   */
  viewsSection(t) {
    const views = normalizeViews(this.draft.views);
    const savedViews = normalizeViews(JSON.parse(this.saved ?? "{}").views);
    const savedIds = new Set(savedViews.map((view) => view.id));
    const missing = missingStartingViews(views);
    const row = (view, index) =>
      h_flex()
        .id(`st-view-${index}`)
        .h(32)
        .px(10)
        .gap(10)
        .items_center()
        .rounded(7)
        .when(index % 2 === 1, (el) => el.bg(t.hover))
        .child(
          svg(`mods/alp/${LAYOUTS[view.layout]?.icon ?? LAYOUTS.dashboard.icon}`)
            .size(13)
            .flex_none()
            .text_color(t.muted),
        )
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(view.name))
        .when(!savedIds.has(view.id), (el) =>
          el.child(div().flex_none().text_size(11.5).text_color(warningColor(t)).child("restored · not saved yet")),
        )
        .child(
          div()
            .flex_none()
            .w(90)
            .text_size(11.5)
            .text_color(t.dim)
            .child(LAYOUTS[view.layout]?.label ?? view.layout),
        );
    const restore = (cx) => {
      const next = restoreDefaultViews(views);
      // The same views back when nothing was missing: the draft stays as it is.
      if (next !== views) this.draft.views = next;
      cx.notify();
    };
    const names = missing.map((view) => view.name).join(", ");
    return v_flex()
      .gap(12)
      .child(
        div()
          .text_size(12)
          .text_color(t.muted)
          .child(
            "The tabs in Alp's header, in their order. Add, rename, reorder and delete them in the header: New view, and each view's ▾ menu. Those changes save at once.",
          ),
      )
      .child(
        v_flex().p(4).gap(2).rounded(8).border_1().border_color(t.border).bg(t.background).children(views.map(row)),
      )
      .child(
        h_flex()
          .gap(12)
          .items_center()
          .child(
            this.primaryButton(t, "st-views-restore", "Restore default views", missing.length > 0, (cx) => restore(cx)),
          )
          .child(
            div()
              .min_w(0)
              .text_size(11.5)
              .text_color(t.dim)
              .child(
                missing.length
                  ? `Adds back ${names}, with ${missing.length === 1 ? "its" : "their"} default settings, at ${missing.length === 1 ? "its" : "their"} old place. Your other views stay as they are.`
                  : "Overview, Board and Herds are all here.",
              ),
          ),
      );
  }

  // --- filters ---------------------------------------------------------------------------------

  /**
   * The saved filters as stored, from `filterHost`; empty before main.js sets it.
   * @returns {object[]}
   */
  storedFilters() {
    return this.filterHost?.stored() ?? [];
  }

  /**
   * The settings Used by counts in: the ones in effect (the host's), else the draft.
   * @returns {object}
   */
  filterConfig() {
    return this.filterHost?.config() ?? this.draft;
  }

  /**
   * Writes the saved filters at once through `filterHost` (and the layouts and views a removal
   * moved), then shows a line, with Undo when `undo` is the list to put back.
   * @param {object[]} stored The stored filters.
   * @param {object} cx The context.
   * @param {{ note?: string, undo?: object[] | null, extra?: object }} [options]
   * @returns {void}
   */
  writeFilters(stored, cx, { note, undo = null, extra = {} } = {}) {
    if (!this.filterHost) return;
    cx.spawn(async (cx) => {
      try {
        await this.filterHost.write(stored, extra);
        this.filterNote = note ? { text: note, undo } : null;
        this.filterEditor?.takeFilters(this.storedFilters(), this.filterConfig());
      } catch (error) {
        this.filterNote = { text: String(error?.message ?? error), error: true };
      }
      cx.notify();
    });
    cx.notify();
  }

  /**
   * Opens the filter editor in the page: on a filter, at Remove's replace step when `removing`,
   * or on a new filter (null).
   * @param {string | null} id The filter.
   * @param {object} cx The context.
   * @param {{ removing?: boolean }} [options]
   * @returns {void}
   */
  openFilterEditor(id, cx, { removing = false } = {}) {
    this.closeFilterEditor(cx);
    this.open = null;
    this.renamingFilter = null;
    this.filterEditor = new FilterEditor(id, {
      stored: this.storedFilters(),
      config: this.filterConfig(),
      removing,
    });
    this.scrollTop = true;
    cx.notify();
  }

  /**
   * Closes the filter editor, letting go of its text fields.
   * @param {object | null} cx The context.
   * @returns {void}
   */
  closeFilterEditor(cx) {
    const editor = this.filterEditor;
    if (!editor) return;
    this.filterEditor = null;
    editor.release(cx);
    cx?.notify();
  }

  /**
   * Starts renaming a filter in its row.
   * @param {object} row The row (filter-picker.js `settingsRows`).
   * @param {object} cx The context.
   * @returns {void}
   */
  startRename(row, cx) {
    this.open = null;
    this.renamingFilter = row.id;
    this.inputs.filterRename.set_value(row.name);
    this.inputs.filterRename.focus();
    cx.notify();
  }

  /**
   * Saves the name typed in a row being renamed, made unique among the filters (" 2" after a
   * name another has); an empty one, or the name it has, changes nothing.
   * @param {object} cx The context.
   * @returns {void}
   */
  commitRename(cx) {
    const id = this.renamingFilter;
    if (!id) return;
    this.renamingFilter = null;
    const stored = this.storedFilters();
    const filter = filterById(stored, id);
    const typed = this.inputs.filterRename.value().trim();
    if (!filter || !typed || typed === filter.name) return cx.notify();
    const name = uniqueFilterName(allFilters(stored), typed, id);
    if (name === filter.name) return cx.notify();
    this.writeFilters(saveFilter(stored, { ...filter, name }), cx, { note: `Renamed to "${name}".`, undo: stored });
  }

  /**
   * Remove from a row's ⋯: at once (with Undo) when nothing uses it, else the editor at its
   * replace step ("Replace in N widgets with…").
   * @param {object} row The row.
   * @param {object} cx The context.
   * @returns {void}
   */
  removeFilterRow(row, cx) {
    this.open = null;
    const stored = this.storedFilters();
    const settings = withStored(this.filterConfig(), stored);
    if (usedBy(settings, row.id).length) {
      this.openFilterEditor(row.id, cx, { removing: true });
      return;
    }
    const result = removeFilter(settings, row.id);
    if (!result) return;
    this.writeFilters(result.stored, cx, { note: `Removed "${row.name}".`, undo: stored });
  }

  /**
   * One filter's row: what it returns, its name (and "edited"), how many use it, then Edit and ⋯,
   * whose menu has Rename, Duplicate and Remove. A row being renamed has its name's field and
   * Save in place of them.
   * @param {object} t The theme.
   * @param {object} row The row (filter-picker.js `settingsRows`).
   * @param {number} index Its place, for the stripes.
   * @returns {object}
   */
  filterRow(t, row, index) {
    const key = `st-flt-${row.id}`;
    const menuKey = `fmenu-${row.id}`;
    const renaming = this.renamingFilter === row.id;
    const line = h_flex()
      .id(key)
      .w_full()
      .h(32)
      .px(10)
      .gap(10)
      .items_center()
      .rounded(7)
      .when(index % 2 === 1, (el) => el.bg(t.hover))
      .child(
        div()
          .flex_none()
          .w(52)
          .child(
            Chip(row.returnsLabel, {
              color: row.returns === "prs" ? t.accent : row.returns === "items" ? t.working : t.done,
            }),
          ),
      )
      .when(renaming, (el) =>
        el
          .child(div().flex_1().min_w(0).child(this.text(t, "filterRename")))
          .child(TextButton(`${key}-rn-save`, "Save", (cx) => this.commitRename(cx)))
          .child(
            TextButton(`${key}-rn-cancel`, "Cancel", (cx) => {
              this.renamingFilter = null;
              cx.notify();
            }),
          ),
      )
      .when(!renaming, (el) =>
        el
          .child(
            h_flex()
              .flex_1()
              .min_w(0)
              .gap(6)
              .items_center()
              .when(row.builtin, (inner) => inner.child(svg(ICONS.lock).size(10).flex_none().text_color(t.dim)))
              .child(div().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(row.name))
              .when(row.edited, (inner) =>
                inner.child(div().flex_none().text_size(11.5).text_color(warningColor(t)).child("· edited")),
              ),
          )
          .child(
            div()
              .flex_none()
              .w(110)
              .text_size(11.5)
              .text_color(row.used ? t.muted : t.dim)
              .child(row.usedLabel),
          )
          .child(
            TextButton(`${key}-edit`, "Edit", (cx) => this.openFilterEditor(row.id, cx), {
              tooltip: "Edit this filter",
            }),
          )
          .child(
            TextButton(`${key}-more`, "⋯", (cx) => this.togglePicker(menuKey, cx), {
              tooltip: "Rename, Duplicate, Remove",
            }),
          ),
      );
    if (this.open !== menuKey) return line;
    const option = (name, label, onClick, accent = false) =>
      this.optionRow(t, `${key}-${name}`, { label }, { onClick, accent });
    return v_flex()
      .w_full()
      .gap(2)
      .child(line)
      .child(
        h_flex()
          .w_full()
          .justify_end()
          .child(
            v_flex()
              .w(180)
              .p(4)
              .gap(2)
              .rounded(6)
              .border_1()
              .border_color(t.border)
              .bg(t.background)
              .child(option("rename", "Rename", (cx) => this.startRename(row, cx)))
              .child(
                option("dup", "Duplicate", (cx) => {
                  this.open = null;
                  const stored = this.storedFilters();
                  const made = duplicateFilter(stored, row.id, `${row.name} (copy)`);
                  if (made) this.writeFilters(made.stored, cx, { note: `Made "${row.name} (copy)".`, undo: stored });
                }),
              )
              .child(
                option("remove", row.used ? "Remove… (asks for a replacement)" : "Remove", (cx) =>
                  this.removeFilterRow(row, cx),
                ),
              ),
          ),
      );
  }

  /**
   * GitHub › Filters (DashFilters): Find a filter, + New filter and Restore default filters, then
   * Alp's filters and yours, each row with what it returns, its name, how many widgets use it,
   * Edit and ⋯. Edit and + New filter open the filter editor in the page in place of the list.
   * Every change is written at once.
   * @param {object} t The theme.
   * @returns {object} The tab's body.
   */
  filtersSection(t) {
    if (this.filterEditor) {
      return this.filterEditor.render({
        id: "st-filter-editor",
        t,
        frame: "card",
        onCancel: (cx) => this.closeFilterEditor(cx),
        onSave: (stored, id, cx) => {
          const name = filterById(stored, id)?.name ?? "The filter";
          this.closeFilterEditor(cx);
          this.writeFilters(stored, cx, { note: `Saved "${name}".` });
        },
        onDuplicate: (stored, id, cx) =>
          this.writeFilters(stored, cx, { note: `Made "${filterById(stored, id)?.name ?? "a copy"}".` }),
        onRemove: (result, cx) => {
          this.closeFilterEditor(cx);
          this.writeFilters(result.stored, cx, {
            note: "Removed, and the widgets on it moved.",
            extra: { dashboards: result.dashboards, views: result.views },
          });
        },
      });
    }
    const stored = this.storedFilters();
    const query = this.inputs.filterFind.value().trim();
    const rows = settingsRows(stored, this.filterConfig(), query);
    const restorable = rows.removed + rows.edited;
    const group = (label, list, empty) =>
      v_flex()
        .w_full()
        .gap(4)
        .child(this.heading(t, `${label} · ${list.length}`))
        .when(!list.length, (el) => el.child(div().px(10).child(Note(empty))))
        .when(list.length > 0, (el) =>
          el.child(
            v_flex()
              .w_full()
              .p(4)
              .gap(2)
              .rounded(8)
              .border_1()
              .border_color(t.border)
              .bg(t.background)
              .children(list.map((row, index) => this.filterRow(t, row, index))),
          ),
        );
    return v_flex()
      .gap(12)
      .child(
        div()
          .text_size(12)
          .text_color(t.muted)
          .child(
            "What your widgets, Table views and Board views show. Editing a filter changes every widget that uses it; Duplicate makes one of your own. Changes here save at once.",
          ),
      )
      .child(
        h_flex()
          .gap(10)
          .items_center()
          .child(div().w(240).child(this.text(t, "filterFind")))
          .child(
            TextButton("st-flt-new", "+ New filter", (cx) => this.openFilterEditor(null, cx), {
              tooltip: "A filter of your own, for any widget or view",
            }),
          )
          .child(div().flex_1())
          .child(
            this.primaryButton(t, "st-flt-restore", "Restore default filters", restorable > 0, (cx) => {
              const before = this.storedFilters();
              this.writeFilters(restoreDefaultFilters(before), cx, {
                note: "Alp's filters are back as they ship.",
                undo: before,
              });
            }),
          ),
      )
      .when(restorable > 0, (el) =>
        el.child(
          div()
            .text_size(11.5)
            .text_color(t.dim)
            .child(
              `Restore default filters ${[
                rows.removed ? `brings back ${rows.removed} removed` : null,
                rows.edited ? `resets ${rows.edited} edited` : null,
              ]
                .filter(Boolean)
                .join(" and ")} of Alp's.`,
            ),
        ),
      )
      .when(Boolean(this.filterNote), (el) =>
        el.child(
          h_flex()
            .gap(8)
            .items_center()
            .child(Note(this.filterNote.text, this.filterNote.error ? t.blocked : t.done))
            .when(Boolean(this.filterNote.undo), (row) =>
              row.child(
                TextButton("st-flt-undo", "Undo", (cx) => {
                  const undo = this.filterNote.undo;
                  this.writeFilters(undo, cx, { note: "Undone." });
                }),
              ),
            ),
        ),
      )
      .child(group("Alp's filters", rows.builtin, query ? "None of Alp's matches." : "Every one of Alp's is removed."))
      .child(
        group(
          "Your filters",
          rows.yours,
          query ? "None of yours matches." : "None yet: + New filter, or Save as filter in a widget's settings.",
        ),
      )
      .child(
        div()
          .text_size(11.5)
          .text_color(t.dim)
          .child(
            `${RETURNS_LABELS.prs} filters feed PR lists, ${RETURNS_LABELS.issues.toLowerCase()} filters issue lists, Board filters Board views; Count and Statistics cards and Table views take more than one kind.`,
          ),
      );
  }

  // --- workspaces ------------------------------------------------------------------------------

  /**
   * One workspace's page: its name, repository and the repository's local folder, its project
   * board with the board's Status and Iteration fields and its statuses, and the issue field
   * read as the priority; "Remove this workspace" last. What its widgets list and what a Board
   * view shows are each widget's and each view's own.
   * @param {object} t The theme.
   * @param {object} ws The workspace.
   * @returns {object[]} The page's parts.
   */
  workspacePage(t, ws) {
    return [
      this.pageTitle(t, `Workspace: ${ws.name || "Unnamed"}`),
      this.workspaceForm(t, ws),
      Note(
        "What each widget lists is in its own settings (Edit on the Overview), and each Board view's filter is the view's.",
      ),
      h_flex()
        .pt(6)
        .child(
          h_flex()
            .id("st-ws-remove")
            .h(24)
            .px(6)
            .items_center()
            .rounded(5)
            .text_size(12)
            .text_color(t.blocked)
            .cursor_pointer()
            .hover((style) => style.bg(t.hover))
            .on_click((_event, cx) => {
              cx.stop_propagation();
              this.removeWorkspace(cx);
            })
            .child(this.removeArmed ? "Click again to remove this workspace" : "Remove this workspace"),
        ),
    ];
  }

  /** The repository options: active ones first, archived last. */
  repoOptions() {
    const repos = this.knownRepos();
    return [
      { value: null, label: "None", sub: "a board only" },
      ...repos
        .filter((repo) => !repo.isArchived)
        .map((repo) => ({ value: repo.repo, label: repo.repo, sub: repo.isPrivate ? "private" : "" })),
      ...repos
        .filter((repo) => repo.isArchived)
        .map((repo) => ({ value: repo.repo, label: repo.repo, sub: "archived" })),
    ];
  }

  /** The board options: those linked to the workspace's repository first, then every other open one. */
  boardOptions(ws) {
    const linked = ws.repo ? (this.details[ws.repo]?.boards ?? []) : [];
    const linkedKeys = new Set(linked.map((board) => board.key));
    const rest = (this.discovery?.boards ?? []).filter((board) => !linkedKeys.has(board.key) && !board.closed);
    const options = [
      { value: null, label: "None", sub: "the repository only" },
      ...linked.map((board) => ({
        value: board.key,
        label: `${board.title}`,
        sub: `${board.owner} #${board.number} · linked`,
      })),
      ...rest.map((board) => ({ value: board.key, label: `${board.title}`, sub: `${board.owner} #${board.number}` })),
    ];
    if (ws.board && !options.some((option) => option.value === boardKey(ws.board))) {
      options.push({
        value: boardKey(ws.board),
        label: ws.board.title ?? "Board",
        sub: `${ws.board.owner} #${ws.board.number}`,
      });
    }
    return options;
  }

  /** Points the workspace at a board, or none, by its key. */
  pickBoard(ws, key) {
    if (!key) {
      ws.board = null;
      return;
    }
    const [owner, number] = key.split("#");
    const known = [...(this.details[ws.repo]?.boards ?? []), ...(this.discovery?.boards ?? [])].find(
      (board) => board.key === key,
    );
    ws.board = {
      owner,
      number: Number(number),
      title: known?.title ?? "",
      statusField: "Status",
      iterationField: "Iteration",
    };
    this.guessFor = key;
    if (this.fields[key] && !this.fields[key].loading && !this.fields[key].error) this.fitBoard(key);
  }

  /**
   * A workspace's fields: its name, repository, the repository's local folder, project board,
   * the board's fields and statuses, and the priority field.
   * @param {object} t The theme.
   * @param {object} ws The workspace.
   * @returns {object} The fields.
   */
  workspaceForm(t, ws) {
    return v_flex()
      .gap(10)
      .child(this.field(t, "Name", this.text(t, "name")))
      .child(
        this.field(
          t,
          "Repository",
          this.picker(t, "ws-repo", ws.repo, this.repoOptions(), (repo) => {
            const autoName = !ws.name || ws.name === ws.repo?.split("/")[1] || /^Workspace \d+$/.test(ws.name);
            ws.repo = repo;
            if (autoName && repo) {
              ws.name = repo.split("/")[1];
              this.inputs.name.set_value(ws.name);
            }
          }),
          "Milestones, bugs, triage and workflows come from it.",
        ),
      )
      .when(Boolean(ws.repo), (el) => el.child(this.field(t, "Local folder", this.workspaceFolder(t, ws.repo))))
      .child(
        this.field(
          t,
          "Project board",
          this.picker(t, "ws-board", ws.board ? boardKey(ws.board) : null, this.boardOptions(ws), (key) =>
            this.pickBoard(ws, key),
          ),
          "Statuses, iterations and the team in flight come from it.",
        ),
      )
      .when(Boolean(ws.board), (el) => el.child(this.boardFields(t, ws)))
      .child(
        this.field(
          t,
          "Priority field",
          this.text(t, "priorityField"),
          "The issue field read as an issue's priority: Open bugs counts by it, tables sort by it.",
        ),
      );
  }

  /**
   * A repository's local clone on its workspace's page: the folder set (Change, ×), a clone found
   * for it (Use), or Choose…. The same folders as GitHub › Local folders.
   * @param {object} t The theme.
   * @param {string} repo `owner/name`.
   * @returns {object} The row.
   */
  workspaceFolder(t, repo) {
    const folder = this.draft.account.folders[repo] ?? null;
    const found = folder ? null : (this.clones?.[repo] ?? null);
    if (folder || found) return this.folderRow(t, repo, folder, found, { named: false });
    return h_flex()
      .gap(10)
      .items_center()
      .child(div().text_size(11.5).text_color(t.dim).child("None: Claude tabs open in the space's folder"))
      .child(TextButton(`st-ws-folder-${repo}`, "Choose…", (cx) => this.chooseFolder(repo, cx)));
  }

  /**
   * A board's fields on its workspace's page: the Status field (when the board has more than
   * one), the Iteration field, and the board's statuses in its order, which the Board's columns
   * and the widgets' status groups follow, with "Use the board's statuses" when they changed.
   * @param {object} t The theme.
   * @param {object} ws The workspace, with a board.
   * @returns {object} The fields.
   */
  boardFields(t, ws) {
    const fields = this.fields[boardKey(ws.board)];
    const section = v_flex().gap(10);
    if (!fields || fields.loading)
      return section.child(this.field(t, "Board fields", Note("Reading the board's fields…")));
    if (fields.error) {
      return section.child(
        Note(`${fields.error}. The board needs gh's read:project scope: gh auth refresh -s read:project`, t.blocked),
      );
    }
    const options = this.boardStatuses(ws);
    const differs = options && JSON.stringify(options) !== JSON.stringify(ws.statuses);
    const statuses = h_flex()
      .flex_wrap()
      .gap(6)
      .children(
        ws.statuses.map((status, index) =>
          h_flex()
            .id(`st-status-${index}`)
            .h(22)
            .px(8)
            .gap(6)
            .items_center()
            .rounded(6)
            .bg(t.hover)
            .child(div().size(7).rounded(4).bg(statusColor(t, status)))
            .child(div().text_size(11.5).text_color(t.foreground).child(status)),
        ),
      );
    return section
      .when(fields.selects.length > 1, (el) =>
        el.child(
          this.field(
            t,
            "Status field",
            this.picker(
              t,
              "ws-status-field",
              ws.board.statusField,
              fields.selects.map((field) => ({
                value: field.name,
                label: field.name,
                sub: `${field.options.length} options`,
              })),
              (name) => {
                ws.board.statusField = name;
                this.useBoardStatuses(ws);
              },
            ),
          ),
        ),
      )
      .child(
        this.field(
          t,
          "Iteration field",
          this.picker(
            t,
            "ws-iteration-field",
            ws.board.iterationField || null,
            [
              { value: null, label: "None", sub: "no iteration filters" },
              ...fields.iterations.map((name) => ({ value: name, label: name })),
            ],
            (name) => (ws.board.iterationField = name ?? ""),
          ),
        ),
      )
      .child(
        this.field(
          t,
          "Statuses",
          v_flex()
            .gap(6)
            .child(statuses)
            .when(Boolean(differs), (el) =>
              el.child(
                h_flex()
                  .gap(8)
                  .items_center()
                  .child(Note("The board's statuses differ from these.", warningColor(t)))
                  .child(
                    TextButton("st-use-statuses", "Use the board's statuses", (cx) => {
                      this.useBoardStatuses(ws);
                      cx.notify();
                    }),
                  ),
              ),
            ),
          "In the board's order: the Board's columns and the widgets' status groups follow it.",
        ),
      );
  }
}
