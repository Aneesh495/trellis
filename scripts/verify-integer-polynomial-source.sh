#!/usr/bin/env bash
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
workspace="$(mktemp -d)"
trap 'rm -rf "$workspace"' EXIT

# Archive an exact checkout, not untracked/build outputs. Git archive for a
# commit includes its own source timestamp; gzip -n omits a local timestamp.
git -C "$root" archive --format=tar HEAD | gzip -n > "$workspace/trellis-source.tar.gz"
git -C "$root" archive --format=tar HEAD | gzip -n > "$workspace/repeat.tar.gz"
cmp "$workspace/trellis-source.tar.gz" "$workspace/repeat.tar.gz"
sha256sum "$workspace/trellis-source.tar.gz"
mkdir "$workspace/extracted"
tar -xzf "$workspace/trellis-source.tar.gz" -C "$workspace/extracted"

# The ordinary locked install has already populated npm's cache in CI.
# Independently install in the extracted directory, without contacting a registry.
cd "$workspace/extracted"
npm ci --offline
node --import tsx tests/runner.ts --filter 'Exact integer polynomial'
node --import tsx tests/runner.ts --filter 'TrellisCLI: Exact polynomial study'
test "$(node --import tsx packages/cli/src/bin.ts polynomial normalize '=9007199254740993*X')" = '[{"x":1,"y":0,"coefficient":"9007199254740993"}]'
echo "Relocated symbolic study: exact archive and native CLI passed"
