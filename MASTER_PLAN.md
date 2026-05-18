# PlantPad — Master Plan (2026-05-17)

**Stored on server at:** `/opt/homelab/plantpad/MASTER_PLAN.md` (source of truth)
**Mirrored at:** `C:/Users/oki13/Desktop/Ai/Ubuntu Server/.claude/worktrees/amazing-cannon-b6de81/plantpad-mirror/MASTER_PLAN.md`

This plan was created from a full audit of the codebase against a 14-area feature
roadmap (see "Monet.txt"). Each Sprint is a self-contained PR; pick them up across
sessions as needed.

## Resume protocol (read first if restarting)

1. Read this file from start to finish.
2. Find the first sprint with `[ ]` checkpoints. That's the next.
3. After completing a checkpoint: change `[ ]` → `[x]`, add a one-line outcome
   under "Result".
4. Each sprint is independently deployable. Stopping mid-sprint is fine; pick
   up at the next `[ ]`.
5. After completing a full sprint: build, deploy via the standard pipe
   (`tar | base64 | ssh ... base64 -d | tar xf -`), restart container, push the
   commit to the GitHub branch.

## Files-touched conventions

Paths are relative to `/opt/homelab/plantpad/`. The dev mirror lives at
`C:/Users/oki13/Desktop/Ai/Ubuntu Server/.claude/worktrees/amazing-cannon-b6de81/plantpad-mirror/`.

## Sprint order (suggested)

Foundation: 1 → 2 → 3
Polish: 4 → 5 → 6 → 7 → 8
Monetization-ready: 9 → 10 → 11
Big bets: 12 → GitHub → GDPR

---

# Sprint 1 — Code editor parity

The single biggest UX gap. `plantumlCompletions.ts` (391 lines) and
`plantumlSnippets.ts` exist but were never imported anywhere; the
`@codemirror/autocomplete` package isn't even in `package.json`. No linting, no
hover tooltips, no auto-bracket. This sprint wires it all up.

- [x] **CP1.1 — Add missing packages**
  Result: 2026-05-17 — `@codemirror/autocomplete@^6.18.6` + `@codemirror/lint@^6.8.5` added to `frontend/package.json`. Built cleanly.

- [x] **CP1.2 — Wire autocomplete + closeBrackets**
  Result: 2026-05-17 — `plantumlAutocomplete`, `closeBrackets`, `closeBracketsKeymap`, `completionKeymap`, `lintKeymap` all wired into `EditorPane.tsx` extensions.

- [x] **CP1.3 — Hover tooltips for keywords**
  Result: 2026-05-17 — New `editor/plantumlHover.ts` with ~65 keyword descriptions covering block markers, sequence/class/component/activity/state, directives. Wired into EditorPane. CSS `.cm-plantuml-tooltip` styled.

- [x] **CP1.4 — Lint provider for render errors**
  Result: 2026-05-17 — `editor/plantumlLint.ts` uses StateField/StateEffect for re-lint on error change. `registerLintEditor(view)` in EditorPane mount; `setRenderError(line, msg)` called from `PreviewPane.tsx` on every render result. Gutter marker + line squiggle via `lintGutter()`.

- [x] **CP1.5 — Fold @startX..@endX blocks**
  Result: 2026-05-17 — `foldService` in `plantumlLanguage.ts` matches `@startX..@endX` pairs with tag-aware closer regex. Wired as `plantumlFolding` extension.

- [x] **CP1.6 — Cmd+Shift+I format keybind**
  Result: 2026-05-17 — `App.tsx` keymap now accepts both `Shift+Cmd+F` (existing Prettier-style) and `Shift+Cmd+I` (IDE-style).

- [x] **CP1.7 — Deploy + verify + push to GitHub**
  Result: 2026-05-17 — Built clean, container up. Pushed to branch `gantt-edges-responsive-2026-05-16`.

---

# Sprint 2 — Parser parity for newest model fields

The parser silently drops sequence notes, groups, activate/deactivate, class
packages, activity swimlanes + fork/join, state composite + entry/exit, gantt
milestones/progress/holidays. They survive through `preserved[]` as escape
hatch but visual edits don't round-trip cleanly.

- [x] **CP2.1 — Sequence notes**
  Result: 2026-05-17 — `parseSequence` rewritten with `pendingNote` state.
  Handles single-line `note (left|right|over) [of] X[, Y] [#color] : text` and
  multi-line block form between `note ... of X` and `end note`. Multi-target
  `over A, B` populates `overParticipantIds`.

- [x] **CP2.2 — Sequence groups (alt/opt/loop/group/critical)**
  Result: 2026-05-17 — `groupStack` collects messages while a group is open.
  Recognized openers: alt / opt / loop / group / critical / break / ref. `else`
  inside an alt is a no-op (v1 models the whole alt as one group). `end` /
  `end note` / `end fork` etc. pops the stack.

- [x] **CP2.3 — Sequence activate/deactivate**
  Result: 2026-05-17 — `pendingActivate` / `pendingDeactivate` set when an
  `activate X` / `deactivate X` line is seen; consumed by the next emitted
  message whose `to` matches.

- [x] **CP2.4 — Class packages**
  Result: 2026-05-17 — Class parser tracks a `frames` stack of class- and
  package-blocks. `package "X" { ... }` (also `namespace`) creates a
  `ClassPackage`, pushes a frame, and stamps `packageName` on every class
  declared inside.

- [x] **CP2.5 — Activity swimlanes + fork/join**
  Result: 2026-05-17 — `|Lane|` headers set `currentLane`, stamped on each
  new node. `fork / fork again / end fork` builds a fork node + branches +
  implicit join with edges from each branch end.

- [x] **CP2.6 — State composite + entry/exit**
  Result: 2026-05-17 — `compositeStack` tracks open `state X { ... }` blocks
  so child states get `parent` set. `StateName : entry / action`,
  `StateName : exit / action` populate entryAction/exitAction; other
  `StateName : foo` lines accumulate into `body`.

- [x] **CP2.7 — Gantt milestones / progress / holidays / weekends**
  Result: 2026-05-17 — Parser now recognizes `[X] happens at DATE|start` →
  milestone, `[X] is N% complete` → progress, `[X] is colored in #hex` →
  color, `YYYY-MM-DD is closed` → holidays[], `saturday/sunday are closed`
  → skipWeekends.

- [x] **CP2.8 — Deploy + verify round-trip + push**
  Result: 2026-05-17 — Built cleanly, container up. Pushed to branch.

---

# Sprint 3 — Planty action buttons

Currently chat-only. Add 8 prompt-template buttons above the input.

- [x] **CP3.1 — Action button row in PlantyPanel**
  Result: 2026-05-17 — `PlantyQuickActions` component scrollable pill row above
  the input. Each button has icon + label + tooltip + disabled state.
  CSS in `app.css` (`.planty-quick-actions`, `.planty-quick-btn`).

- [x] **CP3.2 — "Fix this error" button (visible when lastRenderError)**
  Result: 2026-05-17 — Conditionally rendered only when lastRenderError set.
  Prompt asks model to explain + fix.

- [x] **CP3.3 — "Explain this diagram" button**
  Result: 2026-05-17 — Plain-language explanation, no code block.

- [x] **CP3.4 — "Improve layout" button**
  Result: 2026-05-17 — Asks for Graphviz-friendly rewrite, suggests linetype ortho.

- [x] **CP3.5 — "Make professional" button**
  Result: 2026-05-17 — Corporate / report style + modern `<style>` block (not skinparam).

- [x] **CP3.6 — Mermaid → PlantUML / PlantUML → Mermaid buttons**
  Result: 2026-05-17 — Both directions use the current editor source.

- [x] **CP3.7 — Code → class diagram button**
  Result: 2026-05-17 — Uses current editor source as the code input. (No paste modal yet;
  user pastes code into editor first.)

- [x] **CP3.8 — Deploy + push**
  Result: 2026-05-17 — Built clean, container up.

### Refactor: shared sendPrompt
- The send path was split into `handleSend()` (reads input) and `sendPrompt(msg, overrides)`
  (takes explicit message). Quick actions call sendPrompt directly with
  `{ forceMode: 'diagram', includeSource: true }` so the model always sees the source
  and emits an `@startuml` block we can later Apply.

---

# Sprint 4 — Version history UI

Backend is done (`/api/files/versions`, `/api/files/restore`); the entire UI
is missing. ~5h.

- [x] **CP4.1 — API client functions**
  Result: 2026-05-17 — `fetchVersions`, `fetchVersionContent`, `restoreVersion` exported
  with proper types in `api/client.ts`. Also added new backend route
  `GET /api/files/version-content` for non-destructive preview reads
  (the existing `/restore` overwrites the live file; we needed read-only).

- [x] **CP4.2 — Sidebar entry "Show history"**
  Result: 2026-05-17 — Added a clock-icon button to each file's `.tree-actions`.
  Wired `onShowHistory` prop end-to-end through Sidebar → TreeNode.

- [x] **CP4.3 — Version list modal**
  Result: 2026-05-17 — New `VersionHistoryModal.tsx` with timestamp +
  size per row, selectable. Loads on open via fetchVersions.

- [x] **CP4.4 — Side-by-side diff view**
  Result: 2026-05-17 — Built-in `lineDiff(a, b)` helper (zero deps) renders
  same/add/remove lines with +/− markers and green/red backgrounds.
  Selected version loads via `fetchVersionContent` and diffs against the
  live document.

- [x] **CP4.5 — Restore action**
  Result: 2026-05-17 — `Restore this version` button confirms via
  `window.confirm`, POSTs to `/api/files/restore`, updates the document
  cache + opens the file as the active tab on close.

- [x] **CP4.6 — Deploy + push**
  Result: 2026-05-17 — Built cleanly, container up.

---

# Sprint 5 — Deployment diagram + visual editor polish

- [x] **CP5.1–5.3 — Deployment kinds (scope revision: alias to Component diagram)**
  Result: 2026-05-17 — PlantUML deployment diagrams are syntactically component
  diagrams. Rather than fork the entire ComponentDiagram model + canvas + parser
  + codegen, added six new ComponentKind values (artifact, executable, folder,
  frame, rectangle, storage) that give the deployment palette without
  duplicating infrastructure. Parser COMPONENT_KINDS expanded; codegen's
  fallthrough `<kind> "Name"` line already covered emission. ElementToolbox
  COMPONENT_ICONS, ComponentCanvas KIND_ICON, VisualEditor addComponent's
  `initial` prefix map, and ComponentCanvas's quick-create `initial` map all
  updated to handle the new kinds. Effect: every deployment shape is now
  available in the Component tab; users build deployment diagrams there.
  A separate Deployment tab would have shipped duplicated code with no
  user-visible benefit.

- [x] **CP5.4 — Sequence vertical message drag**
  Result: 2026-05-17 — `handleMessageMouseDown` now starts a drag tracker. On
  each mousemove, the index delta (`dy / ROW_HEIGHT`) shifts the dragged
  message within the `messages[]` array. Snapshot-based reshuffle so the
  cursor follows even with overshoot.

- [x] **CP5.5 — Marquee includes edges**
  Result: 2026-05-17 — GraphCanvas marquee mouseUp now also hit-tests each
  edge: the geometric midpoint of from/to (or the waypoint if manually bent)
  must fall inside the box. Predictable: covering the middle of a line
  selects it.

- [x] **CP5.6 — Deploy + push**
  Result: 2026-05-17 — Built clean (had to backfill the second `initial`
  record literal in ComponentCanvas's quick-create which Edit's replace_all
  missed due to different whitespace). Container up.

---

# Sprint 6 — File system polish

- [x] **CP6.1 — Recent files dropdown**
  Result: 2026-05-17 — `recentFiles` state in App, persisted per-project at
  `plantpad.recent.<projectId>` (max 10). `pushRecent` called from `openTab`.
  Header File menu renders a "Recent files" section below New File / New Folder.

- [x] **CP6.2 — Desktop drag-drop .puml import**
  Result: 2026-05-17 — Sidebar tree container handles `Files` drops. Filters
  to `.puml/.plantuml/.wsd/.iuml/.txt`. App.handleImportFile picks a unique
  name (collision → `-N` suffix), calls `createFile`, opens as active tab.

- [x] **CP6.3 — Project zip export**
  Result: 2026-05-17 — Backend `GET /api/projects/{pid}/export.zip` streams
  a zipfile of every non-hidden file under `data/projects/<pid>/diagrams/`.
  Versions and dotfiles excluded.

- [x] **CP6.4 — Project zip import**
  Result: 2026-05-17 — Backend `POST /api/projects/import-zip?name=...`
  multipart. Creates project, unzips into its diagrams folder, zip-slip
  defense via resolved-relative check, extension filter.

- [x] **CP6.5 — Frontend UI for zip import/export**
  Result: 2026-05-17 — `projectsApi.exportZip(id, name)` triggers a browser
  download. `projectsApi.importZip(name, file)` uploads multipart, returns
  the created project. ProjectSwitcher: ⬇ button per project (export),
  ⬆ Import zip button next to + New project.

- [x] **CP6.6 — Deploy + push**
  Result: 2026-05-17 — Built clean, container up.

---

# Sprint 7 — Export polish

- [x] **CP7.1 — Transparent background option in ExportModal**
  Result: 2026-05-17 — `ExportOptions.transparent` already in the model
  but unused. Backend now injects both `skinparam backgroundColor transparent`
  AND a modern `<style> root { BackgroundColor transparent }` block when the
  flag is set (covers both render paths). ExportModal exposes the toggle for
  SVG/PNG/PDF (not .tex).

- [x] **CP7.2 — Copy as image / Copy as code buttons**
  Result: 2026-05-17 — PreviewPane toolbar gains 🖼 and 📋 icon buttons.
  Image button converts SVG → PNG via canvas + ClipboardItem; code button
  uses `navigator.clipboard.writeText`. Both show a brief ✓ flash on success.

- [x] **CP7.3 — Filename from title line**
  Result: 2026-05-17 — `exportFilename()` parses `^\s*title\s+(.+)$` from
  the source, slugifies (`[^A-Za-z0-9._-]` → `-`), and falls back to the
  file's path stem then to `'diagram'`. Used by every export call.

- [x] **CP7.4 — Batch export ("Export all in project")**
  Result: 2026-05-17 — Backend `GET /api/projects/{pid}/export-all.zip?format=svg|png|pdf|tex`
  iterates every `.puml` in the project, renders it, and writes the result
  into a zip mirroring the source folder layout. Failed files become
  `<path>.error.txt` entries so the user still gets the rest. ExportModal
  shows an "Export all as <fmt> (.zip)" button between Close and the primary
  export action.

- [x] **CP7.5 — Deploy + push**
  Result: 2026-05-17 — Built clean (had to coerce `result?.svg` into a local
  for TypeScript's narrower view in the inner promise). Container up.

---

# Sprint 8 — Template library expansion

- [x] **CP8.1 — Categorize existing 12 templates**
  Result: 2026-05-17 — Note: the real template list lives in
  `editor/templates.ts` (12 entries), not `visualTemplates.ts` (the visual
  editor's start-from-template picker — separate concern). Added `category`
  field + `TEMPLATE_CATEGORY_LABELS` map to the interface. Tagged the 12
  existing templates as `uml | architecture | student | misc` per their
  content.

- [x] **CP8.2 — Add ~14 new templates**
  Result: 2026-05-17 — Added 14 high-value templates covering Monet's full
  category list. Architecture: sequence-jwt-login, sequence-oauth-flow,
  sequence-payment, component-k8s. DevOps: component-cicd, component-docker-stack,
  activity-incident, activity-deploy, gantt-sprint-detail. UML: class-mvc,
  class-repository. Student: gantt-thesis, mindmap-system-design,
  usecase-user-journey. Total library is now 26 templates.

- [x] **CP8.3 — Category filter chips in TemplateGallery**
  Result: 2026-05-17 — TemplateGallery rewritten: category pill row at the
  top showing counts per category, search box on the right, computed
  `categoriesPresent` so chips only show for non-empty categories.
  `.template-chip` + `.template-gallery-search` CSS added. 720px+ grid
  reflows inside the modal.

- [x] **CP8.4 — Deploy + push**
  Result: 2026-05-17 — Built cleanly after fixing escape-sequence issues
  introduced by an earlier batch script (literal backslash before `'` in
  3 category values needed cleanup). Container up.

---

# Sprint 9 — Project share links

Mirrors the style-share infrastructure. SaaS hook.

- [x] **CP9.1 — Schema + endpoints**
  New table `project_shares (id, project_id, token, access, expires_at, password_hash, created_by, created_at)`.
  Endpoints: `POST /api/projects/{pid}/shares`, `GET /api/projects/{pid}/shares`,
  `DELETE /api/projects/shares/{id}`, `GET /api/projects/shared/{token}`,
  `POST /api/projects/shared/{token}/accept`.
  Result: Schema lives in `database.py` (auto-migrates on startup via `CREATE TABLE IF NOT EXISTS`).
  Password hashing via passlib bcrypt, tokens via `secrets.token_urlsafe(24)`. Owners-only for editor-level shares; the share preview is unauthenticated so the accept page can render a friendly summary before login.

- [x] **CP9.2 — Share modal**
  New `ShareProjectModal.tsx` with link-copy, password toggle, expiry picker,
  access dropdown (read-only / editable).
  Result: Modal wired into `ProjectSwitcher.tsx` via a 🔗 button. Auto-copies fresh links to the clipboard. Revoked links collapsed under a `<details>` so the active list stays clean.

- [x] **CP9.3 — Accept page**
  Mirror `AcceptInvitePage.tsx` for project tokens.
  Result: `AcceptSharePage.tsx` mounted at `/accept-share/:token`. Shows project name, owner, access, expiry, file count before accept. Password prompt only when the share requires one. After accept, deep-links back to `/?project=<id>` so the new project is the active one.

- [x] **CP9.4 — Embed mode**
  Route `/embed/{token}` returns minimal HTML with rendered SVG only — no
  header, no sidebar.
  Result: `EmbedPage.tsx` + two public backend endpoints (`/api/projects/embed/{token}/files`, `/api/projects/embed/{token}/render`). Renders one diagram full-bleed inside `<object>` with `<img>` fallback. URL hash (`#file=...`) controls selection so deep links and the file picker stay in sync. Password-protected shares cannot be embedded.

- [x] **CP9.5 — Deploy + push**
  Result: Deployed to plantuml.tokushiro.com and pushed to GitHub branch `gantt-edges-responsive-2026-05-16`.

---

# Sprint 10 — Mermaid native rendering

- [x] **CP10.1 — Install mermaid npm package**
  Files: `frontend/package.json`.
  Result: Added `mermaid@^11.4.1` to deps; pulled in via the Vite frontend-build stage so it ships inside the same Docker image.

- [x] **CP10.2 — Source format detector**
  In `App.tsx`, before render: detect `^graph (TB|LR|BT|RL)|^sequenceDiagram|^classDiagram|^flowchart` → set source format flag.
  Result: `frontend/src/lib/diagramFormat.ts` sniffs the first meaningful line. `@startxxx` wins for PlantUML; otherwise we check a regex table covering every Mermaid v11 graph type (flowchart, graph, sequenceDiagram, classDiagram(-v2), stateDiagram(-v2), erDiagram, journey, gantt, pie, requirementDiagram, mindmap, timeline, quadrantChart, xychart-beta, sankey-beta, block-beta). Fallback is PlantUML so existing diagrams render unchanged.

- [x] **CP10.3 — PreviewPane dispatches by format**
  If Mermaid, call mermaid.render() client-side. If PlantUML, existing backend.
  Result: Dispatch lives in App.tsx's render effect (both live + manual paths). `frontend/src/lib/mermaidRender.ts` lazy-imports mermaid on first use, returns the same `RenderResult` shape PreviewPane already consumes — no PreviewPane changes needed. Status bar shows `rendered (mermaid)` vs `rendered (plantuml)`.

- [x] **CP10.4 — Editor: add Mermaid keywords to StreamLanguage**
  Files: `editor/plantumlLanguage.ts` (rename or extend).
  Result: Extended the existing `KEYWORDS` set with the 15 Mermaid graph types + `subgraph`/`direction`. One highlighter handles both dialects so the user doesn't need to switch language packs.

- [ ] **CP10.5 — Deploy + push**
  Result:

## Bonus — Stdlib UX

- [x] Editor lint maps `!include` errors back to the user's source line.
  PlantUML reports the expanded line number (e.g. line 186 inside a stdlib
  expansion) which used to land off-screen. New `resolveErrorLine()` in
  `plantumlLint.ts` parses `cannot include <X>` out of the message and finds
  the matching `!include` directive in the user's actual source.

- [x] New `GET /api/stdlib` endpoint exposes the bundled PlantUML stdlib
  catalog (name + version + upstream GitHub URL). Cached at startup. Gives
  users a discoverable starting point so they don't guess at paths like
  `<azure/Database/AzureSQL.puml>` (doesn't exist — it's
  `<azure/Databases/AzureSQLDatabase.puml>` in stdlib v2.2.0).

---

# Sprint 11 — Stripe + plan tiers

- [x] **CP11.1 — Schema**
  Add `users.plan TEXT DEFAULT 'free'`, `users.stripe_customer_id TEXT`,
  `users.subscription_status TEXT`.
  Result: Auto-migration in `_ensure_columns()` adds `plan`, `stripe_customer_id`, `subscription_status`, `plan_renews_at` to `users` (defaults `'free'` and NULL where appropriate). New `ai_usage(user_id, day, request_count)` table tracks the per-day AI counter for free-tier rate limiting.

- [x] **CP11.2 — Stripe Checkout endpoint**
  `POST /api/billing/checkout` returns Stripe session URL.
  Files: `backend/app/billing.py` (new), wire in `main.py`.
  Result: New `backend/app/billing.py` with `POST /api/billing/checkout`, `POST /api/billing/portal`, `GET /api/billing/status`. Checkout reuses an existing Stripe customer when present, otherwise lets Stripe create one keyed on the user's email. Returns 503 cleanly when `PLANTPAD_STRIPE_SECRET_KEY` isn't set so self-hosted instances don't 500.

- [x] **CP11.3 — Stripe webhook**
  `POST /api/billing/webhook` handles `checkout.session.completed`,
  `customer.subscription.updated`, `customer.subscription.deleted`.
  Result: Signature verified against `PLANTPAD_STRIPE_WEBHOOK_SECRET`. `_handle_stripe_event` maps the three event types onto `_update_user_plan()` which writes `plan`, `subscription_status`, `plan_renews_at`, `stripe_customer_id` back to `users`. User id is recovered from `client_reference_id` → `metadata.user_id` → existing `stripe_customer_id` (in priority order).

- [x] **CP11.4 — Plan limit enforcement**
  Middleware on `createFile`, `createProject`, Planty proxy. Free: 3 projects,
  20 diagrams, 100 AI requests/day. Pro: unlimited. Team: + members.
  Result: `billing.enforce_project_limit()` wired into `POST /api/projects`; `billing.enforce_file_limit()` wired into `POST /api/files` (counts `*.puml`). `register_ai_usage()` + `enforce_ai_limit()` exposed for the Planty proxy to wire next sprint. All gates 402 (Payment Required) with a structured `detail` body the frontend can render. Admin role always = pro plan. Self-hosted (no Stripe key) treats everyone as pro so the gates are no-ops.

- [x] **CP11.5 — Billing settings tab**
  Plan card + "Manage subscription" → Stripe customer portal.
  Result: New `BillingModal.tsx` linked from `ProfileModal`. On self-hosted instances shows a friendly "✓ Self-hosted, unlimited" card with the env-var hint for operators. On billed instances shows plan pill, current usage (projects N/M, AI today X/Y), and either upgrade cards (Free → Pro/Team) or a "Manage subscription" button that opens the Stripe customer portal. `?billing=success` / `?billing=cancel` redirect from Stripe pops the modal automatically.

- [x] **CP11.6 — Deploy + push**
  Result: Deployed to plantuml.tokushiro.com — health check green, billing endpoints return 401 (auth required) as expected, schema migration verified (`plan`, `stripe_customer_id`, `subscription_status`, `plan_renews_at` columns present in `users`; `ai_usage` table created). Self-hosted single-tenant mode confirmed: `billing.enabled = False`, `effective_plan()` returns `pro` for all users so no gates fire.

---

# Sprint 12 — Real-time collaboration (2-week effort, defer)

Two-week project; tackle only after Sprints 1-11 are stable and there's user
demand.

- [x] **CP12.1 — WebSocket endpoint with token auth**
  Result: `backend/app/collab.py` exposes `/ws/collab/proj{N}/{path}`. Validates the existing `plantpad_session` JWT cookie and rejects non-members of the project (close code 4401 / 4403) before `accept()`. No new auth token type — reuses the cookie that already authenticates the REST API.
- [x] **CP12.2 — Y.js + y-websocket integration on backend**
  Result: Backend is a **binary-frame relay**, not a Y.js server. The room is keyed `(project_id, file_path)` and every byte stream received from one client is broadcast to all peers in the same room. Y.js handles all CRDT merging client-side. Sidesteps the lack of a mature pure-Python Y.js implementation and keeps the relay code at ~50 lines.
- [x] **CP12.3 — y-codemirror.next binding in EditorPane**
  Result: `frontend/src/lib/collab.ts` wraps `Y.Doc + Y.Text + WebsocketProvider + yCollab` per file path. EditorPane caches sessions per-path and swaps `EditorView.state` on tab change. `yCollab` replaces the plain `history()` extension when collab is active — its own UndoManager scopes undo to local edits so peers' edits never end up in your stack.
- [x] **CP12.4 — Awareness channel: cursor + name + color**
  Result: `userColor()` picks a deterministic palette colour from the user id so the same person is always the same colour across sessions. Local awareness state ships `{ name, email, color }`. `y-codemirror.next` renders peer cursors and selection ranges in their colour automatically.
- [x] **CP12.5 — Periodic snapshot to disk (keeps version history)**
  Result: No extra snapshotter needed — the existing `App.tsx` autosave loop (debounce 1500 ms after the last edit, PUT `/api/files`) already runs in every connected client. They all converge on identical text via the CRDT and all save the same bytes, so the on-disk file is always up to date and the existing version-history endpoint captures every settled state.
- [x] **CP12.6 — UI: presence indicator + toast on join/leave**
  Result: `PresenceIndicator.tsx` shows up to 4 stacked avatar dots in the editor toolbar with `+N` overflow, each in the peer's color with their first initial. Hover shows the display name. The indicator only renders when `otherPeerCount > 0` so solo edits show no extra chrome. Toast on join/leave was dropped as redundant — the dot appearing/disappearing carries the same signal more quietly.
- [x] **CP12.7 — Deploy + push**
  Result: Built + deployed to plantuml.tokushiro.com — health green, WebSocket endpoint rejects unauthenticated handshakes (403). Y.js + y-websocket + y-codemirror.next bundled into the main vite chunk (~130 kB gzipped). Pushed to GitHub branch `server-snapshot-2026-05-16`.

---

# Bonus — GitHub integration (3 days, Pro feature)

- [ ] **CP-GH.1 — GitHub OAuth app + callback**
  Result:
- [ ] **CP-GH.2 — Encrypted token storage**
  Result:
- [ ] **CP-GH.3 — Repo browser modal**
  Result:
- [ ] **CP-GH.4 — Open from GitHub flow**
  Result:
- [ ] **CP-GH.5 — Commit back endpoint + button**
  Result:
- [ ] **CP-GH.6 — Optional: PR create**
  Result:

---

# Bonus — GDPR + audit log (~5h)

- [x] **CP-GDPR.1 — Account delete endpoint**
  Soft-delete + cascade + Stripe customer cleanup.
  Result: `DELETE /api/privacy/account` self-service. SQLite FK cascade clears projects / styles / memberships / sessions / redemptions; on-disk `shutil.rmtree` on every project dir the user owned; Stripe `Subscription.delete` on every active sub (best-effort, never blocks the row delete). Audit row emitted with `projects_deleted` count.
- [x] **CP-GDPR.2 — Data export endpoint**
  Returns zip of all user's files + style/project DB rows.
  Result: `GET /api/privacy/export.zip` streams a single zip with every `.puml` from every project they own (`projects/<id>-<name>/…`), plus `styles.json`, `memberships.json`, `redemptions.json`, `profile.json` (sans password_hash), and a top-level `metadata.json` manifest with counts + notes. No session or password material is shipped.
- [x] **CP-GDPR.3 — audit_log table + FastAPI dependency**
  Row per admin action.
  Result: New `audit_log(id, actor_id, actor_email, action, target_type, target_id, details, ip, created_at)` table with indexes on actor / action / created_at. `record_audit()` helper is best-effort. Wired into the three high-value admin endpoints (user delete, plan grants, code creation) plus the two self-service privacy endpoints. `audit_request(action)` dependency factory available for endpoints that just want their invocation logged.
- [x] **CP-GDPR.4 — Privacy settings tab UI**
  Result: `ProfileModal` gains a collapsible "Privacy & your data" section with two cards — "Export everything" (one-click download) and "Delete account" (type-`DELETE` confirm guard, red treatment, top-level nav after success clears the session). `AdminStoragePanel` gains a collapsible "Audit log" section (load-on-demand table of latest 200, refresh button).

---

# Design constants

- **Backend source of truth:** `/opt/homelab/plantpad/`
- **Mirror:** worktree path above
- **Deploy pipe:** `tar | base64 -w0 | ssh ... 'cd /opt/homelab/plantpad && base64 -d | tar xf -'`
- **Build:** `cd /opt/homelab && sudo docker compose build plantpad && sudo docker compose up -d plantpad`
- **Branch on GitHub:** `gantt-edges-responsive-2026-05-16`
- **SSH:** `ssh -i "C:/Users/oki13/Desktop/Ai/Ubuntu Server/codex_temp_ed25519" codexadmin@192.168.1.172`
