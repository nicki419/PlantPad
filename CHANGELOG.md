# Changelog

Notable changes to this fork of [PlantPad](https://github.com/Tokushiro/PlantPad).
Newest first.

## Unreleased

### Added

- **Built-in Markdown viewer and documentation browser** — the workspace now
  previews `.md` and `.markdown` files with a scrollable Markdown pane instead
  of the PlantUML preview, and the new `/docs` page (plus `/docs/<slug>`)
  browses the bundled documentation in `frontend/src/content/docs/*.md`.
  Rendering uses `react-markdown` 10.1.0 with `remark-gfm` 4.0.1: raw HTML is
  dropped (`skipHtml`, no `rehype-raw`), unsafe URL schemes such as
  `javascript:` and `data:` are blanked, and external links open with
  `rel="noopener noreferrer"`. Input is capped at 200,000 characters, with
  fallback text for empty, oversized or unloadable documents. FastAPI's
  interactive API reference moved off `/docs` to `/api/docs` (Swagger UI) and
  `/api/redoc` (ReDoc) so the SPA owns `/docs`. See the README
  [Markdown viewer](README.md#markdown-viewer) section.
- **PDF export at 1:1 diagram size** — the new `pdf-1to1` export mode
  (**PDF (1:1 diagram size)** in Export Studio, `POST /api/export/pdf-1to1`)
  takes PlantUML's SVG output and paints it into a vector PDF whose page is
  exactly the diagram's size: 1 SVG px = 1 PDF pt, with `pt`/`pc`/`in`/`cm`/`mm`
  honoured and the `viewBox` used when `width`/`height` are missing or
  percentage-based. A 115 × 122 px diagram becomes a single 115 × 122 pt page
  with embedded fonts and no raster images. The existing `pdf` mode keeps its
  historical page size. Sizing, validation and caveats:
  [docs/pdf-1to1-export.md](docs/pdf-1to1-export.md).
- **MCP service container and public tunnel exposure** — the image now builds an
  `mcp` target and `docker-compose.host.yml` runs it as `plantpad-mcp`: streamable
  HTTP on port 3100, **no published port**, reachable only through the Cloudflare
  Tunnel at `https://plantpad-mcp.dreamsasi.de/mcp` (`/healthz` for liveness), sharing the
  live `/data` bind. The MCP container holds no application secrets — it validates
  PlantPad bearer tokens through `http://plantpad:3000/api/auth/session` — and the
  hostname carries an explicit Access *bypass* app because MCP clients cannot
  complete an interactive SSO redirect; the origin's `401` stays the gate.
  `deploy/mcp/constraints.txt` keeps the MCP image on the web app's ASGI stack
  (`mcp<1.28`, `starlette<0.42`). Deploy, verify and rollback steps:
  `docs/mcp-exposure.md`.
- **MCP end-to-end runbook** — `docs/mcp-e2e-runbook.md` records the public
  URLs, required env vars, tunnel/Access configuration, the 4-hour session
  behaviour, a 15-step external checklist with the results observed on
  2026-12-04 (including a token minted through the real web UI and the
  expiry/logout rejections at the edge), troubleshooting and known
  limitations.
- **Authenticated streamable HTTP for MCP** — `/mcp` requires a `kind='mcp'`
  bearer session and uses its user identity on every request. Invalid or
  expired sessions return a bearer `401`; introspection failures return `503`.
  `/healthz` is public. Configuration and checks: `docs/mcp-http-auth.md`.

### Changed

- **Web sessions last exactly four hours and are revoked server-side** — the
  30-day `plantpad_session` cookie is gone. Sessions are now rows in `sessions`
  with a `kind` (`web`/`mcp`), `revoked_at` and `last_seen_at`, and every
  request re-validates the row: `sha256(token)` must exist, must not be
  revoked, must not be past `expires_at`, and must not be older than
  `PLANTPAD_SESSION_TTL_SECONDS` (default `14400`) — the JWT's own `exp` is not
  trusted. Logout now revokes the row instead of only clearing the cookie, so a
  copied cookie stops working; a password reset revokes all of the user's
  sessions and a password change revokes every other one. Cookie writes are
  CSRF-protected (`plantpad_csrf` cookie + `X-CSRF-Token`, constant-time
  compare, bearer requests exempt), the cookie gains `Secure` when
  `PLANTPAD_APP_URL` is https, and `GET /api/auth/session` exposes the
  authenticated session for introspection. Existing sessions are invalidated
  by the deploy, so every user signs in once. Design note and manual test
  checklist: `docs/web-sessions.md`.

### Fixed

- **Gravatar avatars now resolve, including for existing users** — the avatar
  component hashed the email with SHA-256 (via async `crypto.subtle`), so every
  Gravatar URL pointed at a non-existent hash and registered users always got
  the default silhouette. Avatar resolution is now a pure function of the
  trimmed, lowercased email and whether a custom avatar exists: the frontend
  computes the required MD5 synchronously (no secure-context dependency) and
  requests `https://secure.gravatar.com/avatar/<hash>?d=mp&s=<2×size>` with
  `referrerPolicy="no-referrer"`, falling back to the local initial when the
  email is blank or the image fails to load. The API now resolves the same way
  at read time: `avatar_url` is the custom URL when set, otherwise the MD5
  Gravatar URL for the user's email (no stored state, so pre-existing accounts
  update without a migration); `custom_avatar_url` and `has_custom_avatar`
  keep the profile editor blank when Gravatar is in use. The endpoint, default
  image (`mp`) and size (`128`) are configurable with
  `PLANTPAD_GRAVATAR_BASE_URL`, `PLANTPAD_GRAVATAR_DEFAULT_IMAGE` and
  `PLANTPAD_GRAVATAR_SIZE` (frontend build: `VITE_GRAVATAR_BASE_URL`,
  `VITE_GRAVATAR_DEFAULT_IMAGE`). Tests cover RFC 1321 MD5 vectors, Gravatar
  URL generation/normalization, and the local fallback.
- **PDF export at 1:1 diagram size** now keeps the highlight backgrounds on
  added and removed text.
- **`docker compose build plantpad` built the MCP image instead of the web app** —
  the MCP stage was added as the Dockerfile's last stage, and a `build: .` block
  without `target:` builds the last stage, so the next `up` replaced the live web
  container with one running `python -m plantpad_mcp`. All compose files now pin
  `target: runtime` for the web service and the Dockerfile ends with
  `FROM runtime AS web` so a bare `docker build .` still yields the web app.
- **LaTeX markup in labels renders again (`<latex>`, including edge labels)** —
  `\frac`, `\text` and `\rotatebox` in edge labels, node labels and notes previously
  came out as un-typeset fallback text (`\frac{a}{b}`, `ext{plain}`, an unrotated
  `\rotatebox`) with no visible error. The image installed the plain PlantUML release
  jar, which bundles JLaTeXMath but not Batik, so PlantUML's formula-to-SVG conversion
  threw `ClassNotFoundException` and fell back. The image now installs
  `plantuml-pdf-<version>.jar` — the same PlantUML build with `batik-all` shaded in;
  ordinary diagrams render byte-identically. Regression tests assert the typeset SVG
  for `\frac`, `\text`, `\rotatebox` and a nested `\rotatebox{\frac}`. See
  `docs/repro/latex-edge-labels/README.md`.

- **PDF and PNG export text overflow with built-in style presets** — PlantUML
  measures labels using the same installed font that CairoSVG paints, so labels
  no longer spill out of boxes or get cut off by the page due to font substitution.

- **Labels can no longer paint outside their reserved box in PDF/PNG** — before
  CairoSVG rasterises, every label PlantUML bounded with `textLength` is measured
  with cairo's own metrics and fitted to that width: letter-spaced when barely too
  wide (browser `lengthAdjust` semantics), word-wrapped when the shape has vertical
  room, ellipsized otherwise, and clipped to the reserved box as a hard guarantee.
  Labels that already fit are left byte-for-byte untouched. Implementation:
  `backend/app/svg_text.py`.

### Added

- **MCP bearer tokens minted from Settings** — a signed-in user can open
  **Settings → MCP access**, mint an `mcp`-kind session token valid for the same
  four hours, see it once and copy it into an MCP client as
  `Authorization: Bearer …`. Tokens are listed and revocable through
  `GET /api/auth/sessions` and `DELETE /api/auth/sessions/{id}`, and an MCP
  server validates them by calling `GET /api/auth/session` (it needs no signing
  secret). The browser gets a fetch wrapper that adds the CSRF header to
  same-origin unsafe requests automatically, and `GET /api/auth/config` now
  reports `session_ttl_seconds`.

- **MCP deployment note** — `docs/mcp-deployment.md` records how the MCP server
  actually runs today (stdio spawned per client, no listener, no container, no
  health route), what the live container and DockFlare tunnel expose, and the
  target shape for making it web-reachable: upstream
  `http://plantpad-mcp:3100` with `/mcp` and `/healthz`, public
  `https://plantpad-mcp.dreamsasi.de`, the env vars the service needs, and the Cloudflare
  Access constraints (interactive SSO is impossible for MCP clients; the 4 h
  session must stay application-level). Documentation only — no deployment
  change.
- **PlantUML jar versions are managed and selectable** — the image now ships
  PlantUML 1.2026.10 alongside the existing 1.2026.3 `-pdf` build, and a
  persistent registry (`plantuml_versions`) records every usable jar with its
  version, SHA-256, source URL, file name and whether the build bundles Batik
  (`supports_latex`). Admins get a **PlantUML versions** tab under `/admin`
  (enable/disable, set the global default, JVM probe, register a jar already in
  the jar directory), project owners can pin a default in project settings, and
  the preview toolbar and Export Studio offer a per-render version picker.
  Resolution is explicit request → project default → global default → legacy row
  → `PLANTPAD_PLANTUML_JAR_PATH`, with unknown/disabled explicit slugs rejected
  as `422`; the render response and the `X-PlantUML-Version` export header say
  which jar was used. New installs and upgrades keep **1.2026.3 `-pdf`** as the
  default, so existing diagrams do not change. The MCP `render_plantuml` tool
  accepts the same `plantuml_version` slug. Design note:
  `docs/plantuml-jar-versions.md`.
- **MCP server for projects, files and rendering** — `mcp_server/` exposes eleven
  tools over stdio (`list_projects`, `create_project`, `delete_project`,
  `list_files`, `read_file`, `create_file`, `rename_file`, `delete_file`,
  `create_folder`, `delete_folder`, `render_plantuml`) so MCP clients such as
  Claude Desktop can drive a PlantPad workspace directly. Handlers reuse
  `backend/app` for storage, ACLs, the path guard and the render pipeline, so
  MCP edits appear in the web app immediately and renders match the preview.
  Destructive calls need `confirm: true` / `recursive: true`, every call returns
  a structured `{ok, tool, data|error}` envelope, and an end-to-end smoke test
  drives create project → folder → `.puml` → SVG render → list → delete over a
  real stdio session. See `mcp_server/README.md`.

- **PDF/PNG text-containment regression tests** — `backend/tests/test_pdf_containment.py`
  runs the reproduction diagrams (long class name/members, long activity action, decision
  and edge labels, the two built-in font presets, short-label controls) through the
  containment pass and the real PDF export path, then asserts every text run's box lies
  inside the width PlantUML reserved and inside its owning node — in the layout model and
  again in the exported PDF's text layer (`pdftotext -bbox`). A golden snapshot pins the
  short-label geometry, and two self-checking tests require the same checkers to fail on
  the pre-fix input so they cannot go vacuous. The backend CI job now installs
  `poppler-utils` and `fonts-dejavu-core` to run the PDF half. See
  `docs/pdf-export-text-overflow.md` §12.

- **Fail-closed Microsoft sign-in with Signal alerts** — when the Microsoft
  token exchange cannot obtain tokens (missing configuration, token-endpoint
  failure, unreachable endpoint) or the OAuth state / ID token is rejected, the
  sign-in is denied with a generic "Sign-in is temporarily unavailable. The team
  has been notified." message, and exactly one Signal alert is sent to the
  operator, de-duplicated to one per reason code per five minutes (claim released
  if delivery fails, so a later attempt retries). Alerts go to the configured
  signal-cli JSON-RPC daemon; if Signal is unconfigured the failure is logged and
  the sign-in still blocks. Container deployment reaches the host daemon through
  the `signal-relay` nginx sidecar. Runbook: `docs/signal-alerts.md`.

- **Named style classes** — a style can now define reusable classes
  (`BackgroundColor`, `LineColor`, `FontColor`, scopes, …) and elements opt in
  with a `<<pp-name>>` token, instead of every element inheriting one global
  style. Classes are stored per style (`classes`), composed server-side into the
  existing `<style>` injection, and reported as `resolved_source`; the render
  endpoint accepts unsaved classes for live preview and reports unresolved
  references as warnings. Documents and styles that use no classes render
  byte-identically to before. Design: `docs/class-based-styles.md`; usage and
  migration: `docs/style-classes-guide.md`. The Style Studio has a **Classes**
  tab for defining them, the preview renders a class sample, the properties
  panel offers per-element chips (with unresolved references flagged), and
  render warnings show in the status bar.

### Changed

- **The image is pinned to two PlantUML releases instead of one mutable jar** —
  PlantUML stopped publishing `plantuml-pdf-*.jar` after 1.2026.3, so the newest
  stable 1.2026.10 build has no Batik (`<latex>` labels fall back to un-typeset
  text). The Dockerfile downloads both jars into `/opt/plantuml/jars`, verifies
  their SHA-256 digests at build time, ships the GPL text, and keeps
  `/opt/plantuml/plantuml.jar` as a symlink to the 1.2026.3 `-pdf` build so the
  existing compose `PLANTPAD_PLANTUML_JAR_PATH` and bind-mounted deployments
  keep working. `PLANTPAD_PLANTUML_JAR_DIR` is now set explicitly in the compose
  files. Because resolution is strict, a deployment with no jar at all now
  returns `503 No PlantUML runtime available` instead of a `200` with
  `ok=false`. Provenance and digests: `docs/third-party-plantuml.md`.

- **The Style Studio writes CSS style sheets instead of skinparams** — a generated
  style, the 16 built-in presets, the cloud-deployment template and the editor
  snippet now emit a PlantUML `<style>` block (`root { Shadowing 0 }`,
  `element { class { BackGroundColor #FFFFF0 } }`, …) in place of the 95-line
  skinparam block. The generator is driven by one declarative
  `SKINPARAM_TO_CSS` table: 73 keys are ported to 74 widget rules, 11 keys that
  CSS cannot reproduce stay skinparams and are emitted before the block
  (`defaultFont*` for the class stereotype label, `ArrowThickness` for dashed
  arrows, `roundCorner` for notes, `padding`, `Nodesep`, `Ranksep`, `linetype`,
  `PackageStyle`, `ClassStereotypeFontColor`), and 11 inert keys are no longer
  emitted. Output is render-verified byte-identical on PlantUML 1.2026.3 for the
  studio default, every preset and a distinct-value theme across seven diagram
  families. The Library's raw paste import accepts a `<style>` block as well as
  `skinparam` / `!option` text. Existing styles, hand-written skinparams, presets
  already written into files and the render/export API are unchanged; legacy text
  still renders. New docs: [`docs/style-studio-guide.md`](docs/style-studio-guide.md)
  (CSS-first user guide, widget reference, recipes, precedence) and
  [`docs/skinparam-migration.md`](docs/skinparam-migration.md) (every old key and
  its replacement, the kept keys, and the controls that never had an effect).

### Removed

- **Visual editor (the drag-and-drop diagram canvas)** — diagrams are now edited as
  PlantUML text only. Removed: the editor shell, its 12 canvas/toolbox/properties-panel
  components, and the 7 libraries behind them (text↔model parser, model→text code
  generator, diagram model, starter templates, snap-to-grid, edge routing, pixel-width
  text fitting), 5,874 lines plus their 3 test files and ~120 CSS lines, and the header
  **Visual** toggle. Nothing else changed: saved `.puml` files, the text editor,
  autosave, preview, exports, the Style Studio, style classes (`<<pp-name>>` tokens are
  still typed in source), share links and the MCP server behave exactly as before; no
  migration was needed because the editor never had server-side state (no routes, no
  tables, no third-party package, no env flag). The dead state that only fed its
  properties panel — `settings.globalStyleClasses` and its `onSetGlobal` parameter — is
  gone too. The two shared helpers it used live on as
  `frontend/src/lib/styleClassModel.ts`, `styleClassRefs.ts` and `ids.ts`. Inventory and
  evidence: [`docs/visual-editor-inventory.md`](docs/visual-editor-inventory.md).
- **Workspace project switcher** — the sidebar project dropdown (chip + panel +
  its create-project dialog) is gone; project navigation now goes through the
  projects overview page or the sidebar's `← All projects` link.

- **AI assistant ("Planty")** — the whole feature is gone: the sidebar panel and
  its header toggle, `/api/planty/chat|providers|models`, the admin BYOK settings
  endpoints (`/api/admin/settings`), the per-user access toggle, the
  `planty_enabled` flag on user responses, and the Gemini / Groq / Ollama
  provider keys. No API key, database row, or environment variable remains; the
  `users.planty_enabled` column survives only as an unread, unused column on
  databases created before the removal. `httpx` stays (Google OAuth uses it).
  Upstream still ships the feature, so re-apply this removal when merging
  `upstream/main` — see `docs/upstream-sync.md`.
