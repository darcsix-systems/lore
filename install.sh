#!/usr/bin/env sh
# Installs or updates docs-tool on Linux and macOS. Safe to re-run.
# DOCS_TOOL_BIN_DIR       where to link the docs command (default ~/.local/bin)
# DOCS_TOOL_ENGINE_MIRROR alternative download host for the PDF engine
set -eu
cd "$(dirname "$0")"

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
if [ -n "${DOCS_TOOL_ENGINE_MIRROR:-}" ]; then
  npx --no-install browsers install "$browser@$build" --path .engine --base-url "$DOCS_TOOL_ENGINE_MIRROR" >/dev/null
else
  npx --no-install browsers install "$browser@$build" --path .engine >/dev/null
fi

bin_dir=${DOCS_TOOL_BIN_DIR:-$HOME/.local/bin}
mkdir -p "$bin_dir"
ln -sf "$(pwd)/bin/docs.mjs" "$bin_dir/docs"

node bin/docs.mjs doctor

case ":$PATH:" in
  *":$bin_dir:"*) echo 'Installed. Run: docs' ;;
  *) echo "Installed. Add $bin_dir to your PATH to use the docs command." ;;
esac
