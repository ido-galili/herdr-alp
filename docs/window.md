# The window

Part of [herdr-alp](../README.md): see also [the Alp tab](alp.md), [Runs](runs.md) and
[Status files](status-files.md). [RECIPE.md](../RECIPE.md) has every size and colour.

![A Claude Code pane with its header, the sidebar's agents by priority, Basecamp's Run tab, and a failed build's output in the bottom panel](screenshots/terminals.png)

## Sidebar

<img src="screenshots/sidebar.png" width="300" align="right" alt="The sidebar, unfolded and folded to its rail: usage limits, the Alp entry, three spaces with their branches, and agents by priority with a sub-agent">

- **Usage limits** (`alp-usage-limits`): Session (5h) and Weekly (7d), each with a bar, the share
  used and the time to its reset; orange from 70%, red from 90%. The tooltip has the full text.
- **Alp** (`alp-chrome`): the entry that shows Alp in place of the terminals, and goes back to the
  terminal you were in.
- **Spaces** (`alp-spaces`): Herdr's list, with each space's avatar, worktrees under their
  checkout, and the branch of the repo its first terminal is in, where it's unusual.
- **Agents** (`alp-agents`): grouped by space or by priority (Needs you, Working, Idle), each
  sub-agent under its parent; grouped by space, the idle agents fold into one row.
- Folded, the sidebar is a 60px rail: the usage as a small gauge, Alp's icon, and each space and
  agent as its avatar with its status.

<br clear="right">

## Pane header

![A pane header: Needs you, the worktree fix-cart-totals and branch fix/cart-totals, then Opus 5.5 · high and a 38% context bar](screenshots/pane-header.png)

`alp-pane-agent` frames every pane: the program's icon and status, then the folder (or the linked
worktree) and branch. For an agent that reports to the [status files](status-files.md), Claude
Code with the `alp` plugin, it adds the model and effort chip and the context bar. Split, zoom and
close show while the header is hovered or the pane is focused.

## Tab bar and status bar

- **Tabs** (`alp-tabs`): the space's tabs, each agent's status on its tab, shrinking evenly and then
  folding into "+N"; +, and the Basecamp button, with how many files changed.
- **Status bar** (`alp-status`): Herdr's, with a Runs button that shows or hides the bottom panel
  and counts the runs still running.

## Basecamp

One dock on the right, beside the terminals, shown from the tab bar's button and remembered per
space (`alp-basecamp`). Files and Changes show once Herdr's welcome turned them on:

- **Files** (`alp-files`): the folder's tree; a file opens in an editor pane beside the terminals.
  `ctrl-s` saves, auto save is in Settings, edits survive switching files, and a file another
  program changed asks before it's overwritten.
- **Changes:** Herdr's own Git changes.
- **Today** (`alp-daypack`): the issues and PRs you pinned in Alp and the todos you type, carried
  over the next day, grouped or filtered by repository. See [Today](alp.md#today).
- **Run** (`alp-runs`): see [Runs](runs.md).
