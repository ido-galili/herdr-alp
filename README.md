<p align="center"><img src="icon.png" width="140" alt="Alp: a llama in circuit goggles"></p>

<h1 align="center">herdr-alp</h1>

<p align="center">
  A layout for the <a href="https://herdr.dev">Herdr</a> desktop app for the one in charge of a herd of coding agents,<br>
  plus the Claude Code plugin that feeds it.
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#install">Install</a> ·
  <a href="#usage">Usage</a> ·
  <a href="#updates">Updates</a> ·
  <a href="#contributing">Contributing</a>
</p>

An _Alp_ is the high summer pasture of the Swiss Alps: the herd roams the open slopes, unfenced,
and the herdsman is up there with it, in charge. This layout is that for coding agents: your
usage limits, spaces and agents in the sidebar, a header on every pane with the agent's model,
effort, context, worktree and branch, and **Alp**, a tab with your team's GitHub, your sessions
and your day. It comes in [Dracula](https://draculatheme.com) colors.

![Alp's Overview of one workspace: open bugs, triage, customer issues and last night's run on top, then the milestone's progress, PRs waiting for your review, and the team's issues in flight by status](docs/screenshots/overview-workspace.png)

> [!NOTE]
> **Claude Code only, for now.** The usage limits and the model, effort and context chips come
> from the `alp` Claude Code plugin. Other agents and shells still get the pane header (name,
> folder, worktree, status) but no chips. The [status files](docs/status-files.md) are
> agent-neutral, so other agents can be added later.

## Features

### Alp, the team lead's tab

- **One click from the sidebar.** The Alp entry, between the usage limits and Spaces, shows Alp
  in place of the terminals; click it again, or **Back to terminal**, to return to the terminal
  you were in. It also opens as a tab of its own.
- **Views, as in a GitHub project:** add, rename, duplicate, reorder and delete them, each a
  **Dashboard**, a **Board**, a **Table** or **Herds**. Alp starts with Overview, Board and Herds.
- **Works before you set anything:** the Overview starts on all your repositories, and offers to
  add a workspace (a repository, a project board, or both).
- **Pin to Today** on issues and PRs, and **Claude buttons** on your lists and tables: Review a
  PR or Start an issue opens a Claude Code tab in the repository's local clone, with your prompt.
- **A demo** with made-up data, for trying it out and for screenshots: it calls no GitHub and
  writes nothing.

### Overview: a dashboard of widgets

![The All repos Overview: red default branches, your failing PRs, a board's PRs in review, a count of the board's in-progress items, and PRs waiting for your review with their review and check states](docs/screenshots/overview-all-repos.png)

- **All repos or one workspace**, each with a layout of its own: Red default branches, Your
  failing PRs, Waiting for your review, Your open PRs, Your issues and Repos across everything;
  bugs by priority, triage, customer issues, Milestone and Team in flight for a workspace.
- **Eight widget types:** PR list, Issue list, Count card, Statistics card (a bar per value or one
  stacked bar), Action process (a workflow's checks and its last runs), Milestone (progress, by
  status, by type), Today and Repository list.
- **Edit mode:** drag to move and resize on a 4-column grid, add from a side pane with a sketch of
  each type, tidy up, undo, and use the keyboard.
- **Filters you name and share:** Alp's 11 and yours, a GitHub search or a board filter, edited in
  one place for every widget and view on them. **Re-review** marks a PR whose author asked for
  your review again.
- **Fast:** the layout you look at loads first, widgets with the same search share one request,
  and everything is cached, so Alp draws at once when it opens.

### Board, Table and Herds

![A workspace's project board: Todo, In Progress, In Review, QA and Done columns of issue and PR cards with type, milestone and assignee chips, under a "current iteration" filter and a row of assignee avatars](docs/screenshots/board.png)

- **Board:** a project board, a column per status. Filter by type, columns and people, in the
  board's own syntax (`type:Bug iteration:@current`). Drag a card to change its status, or use
  its menu for iteration and milestone; Undo is one click away.
- **Table:** a plain table of a search's or a board's issues and PRs. Pick and reorder columns,
  sort by any of them, and save it as a view.

![The Bugs table view: open bugs with repository, priority, assignees, labels and when each was updated, sorted by priority](docs/screenshots/table.png)

- **Herds:** your Claude Code sessions and their agents, and how they are linked. A session that
  messaged others or made their worktrees leads a herd; the agents it started hang under it, with
  what each is for and how long it has run. On a Map or as Cards; a click opens a session's tab.

![Herds on the Map: lead sessions on top with lines to the sessions they messaged or made worktrees for, their agents and forks underneath, and sessions on their own along the bottom, each with its space, branch and status](docs/screenshots/herds.png)

### Basecamp: Files, Changes, Today and Run

One dock on the right, beside the terminals, shown from the tab bar and remembered per space.

- **Files:** the folder's tree, and an editor pane beside the terminals: `ctrl-s` saves, auto save
  is optional, edits survive switching files, and a file another program changed asks first.
- **Changes:** Herdr's Git changes, with the count of changed files on the tab bar's button.
- **Today:** the issues and PRs you pinned in Alp and the todos you type, carried over the next
  day, grouped or filtered by repository.
- **Run:** the repo's dev servers and tasks from `.herdr/alp.json` and your own, with
  dependencies, inputs and per-platform commands; output in a bottom panel; import from VS Code's
  `launch.json` and `tasks.json`. Agents can read a running server instead of starting another.

### The window

- **Sidebar:** session (5h) and weekly (7d) usage limits with time to reset; Spaces with
  avatars and worktrees under their checkout; Agents grouped by space or by priority, sub-agents
  under their parent. It folds to a 60px rail.
- **Pane header:** the program, folder or worktree, branch and status, then the model, effort and
  context chips; split, zoom and close while it's hovered or focused.
- **Tab bar and status bar:** tabs that shrink then fold into "+N", with each agent's status; the
  Basecamp button; a Runs button that counts what's running.
- **Theme:** Dracula, as the layout's own theme. Another theme from the picker restyles it all.

### Settings and the Claude Code plugin

![Alp's Settings: GitHub, Agents and Files under You, a page per workspace, then Views and Updates, here on the repositories in scope](docs/screenshots/settings.png)

- **Settings,** as a form: repositories in scope, local clones, filters, the Claude prompt,
  auto save, each workspace's repository, board, statuses and priority field, and your views.
  Only the Board writes to GitHub; the rest of Alp only reads.
- **Updates,** from Settings: check the GitHub releases, read the notes, and let an agent do
  the update.
- **The `alp` plugin** for Claude Code feeds the usage limits and the pane chips, and its
  `alp-runs` skill points Claude at the runs you started.

## Install

### Quick setup

```sh
git clone https://github.com/ido-galili/herdr-alp && cd herdr-alp
./setup.sh
```

It checks `gh` (signed in, with the `read:project` scope project boards need), copies the layout
and mods into Herdr, installs the Claude Code plugin and switches Herdr to the alp layout. Alp
opens on the Overview of all your repositories. Or ask your agent to add
`herdr.dev/layouts/ido-galili/herdr-alp`: Herdr's `AGENTS.md` tells it how.

To do it by hand instead:

### 1. Herdr layout and mods

```sh
git clone https://github.com/ido-galili/herdr-alp && cd herdr-alp
./sync.sh install                                   # copies layout, theme and mods into ~/.config/herdr-app
herdr-app do layout.switch '{"name":"alp"}'
```

`ctrl-shift-l` switches back to your previous layout. Alp opens in its own Dracula theme (`alp`
in the theme picker, offered only on this layout); picking another theme there overrides it.

### 2. Claude Code plugin

Without it the layout works, but the usage limits show `–` and the pane headers show no chips.
This repository is also a Claude Code plugin marketplace, so in a Claude Code session:

```
/plugin marketplace add ido-galili/herdr-alp
/plugin install alp@herdr-alp
```

Pick a scope when asked (user scope loads it in every session). Or from a shell:

```sh
claude plugin marketplace add ido-galili/herdr-alp
claude plugin install alp@herdr-alp
```

Update it later from Alp's [Settings › Updates](#updates), or with
`/plugin marketplace update herdr-alp`.

**While developing**, load it straight from this folder instead, in `~/.claude/settings.json`:

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "~/projects/herdr-alp/plugins/alp" } }
```

Restart running Claude sessions after installing or changing the plugin.

## Usage

Click **Alp** in the sidebar, then its **Settings** button to pick repositories, add a workspace
and set the prompt the Claude buttons type. Alp can also open as a tab, on any view or workspace,
or with the demo's made-up data:

```sh
herdr-app do tab.new '{"mod":"alp","name":"Alp"}'
herdr-app do tab.new '{"mod":"alp","props":{"tab":"herds"}}'
herdr-app do tab.new '{"mod":"alp","props":{"tab":"dashboard","workspace":"Website","demo":true}}'
```

Alp keeps its settings in `~/.config/alp/settings.json` and its cache and Today list in
`~/.local/state/alp/`. Runs live in `.herdr/alp.json` (the repo's, to commit),
`.herdr/alp.local.json` (yours, in this repo) and `~/.config/alp/alp.json` (yours, everywhere).

The details are in `docs/`:

| Page                                 | What's in it                                                                                          |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| [The Alp tab](docs/alp.md)           | views, the Overview and every widget, editing a layout, filters, Board, Herds, Table, Today, the demo |
| [Settings](docs/settings.md)         | every Settings page and what it sets                                                                  |
| [Runs](docs/runs.md)                 | the Run tab, the runs file format, importing from VS Code, runs for agents                            |
| [Updates](docs/updates.md)           | how Settings › Updates checks and installs a release                                                  |
| [Status files](docs/status-files.md) | what the plugin writes for the mods, and adding another agent                                         |

## Updates

Alp's **Settings › Updates** shows the installed version and checks the
[releases](https://github.com/ido-galili/herdr-alp/releases) when you ask. When one is newer,
**Update with Claude** (or **Copy prompt**, for any agent) has an agent install it: it says what
changes, asks before overwriting files you edited, and updates the plugin too. herdr-alp and the
plugin share one version. See [Updates](docs/updates.md).

## Contributing

```sh
npm install         # dev tools and the pre-commit hook (oxlint, oxfmt)
./sync.sh install   # repo -> ~/.config/herdr-app (Herdr hot-reloads)
./sync.sh pull      # ~/.config/herdr-app -> repo, after editing in place
herdr-app check mods/alp
```

PR titles follow `type(scope): what changed, for the person using Alp`, since each becomes a
changelog line; releases come from **Actions › Prepare release**. See
[Contributing](docs/contributing.md) for the repository's layout, the look, PR titles and
releases, and [CLAUDE.md](CLAUDE.md) for the short version. [RECIPE.md](RECIPE.md) is the
brief to rebuild the whole layout from scratch.

### Planned

- A browser tab.
- **senn**, the Alp's herdsman: a mod that steers the agents.

## License

[MIT](LICENSE)
