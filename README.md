# PlantPad

A self-hosted PlantUML workspace. Live preview, multi-project file tree, themed styles, multi-user collaboration, and exports to SVG / PNG / PDF / LaTeX, including a PDF mode whose page is exactly the diagram size.

![status](https://img.shields.io/badge/status-self--hosted-22c55e)
![python](https://img.shields.io/badge/backend-FastAPI-009688)
![ts](https://img.shields.io/badge/frontend-React%20%2B%20Vite-61dafb)

---

## What's inside

| Area | Highlights |
|---|---|
| **Editor** | CodeMirror 6 with PlantUML syntax + snippets, autosave (debounced), tab management, per-file version history, command palette. |
| **Preview** | Free 2D pannable canvas (mouse drag), wheel-zoom around cursor, fit-to-pane, render cache invalidated by style/global changes. Optional manual-render mode. |
| **Styles** | Live Style Studio with ~90 controls across 8 sections (Global / Sequence / Class / Activity / Component / State / Use Case / Notes). Styles are PlantUML `<style>` sheets (CSS) plus the few settings only skinparams can express, generated from the visual form and editable as text. Color picker + hex input, swappable preview templates, optional auto-render. Built-in themes grouped by category (Serious / Stylish / Fun / Dark / Paper / Advanced). Fork any built-in into your own editable style. Per-file or **global** application, share via link or directly to a user. Named style classes can be applied per element. Guides: [style studio](docs/style-studio-guide.md) · [skinparam migration](docs/skinparam-migration.md) · [style classes](docs/style-classes-guide.md). |
| **Multi-user** | Email/password and Google OAuth. Admin invites either as email-only (recipient picks Google or sets a password on accept) or with a starter password. Pending-invite manager: copy link, resend, cancel. Per-project member roles (owner / editor / viewer) with collab notification emails. Per-user storage with admin-side storage panel. |
| **Profile** | Gravatar avatar with optional custom URL. Create-password (for Google-only accounts), change-password, forgot-password (signed reset link, 30 min TTL). Sign-in-method chips. |
| **Exports** | SVG, PNG (Cairo), PDF (XeTeX), **PDF (1:1 diagram size)** — a vector PDF whose page matches the diagram's own dimensions — and PGF/TikZ `.tex`. Global style is bundled into the exported source. Sizing and caveats: [docs/pdf-1to1-export.md](docs/pdf-1to1-export.md). Markdown documents can be downloaded as PDF, DOCX or ODP from the workspace preview (see below). |
| **MCP server** | stdio [Model Context Protocol](https://modelcontextprotocol.io) server so agents can list/create/delete projects, files and folders and render diagrams. Python package in [`mcp_server/`](mcp_server/README.md). |

## Stack

- **Backend**: Python 3.13, FastAPI, SQLite (auth + projects + styles), passlib + bcrypt, JWT cookies, Java + one of several selectable PlantUML jars for rendering, CairoSVG + XeTeX for export.
- **Frontend**: React 19, TypeScript, Vite, CodeMirror 6.
- **Deploy**: Docker Compose. Multi-stage Dockerfile builds the frontend with Node 20 then runs FastAPI on Python 3.13 slim. Designed to live behind Cloudflare via [DockFlare](https://github.com/dockflare) labels. On the dreamsasi host it runs as live plus two staging environments — see [docs/environments.md](docs/environments.md).

## Quick start (Docker Compose)

```bash
git clone https://github.com/Tokushiro/PlantPad.git
cd PlantPad
cp .env.example .env
# Fill in PLANTPAD_JWT_SECRET (openssl rand -hex 32), admin email/password, and optionally
# Google OAuth + SMTP. See .env.example for every variable.
docker compose up -d
# UI on http://localhost:3000 (or whatever PLANTPAD_APP_URL points at).
```

First request after startup creates the admin user from `PLANTPAD_ADMIN_EMAIL` / `PLANTPAD_ADMIN_PASSWORD`. Sign in, open `/admin` (Edit → Admin), invite teammates.

## Local development

```bash
# Backend
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
PLANTPAD_DATA_DIR=./data uvicorn app.main:app --reload

# Frontend (separate terminal)
cd frontend
npm install
npm run dev
```

Vite dev server proxies `/api/*` to the backend.

## Architecture

```
plantpad/
├── backend/
│   └── app/
│       ├── main.py         FastAPI app + workspace/render/export endpoints
│       ├── auth.py         JWT session cookies, login, Google OAuth, password reset
│       ├── admin.py        admin invites, user list, storage panel
│       ├── projects.py     projects + members + auto-create personal project
│       ├── styles.py       per-user style CRUD + share-by-link + share-with-user
│       ├── email.py        transactional emails (HTML templates)
│       ├── workspace.py    per-project diagram tree, file CRUD, version history
│       ├── renderer.py     PlantUML SVG rendering + sanitizer for deprecated skinparams
│       ├── plantuml_versions.py  PlantUML jar registry, resolution and admin API
│       ├── export.py       SVG/PNG/PDF/1:1-PDF/TikZ export pipeline
│       ├── database.py     SQLite schema + idempotent migrations
│       ├── config.py       Pydantic settings (env-driven)
│       ├── security.py     workspace path resolution + extension allow-list
│       └── models.py       Pydantic request/response models
├── frontend/
│   └── src/
│       ├── App.tsx
│       ├── components/     Header, Sidebar, Tabs, EditorPane, PreviewPane, …
│       │                   ProfileModal, LoginPage, AcceptInvitePage,
│       │                   ResetPasswordPage, AdminStoragePanel, MemberModal,
│       │                   StyleAssistant, StyleCreator,
│       │                   StylePreviewPane, visual/{Sequence,Class}Canvas
│       ├── api/client.ts   typed REST clients
│       ├── contexts/AuthContext.tsx
│       ├── editor/         CodeMirror language + snippets + built-in style presets
│       ├── lib/            PlantUML parser/codegen + style property model
│       └── styles/app.css
├── Dockerfile              multi-stage build
├── docker-compose.yml      one-shot service
├── .env.example
└── README.md
```

## Notable defaults & behaviours

- **Autosave**: 1.5s debounced; per-user, per-project file persistence.
- **Render cache**: keyed by `(path, source, globalStyle)` — change a style and the preview re-renders.
- **CSS styles**: the Style Studio, the 16 presets, the templates and the editor snippets emit PlantUML `<style>` rules instead of skinparams. Eleven settings that CSS cannot express (`defaultFont*`, `ArrowThickness`, `roundCorner`, `padding`, `Nodesep`, `Ranksep`, `linetype`, `PackageStyle`, `ClassStereotypeFontColor`) are still emitted as skinparams ahead of the style block. Existing skinparam styles and hand-written skinparams keep rendering; the conversion table is [docs/skinparam-migration.md](docs/skinparam-migration.md).
- **Deprecated skinparams**: `skinparam handwritten` is rewritten to `!option handwritten`, `skinparam padding` is dropped server-side, so user-imported styles render cleanly.
- **Block unknown Google accounts**: OAuth callback only accepts emails that match an existing user or an unaccepted invite — random Google users can't create accounts.
- **PlantUML versions**: the image ships 1.2026.3 `-pdf` (the default) and 1.2026.10. Admins register, enable and pick the global default under `/admin → PlantUML versions`; project owners can pin a project default in project settings; the preview toolbar and Export Studio can override per render. Resolution is request → project → global → legacy row → `PLANTPAD_PLANTUML_JAR_PATH`. The default stays on the `-pdf` build because 1.2026.10 does not bundle Batik, so `<latex>` labels are not typeset there (the UI marks it). See [docs/plantuml-jar-versions.md](docs/plantuml-jar-versions.md).
- **Avatars**: a custom avatar URL wins; otherwise avatars resolve at read time to Gravatar from the trimmed, lowercased email (MD5), including for existing users, with `d=mp&s=…` so missing accounts still render. Configurable via `PLANTPAD_GRAVATAR_BASE_URL` / `_DEFAULT_IMAGE` / `_SIZE` and the Vite `VITE_GRAVATAR_*` build args.
- **Storage**: each user gets a `My Diagrams` project on first login; admins can browse all users' file trees from `/admin → Storage`.

## Markdown viewer

The workspace preview renders `.md` and `.markdown` files automatically, with no registration needed. The built-in docs at `/docs` use the same CommonMark and GitHub-flavored Markdown renderer: `react-markdown` 10.1.0 with `remark-gfm` 4.0.1.

To add a bundled doc, drop a `<name>.md` file into `frontend/src/content/docs/`. Use ASCII letters, digits and hyphens, starting with a letter or digit. The lowercased filename without `.md` becomes the slug at `/docs/<slug>`. The sidebar turns hyphens into spaces and capitalizes the words; `index.md` is **Overview**.

The viewer renders React elements, never raw HTML or `dangerouslySetInnerHTML`. It drops raw HTML with `skipHtml` and does not register `rehype-raw`. `react-markdown`'s `defaultUrlTransform` blanks unsafe schemes such as `javascript:`, `vbscript:` and `data:`. External HTTP(S) and protocol-relative links open in a new tab with `rel="noopener noreferrer"`. Images use lazy loading and `referrerPolicy="no-referrer"`.

Empty, oversized (over 200,000 characters) and unloadable documents show a fallback status message. An error boundary also shows a fallback status if rendering fails.

Tests live in `frontend/src/components/` and `frontend/src/lib/`. Run `cd frontend && npm test`.

## Exporting markdown documents

Open a `.md` or `.markdown` file in the workspace. In the Markdown preview toolbar, choose a format in the **Format** selector (`PDF`, `DOCX`, `ODP`) and click **Download**.

1. Pick the format.
2. Click **Download**. The button shows `Exporting PDF…` (or `DOCX…` / `ODP…`) while the server renders the current document.
3. The browser saves the file named from the document title, e.g. `Quarterly-Report.pdf`. The stem comes from the document's first heading (or the file name when there is no heading), with characters unsafe for file names replaced by `-`.

Only one export runs at a time; while it is in flight the selector and button are disabled. If the export fails, an inline `Export failed: …` message appears and the preview stays usable.

The control posts `{source, format, title, filename}` to `POST /api/documents/export` (signed-in session required). The response is the rendered file with its MIME type and `Content-Disposition`. Errors return 400 (invalid input or format), 413 (document too large) or 501/500.

| Format | What you get |
| --- | --- |
| **PDF** | A4 pages rendered with WeasyPrint: headings, nested lists, tables, code blocks, blockquotes, links (with the URL printed) and images (`data:` URIs and reachable `http(s)` images are embedded; unavailable images are skipped). |
| **DOCX** | A Word document with A4 page setup, native heading/list/quote/code styles, tables, clickable hyperlinks and embedded images (`data:` URIs or files under the export `base_dir`; remote image URLs show an unavailable placeholder). |
| **ODP** | A 16:9 OpenDocument presentation: one slide per top-level heading, following the mapping below. Images become `[image: alt]` placeholders and tables become text rows. |

Every export library is open-source and free for personal use; the full licence list is in [docs/document-export-dependencies.md](docs/document-export-dependencies.md) and the choice record in [docs/document-export-libraries.md](docs/document-export-libraries.md).

### ODP slide mapping

The complete rules, theme and failure modes are in [docs/odp-export.md](docs/odp-export.md). In short:

- **Title slide:** added when a title is supplied. The workspace button passes the first heading (or the file name), so a deck exported from the UI starts with a title slide; a title with no markdown content gives a one-slide deck.
- **`#` headings:** each starts a new slide and becomes the slide title (inline markup stripped to plain text). Consecutive headings still produce title-only slides.
- **`##` and deeper headings:** bold group labels on the current slide, not new slides; a label is moved to the next slide rather than left alone at the bottom.
- **Lists:** unordered items become real ODF bullets with three nesting levels (`•`, `–`, `·`; deeper nesting is capped at level three). Ordered items keep their literal `1.`, `2.`, … prefixes and get deeper indents when nested.
- **Paragraphs, quotes, code:** plain paragraphs become top-level bullets (task markers become `☐` / `☑`); blockquotes become indented italic paragraphs; fenced and indented code blocks become monospace lines with leading spaces kept (lines over 100 characters are wrapped).
- **Inline formatting:** bold, italic, inline code, strikethrough and `[label](url)` links are kept; only `http:`, `https:` and `mailto:` targets stay links, anything else renders as plain label text. Raw HTML is stripped to its text.
- **Unsupported constructs degrade instead of failing:** tables become one bullet per row with cells joined by ` | `, images become `[image: alt]` placeholders, horizontal rules are ignored and raw HTML blocks are treated as plain text.
- **Implicit slides:** content before the first `#` heading goes on an `Overview` slide; a document with no headings at all and no title uses a single `Slide 1`.
- **Overflow:** when the next block would overflow a slide (16 body-line units of capacity), a continuation slide titled `<title> (continued)` is started; oversized single blocks are split across continuation slides too. More than 500 slides, or more than 200,000 characters of markdown, is rejected with a clear size error. An empty document with no title raises `Cannot export an empty document: add a title or some markdown content.`

## License

MIT — see [LICENSE](LICENSE).
