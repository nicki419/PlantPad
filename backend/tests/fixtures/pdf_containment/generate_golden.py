"""Rewrite ``short-label-golden.json`` from the current runtime image.

Run this inside the runtime image (Debian + DejaVu fonts) so the painted widths match
production, then review the diff: only a deliberate geometry change should move it.

    docker run --rm -v "$PWD:/repo" -w /repo/backend plantpad:local \
        python tests/fixtures/pdf_containment/generate_golden.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve()
TESTS = HERE.parents[2]
BACKEND = HERE.parents[3]
sys.path[:0] = [str(BACKEND), str(TESTS)]

import test_pdf_containment  # noqa: E402
from app.svg_text import painted_width  # noqa: E402

PROBE_TEXT = 'The quick brown fox jumps over the lazy dog 0123456789'
PROBE_FAMILY = 'sans-serif'
PROBE_SIZE = 14


def main() -> None:
    golden = {
        'font_probe': {
            'text': PROBE_TEXT,
            'family': PROBE_FAMILY,
            'size': PROBE_SIZE,
            'width': round(painted_width(PROBE_TEXT, family=PROBE_FAMILY, size=PROBE_SIZE), 4),
        },
        'fixtures': {
            name: test_pdf_containment._describe(path.read_text(encoding='utf-8'))
            for name, path in test_pdf_containment.SHORT_LABEL_FIXTURES.items()
        },
    }
    target = test_pdf_containment.GOLDEN_PATH
    target.write_text(json.dumps(golden, indent=2) + '\n', encoding='utf-8')
    print(f'wrote {target}')


if __name__ == '__main__':
    main()
