// What the custom dashboards' Add widget drawer and widget settings panel work out, as data:
// which of the eight types the drawer lists for a search, what each one is ("Pull requests from
// a filter"), how many of a type a layout has ("N here"), the widget Add puts on the grid (its
// type's starting filter or source), which types Change type… offers, the draft a settings panel
// edits and whether it changed, and the chips a widget's search offers. No UI: widget-panels.js
// draws it, and `node --test` tests it.

import { hasTerm, termOf, valuesOf } from "./search-terms.js";
import { resolveSource } from "./sources.js";
import { defaultFilterFor, filterById, filtersFor } from "./filters.js";
import { ALL_REPOS, TYPES, canAdd, presetById } from "./widget-schema.js";

/** How many columns a stored layout has. */
const COLUMNS = 4;

/** A deep copy of plain JSON data. */
const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/**
 * Add widget's two groups, in its order: the lists, then the numbers (DashToday).
 */
export const TYPE_GROUPS = [
  { label: "Lists", types: ["prList", "issueList", "repoList", "milestone", "today"] },
  { label: "Numbers", types: ["statistics", "count", "action"] },
];

/** Every type in Add widget's order. */
export const TYPE_ORDER = TYPE_GROUPS.flatMap((group) => group.types);

/** The source kinds that have something to set; `branches`, `focus` and `repos` have none. */
const SETTABLE = new Set(["search", "board", "workflow", "milestone"]);

/** What each source kind is called where the settings panel lets you pick one. */
export const KIND_LABELS = {
  search: "A search",
  board: "A board filter",
  workflow: "A workflow",
  branches: "Default-branch checks",
  milestone: "A milestone",
  focus: "Your pins and todos",
  repos: "Repositories in scope",
};

/**
 * The workspace a scope shows.
 * @param {"*" | string | object | null | undefined} scope "*" for All repos, a workspace or its name.
 * @param {object} config The settings.
 * @returns {object | null} The workspace, or null on All repos (or for a name the settings lack).
 */
export function scopeWorkspace(scope, config) {
  if (!scope || scope === ALL_REPOS) return null;
  if (typeof scope === "object") return scope;
  return config?.workspaces?.find((ws) => ws.name === scope) ?? null;
}

/**
 * What a scope is called: "All repos", or the workspace's name.
 * @param {"*" | string | object | null | undefined} scope The scope.
 * @returns {string} The name.
 */
export const scopeName = (scope) =>
  !scope || scope === ALL_REPOS ? "All repos" : typeof scope === "string" ? scope : scope.name;

/**
 * What each type shows, in one line under its name in Add widget (DashFilters).
 */
export const TYPE_BLURBS = {
  prList: "Pull requests from a filter",
  issueList: "Issues or board items",
  repoList: "Checks, PRs, last push",
  milestone: "One milestone's progress",
  today: "Your pins and todos",
  statistics: "A filter, broken down",
  count: "A filter, counted",
  action: "A workflow's last run",
};

/**
 * How many widgets of a type a layout has, for Add widget's "N here".
 * @param {Array<{ type: string }>} layout The layout's widgets.
 * @param {string} type The type.
 * @returns {number}
 */
export const hereCount = (layout, type) => (layout ?? []).filter((widget) => widget?.type === type).length;

/**
 * Text folded for matching: lower case, curly quotes made straight, spaces squeezed.
 * @param {string} text Any text.
 * @returns {string}
 */
const folded = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The types Add widget lists for its "Find a type" field, in its order: every one with no search,
 * else those whose name or line has every word of it ("count" finds Count card, "workflow"
 * Action process).
 * @param {string} query The field's text.
 * @returns {string[]} The types.
 */
export function findTypes(query) {
  const words = folded(query).split(" ").filter(Boolean);
  return TYPE_ORDER.filter((type) => {
    const text = folded(`${TYPES[type].label} ${TYPE_BLURBS[type]}`);
    return words.every((word) => text.includes(word));
  });
}

/**
 * The words under a type in Add widget: what it shows, "once" for Today, and how many it has here.
 * @param {string} type The type.
 * @param {number} here How many the layout has (`hereCount`).
 * @returns {string} Such as "Pull requests from a filter · 2 here".
 */
export function typeSummary(type, here) {
  const once = type === "today" ? " · once per view" : "";
  return `${TYPE_BLURBS[type] ?? TYPES[type]?.label ?? type}${once}${here ? ` · ${here} here` : ""}`;
}

/**
 * The small drawing beside each type and preset in Add widget (DashToday's `.th`), as data that
 * widget-panels.js draws: rows from top to bottom, each one of
 * - `{ line, lead?, tag?, color? }`: a line `line` of the width long (0–1); `lead` puts a mark
 *   before it ("dot", "ring", "face", "box", "boxOn"), `tag` a short coloured chip after it;
 * - `{ digit, color }`: a big number;
 * - `{ bar: [{ w, color }] }`: a bar in coloured parts, `w` of the width each;
 * - `{ progress, color }`: a track filled `progress` of the way;
 * - `{ cells: [w, ...] }`: a table row's cells;
 * - `{ dot, line }`: a status dot and a short line, an action's last run;
 * - `{ strip: [color, ...] }`: an action's runs, oldest first.
 * Colours are roles the drawing maps to the theme: "line", "accent", "done", "blocked",
 * "warning", "working", "cyan", "blue" and "fg".
 */
const TYPE_SKETCHES = {
  prList: [{ line: 0.6 }, { line: 1 }, { line: 0.8 }, { line: 0.7 }],
  issueList: [{ line: 0.5 }, { line: 1 }, { line: 1 }, { line: 0.6 }],
  repoList: [
    { cells: [0.45, 0.2, 0.2] },
    { cells: [0.35, 0.2, 0.2] },
    { cells: [0.5, 0.2, 0.2] },
    { cells: [0.3, 0.2, 0.2] },
  ],
  milestone: [{ progress: 0.7, color: "done" }, { line: 1 }, { line: 0.4 }],
  today: [
    { line: 0.55, lead: "boxOn" },
    { line: 0.8, lead: "box" },
    { line: 0.45, lead: "box" },
  ],
  statistics: [
    { digit: "7", color: "fg" },
    {
      bar: [
        { w: 0.3, color: "blocked" },
        { w: 0.4, color: "warning" },
        { w: 0.3, color: "line" },
      ],
    },
  ],
  count: [{ digit: "2", color: "blocked" }, { bar: [{ w: 0.5, color: "blocked" }] }],
  action: [{ dot: "done", line: 0.5 }, { strip: ["done", "done", "blocked", "done", "done", "done"] }],
};

/**
 * The drawing beside a type in Add widget.
 * @param {string} type The type.
 * @returns {object[]} The drawing's rows (see `TYPE_SKETCHES`); empty for a type it doesn't know.
 */
export function sketchOf(type) {
  return TYPE_SKETCHES[type] || [];
}

/**
 * An empty source of a kind, as a Blank widget's settings start it (or a kind switch in them).
 * @param {string} kind The source kind.
 * @param {"*" | string | object} scope The layout's scope: a search looks at the shown workspace
 *   on a workspace's layout, and at every repo in scope on All repos.
 * @returns {object} The source.
 */
export function emptySource(kind, scope) {
  switch (kind) {
    case "search":
      return { kind, query: "", where: !scope || scope === ALL_REPOS ? "all" : "workspace" };
    case "board":
      return { kind, filter: "" };
    case "workflow":
      return { kind, workflow: "", branch: "main", events: ["schedule"], checks: [] };
    default:
      return { kind };
  }
}

/** The source a type starts with when it takes no filter: the default branches' checks, Next, and the rest's one. */
const STARTING_SOURCES = {
  action: { kind: "branches" },
  milestone: { kind: "milestone" },
  today: { kind: "focus" },
  repoList: { kind: "repos" },
};

/** Show options a type starts with over its defaults: a Statistics card starts by board status. */
const STARTING_SHOW = { statistics: { by: { kind: "status" } } };

/**
 * The widget Add widget puts on the grid for a type, not placed yet (`x`, `y` 0, no `id`): its
 * type's Show defaults at its default size, with a source that works at once (DashFilters): the
 * type's starting filter (filters.js `defaultFilterFor`: a PR list and a Count card on Waiting for
 * your review, an Issue list and a Statistics card on Your issues, the latter by board status), an
 * Action process on the default branches' checks, a Milestone on Next; Today and a Repository
 * list have nothing to set. No name: it is called by its filter's until you rename it.
 * @param {string} type The type.
 * @returns {{ type: string, show: object, source: object, x: number, y: number, w: number, h: number }}
 * @throws {Error} For a type there is none of.
 */
export function newWidget(type) {
  const spec = TYPES[type];
  if (!spec) throw new Error(`There is no widget type "${type}".`);
  const filter = defaultFilterFor(type);
  const source = filter ? { filter } : copy(STARTING_SOURCES[type] ?? emptySource(spec.sources[0], ALL_REPOS));
  const show = { ...copy(spec.showDefaults), ...copy(STARTING_SHOW[type] ?? {}) };
  return { type, show, source, x: 0, y: 0, ...spec.sizes.default };
}

/**
 * Whether a widget just added should open its settings by itself: a widget that reads a
 * workspace on All repos (DashToday: "a workspace widget asks once"), or one with no source.
 * @param {object} widget The widget.
 * @param {"*" | string | object} scope The layout's scope.
 * @param {object} config The settings.
 * @returns {"source" | "workspace" | null} What it needs, or null when it can show at once.
 */
export function needsSettings(widget, scope, config) {
  if (!widget?.source) return (TYPES[widget?.type]?.sources ?? []).some((kind) => SETTABLE.has(kind)) ? "source" : null;
  if (widget.source.filter) return null;
  const spec = resolveSource(widget, scope, config);
  if (spec?.missing === "workspace") return "workspace";
  if (spec?.missing === "source") return "source";
  return null;
}

/**
 * Where a widget Add widget just added opens its settings (DashFilters): at Workspace when it
 * reads one and none is shown (a Milestone on All repos), else at Filter for a type that takes
 * one, else nowhere (Today, a Repository list, an Action process on the default branches).
 * @param {object} widget The widget, as added.
 * @param {"*" | string | object} scope The layout's scope.
 * @param {object} config The settings.
 * @returns {"workspace" | "filter" | "source" | null}
 */
export function addedFocus(widget, scope, config) {
  const needs = needsSettings(widget, scope, config);
  if (needs) return needs;
  return ["prList", "issueList", "count", "statistics"].includes(widget?.type) ? "filter" : null;
}

/**
 * Whether a type can draw a saved filter: it is among filters.js `filtersFor` the type.
 * @param {string} type The type.
 * @param {string} id The filter.
 * @param {object[]} [stored] The stored filters.
 * @returns {boolean}
 */
const takesSaved = (type, id, stored) => filtersFor(stored ?? [], type).some((filter) => filter.id === id);

/**
 * The types Change type… offers a widget: the others that take its source's kind (a widget on a
 * saved filter, those that can draw that filter; one with no source, any that shares a kind with
 * its type), and Today only when the layout has none besides this widget.
 * @param {{ id?: string, type: string, source?: { kind?: string, filter?: string } }} widget The widget.
 * @param {Array<{ id?: string, type: string }>} [layout] The layout it is on.
 * @param {object[]} [stored] The stored filters, for a widget on a saved filter.
 * @returns {string[]} The types, in Add widget's order.
 */
export function compatibleTypes(widget, layout = [], stored = []) {
  const kind = widget?.source?.kind;
  const saved = widget?.source?.filter;
  const own = TYPES[widget?.type]?.sources ?? [];
  const others = (layout ?? []).filter((each) => each !== widget && (widget?.id == null || each?.id !== widget.id));
  return TYPE_ORDER.filter((type) => {
    if (type === widget?.type) return false;
    if (saved) return takesSaved(type, saved, stored) && canAdd(others, type);
    const takes = TYPES[type].sources;
    const fits = kind ? takes.includes(kind) : takes.some((each) => own.includes(each));
    return fits && canAdd(others, type);
  });
}

/**
 * A size kept within a type's limits and the 4 columns.
 * @param {{ w: number, h: number }} size The size.
 * @param {string} type The type.
 * @returns {{ w: number, h: number }}
 */
function sizeFor({ w, h }, type) {
  const { min, max } = TYPES[type].sizes;
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  return { w: clamp(w, min.w, Math.min(max.w, COLUMNS)), h: clamp(h, min.h, max.h) };
}

/**
 * A widget switched to another type (Change type…): its id, name, preset and source kept (a
 * source the new type doesn't take is dropped, so it has none to show until one is picked; a
 * saved filter stays when the new type can draw it), its Show options the new type's defaults,
 * and its size kept within the new type's limits. The caller re-places it on the grid, since a
 * bigger size can overlap its neighbours (dashboard-grid.js's `resize`).
 * @param {object} widget The widget.
 * @param {string} type The new type.
 * @param {object[]} [stored] The stored filters, for a widget on a saved filter.
 * @returns {object} A new widget.
 * @throws {Error} For a type there is none of.
 */
export function changeType(widget, type, stored = []) {
  if (!TYPES[type]) throw new Error(`There is no widget type "${type}".`);
  const next = { ...copy(widget), type, show: copy(TYPES[type].showDefaults), ...sizeFor(widget, type) };
  const source = next.source;
  const keeps = source?.filter ? takesSaved(type, source.filter, stored) : TYPES[type].sources.includes(source?.kind);
  if (source && !keeps) delete next.source;
  return next;
}

/**
 * A widget with a name typed for it (rename in place, or the settings' Name): an empty name, or
 * the name it would have anyway (its filter's, else its preset's), removes `name`, so the widget
 * is called by its filter again and follows it.
 * @param {object} widget The widget.
 * @param {string | null} name The name typed, or null for "back to the filter's name".
 * @param {object[]} [stored] The stored filters, for a widget on a saved filter.
 * @returns {object} A new widget.
 */
export function withName(widget, name, stored = []) {
  const next = copy(widget);
  const typed = typeof name === "string" ? name.trim() : "";
  if (!typed || typed === defaultName(widget, stored)) delete next.name;
  else next.name = typed;
  return next;
}

/**
 * The name a widget goes back to when its name is cleared: its saved filter's, else its
 * preset's, else its type's label.
 * @param {object} widget The widget.
 * @param {object[]} [stored] The stored filters.
 * @returns {string}
 */
export function defaultName(widget, stored = []) {
  const filter = widget?.source?.filter ? filterById(stored ?? [], widget.source.filter) : null;
  return filter?.name ?? presetById(widget?.preset)?.name ?? TYPES[widget?.type]?.label ?? "Widget";
}

/**
 * A source tidied as it is stored: blank optional fields left out, `events` and `checks` without
 * empty entries, and a workflow's branch "main" when it is empty.
 * @param {object | undefined} source The source.
 * @returns {object | undefined}
 */
function tidySource(source) {
  if (!source || typeof source !== "object") return undefined;
  if (typeof source.filter === "string") return { filter: source.filter };
  const next = copy(source);
  if (typeof next.workspace === "string" && !next.workspace.trim()) delete next.workspace;
  if (typeof next.workspace === "string") next.workspace = next.workspace.trim();
  if (next.kind === "search") {
    next.query = String(next.query ?? "").trim();
    if (next.where === undefined) delete next.where;
    if (typeof next.labelMatch === "string") next.labelMatch = next.labelMatch.trim();
  }
  if (next.kind === "board") next.filter = String(next.filter ?? "").trim();
  if (next.kind === "workflow") {
    next.workflow = String(next.workflow ?? "").trim();
    next.branch = String(next.branch ?? "").trim() || "main";
    next.events = (next.events ?? []).filter(Boolean);
    next.checks = (next.checks ?? [])
      .map((check) => (typeof check === "string" ? check.trim() : check))
      .filter(Boolean);
  }
  if (next.kind === "milestone" && next.pick === undefined) delete next.pick;
  return next;
}

/**
 * A settings panel's draft as it is saved: the name as `withName` keeps it, the source tidied.
 * @param {object} draft The draft.
 * @param {object[]} [stored] The stored filters, for a widget on a saved filter.
 * @returns {object} A new widget.
 */
export function cleanWidget(draft, stored = []) {
  const next = withName(draft, draft?.name ?? null, stored);
  const source = tidySource(next.source);
  if (source) next.source = source;
  else delete next.source;
  return next;
}

/**
 * JSON with every object's keys sorted, so equal widgets read the same.
 * @param {any} value Plain data.
 * @returns {string}
 */
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * Whether a settings panel's draft changes the widget it was opened on, once both are cleaned
 * (a name typed back to the preset's, or a search with a space at its end, is no change).
 * @param {object} original The widget the panel opened on.
 * @param {object} draft The draft.
 * @returns {boolean}
 */
export const widgetChanged = (original, draft) => stable(cleanWidget(original)) !== stable(cleanWidget(draft));

/**
 * What changed between a widget and its draft, by part, for the panel's "2 changes" line.
 * @param {object} original The widget the panel opened on.
 * @param {object} draft The draft.
 * @param {object[]} [stored] The stored filters, for a widget on a saved filter.
 * @returns {string[]} The parts changed, of "name", "type", "source", "show" and "size".
 */
export function changedParts(original, draft, stored = []) {
  const a = cleanWidget(original, stored);
  const b = cleanWidget(draft, stored);
  const parts = [];
  if ((a.name ?? null) !== (b.name ?? null)) parts.push("name");
  if (a.type !== b.type) parts.push("type");
  if (stable(a.source) !== stable(b.source)) parts.push("source");
  if (stable(a.show) !== stable(b.show)) parts.push("show");
  if (a.w !== b.w || a.h !== b.h) parts.push("size");
  return parts;
}

/** The chips a PR search offers, as Your open PRs' and Waiting for your review's filters do. */
const PR_CHIPS = [
  { term: "is:open", label: "Open" },
  { term: "author:@me", label: "Mine" },
  { term: "review-requested:@me", label: "Review requested" },
  { term: "draft:false", label: "Not draft" },
];

/** The chips an issue search offers, as Your issues' and Open bugs' filters do. */
const ISSUE_CHIPS = [
  { term: "is:open", label: "Open" },
  { term: "assignee:@me", label: "Assigned to me" },
  { term: "no:assignee", label: "Unassigned" },
  { term: "type:Bug", label: "Bugs only" },
];

/**
 * Whether a widget's search is about PRs: a PR list's always is, an issue list's never, and a
 * number's when its search says `is:pr`.
 * @param {string} type The widget's type.
 * @param {string} query The search.
 * @returns {boolean}
 */
export const searchesPrs = (type, query) => type === "prList" || (type !== "issueList" && hasTerm(query, "is:pr"));

/**
 * The chips a widget's search offers in its settings, as the card filter's: a term each turns on
 * and off, PR or issue ones by what it searches, then one per label in the search.
 * @param {string} type The widget's type.
 * @param {string} query The search as it stands.
 * @returns {{ term: string, label: string, on: boolean }[]}
 */
export function searchChips(type, query) {
  const own = searchesPrs(type, query) ? PR_CHIPS : ISSUE_CHIPS;
  const labels = valuesOf(query, "label").map((label) => ({ term: termOf("label", label), label: `label ${label}` }));
  return [...own, ...labels].map((chip) => ({ ...chip, on: hasTerm(query, chip.term) }));
}

/**
 * A search source's Where, its default filled in: the shown workspace on a workspace's layout,
 * every repo in scope on All repos.
 * @param {{ where?: string | object }} source The source.
 * @param {"*" | string | object} scope The layout's scope.
 * @returns {"all" | "workspace" | { workspace: string }}
 */
export const whereOf = (source, scope) => source?.where ?? (!scope || scope === ALL_REPOS ? "all" : "workspace");

/**
 * The workspaces a source can name, for its Workspace field: every one for a search, and only
 * those with a repository (a workflow, a milestone) or a board (a board filter) for the others.
 * @param {object} config The settings.
 * @param {string} kind The source's kind.
 * @returns {string[]} Their names, in the settings' order.
 */
export function workspaceChoices(config, kind) {
  const needs = kind === "board" ? "board" : kind === "workflow" || kind === "milestone" ? "repo" : null;
  return (config?.workspaces ?? []).filter((ws) => !needs || ws[needs]).map((ws) => ws.name);
}
