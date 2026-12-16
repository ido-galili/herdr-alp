<p align="center"><img src="icon.png" width="120" alt="Alp: a llama in circuit goggles"></p>

<h1 align="center">herdr-alp</h1>

<p align="center">
  A <a href="https://herdr.dev">Herdr</a> layout for the one in charge of a herd of coding agents,<br>
  plus the Claude Code plugin that feeds it.
</p>

An _Alp_ is the high summer pasture of the Swiss Alps, where the herd roams unfenced and the
herdsman is up there with it. This layout is that for coding agents: every agent and its state at
a glance, and **Alp**, a tab with your team's GitHub, your sessions and your day.

![The Alp layout: the sidebar with usage limits, spaces and agents; Alp's Overview of a workspace with bugs, the milestone, PRs waiting for review and the team's issues in flight; and Basecamp's Today list on the right](preview.png)

## Features

- **Alp**, one click from the sidebar: views you add, rename and reorder, each a Dashboard, a
  Board, a Table or Herds. [More](docs/alp.md)
- **Overview:** a dashboard of widgets for all your repos or one workspace (PR and issue lists,
  counts, charts, CI, milestone, team in flight), which you can move, resize and add to.
- **Board and Table:** a GitHub project board you can drag cards on, and plain tables of any
  search, both filterable and saved as views.
- **Herds:** your Claude Code sessions and their agents, and who leads whom, on a map.
- **Today:** the issues and PRs you pin, plus your own todos, carried over to the next day.
- **Runs:** your repo's dev servers and tasks from `.herdr/alp.json`, with their output in a
  bottom panel, and an import from VS Code. [More](docs/runs.md)
- **Herdr's own window:** Alp is Herdr's `main` layout with Alp added, so Herdr's sidebar, tab
  bar, sheet and Look options come with every Herdr release.
- **Sidebar:** your session and weekly usage limits, over Herdr's spaces and agents.
- **Pane headers:** Herdr's, plus each agent's model, effort and context fill, and a globe that
  opens [terminal-browser](https://github.com/zenbu-labs/terminal-browser) beside the pane (Browser
  is in Herdr's + menu too). Settings › Look can keep the buttons shown.
- **Basecamp:** Herdr's side panel with Files (with an editor), Changes, Today and Run.
- **Claude buttons:** review a PR or start an issue in a new Claude Code tab, in the repo's clone.
- **Settings and Updates** in Alp, with a Dracula theme of its own and a demo with made-up data.

![A Claude Code pane with its header (Needs you, the worktree and branch, Opus 5.5 · high, 38% context), agents by priority in the sidebar, Basecamp's Run tab, and a failed build's output in the bottom panel](docs/screenshots/terminals.png)

<p>
  <img src="docs/screenshots/board.png" width="49%" alt="A project board: Todo, In Progress, In Review, QA and Done columns of issue and PR cards, under a current iteration filter">
  <img src="docs/screenshots/herds.png" width="49%" alt="Herds on the Map: lead sessions with lines to the sessions they messaged, their agents and forks underneath">
</p>

> [!NOTE]
> **Claude Code only, for now.** The usage limits and the pane headers' model, effort and context
> come from the `alp` Claude Code plugin. Other agents and shells get the rest of the pane header.

## Install

```sh
git clone https://github.com/ido-galili/herdr-alp && cd herdr-alp
./setup.sh
```

It checks `gh`, copies the layout and mods into Herdr, installs the Claude Code plugin and switches
Herdr to the alp layout. Or ask your agent to add `herdr.dev/layouts/ido-galili/herdr-alp`.

By hand:

1. **The layout and mods:** `./sync.sh install`, then `herdr-app do layout.switch '{"name":"alp"}'`
   (`ctrl-shift-l` switches back).
2. **The Claude Code plugin**, which feeds the usage limits and pane headers: in Claude Code,
   `/plugin marketplace add ido-galili/herdr-alp`, then `/plugin install alp@herdr-alp`.

Then click **Alp** in the sidebar, and its **Settings** to pick your repositories. Updates come
from Alp's **Settings › Updates**. More in [Install](docs/install.md).

## Docs

- [Install](docs/install.md): setup, the plugin, opening Alp from the command line, the demo
- [The Alp tab](docs/alp.md): views, every widget, editing a layout, filters, Board, Herds, Table
- [The window](docs/window.md): the sidebar, pane headers, tab bar and Basecamp
- [Settings](docs/settings.md), [Runs](docs/runs.md), [Updates](docs/updates.md) and
  [Status files](docs/status-files.md)
- [Contributing](docs/contributing.md): working on it, PR titles and releases

## License

[MIT](LICENSE)
