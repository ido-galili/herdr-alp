#!/usr/bin/env bash
# Copy this repo's layout, theme and mods into Herdr's home, or pull live edits back.
#   ./sync.sh install   repo -> ~/.config/herdr-app (Herdr hot-reloads)
#   ./sync.sh pull      ~/.config/herdr-app -> repo (after editing in place)
#
# install also records what it installed, for Alp's Settings > Updates:
#   ~/.config/alp/installed.json     the version, and where it came from (a clone or a release)
#   ~/.config/alp/installed.sha256   a hash of every file it copied, to spot edits made in place
set -euo pipefail
repo="$(cd "$(dirname "$0")" && pwd)"
home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
alp="$HOME/.config/alp"
state="$HOME/.local/state/alp"
mods=(alp-usage-limits alp-entry alp-pane-agent alp-files alp alp-daypack alp-basecamp alp-runs)
# Mods an earlier version installed and this one doesn't: install removes them. The layout uses
# Herdr's own sidebar (sheet-side), tab bar (sheet-tabs) and pane frame in their place.
retired=(alp-chrome alp-spaces alp-agents alp-tabs alp-status)
# The oldest Herdr whose layout and shipped mods the alp layout is built on (its `cloned_from`).
herdr_min=0.1.21
# Mods renamed since an earlier version, as old:new. install removes the old one and moves its
# Herdr data (localStorage, avatars) to the new name, so nothing it remembered is lost.
renamed_mods=(alpmeister:alp usage-limits:alp-usage-limits pane-agent:alp-pane-agent daypack:alp-daypack basecamp:alp-basecamp)
layouts=(alp)
themes=(alp)
case "${1:-}" in
  install) src="$repo" dst="$home" ;;
  pull)    src="$home" dst="$repo" ;;
  *) echo "usage: $0 install|pull" >&2; exit 2 ;;
esac

# Files from before a rename move to their new names once: while the old one is there and the new
# one isn't. Herdr's data folders move before the new mods load and make their own. The
# `alpmeister` mod's own files were named for it too.
renamed() {
  if [[ -e "$1" && ! -e "$2" ]]; then mv "$1" "$2" && echo "renamed ${1/#"$HOME"/"~"} to ${2##*/}"; fi
}
# Herdr older than herdr_min has no sheet-side, sheet-tabs or sheet-pane: the layout would show
# blank blocks. Install stops before copying anything.
if [[ "$1" == install ]] && command -v herdr-app >/dev/null; then
  have=$(herdr-app --version 2>/dev/null | awk '{print $2}')
  if [[ -n "$have" && "$(printf '%s\n%s\n' "$herdr_min" "$have" | sort -V | head -n 1)" != "$herdr_min" ]]; then
    echo "sync: this Alp needs Herdr $herdr_min or newer; this is $have. Update Herdr (Settings > Updates), then install again." >&2
    exit 1
  fi
fi

if [[ "$1" == install ]]; then
  renamed "$alp/alpmeister.json" "$alp/settings.json"
  renamed "$alp/alpmeister.json.bak" "$alp/settings.json.bak"
  renamed "$state/alpmeister-cache.json" "$state/cache.json"
  # The Update button used to run a detached updater that left these: an agent updates now.
  rm -f "$alp/update-result.json" "$alp/update.log"
  for pair in "${renamed_mods[@]}"; do
    renamed "$home/data/${pair%%:*}" "$home/data/${pair#*:}"
    if [[ -d "$home/mods/${pair%%:*}" ]]; then rm -rf "${home:?}/mods/${pair%%:*}"; echo "removed ${pair%%:*}, now ${pair#*:}"; fi
  done
  for m in ${retired[@]+"${retired[@]}"}; do
    if [[ -d "$home/mods/$m" ]]; then rm -rf "${home:?}/mods/$m"; echo "removed retired mod $m"; fi
  done
fi

mkdir -p "$dst/layouts" "$dst/mods" "$dst/themes"
for l in "${layouts[@]}"; do cp "$src/layouts/$l.json" "$dst/layouts/$l.json"; done
for t in "${themes[@]}"; do cp "$src/themes/$t.json" "$dst/themes/$t.json"; done
for m in "${mods[@]}"; do
  rsync -a --delete --exclude gpui-kit.d.ts --exclude '*.bak' --exclude '*.error' "$src/mods/$m/" "$dst/mods/$m/"
done
echo "synced ${layouts[*]} + themes ${themes[*]} + ${mods[*]}: $src -> $dst"
[[ "$1" == install ]] || exit 0

# A JSON string, with its quotes.
json() { local s=${1//\\/\\\\}; s=${s//\"/\\\"}; printf '"%s"' "$s"; }

# The version is plugin.json's: each release PR sets it, so a release's
# files carry their own number. A clone also says how far it is from that release.
version=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$repo/plugins/alp/.claude-plugin/plugin.json" | head -n 1)
if git -C "$repo" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  from=$(json "$repo")
  describe=$(json "$(git -C "$repo" describe --tags --always --dirty 2>/dev/null || true)")
  branch=$(json "$(git -C "$repo" branch --show-current 2>/dev/null || true)")
  commit=$(json "$(git -C "$repo" rev-parse HEAD)")
else
  # A release's source archive has no .git.
  from='"release"' describe=null branch=null commit=null
fi
mkdir -p "$alp"
cat > "$alp/installed.json.tmp" <<EOF
{
  "version": $(json "${version:-unknown}"),
  "from": $from,
  "describe": $describe,
  "branch": $branch,
  "commit": $commit,
  "installedAt": $(json "$(date -u +%Y-%m-%dT%H:%M:%SZ)")
}
EOF
mv "$alp/installed.json.tmp" "$alp/installed.json"

# Hashes of what was copied, as paths under Herdr's home. Herdr rewrites jsconfig.json itself.
if command -v sha256sum >/dev/null; then sum=(sha256sum); else sum=(shasum -a 256); fi
(
  cd "$dst"
  {
    for l in "${layouts[@]}"; do echo "layouts/$l.json"; done
    for t in "${themes[@]}"; do echo "themes/$t.json"; done
    for m in "${mods[@]}"; do
      (cd "$src" && find "mods/$m" -type f ! -name gpui-kit.d.ts ! -name '*.bak' ! -name '*.error' ! -name jsconfig.json)
    done
  } | LC_ALL=C sort | while IFS= read -r file; do "${sum[@]}" "$file"; done
) > "$alp/installed.sha256.tmp"
mv "$alp/installed.sha256.tmp" "$alp/installed.sha256"
echo "recorded v${version:-unknown} in $alp/installed.json"
