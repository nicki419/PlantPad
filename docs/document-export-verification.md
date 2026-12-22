# Markdown document export — end-to-end verification

Date: 2026-12-22
Scope: the combined export feature — shared markdown export core, PDF, DOCX and
ODP exporters, download API and workspace download control.

## How it was verified

Environment:

- Linux host, Python 3.14.9 with the pinned `backend/requirements.txt`
  installed (same pins as CI's Python 3.13 job). Python 3.12 with both
  `backend/requirements.txt` and `mcp_server/requirements.txt` was used for the
  MCP server suite.
- Poppler utilities (`pdfinfo`, `pdftotext`, `pdftoppm`) for PDF inspection and
  rendering.
- LibreOffice 24.2.7.2: Impress for ODP and Writer for DOCX (Writer was
  installed for this verification pass).
- Chromium (browser harness) against the built SPA served by a scratch backend
  instance with an isolated data directory.

### Automated coverage

| Test file | What it checks | Result |
| --- | --- | --- |
| `backend/tests/test_document_export_integration.py` | One rich fixture (`#`/`##`/`###` headings, nested bullets three levels deep, ordered list, blockquote, GFM table with alignment and Danish characters, fenced code block, link, data-URI PNG image) exported through `exportDocument` to all three formats. PDF: `%PDF-` magic, classic xref/trailer validation, page count, embedded image and link annotation, plus poppler `pdftotext` text layer. DOCX: `PK` magic, `testzip()`, required OPC parts, lxml XML parse, `python-docx` reopen and style/table/hyperlink/image checks, explicit cell margins. ODP: `PK` magic, `testzip()`, `mimetype` first and stored uncompressed, ODF parts and manifest entries, lxml parse, `dc:title`, title slide + content slide + `(continued)` overflow slide text, link target, `odfdo` reopen/page count. | 5 passed |
| `backend/tests/test_document_export_licensing.py` | Export pins and licence metadata in `backend/requirements.txt` / installed distributions; rejected paid vendors (Aspose, Spire) absent from manifest and environment; all export libraries import. | 3 passed |
| `backend/tests/test_document_export.py`, `…_pdf.py`, `…_docx.py`, `…_odp.py`, `…_api.py` | Unit tests for core, each exporter, and the `POST /api/documents/export` endpoint. | All passed (105 also with integration/licensing/SPA route tests) |

### Viewers

- **PDF — Poppler + browser-equivalent PDF rendering.** `pdfinfo`: 1 page,
  A4 (595.276 × 841.89 pt), Title "Quarterly Report", Producer WeasyPrint
  70.0. `pdftotext`: headings, inline bold/italic/strikethrough/code, Danish
  characters, three-level bullets, ordered list, table cells, blockquote, code
  block, link text and printed URL all present. Page rendered with `pdftoppm`
  and inspected: clean layout, header rule, table borders/header shading,
  code block, clickable link, page number `1 / 1`, no clipping or overlap.
  A separate 240×100 PNG fixture embeds at the correct aspect ratio.
- **DOCX — LibreOffice Writer 24.2.7.2.** Opened without repair prompts and
  converted to a 1-page A4 PDF. Render inspected: title + heading hierarchy,
  bold/italic/strikethrough/inline code, nested bullets (3 levels), numbered
  list, indented italic quote, 2×2 table with bold header and right-aligned
  Value column, shaded monospace code block, blue underlined hyperlink and
  embedded image (240×100 PNG visible at correct aspect ratio in a second
  document). No clipping or overlap.
- **ODP — LibreOffice Impress 24.2.7.2.** Opened without repair prompts and
  converted to a 3-page 16:9 PDF (960 × 540 pt): title slide "Quarterly
  Report" with accent bar; content slide with group labels Work/Notes, bullets
  `•`/`–`/`·` across three levels, ordered items, italic quote, table rows as
  `Name | Value` / `Æble | Grøn`, monospace code, blue link; continuation
  slide "Quarterly Report (continued)" carrying `[image: Pixel]`. No clipping
  or overlap.
- **Download UI — built SPA in Chromium.** Seeded project with the rich
  fixture and opened it in the workspace. The Markdown preview toolbar showed
  the **Format** selector (`PDF`, `DOCX`, `ODP`) and **Download** button. Each
  format was exported through the real `POST /api/documents/export` endpoint
  and saved by the browser:

  | Format | Saved file | Bytes | Header | Pending state |
  | --- | --- | --- | --- | --- |
  | PDF | `Quarterly-Report.pdf` | 25,857 | `%PDF-1.4` | `Exporting PDF…`, `aria-busy="true"` |
  | DOCX | `Quarterly-Report.docx` | 37,995 | `PK\x03\x04` | `Exporting DOCX…`, `aria-busy="true"` |
  | ODP | `Quarterly-Report.odp` | 16,597 | `PK\x03\x04` | `Exporting ODP…`, `aria-busy="true"` |

  In every case the button returned to `Download` and no error appeared. A
  simulated 500 response produced the inline message
  `Export failed: Simulated export failure`; the control returned to its idle
  state and a retry succeeded and cleared the message.

### Defects found and fixed

- **DOCX table cells sat flush against the table borders in LibreOffice
  Writer.** The exporter now writes explicit `w:tblCellMar` margins (0.19 cm
  left/right, 40 twips top/bottom) into both the table properties and the
  `Table Grid` style; the integration test asserts the table-level margins.
  Re-rendered: readable padding on all sides, no clipping.

### Remaining observations (no blocking defects)

Recorded as follow-up notes rather than changed in the integration pass:

1. **DOCX spacing after a table** — a code block immediately following a table
   sits close to the table's bottom border; the shaded code paragraph also has
   no inner padding on its left edge. Content stays legible with no overlap.
2. **ODP table and image degradation** — tables become pipe-joined bullet rows
   and images become `[image: alt]` text placeholders by design (documented in
   `docs/odp-export.md`), not a rendering defect.
3. **ODP slide whitespace** — short decks leave a large empty lower area on
   each 16:9 slide; this is the minimal theme's intended layout.
4. **Fixture image size** — the 1×1 PNG in the integration fixture is a
   deliberate tiny placeholder and appears as a speck in PDF/DOCX renders; the
   separate 240×100 PNG check confirms real image sizing and placement.
5. **Remote images** — PDF embeds `data:` and reachable `http(s)` images (and
   skips unavailable ones); DOCX embeds `data:` URIs / `base_dir` files and
   shows an unavailable placeholder for remote URLs; ODP never fetches images
   and emits `[image: alt]`. This matches the documented rules.

### Dependency licences

Final manifest list and per-package licences:
[document-export-dependencies.md](document-export-dependencies.md). Direct
export libraries are `markdown-it-py` 4.4.0 (MIT), `weasyprint` 70.0
(BSD-3-Clause), `python-docx` 1.2.0 (MIT) and `odfdo` 3.28.0 (Apache-2.0);
every transitive dependency is under a free/open-source licence (including
tri-licensed `Pyphen`, usable under MPL/LGPL). The paid Aspose and Spire
packages are absent and guarded by a test.

### Suites

- Backend: `516 passed, 78 skipped` (`pytest -q` in `backend/`, with
  `FONTCONFIG_FILE=tests/fontconfig-runtime.conf`).
- Frontend: `26 passed` test files / `201 passed` tests; `npm run lint` 0
  errors / 3 pre-existing warnings; `npm run build` clean.
- MCP server: `191 passed` (Python 3.12, backend + MCP requirements).
