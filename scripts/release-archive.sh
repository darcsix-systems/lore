#!/usr/bin/env sh
# Makes the files of a release from the commit that is checked out, into OUT (default out/release):
#
#   lore-<version>.tar.gz, lore-<version>.zip   the source at HEAD, plus THIRD_PARTY_LICENSES.txt
#   SHA256SUMS                                  checksums of the two archives
#   notes.md                                    the "## <version>" section of CHANGELOG.md, for the release page,
#                                               with links into docs/ made absolute at the tag
#
#   scripts/release-archive.sh <version> [OUT]
#
# Needs node_modules (for the licence texts), git, tar and zip. Writes only into OUT, and THIRD_PARTY_LICENSES.txt (ignored by git).
set -eu

fail() { echo "release-archive: $*" >&2; exit 1; }

version=${1:-}
[ -n "$version" ] || fail 'usage: scripts/release-archive.sh <version> [OUT]'
out=${2:-out/release}
cd "$(dirname "$0")/.."

pkg=$(node -p 'require("./package.json").version')
[ "$pkg" = "$version" ] || fail "package.json says $pkg, not $version."
[ -d node_modules ] || fail 'run npm ci first: the licence texts come from node_modules.'

rm -rf "$out"
mkdir -p "$out"

# Release notes: the lines under "## <version>" up to the next "## ".
awk -v want="## $version" '
  $0 == want { on = 1; next }
  on && /^## / { exit }
  on { print }
' CHANGELOG.md \
  | sed -e '/./,$!d' -e "s#](docs/#](https://github.com/darcsix-systems/lore/blob/v$version/docs/#g" > "$out/notes.md"
[ -s "$out/notes.md" ] || fail "CHANGELOG.md has no \"## $version\" section."

node scripts/third-party.mjs --texts >/dev/null
[ -s THIRD_PARTY_LICENSES.txt ] || fail 'THIRD_PARTY_LICENSES.txt was not made.'

name="lore-$version"
stage="$out/stage"
mkdir -p "$stage"
git archive --format=tar --prefix="$name/" HEAD | tar -x -C "$stage"
cp THIRD_PARTY_LICENSES.txt "$stage/$name/"

(cd "$stage" && tar -czf "../$name.tar.gz" "$name" && zip -qr "../$name.zip" "$name")
rm -rf "$stage"

(cd "$out" && sha256sum "$name.tar.gz" "$name.zip" > SHA256SUMS)
echo "Made $out/$name.tar.gz, $out/$name.zip, $out/SHA256SUMS and $out/notes.md"
