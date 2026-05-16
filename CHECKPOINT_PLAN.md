# PlantPad Real Implementation Checkpoint Plan

> **For Hermes:** Use this file as the durable handoff. At every stop/resume point, read this whole file first, update checkpoint status, and paste the full file contents back to Tokushiro.

**Project path:** `/opt/data/work/plantpad`

**Prototype source ZIP:** `/opt/data/cache/documents/doc_d90ef4fbbd61_Plantuml_web_UI.zip`

**Goal:** Turn the uploaded PlantPad UI prototype into a production self-hosted PlantUML workspace for Tokushiro's homelab server, with real editing, rendering, local file persistence, and exports to PNG/SVG/PDF/TikZ-LaTeX.

**Architecture:** Keep the current UI as the visual/component baseline, but rebuild it as a Vite + React + TypeScript production app. Add a small backend that owns workspace file access and calls PlantUML/Graphviz for rendering and export. Deploy as a Docker Compose service on the homelab `cloudflare-net` network behind DockFlare/Cloudflare Access.

**Tech Stack:** React, TypeScript, Vite, CodeMirror 6, FastAPI backend, Java, PlantUML jar, Graphviz, Docker Compose, DockFlare labels.

**Current status:** Checkpoints 0–6 complete. Next checkpoint is Checkpoint 7 — Docker + homelab deployment + QA.

---

## Resumption Rules

1. Read this full file.
2. Run `cd /opt/data/work/plantpad && git status --short`.
3. Run the verification commands listed in the latest completed checkpoint.
4. Continue from the first checkpoint not marked complete.
5. At every checkpoint stop, update this file and paste the full contents to Tokushiro.

---

## Current Prototype Assessment

The uploaded UI is a strong design prototype, but not a working PlantUML app yet.

Keep:
- `styles.css` visual system as reference.
- Layout: header, sidebar, tabs, split editor/preview, status bar.
- Export modal concept.
- Style assistant concept.
- Template gallery concept.
- Settings and command palette concept.

Replace:
- Static line renderer in `editor.jsx` with CodeMirror 6.
- Handcrafted fake SVG diagrams in `diagram.jsx` with real PlantUML output.
- Hardcoded `data.js` file tree/recent/templates with backend APIs.
- Placeholder callbacks in `app.jsx` with real save/open/export/render actions.
- Runtime Babel/CDN React with bundled local production assets.
- Debug `tweaks-panel.jsx` with real app settings or remove entirely.

---

## Target Production Repository Layout

```text
plantpad/
  CHECKPOINT_PLAN.md
  docker-compose.yml
  Dockerfile
  README.md
  .dockerignore
  frontend/
    package.json
    vite.config.ts
    tsconfig.json
    index.html
    src/
      main.tsx
      App.tsx
      api/client.ts
      components/
        Header.tsx
        Sidebar.tsx
        EditorPane.tsx
        PreviewPane.tsx
        ExportModal.tsx
        StyleAssistant.tsx
        TemplateGallery.tsx
        SettingsModal.tsx
        CommandPalette.tsx
        StatusBar.tsx
      editor/
        plantumlLanguage.ts
        plantumlSnippets.ts
      styles/app.css
      types.ts
  backend/
    requirements.txt
    app/
      main.py
      config.py
      models.py
      workspace.py
      renderer.py
      export.py
      security.py
    tests/
      test_health.py
      test_workspace.py
      test_renderer.py
      test_export.py
  data/
    diagrams/
    includes/
    themes/
    exports/
```

For deployment into the existing homelab, final compose integration should be added to:

```text
/host/opt/homelab/docker-compose.yml
```

Recommended persistent host directory:

```text
/host/opt/homelab/plantpad/data
```

Container data mount:

```text
/data
```

---

## External Access Target

Suggested private hostname:

```text
plantuml.tokushiro.com
```

Suggested DockFlare policy:

```yaml
labels:
  - "dockflare.enable=true"
  - "dockflare.hostname=plantuml.tokushiro.com"
  - "dockflare.service=http://plantpad:3000"
  - "dockflare.access.policy=authenticate"
  - "dockflare.access.group=approved-google-users"
```

Do not make this public by default, because it can store internal diagrams and render user-provided text.

---

## API Contract

### File APIs

```http
GET    /api/workspace/tree
GET    /api/files?path=domain/example.puml
PUT    /api/files?path=domain/example.puml
POST   /api/files
DELETE /api/files?path=domain/example.puml
POST   /api/files/rename
```

Rules:
- Only allow paths under `/data/diagrams`.
- Reject `..`, absolute paths, symlinks escaping the workspace, null bytes, and hidden system paths unless explicitly allowed.
- Allow extensions: `.puml`, `.plantuml`, `.iuml`, `.md`, `.txt`.
- Store includes/themes under `/data/includes` and `/data/themes`.

### Render APIs

```http
POST /api/render/svg
POST /api/render/png
```

Input:

```json
{
  "source": "@startuml\nAlice -> Bob\n@enduml",
  "filename": "diagram.puml"
}
```

Output for SVG:

```json
{
  "ok": true,
  "svg": "<svg ...>",
  "width": 1180,
  "height": 740,
  "render_ms": 186,
  "warnings": []
}
```

Error output:

```json
{
  "ok": false,
  "error": "PlantUML syntax error",
  "line": 14,
  "details": "..."
}
```

### Export APIs

```http
POST /api/export/svg
POST /api/export/png
POST /api/export/pdf
POST /api/export/tex
```

Input:

```json
{
  "source": "@startuml\nAlice -> Bob\n@enduml",
  "filename": "diagram",
  "options": {
    "scale": 2,
    "background": "white",
    "margin": 24,
    "include_preamble": false
  }
}
```

Output:
- Return file bytes directly with `Content-Disposition: attachment`.
- Use extension `.svg`, `.png`, `.pdf`, `.tex`.

UI label for PGF:

```text
Export PGF/TikZ (.tex)
```

PlantUML command target:

```bash
java -jar /opt/plantuml/plantuml.jar -tlatex:nopreamble input.puml
```

---

## Checkpoint 0 — Plan + workspace

**Status:** COMPLETE

**Objective:** Create durable checkpoint plan and implementation workspace.

**Completed work:**
- Created project directory `/opt/data/work/plantpad`.
- Created this `CHECKPOINT_PLAN.md` file.
- Verified basic tools available: Node, npm, Python, Docker, git.

**Verification commands:**

```bash
cd /opt/data/work/plantpad
pwd
test -f CHECKPOINT_PLAN.md
node -v
npm -v
python3 --version
docker --version
git --version
```

**Stop/resume note:** If stopping here, next checkpoint is Checkpoint 1.

---

## Checkpoint 1 — Production skeleton + prototype shell

**Status:** COMPLETE

**Objective:** Create a buildable production repository and port the visual shell from the prototype.

**Completed work:**
- Created Vite + React + TypeScript frontend skeleton.
- Ported PlantPad-like header, sidebar, tab strip, editor/preview split, status bar, and export modal shell.
- Created FastAPI backend skeleton with `/api/health`.
- Added backend health test.
- Created initial git commits: `fb3c0b3` and cleanup `bc990cb`.

**Verification commands:**

```bash
cd /opt/data/work/plantpad/frontend
npm install
npm run build

cd /opt/data/work/plantpad/backend
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
pytest -q
```

**Stop/resume note:** If stopping after this checkpoint, next checkpoint is Checkpoint 2.

---

## Checkpoint 2 — Real CodeMirror editor

**Status:** COMPLETE

**Objective:** Replace the fake static line renderer with a real editable CodeMirror 6 PlantUML editor.

**Completed work:**
- Added CodeMirror 6 dependencies.
- Replaced static editor placeholder with editable `EditorView`.
- Added line numbers, active line, history, search keymaps, bracket matching, selection highlighting, and `Mod-S` save handling.
- Added PlantUML-ish stream language highlighting and snippet definitions.
- Added simple in-memory document state and dirty tracking while backend file APIs are pending.
- Verified frontend build and backend tests.

**Verification commands:**

```bash
cd /opt/data/work/plantpad/frontend
npm run build

cd /opt/data/work/plantpad/backend
. .venv/bin/activate
pytest -q
```

**Stop/resume note:** If stopping after this checkpoint, next checkpoint is Checkpoint 3.

---

## Checkpoint 3 — Backend workspace APIs

**Status:** COMPLETE

**Objective:** Add safe local file listing/open/save/delete/rename under `/data/diagrams`.

**Completed work:**
- Added workspace models, path security helpers, and filesystem workspace service.
- Added safe APIs for tree, open, save, create, delete, and rename.
- Blocked path traversal, absolute paths, null bytes, and disallowed extensions.
- Added backend tests covering tree/list/open/save/create/delete/rename/security cases.
- Added frontend API client and wired sidebar open/save to backend with sample fallback.
- Verified frontend build and backend tests.

**Verification commands:**

```bash
cd /opt/data/work/plantpad/frontend
npm run build

cd /opt/data/work/plantpad/backend
. .venv/bin/activate
pytest -q
```

**Stop/resume note:** If stopping after this checkpoint, next checkpoint is Checkpoint 4.

---

## Checkpoint 4 — PlantUML render + live preview

**Status:** COMPLETE

**Objective:** Render actual PlantUML source to SVG through backend and show it in the preview pane.

**Completed work:**
- Added renderer models and `/api/render/svg` backend endpoint.
- Added subprocess wrapper for Java PlantUML jar with `-DPLANTUML_SECURITY_PROFILE=SECURE`, SVG output, temp directories, timeout handling, source-size limit, and cleanup.
- Added structured render success/error responses with SVG dimensions and best-effort syntax line extraction.
- Added backend tests for successful render, PlantUML syntax errors, and oversized source rejection using mocked PlantUML subprocess execution.
- Added frontend `renderSvg` API client, debounced live preview flow, preview error UI, and SVG injection container.
- Verified Docker can run the official `plantuml/plantuml` image on this host, but host Java/Graphviz are not installed directly; final app runtime will be provided in the Docker image during Checkpoint 7.
- Verified frontend build and backend tests.

**Verification commands:**

```bash
cd /opt/data/work/plantpad/frontend
npm run build

cd /opt/data/work/plantpad/backend
. .venv/bin/activate
pytest -q

# Optional host capability check used during implementation:
docker run --rm plantuml/plantuml -version
```

**Stop/resume note:** If stopping after this checkpoint, next checkpoint is Checkpoint 5.

---

## Checkpoint 5 — Export endpoints + UI wiring

**Status:** COMPLETE

**Objective:** Make the export modal download real SVG/PNG/PDF/TikZ files.

**Completed work:**
- Added `backend/app/export.py` with safe PlantUML subprocess export flow.
- Added `/api/export/{export_kind}` backend route supporting `svg`, `png`, `pdf`, and `tex`.
- Added attachment responses with correct `Content-Type` and `Content-Disposition` filenames.
- Added source-size limit, timeout handling, runtime missing errors, and structured PlantUML export errors.
- Added tests for SVG/PNG/PDF/TikZ exports plus export failure handling.
- Wired frontend export modal buttons to real downloads through `downloadExport()`.
- UI label uses `PGF/TikZ (.tex)` for TikZ/LaTeX output.
- Verified frontend build and backend tests.

**Verification commands:**

```bash
cd /opt/data/work/plantpad/frontend
npm run build

cd /opt/data/work/plantpad/backend
. .venv/bin/activate
pytest -q
```

**Stop/resume note:** If stopping after this checkpoint, next checkpoint is Checkpoint 6.

---

## Checkpoint 6 — Style assistant, templates, settings

**Status:** COMPLETE

**Objective:** Wire prototype style/template/settings UI to real source and local settings.

**Completed work:**
- Added `StyleAssistant` modal and style preset catalog.
- Added `applyStylePreset()` helper that inserts or replaces a bounded PlantPad style block in the current PlantUML source.
- Added `TemplateGallery` modal and starter templates for class, sequence, and component diagrams.
- Wired templates to create real `.puml` files through the backend file API under `templates/`.
- Added `SettingsModal` and localStorage-backed settings for render mode, autosave preference, and default export format.
- Wired header menu buttons for Templates, Style, and Settings.
- Verified frontend build and backend tests.

**Verification commands:**

```bash
cd /opt/data/work/plantpad/frontend
npm run build

cd /opt/data/work/plantpad/backend
. .venv/bin/activate
pytest -q
```

**Stop/resume note:** If stopping after this checkpoint, next checkpoint is Checkpoint 7.

---

## Checkpoint 7 — Docker + homelab deployment + QA

**Status:** IN PROGRESS

**Objective:** Package and deploy PlantPad on Tokushiro's server behind DockFlare/Cloudflare Access.

**Files to create/modify:**
- `Dockerfile`
- `.dockerignore`
- `docker-compose.yml`
- `/host/opt/homelab/docker-compose.yml` after local validation

**Acceptance criteria:**
- Docker image builds.
- Container serves frontend and backend.
- Java, PlantUML jar, and Graphviz available.
- Persistent `/data` mount works.
- DockFlare route is protected.
- End-to-end QA passes.

**Compose sketch:**

```yaml
  plantpad:
    image: plantpad:local
    container_name: plantpad
    restart: unless-stopped
    networks:
      - cloudflare-net
    volumes:
      - ./plantpad/data:/data
    environment:
      - PLANTPAD_DATA_DIR=/data
      - PLANTPAD_MAX_RENDER_SECONDS=20
      - PLANTPAD_MAX_SOURCE_BYTES=1048576
    labels:
      - "dockflare.enable=true"
      - "dockflare.hostname=plantuml.tokushiro.com"
      - "dockflare.service=http://plantpad:3000"
      - "dockflare.access.policy=authenticate"
      - "dockflare.access.group=approved-google-users"
```

---

## Final MVP Acceptance Criteria

- No CDN dependency.
- No runtime Babel.
- Real editable PlantUML source.
- Real local file persistence.
- Real PlantUML SVG preview.
- Export SVG/PNG/PDF/TikZ.
- Dockerized.
- Protected on `plantuml.tokushiro.com` or chosen hostname.
- Server restart does not lose diagrams.
- Render/file APIs have safety limits.

---

## Post-MVP Ideas

- Git integration.
- Multi-user collaboration.
- Diagram click-to-source mapping.
- Preview minimap.
- Share links.
- Version history.
- Mermaid/Kroki support.
- AI diagram generation.
