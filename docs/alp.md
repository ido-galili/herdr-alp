# The Alp tab

The `alp` mod in full: every view, widget and setting. Part of [herdr-alp](../README.md): see also [Settings](settings.md), [Runs](runs.md), [Updates](updates.md) and
[Status files](status-files.md).

## Opening Alp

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

## Views

Its tabs are **views**, as in a GitHub project: each is a name and a layout, and you can add,
rename, duplicate, reorder and delete them. Alp starts with three: Overview (a Dashboard),
Board and Herds. They sit after its name, each with its layout's icon (a grid for a Dashboard,
columns for a Board, a table for a Table, three linked dots for Herds), and a Settings button
at the right shows its settings in place of the view. It works before you set anything:
the Overview starts on all your repositories, with a card that offers to add a workspace
("Not now" hides it for good).

### Managing views

The open view is underlined, with a ⋯ after its name; the ⋯, or a right-click on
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
  GitHub search or workspace's board of its own (see [Table](#table) below).
- **Herds:** your sessions, on the Map or as Cards, in every space or the ones you pick.

In View settings the filter is a dropdown, as a widget's is: the saved filters the layout can
use, then **+ New filter…**, which edits a search in place and on Save keeps it as one of your
filters (**Save as filter**, with a name) or on the view alone (**Use only here**). **Edit
filter**, beside a saved one, opens the same filter editor as a widget's settings, over the
view: a change there is saved at once, for every widget and view on the filter.

A Board or a Table you changed and didn't save shows an orange dot on its view, with Save and
Discard beside its filter and in its menu; a Dashboard has none (edit mode's Done saves it).
Views are kept in `~/.config/alp/settings.json` under `views`, in order (each with an id, its
name, its layout and the layout's settings); a Dashboard view's layouts under `dashboards`, by
its id. Without `views` Alp shows its three starting views, so nothing changes until you
change one. **Settings › Views** lists them and has **Restore default views**, which adds back
any starting view you deleted, at its old place.

## Overview

![Alp's Overview of one workspace: open bugs, triage, customer issues and last night's run, the milestone's progress, PRs waiting for your review, and the team's issues in flight](screenshots/overview-workspace.png)

![The All repos Overview: red default branches, your failing PRs, a board's PRs in review and in-progress count, and PRs waiting for your review](screenshots/overview-all-repos.png)

Your GitHub as a whole, or one workspace, picked from the Workspace dropdown on
top (each row in its list says what that workspace covers). It is a dashboard: a grid of
widgets in columns. Each dashboard picks its own column count, 4, 6, 8, 10 or 12, under
**Columns** in its edit bar: more columns let a card be narrower. A dashboard that never
picked has 4, as every dashboard had before; a new one starts with 12. Changing the count
moves no card: each is drawn at the nearest whole columns, and only a card you move or resize
is stored anew. On a tab too narrow for its columns to be at least 70 px wide, the grid shows
fewer (the largest even count that fits, never under 2), each card at its share of the row in
reading order and never thinner than about 140 px, never saved apart. A widget lays itself out
by how wide it is on screen, not by its columns: a Count card lists its rows beside its number,
a list adds chips or spreads its groups side by side, a Milestone shortens its words, each at
the widths it did on the 4-column grid at 960 px. Layouts are stored in 120ths of the row
(`gridUnits: 120`, see below); a file from before has its layouts moved as it
loads (each card's place and width times 30), and is written once. All repos and each workspace have a layout of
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

### Editing a layout

**Edit**, on the workspace row, turns edit mode on for the layout you're looking at. An edit
bar takes the row's place ("Editing Overview · Herdr core"), with Columns (4 · 6 · 8 · 10 ·
12, saved with the layout on Done), Add widget, Tidy up, Reset to default, Cancel and Done.
Each widget shows its size badge (its width in the dashboard's columns and its rows, such as
"3/10×2"), a gear for its settings and
× to remove it; its content dims and stops reacting, so pressing anywhere on it drags it
(nothing moves until the pointer has gone 4 px). Drag a widget to move it: it stays where
you drop it, gaps and all, and a widget in its way moves down (and whatever that one then
meets). Drag its bottom-right corner to resize it within its limits, a column at a time (any
widget from 1 column wide; a number up to half the row and 1 to 6 tall, a list up to the whole
row and 2 to 6 tall). On a tab that shows fewer columns the width changes there too, and is
kept at the same share of the row (2 of 6 is 4 of 12). Or double-click the corner to fit its height to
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
grid takes the width the pane leaves, and shows fewer columns while that is too narrow for
the dashboard's, until you close the pane; on a tab under 960 px the pane lies over the grid's right
side instead. A widget's settings open in the same pane; opened from Add widget, they take its
place with a ← back to it. A new widget lands in the first free spot its size fits (a gap counts), with a purple
ring, and the tab scrolls to it. Any widget can be added twice,
except Today, once per layout. A widget that reads one workspace (Milestone, say) opens its
settings at Workspace on All repos, to pick it.

### A widget's settings

Its Name (the filter's until you rename it; clear it to go back),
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

### Saving

An edited layout is saved in `~/.config/alp/settings.json` under `dashboards`,
by view (`dashboard` is the Overview) and then by scope (`*` for All repos, else the
workspace's name). Only edited layouts are written; a missing one is the default, so a
widget Alp adds later shows up in it. Renaming a workspace in Settings moves its layout.
`props.demo` never writes it. A widget's `x` and `w` are in 120ths of the row and its `y` and
`h` in rows; `gridUnits: 120` at the file's top says so (a file without it has its layouts in
the old 4 columns, moved as it loads). The column count is the view's, `gridColumns` in
`views` (4, 6, 8, 10 or 12; none is 4).

### Your lists

Waiting for your review (with a Review button), Your open PRs, and Your
issues (with a Start button), each row with its pin ("Pin to Today", which adds it to
Basecamp's Today tab). A PR whose author asked for your review again after your last review
shows **Re-review**, on any PR list and in a Table's Title; its tooltip says when and what you
last did ("Re-requested 2h ago, after you requested changes"). Both buttons open a Claude Code tab running the prompt set in
Settings › Agents › Claude, in that repository's local clone; a dashed mark means the prompt
isn't set yet and opens that tab. The icons say what they do in their tooltips.

### All repos

The default layout: Red default branches beside Your failing PRs, then your
lists from every repository in scope: Waiting for your review, then Your open PRs beside
Your issues, then Repos, every repository in scope
with its open issues and PRs, the default branch's checks, and when it was last pushed. With
open work hides the rest, and stays as you left it.

### A workspace

A workspace is a repository, a project board, or both. Its default layout, top to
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

### Filters

What a list, count or statistics widget shows comes from a filter: one of Alp's
11 (Waiting for your review, Your open PRs, Your failing PRs, Waiting on CI, Open PRs in this
workspace, Your issues, To triage, Customer issues, Open bugs, Unassigned in the milestone,
Team in flight), one you saved, or a search kept on that widget alone. Editing a filter
changes every widget and Table view on it. They are kept in `~/.config/alp/settings.json`
under `filters`, only yours and Alp's you edited or removed; Settings › GitHub › Filters is
where you edit, rename, duplicate, remove and restore them. A file from before filters has each
widget's and Table view's own search moved in once: one equal to Alp's points at Alp's, any
other becomes a filter of yours named after its widget ("To triage · Herdr core").

Every list, count and statistics widget, and a Table, can read a board filter (a board's items,
in the board's own syntax) too: a PR list on one lists the board's PRs that match it (not its
issues or drafts), and a Count card counts the board's items and lists them by how long each
has been in its status.

### Searches from an earlier Alp

Each widget carries its own filter and Show options: a workspace is only its repository,
its board with the board's fields, and the issue field read as the priority. A file from an
earlier Alp kept those searches in the settings (`account.queries`, a workspace's `queries`,
`bugs`, `customer`, `nightly`, `inFlight`, `mineHidden`, `spotlight`, `boardView`): when Alp
loads it, it writes out each Overview layout those changed with them in its widgets, gives
saved widgets the statuses they fell back on (the Milestone's old list choices go), moves the Board's filter
into the Board views (a second workspace whose Board filter differed gets a Board view of its
own), moves `bugs.priorityField` to the workspace's `priorityField`, drops the old keys, and
writes the file once, keeping the old one as `settings.json.bak`. A Last night's run tile is
added from Add widget (Action process), with the workflow in its settings.

## Board

![A workspace's project board under a current iteration filter, a column per status](screenshots/board.png)

A workspace's board items, a column per status, with each card's assignee avatars.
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

## Herds

![Herds on the Map: lead sessions on top with lines to the sessions they messaged or made worktrees for, their agents and forks underneath](screenshots/herds.png)

Your Claude Code sessions and their agents, and how they are linked. A session that messaged others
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

## Table

![The Bugs table view: open bugs with repository, priority, assignees, labels and when each was updated](screenshots/table.png)

A plain table of a search's or a board's issues and PRs, like GitHub's table view
without its extras: no editing in cells, grouping, sums or dragging rows. The toolbar shows
the search and its count (on a saved filter, the filter's name first), Filter (the same dialog
as the widgets; on a saved filter, the filter's editor, whose Save changes every widget and
view on it), and Columns ▾, a checklist: tick to show, drag to reorder; Title is always first,
and Status and Iteration exist only for a board's rows (a board filter's too). Priority comes from the workspace's Priority field. Click a header to sort:
up, down, then back to the source's order. A row opens on GitHub, and shows Pin and Claude on
hover. The first 100 rows load ("Showing 100 of 240 · Open on GitHub"); on a narrow tab
columns drop from the right until Title has room. Filter, columns and sort are a preview with
the orange dot until Save writes them into the view.

## Settings

![Alp's Settings, on GitHub › Repositories](screenshots/settings.png)

Everything in [Settings](settings.md), as a form, shown in place of the
view, with "Back to Overview" (or the view you came from). It isn't a view. A side list picks the page, and the
save bar stays at the bottom: "2 unsaved changes · Revert · Save". Edits you haven't saved stay
while Alp is open, and the button says so: "Settings · 2 unsaved". After a save, Back fetches
again, and every other Alp tab fetches too.

## Refresh

Alp fetches one view at a time: the one you look at. A view fetches when it comes into view
(Alp opens or swaps in, you pick it, or you switch its workspace) and its data is older than
**Alp refresh** in Settings › Look (15 minutes; 5, 30, 60, or Only with Refresh), and when you
press "Updated 3h ago · Refresh" on its own row (beside a Dashboard's Edit, in a Board's, a
Table's or Herds' toolbar), which turns orange once the data is older than that. A view left
open doesn't fetch as it ages. Each widget updates as its search returns ("Refreshing…" until
they all have); a widget never fetched fetches as it first shows. Widgets with the same search
share one request, and a
count asks GitHub for the number only. A widget that reads the next milestone (Team in
flight) waits for it, so it is fetched once. Switching workspace draws at once from the cache. Adding
a widget, or saving one widget's filter or settings, fetches only that widget; Done fetches
nothing.

## Today

Today lives in Basecamp's Today tab (the `alp-daypack` mod), its open count on the tab: the
rows you Pin to Today here and the todos you type there ("Add a todo and press Enter"),
carried over the next day. A key says what the Claude mark and the pin do ("set it in
Settings" opens Alp's Settings while a prompt is missing; "Hide key" is remembered). Each row
has its checkbox; a pin unpins, a todo has Edit (or a double-click) and Remove. "All repos ▾"
narrows the list to one repository (or the todos without one), and "Group by repo" gives each
repository its own heading, the todos without one under "Todos"; both are remembered. A todo
typed while the list shows one repository belongs to it. A refresh here keeps each pin's
board status and PR review decision up to date there.

## Open on a view or workspace

`props.tab` takes a view's id or its name (`dashboard` or
`overview` for the Overview, `board`, `herds`, `"Bugs table"`; the old `today` opens the
Overview, and `settings` opens Settings) and `props.workspace` (a workspace's name, `""` for
All repos): `herdr-app do tab.new '{"mod":"alp","props":{"tab":"dashboard","workspace":"Team"}}'`.
Each copy of Alp remembers the view it showed last.

## Demo

`props.demo` fills every tab with made-up data, for demos and screenshots: an
org with three workspaces (a repository and a board, a repository only, a board only), every
bug priority, a failing nightly, cards in every status, PRs in every review state, pins
and a herd on Herds, and three more views: "Release week" (a Dashboard with its own layouts),
"Bugs board" (Website's board filtered to bugs) and "Bugs table" (open bugs by priority).
Changing a view there changes it for that copy only. It calls no GitHub and writes nothing: not the settings, the cache or the
Today list, and Board moves only change what it shows. Its Settings button shows demo settings whose Save
writes nothing:
`herdr-app do tab.new '{"mod":"alp","props":{"tab":"dashboard","workspace":"Website","demo":true}}'`.

## State

`~/.local/state/alp/focus.json` holds the Today list and
`~/.local/state/alp/cache.json` the last results: each widget search's, by search, and the
boards, so Alp draws them at once when it opens.
