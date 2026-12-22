# Document export core: library audit and decision record

Date: 2026-12-22
Scope: shared document-export foundation for exporting markdown documents to
PDF, DOCX and ODP. Decision record for the libraries pinned in
`backend/requirements.txt`.

## Licensing rule

A candidate is acceptable only when it can be used for free for personal use:
open-source licences (MIT / BSD / Apache / LGPL / MPL) qualify, and a
commercial library qualifies **only** if it offers a free personal licence that
does not require payment or accept restrictive evaluation limits. Commercial
products whose free tier is an evaluation/demo (watermark, page/slide caps,
paid key required) are rejected as requiring a paid personal licence.

## Existing markdown support: audit finding

There is **no markdown parser, renderer or rendered-document model in this
repository** at the base commit for this work (`1cd66c4`):

- `backend/app/security.py` allows `.md` in `ALLOWED_EXTENSIONS`; `.md` and
  `.txt` files are stored, versioned and downloaded as plain text by
  `backend/app/workspace.py` and the MCP file tools.
- `backend/app/export.py` is the **PlantUML diagram** export pipeline
  (SVG/PNG/PDF/TikZ via PlantUML, CairoSVG and a hand-built PDF writer in
  `svg_pdf.py`). It does not parse or lay out markdown.
- A repository-wide search for `markdown`, `mistune`, `markdown-it`,
  `commonmark` and `marked` found no parser, no dependency and no rendering
  code (only the word "Markdown" in an MCP schema description and `.md`
  documentation files).
- The frontend editor is CodeMirror configured for PlantUML only.

Consequently the shared core establishes the intermediate representation that
all document exporters consume, rather than adapting an existing one:

1. **Canonical IR — markdown-it-py token stream.** `parse_markdown(source)`
   returns `list[markdown_it.token.Token]`: flat block tokens
   (`heading_open`, `paragraph_open`, `bullet_list_open`, `ordered_list_open`,
   `table_open`, `blockquote_open`, `fence`, …) where each `inline` token holds
   its nested inline tokens in `Token.children` (`text`, `strong_open`,
   `em_open`, `code_inline`, `link_open`, `image`, `softbreak`, …).
   Structure-aware exporters (DOCX, ODP) walk this token list.
2. **HTML rendering of the same parse.** `render_markdown_html(source)`
   serialises the exact same parser configuration to HTML for HTML-painting
   exporters (PDF through WeasyPrint). Raw HTML in markdown is disabled
   (`html=False`) so untrusted markdown cannot inject tags/scripts.
3. **Input document.** `Document(source, title=None, filename=None)` in
   `backend/app/document_export/core.py`; exporters receive it plus an
   `ExportContext` with a private cleaned-up temp directory.

The parser enables CommonMark plus GFM tables and strikethrough; linkify is off
(it would add `linkify-it-py` and rewrite plain text).

## Shared parser choice

| Candidate | Version | Licence | Free personal | Maintenance | Weight | Runtime | Verdict |
|---|---|---|---|---|---|---|---|
| **markdown-it-py** | 4.4.0 | MIT | Yes | Active (2026-12-16) | Pure Python; only `mdurl` | Python >=3.10; tested 3.14.9 | **Chosen** — token stream IR + HTML renderer from one config |
| markdown | 3.11.4 | BSD-3-Clause | Yes | Active (2026-11-25) | Pure Python, no runtime deps | Python >=3.11 | Not chosen — no shared token-stream API as convenient for ODP/DOCX mapping |
| mistune | 3.4.0 | BSD-3-Clause | Yes | Active (2026-10-19) | Pure Python | Python >=3.10 | Not chosen — similar capability, markdown-it-py token names are the common interchange format |

## PDF candidates

| Candidate | Version | Licence | Free personal | Maintenance | Dependency weight | Runtime fit | Verdict |
|---|---|---|---|---|---|---|---|
| **WeasyPrint** | 70.0 | BSD-3-Clause | Yes | Active (2026-09-08) | 8 Python deps (`pydyf`, `cffi`, `tinyhtml5`, `tinycss2`, `cssselect2`, `pyphen`, `Pillow`, `fonttools`) + native Pango/HarfBuzz/fontconfig | Python >=3.10; Linux; tested 3.14.9 → valid `%PDF-1.7` (7,884 bytes) | **Chosen** — best rich-markdown fidelity (tables, links, code, images, CSS page counters) from the shared HTML render |
| ReportLab | 5.2.0 | BSD (ReportLab open source) | Yes | Active (2026-12-22) | `Pillow`, `charset-normalizer`; pure Python | Python >=3.10,<4 | Viable runner-up; not chosen — markdown → Platypus flowable layout must be written by hand |
| fpdf2 | 2.9.0 | LGPL-3.0-only | Yes | Active (2026-10-29) | `Pillow`, `fonttools`; pure Python | Python >=3.11 | Not chosen — HTML/CSS support weaker for nested lists/tables; LGPL copyleft terms |
| xhtml2pdf | 0.2.29 | Apache-2.0 | Yes | Active (2026-11-23) | `reportlab`, `html5lib`, `pypdf`, `svglib`, `Pillow`, `arabic-reshaper` (+ optional fonts) | Python >=3.10 | Not chosen — limited CSS/paged-media support compared with WeasyPrint |
| pdfkit | 1.0.0 | MIT | Yes | Unmaintained (2021-11-14) | External `wkhtmltopdf` binary not in the image | Python wrapper, needs system binary | Not chosen — unmaintained wrapper around an external binary |
| PyMuPDF | 2.3 | AGPL-3.0 / Artifex commercial | Yes (AGPL) | Active (2026-12-18) | Native wheel, several deps | Python >=3.11 | Not chosen — AGPL copyleft, and it is a PDF manipulation toolkit rather than an HTML→PDF layout engine |
| Aspose.PDF for Python via .NET | 26.11.0 | Proprietary commercial | **No** — evaluation adds watermark/limits; paid key needed | Vendor release (2026-12-01) | Native .NET runtime package | Python >=3.9,<3.14 | **Rejected — licensing rule** (no free personal licence without payment) |
| Spire.PDF for Python | 12.10.0 | Proprietary commercial ("Free To Use But Restricted") | **No** — free edition is capped; full use needs paid licence | Vendor release (2026-10-12) | Native package + `plum-dispatch` | Python >=3.7 | **Rejected — licensing rule** (free tier is restricted evaluation, not a free personal licence) |

## DOCX candidates

| Candidate | Version | Licence | Free personal | Maintenance | Dependency weight | Runtime fit | Verdict |
|---|---|---|---|---|---|---|---|
| **python-docx** | 1.2.0 | MIT | Yes | Maintained (2025-06-16) | `lxml`, `typing_extensions` | Python >=3.9; tested 3.14.9 → valid ZIP/OPC (36,615 bytes) | **Chosen** — native styles, lists, tables, hyperlinks, images; direct API for token-stream mapping |
| docxtpl | 0.20.2 | LGPL-2.1-only | Yes | Active (2025-11-13) | `python-docx`, `jinja2`, `lxml` | Python >=3.7 | Not chosen — template filling tool built on python-docx; adds Jinja for no benefit here |
| htmldocx | 0.0.6 | MIT | Yes | Unmaintained (2021-08-25) | `python-docx`, `beautifulsoup4` | Python >=3.6 | Not chosen — unmaintained thin wrapper over python-docx |
| pypandoc | 1.17 | MIT (wrapper); Pandoc GPL-2.0+ | Yes | Active (2026-03-14) | Requires external Pandoc binary not in the runtime image | Python >=3.7 | Not chosen — external binary dependency and coarser style control |
| Aspose.Words for Python via .NET | 26.12.0 | Proprietary commercial | **No** — evaluation watermark/limits; paid key needed | Vendor release (2026-12-18) | Native .NET runtime package | Python >=3.6,<3.14 | **Rejected — licensing rule** |
| Spire.Doc for Python | 14.9.1 | Proprietary commercial ("Free To Use But Restricted") | **No** — free edition caps paragraphs/tables; paid licence for full use | Vendor release (2026-09-29) | Native package + `plum-dispatch` | Python >=3.7 | **Rejected — licensing rule** |

## ODP candidates

| Candidate | Version | Licence | Free personal | Maintenance | Dependency weight | Runtime fit | Verdict |
|---|---|---|---|---|---|---|---|
| **odfdo** | 3.28.0 | Apache-2.0 | Yes | Active (2026-12-05) | `lxml` (already required by python-docx) | Python >=3.11,<4; tested 3.14.9 → valid ODP zip with `mimetype` = `application/vnd.oasis.opendocument.presentation` (15,549 bytes) | **Chosen** — maintained, high-level `Document`/`DrawPage`/`Frame` API sharing lxml with python-docx |
| odfpy | 1.4.1 | Apache-2.0 or GPL-2.0 (dual) | Yes | Unmaintained (2020-01-18) | Zero runtime deps; pure Python | Python 2/3 old-style | Not chosen — lower-level API and no releases since 2020 |
| ezodf | 0.3.2 | MIT | Yes | Unmaintained (2015-12-14) | Pure Python | Old Python 2/3 code | Not chosen — unmaintained since 2015, spreadsheet-focused |
| python-pptx | 1.0.2 | MIT | Yes | Maintained (2024-08-07) | `Pillow`, `XlsxWriter`, `lxml` | Python >=3.8 | Not chosen — produces PPTX, not the required ODP format |
| LibreOffice headless (system conversion) | distro package | MPL-2.0 | Yes | Active upstream | Huge system package (~hundreds of MB) + UNO/CLI, not installed in runtime image | Linux, external binary | Not chosen as primary — heavy runtime dependency; acceptable future fallback if ODF fidelity issue appears |
| Aspose.Slides for Python via .NET | 26.12.1 | Proprietary commercial | **No** — evaluation watermark/limits; paid key needed | Vendor release (2026-12-21) | Native .NET runtime package | Python >=3.5,<3.16 | **Rejected — licensing rule** |
| Spire.Presentation for Python | 11.8.1 | Proprietary commercial ("Free To Use But Restricted") | **No** — free edition capped; paid licence for full use | Vendor release (2026-08-25) | Native package + `plum-dispatch` | Python >=3.7 | **Rejected — licensing rule** |

## Decision summary

| Format | Library | Pinned version | Licence | Personal use free? |
|---|---|---|---|---|
| Shared markdown parser / IR | markdown-it-py | 4.4.0 | MIT | Yes |
| PDF | WeasyPrint | 70.0 | BSD-3-Clause | Yes |
| DOCX | python-docx | 1.2.0 | MIT | Yes |
| ODP | odfdo | 3.28.0 | Apache-2.0 | Yes |

No dependency requiring a paid personal licence is added. The rejected
commercial candidates (Aspose.PDF/Words/Slides, Spire.PDF/Doc/Presentation)
are absent from `backend/requirements.txt` and must not be introduced by format
implementations.

The final manifest list with each direct and transitive dependency's licence is
in [document-export-dependencies.md](document-export-dependencies.md); the
end-to-end verification results are in
[document-export-verification.md](document-export-verification.md).

The ODP mapping, theme and failure modes built on odfdo are documented in
`docs/odp-export.md`.  Implementation note: odfdo's presentation template is
used for the package skeleton; paragraph, text, list and graphic styles must be
inserted as automatic styles (into `content.xml`) because LibreOffice Impress
ignores common paragraph/text/list styles in `styles.xml` for presentation
text.

## Runtime and packaging notes

- Project runtime: Python 3.13 in `Dockerfile`/CI (`backend/requirements.txt`),
  FastAPI backend; local audit interpreter Python 3.14.9. All four chosen
  packages declare Python 3.13 support and were smoke-tested on 3.14.9.
- WeasyPrint needs the Pango/HarfBuzz/fontconfig native libraries. The
  `Dockerfile` runtime stage now installs `libpango-1.0-0`,
  `libpangoft2-1.0-0`, `libharfbuzz-subset0` and `fonts-dejavu-core`
  alongside the existing PlantUML/TeX packages; CI's Ubuntu runner already has
  them.
- Transitive dependencies pulled by the pinned libraries: `mdurl` (MIT),
  `lxml` (BSD-3-Clause), `typing_extensions` (PSF-2.0), Pillow (MIT-CMU),
  fonttools (MIT), cffi (MIT), tinycss2/cssselect2 (BSD), tinyhtml5 (MIT),
  pydyf (BSD), pyphen (GPL/LGPL/MPL tri-licence), webencodings (BSD), zopfli
  (Apache-2.0), brotli (MIT), pycparser (BSD). All are free/open-source and
  permit personal use.
- `backend/app/export.py` (PlantUML diagram export) is untouched; document
  export lives in `backend/app/document_export/`.
