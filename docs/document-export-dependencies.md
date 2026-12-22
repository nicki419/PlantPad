# Document export dependencies and licences

Licensing rule: every dependency used by the markdown document export feature
must be free for personal use. Open-source licences qualify; a commercial
product qualifies only when it offers a free personal licence without payment
or evaluation limits. The library selection itself, including the rejected
paid candidates (Aspose, Spire), is recorded in
[document-export-libraries.md](document-export-libraries.md).

This page is the verification list for the final manifest
(`backend/requirements.txt`). Versions are the pinned versions from that file,
as resolved and inspected with `importlib.metadata` in the runtime environment.

## Direct export dependencies

| Dependency | Pinned version | Used for | Licence | Free for personal use |
| --- | --- | --- | --- | --- |
| `markdown-it-py` | 4.4.0 | shared markdown parser and HTML renderer | MIT | Yes |
| `weasyprint` | 70.0 | PDF | BSD-3-Clause | Yes |
| `python-docx` | 1.2.0 | DOCX | MIT | Yes |
| `odfdo` | 3.28.0 | ODP | Apache-2.0 | Yes |

## Transitive dependencies pulled in by the export libraries

| Dependency | Required by | Licence | Free for personal use |
| --- | --- | --- | --- |
| `mdurl` | markdown-it-py | MIT | Yes |
| `pydyf` | WeasyPrint | BSD-3-Clause | Yes |
| `cffi`, `pycparser` | WeasyPrint (`cffi`) | MIT-0 / BSD-3-Clause | Yes |
| `tinyhtml5` | WeasyPrint | MIT | Yes |
| `tinycss2`, `cssselect2`, `webencodings` | WeasyPrint | BSD-3-Clause | Yes |
| `Pyphen` | WeasyPrint | MPL-1.1 / LGPL-2.1-or-later / GPL-2.0-or-later (tri-licensed, choose any) | Yes |
| `Pillow` | WeasyPrint | MIT-CMU | Yes |
| `fonttools` (+ `brotli` WOFF extra) | WeasyPrint | MIT | Yes |
| `typing_extensions` | python-docx | PSF-2.0 | Yes |
| `lxml` | python-docx, odfdo | BSD-3-Clause | Yes |

Every entry is an open-source licence that permits free personal use. The
tri-licensed `Pyphen` can be used under MPL-1.1 or LGPL-2.1-or-later if the
GPL-2.0-or-later option is not wanted.

## Paid-licence candidates

The paid commercial candidates evaluated and rejected during the audit —
Aspose.PDF / Aspose.Words / Aspose.Slides and Spire.PDF / Spire.Doc /
Spire.Presentation — are **not** in `backend/requirements.txt` and are not
installed in the runtime environment. Their free tiers are evaluation
editions with watermarks/caps, not a free personal licence.

## Automated check

`backend/tests/test_document_export_licensing.py` guards this list: it checks
that the four export pins are present with the expected licence metadata, that
they are open-source/free for personal use, and that the rejected commercial
packages are absent from the manifest and the environment.
