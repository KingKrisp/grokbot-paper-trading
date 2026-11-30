#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 || ! -f "$1" || "$1" != *.numbers ]]; then
  echo "Usage: $0 path/to/workbook.numbers" >&2
  exit 2
fi

# Git credentials come from the runner's SSH agent or Git credential helper.
remote=${PAPERTRADER_GIT_URL:-git@github.com:KingKrisp/papertrader.git}
export GIT_TERMINAL_PROMPT=0
checkout=$(mktemp -d)
trap 'rm -rf -- "$checkout"' EXIT
git clone --quiet --single-branch --branch ledger --depth 1 "$remote" "$checkout"

target="$checkout/data/paper-trades.numbers"
if cmp -s "$1" "$target"; then
  echo "Workbook is already published."
  exit 0
fi

mkdir -p "$checkout/data"
cp -- "$1" "$target"
git -C "$checkout" add -- data/paper-trades.numbers
git -C "$checkout" -c user.name=GrokBot -c user.email=grokbot@users.noreply.github.com \
  commit --quiet -m 'Update paper trading workbook'
git -C "$checkout" push origin HEAD:ledger
