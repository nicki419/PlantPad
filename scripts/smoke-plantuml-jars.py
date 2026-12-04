#!/usr/bin/env python3
"""Smoke-check the PlantUML jars baked into the PlantPad runtime image.

Run it inside the image (``scripts/smoke-plantuml-jars.sh`` does the build and
the ``docker run``)::

    docker run --rm plantpad:jar-smoke python /tmp/smoke-plantuml-jars.py

For each packaged jar, independently:

* the file exists at its stable path and matches the recorded SHA-256 digest,
* ``java -jar <jar> -version`` reports the expected PlantUML release,
* ``java -jar <jar> -tsvg -pipe`` actually renders a diagram,
* the version registry seeds both jars and resolves each slug to its own file,
* ``/opt/plantuml/plantuml.jar`` still resolves to the legacy ``-pdf`` jar.

The registry is exercised against a throwaway data directory, so running this
never touches a real PlantPad database.
"""

from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

JAR_DIR = Path('/opt/plantuml/jars')
COMPAT_JAR = Path('/opt/plantuml/plantuml.jar')
JARS = {
    'plantuml-pdf-1.2026.3.jar': {
        'slug': '1.2026.3-pdf',
        'version': '1.2026.3',
        'sha256': '125326bc2d87f0d458c1c118e6822aa3b7ec88a0090590cda911573afda8e481',
        'supports_latex': True,
    },
    'plantuml-1.2026.10.jar': {
        'slug': '1.2026.10',
        'version': '1.2026.10',
        'sha256': 'e9bc9e6b2eb715e8c0c929f3dcb5fc1923be13f37599b09c293c66d354e88686',
        'supports_latex': False,
    },
}
DIAGRAM = '@startuml\nAlice -> Bob : smoke\n@enduml\n'

checks = 0
failures: list[str] = []


def check(label: str, condition: bool, detail: object = '') -> None:
    global checks
    checks += 1
    if condition:
        print(f'ok   {label}')
    else:
        print(f'FAIL {label}: {detail}')
        failures.append(label)


def digest(path: Path) -> str:
    with path.open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest()


def run(jar: Path, *args: str, stdin: str | None = None, timeout: int = 120) -> subprocess.CompletedProcess:
    return subprocess.run(
        [os.environ.get('PLANTPAD_JAVA_BINARY', 'java'), '-DPLANTUML_SECURITY_PROFILE=SECURE',
         '-jar', str(jar), *args],
        input=stdin, capture_output=True, text=True, timeout=timeout,
    )


def main() -> int:
    check('java is on PATH', shutil.which(os.environ.get('PLANTPAD_JAVA_BINARY', 'java')) is not None)

    for name, expected in JARS.items():
        jar = JAR_DIR / name
        check(f'{name} exists', jar.is_file(), jar)
        if not jar.is_file():
            continue
        check(f'{name} digest', digest(jar) == expected['sha256'], digest(jar))

        version = run(jar, '-version')
        check(f'{name} -version exits 0', version.returncode == 0, version.stderr[-400:])
        check(
            f'{name} reports {expected["version"]}',
            f'PlantUML version {expected["version"]}' in (version.stdout or '') + (version.stderr or ''),
            (version.stdout or '') + (version.stderr or ''),
        )

        render = run(jar, '-tsvg', '-pipe', stdin=DIAGRAM)
        check(f'{name} renders SVG', render.returncode == 0 and '<svg' in render.stdout,
              render.stderr[-400:])
        check(f'{name} rendered the diagram text', 'Alice -&gt; Bob' in render.stdout or 'Alice' in render.stdout)

    check('compatibility jar is a symlink', COMPAT_JAR.is_symlink(), COMPAT_JAR)
    check(
        'compatibility jar resolves to the legacy -pdf jar',
        COMPAT_JAR.resolve().name == 'plantuml-pdf-1.2026.3.jar',
        COMPAT_JAR.resolve(),
    )

    # The registry is what the API and the render path will use. Seed it against
    # a throwaway data dir so neither a running instance nor real data is touched.
    os.environ['PLANTPAD_DATA_DIR'] = tempfile.mkdtemp(prefix='plantpad-jar-smoke-')
    sys.path.insert(0, '/app')
    from app.database import get_db, init_db  # noqa: E402
    from app.plantuml_versions import (  # noqa: E402
        get_global_default_slug,
        jar_path_for_name,
        list_versions,
        resolve_plantuml_jar,
        supports_latex,
    )

    init_db(migrate_legacy=False)
    with get_db() as conn:
        rows = {row['file_name']: row for row in list_versions(conn, include_disabled=True)}
        default = get_global_default_slug(conn)

    for name, expected in JARS.items():
        row = rows.get(name)
        check(f'{name} is registered', row is not None, sorted(rows))
        if row is None:
            continue
        jar = JAR_DIR / name
        check(f'{name} slug is {expected["slug"]}', row['slug'] == expected['slug'], row['slug'])
        check(f'{name} sha256 recorded', row['sha256'] == expected['sha256'], row['sha256'])
        check(
            f'{name} supports_latex={expected["supports_latex"]}',
            bool(row['supports_latex']) is expected['supports_latex'],
            row['supports_latex'],
        )
        check(f'{name} jar file resolves inside the jar dir',
              jar_path_for_name(name) == jar, jar_path_for_name(name))
        check(f'{name} Batik detection matches', supports_latex(jar) is expected['supports_latex'])

        resolution = resolve_plantuml_jar(explicit=expected['slug'])
        check(f'explicit {expected["slug"]} resolves to {name}',
              Path(resolution.path).name == name and resolution.source == 'explicit',
              (resolution.path, resolution.source))

    check('global default is the legacy 1.2026.3-pdf jar', default == '1.2026.3-pdf', default)
    resolution = resolve_plantuml_jar()
    check('default resolution still uses the legacy jar',
          Path(resolution.path).name == 'plantuml-pdf-1.2026.3.jar' and resolution.source == 'global',
          (resolution.path, resolution.source))

    print(f'\n{checks - len(failures)}/{checks} checks passed')
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
