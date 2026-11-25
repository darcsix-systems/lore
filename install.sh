#!/usr/bin/env sh
# Installs or updates lore on Linux and macOS. Safe to re-run. Lore runs from this folder: clone it wherever it should live
# (your home folder, or /opt/lore for everyone), and run this there.
#
#   ./install.sh [--bin-dir DIR] [--no-link]
#
# --bin-dir DIR      where to link the lore command (default ~/.local/bin; /usr/local/bin for all users, which needs admin rights)
# --no-link          build only, and do not link the command anywhere
# LORE_BIN_DIR       the same as --bin-dir
# LORE_ENGINE_MIRROR alternative download host for the PDF engine (see docs/installing.md)
set -eu
cd "$(dirname "$0")"

bin_dir=${LORE_BIN_DIR:-$HOME/.local/bin}
link=yes
while [ $# -gt 0 ]; do
  case "$1" in
    --bin-dir) [ $# -ge 2 ] || { echo 'error: --bin-dir needs a folder' >&2; exit 2; }; bin_dir=$2; shift 2 ;;
    --no-link) link=no; shift ;;
    -h|--help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "error: unknown option $1 (try --help)" >&2; exit 2 ;;
  esac
done

fail() { printf 'error: %s\n' "$1" >&2; exit 1; }
hint() {
  case "$(uname -s)" in
    Darwin) printf '  macOS: brew install %s\n' "$1" ;;
    *) printf '  Debian/Ubuntu: sudo apt install %s\n  Fedora: sudo dnf install %s\n  Arch/Manjaro: sudo pacman -S %s\n' "$2" "$2" "$2" ;;
  esac
}

command -v git >/dev/null 2>&1 || { hint git git; fail 'Git is required.'; }
command -v node >/dev/null 2>&1 || { hint node nodejs; fail 'Node.js 22 or newer is required.'; }
major=$(node -p 'process.versions.node.split(".")[0]')
[ "$major" -ge 22 ] || fail "Node.js 22 or newer is required (found $(node -v))."

echo 'Installing dependencies...'
npm ci --no-audit --no-fund --loglevel=error
echo 'Building the app...'
npm run build --silent >/dev/null

build=$(node -p 'require("./engine.json").buildId')
browser=$(node -p 'require("./engine.json").browser')
echo "Installing PDF engine $browser $build..."
if [ -n "${LORE_ENGINE_MIRROR:-}" ]; then
  npx --no-install browsers install "$browser@$build" --path .engine --base-url "$LORE_ENGINE_MIRROR" >/dev/null
else
  npx --no-install browsers install "$browser@$build" --path .engine >/dev/null
fi

if [ "$link" = yes ]; then
  mkdir -p "$bin_dir" 2>/dev/null || fail "Cannot create $bin_dir. Choose a folder you can write to with --bin-dir, or run this with the rights it needs."
  [ -w "$bin_dir" ] || fail "Cannot write to $bin_dir. Choose a folder you can write to with --bin-dir, or run this with the rights it needs."
  ln -sf "$(pwd)/bin/lore.mjs" "$bin_dir/lore"
fi

if [ "$(id -u)" = 0 ] && [ -z "${LORE_NO_SANDBOX:-}" ]; then
  # The PDF engine will not start as root with its sandbox on. An administrator installing for everyone should still get a real check;
  # people who run lore later are not root, and use the sandbox.
  echo 'Running as root: the PDF engine is checked without its sandbox here; it runs with it for everyone else.'
  LORE_NO_SANDBOX=1 node bin/lore.mjs doctor
else
  node bin/lore.mjs doctor
fi

if [ "$link" = no ]; then
  echo "Installed, without a lore command. Run it as: node $(pwd)/bin/lore.mjs"
else
  case ":$PATH:" in
    *":$bin_dir:"*) echo 'Installed. Run: lore' ;;
    *) echo "Installed. Add $bin_dir to your PATH to use the lore command." ;;
  esac
fi
