#!/usr/bin/env bash
# Regenerate the visual regression golden files from the pre-migration code.
#
# The suite in backend/tests/test_style_visual_regression.py compares the style
# studio's rendered SVG against golden files that must describe the *old*
# skinparam rendering. This script extracts BASELINE_REF into a scratch tree,
# copies the current harness (test + fixture sources + theme dump script) into
# it, renders through that tree's backend and copies the resulting goldens back.
#
# Usage:
#   scripts/regenerate-visual-baselines.sh [BASELINE_REF]
#
# Environment:
#   BASELINE_REF    git ref whose frontend/backend generate the baselines
#                   (default: main)
#   PLANTUML_JAR    pinned PlantUML jar (default: /opt/plantuml/plantuml.jar)
#   PYTHON_BIN      interpreter with backend/requirements.txt installed plus
#                   pytest (default: python3)
#   NODE_BINARY     node >= 22.6 with TypeScript type stripping (default: node)
set -euo pipefail

REF="${1:-${BASELINE_REF:-main}}"
PLANTUML_JAR="${PLANTUML_JAR:-/opt/plantuml/plantuml.jar}"
PYTHON_BIN="${PYTHON_BIN:-python3}"
NODE_BINARY="${NODE_BINARY:-node}"

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

if [[ ! -f "$PLANTUML_JAR" ]]; then
  echo "error: PlantUML jar not found at $PLANTUML_JAR (set PLANTUML_JAR)" >&2
  exit 1
fi

TMP_ROOT="${TMPDIR:-/tmp}"
WORK="$(mktemp -d "$TMP_ROOT/plantpad-visual-baselines.XXXXXX")"
REF_SHA="$(git rev-parse "$REF")"
echo "extracting $REF ($REF_SHA) into $WORK"

git archive "$REF" | tar -x -C "$WORK"

HARNESS=(
  "scripts/visual-regression"
  "backend/tests/test_style_visual_regression.py"
  "backend/tests/fixtures/visual/sources"
)
for path in "${HARNESS[@]}"; do
  mkdir -p "$WORK/$(dirname "$path")"
  cp -R "$ROOT/$path" "$WORK/$path"
done

echo "rendering baselines with $REF (PlantUML: $PLANTUML_JAR)"
(
  cd "$WORK/backend"
  PLANTUML_VISUAL_UPDATE=1 \
  PLANTUML_VISUAL_BASELINE_REF="$REF@$REF_SHA" \
  PLANTUML_JAR="$PLANTUML_JAR" \
  NODE_BINARY="$NODE_BINARY" \
  "$PYTHON_BIN" -m pytest tests/test_style_visual_regression.py -q
)

GOLDEN="$WORK/backend/tests/fixtures/visual/golden"
if [[ ! -f "$GOLDEN/index.json" ]]; then
  echo "error: baseline run produced no goldens in $GOLDEN" >&2
  exit 1
fi

DEST="$ROOT/backend/tests/fixtures/visual/golden"
mkdir -p "$DEST"
cp -R "$GOLDEN/." "$DEST/"
echo "copied $(find "$DEST" -name '*.svg' | wc -l | tr -d ' ') golden files from $REF into $DEST"
echo "review with: git diff --stat -- backend/tests/fixtures/visual/golden"
