# PDF text-containment fixtures

Inputs for `backend/tests/test_pdf_containment.py`. The SVG files are not copied here:
they stay with the investigation that produced them, under
`docs/repro/pdf-text-overflow/`:

| fixture id | file | what it covers |
| --- | --- | --- |
| `class-paper-docs-preset` | `artifacts/class-paper-serif.svg` | class with long attributes/methods, "Paper Docs" font preset |
| `class-matrix-green-preset` | `artifacts/class-mono-courier.svg` | class with long members, "Matrix Green" (monospace) preset |
| `activity-matrix-green-preset` | `artifacts/activity-mono-courier.svg` | activity action, decision and edge labels, monospace preset |
| `class-long-name-and-members` | `artifacts-long-labels/class-long-identifier.svg` | long class name plus long attribute/method signatures |
| `activity-long-action-decision-edge` | `artifacts-long-labels/activity-long-labels.svg` | long action, long decision text, two long edge labels |
| `class-default` | `artifacts/class-default.svg` | short labels, golden snapshot |
| `activity-default` | `artifacts/activity-default.svg` | short labels, golden snapshot |

Each file is the exact SVG that PlantUML produced for the matching `.puml` in the same
directory, i.e. the document the containment pass receives on the export path (the `svg`
export format does not run the pass). Keeping the bytes lets the tests run without
Java/PlantUML and keeps the reproduction available long after the bug is gone.

## Why the pre-fix SVGs must not be regenerated

`artifacts/*.svg` were exported from commit `8e71cfe`, before font parity (§10 of
`docs/pdf-export-text-overflow.md`) existed. That is what makes them reproduce the
reported overflow: PlantUML reserved widths for a substituted font. Exporting the same
`.puml` with current code no longer overflows, so regenerating these files would quietly
turn the regression tests into no-ops. Treat them as frozen evidence.

`artifacts-long-labels/*.svg` were exported after the fixes and can be refreshed with
`docs/repro/pdf-text-overflow/measure_overflow.py` (they fit by construction; the tests
assert they stay that way).

## `short-label-golden.json`

Snapshot for the short-label case. It records, per fixture:

* the page size PlantUML chose (viewBox) — catches unintended size regressions;
* each label's position, font size, `textLength` reservation and cairo painted width —
  catches metric or fitting regressions, and must stay equal to the reservation;
* `font_probe`: a fixed string's painted width, used to detect a host where cairo
  resolves a different face (the snapshot was recorded with DejaVu in the runtime
  image). If the probe disagrees, the snapshot test skips instead of reporting a bogus
  diff.

Regenerate it inside the runtime image so the metrics match production:

```bash
docker run --rm -v "$PWD:/repo" -w /repo/backend plantpad:local \
    python tests/fixtures/pdf_containment/generate_golden.py
```

Update the file by hand only when a deliberate geometry change is being accepted, and
say so in the commit message.
