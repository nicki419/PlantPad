# ODP export: slide mapping, theme, library and failure modes

This document is the specification for `exportDocument(doc, 'odp')` /
`export_document(doc, 'odp')`.  The implementation lives in
`backend/app/document_export/odp.py` and follows the rules below; change this
file first when changing the mapping.

## Entry point and result

`exportDocument(doc, 'odp')` is the shared export core
(`backend/app/document_export/core.py`).  `doc` may be:

* a markdown string,
* a `Document(source, title=None, filename=None)`, or
* a mapping `{"source": "...", "title": "...", "filename": "..."}`.

The core normalises the input, calls `export_odp(document, context)`, and wraps
the bytes in an `ExportResult`:

| Field | Value |
| --- | --- |
| `content` | the complete `.odp` ZIP package bytes |
| `filename` | sanitised download filename ending in `.odp` (title, then filename, then first heading, then `document.odp`) |
| `media_type` | `application/vnd.oasis.opendocument.presentation` |
| `format` | `odp` |
| `title` | `document.title` (may be `None`) |

The package contains, in order: `mimetype` (stored uncompressed, first entry,
no extra field), `content.xml`, `meta.xml`, `settings.xml`, `styles.xml`,
`Configurations2/…`, `Thumbnails/thumbnail.png`, `META-INF/manifest.xml`.
`meta.xml` carries `dc:title` from the document title (falling back to the
first heading or the first slide title).

## Markdown to slides mapping

1. **Title slide.** When `document.title` is non-empty, the first slide is a
   title slide showing that title.  If the markdown also starts with a `#`
   heading with the same text, both the title slide and that heading's content
   slide are emitted (the title slide always wins when a title is supplied).
   With a title and no markdown content, the deck is just the title slide.
2. **Top-level headings (`#`).** Each `#` heading starts a new slide and its
   text is the slide title.  Inline markup in the heading is stripped to plain
   text.  Consecutive `#` headings with no content in between still produce
   title-only slides.  An empty heading title renders as `Untitled`.
3. **Sub-headings (`##`, `###`, …).** Sub-headings do not start a new slide;
   they become bold group labels in the current slide (`##` 20pt, deeper 18pt).
   A group label is never left alone at the bottom of a slide: if the label and
   at least one line of the following block cannot both fit, the label moves to
   the continuation slide together with that content.
4. **Unordered lists (`-`, `*`, `+`).** Items become bullet points in a real
   ODF `text:list` using the `PP-List` style.  Nesting maps to list levels
   (indent 0.75cm / 1.35cm / 1.95cm, bullet `•` / `–` / `·`, font 18pt / 16pt
   / 14pt); nesting is capped at three levels.
5. **Ordered lists (`1.`, `1)`).** Items become indented paragraphs whose
   literal number prefix (`1.`, `2.`, …) is preserved as text; numbering is
   taken from the markdown list (`start` attribute is honoured) and is not
   recomputed across interrupted lists.  Nested ordered items get deeper
   indents and smaller sizes.
6. **Plain paragraphs.** A paragraph outside a list, heading or blockquote
   becomes a top-level bullet point on the current slide.  Task list markers
   `[ ]` / `[x]` are rendered as `☐` / `☑`.
7. **Code blocks.** Fenced (``` or ~~~) and indented code blocks become
   monospace paragraphs (`PP-Code`, DejaVu Sans Mono 10.5pt), one paragraph per
   source line, preserving leading indentation and repeated spaces.  Lines
   longer than 100 characters are hard-wrapped into chunks of at most 100
   characters.  The fence language tag is ignored.
8. **Blockquotes.** Paragraphs inside `>` become indented italic paragraphs
   (`PP-Quote`, 17pt, `#4B5563`).  Consecutive source lines in one quoted
   paragraph are joined with spaces.
9. **Content before the first `#` heading.** It belongs to an implicit first
   slide after the title slide (if any).  Its title is `Overview`; if the
   document has no headings at all and no title, the single implicit slide is
   titled `Slide 1`.
10. **Document with no headings.** All content is laid out on the implicit
    slide (`Overview` when a title slide was emitted, otherwise `Slide 1`) and
    split onto continuation slides if it overflows.  This is valid, not an
    error.
11. **Inline formatting.** `**bold**`, `*italic*`, `` `code` ``,
    `~~strikethrough~~` and `[label](url)` links are kept as ODF text spans
    (`PP-Bold`, `PP-Italic`, `PP-CodeInline`, `PP-Strike`, `PP-Link`).  Links
    keep only `http:`, `https:` and `mailto:` targets; any other target (for
    example `javascript:`) renders as plain label text.  Raw HTML tags are
    stripped to their text.
12. **Unsupported constructs degrade, they never abort the export.**
    - Markdown tables become one bullet per row, cells joined with ` | `
      (header row included; the separator row is dropped).
    - Images (`![alt](url)`) become `[image: alt]` text (`[image]` when alt is
      empty); image data is never fetched or embedded.
    - Horizontal rules (`---`, `***`, `___`) are ignored.
    - Raw HTML blocks are treated as plain text with tags stripped.
    - An unclosed fenced code block runs to the end of the document (parser
      behaviour).
13. **Overflow and continuation slides.** Body capacity is
    `SLIDE_CAPACITY = 16` units, where one unit is one 18pt body line.
    - A bullet/numbered/plain paragraph costs its wrapped line count at
      84 / 94 / 107 characters per line for levels 0 / 1 / 2.
    - A group label costs 1.25 units plus its wrapped line count at 70 / 78
      characters per line.
    - A quote costs 0.95 × wrapped line count at 82 characters per line.
    - A code block costs 0.6 × number of lines.
    When the next block does not fit, the current slide is finished and the
    block continues on a slide titled `<original title> (continued)`.  Every
    continuation slide repeats the same title plus ` (continued)`.  A single
    oversized bullet, paragraph or quote is split at word boundaries (hard
    split for unbroken words); an oversized code block is split by lines
    (26 lines per slide).  Split bullet/quote chunks are emitted as plain text
    bullets on their continuation slides.

## Theme

* **Page:** 16:9, 33.867cm × 19.05cm, white background, no page border, no
  footer or page numbers.
* **Fonts:** DejaVu Sans for titles, labels, body and quotes; DejaVu Sans Mono
  for code.  Both are installed by `fonts-dejavu-core` in the runtime image
  (Arial is also declared by the template as a fallback).
* **Title slide:** 36pt bold title `#1F2937` at 1.8cm from the left, 5.0cm
  from the top (30.267cm × 4.0cm frame), with a 3.5cm × 0.18cm accent bar
  `#2563EB` at 1.8cm / 9.6cm.
* **Content slides:** 28pt bold title `#1F2937` at 1.5cm / 0.8cm (22pt when
  the title is longer than 60 characters), a 2.8cm × 0.14cm `#2563EB` accent
  bar at 1.5cm / 2.95cm, and a body frame at 1.5cm / 3.5cm sized
  30.867cm × 14.6cm.
* **Body:** bullets 18pt / 16pt / 14pt by level; group labels 20pt bold (`##`)
  and 18pt bold (deeper); ordered items 18pt / 16pt / 14pt with 0.9cm / 1.5cm
  / 2.1cm left margins; quotes 17pt italic `#4B5563` with 0.8cm left margin;
  code 10.5pt monospace `#111827` with 110% line height; body line height
  115% with 0.15cm paragraph spacing.

## Failure modes and limits

| Situation | Behaviour |
| --- | --- |
| Empty document (no title and no non-whitespace markdown) | raises `EmptyDocumentError` (a `DocumentExportError` and `ValueError`), `format="odp"`, message `Cannot export an empty document: add a title or some markdown content.` |
| Title with empty markdown | valid: one title slide |
| No headings | valid: implicit `Overview` / `Slide 1` slide(s) |
| Very long slide | split across `<title> (continued)` slides; oversized single blocks are split too |
| Oversized input | markdown source over `MAX_MARKDOWN_CHARS = 200,000` characters raises `ExportTooLargeError`; more than `MAX_SLIDES = 500` slides raises `ExportTooLargeError` |
| Unsupported constructs | degrade per mapping rule 12; never raise |
| Unknown format / invalid document | handled by the shared core (`UnsupportedFormatError` / `InvalidDocumentError`) |
| Unexpected library failure | wrapped in `DocumentExportError(..., format="odp")` with a clear message |

`EmptyDocumentError` is exported from `app.document_export.odp`.

## Library decision record

The shared core's licence audit (`docs/document-export-libraries.md`) evaluated
ODP candidates on 2026-12-22 and pinned **odfdo 3.28.0** (Apache-2.0, free for
personal and commercial use) in `backend/requirements.txt`.  Summary of the
ODP decision:

| Candidate | Licence | Free personal | Verdict |
| --- | --- | --- | --- |
| **odfdo 3.28.0** | Apache-2.0 | Yes | **Chosen** — maintained, high-level `Document`/`DrawPage`/`Frame`/`List` API, shares `lxml` with python-docx |
| odfpy 1.4.1 | Apache-2.0 / GPL-2.0 | Yes | Not chosen — lower-level API, no release since 2020 |
| ezodf 0.3.2 | MIT | Yes | Not chosen — unmaintained since 2015, spreadsheet-focused |
| python-pptx 1.0.2 | MIT | Yes | Not chosen — produces PPTX, not ODP |
| LibreOffice headless conversion | MPL-2.0 | Yes | Not chosen as primary — heavy external runtime; acceptable future fallback |
| Aspose.Slides for Python via .NET | Proprietary commercial | **No** (evaluation watermark/limits, paid key) | Rejected by the licensing rule |
| Spire.Presentation for Python | Proprietary commercial | **No** (free edition capped, paid licence) | Rejected by the licensing rule |

No new dependency is introduced by this task: `odfdo==3.28.0` and
`markdown-it-py==4.4.0` were already added with the shared export core and are
recorded in `backend/requirements.txt` and `docs/document-export-libraries.md`.

## Implementation notes

* `odfdo.Document.new("presentation")` supplies a valid ODP template (package
  layout, manifest, settings, master pages).  The template's sample page is
  removed and our own 16:9 page-layout/master-page (`PlantPadPageLayout` /
  `PlantPadMaster`) plus styles are added.
* Paragraph, text, list and graphic styles are inserted as **automatic styles**
  (`doc.insert_style(style, automatic=True)` → `content.xml`).  LibreOffice
  Impress ignores common paragraph/text/list styles defined in `styles.xml`
  for presentation text (they are silently dropped on load), while automatic
  styles apply.  Page-layout, master-page and font-face declarations stay in
  `styles.xml`.
* The mapping is built from the shared markdown-it-py token stream
  (`app.document_export.markdown.parse_markdown`), so ODP agrees with the other
  exporters on what a heading, list, table or code block is.

## Tests

`backend/tests/test_document_export_odp.py` covers:

* package structure (`mimetype` first/stored, required parts, well-formed XML),
  theme styles, 16:9 page layout and `dc:title` metadata;
* a multi-heading document: title slide, one slide per `#`, group labels,
  nested bullet lists, ordered items, quote, code block, table/image/HTML
  degradation, inline formatting and unsafe-link stripping;
* documents with no headings and with content before the first heading;
* the empty document error, title-only document, and oversized-input errors;
* overflow: bullet lists, one oversized paragraph and a 60-line code block
  split across `<title> (continued)` slides; orphan-label prevention;
* a LibreOffice smoke test (skipped when `soffice` is absent) that converts the
  exported `.odp` to PDF and checks the page count matches the slide count,
  proving the package opens in Impress without repair prompts.
