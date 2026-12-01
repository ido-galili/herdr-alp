<p align="center"><img src="icon.png" width="160" alt="Alp: a llama in circuit goggles"></p>

# herdr-alp

A layout for the [Herdr](https://herdr.dev) desktop app, plus the Claude Code plugin that feeds it.

An *Alp* is the high summer pasture of the Swiss Alps: the herd roams the open slopes, unfenced, and the herdsman is up there with it, in charge. This layout is that for coding agents: a sidebar with your account's usage limits, spaces and agents, and a header on every pane with the agent's model, effort, context fill, worktree, branch and status. It comes in [Dracula](https://draculatheme.com) colors.

> [!NOTE]
> **Claude Code only, for now.** The usage limits and the model, effort and context chips come from the `alp` Claude Code plugin. Other agents and shells still get the pane header (name, folder, worktree, status) but no chips. The status files are agent-neutral, so other agents can be added later (see [Status files](#status-files)).

![Alp](preview.png)

What's inside:

| Path | What it is |
|---|---|
| `layouts/alp.json` | the Herdr layout |
| `themes/alp.json` | its built-in theme: Dracula |
| `mods/alp-usage-limits/` | sidebar block: session (5h) and weekly (7d) usage, with time to reset |
| `mods/alp-pane-agent/` | pane header: icon, name, folder, model/effort/context chips, worktree, branch, status, split/zoom/close |
| `mods/alp-files/` | Files: Basecamp's file tree, and the editor a file opens in, as a pane beside the terminals: `ctrl-s` saves, edits survive switching files, and a file another program changed asks before it's overwritten (Herdr's `files`, cloned) |
| `mods/alp-chrome/` | sidebar brand row, the Alp entry between the usage limits and Spaces (Alp in place of the terminals, and back) and the footer: Herdr's `workspace-chrome`, with a 60px rail whose unfold button sits at the top |
| `mods/alp-spaces/` | sidebar spaces list: Herdr's `spaces`, with each space's avatar on the folded rail |
| `mods/alp-agents/` | sidebar agents list: grouped or priority views, sub-agents under their parent, each Space shown by its avatar |
| `mods/alp/` | Alp, a team lead's start-of-day tab, in views you can add, rename, reorder and delete, each a Dashboard, a Board, a Table or Herds: an Overview of all your repos or one workspace, a dashboard of widgets you can move, resize, add and remove (bugs by priority, triage, customer issues, nightly, Waiting for your review, Your open PRs, Your issues, milestone, team in flight, Today, repositories), a Board, Herds (sessions and their agents), plain tables of issues and PRs, and Settings |
| `mods/alp-basecamp/` | Basecamp (Files, Changes, Today and Run): the one dock on the right, beside the terminals; its tab strip. Shown or hidden from its button at the end of the tab bar, and remembered per space |
| `mods/alp-daypack/` | Today: Basecamp's tab with the Today list (the issues and PRs you Pin to Today in Alp, and the todos you type there), grouped or filtered by repo |
| `mods/alp-runs/` | Runs: Basecamp's Run tab (the runs in Alp's config, `.herdr/alp.json` and your own, each with a play button, and an import from VS Code) and the bottom panel with each run's output and the Runs list |
| `mods/alp-status/` | the status bar: Herdr's, with a Runs button that shows or hides the bottom panel |
| `mods/alp-tabs/` | the tab bar: the space's tabs, +, and the Basecamp button; it goes away with the terminals while Alp shows |
| `plugins/alp/` | Claude Code plugin that writes the status files the mods read |
| `schema/alp.schema.json` | the JSON schema for Alp's config files |
| `RECIPE.md` | the brief to rebuild it from scratch (herdr.dev format) |
| `icon.png` | Alp's logo |
| `sync.sh` | copy the layout and mods into Herdr's home (and record what it installed, for Updates), or pull live edits back |
| `CHANGELOG.md`, `cliff.toml` | every release's notes, made by git-cliff from merged PR titles |
| `.github/workflows/` | checks on each PR; Prepare release (the release PR), and its GitHub Release on merge |
| `package.json` | dev tools only (oxlint, oxfmt, git-cliff); nothing in it ships to Herdr |
| `setup.sh` | one-step install: checks `gh`, syncs, installs the plugin and switches to the alp layout |

## Install

### Quick setup

```sh
git clone https://github.com/ido-galili/herdr-alp && cd herdr-alp
./setup.sh
```

It walks through the steps below, then switches Herdr to the alp layout. Alp opens on the
Overview of all your repositories, with a card that offers to add a workspace in its
[Settings](#settings). To do it by hand instead:

### 1. Herdr layout and mods

```sh
git clone https://github.com/ido-galili/herdr-alp && cd herdr-alp
./sync.sh install                                   # copies layout, theme and mods into ~/.config/herdr-app
herdr-app do layout.switch '{"name":"alp"}'
```

`ctrl-shift-l` switches back to your previous layout. Alp opens in its own Dracula theme (`alp` in the theme picker, offered only on this layout); picking another theme there overrides it.

Or ask your agent to add `herdr.dev/layouts/ido-galili/herdr-alp`: Herdr's `AGENTS.md` tells it how.

### 2. Claude Code plugin

Without it the layout works, but the usage limits show `–` and the pane headers show no chips. This repository is also a Claude Code plugin marketplace, so in a Claude Code session:

```
/plugin marketplace add ido-galili/herdr-alp
/plugin install alp@herdr-alp
```

Pick a scope when asked (user scope loads it in every session). Or from a shell:

```sh
claude plugin marketplace add ido-galili/herdr-alp
claude plugin install alp@herdr-alp
```

Update it later from Alp's [Settings › Updates](#updates), or with `/plugin marketplace update herdr-alp`.

**While developing**, load it straight from this folder instead, in `~/.claude/settings.json`:

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "~/projects/herdr-alp/plugins/alp" } }
```

Restart running Claude sessions after installing or changing the plugin.

## Alp

In an alp cooperative, the senn works the herd. The `alp` mod is the team lead's view of the
whole alp; it shows as **Alp**. Its entry sits in the sidebar between the usage limits and Spaces,
with a line above and below it (on the folded rail, its icon alone), and belongs to no space. Click it and Alp takes the whole work
column in place of the terminals and their tab bar; the entry stays lit while it shows, and Alp's
header row drags the window. Click it again, or "Back to terminal" at the end of Alp's header (their
tooltip names the terminal), to go back to the terminal you were in, in its tab and space, or pick a
space or a tab to get the terminals back there. It can also open as a tab of its own in a space:

```sh
herdr-app do tab.new '{"mod":"alp","name":"Alp"}'
```

Its tabs are **views**, as in a GitHub project: each is a name and a layout, and you can add,
rename, duplicate, reorder and delete them. Alp starts with three: Overview (a Dashboard),
Board and Herds. They sit after its name, each with its layout's icon (a grid for a Dashboard,
columns for a Board, a table for a Table, three linked dots for Herds), and a Settings button
at the right shows its settings in place of the view. It works before you set anything:
the Overview starts on all your repositories, with a card that offers to add a workspace
("Not now" hides it for good).

- **Views:** the open view is underlined, with a ⋯ after its name; the ⋯, or a right-click on
  any view, opens its menu: Rename (or double-click the name: Enter saves, Esc cancels), Edit
  layout (a Dashboard's edit mode) or Save and Discard (a Board or a Table), View settings…, Duplicate
  view, Move left, Move right and Delete view. Drag a view to reorder it: it lifts after 4 px and
  a purple line shows where it goes. **New view**, after the last view, opens a panel: a name,
  a layout and what it starts from (Blank, or a copy of a view with the same layout), then the
  layout's own settings; Create adds it at the end and opens it with its name ready to rename.
  View settings is the same panel without the layout. Names are unique (a second "Bugs" becomes
  "Bugs 2") and never empty. Delete takes a view away at once, with "Deleted "Bugs" · Undo"
  over the view until you open another; any view can go, the starting ones too, but not the
  last. Every change to the views saves at once. When they don't fit, the views out of sight go
  into "▾ 3 more" (the open one always stays), and on a narrow tab New view shrinks to its +.
  The four layouts:
  - **Dashboard:** widgets on a grid, as the Overview below. With the workspace switch, it keeps
    a layout per workspace and one for All repos, as the Overview does; without it, one layout.
    A Blank one opens straight into edit mode with Add widget open; a copy of the Overview starts
    from the layouts it shows.
  - **Board:** a workspace's board (or the shown one), and its filter: one of the saved board
    filters (Team in flight, say), the workspace's own, or one of the view's own, so "Bugs board"
    can be a board filtered to `type:Bug`. Every Board view's filter, the starting Board's too,
    is a preview until you Save it in the view.
  - **Table:** issues or PRs as rows, from a saved filter (PRs, issues or a board's items) or a
    GitHub search or workspace's board of its own (see Table below).

  In View settings the filter is a dropdown, as a widget's is: the saved filters the layout can
  use, then **+ New filter…**, which edits a search in place and on Save keeps it as one of your
  filters (**Save as filter**, with a name) or on the view alone (**Use only here**). **Edit
  filter**, beside a saved one, opens the same filter editor as a widget's settings, over the
  view: a change there is saved at once, for every widget and view on the filter.
  - **Herds:** your sessions, on the Map or as Cards, in every space or the ones you pick.

  A Board or a Table you changed and didn't save shows an orange dot on its view, with Save and
  Discard beside its filter and in its menu; a Dashboard has none (edit mode's Done saves it).
  Views are kept in `~/.config/alp/settings.json` under `views`, in order (each with an id, its
  name, its layout and the layout's settings); a Dashboard view's layouts under `dashboards`, by
  its id. Without `views` Alp shows its three starting views, so nothing changes until you
  change one. **Settings › Views** lists them and has **Restore default views**, which adds back
  any starting view you deleted, at its old place.

- **Overview:** your GitHub as a whole, or one workspace, picked from the Workspace dropdown on
  top (each row in its list says what that workspace covers). It is a dashboard: a grid of
  widgets, 4 columns on a wide tab and 2 on a narrow one (under 1000 px; the narrow grid is the
  wide one in reading order, never saved apart). All repos and each workspace have a layout of
  their own. Until you edit one, it is the layout Alp ships for that scope, described below, with
  its searches read from your settings, so it looks as the Overview always did. A widget that
  opens GitHub has the GitHub mark at the right end of its top-right icons (its tooltip says
  where: "See all 7 on GitHub", "Open the run on GitHub"). Every widget that lists a GitHub
  search (open bugs, triage bugs, customer issues, Waiting for your review, Your open PRs, Your
  issues, Team in flight) has a small filter icon in its top-right corner, with a dot when its
  search isn't its preset's; hovering says the filter in words. The icon opens the filter
  dialog: chips, the GitHub search, a live "Shows 3 issues · now 0" count, and Reset to default,
  Cancel and "Save for this card". Save writes that widget's search into its layout at once (a
  layout you never edited is saved whole first) and fetches only that widget again. Cancel, Esc
  or a click outside drops the edit. A list has a fixed height: its rows scroll inside it, and
  "5 more ↓" says how many are below. The wheel over a widget whose rows don't all fit scrolls
  them, not the page; over one whose rows fit, it scrolls the page. A widget that can't load says why in place ("Pick a
  workspace in its settings", or GitHub's error over its last rows), and the others aren't held
  up.
  - **Edit**, on the workspace row, turns edit mode on for the layout you're looking at. An edit
    bar takes the row's place ("Editing Overview · Herdr core"), with Add widget, Tidy up, Reset
    to default, Cancel and Done. Each widget shows its size in cells, a gear for its settings and
    × to remove it; its content dims and stops reacting, so pressing anywhere on it drags it
    (nothing moves until the pointer has gone 4 px). Drag a widget to move it: it stays where
    you drop it, gaps and all, and a widget in its way moves down (and whatever that one then
    meets). Drag its bottom-right corner to resize it within its limits (a number 1 or 2 wide
    and 1 to 6 tall, a list from 2×2 to 4×6), or double-click the corner to fit its height to
    what it shows. A number shows more as it grows taller: a count (its number big, nothing under
    it) lists its oldest or newest items under the number, as many as fit (up to 20); a
    breakdown draws a bar per value, or one stacked bar over a legend (its **Chart** setting: a
    new card starts stacked); a workflow draws the latest run's checks, with its last runs as a
    strip along the bottom edge under "Last runs".
    Removing a widget leaves its
    hole; Tidy up moves every widget up as far as it goes, closing the gaps. Click a widget's
    title to rename it. The keyboard works too: Tab between widgets, arrows move the focused one
    a cell (into empty room too), ⇧ and an arrow resize it, ⌫ removes it and ↵ opens its
    settings. To put a widget under the one below it, move that one up. While you edit, the
    header stays put. Add widget opens a pane on the right, from under the header to the bottom
    of the tab, that scrolls on its own and stays open while you add: the eight types (lists,
    then numbers), each with a small sketch of how it looks, a line on what it shows, how many
    the layout has ("2 here"), the size it lands at and **Add**. Find a type narrows them. Add
    puts the type on the grid with a filter that works (a PR list and a Count card on Waiting
    for your review, an Issue list and a Statistics card on Your issues, an Action process on the
    default branches' checks, a Milestone on Next) and opens its settings at **Filter**. The
    grid takes the width the pane leaves and shows 4 columns only when that is 1000 px or more,
    else 2 until you close the pane; on a tab under 1000 px the pane lies over the grid's right
    side instead. A widget's settings open in the same pane; opened from Add widget, they take its
    place with a ← back to it. A new widget lands in the first free spot its size fits (a gap counts), with a purple
    ring, and the tab scrolls to it. Any widget can be added twice,
    except Today, once per layout. A widget that reads one workspace (Milestone, say) opens its
    settings at Workspace on All repos, to pick it.
  - **A widget's settings:** its Name (the filter's until you rename it; clear it to go back),
    then for a list, count or statistics widget its **Filter**: a dropdown of Alp's filters (each
    with a lock, "edited" when you changed it) and yours, only the kinds it can draw, each with
    "Used by N widgets", and **+ New filter…**, which opens the chips, the GitHub search and
    Where in place; Save then asks **Save as filter** (a name: it joins your filters and the
    widget points at it) or **Use only here** (the search stays on this widget). **Edit filter**,
    beside the field, opens the filter's editor in the pane: its name, search and Where, "Used by
    3 widgets:" with each one (Overview › Herdr core › Escalations), Save (it says how many
    widgets it updates), **Duplicate and edit** (a copy of your own, with only this widget moved
    onto it), Remove (in use, it asks "Replace in 3 widgets with…" first) and, for one of Alp's
    you changed, Reset to Alp's. Show options (red above N, by Priority, the statuses kept) stay
    the widget's. A widget's filter icon edits its filter too: on a saved filter, for every widget
    on it. "Added Milestone · Undo", "Removed Milestone ·
    Undo" or "Tidied up · Undo" in the bar undoes the last add, remove or Tidy up. Done writes the layout once; Cancel drops
    every change since Edit; Reset to default (it asks first) puts back the layout Alp ships.
    Leaving the tab keeps your edits for when you come back without saving them. On a narrow
    tab edit mode only reorders, the bar takes two lines and leaves out Tidy up (narrow is
    always packed).
  - **Saving:** an edited layout is saved in `~/.config/alp/settings.json` under `dashboards`,
    by view (`dashboard` is the Overview) and then by scope (`*` for All repos, else the
    workspace's name). Only edited layouts are written; a missing one is the default, so a
    widget Alp adds later shows up in it. Renaming a workspace in Settings moves its layout.
    `props.demo` never writes it.
  - **Your lists:** Waiting for your review (with a Review button), Your open PRs, and Your
    issues (with a Start button), each row with its pin ("Pin to Today", which adds it to
    Basecamp's Today tab). A PR whose author asked for your review again after your last review
    shows **Re-review**, on any PR list and in a Table's Title; its tooltip says when and what you
    last did ("Re-requested 2h ago, after you requested changes"). Both buttons open a Claude Code tab running the prompt set in
    Settings › Agents › Claude, in that repository's local clone; a dashed mark means the prompt
    isn't set yet and opens that tab. The icons say what they do in their tooltips.
  - **All repos** (the default layout): Red default branches beside Your failing PRs, then your
    lists from every repository in scope: Waiting for your review, then Your open PRs beside
    Your issues, then Repos, every repository in scope
    with its open issues and PRs, the default branch's checks, and when it was last pushed. With
    open work hides the rest, and stays as you left it.
  - **A workspace** is a repository, a project board, or both. Its default layout, top to
    bottom: three tiles (open bugs by priority, triage bugs, open customer issues), Milestone
    beside Waiting for your review, the issues in
    flight, then Your open PRs beside Your issues (your lists narrowed to the workspace: its
    repository; for a workspace with only a board, the repositories its board's items are in). A
    widget the workspace has no part for is left out: without a board no issues in flight; with
    only a board no tiles and no Milestone. The Milestone widget shows one milestone, picked in
    its header ("v2.4 · next ▾": Next, which moves on
    by itself, any open milestone by due date with overdue ones in red, or No milestone), as
    bars: Progress ("15 of 26 closed", the due date and days left, and the share closed, orange
    while it is behind today's tick on the time from the start to the due date) and By status
    (the board statuses in the board's order, a chip each); from 3 rows high each under its
    title, and By type too: a bar per issue type (Bug, Story, Task, …) filled to how many of its
    issues are closed, "6 of 10" (left out for a repository without issue types). No milestone
    shows how many open issues have none, by status and by type. Its issues are Issue list's
    and Team in flight's to list. A milestone
    picked by hand outlines the widget and offers "Back to next"; each workspace keeps its pick
    on this computer, and one that closes goes back to Next. A Milestone widget whose own
    settings pick a milestone keeps that pick in its layout instead. The GitHub mark opens the
    milestone (or the open issues without one) on GitHub. With a board, Team in flight: the
    issues in flight, by status, the longest in their status first, narrowed by its filter (its
    filter icon opens the same dialog as the other widgets): the next milestone by default, which moves on by itself
    when that milestone closes, or one milestone, no milestone or any, and who they're assigned
    to. The header says it in words ("next milestone · v2.4"). Which statuses count as in
    flight is in its settings (by default the board's statuses between not started and done,
    guessed from their names); so is which statuses Your issues hides.
  - **Filters:** what a list, count or statistics widget shows comes from a filter: one of Alp's
    11 (Waiting for your review, Your open PRs, Your failing PRs, Waiting on CI, Open PRs in this
    workspace, Your issues, To triage, Customer issues, Open bugs, Unassigned in the milestone,
    Team in flight), one you saved, or a search kept on that widget alone. Editing a filter
    changes every widget and Table view on it. They are kept in `~/.config/alp/settings.json`
    under `filters`, only yours and Alp's you edited or removed; Settings › GitHub › Filters is
    where you edit, rename, duplicate, remove and restore them. A file from before filters has each
    widget's and Table view's own search moved in once: one equal to Alp's points at Alp's, any
    other becomes a filter of yours named after its widget ("To triage · Herdr core").
  - **Each widget carries its own filter** and Show options: a workspace is only its repository,
    its board with the board's fields, and the issue field read as the priority. A file from an
    earlier Alp kept those searches in the settings (`account.queries`, a workspace's `queries`,
    `bugs`, `customer`, `nightly`, `inFlight`, `mineHidden`, `spotlight`, `boardView`): when Alp
    loads it, it writes out each Overview layout those changed with them in its widgets, gives
    saved widgets the statuses they fell back on (the Milestone's old list choices go), moves the Board's filter
    into the Board views (a second workspace whose Board filter differed gets a Board view of its
    own), moves `bugs.priorityField` to the workspace's `priorityField`, drops the old keys, and
    writes the file once, keeping the old one as `settings.json.bak`. A Last night's run tile is
    added from Add widget (Action process), with the workflow in its settings.
- **Board:** a workspace's board items, a column per status, with each card's assignee avatars.
  The filter in words on the header ("Filter: current iteration · 5 columns") opens the same
  filter dialog: chips for Type, Columns and People, and the board filter in the board's own
  syntax, such as `type:Bug iteration:@current` (the filter a Board view starts with), with a
  count of the cards it shows. "Save for this board" shows the board with that filter and the
  columns, and the orange dot; Save, beside the filter, writes them into the view
  (`boardView`), and Discard goes back. A filter GitHub refuses shows its error in the dialog and
  isn't kept. A Board view set to one
  workspace has no workspace switch. People are remembered on this computer only; an avatar row above the board picks them in one click too. A card names its iteration, unless the filter already asks for that one. Drag a card to
  another column to move it to that status; its ⋯ (always shown; or a right click) opens a menu
  where you pressed that moves it or changes its iteration or milestone. Board cards have no
  Claude button. These write to GitHub at once, so `gh` needs the `project` scope; after
  a move, a toast at the board's bottom left offers Undo.
- **Herds:** your Claude Code sessions and their agents, and how they are linked. A session that messaged others
  (`SendMessage`) or made their worktrees is a herdsman, marked with a crook: drawn on top, with a line down to each
  of its herd, labelled `msg 12:36` for its latest message or dotted `worktree`. Who and when
  only: no message text is shown. Sessions with no link are grazing (sessions on their own): a card each, in space order, with a
  stripe in the space's color and its avatar in the corner. Every box and card ends with
  the session's git branch. A session that started agents (the Agent tool, forks included) leads
  them too: a smaller box per agent, a lamb for a fork and a herding dog for any other agent, with what it is for and how long it has run (or when it
  finished), on a solid line labelled with its type; a background agent is tagged "bg". An agent started
  by an agent sits under it. Agents that finished over 30 minutes ago fold into "+ N finished
  earlier". A click opens
  a session's tab. A background session is shown in the tab titled with its name, or in the
  tab picked with Link a tab. It reads Claude Code's files (`~/.claude/sessions`, the
  sessions' transcripts and agent files) and redraws when a session starts, ends or changes
  status, and every few seconds while its agents work. A Herds view can open on the Map or on
  Cards (else it opens as you left it), and show only the sessions whose tab is in the spaces it
  picks. Open it
  directly with `herdr-app do tab.new '{"mod":"alp","props":{"tab":"herds"}}'`.
- **Table:** a plain table of a search's or a board's issues and PRs, like GitHub's table view
  without its extras: no editing in cells, grouping, sums or dragging rows. The toolbar shows
  the search and its count (on a saved filter, the filter's name first), Filter (the same dialog
  as the widgets; on a saved filter, the filter's editor, whose Save changes every widget and
  view on it), and Columns ▾, a checklist: tick to show, drag to reorder; Title is always first,
  and Status and Iteration exist only for a board's rows (a board filter's too). Priority comes from the workspace's Priority field. Click a header to sort:
  up, down, then back to the source's order. A row opens on GitHub, and shows Pin and Claude on
  hover. The first 100 rows load ("Showing 100 of 240 · Open on GitHub"); on a narrow tab
  columns drop from the right until Title has room. Filter, columns and sort are a preview with
  the orange dot until Save writes them into the view.
- **Settings:** everything below, as a form (see [Settings](#settings)), shown in place of the
  view, with "Back to Overview" (or the view you came from). It isn't a view. A side list picks the page, and the
  save bar stays at the bottom: "2 unsaved changes · Revert · Save". Edits you haven't saved stay
  while Alp is open, and the button says so: "Settings · 2 unsaved". After a save, Back fetches
  again, and every other Alp tab fetches too.
- **Refresh:** Alp fetches when the tab opens, when it shows data over 2 hours
  old, and from "Updated 3h ago · Refresh", which turns orange after 2 hours. It fetches the
  layout you're looking at first (or the table), and each widget updates as its search returns
  ("Refreshing…" until they all have); then, in the background, the boards, every other layout
  of every Dashboard view (All repos and each workspace) and the other tables, a few at a
  time. Widgets with the same search share one request, and a
  count asks GitHub for the number only. A widget that reads the next milestone (Team in
  flight) waits for it, so it is fetched once. Switching workspace draws at once from the cache. Adding
  a widget, or saving one widget's filter or settings, fetches only that widget; Done fetches
  nothing.
- **Today** lives in Basecamp's Today tab (the `alp-daypack` mod), its open count on the tab: the
  rows you Pin to Today here and the todos you type there ("Add a todo and press Enter"),
  carried over the next day. A key says what the Claude mark and the pin do ("set it in
  Settings" opens Alp's Settings while a prompt is missing; "Hide key" is remembered). Each row
  has its checkbox; a pin unpins, a todo has Edit (or a double-click) and Remove. "All repos ▾"
  narrows the list to one repository (or the todos without one), and "Group by repo" gives each
  repository its own heading, the todos without one under "Todos"; both are remembered. A todo
  typed while the list shows one repository belongs to it. A refresh here keeps each pin's
  board status and PR review decision up to date there.
- **Open on a view or workspace:** `props.tab` takes a view's id or its name (`dashboard` or
  `overview` for the Overview, `board`, `herds`, `"Bugs table"`; the old `today` opens the
  Overview, and `settings` opens Settings) and `props.workspace` (a workspace's name, `""` for
  All repos): `herdr-app do tab.new '{"mod":"alp","props":{"tab":"dashboard","workspace":"Team"}}'`.
  Each copy of Alp remembers the view it showed last.
- **Demo:** `props.demo` fills every tab with made-up data, for demos and screenshots: an
  org with three workspaces (a repository and a board, a repository only, a board only), every
  bug priority, a failing nightly, cards in every status, PRs in every review state, pins
  and a herd on Herds, and three more views: "Release week" (a Dashboard with its own layouts),
  "Bugs board" (Website's board filtered to bugs) and "Bugs table" (open bugs by priority).
  Changing a view there changes it for that copy only. It calls no GitHub and writes nothing: not the settings, the cache or the
  Today list, and Board moves only change what it shows. Its Settings button shows demo settings whose Save
  writes nothing:
  `herdr-app do tab.new '{"mod":"alp","props":{"tab":"dashboard","workspace":"Website","demo":true}}'`.
- **State:** `~/.local/state/alp/focus.json` holds the Today list and
  `~/.local/state/alp/cache.json` the last results: each widget search's, by search, and the
  boards, so Alp draws them at once when it opens.

### Settings

The settings tab edits `~/.config/alp/settings.json` (`alpmeister.json` before the mod was renamed
`alp`: the first `./sync.sh install` after that renames it, and moves the mod's other files too).
Its choices come from GitHub through the `gh` CLI (your repositories, your account's and organizations' project boards, a board's
statuses and fields, a repository's workflows) and from your disk (local clones). Only the Board
writes to GitHub: a card's status, its place in the column, its iteration and its milestone; the
rest of Alp only reads. Nothing is saved until Save, in the bar at the bottom, which keeps the
previous file as `settings.json.bak`; Revert drops the unsaved changes.

A side list picks the page: **You** (GitHub, Agents, Files), then a page per workspace and
"+ Add workspace", then **Alp** › Views and [Updates](#updates). GitHub and Agents have tabs
across their top, drawn like the view bar; each page remembers its tab on this computer.
GitHub › Filters saves each change at once, as the view bar does; the other pages wait for Save.

| Page | What you set |
|---|---|
| GitHub › Repositories | the repos in scope: all your repositories (new ones join on their own; archived ones optional), or only the ones you pick |
| GitHub › Local folders | each repository's clone, where its Claude buttons open; clones found under `~/projects`, `~/code` and the like are offered |
| GitHub › Filters | the saved filters: Alp's, then yours, each with what it returns (PRs, Issues or Board), its name, how many widgets use it, Edit (the filter's editor, in the page) and ⋯ (Rename, which adds " 2" to a name another filter has; Duplicate; Remove: one in use asks for a replacement first, one nobody uses goes at once with Undo). Find a filter, + New filter, and Restore default filters, which brings back Alp's you removed and resets the ones you edited |
| Agents › Claude | what the Claude buttons type into the new Claude tab. `{repo}` and `{number}` are filled in; a `/command` works too |
| Files | the Files editor's auto save and its delay |
| Views | Alp's views in their order, each with its layout's icon, and Restore default views: it adds back any of Overview, Board and Herds you deleted (with its default settings, at its old place) and leaves your other views alone. It is off while all three are there, and saves with the Save bar. Adding, renaming, reordering and deleting views happens in the header |
| Workspace: *name* | its name, repository and the repository's local folder, project board with the board's Status and Iteration fields and its statuses (in board order: the Board's columns and the widgets' status groups follow them; "Use the board's statuses" when the board changed), and the Priority field (the issue field Open bugs counts by and tables sort by) |

What a widget lists is in its own settings (Edit on the Overview, then its gear): its filter,
and for Team in flight, Your issues and Milestone which statuses and labels it keeps. A Board
view's filter is the view's. See `mods/alp/settings.example.json` for every key. A file in the
earlier one-repo shape (top-level `repo` and `project`) still works: it reads as one workspace,
and the first load writes it in the new shape.

## Runs

Basecamp's **Run** tab lists what the focused workspace can run: the runs in Alp's config. The
workspace is the focused terminal's git checkout, or the repo the space's terminals are in.

- **Run:** the play button starts the run. What it `dependsOn` starts first, and a group starts
  each of its runs. A `${input:...}` asks first, with the last answer filled in.
- **Watch:** the bottom panel opens with the run's live output. Its bar shows the run's state,
  stop (Ctrl-C, then terminate on a second press) and restart. The Runs list beside it holds
  every run: running, exited 0 or failed. The output stays after the command ends.
- **Show or hide:** Output in the Run tab, beside the workspace's name, or the terminal button at
  the right end of the status bar, after the commands hint.
- **Add, edit, delete:** **+** adds a run; right-click a run to edit it, delete it from the file
  it's in, or hide it for yourself.
- **Not runnable here:** runs that use `${file}` and other editor-only variables fold away under
  "can't run here", with the reason on each.

### Where runs live

Three files, deep-merged. Later ones win:

| File | Whose | |
|---|---|---|
| `~/.config/alp/alp.json` | yours, in every repo | |
| `.herdr/alp.json` | the repo's | commit it to share the runs with everyone who clones the repo |
| `.herdr/alp.local.json` | yours, in this repo only | Git ignores it (Alp adds it to `.git/info/exclude`); every worktree of the repo shares the main checkout's |

Objects merge key by key, anything else is replaced, and `null` removes a key. Runs are keyed by
name, so your local file can change one field of the team's run, or hide it with `null`. A run from
`.herdr/alp.local.json` is marked *just me* in the list, and one from your own Alp config
(`~/.config/alp/alp.json`) *me everywhere*.

```jsonc
// .herdr/alp.json
{
  "$schema": "https://raw.githubusercontent.com/ido-galili/herdr-alp/main/schema/alp.schema.json",
  "runs": {
    "Dev server": { "section": "Launch", "command": "npm run dev", "cwd": "web", "background": true },
    "API": { "section": "Launch", "command": ["node", "server/index.js"], "envFile": "server/.env", "dependsOn": ["Build"] },
    "Build": { "section": "Tasks", "command": "npm run build", "macos": { "command": "npm run build:mac" } },
    "Migrate": { "section": "Tasks", "command": "npm run migrate -- ${input:target}" },
    "Full stack": { "section": "Launch", "runs": ["API", "Dev server"] }
  },
  "inputs": {
    "target": { "type": "pickString", "options": ["latest", "previous"], "default": "latest" }
  }
}
```

```jsonc
// .herdr/alp.local.json: my own port, and no Migrate for me
{ "runs": { "Dev server": { "env": { "PORT": "5180" } }, "Migrate": null } }
```

- `command`: a string runs in the shell, a list runs the program directly.
- `cwd` and `envFile` are relative to the repo root. `env` adds variables.
- `dependsOn` (with `order`: `parallel` by default, or `sequence`) starts first. One that isn't
  `background` must exit 0 before the run starts.
- `runs` makes a group. `section` is the heading it's listed under (`Runs` by default).
- `macos`, `linux` and `windows` hold fields used on that platform instead.
- Variables are VS Code's: `${workspaceFolder}`, `${env:NAME}`, `${userHome}`, `${input:id}`.
  `inputs` are `promptString` or `pickString`.

The schema in `schema/alp.schema.json` gives completion in VS Code. Import and Save edit only the
keys they change, so comments and formatting stay.

### Import from VS Code

When the repo has `.vscode/launch.json` or `tasks.json`, the Run tab offers **Import from VS
Code…**. It lists every launch config, compound and task with a checkbox. Ticking one ticks what
it depends on. Ones that can't run outside VS Code (debugger attach, browser launches, extension
tasks, `${file}`) are greyed with the reason, and names already in the config stay unticked unless
you tick them to replace. The picked runs go into This repo (`.herdr/alp.json`) or Just me here
(`.herdr/alp.local.json`), with the inputs they use. After that the Run tab reads only Alp's
files.

Saved commands from the earlier `~/.config/alp/commands.json` move into Alp's config the first
time the Run tab loads (ones kept for one workspace go to that repo's local file), and the old
file is kept as `commands.json.bak`.

### For agents

Each run is a herdr-core terminal with a name and labels, so an agent can read a running server
instead of starting another:

```sh
hc ls --label alp.workspace="$(git rev-parse --show-toplevel)" --json
hc read <name> --lines 200
```

The labels are `alp.run` (the entry's name), `alp.run.kind` (launch, task or saved),
`alp.workspace` (the repo root) and, once the command ends, `alp.run.exit`. The `alp` plugin's
`alp-runs` skill tells Claude this.

## Status files

The plugin and the mods talk through files in `~/.local/state/herdr-agents/`. They are written per agent, so other agents can report later without changing the mods:

- `<herdr terminal>.json`: `{ "agent": "claude", "model", "effort", "context_pct", "ts" }`. Empty when the agent has exited. The pane header shows the chips only when `agent` matches the program running in the pane.
- `limits.json`: `{ "<agent>": { "five_hour": { "used_percentage", "resets_at" }, "seven_day": {…}, "ts" } }`. Each agent replaces only its own key. `alp-usage-limits` takes `props: { "agent": "…" }` (default `claude`).

To add another agent: make it write these files, then add its program key to `REPORTING` in `mods/alp-pane-agent/main.js`.

## Updates

Alp's Settings › Updates shows the installed version of herdr-alp and of the alp plugin.
**Check for updates** reads the [releases](https://github.com/ido-galili/herdr-alp/releases) on
GitHub; nothing checks on its own. When one is newer, **Notes** shows what changed, and an
agent does the update, the way Herdr's own guide has agents add other people's mods:

- **Update with Claude** opens a Claude tab with the steps. **Copy prompt** puts the same steps
  on the clipboard, for any agent.
- The agent tells you what changes (Breaking first), lists files you edited in Herdr's home since
  the last install and asks before overwriting them, downloads the release into a temporary
  folder, runs its `sync.sh install` (which records the version), and runs `herdr-app check` on
  every mod. Your clone is never touched. An install from a clone with `./sync.sh install` shows
  as a dev build, and the release replaces it.
- When the plugin comes from the marketplace and is behind, the same steps run
  `claude plugin marketplace update herdr-alp` and `claude plugin update alp@herdr-alp`; restart
  running Claude sessions to load it. A plugin loaded from a folder (`CLAUDE_CODE_PLUGIN_DIRS`)
  runs that folder, so it has nothing to update.

herdr-alp and the plugin share one version.

## Working on it

Herdr hot-reloads its home, so the quickest loop is to edit there and pull back:

```sh
./sync.sh pull      # ~/.config/herdr-app -> repo
./sync.sh install   # repo -> ~/.config/herdr-app
herdr-app check ~/.config/herdr-app/mods/alp-pane-agent
```

`npm install` sets up the dev tools and a pre-commit hook that runs oxlint and oxfmt on the
files you commit (`npm run lint`, `npm run format` for the whole repo).

Alp draws with one of each control from `mods/alp/ui.js`: `Button`, `Chip` (20px), `Segmented`,
`Pill`, `Dropdown` with its `Menu`, `Row` and `Card`, and its tokens: the type scale (18, 14, 13,
12.5, 12 and 11.5px, nothing smaller for words), the controls' heights, the carets (▾ opens a
menu, ▸ and ▾ fold, ↑ and ↓ sort) and a contrast lift that keeps chip words at 4.5:1. Chip words
are in sentence case. The other mods can't import it, so they copy its numbers. An icon is one
SVG file on the 24 grid at stroke 1.5, and a mod that needs another's points at it rather than
copying it. RECIPE.md has the details under **The look**.

### Pull requests and releases

PRs are squash-merged, and the title becomes the commit, so it follows
[Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) and is written for the
person using Alp: it becomes a line in the changelog word for word.

```
type(scope): what changed, for the person using Alp
type(scope)!: a breaking change
```

- **Types:** a change to shipped code (`mods/`, `layouts/`, `themes/`, `plugins/`, `sync.sh`,
  `setup.sh`) is `feat` (Added), `fix` (Fixed), `perf` (Faster) or `refactor` (Changed). `docs`,
  `test`, `ci` and `chore` stay out of the changelog. `release` is the release PR's own.
- **Scopes:** a mod folder (`alp`, `alp-runs`, …), a part people know by name (`overview`,
  `board`, `herds`, `today`, `settings`, `updates`, `files`, `runs`, `tabs`, `sidebar`,
  `filters`, `pane-header`, `demo`, `alp`), or `plugin`, `layout`, `theme`, `setup`, `deps`.
  Several are comma-separated; none is fine too.
- **The text after the colon starts with a lowercase letter**, even before a name: "pin Alp
  before the tabs", not "Alp pinned before the tabs".

A PR check ([action-semantic-pull-request](https://github.com/amannn/action-semantic-pull-request),
as Vite uses) checks the title, and again when you edit it.

The PR checks (title, lint and format) must pass before a PR can merge.

**Releases**, the way Vite does them: when you want one, open **Actions › Prepare release › Run
workflow** (or `gh workflow run prepare-release.yml -f release=auto`). It opens a
`release: vX.Y.Z` PR that writes `CHANGELOG.md` and the plugin's version with git-cliff, from the
titles merged since the last release. `auto` picks the version (below 1.0, a feat or breaking
change bumps the minor, anything else the patch); `patch`, `minor` or `major` set it. Running it
again while that PR is open updates it. GitHub holds that PR's checks until you click **Approve
workflows to run** on it. Merging it tags the merge and creates the GitHub Release
from its `CHANGELOG.md` section, which is what Settings › Updates offers.

## Planned

- A browser tab.
- **senn**, the Alp's herdsman: a mod that steers the agents.

## License

[MIT](LICENSE)
