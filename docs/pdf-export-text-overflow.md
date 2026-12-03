# PDF export: text overflows its box

Investigation report for the bug "when exporting to PDF, the boundaries of e.g. a class or
an activity item are too narrow and the text overflows". Sections 1–9 describe the
pre-fix behavior; §10 describes the font-parity fix.

**Verdict in one paragraph.** The boxes are not sized by PlantPad at all — PlantUML (the
bundled `plantuml.jar`) sizes every box and draws every label inside its own SVG, and
PlantPad only converts that SVG to PDF. The box is sized with Java/AWT font metrics, the
PDF is painted with cairo/CairoSVG metrics, and for the font families used by PlantPad's
style presets the two stacks resolve **different physical fonts**: AWT falls back to
DejaVu Sans, fontconfig picks DejaVu Serif or DejaVu Sans Mono. The PDF then draws the
label 2–23 % wider than the box was sized for. Nothing constrains it: CairoSVG ignores the
SVG's `textLength`/`lengthAdjust` (the attribute that keeps the SVG — and therefore the
in-app preview — correct), there is no clip path, and PlantUML wraps neither class
members nor activity labels. The text spills over the border and, when it reaches the
page edge, is cut off mid-word.

## 1. The export pipeline

| Step | Code | What it does |
| --- | --- | --- |
| Export trigger | `frontend/src/App.tsx:819` (`handleExport`) | passes the diagram source plus the selected style preset (`settings.globalStyleSource`) |
| HTTP call | `frontend/src/api/client.ts:161` (`downloadExport`) | `POST /api/export/{format}` with `{source, filename, options, global_style}` |
| Route | `backend/app/main.py:153` (`export_diagram`) | `viewer`-guarded endpoint |
| **Export core** | `backend/app/export.py:48` (`export_diagram`) | injects `global_style`, writes a temp `.puml`, runs `java -DPLANTUML_SECURITY_PROFILE=SECURE -jar plantuml.jar -tsvg` (`export.py:71-87`), reads back `<name>.svg` |
| **SVG → raster/PDF** | `backend/app/export.py:109` (`cairosvg.svg2png`), `backend/app/export.py:114` (`cairosvg.svg2pdf`) | **the step that loses the layout constraint** |
| Preview (for contrast) | `backend/app/renderer.py:83` (`render_svg`) → `frontend/src/components/PreviewPane.tsx:167` | same PlantUML SVG, injected inline into the DOM — the browser honours `textLength` |
| Sizing read-back | `backend/app/renderer.py:42` (`_extract_svg_dimensions`) | PlantPad only *reads* `width`/`height` off the `<svg>`; it never computes geometry |
| Runtime image | `Dockerfile:17` | installs `openjdk-21-jre-headless`, `graphviz`, `texlive-xetex` — **no application font is installed** |
| Converter | `backend/requirements.txt:6` | `cairosvg==2.7.1` |

Font families come from the built-in presets in `frontend/src/editor/styleBlocks.ts`
(`paperDocs` at line 337 → `"Georgia"`, `matrixGreen` at line 311 → `"Courier New"`,
`minimalLight`/`blueprint`/`homelabInfra` → `"IBM Plex Sans"`, others → `"Inter"`,
`"Helvetica"`, `"JetBrains Mono"`, `"Comic Sans MS"`, `"Garamond"`). None of these exist in
the image; `fc-list` shows only **DejaVu** (Sans, Serif, Sans Mono) and **Latin Modern**
(pulled in by `texlive-xetex`).

## 2. Where geometry is computed and where text is laid out

Neither happens on this repository's export path.

* **Geometry (box width/height):** `org.eclipse.plantuml`'s class/activity layout engine
  inside `plantuml.jar`. It measures each label with `java.awt.FontMetrics` for the
  requested `font-family` and emits a `<rect>`/`<polygon>` sized to the measured width plus
  padding (6 px on the right of a class compartment, 10 px on each side of an activity
  action), then writes the measured width onto the text as
  `<text textLength="…" lengthAdjust="spacing">`.
* **Text layout (where the glyphs go):** also PlantUML — it never wraps a class member or
  an activity label; it emits one single-line `<text>` per label and relies on
  `textLength` so the SVG renderer squeezes the string into the measured width.
* **PlantPad's only involvement:** shell out to PlantUML and convert the resulting SVG.
  `renderer.py` reads `width`/`height` for the canvas; `export.py` passes the SVG bytes to
  CairoSVG. There is no wrapping, measuring or clipping code on the export path — grep for
  `textLength`, `ellipsis`, `measureText` in `backend/` and `frontend/src/` returns nothing.

**The visual editor is a different renderer.** `frontend/src/components/visual/*.tsx` draws
its own SVG canvas for the drag-and-drop editor, and *that* code does size things by
character count: `ClassCanvas.tsx:8` (`CLASS_WIDTH = 160`), `ActivityCanvas.tsx:14-17`
(`ACTION_W = 160`, `DECISION = 80`), edge-label backgrounds `width={label.length * 6.4 + 12}`
(`GraphCanvas.tsx:369`, `ClassCanvas.tsx:394`, `ComponentCanvas.tsx:336`), decision labels
truncated at 10 characters with `…` (`ActivityCanvas.tsx:42`; action labels at `:57`). It is a hand-rolled, fixed-size
canvas with its own ellipsis rules, and it is **not** involved in export: the visual editor
emits plain PlantUML (`frontend/src/lib/plantumlCodegen.ts`) and the PDF is then laid out by
`plantuml.jar` as described above. It is worth knowing about because it is the one place in
this repo where geometry is computed without measuring text — if the visual canvas *also*
shows labels escaping their shapes, that is a separate bug with a separate fix point.

## 3. The two halves disagree

| Producer | Font resolution | Result |
| --- | --- | --- |
| Java/AWT (sizes the box) | unrecognised family → default physical font (**DejaVu Sans**); generic names it knows (`serif`, …) resolve to the matching DejaVu face | box width = DejaVu Sans metrics (or the serif face, when asked) |
| cairo/CairoSVG (paints the PDF) | `cairo.Context.select_font_face(family)` (`cairosvg/text.py:52-66`) → **fontconfig** substitution | `"Georgia"` → DejaVu Serif, `"Courier New"` → DejaVu Sans Mono, `"IBM Plex Sans"` → DejaVu Sans |

`pdffonts` proves which face ended up in each PDF; the difference shows up as a
`reserved` (Java) vs `drawn` (cairo) width mismatch per label:

| preset / font | face embedded in the PDF | width delta | source |
| --- | --- | --- | --- |
| (none, default) | DejaVuSans | 0.0 % | both stacks pick DejaVu Sans |
| `paperDocs` → "Georgia" | DejaVuSerif | +2.1 … +3.1 % | serif face is wider than sans |
| `matrixGreen` → "Courier New" | DejaVuSansMono | +3.0 … +22.9 % | mono face is much wider |

`cairosvg 2.7.1` has no `textLength` handling anywhere (it is absent from
`cairosvg/text.py`; text is drawn at the font's natural advance). So the one mechanism that
makes the SVG correct is dropped exactly at the SVG→PDF step. In a browser the same SVG is
correct: for `class-paper-serif.svg` the browser reports `getBBox().width == textLength`
for every label (measured in Chromium: 313.37/313.37, 753.14/753.14, …).

That is why the **preview and the SVG export look right while the PDF does not**: the
preview injects the SVG into the DOM (`PreviewPane.tsx:167`), where `lengthAdjust="spacing"`
compresses the text to the width PlantUML reserved. `export.py` hands the identical SVG to
CairoSVG, which ignores it.

## 4. Reproduction

Fixtures live next to this report (`docs/repro/pdf-text-overflow/`), all exported through the
real code path (`app.export.export_diagram`, i.e. the same function the HTTP route calls):
`measure_overflow.py` copies each `.puml` into the running container, runs the export there
and reads the results back with poppler.

```
python3 docs/repro/pdf-text-overflow/measure_overflow.py
```

Generated output is in `docs/repro/pdf-text-overflow/artifacts/` (`*.pdf`, `*.svg`, plus
`*.png` renders of the failing cases). Columns: `reserved` = `textLength` in the SVG
(= width the box was sized for), `drawn` = width cairo painted (PDF text layer,
pt × 4/3), `border` = right edge of the enclosing shape, `over` = `x + drawn - border`
(positive = outside the box).

### Case 1 — class diagram, preset "Paper Docs" (Georgia) → +10 px outside the box

`class-paper-serif.puml`, artifact `artifacts/class-paper-serif.pdf` (+ `.png`):

```
== class-paper-serif   PDF embedded font: DejaVuSerif   page width: 799px
   label                                                reserved    drawn   delta  border     over
   InvoiceAggregationAndReconciliationService              313.4    321.8   +2.7%   786.1   -208.2
   persistentStorageRepositoryIdentifier: String           314.1    323.9   +3.1%   786.1   -435.3
   internalCacheInvalidationTimestampInEpochMilliseco      438.1    451.7   +3.1%   786.1   -307.4
   calculateAggregatedInvoiceTotalForBillingPeriod(st      732.7    751.9   +2.6%   786.1     -7.3
   notifyAllSubscribedObserversAboutStateTransition(p      753.1    769.1   +2.1%   786.1    +10.0
```

The longest method signature ends 10 px to the right of the class border (ink check with
`pdftoppm` greyscale thresholding: glyphs end at x = 795.3, border at x = 786.1 → +9.2 px
of actual ink). The horizontally centred class name also bleeds ~4 px over each side.

### Case 2 — class diagram, preset "Matrix Green" font (Courier New) → text cut off at the page edge

`class-mono-courier.puml`, artifact `artifacts/class-mono-courier.pdf` (+ `.png`):

```
== class-mono-courier   PDF embedded font: DejaVuSansMono   page width: 799px
   label                                                reserved    drawn   delta  border     over
   InvoiceAggregationAndReconciliationService              313.4    354.0  +13.0%   786.1   -176.0
   persistentStorageRepositoryIdentifier: String           314.1    379.3  +20.8%   786.1   -379.8
   calculateAggregatedInvoiceTotalForBillingPeriod(st      732.7    775.4   +5.8%   786.1  +16.3 CLIPPED
   notifyAllSubscribedObserversAboutStateTransition(p      753.1    775.4   +3.0%   786.1  +16.3 CLIPPED
```

Here the drawn lines run past the page (`=799 px`) as well as past the border, so the tail
is not painted: `pdftotext` returns `...endDate: LocalDate): B` and `...nextState: Enti`
— "BigDecimal" and "EntityState): void" are physically missing from the PDF.

### Case 3 — activity diagram, preset "Matrix Green" font (Courier New) → labels overrun the shapes by up to 57 px

`activity-mono-courier.puml`, artifact `artifacts/activity-mono-courier.pdf` (+ `.png`):

```
== activity-mono-courier   PDF embedded font: DejaVuSansMono   page width: 670px
   label                                                reserved    drawn   delta  border     over
   Retrieve the customer record from the remote billi      366.6    433.5  +18.3%   579.8    +56.9
   invoice total exceeds the configured credit limit?      269.5    331.1  +22.9%   533.2    +49.6
   yes - escalate to the finance department                224.7    264.9  +17.9%     0.0        -
   no                                                       13.7     13.2   -3.3%     0.0        -
   Send a notification email to the responsible accou      371.2    433.5  +16.8%   422.2    +52.3
   Approve the order immediately                           188.5    209.5  +11.2%   650.6    +11.0
```

Visually the first action's label leaves its rounded rectangle ("…billing" ends on the
border, "service" sits on the background) and runs into the neighbouring shapes; the
decision label runs out of its hexagon by ~49 px.

### Control: default font, no preset

`class-default.puml` and `activity-default.puml` (same content, no `defaultFontName`)
produce `over = -6.0 … -10.0 px` on every label — i.e. all text stays inside its box with
PlantUML's normal padding. This isolates the trigger to the *font name*, not to the length
of the labels, the diagram type, or the exporter in general.

### Ink verification (independent of the text layer)

The table above uses the PDF text layer, which reports advance widths. To confirm the
*glyphs* themselves are painted outside the border, the committed PDFs were re-rasterised at
288 dpi with poppler and the right-most dark pixel was located per label row
(greyscale threshold 100, so light borders/backgrounds don't count):

| artifact | band | ink right | border | overrun |
| --- | --- | --- | --- | --- |
| `class-default.pdf` | last method line | 786.33 | 786.14 | +0.19 (border AA) |
| `class-paper-serif.pdf` | last method line | 795.33 | 786.14 | **+9.19** |
| `class-mono-courier.pdf` | last method line | 799.00 | 786.14 | **+12.86, page edge** |
| `activity-default.pdf` | action label 1 | 580.00 | 579.77 | +0.23 (border AA) |
| `activity-mono-courier.pdf` | action label 1 | 635.67 | 579.77 | **+55.90** |
| `activity-mono-courier.pdf` | decision label | 581.67 | 533.25 | **+48.42** |

Versions used: PlantUML `1.2026.3` (`Dockerfile:20`), `cairosvg 2.7.1`
(`backend/requirements.txt:6`), cairo `1.18.4` (reported as the PDF Producer).

## 5. Root cause — answering (a) / (b) / (c)

* **(a) geometry sized without measuring text — no.** The geometry is measured, correctly,
  with the font the *sizer* thinks it is using.
* **(b) measured with the wrong font/metrics — yes, this is the trigger.** The box is sized
  with Java/AWT metrics for the fallback face (DejaVu Sans) while the PDF is painted with
  the face fontconfig substituted for the same family name (DejaVu Serif / DejaVu Sans
  Mono), so the drawn text is wider than the space reserved for it. Any diagram whose
  `defaultFontName` is not installed hits this; the default (no font set) does not.
* **(c) text not wrapped/truncated/clipped at all — yes, this is the amplifier.** Nothing
  keeps the label inside the shape once the metrics disagree: CairoSVG drops
  `textLength`/`lengthAdjust`, there is no `clipPath` around the shapes, PlantUML does not
  wrap class members or activity labels, and there is no ellipsis. Text therefore escapes
  the border, overlaps neighbours, and is silently truncated when it hits the page edge.

The two combine multiplicatively: the mismatch is a percentage of the label width, so a
long signature on a wide box spills by more pixels, and a "narrow border" appearance
becomes missing characters at the page boundary.

## 6. Are geometry sizing and text layout separate concerns?

**Inside this repository: no — neither exists on the export path.** Both are PlantUML
behaviour in `plantuml.jar`, which PlantPad consumes as a black box; `backend/app/export.py`
only runs it and converts the output. This matters for the two follow-up cards: tasks framed
as "auto-size node geometry from measured text" and "add wrapping/ellipsis to the label
renderer" cannot be implemented in `backend/`/`frontend/` as written — there is no layout
code on that path to modify, and the sizes PlantUML emits are already the measured sizes for
*its* font. Anything that forks the layout would have to reimplement class/activity layout.
(The only layout code in the repo is the visual editor canvas described in §2, which never
feeds the PDF.)

What *is* separable, and maps onto two genuinely independent fix points:

1. **Measurement/rendering parity (causes the sizing error).** Make both stacks resolve the
   same physical font, or make the renderer use the sizer's metrics. Fix once, in the image
   and/or the style presets.
2. **Text containment (a safety net that is needed anyway).** Make the SVG→PDF/PNG step
   honour the `textLength` PlantUML already provides (and/or clip labels to their shape), so
   that a label can never render outside its box regardless of which font wins. This lives
   in `export.py` and is independent of (1): with (2) alone the PDF matches the preview;
   with (1) alone the mismatch disappears for the presets but any future font still breaks.

## 7. Recommended fix points

* **Containment — `backend/app/export.py:106-114`** (right after `content =
  output_path.read_bytes()`, before `cairosvg.svg2png`/`svg2pdf`): post-process the SVG, e.g.
  for every `<text>` carrying `textLength` strip `lengthAdjust` and emit an explicit
  `letter-spacing` (or split into `<tspan>`s) computed from cairo's own measurement, so the
  painted width equals `textLength`; optionally wrap shape geometry in `<clipPath>`. One
  change fixes PDF *and* PNG (both go through CairoSVG); `.tex` and `.svg` exports are
  unaffected. This is the smallest root-cause fix available to us, because `textLength` is
  exactly the contract the browser honours and CairoSVG ignores.
* **Font parity — `Dockerfile:16-20` and `frontend/src/editor/styleBlocks.ts`**: install the
  families the presets name where an open licence exists (`Inter`, `IBM Plex Sans`,
  `JetBrains Mono` — map `"Courier New"`/`"Georgia"`/`"Garamond"`/`"Comic Sans MS"`/
  `"Helvetica"` in the presets to installed substitutes), or set `skinparam defaultFontName`
  to an installed family. This removes the mismatch at the source and stops AWT and
  fontconfig from guessing differently.
* **Do not** try to fix this by widening boxes: the width PlantUML computes is already
  correct for the font it measured; the drawn text is what is wrong.

## 8. What was not verified

* PNG export shares the CairoSVG text path and is expected to overflow identically; it was
  not separately measured here.
* The `.tex` export path (`-tlatex:nopreamble`) was not examined.
* Only the fonts reachable through the presets plus a sweep of common families
  (Arial, Verdana, Calibri, Segoe UI, Roboto, Open Sans, Lato, Noto Sans, Fira Sans,
  Source Sans Pro, PT Sans, Trebuchet MS, Consolas, Menlo, Ubuntu, Cantarell, Times New
  Roman, Latin Modern Roman, DejaVu Serif/Sans Mono) were probed. Families that resolve to
  the same face in both stacks show a 0 % delta; families fontconfig maps to a serif or a
  mono face show +2.1 … +22.9 %; the one installed family that is *narrower* than DejaVu
  Sans (`Latin Modern Roman`) shows −11 % (text ends early — harmless, but it shows the
  mismatch goes both ways).
* Existing `backend/tests/test_export.py` cases mock `subprocess.run` and `cairosvg`, so
  they never render text and cannot catch this class of bug.

## 9. Files added

```
docs/pdf-export-text-overflow.md                this report
docs/repro/pdf-text-overflow/
  class-default.puml                            control: long class, default font
  class-paper-serif.puml                        failing: "Paper Docs" preset (Georgia)
  class-mono-courier.puml                       failing: "Matrix Green" font (Courier New)
  activity-default.puml                         control: long labels, default font
  activity-mono-courier.puml                    failing: "Matrix Green" font (Courier New)
  measure_overflow.py                           re-runs the export + measurement table
  artifacts/                                    generated PDFs/SVGs/PNGs (committed)
```

`measure_overflow.py` needs the app image running (`PLANTPAD_CONTAINER`, default
`plantpad`) plus `poppler-utils` and docker CLI on the host. The `*-mono-courier.puml`
fixtures keep the preset's font but drop its black background so that ink extents can be
measured; colours have no effect on layout.

## 10. Fix applied: font-family parity at export time

Before invoking PlantUML, the render and export paths rewrite `*FontName` skinparams and
`FontName` declarations inside `<style>` blocks in the effective source (including injected
styles) to the physical family reported by `fc-match`, so AWT sizes boxes for the face
CairoSVG paints. The saved source is unchanged.

Only families in `RUNTIME_FONT_FAMILIES` are valid targets: DejaVu Sans, DejaVu Serif,
and DejaVu Sans Mono. A fontconfig match alone is not enough: for example, fontconfig
finds Latin Modern Roman, but the runtime JVM does not load it, so rewriting to that
family would still leave AWT measuring a different face. Unresolved or unsupported
requests are left unchanged.

This fixes the geometry mismatch for the built-in presets. Enforcing SVG `textLength`
in the CairoSVG conversion for text containment is a separate card.

### Measured result

Same fixtures, same export code path, measured with `measure_overflow.py`:
`artifacts/` keeps the pre-fix output, `artifacts-font-parity/` holds the output after the
change (regenerate with `PLANTPAD_CONTAINER=<container with this code> python3
docs/repro/pdf-text-overflow/measure_overflow.py` and copy the files across).

| fixture | label | reserved / drawn before | over before | reserved / drawn after | over after | page width |
| --- | --- | --- | --- | --- | --- | --- |
| `class-paper-serif` | last method signature | 753.1 / 769.1 (+2.1 %) | +10.0 | 769.1 / 769.1 (0.0 %) | −6.0 | 799 → 815 px |
| `class-mono-courier` | last method signature | 753.1 / 775.4 (+3.0 %), tail clipped at the page edge | +16.3 | 893.4 / 893.4 (0.0 %) | −6.0 | 799 → 939 px |
| `activity-mono-courier` | first action | 366.6 / 433.5 (+18.3 %) | +56.9 | 433.5 / 433.5 (0.0 %) | −10.0 | 670 → 779 px |
| `activity-mono-courier` | decision | 269.5 / 331.1 (+22.9 %) | +49.6 | 331.1 / 331.1 (0.0 %) | −12.0 | — |
| `class-default` (control) | last method signature | 753.1 / 753.1 (0.0 %) | −6.0 | 753.1 / 753.1 (0.0 %) | −6.0 | 799 → 799 px |
| `activity-default` (control) | first action | 366.6 / 366.6 (0.0 %) | −10.0 | 366.6 / 366.6 (0.0 %) | −10.0 | 670 → 670 px |

Plain-language before/after widths: the mono class box grows 753.1 → 893.4 px of reserved
label width (page 799 → 939 px) because the box is now sized for DejaVu Sans Mono instead of
DejaVu Sans; the serif class box grows 753.1 → 769.1 px (page 799 → 815 px); the activity
action grows 366.6 → 433.5 px (page 670 → 779 px). Every label now ends 6–12 px *inside* its
border, matching PlantUML's normal padding, instead of 10–57 px outside it.

Short labels do not blow up: a two-line class (`A { + x: int }`) in the `paperDocs` font goes
81 → 82 px page width, and `start :Go; stop` in the `matrixGreen` font goes 72 → 70 px. Both
keep their `over` values in the normal padding band (−5.5 → −6.0 px, −12.2 → −10.0 px).

Visual check on the post-fix PDFs (rendered at 144 dpi): the longest activity action and the
decision label sit inside their shapes, and the longest class method stays inside the class
border with no clipping at the page edge.

### Files

```text
backend/app/fonts.py            family resolution + font-name rewrite (skinparams + CSS)
backend/app/renderer.py         rewrite applied to the preview/render path
backend/app/export.py           rewrite applied to the export path
backend/tests/test_fonts.py     12 tests, incl. a guard that every preset font resolves
docs/repro/pdf-text-overflow/artifacts-font-parity/   post-fix PDFs, SVGs, PNG renders
```

## 11. Fix applied: enforce the reserved width in the PDF/PNG backend

Font parity (§10) removes the common cause of overflow, but it cannot *guarantee*
containment: PlantUML and cairo can still disagree — a host with different font builds, a
preset family fontconfig maps elsewhere, or a shape whose geometry is fixed by hand. The
export path therefore rewrites the SVG before CairoSVG paints it (`backend/app/svg_text.py`,
called from `export_diagram()` for both PDF and PNG).

For every `<text>` that carries a `textLength` (i.e. `lengthAdjust="spacing"`):

1. measure the label with cairo's own toy-font API, glyph by glyph, with hinting off —
   that is exactly the advance CairoSVG paints, and it matches Java's fractional metrics;
2. if it fits, leave the element untouched;
3. if it is up to 12 % too wide, letter-space it down to the reserved width. That is what
   `lengthAdjust="spacing"` means in a browser, so the PDF matches the in-app preview;
4. if it is wider than that and the enclosing shape has vertical room for another line,
   wrap it on word boundaries, folding any remainder into an ellipsis;
5. otherwise truncate it to the longest word-boundary prefix that fits, plus `…`;
6. clip every rewritten label to the box reserved for it, so no later metric change can
   paint ink outside it. Unchanged labels are left byte-for-byte alone.

Wrapping is deliberately rare: PlantUML sizes every shape for a single line, so vertical
slack only exists in fixed-size shapes. The ellipsis is the general fallback.

### Measured result

The pre-fix fixtures from §4 — whose SVGs paint wider than the width PlantUML reserved —
were pushed through the new pass and rasterised with CairoSVG; widths were read back from
the PDF text layer with `pdftotext -bbox`:

| fixture | labels | overrun past the reserved box, before → after |
| --- | --- | --- |
| `class-paper-serif` | 5 | +8.4 … +19.1 px → 0.00 px |
| `activity-mono-courier` | 6 | +21.0 … +66.9 px → 0.00 px (the +22.9 % label is ellipsized) |

That includes the activity *edge* labels: `yes - escalate to the finance department` was
40.2 px past its box and is now 0.0 px, `no` was −0.5 px and stays −0.5 px.

Nothing changes for diagrams that already fit: `class-paper-serif`, `class-mono-courier`,
`activity-mono-courier` and `activity-default` exported through the real app path after the
parity fix produce a byte-identical SVG, and their PDF text layers match the committed
artifacts at 0.000 px.

Two fixtures for the long-label cases were added and exported through the app (Java +
PlantUML, then `pdftotext`):

| fixture | label | reserved width | overrun |
| --- | --- | --- | --- |
| `class-long-identifier` | `recalculateProvisionedInventoryReservationAllocationForCrossBorderShipment: Map<UUID, BigDecimal>` | 739.6 px | 0.00 px |
| `class-long-identifier` | `processBatch(batchIdentifier: String, …): List<ReconciliationDiscrepancy>` | 1106.4 px | 0.00 px |
| `activity-long-labels` | action / decision / two edge labels / two actions | 196.6 – 527.6 px | 0.00 px |

Artifacts: `artifacts-containment/` (pre-fix SVGs after the pass, their PDFs and PNG
renders, plus a wrapped-label demo) and `artifacts-long-labels/`.

### Editor canvas

The visual editor draws fixed-size shapes itself. Class members were rendered untruncated
inside a 160 px class box, and the other labels were cut by *character count*
(`label.length > 22 ? … + '…'`), which overflows for wide glyphs and wastes space for narrow
ones. `frontend/src/lib/fitText.ts` now ellipsizes by measured pixel width, used for class
names, class members and the activity action / decision / note labels.

### Files

```text
backend/app/svg_text.py                  text containment pass (new)
backend/app/export.py                    applied before svg2pdf / svg2png
backend/tests/test_svg_text.py           12 tests (squeeze, wrap, ellipsis, clip, export path)
frontend/src/lib/fitText.ts              measured width ellipsizing for the editor (new)
frontend/src/lib/fitText.test.ts         8 tests
frontend/src/components/visual/ClassCanvas.tsx     class name + member labels
frontend/src/components/visual/ActivityCanvas.tsx  action / decision / note labels
docs/repro/pdf-text-overflow/class-long-identifier.puml    long-label fixtures (new)
docs/repro/pdf-text-overflow/activity-long-labels.puml
docs/repro/pdf-text-overflow/artifacts-containment/        before/after PDFs + PNGs
docs/repro/pdf-text-overflow/artifacts-long-labels/        fixtures exported by the app
```


## 12. Regression tests and end-to-end verification

`backend/tests/test_pdf_containment.py` locks the fix in. It checks containment twice, from
two independent directions, on every reproduction case from §4 and §11:

1. **Layout model** — the SVG after the containment pass, i.e. exactly what CairoSVG
   receives. Each `<text>` run's painted bounding box (cairo advance widths plus ascent and
   descent, the same measurement the pass itself trusts) must lie inside
   - the width PlantUML reserved for it in the *input* SVG (`textLength`), and
   - the bounding box of the smallest shape containing the label.
   Labels PlantUML hangs off an arrow (activity edge labels) have no owning shape; they
   are checked against the reservation only, which is the layout slot they were given.
2. **PDF text layer** — the exported PDF is read back with `pdftotext -bbox`, converted to
   CSS px and checked against the same geometry: every word must be claimed by one
   reserved label box, start inside it, end within 0.75 px of its right edge, and sit
   inside the owning node's box. A word that *starts* beyond the reservation (a severely
   overflowing label) is reported unclaimed, so the check fails instead of silently
   skipping it.

Fixtures are the real PlantUML output committed in §4/§11 (`backend/tests/fixtures/pdf_containment/README.md`
records provenance and regeneration):

| fixture | case |
| --- | --- |
| `class-paper-docs-preset` | class with long attributes/methods, "Paper Docs" font preset |
| `class-matrix-green-preset` | class with long members, "Matrix Green" (monospace) preset |
| `activity-matrix-green-preset` | activity action, decision and edge labels, monospace preset |
| `class-long-name-and-members` | long class name plus long attribute/method signatures |
| `activity-long-action-decision-edge` | long action, long decision text, two long edge labels |
| `class-default`, `activity-default` | short labels, golden snapshot |

| test | what it prevents |
| --- | --- |
| `test_labels_paint_inside_their_nodes` (7) | a fitted or already-fitting label leaving its shape |
| `test_pre_fix_fixtures_really_reproduce_the_overflow` (3) | the fixtures silently ceasing to reproduce the bug |
| `test_exported_pdf_keeps_text_inside_nodes` (7) | a regression that only shows up after rasterisation |
| `test_pdf_check_detects_the_pre_fix_overflow` (3) | the PDF check becoming vacuous |
| `test_wrapped_label_keeps_every_line_inside_its_node` | a wrapped label's lower lines leaving the shape |
| `test_short_label_geometry_matches_the_golden_snapshot` | unintended size/metric drift on short labels |

The two `detects_the_pre_fix_overflow` tests are the proof the suite has teeth: they run
the same checkers against the pre-fix input (and, for the PDF, with `contain_text` patched
back to a pass-through) and require a non-empty violation list. Measured on that path:

| fixture | overrun past the reserved box | past the owning node's right edge |
| --- | --- | --- |
| `class-paper-docs-preset` | 19.11 px | 9.98 px |
| `class-matrix-green-preset` | 40.63 px (2 words start past the box) | 16.30 px |
| `activity-matrix-green-preset` | 40.18 px (3 words start past the box) | 11.04 px |

The same measurement on the fixed path (see below) is 0 violation.

### Golden snapshot

`short-label-golden.json` records, per short-label fixture, the page size PlantUML chose
and every label's position, font size, reserved width and cairo painted width. It also
stores a fixed-string font probe: if the host resolves a different face than the runtime
image, the test skips with the probe values rather than reporting a bogus diff. This is
what catches "the fix made short labels one pixel bigger" and "a preset changed the page
size" without pinning a whole PDF.

### Manual export check

All five reproduction diagrams plus the two default controls were exported through the
real app path (Java + PlantUML, then the containment pass and CairoSVG), the PDFs were
rasterised at 150 dpi with `pdftoppm`, and the images were inspected: every class member,
action, decision, edge label and title ends inside its border, nothing is clipped at the
page edge, and no two labels collide. The text layer agrees with the eye — 0 violations,
worst ink 0.01 px past the reserved edge (coordinate rounding) and 6–10 px inside the
node's right border:

| fixture | labels | words in PDF | worst past reservation | worst past node border |
| --- | --- | --- | --- | --- |
| `class-paper-serif` | 5 | 15 | +0.01 px | −5.99 px |
| `class-mono-courier` | 4 | 13 | 0.00 px | −6.00 px |
| `activity-mono-courier` | 6 | 37 | +0.01 px | −10.00 px |
| `class-long-identifier` | 3 | 11 | 0.00 px | −6.00 px |
| `activity-long-labels` | 6 | 55 | +0.01 px | −9.99 px |
| `class-default` | 5 | 15 | +0.01 px | −5.99 px |
| `activity-default` | 6 | 37 | +0.01 px | −10.00 px |

CI installs `poppler-utils` and `fonts-dejavu-core` in the backend job, so the PDF half of
the suite runs there too; locally both PDF tests skip with an explicit reason when
`pdftotext` is missing.

The rasterised pages inspected above are committed under
`docs/repro/pdf-text-overflow/artifacts-verify/` (`<fixture>.pdf-raster.png`, 150 dpi from
the exported PDF, so the check can be repeated by eye without re-running the stack).

## 13. Live deployment and post-deploy verification

The fix only reaches users once the image is rebuilt — the running containers were still
on the pre-fix build. On 2026-12-03 all three environments were rebuilt and restarted
(`docker compose -f docker-compose.host.yml up -d --build`,
`docker compose -f docker-compose.staging.yml build && … up -d`); live and both staging
containers report `{"ok":"true"}` on `/api/health`, and the live image contains
`app/svg_text.py` and `app/fonts.py`.

The seven fixtures were then exported **through the deployed live container**
(`measure_overflow.py` with `PLANTPAD_CONTAINER=plantpad`) and their PDF text layers
measured with `pdftotext -bbox`:

| metric | result |
| --- | --- |
| diagrams | 7 |
| labels measured | 29 |
| drawn vs reserved width | ±0.0 % on every label |
| worst distance past the node border | **−6.0 px** (inside, none positive) |
| labels clipped at the page edge | 0 |

That is the same result the pre-deploy tests asserted, so the image that now serves
plantpad.dreamsasi.de paints every label inside its shape. `class-mono-courier`, which
previously ran off the page (799 px wide, tail cut), now exports a 939 px page with the
full method signature 6 px inside the border.
