# Install

Part of [herdr-alp](../README.md): see also [the Alp tab](alp.md), [Settings](settings.md),
[Runs](runs.md), [Updates](updates.md) and [Status files](status-files.md).

Alp needs Herdr 0.1.21 or newer: its layout is Herdr's own `main`, with Alp added. `sync.sh
install` stops on an older Herdr.

## Quick setup

```sh
git clone https://github.com/ido-galili/herdr-alp && cd herdr-alp
./setup.sh
```

It asks as it goes: it checks `gh` (installed, signed in, with the `read:project` scope project
boards need), copies the layout and mods into Herdr (`sync.sh install`), installs the `alp` Claude
Code plugin and switches Herdr to the alp layout. Alp opens on the Overview of all your
repositories, with a card that offers to add a workspace in its [Settings](settings.md).

Or ask your agent to add `herdr.dev/layouts/ido-galili/herdr-alp`: Herdr's `AGENTS.md` tells it how.

## 1. Herdr layout and mods

```sh
git clone https://github.com/ido-galili/herdr-alp && cd herdr-alp
./sync.sh install                                   # copies layout, theme and mods into ~/.config/herdr-app
herdr-app do layout.switch '{"name":"alp"}'
```

`ctrl-shift-l` switches back to your previous layout. Alp opens in its own Dracula theme (`alp`
in the theme picker, offered only on this layout); picking another theme there overrides it.

## 2. Claude Code plugin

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

Update it later from Alp's [Settings › Updates](updates.md), or with
`/plugin marketplace update herdr-alp`.

**While developing**, load it straight from this folder instead, in `~/.claude/settings.json`:

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "~/projects/herdr-alp/plugins/alp" } }
```

Restart running Claude sessions after installing or changing the plugin.

## 3. terminal-browser (optional)

The pane header's globe, the palette's "Alp: open a browser" commands and Browser in Herdr's + menu open
[terminal-browser](https://github.com/zenbu-labs/terminal-browser), a real browser that runs in a
terminal pane. For the + menu, Alp adds a `terminal-browser` entry to Herdr's
`~/.config/herdr-app/programs.json` once, keeping the rest of the file; take it out and it stays out. Alp doesn't bundle it. Without it, they show a notice with the command below, and
clicking the notice opens its page.

```sh
brew install --cask terminal-browser
```

## Using it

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
