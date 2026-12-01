# Contributing

Part of [herdr-alp](../README.md). The rules agents follow here are in [CLAUDE.md](../CLAUDE.md);
this page is the same for people, with the details.

## Working on it

Herdr hot-reloads its home, so the quickest loop is to edit there and pull back:

```sh
./sync.sh pull      # ~/.config/herdr-app -> repo
./sync.sh install   # repo -> ~/.config/herdr-app
herdr-app check ~/.config/herdr-app/mods/alp-pane-agent
```

`npm install` sets up the dev tools and a pre-commit hook that runs oxlint and oxfmt on the
files you commit (`npm run lint`, `npm run format` for the whole repo). Every mod is `alp` or
named `alp-<name>`, and is listed in `sync.sh`'s `mods`; renaming one adds `old:new` to
`renamed_mods` there, so install moves its Herdr data across.

## What's where

| Path                         | What it is                                                                                                                                                                                                      |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `layouts/alp.json`           | the Herdr layout                                                                                                                                                                                                |
| `themes/alp.json`            | its built-in theme: Dracula                                                                                                                                                                                     |
| `mods/alp/`                  | Alp: the views (Dashboard, Board, Table, Herds), their widgets and Settings                                                                                                                                     |
| `mods/alp-chrome/`           | sidebar brand row, the Alp entry between the usage limits and Spaces (Alp in place of the terminals, and back) and the footer: Herdr's `workspace-chrome`, with a 60px rail whose unfold button sits at the top |
| `mods/alp-usage-limits/`     | sidebar block: session (5h) and weekly (7d) usage, with time to reset                                                                                                                                           |
| `mods/alp-spaces/`           | sidebar spaces list: Herdr's `spaces`, with each space's avatar on the folded rail                                                                                                                              |
| `mods/alp-agents/`           | sidebar agents list: grouped or priority views, sub-agents under their parent, each Space shown by its avatar                                                                                                   |
| `mods/alp-tabs/`             | the tab bar: the space's tabs, +, and the Basecamp button; it goes away with the terminals while Alp shows                                                                                                      |
| `mods/alp-pane-agent/`       | pane header: icon, name, folder, model/effort/context chips, worktree, branch, status, split/zoom/close                                                                                                         |
| `mods/alp-basecamp/`         | Basecamp (Files, Changes, Today and Run): the one dock on the right, beside the terminals; its tab strip. Shown or hidden from its button at the end of the tab bar, and remembered per space                   |
| `mods/alp-files/`            | Files: Basecamp's file tree, and the editor a file opens in, as a pane beside the terminals (Herdr's `files`, cloned)                                                                                           |
| `mods/alp-daypack/`          | Today: Basecamp's tab with the Today list, grouped or filtered by repo                                                                                                                                          |
| `mods/alp-runs/`             | Runs: Basecamp's Run tab and the bottom panel with each run's output and the Runs list                                                                                                                          |
| `mods/alp-status/`           | the status bar: Herdr's, with a Runs button that shows or hides the bottom panel                                                                                                                                |
| `plugins/alp/`               | the Claude Code plugin that writes the [status files](status-files.md) the mods read, and its `alp-runs` skill                                                                                                  |
| `schema/alp.schema.json`     | the JSON schema for Alp's config files                                                                                                                                                                          |
| `test/`                      | the tests                                                                                                                                                                                                       |
| `RECIPE.md`                  | the brief to rebuild it from scratch (herdr.dev format)                                                                                                                                                         |
| `sync.sh`                    | copy the layout and mods into Herdr's home (and record what it installed, for Updates), or pull live edits back                                                                                                 |
| `setup.sh`                   | one-step install: checks `gh`, syncs, installs the plugin and switches to the alp layout                                                                                                                        |
| `CHANGELOG.md`, `cliff.toml` | every release's notes, made by git-cliff from merged PR titles                                                                                                                                                  |
| `.github/workflows/`         | checks on each PR; Prepare release (the release PR), and its GitHub Release on merge                                                                                                                            |
| `package.json`               | dev tools only (oxlint, oxfmt, git-cliff); nothing in it ships to Herdr                                                                                                                                         |

## The look

Alp draws with one of each control from `mods/alp/ui.js`: `Button`, `Chip` (20px), `Segmented`,
`Pill`, `Dropdown` with its `Menu`, `Row` and `Card`, and its tokens: the type scale (18, 14, 13,
12.5, 12 and 11.5px, nothing smaller for words), the controls' heights, the carets (▾ opens a
menu, ▸ and ▾ fold, ↑ and ↓ sort) and a contrast lift that keeps chip words at 4.5:1. Chip words
are in sentence case. The other mods can't import it, so they copy its numbers. An icon is one
SVG file on the 24 grid at stroke 1.5, and a mod that needs another's points at it rather than
copying it. [RECIPE.md](../RECIPE.md) has the details under **The look**.

## Pull request titles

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
- **A breaking change** has `!` before the colon. A `BREAKING CHANGE:` footer does nothing here,
  because the squash message is blank.

A PR check ([action-semantic-pull-request](https://github.com/amannn/action-semantic-pull-request),
as Vite uses) checks the title, and again when you edit it. The PR checks (title, lint and
format) must pass before a PR can merge.

## Releases

Releases are made the way Vite makes them: when you want one, open **Actions › Prepare release ›
Run workflow** (or `gh workflow run prepare-release.yml -f release=auto`). It opens a
`release: vX.Y.Z` PR that writes `CHANGELOG.md` and the plugin's version with git-cliff, from the
titles merged since the last release. `auto` picks the version (below 1.0, a feat or breaking
change bumps the minor, anything else the patch); `patch`, `minor` or `major` set it. Running it
again while that PR is open updates it. GitHub holds that PR's checks until you click **Approve
workflows to run** on it. Merging it tags the merge and creates the GitHub Release from its
`CHANGELOG.md` section, which is what Settings › Updates offers. Never open a `release:` PR by
hand, and don't edit `CHANGELOG.md` or the plugin's `version` yourself.
