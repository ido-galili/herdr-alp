# Updates

Part of [herdr-alp](../README.md): see also [the Alp tab](alp.md), [Settings](settings.md), [Runs](runs.md), [Updates](updates.md) and [Status files](status-files.md).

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
