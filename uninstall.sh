#!/usr/bin/env sh
# Removes the lore command that install.sh linked, and with --purge the files it built in this folder.
#
#   ./uninstall.sh [--bin-dir DIR] [--purge] [--settings]
#
# --bin-dir DIR  where the command was linked (default ~/.local/bin, or LORE_BIN_DIR)
# --purge        also remove node_modules, dist and the PDF engine from this folder (the clone itself is left for you to delete)
# --settings     also remove your settings: themes, saved repos and the image folder (~/.config/lore)
# Nothing in a docs repo is ever touched.
set -eu
cd "$(dirname "$0")"
bin_dir=${LORE_BIN_DIR:-$HOME/.local/bin}
purge=no; settings=no
while [ $# -gt 0 ]; do
  case "$1" in
    --bin-dir) [ $# -ge 2 ] || { echo 'error: --bin-dir needs a folder' >&2; exit 2; }; bin_dir=$2; shift 2 ;;
    --purge) purge=yes; shift ;;
    --settings) settings=yes; shift ;;
    -h|--help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "error: unknown option $1 (try --help)" >&2; exit 2 ;;
  esac
done

target=$(pwd)/bin/lore.mjs
if [ -L "$bin_dir/lore" ] && [ "$(readlink "$bin_dir/lore")" = "$target" ]; then
  rm "$bin_dir/lore" && echo "Removed $bin_dir/lore"
elif [ -e "$bin_dir/lore" ] || [ -L "$bin_dir/lore" ]; then
  echo "Left $bin_dir/lore alone: it is not the link to this folder."
else
  echo "No lore command in $bin_dir."
fi
if [ "$purge" = yes ]; then
  rm -rf node_modules dist .engine
  echo 'Removed node_modules, dist and .engine from this folder.'
fi
if [ "$settings" = yes ]; then
  dir=${LORE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/lore}
  rm -rf "$dir"
  echo "Removed $dir"
fi
echo "The folder $(pwd) was not deleted."
