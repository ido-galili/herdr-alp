// What the custom dashboards' Add widget drawer and widget settings panel work out, as data:
// which types and presets the drawer lists for a search, how many of a
// type a layout has ("N here"), which presets the shown scope can't take and why, a Blank widget,
// which types Change type… offers, the draft a settings panel edits and whether it changed, the
// chips a widget's search offers, and Settings › Card filters' rows for the saved layouts. No UI:
// widget-panels.js draws it, and `node --test` tests it.

import { withDashboardLayout } from "./config.js";
import { hasTerm, termOf, valuesOf } from "./search-terms.js";
import { resolveSource } from "./sources.js";
import { normalizeViews } from "./views.js";
import { ALL_REPOS, OVERVIEW, PRESETS, TYPES, canAdd, presetById, widgetName } from "./widget-schema.js";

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
 * A type's presets, in PRESETS' order.
 * @param {string} type The type.
 * @returns {object[]} The presets.
 */
export const presetsOf = (type) => PRESETS.filter((preset) => preset.type === type);

/**
 * Whether a type has a Blank in Add widget: only a type with a source to set does (a Blank
 * Today or Repository list would be its one preset).
 * @param {string} type The type.
 * @returns {boolean}
 */
export const hasBlank = (type) => (TYPES[type]?.sources ?? []).some((kind) => SETTABLE.has(kind));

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
 * What Add widget lists for its search field: every type in its order, each with its presets and
 * whether it has a Blank. With a search, a preset is listed when every word of the search is in
 * its name or its type's label, and a type only when it has one listed (or its label matches,
 * which lists its Blank too). "triage" finds To triage under Count card.
 * @param {string} query The search field's text.
 * @returns {{ type: string, presets: string[], blank: boolean }[]} The types, in Add widget's
 *   order, with their listed presets' ids.
 */
export function findPresets(query) {
  const words = folded(query).split(" ").filter(Boolean);
  const all = (text) => words.every((word) => folded(text).includes(word));
  const found = [];
  for (const type of TYPE_ORDER) {
    const label = TYPES[type].label;
    const presets = presetsOf(type)
      .filter((preset) => !words.length || all(`${preset.name} ${label}`))
      .map((preset) => preset.id);
    const typeMatches = !words.length || all(label) || (hasBlank(type) && all(`blank ${label}`));
    if (presets.length || typeMatches) found.push({ type, presets, blank: hasBlank(type) && typeMatches });
  }
  return found;
}

/**
 * Whether a preset can be added to the shown scope, as Add widget greys it out: a preset that
 * needs a repository or a board can't go on a workspace that has none, nor on All repos when no
 * workspace has one. On All repos such a preset asks for a workspace once added.
 * @param {object | string} preset The preset, or its id.
 * @param {"*" | string | object} scope The layout's scope.
 * @param {object} config The settings.
 * @returns {{ disabled: boolean, reason: string | null, asks: boolean }} `reason` says why it
 *   is greyed out; `asks` is true when its settings will ask for a workspace.
 */
export function presetState(preset, scope, config) {
  const found = typeof preset === "string" ? presetById(preset) : preset;
  const needs = found?.needs ?? null;
  if (!needs) return { disabled: false, reason: null, asks: false };
  const word = needs === "repo" ? "repository" : "board";
  const ws = scopeWorkspace(scope, config);
  if (ws) {
    return ws[needs]
      ? { disabled: false, reason: null, asks: false }
      : { disabled: true, reason: `${ws.name} has no ${word}`, asks: false };
  }
  const any = (config?.workspaces ?? []).some((each) => each[needs]);
  return any
    ? { disabled: false, reason: null, asks: true }
    : { disabled: true, reason: `No workspace has a ${word}`, asks: false };
}

/**
 * The words under a type in Add widget: its presets' names, "or Blank", and how many it has here.
 * @param {string} type The type.
 * @param {number} here How many the layout has (`hereCount`).
 * @returns {string} Such as "Waiting for your review, Your open PRs, Open PRs, Waiting on CI, or Blank · 2 here".
 */
export function typeSummary(type, here) {
  const names = presetsOf(type).map((preset) => preset.name);
  if (hasBlank(type)) names.push("Blank");
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")}, or ${names[names.length - 1]}` : (names[0] ?? "");
  const once = type === "today" ? " · once per view" : "";
  return `${list}${once}${here ? ` · ${here} here` : ""}`;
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
 * A count preset's drawing: its number and a short bar, in its colour.
 * @param {string} digit The number drawn.
 * @param {string} color Its colour's role.
 * @param {number} w How long the bar is (0–1).
 * @returns {object[]} The drawing's rows.
 */
const countSketch = (digit, color, w) => [{ digit, color }, { bar: [{ w, color }] }];

/**
 * A statistics preset's drawing: its number over a bar in its parts' colours.
 * @param {string} digit The number drawn.
 * @param {Array<[number, string]>} parts Each part's length (0–1) and colour's role.
 * @returns {object[]} The drawing's rows.
 */
const statisticsSketch = (digit, parts) => [{ digit, color: "fg" }, { bar: parts.map(([w, color]) => ({ w, color })) }];

/** Each preset's drawing, a variation of its type's; a preset missing here draws its type's. */
const PRESET_SKETCHES = {
  reviews: [
    { line: 0.5, tag: "warning" },
    { line: 0.7, tag: "done" },
    { line: 0.45, tag: "working" },
    { line: 0.6, tag: "done" },
  ],
  myPrs: [{ line: 0.6, tag: "done" }, { line: 0.45, tag: "blocked" }, { line: 0.7, tag: "done" }, { line: 0.5 }],
  openPrs: [
    { line: 0.6, lead: "face" },
    { line: 0.8, lead: "face" },
    { line: 0.5, lead: "face" },
    { line: 0.7, lead: "face" },
  ],
  waitingOnCi: [
    { line: 0.6, lead: "dot", color: "working" },
    { line: 0.8, lead: "dot", color: "working" },
    { line: 0.5, lead: "dot", color: "working" },
  ],
  mine: [
    { line: 0.3, lead: "dot", color: "accent" },
    { line: 0.9 },
    { line: 0.7 },
    { line: 0.35, lead: "dot", color: "working" },
  ],
  inFlight: [
    { line: 0.7, lead: "face", tag: "working" },
    { line: 0.5, lead: "face", tag: "accent" },
    { line: 0.8, lead: "face", tag: "working" },
  ],
  unassigned: [
    { line: 0.7, lead: "ring", color: "warning" },
    { line: 0.5, lead: "ring", color: "warning" },
    { line: 0.8, lead: "ring", color: "warning" },
  ],
  triage: countSketch("5", "warning", 0.4),
  customer: countSketch("3", "cyan", 0.6),
  yourFailingPrs: countSketch("2", "blocked", 0.5),
  reviewCount: countSketch("3", "accent", 0.45),
  myPrsCount: countSketch("4", "done", 0.6),
  mineCount: countSketch("6", "blue", 0.7),
  openBugs: statisticsSketch("7", [
    [0.3, "blocked"],
    [0.4, "warning"],
    [0.3, "line"],
  ]),
  myPrsByDecision: statisticsSketch("4", [
    [0.5, "done"],
    [0.25, "blocked"],
    [0.25, "line"],
  ]),
  mineByStatus: statisticsSketch("6", [
    [0.3, "accent"],
    [0.3, "working"],
    [0.4, "done"],
  ]),
  nightly: TYPE_SKETCHES.action,
  redBranches: [{ dot: "blocked", line: 0.5 }, { bar: [{ w: 0.7, color: "blocked" }] }],
  deploy: [{ dot: "done", line: 0.6 }, { strip: ["done", "done", "done", "done", "done", "done"] }],
  release: [{ dot: "accent", line: 0.4 }, { strip: ["done", "done", "done", "working"] }],
  milestone: TYPE_SKETCHES.milestone,
  noMilestone: [{ progress: 0, color: "line" }, { line: 0.8 }, { line: 0.6 }],
  today: TYPE_SKETCHES.today,
  repos: TYPE_SKETCHES.repoList,
};

/**
 * The drawing beside a type, or one of its presets, in Add widget.
 * @param {string} type The type.
 * @param {string | null} [presetId] A preset of it, or null for the type's own.
 * @returns {object[]} The drawing's rows (see `TYPE_SKETCHES`); empty for a type it doesn't know.
 */
export function sketchOf(type, presetId = null) {
  return (presetId && PRESET_SKETCHES[presetId]) || TYPE_SKETCHES[type] || [];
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

/**
 * A Blank widget of a type, not placed yet (`x`, `y` 0, no `id`): no preset and no source, its
 * type's Show defaults, at its type's default size. Until a source is set it says "Set a search
 * in its settings" in place of data; a type with nothing to set gets its one source.
 * @param {string} type The type.
 * @returns {{ type: string, show: object, x: number, y: number, w: number, h: number, source?: object }}
 * @throws {Error} For a type there is none of.
 */
export function blankWidget(type) {
  const spec = TYPES[type];
  if (!spec) throw new Error(`There is no widget type "${type}".`);
  const widget = { type, show: copy(spec.showDefaults), x: 0, y: 0, ...spec.sizes.default };
  if (!hasBlank(type)) widget.source = emptySource(spec.sources[0], ALL_REPOS);
  return widget;
}

/**
 * Whether a widget just added should open its settings by itself: a Blank (no source yet, at the
 * Source field), or a widget that reads a workspace on All repos (DashToday: "a workspace widget
 * asks once").
 * @param {object} widget The widget.
 * @param {"*" | string | object} scope The layout's scope.
 * @param {object} config The settings.
 * @returns {"source" | "workspace" | null} What it needs, or null when it can show at once.
 */
export function needsSettings(widget, scope, config) {
  if (!widget?.source) return hasBlank(widget?.type) ? "source" : null;
  const spec = resolveSource(widget, scope, config);
  if (spec?.missing === "workspace") return "workspace";
  if (spec?.missing === "source") return "source";
  return null;
}

/**
 * The types Change type… offers a widget: the others that take its source's kind (a Blank, with
 * no source, any that shares a kind with its type), and Today only when the layout has none
 * besides this widget.
 * @param {{ id?: string, type: string, source?: { kind: string } }} widget The widget.
 * @param {Array<{ id?: string, type: string }>} [layout] The layout it is on.
 * @returns {string[]} The types, in Add widget's order.
 */
export function compatibleTypes(widget, layout = []) {
  const kind = widget?.source?.kind;
  const own = TYPES[widget?.type]?.sources ?? [];
  const others = (layout ?? []).filter((each) => each !== widget && (widget?.id == null || each?.id !== widget.id));
  return TYPE_ORDER.filter((type) => {
    if (type === widget?.type) return false;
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
 * source the new type doesn't take is dropped, so it becomes a Blank), its Show options the new
 * type's defaults, and its size kept within the new type's limits. The caller re-places it on the
 * grid, since a bigger size can overlap its neighbours (dashboard-grid.js's `resize`).
 * @param {object} widget The widget.
 * @param {string} type The new type.
 * @returns {object} A new widget.
 * @throws {Error} For a type there is none of.
 */
export function changeType(widget, type) {
  if (!TYPES[type]) throw new Error(`There is no widget type "${type}".`);
  const next = { ...copy(widget), type, show: copy(TYPES[type].showDefaults), ...sizeFor(widget, type) };
  if (next.source && !TYPES[type].sources.includes(next.source.kind)) delete next.source;
  return next;
}

/**
 * A widget with a name typed for it (rename in place, or the settings' Name): an empty name, or
 * the preset's own name, removes `name`, so the widget is called by its preset again.
 * @param {object} widget The widget.
 * @param {string | null} name The name typed, or null for "back to the preset's name".
 * @returns {object} A new widget.
 */
export function withName(widget, name) {
  const next = copy(widget);
  const typed = typeof name === "string" ? name.trim() : "";
  const fallback = presetById(widget?.preset)?.name ?? TYPES[widget?.type]?.label ?? "";
  if (!typed || typed === fallback) delete next.name;
  else next.name = typed;
  return next;
}

/**
 * The name a widget goes back to with Reset: its preset's, else its type's label.
 * @param {object} widget The widget.
 * @returns {string}
 */
export const defaultName = (widget) => presetById(widget?.preset)?.name ?? TYPES[widget?.type]?.label ?? "Widget";

/**
 * A source tidied as it is stored: blank optional fields left out, `events` and `checks` without
 * empty entries, and a workflow's branch "main" when it is empty.
 * @param {object | undefined} source The source.
 * @returns {object | undefined}
 */
function tidySource(source) {
  if (!source || typeof source !== "object") return undefined;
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
 * @returns {object} A new widget.
 */
export function cleanWidget(draft) {
  const next = withName(draft, draft?.name ?? null);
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
 * @returns {string[]} The parts changed, of "name", "type", "source", "show" and "size".
 */
export function changedParts(original, draft) {
  const a = cleanWidget(original);
  const b = cleanWidget(draft);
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

/** The views' names, by id, for Settings › Card filters' headings. */
const VIEW_NAMES = { [OVERVIEW]: "Overview" };

/**
 * Settings › Card filters' rows for the saved layouts: one per widget whose source is a search or
 * a board filter, under "<view> · <scope>". A saved layout keeps its own searches (the settings'
 * card searches only fill the default layouts), so this is where they are listed.
 * @param {{ dashboards?: object }} draft The settings being edited (normalizeConfig's shape).
 * @param {{ dashboards?: object } | null} saved The settings as the file has them.
 * @returns {{ id: string, viewId: string, scopeKey: string, widgetId: string, widget: object,
 *   field: "query" | "filter", group: string, groupKey: string, label: string, value: string,
 *   saved: string | null, board: boolean }[]} `field` is the source's key the row edits (a board
 *   filter's is in the Board's syntax), `saved` the file's value (null for a widget not saved yet).
 */
export function widgetFilterRows(draft, saved) {
  const rows = [];
  // A view's name as its tab shows it; a layout of a view that is gone keeps its id.
  const names = new Map(normalizeViews(draft?.views).map((view) => [view.id, view.name]));
  for (const [viewIndex, [viewId, scopes]] of Object.entries(draft?.dashboards ?? {}).entries()) {
    for (const [scopeIndex, [scopeKey, widgets]] of Object.entries(scopes ?? {}).entries()) {
      if (!Array.isArray(widgets)) continue;
      const stored = saved?.dashboards?.[viewId]?.[scopeKey] ?? [];
      for (const widget of widgets) {
        const kind = widget?.source?.kind;
        if (kind !== "search" && kind !== "board") continue;
        const field = kind === "board" ? "filter" : "query";
        const before = stored.find((each) => each?.id === widget.id);
        rows.push({
          // Indexes, not names: a workspace's name can hold anything.
          id: `stw-${viewIndex}-${scopeIndex}-${String(widget.id).replace(/[^\w-]/g, "_")}`,
          viewId,
          scopeKey,
          widgetId: widget.id,
          widget,
          field,
          group: `${names.get(viewId) ?? VIEW_NAMES[viewId] ?? viewId} · ${scopeName(scopeKey)}`,
          groupKey: `${viewId}:${scopeKey}`,
          label: widgetName(widget),
          value: String(widget.source[field] ?? ""),
          saved: before?.source?.kind === kind ? String(before.source[field] ?? "") : null,
          board: kind === "board",
        });
      }
    }
  }
  return rows;
}

/**
 * The settings with one widget's search (or board filter) written, through `withDashboardLayout`:
 * the filter dialog's Save on a widget. A scope with no saved layout is written from `layout` (the
 * default layout on show), which saves it, so a default layout's widget can be edited too.
 * @param {object} raw The parsed settings file.
 * @param {string} viewId The view, "dashboard" for the Overview.
 * @param {string} scopeKey "*" for All repos, else the workspace's name.
 * @param {string} widgetId The widget's id.
 * @param {string} text The search, or a board source's filter.
 * @param {{ layout?: object[] }} [options] `layout`: the layout on show, for a scope the file has
 *   no layout for.
 * @returns {object} A new object to write; `raw` is not changed.
 * @throws {Error} When the layout has no such widget, or its source is not a search or a board filter.
 */
export function withWidgetSearch(raw, viewId, scopeKey, widgetId, text, { layout } = {}) {
  const stored = raw?.dashboards?.[viewId]?.[scopeKey];
  const widgets = copy(Array.isArray(stored) ? stored : (layout ?? []));
  const widget = widgets.find((each) => each?.id === widgetId);
  if (!widget) throw new Error("That widget is no longer on its dashboard: open the dashboard and try again.");
  const kind = widget.source?.kind;
  if (kind !== "search" && kind !== "board") throw new Error("That widget has no search to filter.");
  widget.source[kind === "board" ? "filter" : "query"] = String(text ?? "").trim();
  return withDashboardLayout(raw, viewId, scopeKey, widgets);
}
