# The window

Part of [herdr-alp](../README.md): see also [the Alp tab](alp.md), [Runs](runs.md) and
[Status files](status-files.md). [RECIPE.md](../RECIPE.md) has every size and colour.

![A Claude Code pane with its header, the sidebar's agents by priority, Basecamp's Run tab, and a failed build's output in the bottom panel](screenshots/terminals.png)

## Sidebar

<img src="screenshots/sidebar.png" width="300" align="right" alt="The sidebar, unfolded and folded to its rail: usage limits, the Alp entry, three spaces with their branches, and agents by priority with a sub-agent">

- **Usage limits** (`alp-usage-limits`): Session (5h) and Weekly (7d), each with a bar, the share
  used and the time to its reset; orange from 70%, red from 90%. The tooltip has the full text.
- **Alp** (`alp-entry`): the entry that shows Alp in place of the terminals, and goes back to the
  terminal you were in. Picking another space, tab or pane brings the terminals back too. After
  it, two icons open Basecamp on Today (the backpack) or Run (play), or close it from there.
- **Spaces** and **Agents**: Herdr's own (`sheet-side`), with its rail, space marks and helper folds.

<br clear="right">

## Pane header

![A pane header: Needs you, the worktree fix-cart-totals and branch fix/cart-totals, then Opus 5.5 · high and a 38% context bar](screenshots/pane-header.png)

`alp-pane-agent` is Herdr's own pane header (`sheet-pane`): the program's icon, the pane's name,
the folder and branch, the status, and split, zoom and close on hover. For an agent that reports to
the [status files](status-files.md), Claude Code with the `alp` plugin, it adds the model and
effort chip and the context bar.

On hover it also has a globe, before split right: it opens
[terminal-browser](https://github.com/zenbu-labs/terminal-browser), a real browser in a terminal
pane, to the right of the pane. Close the browser and its pane closes. Every browser pane shares
one browser, so sign-ins carry over. Alp doesn't bundle it: when it isn't installed, a notice gives
`brew install --cask terminal-browser`, and clicking the notice opens its page. The globe shows on
this computer's panes only, because the browser runs where its terminal runs.

**Pane buttons** in Settings › Look shows the buttons on hover (Herdr's way), always on the focused
pane, or always. With them always shown, a narrow pane's folder and branch get cut short sooner.

## Tab bar and frame

Herdr's own: the tab bar (`sheet-tabs`), the sheet and the pane frame, as in Herdr's `main` layout.
Settings › Look has their options (pane gaps, the sidebar button, space marks, helpers), Pane
buttons (above), and Alp
refresh: how old an Alp view's data may be before it fetches again as you open it.

## Keys and commands

The command palette has "Alp: show Alp or the terminals", "Alp: show or hide the runs' output",
"Alp: show or hide Basecamp's Today", "Alp: show or hide Basecamp's Run", "Alp: open a browser beside" (the focused pane, as the globe
does) and "Alp: open a browser in a new tab" (`alp-entry.browser`, `alp-entry.browser-tab`). To give one a key, add a section to
`~/.config/herdr-app/keys.json`:

```json
"layout:alp": { "ctrl-shift-j": "alp-entry.runs" }
```

Herdr gives a `keys.json` you never edited each release's new shortcuts; once you edit it, new
ones must be added by hand.

## Basecamp

Herdr's side panel on the sheet, with a tab strip (`alp-basecamp`) and two more tabs, Today and
Run. The tab bar's Files and Changes buttons open it, the Today and Run icons in the sidebar's Alp row
open it on those, and so do "Alp: show or hide Basecamp's Today" and "Alp: show or hide Basecamp's Run" in the palette. Each space brings back the tab it last showed. Files and Changes show once
Herdr's welcome turned them on:

- **Files** (`alp-files`): the folder's tree; a file opens in an editor pane beside the terminals.
  `ctrl-s` saves, auto save is in Settings, edits survive switching files, and a file another
  program changed asks before it's overwritten.
- **Changes:** Herdr's own Git changes.
- **Today** (`alp-daypack`): the issues and PRs you pinned in Alp and the todos you type, carried
  over the next day, grouped or filtered by repository. See [Today](alp.md#today).
- **Run** (`alp-runs`): see [Runs](runs.md).
