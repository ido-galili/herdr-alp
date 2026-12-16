# Runs

Part of [herdr-alp](../README.md): see also [the Alp tab](alp.md), [Settings](settings.md), [Runs](runs.md), [Updates](updates.md) and [Status files](status-files.md).

![Basecamp's Run tab with a running dev server, a passed test run and a failed build, beside the bottom panel showing the build's output and the Runs list](screenshots/runs.png)

Basecamp's **Run** tab lists what the focused workspace can run: the runs in Alp's config. The
workspace is the focused terminal's git checkout, or the repo the space's terminals are in.

- **Run:** the play button starts the run. What it `dependsOn` starts first, and a group starts
  each of its runs. A `${input:...}` asks first, with the last answer filled in.
- **Watch:** the bottom panel opens with the run's live output. Its bar shows the run's state,
  stop (Ctrl-C, then terminate on a second press) and restart. The Runs list beside it holds
  every run: running, exited 0 or failed. The output stays after the command ends.
- **Show or hide:** Output in the Run tab, beside the workspace's name, or "Alp: show or hide the
  runs' output" in the command palette, which you can give a key ([Keys and commands](window.md#keys-and-commands)).
- **Add, edit, delete:** **+** adds a run; right-click a run to edit it, delete it from the file
  it's in, or hide it for yourself.
- **Not runnable here:** runs that use `${file}` and other editor-only variables fold away under
  "can't run here", with the reason on each.

## Where runs live

Three files, deep-merged. Later ones win:

| File                     | Whose                    |                                                                                                            |
| ------------------------ | ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `~/.config/alp/alp.json` | yours, in every repo     |                                                                                                            |
| `.herdr/alp.json`        | the repo's               | commit it to share the runs with everyone who clones the repo                                              |
| `.herdr/alp.local.json`  | yours, in this repo only | Git ignores it (Alp adds it to `.git/info/exclude`); every worktree of the repo shares the main checkout's |

Objects merge key by key, anything else is replaced, and `null` removes a key. Runs are keyed by
name, so your local file can change one field of the team's run, or hide it with `null`. A run from
`.herdr/alp.local.json` is marked _just me_ in the list, and one from your own Alp config
(`~/.config/alp/alp.json`) _me everywhere_.

```jsonc
// .herdr/alp.json
{
  "$schema": "https://raw.githubusercontent.com/ido-galili/herdr-alp/main/schema/alp.schema.json",
  "runs": {
    "Dev server": { "section": "Launch", "command": "npm run dev", "cwd": "web", "background": true },
    "API": {
      "section": "Launch",
      "command": ["node", "server/index.js"],
      "envFile": "server/.env",
      "dependsOn": ["Build"],
    },
    "Build": { "section": "Tasks", "command": "npm run build", "macos": { "command": "npm run build:mac" } },
    "Migrate": { "section": "Tasks", "command": "npm run migrate -- ${input:target}" },
    "Full stack": { "section": "Launch", "runs": ["API", "Dev server"] },
  },
  "inputs": {
    "target": { "type": "pickString", "options": ["latest", "previous"], "default": "latest" },
  },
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

The schema in [`schema/alp.schema.json`](../schema/alp.schema.json) gives completion in VS Code. Import and Save edit only the
keys they change, so comments and formatting stay.

## Import from VS Code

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

## For agents

Each run is a herdr-core terminal with a name and labels, so an agent can read a running server
instead of starting another:

```sh
hc ls --label alp.workspace="$(git rev-parse --show-toplevel)" --json
hc read <name> --lines 200
```

The labels are `alp.run` (the entry's name), `alp.run.kind` (launch, task or saved),
`alp.workspace` (the repo root) and, once the command ends, `alp.run.exit`. The `alp` plugin's
[`alp-runs` skill](../plugins/alp/skills/alp-runs/SKILL.md) tells Claude this.
