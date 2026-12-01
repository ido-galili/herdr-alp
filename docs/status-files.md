# Status files

Part of [herdr-alp](../README.md): see also [the Alp tab](alp.md), [Settings](settings.md), [Runs](runs.md), [Updates](updates.md) and [Status files](status-files.md).

The [`alp` Claude Code plugin](../plugins/alp/) and the mods talk through files in `~/.local/state/herdr-agents/`. They are written per agent, so other agents can report later without changing the mods:

- `<herdr terminal>.json`: `{ "agent": "claude", "model", "effort", "context_pct", "ts" }`. Empty when the agent has exited. The pane header shows the chips only when `agent` matches the program running in the pane.
- `limits.json`: `{ "<agent>": { "five_hour": { "used_percentage", "resets_at" }, "seven_day": {…}, "ts" } }`. Each agent replaces only its own key. `alp-usage-limits` takes `props: { "agent": "…" }` (default `claude`).

To add another agent: make it write these files, then add its program key to `REPORTING` in [`mods/alp-pane-agent/main.js`](../mods/alp-pane-agent/main.js).
