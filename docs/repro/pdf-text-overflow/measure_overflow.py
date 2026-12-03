#!/usr/bin/env python3
"""Reproduce and measure the PDF text-overflow bug.

What it does
------------
1. Runs every *.puml in this directory through the real export code path
   (app.export.export_diagram inside the running PlantPad container), producing the
   same PDF and SVG the app hands to the user. Output lands in ./artifacts/.
2. Measures, per label:
     reserved - the width PlantUML/Java reserved for it: the textLength attribute of
                the SVG <text> element. This is also the width the exported SVG
                forces in a browser (lengthAdjust="spacing").
     drawn    - the width cairo/CairoSVG actually paints into the PDF, read back from
                the PDF text layer with pdftotext -bbox (pt * 4/3 = CSS px).
     border   - right edge of the shape that contains the label (from the SVG).
     over     - (label x + drawn) - border, i.e. how far the drawn text runs past the
                shape's right edge. Positive = text is outside the box.
   A label whose drawn text reaches the page edge is marked "CLIPPED": the glyphs
   beyond the page are not painted at all.

Requirements
------------
* the PlantPad image built from this repo, running as $PLANTPAD_CONTAINER
  (default: plantpad) - it carries java, plantuml.jar and cairosvg
* poppler-utils on the host (pdftotext, pdffonts)
* docker CLI access

Usage
-----
    python3 docs/repro/pdf-text-overflow/measure_overflow.py
    python3 docs/repro/pdf-text-overflow/measure_overflow.py class-*.puml
"""
from __future__ import annotations

import html
import os
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

NS = '{http://www.w3.org/2000/svg}'
CONTAINER = os.environ.get('PLANTPAD_CONTAINER', 'plantpad')
HERE = Path(__file__).resolve().parent
ARTIFACTS = HERE / 'artifacts'
PT_TO_PX = 4 / 3    # cairosvg maps 1 CSS px to 0.75 pt

EXPORT_SCRIPT = """\
import sys
from pathlib import Path
from app.export import export_diagram
from app.models import ExportRequest

name = sys.argv[1]
work = Path('/tmp/pdf-overflow-repro')
source = (work / f'{name}.puml').read_text(encoding='utf-8')
payload = ExportRequest(source=source, filename=name)
(work / f'{name}.pdf').write_bytes(export_diagram(payload, 'pdf').content)
(work / f'{name}.svg').write_bytes(export_diagram(payload, 'svg').content)
print('ok')
"""


def docker(*args: str, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(['docker', *args], capture_output=True, text=True, check=check)


def export(name: str, puml: Path) -> tuple[Path, Path]:
    docker('exec', CONTAINER, 'mkdir', '-p', '/tmp/pdf-overflow-repro')
    docker('cp', str(puml), f'{CONTAINER}:/tmp/pdf-overflow-repro/{name}.puml')
    with tempfile.TemporaryDirectory() as tmp:
        script = Path(tmp) / 'export.py'
        script.write_text(EXPORT_SCRIPT, encoding='utf-8')
        docker('cp', str(script), f'{CONTAINER}:/tmp/pdf-overflow-repro/export.py')
    result = docker('exec', '-w', '/app', CONTAINER, 'env', 'PYTHONPATH=/app',
                    'python3', '/tmp/pdf-overflow-repro/export.py', name, check=False)
    if result.returncode != 0:
        raise SystemExit(f'{name}: export failed\n{result.stdout}\n{result.stderr}')
    ARTIFACTS.mkdir(exist_ok=True)
    pdf, svg = ARTIFACTS / f'{name}.pdf', ARTIFACTS / f'{name}.svg'
    docker('cp', f'{CONTAINER}:/tmp/pdf-overflow-repro/{name}.pdf', str(pdf))
    docker('cp', f'{CONTAINER}:/tmp/pdf-overflow-repro/{name}.svg', str(svg))
    return pdf, svg


def svg_geometry(svg: Path):
    root = ET.fromstring(svg.read_text(encoding='utf-8'))
    box = root.get('viewBox', '').split()
    page_w = float(box[2]) if len(box) == 4 else 0.0
    shapes, texts = [], []
    for el in root.iter():
        tag = el.tag.replace(NS, '')
        a = el.attrib
        try:
            if tag == 'rect':
                x, y = float(a.get('x', 0)), float(a.get('y', 0))
                w, h = float(a.get('width', 0)), float(a.get('height', 0))
                shapes.append((x, y, x + w, y + h))
            elif tag == 'ellipse':
                cx, cy = float(a.get('cx', 0)), float(a.get('cy', 0))
                rx, ry = float(a.get('rx', 0)), float(a.get('ry', 0))
                shapes.append((cx - rx, cy - ry, cx + rx, cy + ry))
            elif tag == 'polygon' and a.get('points'):
                nums = [float(n) for n in re.findall(r'-?\d+\.?\d*', a['points'])]
                shapes.append((min(nums[0::2]), min(nums[1::2]), max(nums[0::2]), max(nums[1::2])))
        except (TypeError, ValueError):
            continue
        if tag == 'text' and a.get('textLength'):
            texts.append({
                'text': html.unescape(el.text or ''),
                'x': float(a.get('x', 0)),
                'y': float(a.get('y', 0)),
                'reserved': float(a['textLength']),
                'size': float(a.get('font-size') or 14),
            })
    # the full-page background rect is not a container
    shapes = [s for s in shapes if not (s[2] - s[0] >= page_w - 1)]
    return page_w, shapes, texts


def pdf_words(pdf: Path) -> list[tuple[float, float, float]]:
    """[(baseline px, xMin px, xMax px)] for every word in the PDF text layer."""
    out = subprocess.run(['pdftotext', '-bbox', str(pdf), '-'],
                         capture_output=True, text=True, check=True).stdout
    words = []
    for m in re.finditer(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">', out):
        xmin, _ymin, xmax, ymax = (float(v) * PT_TO_PX for v in m.groups())
        words.append((ymax, xmin, xmax))
    return words


def label_extent(words, text) -> float | None:
    """Right edge (px) of the word run belonging to this label, or None."""
    tol = max(2.0, text['size'] * 0.25)
    row = sorted((w for w in words if abs(w[0] - text['y']) <= tol), key=lambda w: w[1])
    if not row:
        return None
    start = min(row, key=lambda w: abs(w[1] - (text['x'] - 1.0)))
    if abs(start[1] - text['x']) > 3.0:
        return None
    right = start[2]
    for word in row:
        if word[1] < right:
            continue
        if word[1] - right > max(6.0, text['size'] * 0.8):   # gap: next label
            break
        right = max(right, word[2])
    return right


def pdf_faces(pdf: Path) -> str:
    out = subprocess.run(['pdffonts', str(pdf)], capture_output=True, text=True, check=True).stdout
    faces = [line.split()[0].split('+')[-1] for line in out.splitlines()[2:] if line.strip()]
    return ', '.join(faces) or '(none)'


def measure(name: str, pdf: Path, svg: Path) -> list[str]:
    page_w, shapes, texts = svg_geometry(svg)
    words = pdf_words(pdf)
    lines = [f'== {name}   PDF embedded font: {pdf_faces(pdf)}   page width: {page_w:.0f}px']
    lines.append(f'   {"label":52} {"reserved":>8} {"drawn":>8} {"delta":>7} {"border":>7} {"over":>8}')
    for t in texts:
        inside = [s for s in shapes if s[0] - 0.5 <= t['x'] <= s[2] - 1.5
                  and s[1] - 0.5 <= t['y'] <= s[3] + 0.5]
        container = min(inside, key=lambda s: (s[2] - s[0]) * (s[3] - s[1])) if inside else None
        border = container[2] if container else None
        right = label_extent(words, t)
        drawn = (right - t['x']) if right else None
        delta = f'{100 * (drawn - t["reserved"]) / t["reserved"]:+.1f}%' if drawn else '-'
        over = '-'
        if drawn and border is not None:
            over = f'{t["x"] + drawn - border:+.1f}'
            if t['x'] + drawn >= page_w - 1.0 and over[0] == '+':
                over += ' CLIPPED'
        label = t['text'][:50].ljust(52)
        lines.append(f'   {label} {t["reserved"]:8.1f} {drawn or 0:8.1f} {delta:>7} '
                     f'{border if border is not None else 0:7.1f} {over:>8}')
    return lines


def main() -> int:
    pattern = sys.argv[1] if len(sys.argv) > 1 else '*.puml'
    fixtures = sorted(HERE.glob(pattern))
    if not fixtures:
        raise SystemExit(f'no .puml fixtures matched {pattern!r} in {HERE}')
    for puml in fixtures:
        pdf, svg = export(puml.stem, puml)
        print('\n'.join(measure(puml.stem, pdf, svg)))
    print(f'\nartifacts written to {ARTIFACTS}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
