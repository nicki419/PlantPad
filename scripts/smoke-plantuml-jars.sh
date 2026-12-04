#!/usr/bin/env bash
# Build the PlantPad image and smoke-check the PlantUML jars baked into it.
#
#   scripts/smoke-plantuml-jars.sh            # build plantpad:jar-smoke
#   IMAGE=plantpad:local scripts/smoke-plantuml-jars.sh --no-build
#
# Exits non-zero if either jar cannot be loaded: digests, `java -jar -version`
# output, an actual SVG render, and the version registry's view of both jars.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
IMAGE=${IMAGE:-plantpad:jar-smoke}

if [[ ${1:-} != '--no-build' ]]; then
    docker build -t "$IMAGE" "$ROOT"
fi

docker run --rm \
    -e PLANTPAD_DATA_DIR=/tmp/plantpad-jar-smoke \
    -v "$ROOT/scripts/smoke-plantuml-jars.py:/tmp/smoke-plantuml-jars.py:ro" \
    "$IMAGE" python /tmp/smoke-plantuml-jars.py
