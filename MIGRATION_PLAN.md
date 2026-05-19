# PlantPad — Dual-language + Visual-editor migration plan

**Hand-off document.** A fresh Claude session reading this top-to-bottom
should be able to execute any of the work-items without first interviewing
the user. Pair it with `MASTER_PLAN.md` (which tracks the already-shipped
sprints).

---

## 0. Operating context (read first)

### What PlantPad is

A self-hosted PlantUML + Mermaid workspace at
**plantuml.tokushiro.com**. React/Vite frontend, FastAPI backend,
SQLite, packaged as a single Docker image. Currently shipping Sprints 1-12
plus several bonus rounds (GDPR, billing, cheatsheet, error logging).

### Where the source lives

| Location | Role |
|---|---|
| `/opt/homelab/plantpad/` on `codexadmin@192.168.1.172` | **Source of truth.** Holds the running git repo on branch `server-snapshot-2026-05-16`. |
| `C:/Users/oki13/Desktop/Ai/Ubuntu Server/.claude/worktrees/amazing-cannon-b6de81/plantpad-mirror/` | **Local mirror.** Where Claude edits files. Not a git repo. |
| `https://github.com/Tokushiro/PlantPad` | **Public mirror**, branch `server-snapshot-2026-05-16`. Force-pushed from the server. |

### Deploy / commit / push protocol

```bash
# 1. SSH key (memory: must use codexadmin, not oskar)
SSH="ssh -i ~/.ssh/codex_temp_ed25519 codexadmin@192.168.1.172"

# 2. Push files from mirror → server
cd <mirror>
tar cf - path/to/file1 path/to/file2 | base64 -w0 | $SSH \
  'cd /opt/homelab/plantpad && base64 -d | tar xf -'

# 3. Rebuild + restart
$SSH 'cd /opt/homelab && sudo docker compose build plantpad 2>&1 | tail -3 \
  && sudo docker compose up -d plantpad 2>&1 | tail -2 && sleep 6 \
  && sudo docker logs --tail 4 plantpad'

# 4. Commit (HEREDOC with @' avoids bash backtick / dollar expansion)
$SSH "cd /opt/homelab/plantpad && git add <files> && git commit -m @'
short title

body
'@"

# 5. Push to GitHub via bundle (server has no GitHub auth)
$SSH 'cd /opt/homelab/plantpad && rm -f /tmp/plantpad.bundle \
  && git bundle create /tmp/plantpad.bundle server-snapshot-2026-05-16 \
  && base64 -w0 /tmp/plantpad.bundle' > /tmp/bundle.b64
cd <mirror>
grep -E "^[A-Za-z0-9+/=]+$" /tmp/bundle.b64 | head -1 | base64 -d > /tmp/plantpad.bundle
git fetch /tmp/plantpad.bundle server-snapshot-2026-05-16:refs/heads/server-snapshot-2026-05-16
git push origin server-snapshot-2026-05-16 --force
```

### Constraints (don't break these)

- **Collab + Y.js**: `lib/collab.ts` wraps a `Y.Doc` per file. Every doc
  change MUST go through `view.dispatch()` so y-codemirror.next picks up
  the origin tag. Never call `ytext.insert()` directly outside the
  resolver's transact.
- **Read-only viewers**: `EditorPane` has `readOnly` prop wired via a
  CodeMirror `Compartment`. Respect `readOnlyRef.current` in any new
  insert/drop path.
- **Forgiveness pipeline**: `backend/app/stdlib_resolver.py.preprocess()`
  is called from `renderer.py` and `export.py` *before* PlantUML sees
  anything. New rules go there. Same for `diagnostics.py.diagnose()`.
- **Per-file editor state**: `EditorPane.tsx` caches one `EditorState`
  per file path in `stateCacheRef`. Each tab gets its own undo stack.
  Don't break this when adding new editor features.

---

## 1. The architectural target

Today PlantUML is first-class everywhere; Mermaid is a render-only addon.
Both diagram types — and every diagram kind within PlantUML — should
share a single in-memory model. The plan introduces:

```
frontend/src/lib/diagramModel/
├── types.ts            # canonical DiagramModel + node/edge/note shapes
├── plantuml/
│   ├── parse.ts        # text → DiagramModel
│   └── emit.ts         # DiagramModel → text
├── mermaid/
│   ├── parse.ts
│   └── emit.ts
└── ops/                # pure transforms used by visual editor + Planty
    ├── addParticipant.ts
    ├── addEdge.ts
    ├── moveNode.ts
    └── applyStyle.ts
```

Once this exists, **every surface** (visual canvases, Planty, Style
Assistant, Cheatsheet, forgiveness, diagnostics) operates on
`DiagramModel`, not raw text. Adding a new diagram language or a new
visual canvas becomes a parser + emitter + canvas — no rewrites of the
surrounding machinery.

Existing files we'll lift code from:
- `frontend/src/lib/visualModel.ts` (current visual editor's internal shape)
- `frontend/src/lib/plantumlParser.ts` (text → visual model)
- `frontend/src/lib/plantumlCodegen.ts` (visual model → text)
- `frontend/src/lib/diagramFormat.ts` (language detection — keep, extend)

---

## 2. Work items (ordered, independent)

Each item has: **goal**, **files**, **approach**, **done when**. Pick one
per session; they don't share state.

### Item A — Style Creator code↔visual sync fix

**Goal:** Switching between code and visual modes in Style Creator must
preserve the user's edits, not clear them.

**Files:**
- `frontend/src/components/StyleCreator.tsx`
- `frontend/src/components/StyleAssistant.tsx`
- `frontend/src/lib/styleProperties.ts` (existing style→skinparam serialiser)

**Approach:**
1. Identify the `useEffect` that resets state on mode toggle (likely
   keyed on `mode` or `viewMode`). Remove the reset.
2. Hold a single `StyleModel` in React state. Both modes read/write it:
   - Visual form: bound to model fields
   - Code editor: `useMemo(() => emit(model), [model])` for the
     displayed text, `parse(text)` on change pushes back into the model
3. Add a `passthrough: string[]` field to `StyleModel` for skinparam
   lines / comments the parser doesn't understand. Emit them verbatim
   on switch-back. Without this, raw user-typed lines vanish.
4. Add a fail-soft: if `parse(text)` throws, keep the prior model and
   show a small inline error banner ("can't parse — switch to visual to
   reset"). Don't blank the editor.

**Done when:**
- Type 5 skinparam lines in code mode → switch to visual → switch back →
  all 5 lines still present (in some order; pass-through tolerated).
- Edit a colour in visual → switch to code → the colour change is in the
  text.
- Edit a typo into invalid syntax in code → switch to visual → previous
  valid model still visible, banner explains.
- No `setSource('')` anywhere in StyleCreator on mode change.

**Estimated scope:** ~200 LOC change, single session.

---

### Item B — Define `DiagramModel` types

**Goal:** Lay the foundation for everything that follows. Pure types,
zero behaviour change.

**Files:** new `frontend/src/lib/diagramModel/types.ts`.

**Approach:**
```typescript
export type DiagramKind =
  | 'sequence' | 'class' | 'component' | 'state' | 'activity'
  | 'usecase' | 'gantt' | 'mindmap' | 'erd' | 'flowchart';

export type Language = 'plantuml' | 'mermaid';

export interface DiagramModel {
  language: Language;
  kind: DiagramKind;
  title?: string;
  nodes: Node[];
  edges: Edge[];
  notes: Note[];
  /** Lines we couldn't parse — preserved verbatim on emit so the user
   *  doesn't lose context when they switch to Visual and back. */
  passthrough: PassthroughLine[];
  /** Diagram-type-specific metadata (e.g. swimlanes for activity,
   *  date format for gantt). Stored as a JSON-serialisable bag. */
  meta: Record<string, unknown>;
}

export interface Node {
  id: string;             // stable identifier — survives reformat
  alias?: string;         // user-typed alias (e.g. `A` in `participant App as A`)
  kind: NodeKind;         // 'actor' | 'participant' | 'class' | …
  label: string;
  stereotype?: string;
  attributes?: Record<string, string>;   // x/y if visual, color, etc.
  children?: Node[];      // nested (packages, regions, classes' methods)
}

export interface Edge {
  id: string;
  from: string;           // Node.id
  to: string;
  kind: EdgeKind;         // 'sync' | 'async' | 'return' | 'inherit' | …
  label?: string;
  attributes?: Record<string, string>;
}

export interface Note { /* ... */ }
export interface PassthroughLine { lineIndex: number; text: string; }

export type NodeKind = /* big union */;
export type EdgeKind = /* big union */;
```

Cross-reference `lib/visualModel.ts` for the union members already in
use. Keep names compatible where reasonable so the migration is mostly
import-rewriting.

**Done when:** file exists, no other files changed, `tsc -b` succeeds.

---

### Item C — Migrate SequenceCanvas to `DiagramModel`

**Goal:** Prove the model works by porting the one canvas that's already
solid. No user-visible change.

**Files:**
- `frontend/src/components/visual/SequenceCanvas.tsx`
- new `frontend/src/lib/diagramModel/plantuml/parse.ts`
- new `frontend/src/lib/diagramModel/plantuml/emit.ts`
- `frontend/src/lib/diagramModel/ops/addParticipant.ts`
- `frontend/src/lib/diagramModel/ops/addEdge.ts`

**Approach:**
1. Write `parse.ts` for *sequence diagrams only* — recognise
   `@startuml/@enduml`, every participant kind, every arrow kind,
   `alt/else/end`, `note over`, `activate/deactivate`. Lift logic from
   existing `plantumlParser.ts`.
2. Write `emit.ts` that reverses it. Round-trip property: `emit(parse(t))`
   should be byte-identical for a valid input that uses only model-known
   constructs.
3. Refactor `SequenceCanvas` to consume `{ model, onChange }` instead of
   `{ source, onChange }`. Add a shim in `VisualEditor.tsx` that does
   `parse → canvas → emit` so the rest of the app is unchanged.
4. Verify drag-to-reorder participant still works.

**Done when:**
- Open an existing `.puml` sequence file → switch to Visual → switch
  back → diff is empty or only whitespace-equivalent.
- Add a participant via the canvas → switch to code → new line is there.
- All previous-session tests (snippets that touch sequence) still render.

---

### Item D — Mermaid sequence parser + emitter

**Goal:** Lowest-risk dual-language slice. Open a `sequenceDiagram` file,
edit in Visual, save back as valid Mermaid.

**Files:**
- new `frontend/src/lib/diagramModel/mermaid/parse.ts`
- new `frontend/src/lib/diagramModel/mermaid/emit.ts`

**Approach:**
1. Mermaid sequence grammar reference:
   https://mermaid.js.org/syntax/sequenceDiagram.html
   The constructs are similar to PlantUML but spelled differently
   (`participant`, `actor`, `->>`, `-->>`, `Note over`, `loop … end`,
   `alt … else … end`, `activate / deactivate`, `autonumber`).
2. Parse line-by-line; reuse the same `Node`/`Edge` shapes as PlantUML.
3. The detected `language` field on `DiagramModel` decides which emitter
   runs.
4. Round-trip test: a Mermaid file should `emit(parse(t)) === t` modulo
   whitespace.

**Done when:**
- A Mermaid `sequenceDiagram` opens in the visual editor and renders.
- Edits made in Visual round-trip back into valid Mermaid.

---

### Item E — Class canvas, properly

**Goal:** Class diagrams are the most-requested visual after sequence and
the current canvas is poor. Build a real one on `DiagramModel`.

**Files:**
- `frontend/src/components/visual/ClassCanvas.tsx` (full rewrite)
- `frontend/src/lib/diagramModel/plantuml/parse.ts` (extend for class)
- `frontend/src/lib/diagramModel/plantuml/emit.ts` (extend)
- `frontend/src/lib/diagramModel/mermaid/parse.ts` (extend for class)
- `frontend/src/lib/diagramModel/mermaid/emit.ts` (extend)

**Approach:**
1. Class node shape: `{ name, stereotype, fields[], methods[],
   visibility per member, abstract, static }`. Edges: inheritance,
   implementation, composition, aggregation, dependency, association,
   each with multiplicity labels.
2. UI: each class is a card with three sections (name/stereotype,
   fields, methods). Inline edit on click. Drag edge handles between
   classes to create new edges; pick edge kind from a tiny popup.
3. Edge routing: keep current `edgeRouting.ts` — it's diagram-agnostic.
4. Layout: auto-layout via dagre on first open; user drags = position
   stored in `Node.attributes.x/y` and persisted via emit (as a comment
   block `' positions: alias=x,y;…` we round-trip through passthrough).

**Done when:**
- Open any class diagram → see usable class cards
- Drag-to-create works for all 5 relation kinds
- Roundtrip preserves field/method order
- Mermaid `classDiagram` works the same way

---

### Item F — Remaining canvases

In impact order, each its own session:

| # | Canvas | Notes |
|---|---|---|
| F1 | **ComponentCanvas** | Boxes + edges + containers (packages/frames/clouds). Use `lib/snap.ts` for layout. |
| F2 | **StateCanvas** | States + transitions + nested regions. `<<choice>>` / `<<fork>>` / `<<history>>` markers. |
| F3 | **ActivityCanvas** | Bigger model work — control flow (start/stop/decision/fork/merge). |
| F4 | **UseCaseCanvas** | Smallest. Actors on margin, ellipses for use cases, include/extend dashed. |
| F5 | **GanttCanvas** | See Item I. |

Each follows the same shape as Item E: extend parsers/emitters for both
languages where applicable, rewrite the canvas against `DiagramModel`,
preserve passthrough.

---

### Item G — Language-aware Cheatsheet, Style Assistant, Planty, forgiveness, diagnostics

**Goal:** Surfaces that currently assume PlantUML detect the language and
behave appropriately.

**Files:**
- `frontend/src/cheatsheet/snippets.ts` (add `language` field to Snippet)
- `frontend/src/components/CheatsheetPanel.tsx` (filter by detected language)
- `frontend/src/components/StyleCreator.tsx` (emit `<style>` or Mermaid `%%init` based on language)
- `frontend/src/components/PlantyPanel.tsx` (pass language to AI prompt)
- `backend/app/planty.py` (system prompt template gets `{language}`)
- `backend/app/stdlib_resolver.py` (gate PlantUML-only rules on detected language)
- `backend/app/diagnostics.py` (Mermaid error patterns)
- new `backend/app/mermaid_forgiveness.py` (Mermaid-specific auto-fixes)

**Approach:**
1. **Cheatsheet**: add `language` to `Snippet`, filter in
   `CheatsheetPanel` by `detectDiagramKind(currentSource)` result (already
   exists in `lib/diagramFormat.ts`).
2. **Style Assistant**: when language is Mermaid emit `%%{init:
   {'theme':'base','themeVariables': {…}}}%%` at the top instead of a
   PlantUML `<style>` block.
3. **Planty**: replace the system prompt's hardcoded "PlantUML" with
   "{language}". Add a "convert to other language" command.
4. **Forgiveness**: in `preprocess()`, branch on detected language.
   PlantUML-specific rules (stdlib include, inline-as on arrow,
   positional modifiers) skip when language === 'mermaid'.
5. **Diagnostics**: add a mermaid error-pattern table. Mermaid errors
   are usually `Parse error on line N: ...`.

**Done when:**
- Open a `.puml` file → Cheatsheet shows PlantUML groups
- Switch to a Mermaid file in another tab → Cheatsheet groups change
- Planty rewrites a Mermaid diagram as Mermaid, not PlantUML
- Mermaid render error produces a useful diagnostic card

---

### Item H — Visual editor pain audit + per-canvas issue list

**Goal:** Document the specific things broken in each non-sequence canvas
today so the Item-F migrations target real pain.

**Approach:** spend one session reading every canvas in
`frontend/src/components/visual/*` and trying them with real diagrams.
Write findings into `MIGRATION_PLAN.md` Section §3 below (the canvas
issues section is currently a placeholder).

For each canvas record:
- What kind of source it tries to parse
- Which constructs it can/can't represent
- What edits are possible (add node, drag, delete, edge create, label)
- What's the worst thing about it from a user POV
- Round-trip test: edit nothing, switch to text, diff

**Done when:** Section §3 below is filled in with concrete bullet
points per canvas — at least 3 issues each.

---

### Item I — Gantt review + fixes

**Goal:** Make Gantt render reliably for the diagrams users actually
write (the previous user complaint).

**Files:**
- `frontend/src/components/visual/GanttCanvas.tsx`
- `frontend/src/cheatsheet/snippets.ts` (gantt section — verify samples render)
- `backend/app/stdlib_resolver.py` (add gantt-specific forgiveness if needed)

**Approach:**
1. First do an audit: run the 3 gantt cheatsheet snippets through
   `/api/render/svg`. Note any failures.
2. Common gantt gotchas to test:
   - `project starts YYYY-MM-DD` vs `projectstarts the YYYY-MM-DD`
   - `[Task] lasts N days` syntax
   - `[Task] starts at [Other]'s end` dependency
   - Closed-day rules (weekends, holidays)
   - Colour markers (`2026-04-01 is colored in #ff6b6b`)
3. Fix the Gantt visual canvas to use `DiagramModel` (Item F5). The
   model for gantt is fundamentally schedule-shaped: tasks with
   start+duration+deps. Worth a custom node kind.
4. Add diagnostics for the common Gantt errors.

**Done when:**
- All 3 cheatsheet gantt snippets render OK
- Gantt visual canvas can edit tasks (drag duration, drag start, set deps)
- Round-trip on a typical Gantt file is whitespace-only diff

---

### Item J — Error log follow-ups

**Already shipped (commit `06f2e42`):** `error_log` table, exception
middleware, `/api/errors` POST, `/api/admin/errors` GET grouped by code,
copy-to-clipboard, mark-as-resolved.

**Remaining nice-to-haves:**
1. Per-user filter on the admin list ("show errors for user X")
2. Daily digest email to admin if `error_log` got new entries in the
   last 24h
3. "Self-report a bug" button in the header that submits a structured
   report (current source, render result, error_code if any) — gives
   admins reproducible cases
4. Sourcemap upload on build so frontend stack traces are de-minified

**Done when:** any one of the above shipped (mostly independent).

---

## 3. Visual-editor pain points (filled in by Item H)

Audit done 2026-05-19 by code reading all canvases in
`frontend/src/components/visual/`. Format per canvas: what it parses,
what edits work, what's broken, worst UX issue, round-trip status.

---

### ClassCanvas

**Source parsed:** `@startuml … @enduml` class diagrams via
`plantumlParser.ts` → `ClassDiagram` (classes, members, relationships,
packages). Codegen via `plantumlCodegen.ts`.

**What works:**
- Drag / multi-select / marquee / alignment guides / snap-to-grid.
- Hover-handle linking with 5 relationship types + quick-create popover.
- Inline rename (double-click on class header).
- Waypoint bend on relationships (selected edge shows midpoint handle).

**What's broken / missing:**
1. **No member editing** — fields and methods are rendered as read-only
   text rows (`{visibility}{name}(): type`). There is no way to add,
   edit, or delete a member from the canvas. Users must go to code for
   anything inside a class body.
2. **No package nesting** — `ClassElement.packageName` exists in the
   model but all classes render flat regardless of package membership.
   A diagram with `package "Frontend" { class Foo }` looks identical to
   one without any packages.
3. **No from/to multiplicity labels** — `rel.fromLabel`, `rel.toLabel`
   are in the model (e.g. `"1" --> "0..*"`) but only `rel.centerLabel`
   is rendered. Switching to visual mode silently loses the cardinality
   display on both ends.
4. **Fixed 160 px width** — all classes are the same width regardless
   of name or member count. Long names are truncated at 16 characters;
   there's no way to widen a class interactively.
5. **No stereotype rendering** — user-typed stereotypes (e.g.
   `class Foo <<service>>`) are stored in the model but not shown in
   the visual canvas at all.
6. **No color** — `ClassElement.color` in the model, never rendered.

**Worst UX issue:** Adding a field or method requires switching to Code,
because there is no in-canvas member editor. This breaks the basic
"draw a class diagram" workflow.

**Round-trip:** Structurally sound — class names, relationships, and
positions survive. Package structure, stereotypes, and multiplicity
labels vanish from the visual representation (though they remain in
the underlying text if you don't make edits that cause a full
re-emit).

---

### ComponentCanvas

**Source parsed:** `@startuml … @enduml` component diagrams via
`plantumlParser.ts` → `ComponentDiagram` (elements, links).

**What works:**
- Drag / multi-select / marquee / alignment guides / snap-to-grid.
- Hover-handle linking + quick-create for 6 element kinds.
- Inline rename; link labels displayed.
- Kind icons (☁ cloud, ▣ database, etc.) help identify elements at a glance.

**What's broken / missing:**
1. **No container/nesting** — `ComponentElement.parent` exists in the
   model but all elements render at the same z-level. Component
   diagrams routinely use nested packages/frames
   (`package "Frontend" { [App] [API Client] }`); the canvas shows
   them all flat with no grouping.
2. **All elements same size** (140×50 px) regardless of kind. A cloud
   and a database icon look structurally identical in the canvas even
   though they have very different visual idioms in PlantUML.
3. **No link kind change per-link** — `linkStyle` is a global prop;
   existing links can't be switched between `-->` / `..>` / `--` from
   the canvas. You must edit code.
4. **No label editing on existing links** — link labels (`l.label`) are
   shown but there's no double-click / inline edit to add or change a
   label. Only new links can be labelled via code.
5. **No C4 / description / technology fields** —
   `ComponentElement.description` and `.technology` (C4 macros) are in
   the model but never rendered.

**Worst UX issue:** The flat rendering makes it impossible to represent
the package/container nesting that nearly every component diagram uses.
The resulting canvas looks nothing like the rendered diagram.

**Round-trip:** Flat elements and links round-trip correctly. Nested
package structure is lost when you edit in visual (all elements become
top-level) unless you never change anything.

---

### StateCanvas

**Source parsed:** `@startuml … @enduml` state diagrams via
`plantumlParser.ts` → `StateDiagram` (nodes, transitions). Rendered
via `GraphCanvas`.

**What works:**
- All GraphCanvas interactions: drag, multi-select, marquee, alignment
  guides, snap, hover-handle linking, quick-create, inline rename.
- Correct shapes: rounded rect for states, diamond for choice,
  filled/hollow bar for fork/join, filled/double circle for start/stop.

**What's broken / missing:**
1. **No composite states** — `StateNode.parent` allows nested states
   in the model, but GraphCanvas renders all nodes flat. A `state S {
   [*] --> A; A --> B }` block collapses to three disconnected nodes
   with no visual grouping.
2. **No internal activities** — `StateNode.body`, `.entryAction`,
   `.exitAction` (the `entry / action` / `exit / action` / `do /
   activity` lines inside a state) are in the model but not shown.
   The canvas box just shows the state label.
3. **No Delete key** — GraphCanvas has no `onKeyDown` handler; you
   cannot delete a selected node or transition with Delete/Backspace.
   Only ClassCanvas and ComponentCanvas wire this up.
4. **Guard expressions not parsed** — transition labels carry the
   full raw string (`event [guard] / action`) but there's no
   structured decomposition or inline editor for the three parts.

**Worst UX issue:** Composite/nested states are extremely common in
real state machines; their collapse to a flat list makes the canvas
unusable for anything non-trivial.

**Round-trip:** Flat state machines round-trip cleanly. Nested states
survive only if no visual edits are made (the model preserves them
but the canvas can't represent them, so any edit re-emits from the
flat view).

---

### ActivityCanvas

**Source parsed:** `@startuml … @enduml` activity (v2, `start`/`stop`
with `:action;` syntax) via `plantumlParser.ts` → `ActivityDiagram`
(nodes, edges, swimlanes). Rendered via `GraphCanvas`.

**What works:**
- All GraphCanvas interactions.
- Correct shapes: pill for action, diamond for decision/merge, bar for
  fork/join, filled/hollow circle for start/stop, folded-corner rect
  for notes.
- Quick-create for all 6 kinds.

**What's broken / missing:**
1. **No swimlanes** — `ActivityDiagram.swimlanes` lists lane names and
   each `ActivityNode.swimlane` names its lane, but the canvas renders
   everything flat. Swimlane divider lines are never drawn, so a
   swimlane diagram collapses to a jumbled flat view.
2. **Decision branch labels can't be edited from canvas** — edge labels
   carry `yes` / `no` guards but there's no inline label editor on
   edges in GraphCanvas. Users who want to add guards must go to code.
3. **`merge` and `decision` are visually identical** — both render as
   an identical diamond. PlantUML distinguishes them semantically;
   users can't tell them apart on the canvas.
4. **No Delete key** — same as StateCanvas.
5. **Round-trip note positioning** — `note right: text` and
   `note left: text` are parsed into `kind: 'note'` nodes but the
   `side` isn't stored. On emit the note re-appears without the
   directional qualifier.

**Worst UX issue:** Swimlane diagrams (the most common Activity
variant) are completely unusable — lanes collapse to flat and the
resulting visual gives no indication of which activity belongs where.

**Round-trip:** Flat, non-swimlane activity diagrams round-trip
cleanly. Any swimlane or note-side information is lost on first edit.

---

### UseCaseCanvas

**Source parsed:** `@startuml … @enduml` use-case diagrams via
`plantumlParser.ts` → `UseCaseDiagram` (nodes, links). Rendered via
`GraphCanvas`.

**What works:**
- All GraphCanvas interactions.
- Correct shapes: stick-figure actor, ellipse for use cases, dashed
  rect for boundary containers.
- `<<include>>` and `<<extend>>` labels on links from the stored `kind`.

**What's broken / missing:**
1. **Boundary doesn't constrain children** — `UseCaseNode.parent`
   links a use case into a boundary rectangle, but the canvas doesn't
   position or clip children inside the parent rect. Children float
   freely; moving the boundary doesn't move its children.
2. **`left to right direction`** — a common directive that flips
   layout horizontally is not represented in the model or canvas.
   Diagrams that use it lose the direction on first visual edit.
3. **Actor label truncated at 12 chars** — very short; actor names
   like "External Auditor" are always truncated.
4. **Link kind not changeable on existing links** — the per-link `kind`
   (association / include / extend / generalization) is stored but
   there's no picker for it on the canvas. The global `linkKind` prop
   sets the kind only for newly-created links.
5. **No Delete key** — same as StateCanvas.

**Worst UX issue:** Boundary rectangles that don't constrain their
children make it trivially possible to draw an incoherent diagram
where the visual and the emitted PlantUML disagree about what's inside
the boundary.

**Round-trip:** Mostly sound for flat diagrams. `left to right
direction` and boundary membership are lost on first edit.

---

### GanttCanvas

**Source parsed:** `@startgantt … @endgantt` via `plantumlParser.ts`
→ `GanttDiagram` (tasks, projectStart, holidays, skipWeekends).
Standalone SVG canvas (does not use GraphCanvas).

**What works:**
- Drag bar to move task start date.
- Drag right edge to resize task duration.
- Inline label edit (double-click or foreignObject input on selected).
- Project-start date picker.
- Add task / delete selected task.
- Basic layout: sequential dependency resolution positions bars.

**What's broken / missing:**
1. **No dependency arrows** — `GanttTask.after[]` drives bar
   positioning correctly, but no connector lines are drawn between
   dependent tasks. The user sees bars in the right relative positions
   but can't tell which depends on which.
2. **No milestone shape** — `GanttTask.milestone: true` should render
   as a diamond; instead it renders as a normal bar.
3. **Holidays / weekends not reflected** — `GanttDiagram.holidays`
   and `skipWeekends` are in the model and affect the emitted PlantUML,
   but the canvas layout ignores them (uses raw calendar days). A
   5-day task that spans a weekend will look 5 px wide in the canvas
   but PlantUML renders it spanning 7 calendar days.
4. **No task color** — `GanttTask.color` in the model, never rendered
   (all bars are `#0B8EA0`).
5. **Fixed `DAY_WIDTH = 28`** — no zoom; a 3-month project is
   unscrollable without a horizontal scrollbar that may be outside
   the viewport.
6. **`[Task] starts at [Other]'s end` syntax** — the most common
   Gantt dependency syntax. Parser may not handle complex dependency
   chains without an explicit start date.

**Worst UX issue:** Dependency relationships between tasks are
invisible — the canvas shows bars at the right positions but gives
no visual feedback about why. Users can't identify which tasks are
blocking which.

**Round-trip:** Task labels and bar positions round-trip correctly.
Milestones, colors, holiday rules, and the dependency graph are
preserved in the underlying text but not visible in the canvas.

---

### GraphCanvas

**Confirmed: shared infrastructure, not a user-facing diagram type.**
`GraphCanvas.tsx` is the generic node-edge canvas that StateCanvas,
ActivityCanvas, and UseCaseCanvas all delegate to. There is no
`@startgraph` PlantUML diagram — GraphCanvas is an internal component
only.

**Issues that apply to all three consumers (StateCanvas,
ActivityCanvas, UseCaseCanvas) because they share GraphCanvas:**
- No Delete-key handler — `onKeyDown` is not wired.
- No edge label inline edit — labels are shown but there's no
  double-click editor on edge midpoints.
- Quick-create palette only shows 4-6 kinds; no way to extend without
  editing the per-canvas `availableKinds` array.

**Action for the F-series migration:** GraphCanvas is a good base
and should be kept. Each canvas migration (F2/F3/F4) should:
1. Port its `specOf` function to consume `DiagramModel.Node` instead
   of the current `visualModel` type.
2. Add a Delete-key handler at the GraphCanvas level (one fix, three
   canvases benefit).
3. Add edge-label inline edit at the GraphCanvas level.

---

## 4. Code conventions in this repo

| Rule | Why |
|---|---|
| Always `view.dispatch()` for editor doc changes; never `ytext.insert()` directly | y-codemirror.next origin tagging — broken undo otherwise |
| Wrap every PlantUML render through `stdlib_resolver.preprocess()` first | Auto-fix + auto-include pipeline |
| Backend FK rule: cascade DELETE for owned data, SET NULL for audit/refs | Lets users delete without leaving dangling rows |
| Storage paths via `settings.projects_diagrams_dir(pid)` — never hardcode `/data/...` | Single source of truth |
| Frontend localStorage keys prefixed `plantpad.` | Avoid collisions on shared subdomains |
| New endpoints: 503 cleanly when feature is disabled, never 500 | Self-hosted instances see no broken UI |

---

## 5. Quick reference — where things live

| Concern | Path |
|---|---|
| Schema migrations | `backend/app/database.py::_ensure_columns` |
| Forgiveness pipeline | `backend/app/stdlib_resolver.py::preprocess` |
| Error diagnostics | `backend/app/diagnostics.py::diagnose` |
| Error log | `backend/app/errlog.py` (table + middleware + admin endpoints) |
| Audit log | `backend/app/privacy.py::record_audit` |
| Billing kill-switch | `backend/app/billing.py::billing_active()` |
| Collab WebSocket | `backend/app/collab.py` |
| Renderer | `backend/app/renderer.py` (PlantUML), client-side for Mermaid |
| Auth dep | `backend/app/auth.py::get_current_user` |
| Project role check | `backend/app/projects.py::_project_role` |
| Editor (incl. collab + readOnly + per-file history) | `frontend/src/components/EditorPane.tsx` |
| Preview (incl. diagnostics card list) | `frontend/src/components/PreviewPane.tsx` |
| Cheatsheet bank | `frontend/src/cheatsheet/snippets.ts` |
| Cheatsheet panel | `frontend/src/components/CheatsheetPanel.tsx` |
| Language detection | `frontend/src/lib/diagramFormat.ts::detectFormat` |
| Mermaid render | `frontend/src/lib/mermaidRender.ts` |
| Collab session | `frontend/src/lib/collab.ts` |
| Global error reporter | `frontend/src/lib/errorReporter.ts` |
| Existing visual model (to be lifted into diagramModel) | `frontend/src/lib/visualModel.ts` |

---

## 6. Recommended execution order

1. **A. Style Creator sync** — immediate UX pain, single session
2. **B. `DiagramModel` types** — unblocks everything else, no UI risk
3. **H. Visual editor pain audit** — concrete targets for F-series
4. **I. Gantt review + fixes** — separately tracked user pain
5. **C. SequenceCanvas migration to `DiagramModel`** — prove the pattern
6. **D. Mermaid sequence parser/emitter** — first dual-language slice
7. **E. ClassCanvas rebuild** — biggest non-sequence UX win
8. **F1-F5. Remaining canvases** — parallelisable
9. **G. Language-aware surfaces** — final polish, after the model exists everywhere
10. **J. Error log follow-ups** — independent, slot in anywhere

Each numbered item is independently shippable, deployable, and revertable.

---

## 7. Test scaffolding to introduce

When item C lands, add `frontend/src/lib/diagramModel/__tests__/`:
- `roundtrip.test.ts` — for every fixture in
  `frontend/src/test-fixtures/diagrams/*`, assert
  `emit(parse(t)).trim() === t.trim()`
- `ops.test.ts` — `addParticipant` / `addEdge` produce expected models
- `language-detect.test.ts` — sample inputs map to expected language

Run via `npm test`. Worth adding to the Dockerfile's frontend-build
stage so the image bakes in passing tests.

---

## 8. Done when this plan is done

- Visual editor produces usable output for all 7 canvases on real
  diagrams (not just the demo ones).
- A `sequenceDiagram` Mermaid file can be opened, edited visually,
  saved, and re-opened identically.
- Style Creator preserves state across mode switches.
- Cheatsheet, Planty, Style Assistant, and the forgiveness pipeline all
  respect the detected language.
- `MIGRATION_PLAN.md` Section §3 is filled in (Item H done) and the
  F-series items each ship with their per-canvas issues marked
  resolved.

Once all the above ship, the dual-language migration is complete and
this file can be folded into `MASTER_PLAN.md` as a historical record.
