"""Packaging checks for the PlantUML jars bundled into the runtime image.

CI does not build the image, so most of this module reads the ``Dockerfile`` and
asserts the contract the version registry relies on:

* two released PlantUML jars live in ``/opt/plantuml/jars`` under distinct,
  version-bearing file names (``plantuml-pdf-1.2026.3.jar`` and
  ``plantuml-1.2026.10.jar``) — separate files in ``java -jar <file>``
  processes, so they can never clash on the classpath;
* every download is pinned to a release URL and verified with a SHA-256 digest,
  so a rebuild fails loudly if the artifact ever changes;
* ``/opt/plantuml/plantuml.jar`` stays as a compatibility symlink to the legacy
  ``-pdf`` build, which keeps compose files, bind mounts and existing behavior
  working unchanged;
* the GPL-3.0 license text ships alongside the unmodified jars.

The last check is a real-jar integration test. It only runs where the packaged
jars exist (the built image, or a developer who exported
``PLANTPAD_TEST_PLANTUML_JAR_DIR``), and proves each jar loads and reports its
own version independently.
"""

from __future__ import annotations

import os
import re
import shutil
from pathlib import Path

import pytest

from app.config import settings
from app.plantuml_versions import (
    default_slug_for_file,
    probe_jar,
    sha256_file,
    version_from_file_name,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
DOCKERFILE = REPO_ROOT / 'Dockerfile'
JAR_DIR = '/opt/plantuml/jars'

# Keep in sync with the ARG defaults in the Dockerfile and with
# docs/third-party-plantuml.md. The legacy digest comes from the v1.2026.3
# release asset list; the current one from v1.2026.10.
EXPECTED_JARS = {
    'plantuml-pdf-1.2026.3.jar': {
        'arg_version': 'PLANTUML_LEGACY_VERSION',
        'arg_sha256': 'PLANTUML_LEGACY_SHA256',
        'version': '1.2026.3',
        'sha256': '125326bc2d87f0d458c1c118e6822aa3b7ec88a0090590cda911573afda8e481',
        'supports_latex': True,
    },
    'plantuml-1.2026.10.jar': {
        'arg_version': 'PLANTUML_CURRENT_VERSION',
        'arg_sha256': 'PLANTUML_CURRENT_SHA256',
        'version': '1.2026.10',
        'sha256': 'e9bc9e6b2eb715e8c0c929f3dcb5fc1923be13f37599b09c293c66d354e88686',
        'supports_latex': False,
    },
}


def _raw_dockerfile() -> str:
    return DOCKERFILE.read_text(encoding='utf-8')


def _build_args() -> dict[str, str]:
    return dict(re.findall(r'^ARG ([A-Za-z0-9_]+)=(\S+)$', _raw_dockerfile(), re.MULTILINE))


def _dockerfile_text() -> str:
    """The Dockerfile with build args expanded and line continuations joined."""
    args = _build_args()

    def replace(match: re.Match[str]) -> str:
        return args.get(match.group(1) or match.group(2), match.group(0))

    text = re.sub(r'\$\{([A-Za-z0-9_]+)\}|\$([A-Za-z0-9_]+)', replace, _raw_dockerfile())
    return re.sub(r'\\\n\s*', ' ', text)


def _downloads() -> dict[str, str]:
    """Map downloaded jar file name -> release URL."""
    return {
        target.rsplit('/', 1)[-1]: url
        for target, url in re.findall(r'curl -fsSL -o (\S+)\s+(\S+)', _dockerfile_text())
        if target.endswith('.jar')
    }


def test_image_installs_both_pinned_jars():
    downloads = _downloads()

    assert set(downloads) == set(EXPECTED_JARS), downloads
    for name, url in downloads.items():
        expected = EXPECTED_JARS[name]
        assert url == (
            'https://github.com/plantuml/plantuml/releases/download/'
            f"v{expected['version']}/{name}"
        ), url


def test_jar_versions_and_digests_are_build_args():
    args = _build_args()

    for name, expected in EXPECTED_JARS.items():
        assert args[expected['arg_version']] == expected['version']
        assert args[expected['arg_sha256']] == expected['sha256'], name


def test_every_jar_download_is_digest_checked():
    dockerfile = _dockerfile_text()

    assert 'sha256sum -c -' in dockerfile, 'downloads are no longer verified'
    for name, expected in EXPECTED_JARS.items():
        assert expected['sha256'] in dockerfile, name
        # The digest line must point at the downloaded file, not a temp copy.
        assert f'{JAR_DIR}/{name}' in dockerfile, name


def test_jars_share_one_directory_without_name_collisions():
    assert len(set(EXPECTED_JARS)) == 2
    assert f'PLANTPAD_PLANTUML_JAR_DIR={JAR_DIR}' in _dockerfile_text()
    for name, expected in EXPECTED_JARS.items():
        assert version_from_file_name(name) == expected['version']
    slugs = {
        default_slug_for_file(name, expected['version'])
        for name, expected in EXPECTED_JARS.items()
    }
    assert slugs == {'1.2026.3-pdf', '1.2026.10'}


def test_legacy_path_stays_a_symlink_to_the_pdf_jar():
    dockerfile = _dockerfile_text()

    assert 'PLANTPAD_PLANTUML_JAR_PATH=/opt/plantuml/plantuml.jar' in dockerfile
    match = re.search(r'ln -s (\S+) /opt/plantuml/plantuml\.jar', dockerfile)
    assert match, 'the compatibility symlink is gone'
    target = match[1].rsplit('/', 1)[-1]
    assert target == 'plantuml-pdf-1.2026.3.jar', target
    assert target in EXPECTED_JARS


def test_gpl_license_text_ships_with_the_jars():
    dockerfile = _dockerfile_text()
    copy = re.search(
        r'^COPY (\S+) /opt/plantuml/COPYING-plantuml\.txt$', dockerfile, re.MULTILINE,
    )

    assert copy, 'the PlantUML license text is no longer copied into the image'
    license_path = REPO_ROOT / copy[1]
    assert license_path.is_file()
    text = license_path.read_text(encoding='utf-8')
    assert 'GNU GENERAL PUBLIC LICENSE' in text
    assert 'Version 3' in text


def _packaged_jar(name: str) -> Path | None:
    jar_dir = Path(os.environ.get('PLANTPAD_TEST_PLANTUML_JAR_DIR', JAR_DIR))
    jar = jar_dir / name
    if shutil.which(settings.java_binary) is None or not jar.is_file():
        return None
    return jar


@pytest.mark.skipif(
    _packaged_jar('plantuml-pdf-1.2026.3.jar') is None or _packaged_jar('plantuml-1.2026.10.jar') is None,
    reason='needs java and both packaged jars (PLANTPAD_TEST_PLANTUML_JAR_DIR)',
)
def test_packaged_jars_load_independently():
    """Each shipped jar must start its own JVM and report its own version."""
    for name, expected in EXPECTED_JARS.items():
        jar = _packaged_jar(name)
        assert jar is not None, name
        assert sha256_file(jar) == expected['sha256'], name

        probe = probe_jar(jar)
        assert probe['java_ok'], (name, probe['error'])
        assert probe['reported_version'] == expected['version'], (name, probe)
        assert probe['supports_latex'] is expected['supports_latex'], (name, probe)
