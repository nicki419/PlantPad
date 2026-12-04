# PlantUML jar versions: audit and implementation design

Status: implemented (registry + admin API, render/export selection, admin and
in-editor UI, two pinned jars). This note remains the reference for the design;
the serving code is `backend/app/plantuml_versions.py`.

Goal: a user can pick which PlantUML build renders a diagram; a project can
pin a default; an admin decides which jars exist and which one is the global
default. The jar that ships today keeps working exactly as it does now.

## 1. Where PlantUML is invoked and packaged today

There is exactly **one** way the app uses PlantUML: a subprocess
`java -jar <jar> …` per render/export. Nothing links against PlantUML as a
library, so "multiple jars" costs nothing in classpath terms — each render is
its own JVM. The whole feature is therefore path selection plus bookkeeping.

| # | Location | Role |
|---|---|---|
| 1 | `Dockerfile:13` | `ENV PLANTPAD_PLANTUML_JAR_PATH=/opt/plantuml/plantuml.jar` |
| 2 | `Dockerfile:21-25` | installs `openjdk-21-jre-headless` + graphviz/texlive, `curl` of `plantuml-pdf-1.2026.3.jar` → `/opt/plantuml/plantuml.jar` |
| 3 | `backend/app/config.py:13-14` | `java_binary='java'`, `plantuml_jar_path='/opt/plantuml/plantuml.jar'` |
| 4 | `backend/app/renderer.py:123-130` | the editor-preview command: `[java, -DPLANTUML_SECURITY_PROFILE=SECURE, -jar, settings.plantuml_jar_path, -tsvg, input]` |
| 5 | `backend/app/export.py:74-81` | the export command, same shape, `plantuml_flag` per format (`-tsvg`, `-tlatex:nopreamble`) |
| 6 | `backend/app/main.py:140-150` | `POST /api/render/svg` → `renderer.render_svg(...)`; project context optional |
| 7 | `backend/app/main.py:153-160` | `POST /api/export/{export_kind}` → `export.export_diagram(...)`; project required (viewer) |
| 8 | `backend/app/models.py:60-89` | `RenderRequest`, `ExportRequest` — the request bodies that must gain a version field |
| 9 | `backend/tests/test_renderer.py:9-45,68-80` | fake `subprocess.run`, asserts on the produced SVG and (in `capture_plantuml`) on the argv |
| 10 | `backend/tests/test_export.py:7-18` | same fake-run pattern for exports |
| 11 | `backend/tests/test_style_classes_e2e.py:310-317` | real-jar tests gated on `PLANTPAD_TEST_PLANTUML_JAR` / `settings.plantuml_jar_path` |
| 12 | `backend/tests/test_style_visual_regression.py:108-120,225-234` | `PLANTUML_JAR` env, probes `java -jar <jar> -version`, and **fails** if the goldens' version differs from the probe |
| 13 | `mcp_server/plantpad_mcp/config.py:64-65,174-176,200-201` | MCP server's own `plantuml_jar_path` (from `PLANTPAD_PLANTUML_JAR_PATH`), re-exported into the backend `Settings` |
| 14 | `mcp_server/plantpad_mcp/tools/render.py:38-52` | `_render_settings()` monkey-patches `settings.plantuml_jar_path` and calls `renderer.render_svg` / `export.export_diagram` |
| 15 | `mcp_server/plantpad_mcp/schemas.py:251-280` | `RenderPlantumlInput` (MCP tools) |
| 16 | `mcp_server/plantpad_mcp/server.py:215-222` | `--check` output includes `plantuml_jar_path` / `plantuml_jar_found` |
| 17 | `docker-compose.host.yml:18`, `docker-compose.staging.yml:26,52`, `docker-compose.yml:16` | all pin `PLANTPAD_PLANTUML_JAR_PATH=/opt/plantuml/plantuml.jar`; host compose maps live on `127.0.0.1:13000` (`docs/environments.md`) |
| 18 | `docs/upstream-sync.md` ("Files we own") | records that this fork deliberately ships the `-pdf` jar |

Related but **not** jar-specific: `backend/app/renderer.py:33-40` rewrites
deprecated skinparams, `:56-81` recognises PlantUML's error SVG by colour
(`#33FF02` frame, `#FF0000` last red line), `backend/app/fonts.py` only calls
`fc-match`, `backend/app/style_sheet.py` composes `<style>` blocks before
rendering. Those are all version-sensitive behaviours (§8).

Persistence today: one SQLite file, `settings.data_dir/auth.db`
(`backend/app/database.py:106-107`), schema in `SCHEMA` (`:34-104`) plus
additive `ALTER TABLE` migrations in `_ensure_columns` (`:188-227`), run by
`init_db()` (`:133-150`) from `main.py:43-46` on startup and from the MCP
server via `mcp_server/plantpad_mcp/plantpad.py:110` (with
`migrate_legacy=False`). There is no migration runner and no `alembic`; the
convention is "`CREATE TABLE IF NOT EXISTS` + `PRAGMA table_info` guard".
`app_settings(key, value)` already exists (`database.py:94-97`) and is
currently **unused** — it is the natural home for the global default.

## 2. Facts that constrain the design (verified)

- The bundled jar is **`plantuml-pdf-1.2026.3.jar`** — PlantUML 1.2026.3 with
  `batik-all` shaded in, because the plain jar cannot convert `<latex>` to SVG
  (`docs/repro/latex-edge-labels/README.md`, `CHANGELOG.md` Unreleased/Fixed).
- PlantUML **stopped publishing the `-pdf` artifact after v1.2026.3**. Releases
  v1.2026.4 … v1.2026.10 have no `plantuml-pdf-*.jar` asset (checked against the
  GitHub releases API). So the newest stable jar has **no Batik** — verified by
  downloading `plantuml-1.2026.10.jar` and listing its entries:
  `org/apache/batik/**` = 0 entries, while `org/scilab/forge/jlatexmath/**` is
  present. `<latex>` labels will fall back to un-typeset text on that jar, i.e.
  the exact regression `docs/repro/latex-edge-labels/README.md` describes.
- Newest stable release: **v1.2026.10**, published 2026-11-11, non-prerelease.

  | Artifact | Version | Size | SHA-256 |
  |---|---|---|---|
  | `plantuml-pdf-1.2026.3.jar` (current) | 1.2026.3 | 39 505 880 | `125326bc2d87f0d458c1c118e6822aa3b7ec88a0090590cda911573afda8e481` |
  | `plantuml-1.2026.10.jar` (new) | 1.2026.10 | 28 037 129 | `e9bc9e6b2eb715e8c0c929f3dcb5fc1923be13f37599b09c293c66d354e88686` |

  URLs: `https://github.com/plantuml/plantuml/releases/download/v1.2026.3/plantuml-pdf-1.2026.3.jar`
  and `…/v1.2026.10/plantuml-1.2026.10.jar`. The 1.2026.10 digest was verified
  locally by hashing the download; the 1.2026.3 one comes from the release API.
- No classpath/classloader work is needed: each render is a separate `java -jar`
  process. Two jars coexist as two files; the only shared state is the `java`
  binary, the temp dir and the `-DPLANTUML_SECURITY_PROFILE=SECURE` flag.

## 3. Data model

New table in `backend/app/database.py` `SCHEMA` (and mirrored in
`_ensure_columns` for existing databases — see §7):

```sql
CREATE TABLE IF NOT EXISTS plantuml_versions (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    slug           TEXT    NOT NULL UNIQUE,   -- public identifier, immutable: '1.2026.3-pdf', '1.2026.10'
    version        TEXT    NOT NULL,          -- release string: '1.2026.3'
    display_name   TEXT    NOT NULL,          -- 'PlantUML 1.2026.3 (PDF build)'
    file_name      TEXT    NOT NULL UNIQUE,   -- basename only, inside settings.plantuml_jar_dir
    sha256         TEXT,                      -- hash recorded at registration
    source_url     TEXT,                      -- provenance (release URL)
    is_legacy      INTEGER NOT NULL DEFAULT 0,-- the jar that rendered before this feature
    is_enabled     INTEGER NOT NULL DEFAULT 1,-- selectable by users
    supports_latex INTEGER NOT NULL DEFAULT 0,-- probed: jar contains org/apache/batik
    notes          TEXT,                      -- free text shown in the UI (e.g. 'no LaTeX')
    created_at     TEXT    NOT NULL,
    updated_at     TEXT    NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_plantuml_versions_legacy
    ON plantuml_versions(is_legacy) WHERE is_legacy = 1;   -- exactly one legacy row
```

Global default — no new column, use the existing settings table:

```sql
INSERT INTO app_settings (key, value) VALUES ('plantuml.default_slug', '1.2026.3-pdf')
```

Project default — one additive column on `projects`, **no foreign key** (SQLite
cannot add a constraint with `ALTER TABLE`, and the existing schema is
FK-by-app-validation anyway):

```sql
ALTER TABLE projects ADD COLUMN default_plantuml_version TEXT   -- slug, NULL = inherit
```

Why slug in `projects` rather than a numeric FK: the API is slug-based
(ids stay internal), slugs are immutable, and a stale slug (jar row removed,
old backup restored) degrades to "inherit the global default" instead of
dangling. Project rows are never rewritten when an admin renames a display
name.

`supports_latex` is computed by reading the jar's central directory for an
`org/apache/batik/` entry (stdlib `zipfile`; jars are zips) — no JVM needed, so
registration and the probe endpoint stay fast and work offline. The same check
is what a reviewer can reproduce with `unzip -l <jar> | grep -c org/apache/batik`
(0 for `plantuml-1.2026.10.jar`, non-zero for the `-pdf` build).

### Seed (idempotent, runs for every `init_db`)

`_seed_plantuml_versions(conn)` called from `init_db()` **outside** the
`migrate_legacy` branch (the MCP server passes `migrate_legacy=False` and must
still get the registry):

1. If rows are empty, register the legacy row: slug `1.2026.3-pdf`, `version`
   from the file name / probe, `file_name` = `plantuml-pdf-1.2026.3.jar` when
   that file exists in `plantuml_jar_dir`, otherwise the **resolved** basename
   of `settings.plantuml_jar_path` (`Path(...).resolve().name`, so the
   post-packaging `/opt/plantuml/plantuml.jar` symlink still yields the real
   file), `is_legacy=1`, `is_enabled=1`, `supports_latex=1`.
2. `INSERT OR IGNORE` keyed on `slug`/`file_name` so reruns never duplicate and
   an admin-edited row is never overwritten.
3. Set `app_settings['plantuml.default_slug']` only when the key is absent →
   upgrades keep today's rendering; no existing diagram changes.
4. Never register a row whose file is missing: log a warning and leave the
   registry empty, so resolution falls through to
   `settings.plantuml_jar_path` (§5, step 5).

README/CHANGELOG call this out: the legacy row is what every existing project
resolves to on upgrade.

## 4. Configuration

`backend/app/config.py` (env prefix `PLANTPAD_`):

| Field | Default | Purpose |
|---|---|---|
| `plantuml_jar_dir: Path` | `/opt/plantuml/jars` | directory the registry may resolve files from; **nothing outside it is ever executable** |
| `plantuml_jar_path: str` | `/opt/plantuml/plantuml.jar` | unchanged; last-resort fallback and backward-compatible deployments |
| `plantuml_probe_timeout_seconds: float` | `20.0` | timeout for `java -jar … -version` during registration/probe |
| `plantuml_sha256_verify_on_register: bool` | `True` | hash a jar at registration time (not per render — hashing 40 MB per render is waste) |

`Dockerfile`:

```
ARG PLANTUML_LEGACY_VERSION=1.2026.3      # -pdf build, slug 1.2026.3-pdf
ARG PLANTUML_LEGACY_SHA256=125326bc…481
ARG PLANTUML_CURRENT_VERSION=1.2026.10
ARG PLANTUML_CURRENT_SHA256=e9bc9e6b…686
ENV PLANTPAD_PLANTUML_JAR_DIR=/opt/plantuml/jars
```

- download both jars into `/opt/plantuml/jars/` with those exact names,
  `echo "<sha>  <file>" | sha256sum -c -` (build fails loudly on drift),
- keep a compatibility symlink `ln -s jars/plantuml-pdf-1.2026.3.jar /opt/plantuml/plantuml.jar`
  so the compose files, an older MCP client, or a bind-mounted jar keep working
  unchanged,
- do **not** change the default renderer in the packaging task; the DB decides.

Compose files need no new keys (`PLANTPAD_PLANTUML_JAR_PATH` still resolves).
`PLANTPAD_PLANTUML_JAR_DIR` is optional to add to `docker-compose.host.yml` /
`.staging.yml` for overrideability and belongs in `docs/environments.md` if it is.

Implemented as specified: `Dockerfile` takes the four `ARG`s above, downloads
both jars into `/opt/plantuml/jars`, checks them with `sha256sum -c -`, symlinks
`/opt/plantuml/plantuml.jar` → `jars/plantuml-pdf-1.2026.3.jar`, and copies the
GPL text (committed at `deploy/third-party/plantuml/COPYING`) into the image.
Provenance is recorded in `docs/third-party-plantuml.md`;
`scripts/smoke-plantuml-jars.sh` builds the image and checks both jars
(digest, `-version`, a real SVG render, registry seeding and per-slug
resolution).

## 5. Resolution precedence

One helper, used by the web routes *and* the MCP tool:

```python
# backend/app/plantuml_versions.py
def resolve_plantuml_jar(
    project_id: int | None = None,
    explicit: str | None = None,          # slug from the request
) -> JarResolution:                       # (jar_path: str, slug: str | None, source: str, warnings: list[str])
```

Order, first usable jar wins:

| # | Source | Behaviour when unusable |
|---|---|---|
| 1 | **explicit** (`plantuml_version` in the render/export body) | unknown slug → `422 "unknown PlantUML version"`; known but disabled → `422 "PlantUML version is disabled"`; known but file missing → `503 "PlantUML runtime not available"`. Never silently substituted — the user asked for something specific. |
| 2 | **project default** (`projects.default_plantuml_version`) | missing/disabled/missing-file → warning + continue |
| 3 | **global default** (`app_settings['plantuml.default_slug']`) | missing/disabled/missing-file → warning + continue |
| 4 | **legacy row** (`is_legacy=1`, enabled) | continue |
| 5 | `settings.plantuml_jar_path` (env, may point outside the jar dir, may be a symlink) | continue |
| 6 | — | `503 "No PlantUML runtime available"` |

Details:

- Enabled/disabled is checked on every resolution (one indexed SQLite read);
  no caching, so an admin toggle takes effect on the next render.
- A disabled jar that is a *project* default is not an error: the render falls
  back and the response carries a warning. A disabled jar that is the *global*
  default is blocked at the write site (§6) so it cannot happen by accident.
- The resolution result is echoed in the response: new fields
  `RenderResponse.plantuml_version` (slug) and `plantuml_version_source`
  (`explicit|project|global|legacy|fallback`), plus a
  `X-PlantUML-Version` header on exports. Additive, so no client breaks.

## 6. API

New module `backend/app/plantuml_versions.py` owns the table access, the
resolver, and two `APIRouter`s; `main.py` includes them next to the existing
ones (`main.py:38-41`). Admin routes follow `admin.py:21`
(`prefix='/api/admin'`, `Depends(require_admin)` from `auth.py:57`).

### Public (any signed-in user) — `prefix='/api/plantuml'`

| Method + path | Auth | Body / response |
|---|---|---|
| `GET /api/plantuml/versions` | `get_current_user` | `{"default_slug": "1.2026.3-pdf", "effective_slug": "1.2026.3-pdf", "project_slug": null, "items": [{"slug","version","display_name","supports_latex","notes","is_default"}]}` — **enabled rows only**, no file names, no paths. Optional `?project=<id>` to include that project's effective default (viewer check). |

### Admin — `prefix='/api/admin/plantuml'`, all `Depends(require_admin)`

| Method + path | Body / response | Notes |
|---|---|---|
| `GET /api/admin/plantuml/versions` | list **including disabled**, each with `file_name`, `sha256`, `file_present`, `size_bytes`, `is_global_default`, `is_legacy`, `projects_using` | `file_present`/`size_bytes` come from a `stat`, not a hash |
| `POST /api/admin/plantuml/versions` | `{"file_name": "plantuml-1.2026.10.jar", "display_name"?, "notes"?, "slug"?}` → row | registers a jar that already exists in `plantuml_jar_dir`; 404 if absent, 409 on duplicate, 422 on bad name. Probes the release version and `supports_latex`, records `sha256`, `slug` defaults to a slugified version |
| `PATCH /api/admin/plantuml/versions/{slug}` | `{"is_enabled"?, "display_name"?, "notes"?}` → row | `is_enabled=false` on the global default → `409 "choose another default first"` |
| `PUT /api/admin/plantuml/default` | `{"slug": "1.2026.10"}` → `{"default_slug": …}` | target must exist, be enabled and have its file present; writes `app_settings`; atomic single-statement upsert |
| `POST /api/admin/plantuml/versions/{slug}/probe` | → `{"java_ok", "reported_version", "matches_registered", "supports_latex", "elapsed_ms"}` | runs `java -jar <jar> -version` with the probe timeout; the packaging smoke test and the UI's "Test" button both use it |

There is **no delete** in this iteration: projects may reference a row and the
image owns the file. Retiring a version is `is_enabled=false`. (Follow-up:
`DELETE` with reassignment of `projects.default_plantuml_version` to NULL.)

### Project settings — in `backend/app/projects.py`

| Method + path | Auth | Body / response |
|---|---|---|
| `GET /api/projects/{project_id}/settings` | `require_project_access(..., 'viewer')` | `{"default_plantuml_version": "1.2026.3-pdf" \| null, "effective_plantuml_version": "1.2026.10"}` |
| `PATCH /api/projects/{project_id}/settings` | `require_project_access(..., 'owner')` | `{"default_plantuml_version": "1.2026.10" \| null}`; `null` clears the pin. Unknown slug → 422, disabled slug → 422 |

`ProjectOut` (`projects.py:19-27`) gains
`default_plantuml_version: str | None = None` so the project list and the
settings dialog need no extra call; `_project_out` reads the new column from
`_select_project`/`list_projects_for_user` (add it to both `SELECT`s).

### Render / export request changes

`RenderRequest` / `ExportRequest` (`models.py:60-89`) gain
`plantuml_version: str | None = None`. Routes resolve and pass a path:

```python
# main.py — render (project already optional) and export (project required)
jar = plantuml_versions.resolve_plantuml_jar(project, payload.plantuml_version)
return renderer.render_svg(..., jar_path=jar.path)   # + slug/source in the response
```

`renderer.render_svg(..., *, jar_path: str | None = None)` and
`export.export_diagram(payload, export_kind, *, jar_path: str | None = None)`
use `jar_path or settings.plantuml_jar_path`. Keeping the resolver *out* of the
renderer/export modules means every existing test keeps working (they patch
`settings.plantuml_jar_path` and never pass `jar_path`) and the MCP server can
reuse the same seam.

## 7. Migration and compatibility risks

1. **Upgrade path.** `init_db()` adds the table, the column and the seed row on
   first boot of the new image. Rendering is untouched because the seeded
   global default *is* the current jar. Rolling back the image is safe:
   the old code never reads `plantuml_versions` or the new column.
2. **`migrate_legacy=False`.** The seed must sit outside that branch, or an
   MCP-only process would see an empty registry and silently use the env
   fallback. Add a test for `init_db(migrate_legacy=False)`.
3. **Idempotency.** `INSERT OR IGNORE` + unique indexes; `_ensure_columns` must
   guard the new column with `PRAGMA table_info(projects)` exactly like the
   existing columns. Double `init_db()` in one test must leave one row.
4. **Pre-existing databases where `plantuml.jar` is a bind mount.** If
   `settings.plantuml_jar_path` points at a file outside `plantuml_jar_dir`
   (compose override, developer machine), the seed registers the basename but
   resolution refuses paths outside the jar dir. Fallback step 5 then uses the
   env path, so rendering still works — but the registry shows `file_present:
   false`. Document it; packaging puts the real files in the jar dir.
5. **The newest jar has no Batik** (§2). `<latex>` labels regress on
   `1.2026.10`. This is why: the global default stays on `1.2026.3-pdf`, the UI
   must show `supports_latex=false` as "no LaTeX/`<latex>` support" next to that
   version, and `docs/repro/latex-edge-labels/README.md` + `CHANGELOG.md` get a
   note. Building a shaded `plantuml-pdf-1.2026.10` ourselves (batik-all merged
   into the jar) is the only parity option and is explicitly **out of scope**
   for the packaging task unless it chooses to do it — if it does, the row for
   `1.2026.10` gets `supports_latex=1` and a `file_name` pointing at the shaded
   artifact instead.
6. **Version-sensitive renderer heuristics.** `_is_error_svg` keys on
   `#33FF02`, `_extract_error_message` on the last `#FF0000` text, line numbers
   on `line N` in stderr (`renderer.py:56-81,150-181`). Verify on both jars and
   keep the existing tests green per version; if a version changes the error
   frame, the fallback must still surface `details`.
7. **Sanitizer vs. newer versions.** `_sanitize_source` maps
   `skinparam handwritten` → `!option handwritten true` and drops
   `skinparam padding` (`renderer.py:19-40`). If a later jar drops `!option`,
   the drop-in could start emitting a warning banner. Check on 1.2026.10.
8. **Style sheets.** Composed `<style>` blocks (`style_sheet.py`) are the app's
   core feature and version-sensitive. v1.2026.4 added "Allow CSS style on
   single line", so newer is a superset — but the e2e/visual tests
   (`test_style_classes_e2e.py`, `test_style_visual_regression.py`) must be run
   against **both** jars. The visual baselines are pinned to 1.2026.3
   (`test_style_visual_regression.py:225-234` hard-fails on version mismatch),
   so a second jar needs either a second baseline set or an explicit skip —
   the backend task should only parametrize the *functional* e2e test.
9. **Output drift, not byte-equality.** Different PlantUML versions legitimately
   produce different SVG (fonts, spacing, new defaults). Per-user version choice
   is exactly the escape hatch; do not add byte-comparison tests across jars.
10. **Concurrency / memory.** One JVM per render today, unchanged by having more
    jars on disk. No classloader conflicts, no shared state. A disabled jar is
    simply never chosen.
11. **`-DPLANTUML_SECURITY_PROFILE=SECURE`** stays on every invocation; a jar
    registry must not become a way to run an arbitrary binary — hence
    basename-only `file_name`, jar-dir containment check, and no "register by
    URL" endpoint.
12. **Build reproducibility.** Two pinned downloads (~40 MB + ~28 MB) with
    SHA-256 verification. Keep the `-pdf` jar: `docs/upstream-sync.md` lists the
    Dockerfile as a fork-owned file that conflicts on every upstream sync, and
    that note must be updated to mention both jars and the symlink.
13. **MCP server** must not keep a second source of truth: it should resolve via
    the same helper (its `plantpad.py:110` opens the same `auth.db`) and keep
    `config.plantuml_jar_path` only as the fallback for `--check`. Otherwise an
    MCP render would ignore the project default.

## 8. Frontend surfaces (contract for the UI task)

- `frontend/src/api/client.ts` — add `PlantumlVersion` types,
  `fetchPlantumlVersions(projectId?)`, `fetchAdminPlantumlVersions()`,
  `registerPlantumlVersion`, `updatePlantumlVersion`, `setPlantumlDefault`,
  `probePlantumlVersion`, `fetchProjectSettings`, `updateProjectSettings`;
  extend `renderSvg(...)` and `downloadExport(...)` with an optional
  `plantumlVersion` argument (append `plantuml_version` to the existing JSON
  bodies at `client.ts:99-115,161-183`).
- `frontend/src/components/ExportModal.tsx` — a version `<select>` in the
  options column (next to the PNG scale select), listing enabled versions,
  default option labelled with the effective default and its source
  ("Project default — PlantUML 1.2026.3"). Disabled/absent → "Use default".
  `App.tsx:819` passes the chosen slug to `downloadExport`.
- `frontend/src/components/projects/ProjectSettingsDialog.tsx` — a "PlantUML
  version" field, owner-editable (`PATCH /api/projects/{id}/settings`),
  "Inherit global default" as the first option. Non-owners see it read-only,
  matching the existing name/role fields.
- `frontend/src/components/AdminStoragePanel.tsx` + the admin page in
  `App.tsx:1079-1092` — a second panel/section "PlantUML versions": table of
  all versions (slug, version, file size, SHA match, LaTeX support, enabled,
  global default), toggle enabled, set default, "Test" (probe) button,
  "Register jar" form (only useful for jars already in the jar dir). Admin-only
  by the existing `user.role === 'admin'` gate.
- The app menu already opens the admin page as "Admin…"
  (`Header.tsx:265,276`, wired at `App.tsx:966`), so no menu rename is needed; the
  page body gains a second section next to `AdminStoragePanel`.
- Optional convenience: remember the last explicit choice per project in
  `frontend/src/settings.ts` (localStorage, `settings.ts:5-37`) so the editor
  preview and the export dialog agree. That is UI-only state, not a server
  preference; the server precedence does not change.
- Tests follow the existing pattern: `renderToStaticMarkup` + vitest
  (`Sidebar.render.test.tsx`, `NewItemDialog.render.test.tsx`), new
  `ProjectSettingsDialog.render.test.tsx` / `ExportModal.render.test.tsx`
  asserting the controls exist and the disabled/empty states degrade.

## 9. MCP server (small, in the backend task's blast radius)

- `RenderPlantumlInput` (`schemas.py:251`) gains
  `plantuml_version: str | None` with a description pointing at
  `GET /api/plantuml/versions`.
- `mcp_server/plantpad_mcp/tools/render.py` resolves through
  `plantuml_versions.resolve_plantuml_jar(project_id, plantuml_version)` and
  passes `jar_path=` instead of monkey-patching `settings.plantuml_jar_path`
  (`_render_settings` keeps handling the timeout/size overrides).
- `server.py:215-222` `--check` additionally reports `plantuml_jar_dir`,
  `plantuml_versions_registered` and the effective default; keep
  `plantuml_jar_found` for compatibility.
- Test: `mcp_server/tests/test_render.py` asserts the selected jar reaches the
  bridge and an unknown slug fails with a tool error, not a traceback.

## 10. Tests to add

Backend (`backend/tests/`, fixtures from `conftest.py:53-95`):

- `test_plantuml_versions.py` — seed on an empty DB; double `init_db` is
  idempotent; seed also runs with `migrate_legacy=False`; admin list 200 for
  `admin_client`, 403 for `user_client`; public list hides disabled rows and
  file names; register rejects `../x.jar`, `/abs/x.jar`, `x.jar/`, non-`.jar`,
  missing file, duplicate file name; `PATCH is_enabled=false` on the global
  default → 409; `PUT default` to a disabled/unknown slug → 422; precedence
  table (explicit > project > global > legacy > env fallback) with the
  file-existence and disabled variants; explicit disabled → 422.
- `test_renderer.py` — new cases asserting the `-jar` argument equals the
  resolved path, using the existing `capture_plantuml` fixture (`:68-80`);
  `plantuml_version` echoed in `RenderResponse`; explicit unknown slug → 422;
  project default applied when no explicit version is sent.
- `test_export.py` — same for one format + `X-PlantUML-Version` header.
- `test_workspace.py` (project settings half) or a new
  `test_project_settings.py` — viewer 403 on PATCH, owner 200, `null` clears,
  `ProjectOut` carries the field.
- Optional: parametrize `test_style_classes_e2e.py` over
  `PLANTPAD_TEST_PLANTUML_JAR` values so both shipped jars are exercised when
  present.

Packaging (`t_5d0240ed`'s acceptance): a container smoke check that runs
`java -jar /opt/plantuml/jars/<each> -version` and the two `probe` calls, plus
`GET /api/admin/plantuml/versions` reporting `file_present: true` for both.

## 11. Docs to update

- this file (`docs/plantuml-jar-versions.md`),
- `CHANGELOG.md` under `Unreleased/Added` (feature) and `Fixed`/`Changed` for
  the `-pdf` artifact situation,
- `docs/upstream-sync.md` "Files we own" (Dockerfile row: two jars + symlink),
- `README.md` architecture tree (`plantuml_versions.py` line) and the backend
  bullet "Java + PlantUML jar for rendering" → "Java + one of several PlantUML
  jars",
- `docs/environments.md` if `PLANTPAD_PLANTUML_JAR_DIR` is added to compose.

## 12. Work split (do not re-decide these)

Shared decisions every work item must use — they are made here so the four
tasks cannot diverge:

- slugs: `1.2026.3-pdf` (legacy, seeded) and `1.2026.10` (new);
- jar dir `/opt/plantuml/jars`, legacy symlink `/opt/plantuml/plantuml.jar`;
- table `plantuml_versions`, global default key `plantuml.default_slug`,
  project column `projects.default_plantuml_version` (slug, nullable);
- API paths and field names exactly as in §6 (`plantuml_version`,
  `default_plantuml_version`, `effective_plantuml_version`, `supports_latex`,
  `is_legacy`, `is_enabled`);
- the resolver is the only place precedence is implemented.

| Task | Owns | Must not touch |
|---|---|---|
| `t_5d0240ed` packaging | `Dockerfile`, jar download + checksums, symlink, image smoke check, `docs/upstream-sync.md` row | renderer, DB, API |
| `t_85c32716` registry + admin API | `database.py`, `plantuml_versions.py`, `main.py` router include, `config.py`, `admin` authz, backend tests | Dockerfile, frontend |
| `t_e7508771` render/export wiring | `renderer.py`, `export.py`, `main.py` render/export routes, `models.py`, `projects.py` settings endpoints, MCP pass-through, precedence tests | Dockerfile, admin UI |
| `t_c3c97529` UI | `frontend/src/api/client.ts`, `ExportModal`, `ProjectSettingsDialog`, `AdminStoragePanel`, `App.tsx`, `settings.ts`, component tests | backend files |

Open question for the product owner, not blocking: should the *user* preference
be server-side (synced across browsers) or is the UI remembering the last
choice enough for now? This design assumes the latter and leaves
`app_settings` free for a `plantuml.user_default.<user_id>` key later.
