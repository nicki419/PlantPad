# PDF export at 1:1 diagram size

Status: implemented as the `pdf-1to1` export mode. The code is
`backend/app/svg_pdf.py` plus the `pdf-1to1` branch in `backend/app/export.py`.

The regular **PDF document** mode keeps PlantPad's historical page behaviour.
The **PDF (1:1 diagram size)** mode answers a different question: *give me a PDF
whose page is the diagram and nothing else*. It exports through PlantUML's SVG
output and paints that SVG onto a **vector** PDF page whose width and height are
exactly the diagram's width and height. There is no paper size, no margin and no
fit-to-page scaling.

## Where to find it

| Surface | How to use it |
| --- | --- |
| Export Studio | Open **Export**, choose **PDF (1:1 diagram size)**, then **Export**. The header's export submenu lists the same modes. |
| HTTP API | `POST /api/export/pdf-1to1` with the same JSON body as the other modes: `{source, filename, options, global_style}`. The response is `application/pdf`. |

The repository ships no CLI, so Export Studio and the API are the two
user-facing entry points.

## How the page size is computed

PlantUML runs with `-tsvg`, then CairoSVG paints the result at 72 DPI. One SVG
pixel therefore becomes one PDF point, and the page box is set from the SVG's
own intrinsic size:

| SVG unit | PDF points |
| --- | --- |
| `px` (also written without a unit) | 1 |
| `pt` | 1 |
| `pc` | 12 |
| `in` | 72 |
| `cm` | 72 / 2.54 |
| `mm` | 72 / 25.4 |

If both `width` and `height` resolve to positive lengths, those are used. If
either is missing, percentage-based, or invalid, the `viewBox` width and height
are used instead (its origin is preserved). If neither yields a size, the
export fails with HTTP 422 and the detail `SVG has no intrinsic size`.

Examples:

- A sequence diagram whose SVG says `width="115px" height="122px"` becomes a
  single-page PDF with a 115 × 122 pt media box.
- A viewBox-only SVG (`viewBox="0 0 400 200"`) becomes a 400 × 200 pt page.
- `width="100mm" height="50mm"` becomes 283.46 × 141.73 pt.

The assumption is deliberately **72 DPI, not the CSS 96 DPI** of a browser
preview, so the numbers in the SVG's `width`/`height` (or `viewBox`) appear
unchanged as PDF points.

## What ends up in the PDF

- **Vector output.** Shapes, lines and text are painted as PDF drawing
  operations and embedded fonts; ordinary diagrams produce no raster image
  objects. Text stays selectable and searchable.
- **One page per diagram**, with the page and the drawing viewport using the
  same resolved width/height pair.
- **Repeatable bytes.** Creation and modification timestamps are cleared, so
  exporting the same diagram twice gives byte-identical PDFs — useful for
  diffing and golden-file checks.

## Caveats

- **No margins or bleed.** The page is the diagram's bounding box. Any printer
  non-printable area can clip the outermost pixels, and viewers that "fit to
  paper" will rescale the page for display.
- **72 DPI unit assumption.** A 115 px wide diagram is 115 pt (about 40.6 mm)
  wide here. A browser drawing the same SVG at CSS 96 DPI renders it 1/3
  larger physically; use the regular export modes if that is what you need.
- **CairoSVG is the renderer, not a browser.** PlantUML draws creole
  `<back:#rrggbb>` text highlights as an SVG filter that CairoSVG cannot paint.
  PlantPad first turns that filter into a background rectangle, so the
  highlights survive in PNG, PDF and 1:1 PDF exports.
- **Text fitting is the same pass as PNG and the regular PDF mode.**
  CairoSVG ignores SVG `textLength`/`lengthAdjust`, so PlantPad rewrites labels
  that are wider than the width PlantUML reserved: slight overflow is
  letter-spaced, and larger overflow is wrapped onto extra lines when the shape
  has room and ellipsized otherwise. The outcome matches the other Cairo-based
  exports, not the browser preview.
- **Input validation is strict.** The SVG must be well-formed XML with an
  `<svg>` root and must not contain a `DOCTYPE`. PlantUML error diagrams,
  malformed or empty output and SVGs without a usable size return HTTP 422 with
  a JSON `detail` instead of writing a PDF.
- **No partial files.** Conversion happens in memory; a failed export leaves
  nothing behind.
- **`options.scale` does not apply.** It is a PNG-only option; the 1:1 mode is
  fixed at the diagram's intrinsic size.

The historical **PDF document** mode keeps its previous page size (SVG pixels
× 0.75) rather than painting at 1:1.
