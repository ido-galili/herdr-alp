# Alp

A calm, dark Herdr window for running coding agents, where you watch over the herd rather than fence it. A sidebar on the left holds your agent account's usage limits (session and weekly, with how close each reset is), your spaces and your agents. On the right the active tab's panes sit as rounded cards, each with a header showing what runs there: the agent, its folder, its model, reasoning effort and context fill, its worktree and branch, and whether it is working, needs you, or is done.

![Alp](preview.png)

## What you see

Left to right:

- **Sidebar**, 268px wide (min 44, max 480, not draggable), on the theme's `chrome` background:
  - **Brand row**, 46px: `alp-chrome`, the shipped `workspace-chrome` header (app name, search, sidebar toggle) with Alp's 60px rail. Drags the window.
  - **Usage limits**, 96px: two rows, `Session` (5-hour window) and `Weekly` (7-day window). Each row: the label (11.5px, `foreground`, medium), the used percentage right after it (semibold, colored by level), and `4h 11m left` / `5d 16h left` right-aligned in `dim`. Under it an 8px bar with 4px rounding: `border` track, fill in the level color. The row's tooltip has the full text: used, how much of the window's time is gone, and the reset ("Weekly: 74% used, 55% of the time gone · resets in 3d 4h"). Level colors: `accent` below 70%, `warning` from 70%, `blocked` from 90%, `dim` with no data (`–`). A 1px `border` line closes the block.
  - **Alp entry**, 40px, between the usage limits and Spaces (the first block after `limits` in `sidebar-lists`): `alp-chrome` with `props: { alp: true }`. A 28px row, 8px radius, centred in the block and 8px in from each side; the usage limits' own 1px `border` line is over it, and the block draws one under it: Alp's llama (`mods/alp/alp.png`, 16px), 9px, then "Alp" (13px, `muted`, `foreground` on `hover`). On the rail, the llama alone in a 32px cell. While `work-stack` shows `alp-view` it is lit as the active space's row is (`selected` fill, `foreground`). A click runs `layout.select {stack: "work-stack", child: "alp-view"}` (tooltip "Show Alp"); while Alp shows it goes back to the terminal you were in (tooltip "Back to <pane name or title> · <tab name>", read from `focused()`): `layout.select` to `work-body` alone, since showing Alp leaves Herdr's focus on that terminal. Alp's header ends in "Back to terminal" (a `text` button: no fill, no frame, the terminal icon) that does the same (same tooltip), only in the `alp-view` copy while it shows. `back-to-terminal.js` holds both: one copy in `alp-chrome`, one in `alp`, kept the same (a test checks). Any change of the active space or tab while Alp shows (a space in the sidebar, a key, a tab Alp opens) selects `work-body`, so that tab shows. While Alp shows, no space (row or rail avatar) and no agent row in `alp-spaces` and `alp-agents` is lit: the entry is the one lit item. A click on any of them, the space or agent you came from too, selects `work-body` first, then `space.select` or `pane.focus`, so it shows in one click.
  - **Spaces** and **Agents**: `alp-spaces` and `alp-agents`, the shipped lists with Alp's changes. Spaces is as tall as its rows (up to 300px, then it scrolls); Agents gets the rest (each at least 90px).
  - **Footer**, 41px: `alp-chrome` in footer mode (Settings alone; Add machine is in the Spaces "+" menu).
- **Work area**:
  - **Body**, a stack of the terminals and Alp (`alp-view`), swapped from the sidebar's Alp entry. The terminals' side (`work-body`) is a column: the tab bar, then the panes, so the tab bar goes away while Alp shows and Alp takes the whole column.
    - **Tabs**, 42px: Alp's tab bar (`alp-tabs`, the shipped `tabs` with buttons added). Drags the window. Left to right: the tabs, +, a 1px line, Basecamp (icon-only), then the window buttons where the platform draws none.
    - **Panes**, 8px padding and gap: the active tab's panes, each a card with `background` fill, 1px `border` outline (1px `accent` when focused), 10px radius, 8px between cards, framed even when alone.
    - **Alp** (`alp-view`, `window_drag`, `props: { windowDrag: true }`): only a press on its header's blank room reaches the block and drags the window; Alp stops every other press, and its header's controls keep theirs. Where the platform draws no window buttons, Alp's header ends in them (minimize, maximize, close), the tab bar's drawings.
  - **Runs panel**, 280px (140–720), hidden at first, between the body and the status bar: a 34px bar, then the selected run's terminal beside a 220px Runs list (see Runs, below).
  - **Status bar**, 28px: `alp-status`, the shipped `workspace-status` with a Runs button after the commands hint, at the right end.
- **Basecamp**, the one right dock, 360px (300–900), hidden at first, the root row's last child, on `chrome`: a 42px tab strip (`alp-basecamp`) over a stack of Files, Changes, Today and Run (see Basecamp, below).
- **Status tiles**: every agent status is a still 16px tile (4px radius), the status's colour on that colour at 15% opacity: `working` with Herdr's `spinner.svg` ring, stopped; `blocked` with a bold "!"; `done` with a check; idle in `dim` at 20% with a hollow 8px ring. The sidebar rows and their sub-agents, the folded rail (12px, on a ring of the row's background), the tabs and the "+N" list, and Herds all draw them. Nothing turns: an animation redraws the whole window about 30 times a second for as long as an agent works.
- Theme: Dracula, shipped as the layout's own theme `themes/alp.json` (background `#282a36`, chrome `#21222c`, border `#44475a`, hover `#343746`, muted `#bfbfd0`, dim `#8b95c9`, accent `#bd93f9`, working `#f1fa8c`, warning `#ffb86c`, blocked `#ff5555`, done `#50fa7b`) and set as the root's `theme`. Every color below is a theme name, so another theme from the picker restyles it all. One meaning per color: `working` (yellow) is working or running only, `warning` (orange) marks warnings (usage and context over 70%, stale data, unsaved edits, unassigned, close deadlines, changed on disk); mods fall back to `#ffb86c` when a theme has no `warning`. Words come in Alp's type scale (18, 14, 13, 12.5, 12 and 11.5px: see **The look** under Alp), never under 11.5px; only a single glyph that isn't a word (×, ▾, ✓, a digit in a badge, an avatar's letter) may be smaller. Words reach 4.5:1 against what they sit on.
- Window: `canvas` background, no title bar (traffic lights at 12,16), 1px `border` dividers, terminal padding 14×12.

**Pane header**, 30px, always shown, at the top of each card, 12px text on `background` with a 1px `border` bottom line. Left to right:

1. The program's icon (14px; tinted `dim` when the program table marks it tintable); its tooltip names the program (`Claude Code`, the shell). A program with no icon shows its name instead (medium weight, `foreground`, truncated at 260px), so the header never starts blank.
2. Status, right after the icon: a `Needs you` chip (semibold, `blocked` text on `blocked` at 15% opacity) when blocked; the same chip in `working` with the still ring and "Working" while working; the done or idle status tile otherwise.
3. One muted line in `dim`, taking the free space: `folder · [branch icon] branch`, or in a linked git worktree the worktree first, `[worktree icon] <worktree> · [branch icon] branch` (the folder shows after it only when it is a subfolder). Outside git, just the folder. A narrow pane cuts the folder and branch first and the worktree's name only after them. Tooltip: the full path, plus "Linked worktree of <repo>".
4. Chips (Alp's chip: 20px high, 6px side padding, 5px radius, `hover` fill, 11.5px text), only for an agent that reports status: the model and reasoning effort in one chip in `foreground` (`claude-opus-5-5` + `high` → `Opus 5.5 · high`); the context fill as "context" in `muted`, a 44×5px bar and the percentage, colored `accent`, `warning` from 70%, `blocked` from 90%.
5. Only while the header is hovered or the pane focused, four icon buttons, each Alp's small icon button (a 24px square, 7px radius, a 13px icon) in `dim` (hover: `hover` fill, `foreground`) with what it does as its tooltip: split right, split down, zoom/unzoom, then a 1px divider and close.

An Alp page that is its tab's only pane (a `tab.new` copy) gets no header: the strip is drawn in `canvas`, so it looks like the pinned Alp view. A Files editor pane gets an empty one (it draws its own top line).

## How it behaves

- **working**: a `Working` chip with the still ring in the header; the agents list and tabs show the working tile.
- **blocked**: `Needs you` chip in the header.
- **done**: the done tile.
- **idle**: the idle tile.
- Clicking a pane header focuses that pane. The four buttons split it right or down, zoom/unzoom it, or close it; their clicks don't also focus.
- The chips follow the agent live: a `/model` or `/effort` change shows on the next prompt, the context bar after each answer. After `/clear` the context bar disappears until the next answer; when the agent exits, all its chips disappear.
- If something else runs in the terminal later, stale chips stay hidden: they show only when the status file's `agent` matches the program in the pane.
- The limits refresh every 5 seconds and the "left" text every 30 seconds. With the sidebar folded under 160px the block becomes a 32px rail cell: a gauge icon, the session percentage, a 24×3px bar and a clock with the time to reset (`4h`, `12m`); the full text is its tooltip. The cell has the same 10px top padding as the unfolded rows, and the block shrinks from 96px to 82px so the space under it matches too; unfolding restores 96px.

## Built from

- **Layout** `layouts/alp.json`, cloned from the shipped `main` (0.1.14): `root` row with `"theme": "alp"` → `sidebar` column (`brand` block, `sidebar-lists` column of `limits` / `alp-entry` / `spaces` / `agents` blocks, `sidebar-footer` block) and `work` column (`work-stack` stack (active `work-body`) of the `work-body` column (the `tabs` block showing `alp-tabs`, then the `work-panes` row with the `main` block) and the `alp-view` block showing `alp`, hidden `bottom-panel` column, `status` block showing `alp-status`) and the hidden `basecamp` column (the dock: `basecamp-header` block, `basecamp-body` stack of `files` / `changes` / `basecamp-daypack` / `basecamp-run`). `main` shows `{ "tab": "active" }` with a `pane` frame whose `header` is `{ "content": { "mod": "alp-pane-agent" }, "reveal": "always", "height": 30, "position": "top" }`.
- **Shipped mods used**: `changes`. Cloned with Alp's changes: `alp-chrome` from `workspace-chrome` (brand, the Alp entry with `props: { alp: true }`, and footer with `props: { footer: true }`), `alp-spaces` from `spaces`, `alp-agents` from `agents`. Art borrowed from `workspace-chrome`: `clock.svg`, `spinner.svg`, `check.svg`, `branch.svg`.
- **`mods/alp-tabs`**, cloned from the shipped `tabs` (0.1.16) with `mod.clone`, which rewrote its own art paths. Added, marked at the top of `main.js`:
  - The space's tabs shrink evenly to a minimum width (48px of name, at most 170), then "+N" lists the rest (the "!" tile on it when one needs you). A tab with an agent shows its status tile (working, "!", done or idle; a plain shell has none), a zoomed one an expand icon (tooltip "Zoomed: one pane fills this tab. Click to show all panes."; a click unzooms). The active tab has a ⋯, the same menu as a right-click: Rename, Show all panes (when zoomed), Move left, Move right, New tab, then Put away (`tab.settle`, its tooltip saying what that does) and Close; the pointer and the arrow keys move one highlight, Enter and Esc work in it.
  - After + and a 1px × 16px `border` line (5px each side), icon buttons, each a 26px square with a 15px Lucide icon (copied into `mods/alp-tabs/`): `muted` on `chrome` while off, `foreground` on `selected` while on, `foreground` on `hover` under the pointer. The shipped labelled Files and Changes pills are gone: Files and Changes are tabs of the dock.
  - Alp (`dashboard.svg`, layout-dashboard), only when the layout has no `work-stack` with `alp-view` (whose Alp is the sidebar's entry): a click goes to the tab of the space's Alp pane (`panes()` with `mod: "alp"`) or runs `tab.new {mod: "alp", name: "Alp"}`. On while that tab shows. Tooltip "Open Alp" or "Go to Alp". The Alp tab itself shows the same icon at 14px before its name (`foreground` while active, `muted` otherwise).
  - Basecamp (`panel-right.svg`), last, only when the layout has a `basecamp` node: on while the dock shows; it shows the dock on the tab it last showed, or hides it. Its tooltip names the dock's tabs with their counts: "Show Basecamp: Files, Changes (2 changed), Today (1 open) and Run (1 running)", counting changed files (the read-only `git status` the Changes tab runs, at most every 10 s, also shared as `alp.changedFiles` for the dock's strip and drawn as an `accent` badge on the icon), open Today items (from `~/.local/state/alp/focus.json`, again whenever `shared("alp.focusStamp")` changes) and running runs (a live terminal with an `alp.run` label and no `alp.run.exit`).
  - The dock is remembered per space in `localStorage` `dock` (null, or the stack child it shows): switching to a space shows its choice; a space with none leaves the dock as it is. The first time, it is made from the older `panels` key (a space whose Files or Changes panel was open opens the dock on that tab; the others get Basecamp's state).
- **`mods/alp-usage-limits`**: a `View` reading `~/.local/state/herdr-agents/limits.json` with `readTextFile(home() + …)`, picking the entry for `props.agent` (default `"claude"`). Uses `theme()` and `layout()` (sidebar width for the rail), and `run("layout.resize", { id: "limits", px })` when the fold state changes. Props: `agent`, `block` (default `"limits"`), `height` (96), `foldedHeight` (82). Art: `gauge.svg`.
- **`mods/alp-pane-agent`**, cloned from the shipped `pane` (0.1.14): `panes()` + `props().pane` for its pane; `readTextFile` of `~/.local/state/herdr-agents/<terminal>.json` every 3 seconds; `exec("git", ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"])` in the pane's folder (a worktree when the two differ; the worktree name is the git dir's last part); `run("pane.focus" | "pane.split" | "pane.zoom" | "pane.close")`; `on_hover` for the buttons. Art: `close`, `split-down`, `split-right`, `worktree` SVGs; zoom and unzoom draw Alp's `mods/alp/full-tab.svg` and `exit-full-tab.svg` (one file per drawing).
- **`plugins/alp`**: a Claude Code plugin (hooks module) that writes the status files; nothing in Claude's own status line. Inside a Herdr terminal (`HC_TERMINAL_ID` set) it writes `<terminal>.json` as `{ agent: "claude", model, effort, context_pct, ts }` on `session.start`, on each main-thread `turn.step` (model, effort) and on `session.measure` (context); on `session.end` it empties the file, or after `/clear` only drops `context_pct`. On `session.measure` with rate limits it rewrites only its own entry in `limits.json`: `{ "claude": { five_hour: { used_percentage, resets_at }, seven_day: {…}, ts } }`.

## Watch out

- The theme is named like the layout (`themes/alp.json`) so it is Alp's own and can't clash with a `dracula.json` the person already has; Settings offers it only on this layout. Picking a theme in the picker rewrites the layout's root `theme`.
- Mod art paths are relative to Herdr's home (`mods/alp-pane-agent/close.svg`): renaming a mod means renaming its paths too. A drawing is one file, which any mod may point at (`alp-tabs` draws `mods/alp/full-tab.svg`): don't copy an icon into a second mod.
- `alp-pane-agent` compares the file's `agent` along with model, effort and context before redrawing; leave `agent` out and a file from another agent keeps showing the old chips.
- `limits.json` is shared by every agent that reports: read it, change your own key, write it back; never overwrite the whole file.
- Context fill is absent right after `/compact` until the next answer; show nothing rather than 0%.
- A Claude Code session keeps the plugin it started with: after installing or changing the plugin, restart running sessions before expecting chips.
- Only Claude Code reports today: the program keys that get chips are the `REPORTING` set at the top of `alp-pane-agent/main.js`.
- The model name shortening only knows `claude-<family>-<major>[-<minor>]`; other ids show as they are.
- Usage limits show `–` until the first answer of any Claude session after the plugin is installed.
- A layout block has no content-fit size: padding alone can't remove the empty space under the folded cell, so `alp-usage-limits` resizes its own block. It does so only when the fold state changes (render re-runs on every layout change), and the block id in the layout must match its `block` prop.

## Alp

A mod, `mods/alp`, for a team lead's start of day, shown as **Alp**. The layout places it
in `alp-view`, shown from the sidebar's Alp entry; it also opens as a tab with
`tab.new {mod: "alp", name: "Alp"}`.

- **Settings** live in `~/.config/alp/settings.json`, written by Settings, in five parts:
  - `account`: your GitHub as a whole. `repos` is `"all"` (every repository you own,
    collaborate on or reach through an organization, archived ones only with `archived`, less
    `exclude`) or a list of `owner/name`. Also the Claude prompts (`launch.issue`, `launch.pr`,
    with `{repo}` and `{number}`) and each repository's local clone (`folders`).
  - `workspaces`: each a `name`, a `repo`, a project `board` (`owner`, `number`, `statusField`,
    `iterationField`, on a user or an organization), or both, the board's `statuses` in board
    order (read from the board; the Board's columns and the widgets' status groups follow
    them), and `priorityField` (the issue field read as the priority, default `Priority`).
    Nothing else: what a widget lists is its own (`dashboards`, usually a saved filter), a Board
    view's filter its own (`views`).
  - `files`: the Files editor's auto save (`autoSave`: `off`, `afterDelay` or `onFocusChange`;
    `autoSaveDelay` in ms, 200–60000, default 1000).
  - `dashboards`: the edited dashboard layouts, by view id (`dashboard` is the Overview) and
    then by scope (`"*"` for All repos, else the workspace's name), each a list of widgets
    `{ id, type, preset?, name?, source?, show?, x, y, w, h }` (`x` and `w` in 120ths of the row,
    `y` and `h` in rows; `gridUnits: 120` at the file's top says so, and a file without it has
    its layouts in the old 4 columns, moved as it loads, `x` and `w` times 30, or times 10 with a
    `gridColumns: 12` an unreleased build wrote: migrate.js `migrateGrid`). Each Dashboard view
    keeps its column count in `views` (`gridColumns`: 4, 6, 8, 10 or 12; none is 4). A
    PR list's, Issue list's, Count card's or Statistics card's `source` is a saved filter,
    `{ filter: "<id>" }` (`filters` below), or a search of its own (`{ kind: "search", query,
    where?, labelMatch? }` or `{ kind: "board", workspace?, filter }`, kept "only here"); an
    Action process, Milestone, Today and Repository list keep a source of their own (workflow
    or branches, milestone, focus, repos). Show options stay on the widget. Only edited layouts
    are written: a missing one is the default layout, its widgets on Alp's filters (the ones
    their presets searched, `presetFilter`). A widget of a type Alp doesn't know is
    skipped and kept in the file. Edit
    mode's Done, Reset to default and a widget's filter write it, one layout at a time; renaming
    a workspace in Settings moves its layouts to the new name.
  - `views`: Alp's tabs, in order (`views.js`), each `{ id, name, layout }` and its layout's
    own settings: a `dashboard` its `switch` (true: a layout per workspace and the workspace
    switch; false: one layout, `"*"`), a `board` its `workspace` (missing: the shown one) and
    `boardView` (`query`, `statuses`; a part left out is the default, `iteration:@current` and
    every status), a `table` its `source` (a widget's: a saved filter `{ filter: "<id>" }`, or
    `{ kind: "search", query }` or `{ kind: "board", workspace, filter }`), `columns` (ids, Title
    first) and `sort` (`{ by, dir }` or null), a `herds` its `herds` (`mode`: `map` or `cards`;
    `spaces`: `"all"` or space names). No key means the three starting views, Overview
    (`dashboard`), Board (`board`) and Herds (`herds`), and nothing writes it until a view
    changes (a save of other settings leaves it out). Ids are stable (new ones short and random,
    `v7k2`); names are unique and never empty. Deleting a view removes `dashboards[<id>]` too;
    renaming a workspace in Settings renames it in the views that name it.
  - `filters`: the filter library as you changed it (`filters.js`). Alp has 11 built-in
    filters in code (`BUILTIN_FILTERS`, stable ids): PRs `reviews`, `myPrs`, `failingPrs`,
    `waitingOnCi`, `openPrs`; issues `mine`, `triage`, `customer`, `openBugs`, `unassigned`;
    board items `inFlight`, their searches `defaults.js`'s. The file holds only yours,
    `{ id, name, returns, query, where?, labelMatch? }` (`returns` `prs` or `issues`) or
    `{ id, name, returns: "items", board: { filter, workspace? } }`, and for a built-in you
    edited or removed `{ id, builtin: true, …the fields that changed }` (null for one left out)
    or `{ id, builtin: true, removed: true }`. `where` left out follows the view (every repo in
    scope on All repos, the workspace on its layout). Which types take which `returns`: PRs a PR
    list, Count card, Statistics card and Table; issues an Issue list, Count card, Statistics
    card and Table; items an Issue list, Statistics card, Table and Board view (`filtersFor`).
    A source is a saved filter only when it has `filter` and no `kind` (`savedFilterId`): an
    inline board source's `filter` is the Board's text, even when it reads like an id.
    sources.js resolves a `{ filter }` source to the search it holds before anything else
    (`sourceOf`), so a widget on a filter and one with the same search share a fetch; a filter
    that is gone says "Its filter was removed. Pick another in its settings." Code that reads a
    source's fields (the rows' repository and milestone chips, a table's columns) resolves it
    first (`withSourceOf`). `usedBy` lists every widget and view on a filter (the Overview's
    default layouts included), `removeFilter`
    refuses one in use unless given a replacement, and `withFiltersDashboardsAndViews` writes
    the filters, layouts and views it changed at once. No key means none of yours; the key is
    written once you have any, or by the move below (then possibly empty: it marks the move done,
    as does writing a layout or view with a search of its own to a file without it). Settings ›
    GitHub › Filters and the widget's Filter field edit them (`filter-editor.js`,
    `widget-panels.js`).
  - No file means `account.repos: "all"` and no workspaces. A file in the earlier one-repo
    shape (top-level `repo` and `project`) reads as one workspace, its `launch.folder` as that
    repository's folder.
  - A file from before the widgets carried their searches (`migrate.js`, run by
    `normalizeConfig` on every load, a no-op once done): the account's `queries` and a
    workspace's `queries`, `bugs`, `customer`, `nightly`, `inFlight`, `mineHidden`, `spotlight`
    and `boardView` (and an old `notStarted`). For each Overview scope with no saved layout whose
    widgets those change (compared with what the built-in defaults give: an in-flight or hidden
    status list with what `guessRoles` reads from the board's status names), the default layout
    is written out with them, Last night's run included when `nightly` named a workflow. Saved
    layouts' Team in flight and Issue list widgets that name no statuses or hidden groups (on
    All repos every board's together) take the workspace's; `spotlight` (the Milestone's old list
    choices) goes with nothing to carry. The
    Board filter goes into the Board views without one: each kept to that workspace, and the
    starting Board (and any Board view on the shown workspace) the first tuned workspace's; a
    second workspace tuned differently gets a Board view of its own after the starting Board
    ("<name> board", kept to it). `bugs.priorityField` becomes `priorityField`. Then the old keys
    go. Then (F2, `migrateFilters`, once: only in a file with no `filters` key) every saved
    layout's list, count and statistics widget and every Table view with a search of its own
    points at a filter: Alp's when the search equals a built-in's where it runs (its preset's
    first, then any it can draw), else one of yours named after the widget and its layout ("To
    triage · Herdr core") or the view, ids `f1`, `f2`…, one filter per distinct search (a search
    whose Where is what its preset's built-in would use follows the view the same way, so the
    same tuned search on All repos and on each workspace is one filter). Board views keep their
    `boardView`. `loadSettings` writes the file once through `saveSettings` (so
    `settings.json.bak` keeps the old one); a copy that lost the race to write leaves it to the
    next load.

- **The look** (`ui.js`: its tokens and one of each control; every view draws with them, and
  the other mods copy the numbers):
  - Type scale, in px at zoom 1: 18 (the page's title), 14 (a page's or pane's heading), 13
    (a heading in a pane or dialog), 12.5 (a card's or widget's title, a view tab), 12 (rows,
    menus, fields, buttons) and 11.5, the floor (chips, notes, hints, labels, small buttons,
    upper-case section labels, the size badge, the NEW tag). `TYPE`, `TYPE_SCALE`, `typeSize`
    (an old literal to its nearest step: 11 → 11.5, 13.5 → 14, 12.8 → 13). Nothing smaller for
    words; a single glyph that isn't a word may be. gpui has no letter-spacing, so an upper-case
    label is 11.5 semibold `dim`.
  - Contrast: every word reaches 4.5:1 on what it sits on. `chipText` lifts a colour toward white
    (or black) just enough on a chip's fill, so a theme keeps its hues: in Alp's theme only `dim`
    (`dimOnChip`, #959fce) and `blocked` (`blockedOnChip`, #ff7575) change.
  - Controls (`CONTROL`): a chip 20px; a small button and a pill 24; a button (md) and a
    segmented control 26; a field, a dropdown's trigger, a menu row and a list row 28. One of
    each: `Button` (variants primary, plain, quiet, text and icon; md 26px high with 10px side
    padding and 12px words, sm 24 with 8 and 11.5; radius 7; quiet and text are `muted`/`dim`,
    never the accent; one primary per bar), `Chip` (20px, 6px side padding, radius 5, the
    `hover` fill, 11.5px words, an optional ×), `Segmented` (26px in all: 20px parts in a 1px
    frame and 2px padding), `Pill`/`Pills` (24px, radius 6, the picked one framed in `accent`),
    `Dropdown` with its `Menu`, `MenuItem`, `MenuHeading` and `MenuSeparator` (the Workspace
    switch's look; floating 4px under its trigger, or in place with `inline`), `Row` (28px, 48
    with a second line) and `Card` (12px padding, 8 under the title, radius 10, as a widget's
    frame).
  - What the controls take, so no view builds its own: `Button`'s `square` (a stepper's − and +),
    `focus` (a focus handle, to give it the keyboard back) and `onPress(cx, { keyboard })` (Enter
    or Space, so a button that opens a menu moves the keyboard into it); `Dropdown`'s `size: "sm"`
    (a 24px trigger with 11.5px words: the Milestone widget's), `icon`, `focus`, `anchor`, and
    headings and coloured notes among its options, with `DropdownTrigger` alone for a list drawn
    elsewhere (the filter picker); `MenuItem`'s element `label`, `noteColor` (an overdue
    milestone's red), `lit`, `focus`, `onKeyDown`, `onHover` and `onMouseDown` (the Board card
    menu's ←/→ and hover submenus, the Table's Columns drag); `Pill`'s `dashed` ("+ Label");
    `MenuHeading`'s `truncate`; `CheckMark`, the menus' tick. The ⋯ is an icon button with
    `more.svg`; the filter icon, the session icon and the Board's "Filter: …" are small (24px)
    buttons with a dot while the filter is saved; a filter toggle is 24px.
  - Chip words in sentence case, GitHub's meaning: "Checks failing", "Checks pass", "Checks
    running", "Changes requested", "In review", "Approved", "Dev build".
  - Carets (`CARET`), one per meaning: ▾ on anything that opens a menu or a dropdown (and on
    "▾ N more"), ▸ and ▾ on a section that folds, ↑ and ↓ on a sorted column. No ▼/▲ and no ⌄.
  - Icons: one file per drawing, any mod pointing at it; Lucide-style on the 24 grid with
    stroke 1.5 and round caps, tinted by the code (`currentColor`); GitHub's two Octicons
    (`iteration.svg`, `milestone.svg`) stay filled. Alp's gear is `mods/alp-chrome/settings.svg`,
    as the sidebar's Settings draws it. The sidebar's Alp entry keeps the llama (`alp.png`).
- **What you see**, top to bottom on the `canvas` background, 18px padding, cards with 10px
  radius and a 1px `border`:
  - A header over a 1px `border` line: "Alp" (18px semibold), then the view bar
    (`view-bar.js`), then on the right "Updated 3h ago · Refresh" as one button (`warning` once
    the data is over 2 hours old), a "Settings" button ("Settings · 2 unsaved" in `warning`
    while Settings holds unsaved edits; tooltip "Alp settings"). On a Herds view, Refresh reads
    the sessions again. A narrow tab drops words before it cuts off a button: "Updated 3h ago ·"
    first (its tooltip keeps it, and Refresh turns `warning` when it is old) and New view's
    word, then Settings' word (the gear stays, `warning` with unsaved edits). The open Today
    count is on Basecamp's Today tab.
  - **The view bar**: a tab per view, 34px, 12.5px medium: its layout's icon (13px:
    `view-overview.svg` for a Dashboard, `view-board.svg`, `view-table.svg`, `view-herds.svg`)
    and its name (cut with "…" past 180px), an `accent` underline on the open one, `muted` on
    the others (`foreground` on hover). A Board or Table view whose draft differs from what is
    saved has an orange (`warning`) dot after its name. The open view has a ⋯ after its name
    (`more.svg`, 14px, `muted`, as Herdr's tab bar draws it on the selected tab); the others
    show nothing, not even on hover. The ⋯, or a right-click on any tab, opens the view's menu
    (230px) below the tab: Rename (double-click), Edit layout (a Dashboard) or Save and
    Discard (a Board or a Table), View settings…, Duplicate view, Move left, Move right, Delete
    view (disabled on the last view). New view sits after the last tab (only its + when narrow);
    views that don't fit go into "▾ N more", a menu of them in order (the open one always stays
    in the bar). A tab dragged lifts after 4px and a 2px `accent` line shows where it drops.
    Rename is in place: Enter saves, Esc or an empty name cancels, a clash gets " 2". Every
    change (rename, move, duplicate, delete, New view, View settings, a draft's Save) writes
    `views` (and `dashboards` when layouts go with it) at once through `withViewsAndDashboards`,
    and sets `shared("alp.layoutStamp")`, so every other copy reads the settings again.
    - Delete goes at once, with no dialog: the view next to it shows, with a strip under the
      header, "Deleted "<name>" · Undo" (Undo in `accent`) and ×, until another view is shown.
      Undo puts the view and its layouts back at its place.
    - Duplicate puts "<name> copy" right after it, with its layouts (a copy of the Overview gets
      the default layouts it shows written out; the Overview's own stay unsaved), and shows it.
    - New view and View settings (`view-panel.js`): a card up to 720px, centred over the view
      under the header on a dimmed `canvas`, in its own scroll area. Name; Layout, four cards
      (Dashboard "Widgets on a grid", Board, Table NEW, Herds); Start from (Blank, or Copy of a
      view ▾ of the same layout); then the layout's own: the workspace switch; a workspace and
      its Filter, a dropdown of the saved board filters (`filtersFor(stored, "board")`), "The
      workspace's own" and + New filter… (its own filter, Filter… opening the Board's filter
      dialog); Rows from, a dropdown of the saved PR, issue and board filters (`"table"`) and
      + New filter… (its own: a GitHub search or a workspace's board, and the search or filter,
      Filter… opening the widgets' dialog); Map or Cards and the spaces. New filter… shows Save as
      filter (a name) or Use only here under the fields; Create or Save writes the filter at once
      (`onSaveFilters`) and the view stores `source: { filter }`. A Board view on a saved filter
      also gets the filter's board text in `boardView.query`; the Board reads the filter's own
      (view-state.js `boardFor`). Edit filter, beside a saved filter (`onEditFilter`), opens
      `FilterEditor` as a card in the panel's place, ← back to View settings (main.js
      `openViewFilterEditor`, `viewFilterEditor`): its writes go at once (`saveFilters`, which
      hands the panel the new list through `takeFilters`), Duplicate and edit points the draft at
      the copy, and Remove's replacement moves the draft too. Cancel, ×, Esc; Create view adds it at the end, shows it with its
      name in the rename field, and a Blank Dashboard opens in edit mode with Add widget open.
      View settings is the same card without Layout and Start from, and Save.
    - `props.tab` takes a view's id or its name (any case); `today` and `overview` open the
      Overview (or the first Dashboard view, when the Overview was deleted), a view that is
      gone opens the first view. Each copy remembers its view's id in `alp.tab`.
  - A Board or Table view keeps its unsaved filter, columns or sort as a draft in memory, per
    copy (lost when Alp reloads): the view shows the draft, the dot shows on its tab, and Save
    writes it into the view; Discard drops it. A Dashboard view has no draft (edit mode's Done
    saves it).
  - The Settings button shows Settings in place of the view: the header becomes "← Back to
    Overview" (or the view it came from) and "Alp settings". Its edits stay while Alp is open;
    after a Save, Back fetches again. `props.tab: "settings"` still opens a copy that shows only
    Settings, under a gear and "Alp settings", and fetches nothing from GitHub but the form's
    choices. Each other copy remembers its view and workspace in localStorage; `props.tab` and
    `props.workspace` open a copy on a given one
    (`tab.new {mod: "alp", props: {tab: "dashboard", workspace: "Team"}}`, `"overview"`
    works too, `""` for All repos; the old `"today"`, and a copy that last showed the Today
    view, opens the Overview). `props.demo: true` fills every view with made-up data and adds
    three views, "Release week" (a Dashboard with its own layouts on All repos and Website),
    "Bugs board" (Website's board, `type:Bug`) and "Bugs table" (open bugs by priority); its view
    changes stay in that copy (`props.firstRun` too: a first run, with the starting views;
    `props.herdsView` and `props.herdsFull` open Herds on a view), for demos and screenshots.
  - **Overview** (the starting Dashboard view; another Dashboard view draws the same way, its
    title its name, its layouts under its id, and without the switch one layout on All repos
    and no Workspace dropdown; with no widgets yet, "No widgets here yet: Edit adds them."): on
    top, "Workspace: <name> ▾", a dropdown of All repos (first) and every
    workspace, each row with a dim line saying what it covers ("repo … · board …"), and Edit
    (pencil, right-aligned; tooltip "Move, resize, add and remove this dashboard's widgets").
    Under it the shown scope's layout (`dashboard-view.js`): widgets placed on a grid of the
    view's column count (`gridColumns`, 4 when it never picked, 12 for a new Dashboard),
    rows 66px and gaps 10px. Each stored widget is drawn at the nearest whole cells of that
    count, any two the rounding makes overlap settled apart for drawing only
    (`dashboard-grid.js` `toCells`); a move or resize stores back only the widgets whose cells
    changed (`fromCells`), so changing the count and back moves nothing. Where the grid is too
    narrow for its columns to be 70px each, it shows the largest even count under it that fits,
    never under 2 (`dashboard-drag.js` `shownColumns`): worked out from the dashboard's own
    layout (reading order, each width at its share of the narrower row rounded up,
    `narrowWidth`, packed upward), never stored. A card is never drawn under the cells that
    make it 140px wide (`minCells`). Each widget is drawn by
    `widgets.js` at its span (`widget-layout.js` `spanOf`): how wide it is on screen, in quarters
    of the row at the 960px edge (223.5px each, the 924px the page's padding leaves less three
    gaps, over 4), so a quarter, half, three quarters and the whole row span 1 to 4 there; it lays itself out by its span,
    not its columns, which mean a different width at each tab width. Lists have a fixed height: their
    rows scroll inside and a footer says "5 more ↓". A widget whose own content scrolls (rows
    below the fold, a tile's lines past its room, a Milestone's bars) keeps the mouse wheel: an
    `on_scroll_wheel` that stops it on a wrapper around the inner scroller, as the edit pane does
    (`keepWheel`); one whose content fits lets it through, so the page scrolls. Every box of a
    fixed height that holds words sets its line as tall as itself (ui.js `lined`): Herdr's line
    is about 1.6× the words' size, so 11.5px words in a 14px box lose the tails of g, p and y;
    small words get 16px boxes. A number widget (Count, Statistics, Action) is 1 column to half
    the row wide and 1 to 6 rows tall (`tile-layout.js` `TILE`: padding 5, then label 16, number 22 and
    line 16, which fill a 66px row's inside exactly; a Count's 30px number is 36 high in place of
    the number and the line; `tileRows` says how many 16px lines fit under them: 4 at 2 rows, 8
    at 3, 20 at 6). At 1 row and span 1 the number and a line (a Count, its number alone); from
    span 2, two lines beside it (`tileBeside`). From 2 rows high, at any width: a Count lists its oldest or newest items (its
    Show's `wide`), as many as fit, and fetches that many (`rows.first` in its spec, at most 20;
    a 1-row card under half the row, 6 of 12, or `wide: "none"`, fetches the count alone,
    `search(first: 0)`); a Statistics
    card draws its Show's `chart`: "bars", a horizontal bar per value (name, bar against the
    largest, count), or "stacked", one 12px bar in parts 2px apart over a legend (a dot, the
    value, its count and, from span 2, its share; two columns from span 2), in the field's order
    (a card from Add widget starts "stacked"; a stored one without `chart` reads "bars"); an
    Action process draws the latest run on top, a line per check under it (they scroll when they
    don't fit), and "Last runs" along the bottom edge: a rule, the dim title and its last runs
    (its Show's `runs`) as a strip across the tile, oldest left, each cell's tooltip saying how
    and when that run went (a click opens it). A widget that can't be fetched says why
    in place ("Pick a workspace in its settings", "Set a search in its settings", or the
    workspace has no repository or board, with a way to Settings); a failed fetch shows
    GitHub's error over its last rows. When every widget on the layout failed, one note over
    the grid says so ("GitHub: … Try gh auth status.").
  - **Edit mode** (Edit): the edit bar takes the workspace row's place, an `accent`-tinted
    strip: "Editing Overview · <scope>", the undo note ("Added Milestone · Undo", "Removed
    Milestone · Undo", "Tidied up · Undo", until the next change), then **Columns** (pills 4 · 6
    · 8 · 10 · 12, the view's count lit; a pick redraws at once and is saved on Done with the
    layout, into the view's `gridColumns`), "+ Add widget", Tidy up
    (quiet; packs the draft upward once with `pack()`, closing every gap), Reset to default
    (quiet; asks first in the bar: "Put back the layout Alp ships for this dashboard?", Keep
    editing | Reset to default), Cancel and Done (`accent`). Narrow, it takes two lines: "Editing
    Overview · <scope>" and the undo note, then "Widen the tab to arrange side by side" ("Close
    the panel or widen the tab to arrange side by side" when the edit pane is what makes it
    narrow; it gives way first) and the buttons, without Tidy up and with Reset to default as "Reset"; a
    move only reorders there, and a resize keeps its share of the row (`applyNarrowSize`, the width
    stored at exactly that share: 2 of 6 is 40 of 120). Wide, placement is free (`dashboard-grid.js` with `{ free: true }`):
    a widget stays where it's dropped and gaps stay; a widget in its way is pushed down, and
    whatever that one then hits; shrinking or removing a widget leaves its room empty. Saved
    layouts show as stored. The grid
    shows dashed cell guides; each widget is dimmed and inert (a press anywhere on it starts a
    drag after 4px), with its grip, size badge (its width in the grid's columns, then its rows:
    "3/10×2", `accent` while resizing or at a limit),
    gear and × at its top right, in room the widget leaves empty in edit mode (a number's label,
    number and line, and a list's header, keep clear of it), and a resize corner (◢) at its
    bottom right. A click on its title opens the rename field over it.
    The focused, lifted or just-added widget has a 2px `accent` ring. Drag moves (the cell under
    its top-left corner is the target; a dashed `accent` cell shows where it lands; Esc puts it
    back); the corner resizes within the type's limits and double-click fits a widget's height
    to what it shows (`contentRows`: a list's rows, a number's lines; up to 6). Keys, on the focused widget: Tab/⇧Tab, arrows move exactly a cell (into empty room
    too; a same-size neighbour that way swaps with it), ⇧+arrows resize, ⌫/Del
    remove, ↵ opens its settings, Esc cancels a drag, else closes the rename field, the
    widget's settings, then Add widget. In edit mode the header stays over the page (it doesn't
    scroll), and Add widget and a widget's settings open in the edit pane: a 340px column at the
    right of Alp's content, from under the header to the bottom of the tab (a top and left
    `border`, the top-left corner rounded, `background`), with its own scroll, so scrolling the
    grid doesn't move it and the other way round. Beside the grid when the tab is 960px or
    wider; the grid takes the width left, and shows fewer columns while that is too narrow for the
    dashboard's.
    Under 960px the pane lies over the grid's right side, full height, with a shadow, and the
    grid keeps its width. The pane shows one panel at a time: a widget's settings opened while
    Add widget is open take its place, with a ← back arrow before "Widget settings" (back,
    Cancel and Esc show Add widget again as it was; × closes both). Add widget lists only the
    eight types (DashFilters: no presets, no Blank, nothing opens under a type), lists then
    numbers, narrowed by Find a type (`findTypes`). Each row: a 52×34 sketch (DashToday's
    `.th`): lines for PR and Issue lists, table rows for Repository list, progress bars over a
    status bar for Milestone, checkbox lines for Today, a number over a coloured bar for
    Statistics and Count, a status dot over a run strip for Action; the type's name and tag; one
    line on what it shows and "N here" (`typeSummary`); its default size; "Added ✓" in `done`
    for the type just added; and Add (Today, once per view, says so instead). The sketches are
    data (`widget-edit.js` `sketchOf`) drawn with divs. Add widget stays open while you add. Add
    puts `newWidget(type)` (widget-schema.js `typeWidget`: the type's `defaultFilter` or
    `defaultSource`) on the grid with `place()` (the first free spot its size fits, a gap
    included, else under everything; nothing else moves), the tab scrolls it into view, and its
    settings open (`addedFocus`): at Workspace when it reads one on All repos, else at Filter
    for a PR list, Issue list, Count or Statistics card, the trigger framed in `accent` and
    given the keyboard (a focus handle made at the panel's first layout).
    - A widget's settings (`WidgetSettings`): Name (its text the filter's name until renamed;
      cleared, it follows the filter again: `defaultName`, `withName` with the stored filters);
      then Filter for the four that take one: a trigger (lock for Alp's, ▾) with Edit filter
      beside it, and under it while open `FilterMenu`: Find a filter, "ALP'S FILTERS · PRS" rows
      (lock, name, "edited" in `warning`, a kind chip when the type draws more than one, ✓ on the
      one picked, "Used by N widgets"), "YOUR FILTERS · PRS", then "+ New filter…" in `accent`
      (`filter-picker.js` `pickerGroups`, from `filtersFor`). New filter… gives the draft a
      search of its own (from the filter it had) and shows the chips, the raw search and Where,
      then `SaveChoice`: Save as filter (with a name field) or Use only here. Save with Save as
      filter writes the filter at once (`onSaveFilters`, main.js `writeFilters`) and points the
      widget at it; an empty name turns the field `accent` and saves nothing. A search kept
      on the widget shows "Own search" with its fields and "Save as filter…". Edit filter opens
      `filter-editor.js` `FilterEditor` in the pane (← back to the settings): Name, Returns (a
      new one only), Search (chips and raw search; Board and filter for board items; Label
      contains for Customer issues), Where (Follows the view, Every repo, This workspace, a
      workspace ▾), "Used by N widgets:" (`usedByRows`: "Overview › Herdr core › Escalations",
      its type on the right, "· this one" for the widget it came from), then Remove (`blocked`),
      Reset to Alp's (an edited built-in), Duplicate and edit, Cancel and "Save · updates N
      widgets" (`saveLabel`). Remove of a filter in use shows a box framed in `blocked`: "<name>
      is used by N widgets", a picker of the filters returning the same kind (`replaceChoices`),
      Cancel and Replace and remove (`removeFilter`, its layouts and views written with the
      filters); the edit draft's widgets on it move too. Duplicate and edit moves only the
      widget the editor came from onto the copy. Every filter write goes at once. A
    widget's settings change the draft; they save with the layout on Done. Done writes the
    draft once (nothing when unchanged) and fetches nothing; Cancel drops the draft; Reset to
    default writes `null` for the scope at once and edits on from the default. The draft
    survives switching views or opening Settings, unsaved.
    A widget that opens GitHub has the GitHub mark (an icon button, no words) at the right
    end of its top-right icons, after its filter icon, with a tooltip saying where ("See all 7
    on GitHub", "See both on GitHub", "Open the run on GitHub"); a click anywhere on a number
    widget opens the same. Order, left to right: filter, GitHub. Every widget that lists a GitHub
    search (open bugs, triage bugs, customer issues, your three lists, Team in flight)
    has a filter icon in its top-right corner, with a dot when its search isn't its preset's
    and the filter in words as its tooltip; it opens the filter dialog (below).
  - **All repos**' default layout, top to bottom:
    - While there is no workspace, a card: "This is every repo you can reach.", "Add a
      workspace" (opens Settings) and "Not now", which hides it for good on this computer.
    - Red default branches | Your failing PRs (the old Red checks tile, in two), then your lists (below),
      across every repository in scope (with `"all"`, everything the searches find): Waiting for
      your review, then Your open PRs | Your issues, two equal columns when the tab is at least
      960px wide. Narrower, one column in that order.
    - Repos: every repository in scope, most recently pushed first, its rows scrolling inside
      the widget, with a "With open work" toggle (remembered). A row: `owner/name` (dim without open
      work), then chips for private, archived, "local" (a folder is set), open issues, open PRs,
      the default branch's checks ("main passing", or `Needs you` style "main failing"), and
      "pushed 3d ago". A click opens the repository.
  - **A workspace**'s default layout; the repository's widgets show only with a `repo` (a
    board-only workspace says what adding one would show). Top to bottom: the tiles, Milestone |
    Waiting for your review, Team in flight (full width), then Your open PRs | Your issues; two
    equal columns when the tab is at least 960px wide, else one column in the same order. A
    widget the workspace has no part for is left out and its row's other widget takes the width:
    without a board no Team in flight; with only a board no tiles and no Milestone. The parts:
    - Three tiles, in one row when the tab is at least 960px wide: open bugs by priority
      (total, a strip and a chip per priority, counted from the workspace's `priorityField`),
      triage bugs, and open customer issues (any label whose name contains the widget's
      `source.labelMatch`, `customer` by default). A file migrated with a
      nightly workflow has the last nightly run as a fourth (a failed one outlines its tile in
      `blocked`); Add widget › Action process adds one.
    - Your lists (below), narrowed to the workspace: review requests and your PRs in its
      repository, your issues in it or on its board. A workspace with only a board narrows to the
      repositories its board's items are in (and your issues on its board). Their counts are the
      narrowed rows, their GitHub links add `repo:` terms, and a row leaves out the repository's
      name when the workspace has one.
    - The nightly tile: "Success", "Failure" or "Running" for the last run, its local start date
      and time ("Tue 17 Nov, 06:05"), then one line per
      `source.checks` entry (deploy, unit, API and E2E tests) with an outcome chip. A check
      matches jobs by name, a step inside them, or every job except some.
    - Milestone: one milestone, picked in its header ("v2.4 · next ▾"): Next, which
      moves on by itself, any open milestone by due date (overdue ones in `blocked`, undated
      last), or No milestone. A milestone picked by hand outlines the widget in `accent` and offers
      "Back to next (v2.4)"; each workspace keeps its pick, and one that closes goes back to
      Next. The header ends in the GitHub mark (the milestone's page, or the open issues
      without a milestone). Then its bars (`milestoneLayout` says which and how tall; spotlight.js
      `MilestoneBars` draws them), each under a small dim title from 3 rows high:
      - "Progress": "15 of 26 closed" and the due date with the days left (`dueWords`, orange
        under a week, `blocked` overdue), then an 8px alp-usage-limits style bar of the share
        closed, `done`, or `warning` while it is behind today's tick on the time from the start
        (the previous milestone's due date, else its creation) to the due date; its tooltip has
        the counts and dates. No milestone says how many open issues have none instead.
      - "By status": a 6px strip of board-status segments in the board's order (Open and
        Closed with no board); under 3 rows a chip per status under it, from 3 the counts on
        its title line.
      - "By type", from 3 rows: a line per issue type, the most first (data.js `milestoneParts`
        counts them from the milestone's issues, `issueType { name }`): its name, a 6px bar
        filled to the share closed in `typeColor`, and "6 of 10" (for No milestone, how many
        are open). Left out when the repository has no issue types.
      The smallest size is 1 column by 2 rows (Progress and By status). Its issues are listed by an Issue list
      or Team in flight; Show options an older Milestone listed them by (`groupBy`, `closed`,
      `labels`, `featureTypes`, `priorities`, `holdStatus`) are ignored. Fit height takes 3 rows
      once it has issue types, for By type.
  - With a board, Team in flight (full width, between the Milestone row and your PRs and
    issues): the board's open issues in its `show.statuses` (unset: the statuses between not
    started and done, by their names), grouped in board order, the longest in their status
    first, scrolling inside the widget. Its filter (`source.filter`, the Board's syntax, default
    `milestone:@next`) narrows them on
    what is loaded: `milestone:@next` (the open milestone due soonest; with none known, every
    milestone), `milestone:v2.4,v2.5`, `no:milestone`, `assignee:lena-k,tobi-s`, `no:assignee`,
    each negatable with "-"; other terms are kept and ignored. The header says it in words
    ("next milestone · v2.4") and ends in the filter icon: the dialog's Milestone chips (Next
    milestone, each open milestone, No milestone, Any milestone) and People chips (whoever has
    an issue in flight, Unassigned).
    Chips for assignee (or Unassigned), milestone, days in status and each linked PR's review
    state. An item from another repository than the workspace's names it in a chip.
  - **Board**: a workspace's board items that match the view's filter (`boardView.query`, the
    board's own filter syntax, default `iteration:@current`) and its ticked statuses
    (`boardView.statuses`, the Columns chips; none for every status), up to 500. The Workspace
    dropdown lists the workspaces with a board; with none, an "Add a board" button opens the
    board picker in Settings.
    - On the header, the filter in words ("Filter: current iteration · 5 columns") opens the
      filter dialog with chips for Type, Columns and People and the board filter itself, with a
      count of the cards it shows; a filter GitHub refuses shows its error in the dialog, unsaved,
      and the last good board stays. Every Board view, the starting one too, lays its own
      `boardView` over the default (`view-state.js` `boardFor`); its dialog's Save fetches the board with the
      filter (a refused one stays in the dialog) and keeps it as the view's draft, and Discard
      and Save (`accent`) show beside the filter while it differs. Its board is fetched apart
      (`loadBoardView` with that filter, the last 8 kept), and moves on it work as on the
      starting Board. A Board view with a `workspace` has no Workspace dropdown; one whose
      workspace has no board says so and shows the shown one's. People (each assignee's avatar with their item count, then
      Unassigned) are kept in localStorage only; the same people show as an avatar row above
      the columns (avatars only; the count is in the tooltip), where a click picks or unpicks one (and "Everyone" clears them). "Choose columns ▾" opens the same dialog; a
      board the filter empties says "Nothing matches." with Clear filters.
    - The columns are the ticked statuses, each shown even when empty; with none ticked, the
      statuses that hold an item.
    - A card holds the number, the issue type, the session icon, Pin, the ⋯ (always shown), the
      title, the linked PRs' review state (a PR's own decision), its iteration ("Sprint 24",
      left out when the filter already asks for that iteration), the milestone, and the
      assignees' avatars. The iteration and milestone chips and menu rows carry GitHub's
      Octicons (`iteration.svg`, `milestone.svg`, MIT). Long chips end in an ellipsis before the
      avatars. A click on a card opens it on GitHub.
    - The avatars download once with curl into `data/alp/avatars/`, named for the image
      type GitHub serves; until then the login's initials show.
    - Dragging a card (a press that moves more than 5px) lifts it out of its column and draws it
      under the pointer, where it was pressed, at its own size. The column under the pointer
      (by the pointer's x) holds a tinted, dashed slot the card's height at the spot it would
      land: before the first card whose middle is below the pointer, else last. A drop sets the
      card's Status when the column differs, then its place on the board, just after the card
      above the slot (`updateProjectV2ItemPosition`), or at the top. A drop where it started does
      nothing.
    - The ⋯ on each card, or a right click, opens the card's menu with its top-left where it was
      pressed (kept inside the window; from the keyboard, at the card's top-left): Move to (the
      columns), Iteration and Milestone, each with the card's current value and a chevron.
      Board cards have no Claude action; the Overview's rows keep their Claude buttons. Pointing at one or clicking it opens its menu beside it, level with its row.
      Iteration lists No iteration, the last three completed iterations and every open one (the
      current one noted). Milestone lists No milestone and the repository's open milestones,
      soonest due first (read on the first open). The card's own are ticked. The menu works from
      the keyboard (Tab, Enter, Space or →, ←, Esc back to the ⋯).
    - A move shows at once and the card dims while GitHub writes it; then a toast "Moved #61 to
      In Review on GitHub · Undo", floating at the board's bottom left for 10 s, whose Undo writes the old status (and place, after a drag)
      back. A refused write puts the card back and shows the error over the columns. The
      board's ids come with its load, so a Board drawn from an older cache asks for a Refresh
      first.
  - **Your lists**, on the Overview (above), the same three cards on All repos and narrowed on a
    workspace:
    - Waiting for your review (author, review decision, age, checks, Pin, Review), then Your
      open PRs: your open, non-draft PRs (its `source.query`) with the review decision, checks and
      age (Pin, Review).
    - Any PR row (every PR list, and a Table's Title cell) shows **Re-review** (`NeedsYou`, `blocked`
      on its tint) when its author asked for your review again after your last submitted review:
      an open request to you later than your last review (`re-review.js`, from each PR's last 30
      reviews and review requests and your login, fetched with the rows). A first request isn't
      one. Its tooltip: "Re-requested 2h ago, after you requested changes" (approved, commented;
      "reviewed" for a dismissed one). Under 3 columns it is the row's one chip, before the review
      decision.
    - Your issues grouped by status (Pin, Start). An issue's
      status comes from the first of its boards that a workspace is on, read with that
      workspace's status field; the groups follow the workspaces' status order, and an issue is
      hidden when its status is in the widget's `show.hideGroups` (unset: its board's first
      not-started status and its done and on-hold ones, by name). Issues on no workspace's board
      go under "No status".
    - Every row names its repository in a chip after the number. Each card has a GitHub mark
      ("Open the list on GitHub") and a filter icon.
    - The pin is "Pin to Today" (lit in `accent`, "Unpin from Today", once the item is on the
      Today list in Basecamp's Today tab). The Claude button is the Claude mark, faded at rest;
      with no prompt set it is a dashed outline whose click opens Settings › Agents › Claude in place. Icon
      buttons stay 24px icons on hover and Tab focus; a button's word ("Review", "Start",
      "Pin", "Unpin", "Set prompt") leads its tooltip ("Review: Open a Claude tab running …").
  - **The filter dialog**: one editor for every widget's filter, a Herdr dialog over the dimmed
    window (a copy of the mod opened with `props.part: "filter"`): "Filter: <widget>", chip groups,
    the GitHub search, a live "Shows 3 issues · now 0" count (the widget's source fetched with
    the edit), and Reset to default (the preset's search), Cancel and "Save for this card". On
    a widget, Save writes its `source.query` (Customer issues: `source.labelMatch`; a board
    widget: `source.filter`) into its layout at once, writing a default layout whole first, and
    fetches only that widget again. From a widget's settings panel it changes the draft
    instead. Cancel, Esc or a click
    outside drop the edit; the widget only ever shows the saved filter.
  - **Settings** (in place of the view, or the settings copy): the settings file as a form. A
    side list picks the page and only the page scrolls: **You** (GitHub, Agents, Files), then
    "Workspace: <name>" per workspace and "+ Add
    workspace", then **Alp** (Views, Updates), with "Reload choices" (reads GitHub and your disk
    again) at its foot. A save bar
    stays at the bottom: "2 unsaved changes" in `warning`, Revert, Save. A save sets
    `shared("alp.settingsStamp")`, and every other copy fetches again. Nothing is written until
    Save, which writes over the version it read (or refuses, when the file changed on disk:
    Revert loads it) and keeps the previous file as `settings.json.bak`.
    - GitHub and Agents have tabs under their title, drawn like the view bar (34px, the
      icon and the label in 12.5px medium, the shown one underlined in `accent`, over a 1px
      `border` line; `settings-view.js` `tabStrip`, the tabs listed in `PAGE_TABS`). Each page's
      tab is remembered per copy (`localStorage` `alp.settingsTabs`).
    - GitHub › Repositories: All my repos (with Include archived) or Only the ones I pick (pills),
      then the chips of the ones picked (or left out), each with its ×, and a dropdown that adds
      them (a checkbox per repository, open until Done).
    - Every Settings dropdown is Alp's one `Dropdown`, the Workspace switch's look, opening in
      place under its trigger (it pushes the page down rather than float over it): a find field
      over its rows when it has more than 8, the first 8 matches, and "N more: type to narrow the
      list." under them.
    - GitHub › Local folders: each repository's folder with Change (the system folder picker)
      and ×. Clones found on disk (an `origin` on github.com, under `~/projects`, `~/code`,
      `~/src` and the like, 4 levels deep) are offered with Use, or all at once.
    - GitHub › Filters (the third tab; an older Alp's "filters" page opens it): a line on what
      filters are, Find a filter (240px), + New filter, and Restore default filters (a plain
      button, off until a built-in is edited or removed; a line says how many it brings back and
      resets). Then "Alp's filters · 11" and "Your filters · 2", each a bordered list of 32px
      rows, striped: the returns chip (PRs in `accent`, Issues in `done`, Board in `working`),
      a lock for Alp's, the name, "· edited" in `warning`, "Used by N widgets" (`settingsRows`),
      Edit and ⋯, whose menu (Alp's `Menu`, under the row) has Rename (the name becomes a field in
      the row: Enter or Save), Duplicate and Remove (in `blocked`) (a name another filter has, Alp's included, gets " 2": filters.js
      `uniqueFilterName`). Edit and + New filter put `FilterEditor` in the page as a card
      (up to 640px) in place of the list. Remove of a filter in use opens the editor at its
      replace step; one nobody uses goes at once. Unlike the other pages, every change here is
      written at once through `filterHost` (main.js: `stored()`, `config()`, `write()`), with a
      line ("Removed "Stale PRs".") and Undo; the save bar doesn't wait for it, and `takeWritten`
      takes the written filters into the draft.
    - Agents › Claude: the issue and PR prompts.
    - Files: auto save, Off, After a delay (with the delay) or When you leave the file.
    - A workspace: Name, Repository (a dropdown of your repositories), the repository's Local
      folder (the same as GitHub › Local folders: Use, Change, × or Choose…), Project board (the
      boards linked to the repository, then every open board on your account and
      organizations), the board's Status field (when it has more than one) and Iteration field,
      its Statuses as chips in board order (with "Use the board's statuses" when the board's
      differ), and the Priority field. Picking a board takes its statuses. A note says what each
      widget lists is in its own settings. "Remove workspace" asks for a second click.
    - **Alp › Views**: the views in order, 32px rows (striped), each with its layout's icon, its
      name and its layout's name, and **Restore default views** (a plain button: Save is the
      page's one primary), which puts
      back any starting view missing from the draft (its default settings, at its old place:
      `views.js` `restoreDefaultViews`) and leaves the others alone; a restored row says
      "restored · not saved yet" in `warning`. It changes the draft, saved with the save bar like
      the other pages; with all three starting views there it is off ("Overview, Board and Herds
      are all here."). A line above the list says views are added, renamed, reordered and
      deleted in the header. A view change written from the bar while Settings holds unsaved
      edits goes into the draft too (`takeWritten`), so Save doesn't write the old views back.
    - **Alp › Updates** (no save bar: it edits no settings): "Check for updates", the only thing
      that reads GitHub here (no timer, nothing on start), and a "Checked today 10:42" chip. A row for
      herdr-alp: the installed version and where it came from (`~/.config/alp/installed.json`,
      written by `sync.sh install`: a release, or a clone, shown as a "Dev build" chip), a chip
      (`vX available` in accent, Up to date in `done`, Couldn't check in `blocked`), Notes (every
      newer release's notes, by group, from the GitHub Release body git-cliff wrote), Copy
      prompt, and Update with Claude (hidden without Claude Code). Both hand the update to an
      agent, as Herdr's AGENTS.md has agents add mods: Update with Claude runs `tab.new` ("Update
      Alp", `argv: ["claude"]`, the prompt as its task) in the active space, Copy prompt
      `cx.write_to_clipboard`s it. The prompt (`updatePrompt` in `updates-data.js`) carries the
      installed version, the notes, and steps: say what changes, check `installed.sha256` and
      ask before overwriting edits, `gh release download` into a temporary folder, its `sync.sh
      install` (which records the version: the agent doesn't edit it), `herdr-app check` every
      mod. Installing reloads Alp mid-way, which the agent's terminal doesn't notice. A row for
      the alp plugin, from `claude plugin list --json`: loaded from a folder ("From your clone",
      nothing to update), or from the marketplace; when it's behind, herdr-alp's prompt updates
      it too, and its own row gets the two buttons only when herdr-alp is up to date. "All
      releases on GitHub" at the foot.
- **How it behaves:** a click on a row opens it on GitHub. Pin adds the row to the Today list
  (Basecamp's Today tab). A
  pinned issue or PR checks itself once it closes or merges; each refresh reads every pick's
  state, board status and review decision, checked or not, and keeps them on the item. A pick is
  keyed by `kind-owner/name#number`; one pinned before workspaces gets its repository from its
  URL. Review and Start open, when a prompt is set, a tab named `repo#12` running `claude` with
  the prompt, in the space you are in. The tab starts in the live folder of that space's first
  tab (its first pane's `cwd`) when it is the repository's folder or inside it, such as a
  worktree, else in that folder, else in the space's own.
  Basecamp's Today tab's Claude buttons do the same. It fetches when the tab opens, when it shows data
  over 2 hours old, and on Refresh (D6): every widget's source becomes a fetch spec
  (`sources.js` `resolveSource`), equal specs share one key and one fetch, and the shown
  layout's specs go first, a few at a time, each widget updating as its spec lands (Refresh reads
  "Refreshing…" until they have; a Board view fetches the boards first, and its own filter's
  board; a Table view its rows). Then, in the background: the boards (each workspace's board,
  iteration and Board items), every other layout's specs (All repos and each workspace's, of
  every Dashboard view, saved or default), the other Table views' rows, and any spec what
  landed changed (a board-only workspace's repositories). A spec that reads a workspace's next
  milestone (`{milestone}`, `milestone:@next`) waits for it, so it is fetched once under the key
  it keeps: that workspace's Milestone widget is fetched first, or with none, one small lookup
  of its open milestones (`sources.js` `fetchNextFirst`; Refresh looks those up again). Results
  are kept by spec key, with the boards and the looked-up milestones, in
  `~/.local/state/alp/cache.json` (`{ version: 4, fetchedAt, model, results, looked }`, only
  the keys some layout still uses), so Alp draws at once
  when it opens and switching workspace is instant. A widget whose spec has no result yet (just
  added, its search or settings changed, a layout shown for the first time) is fetched as it
  shows, alone. `props.demo` fetches from made-up data (`demoFetcher`) and writes neither the
  cache nor the settings.
  - **Table** (`table-view.js`, `table-model.js`): a Table view's rows, from its `source`
    through the widgets' loader (`sources.js` `resolveSource` with `type: "table"`, the
    `table: true` flavour: the first 100 issues and PRs with every field a table shows). A saved
    filter's `{ filter }` is read as the source it stands for wherever the kind matters
    (`tableSourceOf`, from the settings' `filters`: columns, the Columns menu, rows, ranks, the
    draft). A toolbar: the search, read only (a saved filter's name before it, in `muted`), with
    "23 issues", Filter (the widgets' filter dialog on a search or board filter of its own; on a
    saved filter, `FilterEditor` as a card over the view, whose Duplicate and edit and Remove's
    replacement move the table's draft), Columns ▾ (a checklist: tick to show, drag to reorder,
    Title fixed first; Status and Iteration only from a board) and Discard and Save while the
    draft differs. 32px header, 34px rows: a header click sorts up, down, then the source's order;
    widths fixed by kind, Title takes the rest; columns drop from the right until Title has
    220px. A row opens on GitHub and shows Pin and Claude on hover. Footer: "23 issues · Open on
    GitHub", or "Showing 100 of 240 · Open on GitHub". The shown table's rows are fetched first
    (its draft's source when it has one), the other tables' in the background.
  - **Herds**: the Claude Code sessions on this machine and the links between them, one view at
    a time behind a Map | Cards switch (Cards in a tab, the Map in full tab, each choice
    remembered; a Herds view with its own `herds.mode` opens on it, and the switch changes it
    while that view shows, unremembered). A Herds view with `herds.spaces` shows only the
    sessions whose tab is in one of those spaces (by name; a session with no tab is in none). One toolbar for both: a red "N need you" chip (a click outlines those cards and
    scrolls the Map to the first), "N working" and sessions chips (tooltip "N agents working"),
    the switch, then on the Map Fit, a zoom menu ("100% ▾"), Lines ▾ (Curved or Square corners;
    both menus Alp's `Menu`, the picked row lit) and Reset layout, and last full tab. A key row under it explains the marks, with Hide key. With no
    herds, Cards alone and no Map controls.
    - One session card in both views, 210×54 at 100%: a 3px stripe down the left edge in the
      space's color; the status tile (working, "!", done or idle), the name, then a "bg" tag for a background session and the crook for a herdsman;
      below, the space and the branch (Herdr's `workspace-chrome/branch.svg`; the pane's live
      `branch`). Hovering a session lights it wherever it shows. A click opens its tab.
    - The Map: each herd as a tree you can pan, zoom and rearrange, like a flow editor. Its
      herdsman (the session that made the most links) on top, with painted lines down to the
      sessions it is linked to, solid and labelled `msg 14:27` (the latest message) or dotted
      and labelled `worktree` (dotted means a worktree only), and to the agents it started;
      herds side by side. Under them a labelled "Grazing · N" lane holds the sessions on their
      own, wrapped to the map's width. Drag the background or scroll to pan, Cmd- or Ctrl-scroll
      to zoom (30%–200%), drag a card to move it and everything under it (they stay where you
      put them). Fit sizes to the herds and stops at 80%; past that the map scrolls. Who and
      when only: never message text.
    - Cards: Needs you, then each herd (lead, an arrow, its members), then Grazing; the
      sessions with no tab fold into "▸ Background, no tab · N" (▾ while open).
    - Role marks: Alp's own 24px line icons at 14px, with their meaning on hover: the
      herdsman's crook (`crook.svg`, `accent`), a cow for a member or grazing session
      (`cow.svg`), a lamb for a fork agent (`lamb.svg`), a herding dog for any other agent
      (`dog.svg`), all in `muted` but the crook.
    - Agents: a session that started agents (`<session>/subagents/agent-<id>.meta.json`) is the
      herdsman of a herd with them, even with no link to another session. Each agent is a
      180×54 box under it, labelled with its type on the line: its mark and what it is for
      ("bg" while it runs in the background), then how long it has run, or when it finished.
      Tooltip: fork or type, background or foreground, model, start time. A click opens the
      session's tab. A member session's own agents sit under its card. An agent with
      `spawnDepth` 2 or more sits under the agent whose transcript holds its `toolUseId`, a step
      in, as deep as they go. Agents finished more than 30 minutes ago fold into a "+ N finished
      earlier" button under the herd.
    - A background session that no tab shows has a "Link a tab" button ("Unlink tab" once
      linked); the picker, a menu headed "Which tab shows it?", opens under the view.
- **Built from:** `config.js` (settings, the one-repo upgrade), `defaults.js` (the built-in
  searches, priorities and Board filter, and `guessRoles`), `migrate.js` (the move of an older
  file's searches into the widgets and views), `queries.js` (the
  GraphQL documents: `ACCOUNT_REPOS` for the repositories, `WORKSPACE_REPO` and
  `WORKSPACE_BOARD` per workspace, the board through `repositoryOwner(login:) … on
  ProjectV2Owner` so user boards work, `DISCOVER`, `REPO_BOARDS` and `BOARD_FIELD_LIST` for
  Settings), `data.js` (`gh api graphql`, `gh api` for workflow runs and jobs; the account and
  each workspace load apart, each failing on its own; the cache carries `version: 3`),
  `focus.js` (the focus file, written with `writeTextFile` over the last read version),
  the Overview's dashboard: `dashboard-grid.js` (the grid's rules: free placement, pack, place, move, resize,
  narrow), `dashboard-view.js` and `dashboard-drag.js` (the grid and edit mode), `widget-schema.js`
  (the widget types, presets and default layouts), `sources.js` (each widget's source, resolved,
  fetched once and in order), `widget-layout.js`, `tile-layout.js` and `widgets.js` (each widget at its size),
  `widget-panels.js` and `widget-edit.js` (Add widget, a widget's settings, rename),
  `filter-picker.js` (the Filter picker's groups, Used by, the Filters tab's rows),
  `filter-editor.js` (the saved-filter editor), `filters.js` (the filter library),
  `spotlight.js` (the Milestone widget's parts and its dropdown), `in-flight.js` (Team in flight's
  filter), `my-day.js` (the filter chips, a PR's chips and the Claude button),
  `search-terms.js` (a GitHub search read as terms, for the card filters),
  `filter-dialog.js` (the filter dialog), `board-view.js`, `board-state.js`, `board-menu.js`,
  `board-actions.js` (the Board's writes) and `board-terms.js` (the board filter read as terms),
  `avatars.js`, `settings-data.js` (discovery, clones, save), `settings-view.js` (the form),
  `updates-data.js` and `updates-view.js` (Settings › Updates),
  `demo-data.js` (the demo's settings, GitHub data and pins), `ui.js`, and `main.js`.
  Herds:
  `herds-data.js` reads Claude Code's files (it never writes them): `~/.claude/sessions/*.json`
  (live sessions, kept when `ps` finds their pid), `~/.claude/jobs/<id>/state.json` (a
  background session's state), and each live session's transcript
  `~/.claude/projects/*/<session>.jsonl`, where `grep` picks the main conversation's
  `SendMessage` calls (`input.to`, a session name) and `git worktree add` commands (the folder,
  matched to a session's `cwd`); a tool call can appear twice, so they are deduped by id. A
  session's tab is the Herdr terminal whose foreground pid (`hc get <t> --json`) is the
  session's pid; a background session's is the Claude tab titled with its name, else the one
  picked with Link a tab (`~/.local/state/alp/herds.json`). The branch is the pane's live
  `branch`, else `git branch --show-current` in the session's folder. `herds-view.js` draws the
  toolbar, the session card and Cards; `herds-canvas.js` the Map (painted paths, pan, zoom, the
  cards you moved, kept in localStorage);
  `watchFolder(~/.claude/sessions)` reloads it, and so does each live session's `subagents`
  folder, with a 3-second pause (`cx.timer.after`) after each change, as agents write often. The
  agents are read in one `sh` call: per agent its meta file, the first `timestamp` in the first
  lines of its transcript (the first line is a header with none), the transcript's mtime
  (`stat -c %Y`, or `stat -f %m` on macOS), and for a nested agent the sibling transcript that
  holds its `toolUseId` (`grep -l -F`). `demo-herds.js` is the demo's herd, in `loadHerds()`'s
  shape plus `demo: { agents, spaces, colors }`, which the Herds tab draws with in place of
  `agents()`, `spaces()` and `shared("space.colors")`; in demo mode nothing is watched and a
  click on a card opens nothing.
- **Watch out:** issue search cannot filter on a board field, so in-flight items come from the
  project's own `items(query:)` filter. GitHub milestones have no start date. The runtime has no
  locale data, so dates are formatted by hand. Without a `mod.json` with `"place": "none"`, Herdr
  docks a copy of the mod into the shown layout the first time it sees the folder. Herds: `hc ls`
  has no foreground pid, so ask `hc get` per Claude terminal; `flex_shrink` takes a number.
- **Watch out (workspaces):** the @me searches run once with no `repo:` qualifier and are
  filtered to picked repositories in code, so the scope never meets GitHub's limits on query
  length and operators. Account queries read every board's field values with their field names
  (`fieldValues`), as each workspace's board may name its Status field differently. Text state
  (`InputState`) is made once in `init`; each Settings text field writes only its own key, so
  filling them for another workspace cannot mix two workspaces' values.
- **Done when:** `herdr-app check` passes, the Milestone widget's closed count, triage count, team
  PR count and in-flight groups match the same queries run with `gh`, and with no settings file
  the Overview lists your repositories.

## Done when

- `herdr-app check` passes for `mods/alp-usage-limits` and `mods/alp-pane-agent`, and `herdr-app do layout.switch '{"name":"alp"}'` returns ok with no errors in `herdr-app status`.
- A new Claude Code session in a Herdr terminal shows its model, effort and context chips in the pane header within 3 seconds of its first answer, and `~/.local/state/herdr-agents/<terminal>.json` holds `"agent":"claude"`.
- Changing the file's `agent` to anything else hides the chips within 3 seconds.
- The sidebar shows Session and Weekly percentages and reset times matching `limits.json`, and folding the sidebar shows the rail cell with the same space above and below it as the unfolded rows (the `limits` block at 82px), back to 96px when unfolded.
- Exiting Claude empties the terminal's file and its chips disappear.

## Basecamp

- **What:** the one right dock, on the window's right edge beside the terminals as the left
  sidebar is: Files, Changes, Today and Run. The Basecamp button in the tab bar shows or hides it
  (drawn by `alp-tabs`, above).
- **Where:** the `basecamp` column, the root row's last child: a `basecamp-header` block (42px,
  drags the window) showing `mods/alp-basecamp/`, over the `basecamp-body` stack of `files`
  (`alp-files`, 8px padding), `changes` (the shipped `changes`, 8px padding), `basecamp-daypack`
  (`alp-daypack`) and `basecamp-run` (`alp-runs` with `props: { part: "list" }`).
- **Header:** the tab strip: Files (`files.svg`), Changes (`changes.svg`, then the changed-file
  count in `accent`), Today (the backpack, then the open Today count in `accent`) and Run
  (`mods/alp-runs/play.svg`, then the running count in `working`), `selected` on the stack's
  active child; a click runs `layout.select`. Files and Changes show when
  `shared("workspace.panels")` has them. The icons go when the strip is too narrow for them
  (measured from a hidden copy). A close button ("Hide Basecamp") runs `layout.hide`.

## Today

- **What:** the `alp-daypack` mod, Basecamp's Today tab (the one the dock opens on first). It holds
  the Today list, and is the only place it shows: the issues and PRs pinned in Alp ("Pin to
  Today") and the todos typed here. Alp has no Today view any more.
- **How it looks**, top to bottom on `chrome`:
  - "Today" and "5 open · 2 done" (11.5px, `dim`); "Key" on the right while the key is hidden.
  - The key, in a bordered box: the Claude mark ("Review a PR or Start an issue in Claude"), the
    lit pin ("Pinned from Alp: click to unpin") and, while a prompt is missing, the dashed mark
    with "no prompt yet · set it in Settings" (the gear), which shows Alp in place of the terminals and asks it
    to open Settings in place (`shared("alp.openSettings")`). "Hide key" at its end; remembered.
  - "Add a todo and press Enter": Enter adds a todo, dated today. While the list shows one
    repository, the todo gets that `repo`, so it stays in view.
  - "All repos ▾", a dropdown of All repos, each repository on the list (short name, `owner/name`
    under it) and Todos ("without a repo"), each with its open count; and "Group by repo", a
    dot toggle. Both remembered in the tab's localStorage (`daypack.repoFilter`,
    `daypack.groupByRepo`).
  - The items: in sections by kind (Todos, PRs, Issues), or, grouped, the todos without a
    repository under "Todos", then a heading per repository (its short name, `owner/name` as the
    tooltip), each headed by its open count. Empty: "Nothing for today yet." and "Type a todo
    above, or pin an issue or PR in Alp."; a filter with nothing: "Nothing for website yet.".
  - A row: the checkbox (✓ when done, the title struck through), the title (a click opens an
    issue or PR on GitHub; a double-click edits a todo: Enter or a click away saves, Esc
    cancels), the number (`repo#12`, or `#12` while grouped or filtered), a PR's standing
    (Merged or Closed, else Approved, Changes requested, In review, as of Alp's last refresh, on a 20px chip), days since
    it was added (from the next day), the session icon; then for an issue or PR the lit pin
    ("Unpin from Today") and the Claude button, for a todo Edit and Remove.
  - The Claude button opens a Claude tab running the prompt from Alp's settings
    (`account.launch`, or `launch` in the one-repo shape) in the item's repository folder
    (`account.folders`), as Alp's Start and Review buttons do. Icon buttons stay 24px icons on
    hover and focus; the word ("Review", "Start", "Set prompt") leads the tooltip. With no prompt
    set it shows a dashed mark, and a click opens Alp's Settings as the key's link does.
  - A middle click on any Claude button opens the tab in the background (`tab.new` with
    `focus: false`), and a Herdr notification names it; a click on the notification shows the
    tab. A left click opens it and shows it.
  - Before the pin, the session icon shows while the item's Claude tab is open. A click shows
    that tab.
- **State:**
  - It reads and writes `~/.local/state/alp/focus.json`, the file Alp keeps. Mods cannot
    import across folders, so `focus-file.js` is its own reader and writer of that format. A
    write goes over the version it read; if the file changed meanwhile, it reloads and makes the
    change again.
  - Each side sets `shared("alp.focusStamp")` after a write, and the other reloads the file;
    Basecamp's Today count and the tab bar's Basecamp button count it again.

## Runs

- **What:** one mod, `mods/alp-runs/`, drawn by `props().part`: `list` (Basecamp's Run tab),
  `bar`, `sessions` and `empty` (the runs panel), and `input`, `save`, `menu` (overlays).
- **Workspace:** the first of the focused terminal's folder, the active tab's terminals', the
  space's other terminals' and the space's folder that is in a git repo. `git rev-parse
  --path-format=absolute --show-toplevel --git-common-dir` gives its root and, for a worktree,
  the main checkout.
- **Config:** `alp-config.js` reads `~/.config/alp/alp.json` (you), `<root>/.herdr/alp.json`
  (repo) and `<mainRoot>/.herdr/alp.local.json` (local) and deep-merges them in that order:
  objects key by key, anything else replaced, `null` removes. `jsonc.js` parses JSONC and edits it
  in place (`editJsonc(text, path, value)` sets or removes one key and keeps comments, formatting
  and order). Writing the local file adds `.herdr/alp.local.json` to the repo's `info/exclude`. A
  new repo file starts with a comment and `$schema` (`schema/alp.schema.json`).
- **Entries:** `config.js` turns each of the merged `runs` into an entry (`run:<name>`, kind `run`
  or `compound` for a `runs` group), applying the platform's `macos`/`linux`/`windows` block, with
  its origin (the latest file that defines it). Listed in the repo file's order, then local, then
  yours. `${workspaceFolder}`, `${env:X}`, `${userHome}` and `${input:id}` resolve; `${file}`-like
  variables, `${command:}` and `${config:}` mark the run as not runnable, with the reason. The
  first load moves `~/.config/alp/commands.json` into the config and renames it `.bak`.
- **Import:** `vscode.js` converts `.vscode/launch.json` (node, node-terminal and python configs,
  compounds) and `tasks.json` (shell, process and npm tasks, their platform blocks as the run's)
  into runs, or gives the reason one can't be (attach, browser and other debuggers, extension
  tasks, `command` inputs, editor variables, a name used twice). The `import` dialog
  (`import-view.js`) lists them with checkboxes, ticks dependencies along, and writes the picked
  runs and the inputs they use to the repo or local file.
- **Run tab:** a filter, + (add a run) and reload, the workspace name with an Output button
  (lit while the runs panel shows; it shows or hides it), then a heading per `section`, in the
  config's own case (Launch, Tasks and Runs first). A row: the session mark (`●` `working`, `✓`
  `done`, `✗` `blocked`), the name, _just me_ or _me everywhere_ in `dim` for runs from your
  local or your own file, and a play button (a spinner while starting); while it runs, "running"
  in `working` and a red stop square in place of play (Ctrl-C, then terminate on a second press
  within 4 s). A click on a row with a session selects it. Runs that can't run fold under "N
  can't run here", hidden ones under "N hidden". With no runs: where runs live, Import from VS
  Code… (when `.vscode` has configs) and Add a run…; with runs, Import from VS Code… ends the
  list. A ⋯ on each row (shown on hover or keyboard focus; Enter or Space opens it) and a
  right-click open the menu: Edit…, Hide for me (or Show again), and Delete from <file> (the
  full file, in `blocked`). The `save` form
  has name, command, folder and Save to (This repo, Just me here, Me everywhere). The list
  re-reads on changes in `<root>/.herdr` and on `shared("alp.runs.stamp")`, which every write sets.
- **Starting:** inputs first (the `input` dialog: chips for `pickString`, fields for
  `promptString`, defaults from `shared("alp.runs.inputs")`), handed back to the list through
  `shared("alp.runs.launch")`. Then `dependsOn`/`preLaunchTask` (sequence or parallel; a task
  that isn't `isBackground` must exit 0 first), then the command or, for a compound, each
  config. A command runs as `hc run --bg --no-parent --name <slug> --cwd <cwd>` with the labels
  `alp.run`, `alp.run.key`, `alp.run.kind` and `alp.workspace`, in `$SHELL -l -i -c` with a
  wrapper: `trap : INT`, the command in a subshell, then `hc label <name> alp.run.exit=$?`, an
  "exited with" line and `exec tail -f /dev/null`, so the terminal and its output stay. A
  finished session of the same entry is closed first; a running one is shown instead.
- **Runs panel:** the `bottom-panel` column in `work`: `runs-bar` (34px, `part: "bar"`), then the
  `runs-body` row of `run-output` (the selected session's `{ terminal }` block, or `part:
  "empty"`: "No run selected" or "Nothing has run yet") and `runs-sessions` (220px, `part:
  "sessions"`, the Runs list: every run, running, exited 0 or failed). The selection is
  `shared("alp.runs.selected")`; `panel.js` rewrites `run-output` with `layout.set`, because
  Herdr drops a terminal block when its terminal ends. The bar shows the mark, the entry, the
  terminal name, stop (SIGINT to the foreground process group; a second press within 4 s sends
  TERM), restart (with the answers it started with, `shared("alp.runs.started")`) and hide.
- **Status bar:** `mods/alp-status/`, cloned from `workspace-status` (0.1.16), adds the Runs button
  (`mods/alp-runs/terminal.svg` and the running count; 20px high with radius 5, a chip's numbers,
  as a 24px fill would all but touch the 28px bar's border) after the commands hint, that runs
  `layout.toggle {id: "bottom-panel"}`, as the Run tab's Output button does ("Show the runs'
  output" on both).
- **Agents:** the plugin's `alp-runs` skill: `hc ls --label alp.workspace=<root>` and `hc read
  <name>`.

## Files

- **What:** Basecamp's Files tab, the folder's tree, and a minimal editor. A click on a file
  opens it in Herdr's own `Editor` (syntect highlighting, line numbers, folding) in an editor
  pane split right of the focused pane; the Files tab stays the tree. Local files are editable.
- **Where:** `mods/alp-files/`, cloned from the shipped `files`; the `files` block in the dock's
  `basecamp-body` shows the tree (`main.js`), and `pane.split {mod: "alp-files", props: {file, on,
  root, tab}}` opens the editor pane (`editor.js`). When Alp shows in place of the terminals,
  the terminals come back first.
- **Editor pane:** a second file reuses the tab's editor pane (a shared request it picks up): a
  clean document is replaced, one with unsaved edits stays as a chip (name, `warning` `●`, ✕)
  above the editor. The pane's quiet top line: the file name, the folder · branch in `dim`, a
  `warning` "● Unsaved", Save (Ctrl+S) and ✕. ✕ with unsaved edits asks first: "cart.ts has
  unsaved edits." Save / Discard / Keep editing; a chip's ✕ asks the same. A failed save or open
  says why in a box outlined in `blocked`. While the editor pane is focused the tree follows the
  tab's terminal, highlights the open file and marks unsaved ones with a `warning` `●`.
- **Saving:** `ctrl-s` (an `on_key_down` around the editor, `cmd-s` in GPUI's spelling) or Save
  runs `writeTextFile(path, text, base)`, which refuses when the file changed since it was read.
- **Auto save**, as VS Code's `files.autoSave`, set on Alp's Settings › Files page (`files` in
  `~/.config/alp/settings.json`, read again on `shared("alp.settingsStamp")`): Off (default),
  After a delay (default 1000 ms, restarted by each edit) or When you leave the file. It goes
  through the same save. With it on, the top line says a quiet "Saving…", "Unsaved" or "Saved",
  and chips and the tree mark such files with a `dim` dot.
- **Following the disk:** on each refresh (the folder watch, or every 10 s) the open file is read
  again: a clean document takes the new text. An edited one gets a box over the editor: "cart.ts
  changed on disk while you were editing it." with Keep my edits (the next Save overwrites the
  disk's text knowingly), Use the file on disk and Compare (a read-only line diff, − on disk, +
  my edits, drawn like the Changes tab). Deleted on disk: Keep my edits (Save writes it anew)
  and Close it.
- **Read-only:** files on another machine (`writeTextFile` writes here only) and files over
  400,000 characters (shown cut off).
- **Highlighting:** syntect's default grammars, by extension. Missing ones map to the closest
  (TypeScript → JavaScript, TOML → YAML, Vue/Svelte → HTML), and files without an extension go
  by name (`Makefile`, `Dockerfile`, `.bashrc`, `.env`, …). Colors are Dracula's roles from the
  theme's ANSI colors: keywords and operators `ansi5`, strings `ansi3`, functions `ansi2`, types
  `ansi6`, numbers and constants `ansi4`, comments `dim`.
