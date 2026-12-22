"""Verify the document-export dependency manifest stays free for personal use.

Complements the decision record in ``docs/document-export-libraries.md`` and
the final licence list in ``docs/document-export-dependencies.md``.
"""

from __future__ import annotations

from importlib import metadata
from pathlib import Path
import re

REQUIREMENTS = Path(__file__).resolve().parents[1] / "requirements.txt"

# Direct export dependencies: pinned version and the licence token expected in
# the package metadata (License-Expression, License or Trove classifier).
EXPORT_DEPENDENCIES = {
    "markdown-it-py": ("4.4.0", ("MIT",)),
    "weasyprint": ("70.0", ("BSD",)),
    "python-docx": ("1.2.0", ("MIT",)),
    "odfdo": ("3.28.0", ("Apache",)),
}

FORBIDDEN_VENDOR_PREFIXES = ("aspose", "spire")
FREE_LICENCE_TOKENS = ("MIT", "BSD", "Apache", "PSF", "LGPL", "MPL")


def _pins() -> dict[str, str]:
    pins = {}
    for line in REQUIREMENTS.read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if not line or "==" not in line:
            continue
        name, version = line.split("==", 1)
        pins[re.sub(r"[-_.]+", "-", name).lower()] = version
    return pins


def _licence_text(dist: metadata.Distribution) -> str:
    md = dist.metadata
    parts = [
        md.get("License-Expression") or "",
        md.get("License") or "",
        *[c.split(" :: ")[-1] for c in md.get_all("Classifier") or [] if c.startswith("License")],
    ]
    return " ".join(parts)


def test_export_dependencies_are_pinned_and_free_for_personal_use():
    pins = _pins()
    for name, (version, expected_tokens) in EXPORT_DEPENDENCIES.items():
        normalized = re.sub(r"[-_.]+", "-", name).lower()
        assert pins.get(normalized) == version, f"{name} must be pinned to {version}"
        dist = metadata.distribution(name)
        assert dist.version == version
        licence = _licence_text(dist)
        assert any(token in licence for token in expected_tokens), (
            f"{name} metadata does not declare an expected open-source licence: {licence!r}"
        )
        assert any(token in licence for token in FREE_LICENCE_TOKENS), (
            f"{name} is not under a licence free for personal use: {licence!r}"
        )


def test_no_paid_commercial_export_vendor_in_manifest_or_environment():
    pins = _pins()
    for name in pins:
        assert not name.startswith(FORBIDDEN_VENDOR_PREFIXES), f"forbidden paid dependency pinned: {name}"

    installed = {
        re.sub(r"[-_.]+", "-", dist.metadata["Name"]).lower()
        for dist in metadata.distributions()
        if dist.metadata["Name"]
    }
    offending = sorted(name for name in installed if name.startswith(FORBIDDEN_VENDOR_PREFIXES))
    assert offending == [], f"paid export packages installed: {offending}"


def test_export_packages_import_from_the_runtime_environment():
    import docx  # noqa: F401  python-docx
    import markdown_it  # noqa: F401
    import odfdo  # noqa: F401
    import weasyprint  # noqa: F401
