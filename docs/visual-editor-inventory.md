# Visual editor inventory — everything to touch before removal

Prepared for the "remove the visual editor completely" decomposition (task `t_ce1cc07d`).
Scope: every file, symbol, asset, doc and config entry tied to the **SVG visual editor**
(the "Visual" toggle that renders a diagram as draggable boxes and round-trips it back to
PlantUML text). Classification rule: **editor-exclusive** items may be deleted; **shared**
items must be kept or split, never deleted.

Analysis method: term sweep over all tracked files (`git grep`), case-insensitive and
word-boundary where the term is a common substring; import-graph reachability from
`frontend/src/App.tsx` with and without `components/VisualEditor.tsx`; symbol-level import
extraction (which exports each shared module is consumed by whom); CSS selector use-site
scan; and a read of every backend route, schema statement and env key.

Baseline commit: `2afb139` on branch `wt/t_ce1cc07d` (main + MCP docs).

---

## 1. Headline findings

| Question | Answer |
|---|---|
| Editor-specific backend code (routes, services, models, migrations)? | **None.** Zero routes, zero DB tables/columns, zero background jobs. |
| Editor-specific third-party packages? | **None.** No WYSIWYG library is installed or imported. `package.json` and `package-lock.json` need no change. |
| Editor-specific env vars / feature flags / build wiring? | **None.** No env key, compose setting, Vite plugin or Dockerfile step. |
| Editor-specific binary/static assets? | **None.** Toolbox "icons" are inline Unicode glyphs; there is no `frontend/public/` and no SVG/PNG/font assets. |
| Where does the editor live? | 100% in `frontend/src`: 1 shell component, 12 canvas/toolbox components, 7 libs, 3 test files, 2 CSS blocks. |
| Size of the deletion | **5,874 lines** of editor-exclusive files, plus ~120 CSS lines, plus edits in 2 shared components (`App.tsx`, `Header.tsx`), plus **partial** removal from 2 shared libs (`visualModel.ts`, `plantumlCodegen.ts`). |
| Data migration needed? | **No.** Diagram content is plain `.puml` text in the workspace files; there is no editor state in the DB or localStorage. |
| Biggest hazard | `frontend/src/lib/visualModel.ts` and `frontend/src/lib/plantumlCodegen.ts` are **shared** with the Style Studio (style classes). Deleting either wholesale breaks the style features. Split first. |

Consequence for the sibling tasks: **`t_014fa69e` (backend) and `t_f45587df` (deps/build
config) have no removal work to do.** They should verify the zero-hit evidence below and
close, rather than inventing a migration or uninstalling packages. The real work is
`t_2dcc6f84` (frontend) plus the shared-module split described in §4.

---

## 2. Term sweep — every hit accounted for

Searched all tracked files (`git grep -l -i`), case-insensitive.

| Term | Hits | Where | Disposition |
|---|---|---|---|
| `wysiwyg` | 0 | — | Not used anywhere, including the lockfile. |
| `richtext` / `rich text` | 0 | — | Not used. |
| `visual editor` / `visual-editor` | 14 files | `README.md:18`, `frontend/src/styles/app.css:401-616`, `frontend/src/components/VisualEditor.tsx`, `frontend/src/components/Header.tsx:329`, `frontend/src/App.tsx:200`, `frontend/src/lib/visualTemplates.ts:1,12`, `frontend/src/lib/snap.ts:1`, `frontend/src/lib/styleClassEditor.ts:80` (comment), `CHANGELOG.md:79`, `docs/{class-based-styles,pdf-export-text-overflow,skinparam-inventory,skinparam-to-css-mapping,style-classes-guide,visual-regression}.md` | Code: delete (see §3–§5). Docs: edit (§8). Two are comments inside shared modules (`snap.ts` dies anyway; `styleClassEditor.ts:80` is a comment to reword). |
| `VisualEditor` | 3 files | `frontend/src/components/VisualEditor.tsx`, `frontend/src/App.tsx:27,1137`, `docs/class-based-styles.md:105` | Component delete; App import+usage strip; doc row rewrite. |
| `contenteditable` | 1 | `frontend/src/components/VisualEditor.tsx:472` (comment: "Don't hijack while typing in an input or contenteditable.") | Dies with the file. No HTML `contenteditable` attribute exists in the app. |
| `slate` (word-boundary) | 1 | `mcp_server/tests/test_server_stdio.py:35` ("Start from a clean PLANTPAD_* slate") | **False positive** — prose, not the Slate editor. Keep. |
| `trix` (word-boundary) | 0 | — (2,234 raw substring hits are `matrix`, `tests/`, etc.) | Not used. |
| `tinymce`, `ckeditor`, `quill`, `prosemirror`, `lexical`, `draft-js`, `tiptap`, `editorjs`, `froala`, `summernote`, `sanitize-html`, `dompurify` | 0 each | Checked both `frontend/src` and `frontend/package-lock.json` | No such dependency, no import, no transitive entry. |

Supporting sweeps used to find code that carries no literal term (the parser/codegen/canvas
modules are named after PlantUML, not "editor"):

- `git grep -il visual` → 45 files; the extra hits beyond the table are the Style Studio and
  render-regression code listed as **KEEP** in §6.
- Import-graph closure from `components/VisualEditor.tsx` → 26 files: 13 editor-exclusive
  components, 5 editor-exclusive libs, and 8 shared modules (§4). Three editor test files sit
  outside the closure because only tests import them.
- `git grep -n 'member-row|toolbox-|ve-'` → confirms which CSS selectors have live users (§5).

---

## 3. Frontend — editor-exclusive files (delete)

All paths relative to repo root. "Importers" is the complete list of importers at `2afb139`;
for items with a single importer the deletion is mechanical.

| Path | LOC | What it does | Importers | Class |
|---|---:|---|---|---|
| `frontend/src/components/VisualEditor.tsx` | 696 | The editor shell: diagram-type toggle (8 types), template modal, snap toggle, undo/redo stacks (80 deep), multi-select + clipboard + duplicate/nudge, unparseable-source warning banner with "Keep my text · go back", keyboard shortcuts (⌘Z/Y, ⌘D, ⌘C/V, del, arrows), mounts the canvas + toolbox + properties panel. Never calls the API — it only emits text through `onChange`. | `App.tsx:27,1137` | **DELETE** |
| `frontend/src/components/visual/SequenceCanvas.tsx` | 339 | SVG sequence diagram: participants, messages, drag, link handles, inline rename. | `VisualEditor.tsx` | **DELETE** |
| `frontend/src/components/visual/ClassCanvas.tsx` | 573 | Class diagram: class boxes, members, relationships, drag with snap/guides, edge routing. | `VisualEditor.tsx` | **DELETE** |
| `frontend/src/components/visual/ComponentCanvas.tsx` | 477 | Component diagram equivalents (components/interfaces, link styles). | `VisualEditor.tsx` | **DELETE** |
| `frontend/src/components/visual/GraphCanvas.tsx` | 484 | Shared node/edge engine for activity, state and use-case canvases; drag, selection, snap, `edgePath`, `InlineRename`. | `ActivityCanvas`, `StateCanvas`, `UseCaseCanvas` | **DELETE** |
| `frontend/src/components/visual/ActivityCanvas.tsx` | 108 | Thin wrapper over `GraphCanvas` for activity nodes (start/stop/action/decision/merge/note); uses `fitText`. | `VisualEditor.tsx` | **DELETE** |
| `frontend/src/components/visual/StateCanvas.tsx` | 94 | Wrapper over `GraphCanvas` for state diagrams. | `VisualEditor.tsx` | **DELETE** |
| `frontend/src/components/visual/UseCaseCanvas.tsx` | 111 | Wrapper over `GraphCanvas` for actor/use-case/boundary. | `VisualEditor.tsx` | **DELETE** |
| `frontend/src/components/visual/MindmapCanvas.tsx` | 242 | Radial mindmap layout with left/right sides. | `VisualEditor.tsx` | **DELETE** |
| `frontend/src/components/visual/GanttCanvas.tsx` | 243 | Gantt bars, project start-date input, task rows. | `VisualEditor.tsx` | **DELETE** |
| `frontend/src/components/visual/ElementToolbox.tsx` | 313 | Left palette for every diagram type; relationship/link-style pickers; Unicode glyph "icons". | `VisualEditor.tsx` | **DELETE** |
| `frontend/src/components/visual/PropertiesPanel.tsx` | 386 | Right inspector: name, kind, colour, stereotype, members, style-class chips (`availableClasses`). | `VisualEditor.tsx` | **DELETE** |
| `frontend/src/components/visual/InlineRename.tsx` | 61 | In-canvas rename input shared by the four canvases. | `ClassCanvas`, `ComponentCanvas`, `GraphCanvas`, `SequenceCanvas` | **DELETE** |
| `frontend/src/lib/plantumlParser.ts` | 794 | Text → `VisualDiagram` parser for 8 diagram types; preserves directives/`skinparam` lines (`PRESERVE_LINE_RE`, `extractClassRefs`, `stereotypeTokens`). | `VisualEditor.tsx`, `plantumlParser.test.ts` | **DELETE** |
| `frontend/src/lib/visualTemplates.ts` | 234 | `VISUAL_TEMPLATES`: starter sources for the editor's template modal. Distinct from `frontend/src/editor/templates.ts` (the shared text-template gallery) — do not confuse them. | `VisualEditor.tsx` | **DELETE** |
| `frontend/src/lib/snap.ts` | 110 | Snap-to-grid + smart alignment guides for drag-positioned canvases. | `ClassCanvas`, `ComponentCanvas`, `GraphCanvas` | **DELETE** |
| `frontend/src/lib/edgeRouting.ts` | 87 | Orthogonal/curved edge path computation for the SVG canvases. | `ClassCanvas`, `ComponentCanvas`, `GraphCanvas` | **DELETE** |
| `frontend/src/lib/fitText.ts` | 55 | Measured-pixel ellipsizing for fixed-size canvas shapes. | `ActivityCanvas`, `ClassCanvas`, `fitText.test.ts` | **DELETE** |
| `frontend/src/lib/plantumlParser.test.ts` | 179 | Unit tests for the parser (8 diagram types). | — | **DELETE** |
| `frontend/src/lib/fitText.test.ts` | 47 | Unit tests for `fitText`. | — | **DELETE** |
| `frontend/src/lib/plantumlCodegen.test.ts` | 241 | Codegen tests with a `classRefs` block. | — | **DELETE, except** the `classRefs` describe block (lines ~14–27) which covers the shared helper → move to the new `classRefs` module's test. |

Subtotal exclusive files: **5,874 LOC**. `plantumlCodegen.ts` (466) and
`visualModel.ts` (531) are the two shared files described next.

---

## 4. Shared modules that must be split, not deleted

These are imported by both the editor and the Style Studio / style-class features. Deleting
them wholesale breaks style classes, the Style Studio preview, or `App.tsx` at compile time.

### 4.1 `frontend/src/lib/visualModel.ts` (531 LOC) — diagram model + class utilities

| Lines | Content | Used by outside the editor? |
|---|---|---|
| 1–357 | Diagram type unions and interfaces (sequence, class, component, activity, state, use-case, mindmap, gantt), `empty*Diagram()` factories, `detectDiagramType()` | **No** — editor + parser + codegen only. Delete. |
| 359–361 | `makeId()` | **Yes** — `components/StyleCreator.tsx:3,76,80` (style class/declaration drafts). |
| 363–531 | Style-class helpers on elements: `STYLE_CLASS_PREFIX`, `STYLE_CLASS_NAME_RE`, `normalizeClassName`, `isValidClassName`, `elementClasses`, `setClasses`, `addClass`, `removeClass`, `hasClass`, `isClassCapable`, `emittableClassNames`, `unresolvedClasses`, `invalidClassNames`, `classReferenceWarnings` | **Yes** — `lib/styleClassEditor.ts:3` (`isValidClassName`, `normalizeClassName`, `STYLE_CLASS_NAME_RE`), `lib/styleClass.test.ts:2-16` (the whole helper set + `SequenceParticipant` type), and `lib/plantumlCodegen.ts:8` (`emittableClassNames`). |
| 386–393 | `ClassCapableElement` union — **names the diagram element types** (`SequenceParticipant`, `ClassElement`, …) | Only `PropertiesPanel.tsx` (editor). Must become a structural type (`{ classes?: string[]; kind?: string }`) so the diagram interfaces can go. |

**Required split:** move `makeId` (or a small `lib/ids.ts`) and lines 363–531 into a new
module such as `frontend/src/lib/styleClassModel.ts`, make `ClassCarrier` structural, then
delete `visualModel.ts`. Repoint `styleClassEditor.ts`, `StyleCreator.tsx`,
`styleClass.test.ts`. `styleClassEditor.ts:80`'s comment ("so the visual editor can reapply
its entire prelude") needs rewording.

### 4.2 `frontend/src/lib/plantumlCodegen.ts` (466 LOC) — diagram → text

| Lines | Content | Used outside the editor? |
|---|---|---|
| 17–19 | `classRefs(el)` → `" <<pp-a>> <<pp-b>>"` | **Yes** — `lib/styleClassPreview.ts:2,37` builds the Style Studio preview diagram with it. |
| 21–466 | `generateSequence/Class_/Component/Activity/State/UseCase/Mindmap/Gantt/PlantUML` + relationship symbols | Only `VisualEditor.tsx` and the parser/codegen tests. Delete. |

**Required split:** keep `classRefs` (3 lines + the `emittableClassNames` import from the new
class module) in e.g. `lib/styleClassRefs.ts`, update `styleClassPreview.ts` and the
`classRefs` tests, then delete `plantumlCodegen.ts`.

### 4.3 Shared files that consume the editor — edit, do not delete

| Path | Editor coupling | Action |
|---|---|---|
| `frontend/src/App.tsx` (1229) | `import { VisualEditor }` (:27); `visualMode` state (:201) + reset on tab change (:202); ⌘S handler that exists only because the editor unmounts `EditorPane` (:450–459); `visualMode`/`onToggleVisual` props to Header (:1085–1086); `{visualMode ? <VisualEditor …/> : <EditorPane …/>}` (:1136–1140). `handleChange`/`handleFormat` are shared and stay. | Strip the five editor sites; keep the ternary's `EditorPane` branch as the only branch (or drop the wrapper). |
| `frontend/src/components/Header.tsx` (375) | `visualMode: boolean` + `onToggleVisual: () => void` props (:185–186), destructure (:198), "Visual" toggle button (:327–334) gated on `hasActiveFile`. | Remove props + button. Header is otherwise shared. |
| `frontend/src/styles/app.css` (933) | Editor blocks: `401–441` (`/* Visual Editor */` … properties panel) and `531–616` (height fix, template picker, snap dot-grid, smart guides, `.ve-warning`, palette, class/graph canvases, `link-handle`). | Delete both ranges **except** the shared rules embedded in them: `.btn.sm.danger`/`:hover` (**439–440**, used by MemberModal, ProfileModal, ProjectCardMenu, projects pages), and `.style-import-divider`, `.style-import-hint`, `.style-raw-paste-input`, `.style-import-panel code` (**609–612**, used by `StyleAssistant.tsx`). `.field-label`/`.btn`/`.sm`/`.danger`/`.empty` are global utilities — the editor only scopes them. |
| `frontend/src/lib/styleClassEditor.ts` | Imports 3 class-name helpers from `visualModel` (:3); one comment mentions the visual editor (:80). | Repoint import after §4.1, reword comment. Otherwise shared (Style Creator, App, style preview). |
| `frontend/src/lib/styleClassPreview.ts` | Imports `classRefs` from `plantumlCodegen` (:2). | Repoint after §4.2. |
| `frontend/src/components/StyleCreator.tsx` | Imports `makeId` from `visualModel` (:3). | Repoint after §4.1. |

---

## 5. CSS detail (for the frontend removal task)

Editor-exclusive selectors (all use sites are editor files unless noted):
`.visual-editor`, `.visual-editor-toolbar`, `.visual-editor-body` (+`.snap-on`), `.ve-type-toggle`,
`.ve-toolbar-spacer`, `.ve-hint`, `.ve-snap-toggle`, `.ve-selection-bar`, `.ve-selection-count`,
`.ve-templates-modal`, `.ve-templates-grid`, `.ve-template-card`, `.ve-template-type`, `.ve-warning`,
`.visual-canvas-area`, `.visual-unsupported`, `.visual-toolbox`, `.toolbox-section-label`,
`.toolbox-btn` (+`.active`), `.toolbox-icon`, `.toolbox-divider`, `.toolbox-hint`,
`.sequence-canvas(-wrap)`, `.class-canvas(-wrap)`, `.component-canvas(-wrap)`,
`.graph-canvas(-wrap)`, `.mindmap-canvas-wrap`, `.gantt-canvas-wrap`, `.gantt-toolbar`,
`.gantt-project-start`, `.properties-panel`, `.prop-title`, `.member-row` (+ input/select),
`.smart-guide`, `.link-handle`.

Shared rules living inside those two blocks — **keep**: `.btn.sm.danger` (439–440),
`.style-import-*` (609–612). `.field-label`, `.empty` are global utilities reused elsewhere.

Not editor CSS, do not touch: the `/* ===== Editor find widget (Ctrl+F) ===== */` block
(:70, CodeMirror find panel) and `/* ===== Style class editor and element class picker ===== */`
(:689, Style Studio).

---

## 6. Backend, MCP, data, config — nothing editor-specific

### 6.1 Backend (`backend/`)

- **Routes:** the complete surface is auth/session, workspace/files/versions, render
  (`POST /api/render/svg`, takes PlantUML *text*), export (`POST /api/export/{kind}`),
  styles CRUD/share, projects, admin. None is editor-specific; the editor sends no HTTP
  request at all (`VisualEditor.tsx` contains no `fetch(`/client call; it receives
  `availableClasses` as a prop).
- **Models:** `RenderRequest`/`ExportRequest` carry `source: str` — the same text the text
  editor writes. No diagram-model DTO exists server-side.
- **Database:** `database.py` defines `users`, `user_emails`, `invites`, `sessions`,
  `projects`, `project_members`, `styles`, `app_settings`, `plantuml_versions`, `style_shares`,
  `password_resets`, `oauth_states`, `user_oauth_tokens`. **No editor table, column, index or
  migration.** `_ensure_columns()` adds only user/session/project/style columns.
- **"visual" hits that are NOT the editor — keep:** `backend/app/renderer.py:24` and `:154`
  (comments), `backend/tests/test_style_visual_regression.py`,
  `backend/tests/fixtures/visual/**` (style-render goldens), `scripts/visual-regression/`,
  `scripts/regenerate-visual-baselines.sh`, `docs/visual-regression.md`. Here "visual" means
  *rendered-style regression*, and the fixture sources are plain `.puml` text used to test
  skinparam→CSS rendering. Deleting them would destroy the style-migration test suite.

### 6.2 MCP server (`mcp_server/`)

No editor reference. Tools are projects/files/render over text sources. The single `slate`
hit is prose in a test comment.

### 6.3 Persistence and data-migration risk

| Item | Finding |
|---|---|
| Editor state in DB | None. `visualMode` is React `useState`, reset on tab change; not persisted. |
| Editor state in localStorage | None. `plantpad.settings.v1` holds `renderMode`, `autosave`, `defaultExport`, `sidebarVisible`, `splitPercent`, `globalStyle*` only; other keys are dark mode, onboarding, project view, PlantUML choice. |
| Files written by the editor | Plain PlantUML text via the normal save path (`onChange` → App documents → `/api/files`). No marker/header/front-matter identifies editor output, so **no data migration is needed and none is possible to key on**. |
| Stored class tokens | `<<pp-<name>>` stereotypes are written to source and consumed by the shared style-class/render path (text editor included). **Must be preserved** — this is why `classRefs`, `styleClassEditor`, `styleProperties` and the backend style sheet stay. |
| Latent quality risk (not a blocker) | Files last saved from visual mode may contain lossy output: the parser warns it cannot represent `!include`, C4 macros, `note` blocks, etc., and edits replace the source. Removing the editor removes that overwrite risk; existing files are untouched. Mention this in the removal PR/changelog rather than migrating. |
| Reversibility | Pure frontend deletion + shared-module split; reverting the branch restores everything. No schema rollback to write. |

### 6.4 Config, dependencies, build

- `frontend/package.json`: dependencies are React, Vite, TypeScript, CodeMirror 6 and
  `@lezer/highlight` (CodeMirror) — **no editor library**. `package-lock.json`: 0 matches for
  every term in §2, so no transitive package either.
- `.env.example`, `backend/app/config.py` (`PLANTPAD_*`), `docker-compose*.yml`,
  `docker-compose.host.yml`: no editor variable or flag.
- Build wiring: `frontend/vite.config.ts` (react plugin + `/api` proxy), `frontend/vitest.config.ts`
  (`src/**/*.test.{ts,tsx}`), `frontend/tsconfig.json` (`include: ["src"]`), `Dockerfile`
  (`npm run build`), `.github/workflows/ci.yml` (install → lint → build → test). Nothing
  editor-specific, nothing to unregister.
- Therefore `t_f45587df` should end with "no editor dependencies or flags exist; verified by
  grep of package.json/package-lock/env/compose/vite/docker/CI" and only run
  `npm ci && npm run build && npm test` as the regression gate after the frontend task.

---

## 7. Tests

| File | Covers | Action |
|---|---|---|
| `frontend/src/lib/plantumlParser.test.ts` (179) | editor parser | **Delete.** |
| `frontend/src/lib/plantumlCodegen.test.ts` (241) | editor codegen + `classRefs` | Delete, **retain the `classRefs` cases** in the new shared module's test. |
| `frontend/src/lib/fitText.test.ts` (47) | canvas text fitting | **Delete.** |
| `frontend/src/lib/styleClass.test.ts` (163) | style-class helpers currently exported by `visualModel.ts` | **Keep**, repoint imports to the split module. This test is the guard that the split did not lose behaviour. |
| `frontend/src/lib/styleClassEditor.test.ts`, `styleClassPreview.test.ts`, `styleProperties*.test.ts` | Style Studio / class editor | **Keep**; only imports may change. |
| No test file mounts `VisualEditor` | — | There is no editor render test to delete. |
| `backend/tests/test_style_visual_regression.py` + `fixtures/visual/**` | skinparam→CSS rendering goldens | **Keep** (not the editor). |

---

## 8. Docs and references to update

| File:line | What it says | Action |
|---|---|---|
| `README.md:18` | Feature-table row "**Visual editor** \| SVG canvases for sequence and class diagrams…" | Remove the row. |
| `docs/class-based-styles.md:45,86,99–110,259,558–570,609` | Design spec for element style classes written around the visual model/parser/codegen (`visualModel.ts` element interfaces, `plantumlParser.ts` stereotype parsing, `PropertiesPanel` class chips, test list) | Rewrite the affected rows/sections for the text-token workflow (`<<pp-name>>` typed in source + Studio). Keep the document: it is the spec for a feature that survives. |
| `docs/pdf-export-text-overflow.md:58–64,222,403–418` | A section explaining that "the visual editor is a different renderer" and the `fitText` change (file list, test count, canvas files) | Delete §2's editor comparison and the `fitText`/canvas change list; keep the export/PDF overflow analysis (backend `svg_text.py`, fonts, containment) — that is unrelated. |
| `docs/skinparam-inventory.md:53,68–69,79,83,618–620,657,1396` | Labels the **Style Studio** generator as "Visual editor" ("Visual-editor controls bound to a key", "## 4. Visual editor: `generateSkinparams()`"), plus parser round-trip preservation notes | These describe `frontend/src/lib/styleProperties.ts` + `StyleCreator.tsx`, which **stay**. Reword "visual editor" → "Style Studio"; delete the parser round-trip note block at doc lines 1396–1399 (parser lines 201/223) because the parser goes. |
| `docs/skinparam-to-css-mapping.md:24,30,257,539,550` | Same mislabel; rationale "survives the visual round-trip" | Reword to Style Studio; drop round-trip rationale. |
| `docs/style-classes-guide.md:85,192` | User instructions: "open a diagram in the **visual editor**, select…" / "In the visual editor, select…" | Rewrite both steps to the text-editor path (type the token). |
| `docs/visual-regression.md:13` | "`studio-default` (the visual editor's `DEFAULT_PROPERTIES`)" | Reword to "(Style Studio's `DEFAULT_PROPERTIES`)". Doc otherwise is style regression — keep. |
| `CHANGELOG.md:79–81` | Historical entry: visual editor shapes ellipsize via `fitText.ts` | Leave as history; add a new "removed the visual editor" entry when the removal lands. |
| `docs/skinparam-migration.md`, `docs/style-studio-guide.md`, `docs/projects-overview-ux-spec.md` | Checked — no real editor references (earlier "canvas" counting was the preview canvas) | No change. |

---

## 9. Recommended removal order

The order is chosen so the tree compiles and tests pass at every step, and so the two
"shared" files are never deleted while still imported.

**Step 0 — split the shared modules (prerequisite, no behaviour change).**
1. Create `frontend/src/lib/styleClassModel.ts` with `makeId` + the class helpers (from
   `visualModel.ts` lines 359–531), `ClassCarrier` structural, `ClassCapableElement`
   reduced to `{ classes?: string[] }`.
2. Create `frontend/src/lib/styleClassRefs.ts` with `classRefs` (from `plantumlCodegen.ts`
   lines 17–19) importing `emittableClassNames` from `styleClassModel`.
3. Repoint `styleClassEditor.ts`, `styleClassPreview.ts`, `StyleCreator.tsx`,
   `styleClass.test.ts`; move the `classRefs` tests.
4. Verify: `npm run build` (tsc) + `npm test` green. At this point the editor still works —
   `visualModel.ts`/`plantumlCodegen.ts` re-export or import from the new modules.

**Step 1 — detach the UI (frontend task `t_2dcc6f84`).**
5. `App.tsx`: remove import (:27), `visualMode` state (:201–202), ⌘S editor-only effect
   (:450–459), props (:1085–1086), and collapse the ternary (:1136–1140) to `EditorPane`.
6. `Header.tsx`: remove the two props (:185–186, :198) and the Visual button (:327–334).
7. Delete `components/VisualEditor.tsx` and the whole `components/visual/` directory.
8. Delete CSS ranges 401–441 and 531–616 **minus** 439–440 and 609–612.

**Step 2 — delete the exclusive libraries and tests.**
9. `lib/plantumlParser.ts`, the remaining `lib/plantumlCodegen.ts`, `lib/visualTemplates.ts`,
   `lib/snap.ts`, `lib/edgeRouting.ts`, `lib/fitText.ts`, then `lib/visualModel.ts`.
10. Delete `plantumlParser.test.ts`, `fitText.test.ts`, `plantumlCodegen.test.ts` (keep the
    moved `classRefs` cases).
11. Verify no dangling references: `git grep -n -E 'VisualEditor|components/visual|visualModel|plantumlParser|plantumlCodegen|visualTemplates|lib/snap|edgeRouting|fitText' -- frontend`.

**Step 3 — docs and changelog (§8).**

**Step 4 — regression gate.**
12. `cd frontend && npm ci && npm run lint && npm run build && npm test`.
13. `cd backend && python -m pytest -q` (must be unchanged — proves nothing shared was broken;
    the visual-regression suite is the early warning for style damage).
14. Manual smoke: open a diagram in text mode, format (⇧⌘F), apply a style class, run an
    export; confirm no "Visual" button, no dead route, no console error.

**Step 5 — sibling tasks close with evidence, not changes.**
15. `t_014fa69e` (backend/data): report zero routes/tables/columns/flags; no migration.
16. `t_f45587df` (deps/build): report zero packages/flags/wiring; run clean install + build.

### Why not delete the libs first?
Deleting `visualModel.ts` before Step 0 breaks `StyleCreator.tsx` (imports `makeId`) and
`styleClassEditor.ts` (imports the name grammar) at typecheck time; deleting
`plantumlCodegen.ts` breaks the Style Studio preview (`classRefs`). Doing the split first
turns every later deletion into a file removal with no cross-feature blast radius.

---

## 10. Acceptance-criteria checklist

- [x] Every grep hit for the 15 search terms is listed with a disposition (§2); zero-hit terms
      named explicitly, including lockfile checks.
- [x] No entry left as "unknown": all 26 files in the editor import closure are classified,
      plus the 3 editor test files outside it (21 exclusive files in total, 2 shared files to
      split, 6 shared files to edit), plus CSS ranges, docs, backend and config.
- [x] Shared dependencies called out: `visualModel.ts` class utilities + `makeId`,
      `plantumlCodegen.classRefs`, `styleClassEditor`, `styleBlocks`, `styleClassPreview`,
      `styleProperties`, `App.handleChange/handleFormat`, CodeMirror `editor/*`, and the two
      shared CSS rules embedded in the editor blocks.
- [x] Data-migration risks called out: none required (§6.3); `<<pp-*>>` tokens and stored
      `.puml` text must keep rendering; no editor marker exists to migrate on.
- [x] Name-collision hazards called out: `frontend/src/editor/*` is the CodeMirror text
      editor (keep), `docs/visual-regression.md` + `backend/tests/fixtures/visual/` +
      `scripts/visual-regression/` are style-render regression (keep), `PaneMode = 'editor'`
      and project role `'editor'` are unrelated (`types.ts`, `api/client.ts`).

---

## 11. Backend / data verification (task `t_014fa69e`)

Executed on `cee5a61` (the frontend removal), i.e. against the tree the removal shipped with.
Outcome: **the server side had nothing to remove** — no route, model, job, config key, flag,
or schema object was editor-specific — and **no data migration was written**, because there
is no editor state in the database to drop.

| Check | How | Result |
|---|---|---|
| Route surface | mounted `app.main:app`, enumerated `app.routes` + `/openapi.json` | 80 routes (58 under `/api`); 0 paths matching `visual\|editor\|canvas\|toolbox\|wysiwyg`. Every path is auth/session, workspace/files/versions, render, export, styles, projects, admin, plantuml-version or MCP token. |
| Endpoint probe | `POST` to `/api/visual-editor`, `/api/editor/visual`, `/api/visual/render`, `/api/editor/save`, `/api/canvas` | 405 (method not allowed on the SPA catch-all) — no handler exists; the only `"editor"` strings in the OpenAPI document are the project-member role enum `owner\|editor\|viewer`. |
| Models / DTOs | `backend/app/models.py` | 33 Pydantic models; none carries a diagram/canvas model. `RenderRequest`/`ExportRequest` take `source: str`, the same text the text editor writes. |
| Schema | `database.init_db()` on a scratch dir, then `sqlite_master` + `PRAGMA table_info` | 13 application tables, no `visual`/`canvas`/`toolbox`/`wysiwyg` term in any `CREATE TABLE`, column name or index. |
| Migrations | searched for Alembic/Flyway/`migrations/` | None. The project has no migration framework: `init_db()` creates the schema with `CREATE TABLE IF NOT EXISTS` and `_ensure_columns()` adds columns additively. Nothing editor-related was ever added there, so there is no forward or backward migration to run, and reverting the removal branch changes no data. |
| Existing-database compatibility | copied the live `data/auth.db` (1 user, 2 projects, 2 styles, 7 sessions) into a scratch dir and ran `init_db()` twice | both calls succeeded, all 13 tables present before and after, per-table row counts identical — the schema code is a no-op on a pre-removal database. |
| Clean start | `uvicorn app.main:app` on the scratch dir and again on the copied live DB | "Application startup complete", `GET /api/health` → 200 `{"ok":"true"}`, unauthenticated `/api/workspace/tree`, `/api/projects`, `/api/styles` → 401 (auth enforced, no 404/500). |
| Backend tests | `python -m pytest -q` in `backend/` | 384 passed, 78 skipped, 0 failed (skips are jar/`pdftotext`/fontconfig-gated environment skips; the style visual-regression suite passes). |
| Server config | `backend/app/config.py` (36 `PLANTPAD_*` settings), `.env.example`, `docker-compose{,.host,.staging}.yml`, `Dockerfile`, `deploy/**` | zero editor keys, env vars, feature flags, volumes or proxy rules; `.env.example` needed no change. |
| Anything left outside `frontend/` and `docs/` | `git grep` for the 10 removed module/component names | only `CHANGELOG.md:81` (historical entry, rewritten by the docs task). |

### Retained data, with reasons

Every table and column is retained; none was ever editor-only.

| Object | Why it stays |
|---|---|
| `styles`, `styles.classes`, `styles.source`, `style_shares` | Style Studio styles and `<<pp-*>>` class tokens; consumed by the text editor, the renderer and the shared style path. |
| `projects`, `project_members`, `workspace files` (on disk), `plantuml_versions`, `app_settings` | Core product features; the editor only *edited text through them*. |
| `users`, `user_emails`, `sessions`, `oauth_states`, `user_oauth_tokens`, `password_resets`, `invites` | Auth/admin; untouched by the removal. |
| Stored `.puml` files last written in visual mode | Plain text on the normal save path, no editor marker to key on; they render exactly as before, and the removal ends the lossy round-trip risk for future edits. |

---

## 12. Dependency / build-config / feature-flag verification (task `t_f45587df`)

Executed on `cee5a61` (frontend removal in tree). Outcome: **there was no third-party
dependency, bundler entry or feature flag to strip.** `package.json` and `package-lock.json`
are byte-identical to `main` (both blob `6991e5c7`), and no config file ever carried an editor
key. The gate below is therefore a regression proof of the removal, not a change.

| Check | How | Result |
|---|---|---|
| Editor packages in the manifest | grep for 20 WYSIWYG/canvas/DnD library names in `package.json` + `package-lock.json` (`wysiwyg`, `slate`, `trix`, `tinymce`, `ckeditor`, `quill`, `prosemirror`, `lexical`, `draft-js`, `tiptap`, `editorjs`, `froala`, `summernote`, `sanitize-html`, `dompurify`, `react-dnd`, `dnd-kit`, `konva`, `fabric`, `reactflow`) | 0 matches in either file — the editor was hand-written SVG/React with no third-party UI library. |
| Transitive editor packages | `npm ls --all --parseable` over the full installed tree (204 lockfile entries) filtered for the same names | 0 matches; no dependency pulls an editor library in. |
| Lockfile regeneration | `npm ci` (deletes/rebuilds the tree from the lockfile; fails if the lockfile disagrees with the manifest) | succeeded: "added 172 packages, and audited 173 packages in 2s"; `npm ls --all` exit 0 (no missing/invalid peer entries). Lockfile was already consistent and needed no regeneration. |
| Build wiring | read `frontend/vite.config.ts`, `vitest.config.ts`, `tsconfig.json`, `eslint.config.js`, `Dockerfile`, `.github/workflows/ci.yml` | Only `@vitejs/plugin-react`, the `/api` dev proxy, the `src/**/*.test.{ts,tsx}` pattern and the standard `tsc -b && vite build` step. No editor plugin, alias, `manualChunks` entry, CSS import or asset pipeline; `Dockerfile` runs plain `npm install` + `npm run build`, CI runs install → lint → test → build. |
| Feature flags / env | `grep -i 'visual\|editor'` over `.env.example`, `backend/app/config.py`, `docker-compose{,.host,.staging}.yml`, `Dockerfile`, `deploy/**` | 0 editor flags or keys. The only hits repo-wide are the style **render** regression harness (`scripts/visual-regression/`, `scripts/regenerate-visual-baselines.sh`, `PLANTUML_VISUAL_UPDATE`, `test_style_visual_regression.py`, `fixtures/visual/**`) — retained deliberately, unrelated to the editor. |
| Clean build | `npm run build` from the fresh tree | `tsc -b` + vite clean: 83 modules, `dist/index.html` 0.43 kB, CSS 55.10 kB (10.62 kB gzip), JS 717.37 kB (217.62 kB gzip), 310 ms. No chunk/asset for the editor. |
| Lint / types | `npm run lint` | 0 errors, 3 warnings, all pre-existing (`downloadingProjectId` unused; two `exhaustive-deps` in `EditorPane`/`PreviewPane`). |
| Tests | `npm test` | 16 files / 127 tests pass. |
| Shipped bundle | grep the built `dist/assets/*` for editor selectors and module names (`visual-editor`, `ve-warning`, `toolbox-btn`, `properties-panel`, `class-canvas-wrap`, `snap-on`, `plantumlParser`) | 0 hits in JS and CSS. |
| Dangling imports | `git grep` for the 10 removed modules/components across the repo, excluding `docs/` and the historical `CHANGELOG.md` | 0 hits. |
| Dependency still needed? | import survey of `frontend/src` + configs | Every declared dependency has a live importer: `react`/`react-dom`, the six `@codemirror/*` packages and `@lezer/highlight` (the **text** editor in `src/editor/`), `vite`/`@vitejs/plugin-react`/`typescript`/`vitest`/eslint toolchain. None was kept for a removed consumer and none was removed for a shared one. |

Non-blocking note: `npm audit` reports 4 high-severity advisories in build tooling
(`vite` 8.0.12 launch-editor/fs.deny issues, `postcss`, `source-map-js`). They predate the
removal, are dev-time only, and have the same status as on `main`; fixing them means a
third-party upgrade, tracked separately rather than bundled into an editor removal.

---

## 13. Docs / tests purge and final verification (task `t_55181daf`)

Executed on `8aced32` plus this task's docs purge. Outcome: **there were no editor tests,
fixtures, mocks or snapshots left to delete** — the three editor test files died with their
modules in `t_2dcc6f84`; `styleClass.test.ts`, `styleClassRefs.test.ts`,
`styleClassEditor.test.ts`, `styleClassPreview.test.ts` and `styleProperties*.test.ts` cover
the surviving helpers. So this task changed docs, the changelog and one dead settings
field, then re-ran every gate on the whole tree.

| Check | How | Result |
|---|---|---|
| Editor tests / fixtures / mocks / snapshots | `find frontend/src -name '*.test.ts*'` plus a grep for the 17 removed module and component names in test files | 16 test files, none editor-related; no editor fixture, mock or snapshot exists (`backend/tests/fixtures/visual/**` is the style render-regression harness and stays) |
| Docs (§8 table, item by item) | edited in place | `README.md` feature row deleted; `class-based-styles.md` §2.1/§2.3/§4.3/§4.6/§4.8/§6/§7/§8 rewritten for the source-token workflow; `pdf-export-text-overflow.md` editor-renderer comparison and `fitText` change list deleted; `skinparam-inventory.md` labels corrected to Style Studio, parser rows and appendix sections dropped; `skinparam-to-css-mapping.md` reworded and round-trip rows dropped; `style-classes-guide.md` steps and limitations rewritten; `visual-regression.md` label corrected |
| Changelog | new `Removed` entry; the stale `fitText` sentence in the Unreleased `Fixed` entry dropped | `CHANGELOG.md` |
| Dead editor state | `settings.globalStyleClasses` and the `onSetGlobal` `classes` argument, which only fed the removed properties panel | removed from `settings.ts`, `App.tsx`, `StyleAssistant.tsx` (grep proved no reader) |
| Grep sweep | the §2 term list, minus this report | 0 hits in code (`frontend/`, `backend/`, `mcp_server/`, `scripts/`, `deploy/`) and 0 in the built bundle; the only remaining hits are this report, the changelog removal entry, and docs that point at it |
| Frontend gates | `npm run lint`, `npm run build` (tsc -b + vite), `npm test` | 0 errors / 3 pre-existing warnings; 83 modules, CSS 55.10 kB, JS 717.32 kB; 16 files / 127 tests pass |
| Backend gate | `python -m pytest -q` in `backend/` | 384 passed, 78 skipped, 0 failed (158 s) |
| Real-UI smoke | built bundle served by the worktree backend on `127.0.0.1:3013` with a scratch data dir and a session cookie from a curl login | projects list, the text editor (opened a `.puml` containing `<<pp-warn>>`), the preview pane and the Style Studio all work; header has no **Visual** button; 0 elements matching editor selectors; Style Studio "Set as global" persists `globalStyleSource` + `globalStyleId` and **no** `globalStyleClasses`; 0 console errors (the preview reported only the expected "no PlantUML runtime" on a host without a jar) |

### Intentionally retained

| Thing | Why |
|---|---|
| this report | the audit trail for the removal; exported from the sweep |
| `CHANGELOG.md` removal entry and the older `fitText` history elsewhere in the file | release history, not a claim about the product today |
| `frontend/src/editor/**` | the CodeMirror **text** editor (autosave, snippets, completions, templates) |
| `backend/tests/test_style_visual_regression.py`, `backend/tests/fixtures/visual/**`, `scripts/visual-regression/**`, `PLANTPUML_VISUAL_UPDATE` | style render-regression harness — unrelated to the removed editor |
| `docs/class-based-styles.md`, `docs/style-studio-guide.md`, `docs/skinparam-*` | specs for features that survive; only the element-editing parts were rewritten |
| project-member role `editor`, `PaneMode = 'editor'`, `.pp-*` style classes | unrelated namespaces, not the removed feature |

### Follow-ups (not part of this removal)

- `npm audit`: 4 high advisories in dev tooling (`vite` 8.0.12 `launch-editor`, `postcss`,
  `source-map-js`) — pre-existing, identical on `main`, worth a separate upgrade.
- `backend/tests/test_style_visual_regression.py` is the early-warning suite for style
  damage; keep it running in CI.
