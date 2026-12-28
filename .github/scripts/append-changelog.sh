#!/usr/bin/env bash
# Adds one line to the top of CHANGELOG.MD, under a heading for the current
# month, newest first. Called once per line by both jobs in changelog.yml.
#
# CHANGELOG.MD starts straight at a month heading with no title above it. The
# first line is read to decide whether this month already has a heading, so a
# title there would give every line its own duplicate heading.
#
# Usage: append-changelog.sh "- What changed ([#12](https://...))"
set -euo pipefail
ENTRY="$1"
FILE="${CHANGELOG_FILE:-CHANGELOG.MD}"
MONTH=$(date -u +'%B %Y')
touch "$FILE"

# Written with cat rather than sed so it also works on an empty file.
if head -1 "$FILE" | grep -qxF "## $MONTH"; then
  { head -2 "$FILE"; printf '%s\n' "$ENTRY"; tail -n +3 "$FILE"; } > "$FILE.new"
else
  { printf '## %s\n\n%s\n\n' "$MONTH" "$ENTRY"; cat "$FILE"; } > "$FILE.new"
fi
mv "$FILE.new" "$FILE"
