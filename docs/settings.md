# Settings

Part of [herdr-alp](../README.md): see also [the Alp tab](alp.md), [Settings](settings.md), [Runs](runs.md), [Updates](updates.md) and [Status files](status-files.md).

The settings tab edits `~/.config/alp/settings.json` (`alpmeister.json` before the mod was renamed
`alp`: the first `./sync.sh install` after that renames it, and moves the mod's other files too).
Its choices come from GitHub through the `gh` CLI (your repositories, your account's and organizations' project boards, a board's
statuses and fields, a repository's workflows) and from your disk (local clones). Only the Board
writes to GitHub: a card's status, its place in the column, its iteration and its milestone; the
rest of Alp only reads. Nothing is saved until Save, in the bar at the bottom, which keeps the
previous file as `settings.json.bak`; Revert drops the unsaved changes.

A side list picks the page: **You** (GitHub, Agents, Files), then a page per workspace and
"+ Add workspace", then **Alp** › Views and [Updates](updates.md). GitHub and Agents have tabs
across their top, drawn like the view bar; each page remembers its tab on this computer.
GitHub › Filters saves each change at once, as the view bar does; the other pages wait for Save.

| Page                   | What you set                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub › Repositories  | the repos in scope: all your repositories (new ones join on their own; archived ones optional), or only the ones you pick                                                                                                                                                                                                                                                                                                                                         |
| GitHub › Local folders | each repository's clone, where its Claude buttons open; clones found under `~/projects`, `~/code` and the like are offered                                                                                                                                                                                                                                                                                                                                        |
| GitHub › Filters       | the saved filters: Alp's, then yours, each with what it returns (PRs, Issues or Board), its name, how many widgets use it, Edit (the filter's editor, in the page) and ⋯ (Rename, which adds " 2" to a name another filter has; Duplicate; Remove: one in use asks for a replacement first, one nobody uses goes at once with Undo). Find a filter, + New filter, and Restore default filters, which brings back Alp's you removed and resets the ones you edited |
| Agents › Claude        | what the Claude buttons type into the new Claude tab. `{repo}` and `{number}` are filled in; a `/command` works too                                                                                                                                                                                                                                                                                                                                               |
| Files                  | the Files editor's auto save and its delay                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Views                  | Alp's views in their order, each with its layout's icon, and Restore default views: it adds back any of Overview, Board and Herds you deleted (with its default settings, at its old place) and leaves your other views alone. It is off while all three are there, and saves with the Save bar. Adding, renaming, reordering and deleting views happens in the header                                                                                            |
| Workspace: _name_      | its name, repository and the repository's local folder, project board with the board's Status and Iteration fields and its statuses (in board order: the Board's columns and the widgets' status groups follow them; "Use the board's statuses" when the board changed), and the Priority field (the issue field Open bugs counts by and tables sort by)                                                                                                          |

What a widget lists is in its own settings (Edit on the Overview, then its gear): its filter,
and for Team in flight, Your issues and Milestone which statuses and labels it keeps. A Board
view's filter is the view's. See [`mods/alp/settings.example.json`](../mods/alp/settings.example.json) for every key. A file in the
earlier one-repo shape (top-level `repo` and `project`) still works: it reads as one workspace,
and the first load writes it in the new shape.
