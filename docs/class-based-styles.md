# Class-based styles: design spec

Status: implemented (rollout §8 steps 1–5: backend registry and render
composition, element side, Style Studio class editor and preview, and the
properties-panel chips with render warnings in the status bar).
Task-oriented guide for users: [`style-classes-guide.md`](./style-classes-guide.md).
Target: PlantUML **1.2026.3**, the version pinned in `Dockerfile:20`.
Audience: the implementer of the follow-up tasks. Every decision below is settled;
there are no open questions in this document.

## 1. Summary

Today a "style" is one blob of PlantUML prelude text (`skinparam …`) injected once above
the diagram. Every element inherits it. There is no way to say "this class is a warning
box, that participant is a database, the rest keep the theme".

PlantUML already has the mechanism: a `<style>` block contains CSS-like rules whose
selectors are stereotype names, and an element opts in with a stereotype —
`class Service <<pp-warn>>`. This spec adds a **structured, reusable class registry** to a
style and serializes it into that `<style>` block. It is not a new CSS engine.

Class references are namespaced with a fixed `pp-` prefix (`<<pp-warn>>`, selector
`.pp-warn`). The prefix is the collision rule: it makes a style-class reference
unambiguous, so it can never be confused with PlantUML's kind stereotypes
(`<<interface>>`, `<<choice>>`) or with a user's own semantic stereotype
(`class Service <<Service>>`). Class names therefore remain free-form and readable.

When a style defines no classes, the output is byte-identical to today (§4.7).

## 2. What exists today (audited)

### 2.1 Data shapes

| Layer | Shape | Where |
|---|---|---|
| DB | `styles(id, user_id, name, description, source, is_global, share_token, created_at, updated_at)` — `source` is opaque prelude text | `backend/app/database.py:48` |
| DB | `style_shares(style_id, shared_with)` | `backend/app/database.py:63` |
| API | `StyleRecord{id,name,description,source,is_global,share_token,created_at,updated_at}` | `backend/app/models.py:158` |
| API | `CreateStyleRequest{name,source,description}`; `UpdateStyleRequest{name?,source?,description?,is_global?}` | `backend/app/models.py:168,173` |
| API | `RenderRequest{source,filename,global_style}` / `ExportRequest{source,filename,global_style,options}`; `RenderResponse.warnings: list[str]` already exists | `backend/app/models.py:58,81,88` |
| HTTP | `POST /api/styles`, `GET /api/styles`, `GET/PATCH/DELETE /api/styles/{id}`, `GET /api/styles/shared/{token}`, `GET /api/styles/shared-with-me`, `POST /api/styles/{id}/share`, `POST /api/styles/{id}/share-with` | `backend/app/styles.py` |
| Client settings | `PlantPadSettings.globalStyleId?: string`, `.globalStyleSource?: string`, **new** `.globalStyleClasses?: StyleClass[]` (localStorage `plantpad.settings.v1`) | `frontend/src/settings.ts:11` |
| Visual model | per-element `color?: string`; `ClassElement` also has one free-text `stereotype?: string`; **no class list** | `frontend/src/lib/visualModel.ts` |
| Style Studio | `StyleProperties` (8 sections) → `generateStyleSheet()` → a `<style>` block plus kept `skinparam` lines; `parseSkinparams()` | `frontend/src/lib/styleProperties.ts:342,471` |
| Per-file presets | `STYLE_PRESETS[]` skinparam blocks; `applyStylePreset()` writes them between `' PlantPad Style: START/END` | `frontend/src/editor/styleBlocks.ts:12,24,453` |

There is no parsing or validation anywhere: `source` is stored, returned and pasted into
the diagram verbatim.

### 2.2 How a style reaches the renderer

```
Style Studio ──save──▶ POST/PATCH /api/styles ──▶ styles.source (SQLite)
     │
     └─ "Set as global" ──▶ settings.globalStyleSource (localStorage text snapshot)
                                  │
                   App.tsx builds render/export request
                                  │
      POST /api/render/svg  {source, filename, global_style}
      POST /api/export/{kind} {source, filename, global_style, options}
                                  │
        renderer.render_svg() / export.export_diagram()
        insert global_style on the line after "@startuml"
```

Two independent application paths exist and both must keep working:

1. **Global style** — injected server-side (`backend/app/renderer.py:90-100`,
   `backend/app/export.py:57-65`). This is where classes are emitted.
2. **Per-file preset** — merged into document text in the browser by `applyStylePreset()`
   between the existing markers, then saved as file content. Unchanged by this design.

`renderer._sanitize_source()` (`backend/app/renderer.py:31`) rewrites `skinparam
handwritten` and drops `skinparam padding`; it runs only on render, not export. That is an
existing parity gap, **out of scope here** — do not fix it as part of this feature.

### 2.3 Every consumer of the current global style

Nothing in this list may change behaviour for a style that defines no classes.

| File | Uses today |
|---|---|
| `backend/app/models.py` | `StyleRecord`, create/update requests, `RenderRequest.global_style`, `ExportRequest.global_style` |
| `backend/app/database.py` | `styles` table; `_ensure_columns()` is the additive-migration hook |
| `backend/app/styles.py` | `_row_to_record`, CRUD, share endpoints. `PATCH` does `payload.model_dump(exclude_none=True)` and writes every supplied column |
| `backend/app/main.py:131` | render endpoint forwards `payload.global_style` |
| `backend/app/main.py:136` | export endpoint forwards the whole `payload` |
| `backend/app/renderer.py:82` | injects `global_style`, then sanitizes |
| `backend/app/export.py:48` | injects `global_style`, no sanitize |
| `backend/tests/test_styles.py`, `test_renderer.py`, `test_export.py`, `test_file_download.py` | exercise CRUD and the render/export injection path |
| `frontend/src/api/client.ts` | `ServerStyle`; `fetchStyles/createServerStyle/updateServerStyle/deleteServerStyle/fetchSharedStyle/generateShareToken/shareStyleWithUser`; `renderSvg(…, globalStyle)`; `downloadExport(…, globalStyle)` |
| `frontend/src/settings.ts` | persists `globalStyleId` + `globalStyleSource` |
| `frontend/src/App.tsx` | builds `globalStyle` for every render (539, 764), render-cache key `{source, globalStyle}` (768), export (801), `handleApplyStyle` (810), `handleSetGlobalStyle` (848) |
| `frontend/src/components/StyleAssistant.tsx` | library/create/shared tabs, fork, import/export JSON, share, "Set as global"; builds preset cards from `s.source` (181) |
| `frontend/src/components/StyleCreator.tsx` | visual↔raw editor, `generateStyleSheet()` for the style source (line 177), `onSave(name, styleSource, classes)` |
| `frontend/src/components/StylePreviewPane.tsx` | live preview: template source with `styleSource` injected in the browser, rendered by `renderSvg` |
| `frontend/src/lib/styleProperties.ts` | `StyleProperties`, `DEFAULT_PROPERTIES`, `generateStyleSheet`, `parseSkinparams`, `PREVIEW_TEMPLATES` |
| `frontend/src/editor/styleBlocks.ts` | `STYLE_PRESETS`, `applyStylePreset` (per-file path) |
| `frontend/src/lib/visualModel.ts` | element interfaces |
| `frontend/src/lib/plantumlCodegen.ts` | element declaration emitters (`generateParticipant`, `generateClass`, `generateComponentElement`, activity/state/usecase/mindmap walks) |
| `frontend/src/lib/plantumlParser.ts` | per-diagram parsers; only `parseClass` and `parseState` read a stereotype today |
| `frontend/src/components/visual/PropertiesPanel.tsx` | per-element colour and (class only) stereotype fields |
| `frontend/src/components/VisualEditor.tsx` | `parsePlantUML` → model → `generatePlantUML` round trip on every edit |
| `.github/workflows/ci.yml` | backend pytest; frontend lint + build only (no JS test runner) |
| `README.md` | Styles feature row and layout notes |

## 3. Verified PlantUML behaviour (pinned jar)

All rows were rendered with the pinned `plantuml-1.2026.3.jar` (OpenJDK 25) while writing
this spec. The probe sources are in §10. Results that contradict common assumptions are
marked **‼**.

| # | Question | Verified result |
|---|---|---|
| 1 | Does `.pp-warn { … }` + `<<pp-warn>>` style every element kind PlantPad emits? | Yes: class/interface/abstract/enum/object; participant/actor/boundary/control/entity/database/queue/collections; component/node/cloud/database/package/folder/frame/artifact/card/rectangle/storage/file; usecase; state/choice/fork; activity action; mindmap node. |
| 2 | Gantt tasks? | **‼ No** — `[Task] <<pp-warn>> lasts 3 days` is a document-wide syntax error. |
| 3 | Are selectors case-sensitive? | **‼ No** — `.warn` matches `<<Warn>>`/`<<WARN>>`, and `.Warn` matches `<<warn>>`. |
| 4 | Multiple classes on one element? | Yes: `<<a>> <<b>>`; non-conflicting properties from both apply. |
| 5 | Which class wins a conflicting property? | **The first one listed on the element**, independent of declaration order in the stylesheet (verified on class elements and participants). |
| 6 | Two declarations of one property inside a class? | The later value wins. |
| 7 | Class vs `skinparam` (existing presets)? | Class wins. |
| 8 | Class vs inline `#RRGGBB`? | Inline wins background; class properties it does not set (`LineColor`, …) still apply. |
| 9 | Is the stereotype visible? | Yes on class, sequence, component, state and usecase elements — `«pp-warn»` is printed under/next to the name. Activity actions and mindmap nodes print no label. |
| 10 | Can that label be hidden? | Yes: `hide <<pp-warn>> stereotype`; semantic labels such as `«interface»` stay visible. |
| 11 | What does bare `hide <<pp-warn>>` (no `stereotype` word) do? | **‼ Nothing** — the label is still printed. Never emit the bare form. |
| 12 | Unknown stereotype (`<<typo>>`) with no definition? | Silently ignored; element renders, `«typo»` shown, no error. |
| 13 | `@media` inside `<style>`? | **‼ Unsupported and not inert** — the probe produced `IllegalArgumentException: null/#00FF00` and an error image. Never accept media text. |
| 14 | `class { … }` nested inside a selector? | **‼ Accepted and effective as an element-type filter** — `.pp-warn { class { … } }` styles class elements that carry `<<pp-warn>>`, and does nothing to components. Not emitted by this design (see §4.1). |
| 15 | Spaces, leading digits, hyphens in names? | **‼ All work** (`<<my class>>` + `.my class`, `.1abc`, `.my-class`, `.my_class`). The strict name grammar in §4.1 is a product choice, not a renderer constraint. |
| 16 | Multiple `<style>` blocks in one document? | Merged; for the same selector the later block wins. |
| 17 | Unknown property inside a class (e.g. `Bananas 3`)? | Silently ignored, no error. |
| 18 | Where must the block sit? | Anywhere after `@startuml` and before the elements that use it; the existing injection point satisfies this. |
| 19 | Do kind stereotypes coexist with class refs? | Yes: `state Pick <<choice>> <<pp-warn>>`. |
| 20 | Same selector declared twice in one `<style>`? | Later rule wins (no specificity), verified in both orders. |
| 21 | Which diagram sections work as scopes? | `classDiagram`, `sequenceDiagram`, `activityDiagram`, `componentDiagram`, `stateDiagram`, `usecase`, `objectDiagram`, `class` all work. **‼ `usecaseDiagram` and `mindmapDiagram` do not** — silently ignored. The `scopes` enum exposes the six diagram types the app supports; `class`/`objectDiagram` are verified but not offered. |
| 22 | Full serialized block from §4.4 (markers, `hide`, `<style>`, then legacy skinparam)? | Renders cleanly in class and sequence diagrams: classes apply, the scoped rule applies only in its section, inline colour wins, `«interface»` stays intact, no `«pp-…»` labels. |

## 4. Proposed design

### 4.1 Class definition shape

A class is structured data on the style record, not text:

```json
{
  "name": "warn",
  "description": "boxes that need attention",
  "declarations": [
    { "property": "BackgroundColor", "value": "#FDE68A" },
    { "property": "LineColor",       "value": "#B45309" },
    { "property": "FontColor",       "value": "#7C2D12" }
  ],
  "scopes": ["classDiagram", "sequenceDiagram"]
}
```

Field rules:

- **`name`** — identity and display name, never serialized literally. Normalisation:
  `strip().lower()`; then it must match `^[a-z][a-z0-9-]{0,39}$`. The **serialized token is
  `pp-` + name** and the selector is `.pp-<name>`.
  - Lowercase: selectors match case-insensitively (probe 3), so `Warn` and `warn` are the
    same class; normalising at the edge means the registry can never contain both.
  - No spaces: probe 15 shows PlantUML tolerates them, but spaces in a token are confusing
    in code, hard to select in the UI, and impossible to use unquoted in other tooling.
    The grammar is deliberately narrow.
  - Hyphen-only separator: `my-class` works (probe 15); underscores are deliberately not
    accepted so there is exactly one spelling.
- **`description`** — free text for the library UI. Never serialized.
- **`declarations`** — ordered, 1..n entries of `{property, value}`.
  - `property` matches `^[A-Za-z][A-Za-z0-9]{0,39}$`. The UI offers a curated list
    (BackgroundColor, LineColor, FontColor, FontName, FontSize, LineThickness,
    RoundCorner, Padding, shadowing). The API accepts any identifier and returns a
    warning for names outside `KNOWN_PROPERTIES`, because PlantUML ignores unknown
    properties silently (probe 17) and new properties appear between releases.
  - `value` is one line, ≤ 200 chars, must not contain `\n`, `\r`, `{`, `}`, or `;`.
    Allowed forms: `#RRGGBB`, colour name, number, `true|false`, or a double-quoted string
    (`"IBM Plex Sans"`).
  - Repeated property: the registry keeps the **first position** and the **last value**,
    matching probe 6 and making serialization deterministic.
- **`scopes`** — subset of
  `["classDiagram","sequenceDiagram","activityDiagram","componentDiagram","stateDiagram","usecase"]`.
  `[]` (default) = all diagrams. A non-empty list means the rule is emitted **only** inside
  those `<style>` sections.
- `name` is unique within a style (case-insensitive by construction). Renaming creates a
  new class; it does not rewrite documents. References to the old name become unresolved
  (warned, §4.6).

**On media/state variants.** A PlantUML render is a static SVG: there is no `:hover` and
`@media` is not supported — in the probe it broke the whole render (probe 13). PlantUML
honours two variant axes: diagram section (probe 21) and element-type nesting
(`.pp-x { class { … } }`, probe 14). `scopes` models the diagram-section axis only. The
type-nesting axis is redundant here: an element already knows its own kind, and a class is
applied per element, so a type filter would duplicate information the element carries. The
API rejects unknown axes rather than storing text that would silently do nothing. A class
that needs different values per diagram type is modelled as two classes, each scoped,
applied together on the element (first-on-element wins conflicts, probe 5) — this is the
documented alternative to per-scope overrides.

### 4.2 Storage and composition

Additive column on the existing table, same migration style as every other column:

```sql
ALTER TABLE styles ADD COLUMN classes TEXT;   -- JSON array, NULL == []
```

- Add `classes TEXT` to the `styles` DDL (new installs) **and** guard the `ALTER TABLE`
  with `PRAGMA table_info(styles)` in `_ensure_columns()` (existing installs).
- `StyleRecord.classes: list[StyleClass] = []` and `StyleRecord.resolved_source: str`.
  `source` keeps its meaning (the legacy skinparam text).
- `CreateStyleRequest.classes` / `UpdateStyleRequest.classes` are optional. `PATCH` with
  `classes` replaces the whole list; `PATCH` without it leaves it alone. `[]` clears it.
  Because `styles.py` uses `exclude_none=True`, a literal `null` cannot clear the list —
  send `[]`.
- `_row_to_record` decodes JSON (`NULL` → `[]`) and fills `resolved_source`.
  Create/patch serialise the validated list with `json.dumps([c.model_dump() for c in
  classes])` before the SQL write; SQLite cannot bind a Python list.

`resolved_source` is the **only** composition point. One Python implementation, no mirror:

```python
def compose_global_style(classes: list[StyleClass], legacy_source: str | None) -> str:
    sheet = serialize_style_sheet(classes)        # "" when classes == []
    if not sheet:
        return legacy_source or ""                # byte-identical legacy behaviour
    return sheet + (legacy_source or "")          # sheet ends with "\n"
```

`GET /api/styles…` (all variants, including `shared/{token}` and `shared-with-me`) return
`classes` and `resolved_source`; sharing therefore carries the classes. "Set as global"
stores `resolved_source` — the same snapshot semantics as today.

**Why the render endpoint also accepts classes.** `POST /api/render/svg` gains an optional
`classes: list[StyleClass]` field. This exists so the **Style Studio live preview** can
render unsaved edits without the frontend owning a second copy of the serializer. The
existing `global_style` text field is unchanged and still used for normal renders. The
renderer validates and composes `classes` exactly like the style endpoints. Export keeps
taking the already-composed text; no new export field.

### 4.3 Element reference shape

Visual model — one optional field on every element interface that can carry a stereotype:

```ts
/** Ordered style-class names (no "pp-" prefix). First entry wins conflicts. */
classes?: string[];
```

Add to `SequenceParticipant`, `ClassElement`, `ComponentElement`, `ActivityNode`,
`StateNode`, `UseCaseNode`, `MindmapNode`. Do **not** add to `GanttTask` (probe 2) or to
C4 component kinds (`person`, `system`, `container` — they emit C4 macros with no
stereotype slot). UI hides the class picker for those, and for activity nodes other than
`action` and state nodes that are start/stop.

Helpers in `frontend/src/lib/visualModel.ts`:

```ts
addClass(el, name)     // append if absent; no-op otherwise
removeClass(el, name)  // no-op if absent
hasClass(el, name)     // boolean
setClasses(el, names)  // normalise (lowercase, trim), drop empties, de-dupe, keep first-seen order
isClassCapable(el)     // false for gantt tasks, C4 component kinds, non-action
                       // activity nodes and start/stop state nodes
```

All helpers are pure and return the element (or a new object) so canvases can `onChange` as
they do today.

**Text layer** — a class reference is a stereotype token `<<pp-<name>>`, emitted in list
order, after the kind/alias and any semantic stereotype, before the inline colour:

```plantuml
participant "Alice" as A <<pp-warn>>
class "Service" <<Service>> <<pp-warn>> #FF0000 {
component "Api" as api <<pp-warn>> #FF0000
[Web] as web <<pp-muted>>
state "Pick" as s1 <<choice>> <<pp-warn>>
:A step; <<pp-warn>>
** Child <<pp-warn>>
```

Exact codegen insertion points (`frontend/src/lib/plantumlCodegen.ts`):

| Emitter | Today | With classes |
|---|---|---|
| `generateParticipant` | `${kind} "${name}"${alias}${color}` | `${kind} "${name}"${alias}${classRefs}${color}` |
| `generateClass` | `${kind} "${name}"${stereotype}${color} {` | `${kind} "${name}"${stereotype}${classRefs}${color} {` |
| `generateComponentElement` (non-C4) | `[name]${alias}${color}` / `${kind} "${name}"${alias}${color}` | same, `${classRefs}` before `${color}` |
| `generateComponentElement` (C4) | `Person(…)` / `System(…)` / `Container(…)` | unchanged — no classes |
| activity `action` | `:${label};` | `:${label};${classRefs}` (suffix **after** the semicolon) |
| activity `decision`/`note`/`start`/`stop` | — | no refs |
| state declaration | `state "${label}" as ${alias}${kindStereo}` | append `${classRefs}` after `${kindStereo}` |
| usecase/actor declaration | `usecase "${label}" as ${alias}` | append `${classRefs}`; every node with classes is declared with an alias (`u1`, `a1`, …) before boundary blocks, so the token has a declaration to sit on |
| mindmap node | `${stars}${side}${color} ${label}` | `${stars}${side}${color} ${label}${classRefs}` |
| gantt task | `[label] lasts …` | unchanged — no classes |

`classRefs(el)` returns `''` when the list is empty, so existing output is untouched
byte-for-byte.

**Parser** — the current parsers drop stereotypes on everything except `class` and
`state`'s `choice|fork|join`, so all seven parsers must learn the token syntax:

- Add one shared helper, `extractClassRefs(tokens: string[]): { stereotype?: string; classes: string[] }`:
  - tokens whose prefix is `pp-` (compared case-insensitively) → `classes`
    (prefix stripped, whole token lowercased, de-duped, order kept);
  - the **first non-prefixed token** stays in the existing `stereotype` field
    (`ClassElement.stereotype`, or ignored where the field does not exist today);
  - all remaining tokens keep current behaviour (today they are dropped).
- Per parser, widen the declaration regex with a repeatable stereotype group
  `((?:\s*<<[^>]+>>)*)` in the same position the emitter writes it, then hand the tokens
  to the helper. Affected functions: `parseSequence`, `parseClass`, `parseComponent`
  (bracket and keyword forms), `parseActivity` (`^:(.+?);((?:\s*<<[^>]+>>)*)$`),
  `parseState`, `parseUseCase`, `parseMindmap` (strip a trailing token group from the
  label before the node is created; preserve any inline `[#color]`).
- Round-trip stability comes from the emitter always writing
  kind → semantic stereotype → class refs → colour, and the parser always assigning the
  first non-prefixed token back to `stereotype`.

Without the global style, `<<pp-warn>>` is a harmless unknown stereotype (probe 12): the
element renders, and on kinds that print stereotypes it shows a visible `«pp-warn»` label.
With the style applied, the emitted `hide` lines remove the label wherever one would be
printed.

### 4.4 Serialization format

`serialize_style_sheet(classes)` returns exactly this (LF newlines, two-space indent, one
trailing newline, no blank lines), or `""` when `classes == []`:

```plantuml
' PlantPad classes: START
hide <<pp-warn>> stereotype
hide <<pp-seq-only>> stereotype
<style>
.pp-warn {
  BackgroundColor #FDE68A
  LineColor #B45309
  FontColor #7C2D12
}
sequenceDiagram {
  .pp-seq-only {
    LineStyle dashed
  }
}
</style>
' PlantPad classes: END
```

Rules:

- **All** defined classes are emitted, in registry order, referenced or not. Output is
  independent of document content, so preview and export cannot disagree; an unused rule
  is inert and costs a few bytes.
- One `hide <<pp-<name>> stereotype` line per class, in registry order, before `<style>`
  (probe 10). Without it, styled elements on class/sequence/component/state/usecase kinds
  print `«pp-warn»` (probe 9), and the bare form does nothing (probe 11) — the
  `stereotype` keyword is mandatory.
- Unscoped classes (`scopes == []`) become `.pp-<name> { … }` at `<style>` top level.
- Scoped classes are emitted only inside their section, in `SCOPE_ORDER`
  (`classDiagram`, `sequenceDiagram`, `activityDiagram`, `componentDiagram`,
  `stateDiagram`, `usecase`), each rule indented two more spaces. Sections come after the
  unscoped rules; within a section, registry order.
- Declaration lines are `Property Value`, stored order, two-space indent.
- Markers are PlantUML line comments: inert in a plain PlantUML viewer, greppable by tests.
- Composition is `sheet + legacy_source` (§4.2), i.e. stylesheet first, theme text second.
  Probe 7 confirms classes beat skinparams regardless; stylesheet-first also makes the
  file read CSS-then-theme.

The renderer keeps its current single injection point (after the `@startuml` line) and
inserts the composed text there; no change to how `global_style` is injected.

### 4.5 Precedence

Applied top to bottom; the first rule that sets a property wins:

1. **Element inline colour** (`#RRGGBB`, the existing `color` field). Wins background
   colour over every class; class properties it does not set still apply (probe 8).
2. **Classes**, in the order they appear on the element. The first class that declares a
   property wins a conflict; non-conflicting properties from later classes still apply
   (probes 4, 5). This is true regardless of the order the classes are declared in the
   stylesheet.
3. **Legacy global style text** (skinparam presets) and PlantUML defaults (probe 7).

Inside one class, a repeated property uses the last value (probe 6); the registry keeps
the first position.

Two documented edge cases:

- A `<style>` block that the user writes **inside the document** appears below the
  injected block and therefore overrides a same-name selector (probe 16/20). That is the
  escape hatch for one-off overrides.
- If the same selector is declared twice in one stylesheet, the later rule wins (probe 20).
  The registry prevents duplicates, so this only affects hand-written blocks.

Consequence for the UI: to make a later-applied class override an earlier one, reorder
the chips (drag) or edit the earlier class; adding a class at the end does not override.

### 4.6 Naming, collisions, invalid input

| Case | Policy | Rationale |
|---|---|---|
| Name after normalisation fails `^[a-z][a-z0-9-]{0,39}$` | **422** `{error, field: "classes[i].name", rule}` | Narrow, predictable grammar; selectors are case-insensitive and spaces are ambiguous in text output. |
| Duplicate name in the submitted list | **422** | Names are the identity; two definitions cannot coexist. |
| Name collides with PlantUML kinds (`interface`, `choice`, …) or a user's semantic stereotype | **Allowed** — no reservation needed | The `pp-` prefix namespaces every reference; `.pp-interface` is a style rule, `<<interface>>` stays semantic. This is the reason for the prefix. |
| A semantic stereotype that itself starts with `pp-` | Reserved for classes | Documented; `pp-` is PlantPad's namespace in stereotype space. |
| Property not in `KNOWN_PROPERTIES` | **Accept + warning** in the write response (`warnings: [...]`) | PlantUML ignores unknown properties (probe 17). Rejecting blocks future PlantUML properties; silence hides typos. |
| Property/value syntactically invalid (bad identifier, newline, `{`, `}`, `;`, empty, >200 chars) | **422** | Would break out of the rule and corrupt the whole stylesheet. |
| Element references an **unknown** class (`<<pp-typo>>`, or class deleted) | **Warn, never error** | The `.puml` can be older than the style or shared by someone else. PlantUML already renders it harmlessly (probe 12); failing the render would turn a working diagram into an error. Surface as a chip "unresolved: typo" in the properties panel and as `RenderResponse.warnings`. |
| Class defined but unused | Emitted normally, no warning | Deterministic output; harmless. |

Reference scan (server, cheap, stateless):

```python
# Scan the DOCUMENT only, never the injected prelude: the prelude's
# "hide <<pp-x>> stereotype" lines would otherwise look like unresolved refs.
refs = {m.lower()[3:] for m in re.findall(r'<<(pp-[A-Za-z0-9-]+)>>', source)}
known = ({c.name for c in classes}                       # structured classes (preview)
         | selectors(global_style or '')                  # .pp-* rules in the applied text
         | selectors_from_inline_style(source))           # .pp-* rules in the document
unresolved = sorted(refs - known)
```

`selectors()` extracts `.pp-<name>` selector names from any text (the composed global style)
and `selectors_from_inline_style()` does the same for `<style>` blocks inside the document,
so neither the emitted `hide` lines nor hand-written stylesheets produce false warnings.
Warnings are strings such as
`unresolved style class 'typo' (no definition in the active style)`. The renderer computes
them from `source`, `classes` and `global_style` before injection.

### 4.7 Back-compat story, explicitly

1. **No classes defined** → `serialize_style_sheet([]) == ""` → `compose_global_style`
   returns `legacy_source` unchanged → renderer and exporter receive byte-identical text.
   Covered by a test that asserts equality against today's value for a fixture style.
2. **`styles.classes` is NULL** for every existing row → `_row_to_record` yields `[]`. No
   data migration, no backfill.
3. **API responses** keep every current field with the same meaning; `classes` and
   `resolved_source` are additions. A client that ignores them behaves exactly as today.
4. **`POST /api/export/*` is untouched** — same schema, same semantics.
5. **`POST /api/render/svg` without `classes` is untouched** — same injection, same
   sanitising, same response.
6. **`applyStylePreset` / per-file presets are untouched** — same skinparam text between
   the same markers; files that already contain a style block are unaffected.
7. **Elements without `classes`** generate identical text: `classRefs()` returns `''`, and
   `setClasses([])` removes the field/value. Existing files round-trip unchanged.
8. **The semantic stereotype field is untouched** — `ClassElement.stereotype` keeps its
   meaning and is always emitted before class refs; a document with `<<Service>>` parses
   back into `stereotype`, never into `classes`, because `Service` has no `pp-` prefix.
9. **Inline colours keep winning** (probe 8), so nobody's existing `#FF0000` overrides
   change meaning.
10. **`hide` lines exist only when classes exist**, so diagrams that use no classes never
    gain a directive and semantic stereotypes stay visible.

### 4.8 UI behaviour

- **Style Studio → new "Classes" tab** (inside `StyleCreator`): list of classes with
  add/rename/delete; per class a declaration table (property picker from the curated list,
  value input) and checkboxes for the six scopes. Duplicate/invalid names are blocked
  inline before save. The tab is independent of the visual/raw source mode: `classes` is
  always sent alongside `source`, and raw mode edits only `source`.
- **Preview**: `StylePreviewPane` stops injecting `styleSource` into the template itself
  and instead calls `renderSvg(template.source, 'preview.puml', styleSource, undefined, classes)`.
  The server composes sheet + text, which exercises the real code path.
- **Library** (`StyleAssistant`): class count badge per style; import/export JSON includes
  `classes`; preset cards are built from `style.resolved_source`, so both "apply to file"
  and "Set as global" carry the class definitions instead of silently dropping them.
- **Element panel** (`PropertiesPanel`): a "Classes" chip list for the selected element.
  Chips render the element's own `classes`; the picker offers `settings.globalStyleClasses`
  (persisted next to `globalStyleSource` when a style is set global), falling back to the
  classes of the style fetched by `globalStyleId`. A chip whose name is not in that set is
  styled as unresolved. Picker hidden for gantt tasks, C4 component kinds, non-action
  activity nodes, and start/stop state nodes.
- **New source of truth for chips**: the app already receives `RenderResult.warnings`;
  show them in the status bar the same way render errors are shown.

## 5. API contract

```
POST /api/styles
{ "name": "...", "source": "skinparam …", "description": "...", "classes": [StyleClass] }
-> 201 StyleRecord { …, "classes": [...], "resolved_source": "…", "warnings": [] }

PATCH /api/styles/{id}
{ "classes": [StyleClass] }        # replaces; omit to leave alone; [] clears
-> 200 StyleRecord

GET  /api/styles                 -> [StyleRecord] (classes + resolved_source)
GET  /api/styles/{id}            -> StyleRecord
GET  /api/styles/shared/{t}      -> StyleRecord (classes + resolved_source)

POST /api/render/svg
{ "source": "...", "filename": "...", "global_style": "…" | null,
  "classes": [StyleClass] | null }
-> RenderResponse { …, "warnings": ["unresolved style class 'typo' …"] }

Validation failure -> 422 { "detail": { "error": "…", "field": "classes[0].name", "rule": "…" } }
Invalid classes on /api/render/svg -> the same 422 shape.
```

`warnings` is a new additive field on `StyleRecord` (`list[str] = []`), filled on
create/patch when a declaration property is outside `KNOWN_PROPERTIES`; it stays empty on
reads. Classes submitted to `/api/render/svg` are validated with the same function as the
style endpoints, so an invalid payload never reaches PlantUML; unknown-property warnings
from those classes are appended to `RenderResponse.warnings` alongside unresolved refs.

`StyleClass` (backend, `backend/app/models.py`):

```python
class StyleDeclaration(BaseModel):
    property: str
    value: str

class StyleClass(BaseModel):
    name: str
    description: str | None = None
    declarations: list[StyleDeclaration]
    scopes: list[str] = []
```

TS mirror in `frontend/src/api/client.ts` (types only — no serializer):

```ts
export interface StyleDeclaration { property: string; value: string }
export interface StyleClass {
  name: string;
  description?: string;
  declarations: StyleDeclaration[];
  scopes?: string[];
}
```

## 6. Files that must change

### Backend

| File | Change |
|---|---|
| `backend/app/models.py` | `StyleDeclaration`, `StyleClass`; `StyleRecord.classes` + `resolved_source` + `warnings`; `Create/UpdateStyleRequest.classes`; `RenderRequest.classes` |
| `backend/app/database.py` | `classes TEXT` in the `styles` DDL; `ALTER TABLE styles ADD COLUMN classes TEXT` guarded by `PRAGMA table_info(styles)` in `_ensure_columns()` |
| `backend/app/style_sheet.py` *(new)* | `PP_PREFIX`, `SCOPE_ORDER`, `KNOWN_PROPERTIES`, `normalize_class()`, `validate_classes()`, `serialize_style_sheet()`, `compose_global_style()`, `unresolved_references()` |
| `backend/app/styles.py` | `_row_to_record` decodes `classes` and fills `resolved_source`; create/patch normalise, validate, persist JSON; share endpoints inherit automatically |
| `backend/app/renderer.py` | accept `classes`; compose sheet + `global_style` through `compose_global_style`; append `unresolved_references()` to `RenderResponse.warnings` |
| `backend/app/main.py` | pass `payload.classes` to `renderer.render_svg` (render signature only) |
| `backend/app/export.py` | none (keeps consuming composed text) |
| `backend/tests/test_style_sheet.py` *(new)* | serializer, validation, truncation, composition, unresolved refs |
| `backend/tests/test_styles.py` | round-trip `classes` through create/get/patch/list; NULL → `[]`; `resolved_source` equality with empty classes; 422 cases; warning case |
| `backend/tests/test_renderer.py` | classes reach the temp file; `hide` lines; scoped rule; unresolved warning; no-classes source unchanged |

### Frontend

| File | Change |
|---|---|
| `frontend/src/api/client.ts` | `StyleClass`/`StyleDeclaration`; `ServerStyle.classes` + `.resolved_source`; create/update payloads; `renderSvg(…, classes?)` |
| `frontend/src/lib/visualModel.ts` | `classes?: string[]` on the seven interfaces; `addClass/removeClass/hasClass/setClasses`; `isClassCapable(el)` helper used by the panel |
| `frontend/src/lib/plantumlCodegen.ts` | `classRefs(el)` and the insertions in §4.3 |
| `frontend/src/lib/plantumlParser.ts` | `extractClassRefs()` + the seven parser updates in §4.3 |
| `frontend/src/components/StyleCreator.tsx` | Classes tab; save `onSave(name, source, classes)` |
| `frontend/src/components/StylePreviewPane.tsx` | pass `styleSource` + `classes` to `renderSvg` instead of injecting text; add `classes` to the effect dependencies |
| `frontend/src/components/StyleAssistant.tsx` | class count; import/export JSON includes `classes`; preset cards use `resolved_source` for apply and "Set as global", and pass `classes` to the global settings; thread `classes` into fork/copy |
| `frontend/src/settings.ts` | persist optional `globalStyleClasses` next to `globalStyleSource` (old settings load as `undefined` → `[]`) |
| `frontend/src/App.tsx` | `handleSetGlobalStyle(source, id?, classes?)` stores `globalStyleClasses`; thread classes from `StyleAssistant`; surface `RenderResult.warnings` |
| `frontend/src/components/visual/PropertiesPanel.tsx` | class chips for the selected element; unresolved tone; hide for unsupported kinds |
| `frontend/src/styles/app.css` | class editor rows, chips, warning tone |
| `frontend/package.json` + `frontend/vitest.config.ts` *(new)* + `.github/workflows/ci.yml` | add Vitest (`"test": "vitest run"`) and a CI step — the existing CI only lints and builds, and the parser/codegen work is not testable without a runner |
| `frontend/src/lib/styleClass.test.ts`, `plantumlCodegen.test.ts`, `plantumlParser.test.ts` *(new)* | unit tests from §7 |
| `README.md` | Styles row mentions named classes; add `style_sheet.py` to the layout block |

## 7. Test plan

Backend (pytest):
- `serialize_style_sheet([]) == ""`; `compose_global_style([], legacy) == legacy` exactly.
- One class, two classes, scoped class, repeated property → golden strings.
- Normalisation: `" WarN "` → `warn`. Rejections: bad charset, leading digit, 41 chars,
  empty name, duplicate (after normalisation), value with `;`/`\n`/`{`, empty value,
  unknown scope.
- Unknown property → 200 + `warnings` and the value persists.
- `PATCH` with `classes` replaces; without keeps; `[]` clears.
- Pre-migration row (`classes IS NULL`) reads as `[]`.
- Renderer: composed text contains the sheet once; `hide` per class; scoped rule inside
  its section; unresolved warning; a source with no classes is byte-identical.

Frontend (Vitest):
- `setClasses` lowercases, trims, drops empties, de-dupes, keeps first-seen order.
- Codegen: no tokens when absent/empty; one/multiple refs in order; class keeps semantic
  stereotype first; state keeps `<<choice>>` first; activity suffix after `;`; mindmap
  suffix after label; gantt unchanged.
- Parser: element with no stereotype; one class; `<<Service>> <<pp-warn>>` → stereotype
  `Service`, classes `["warn"]`; case-insensitive prefix handling; activity action;
  mindmap; unknown `<<foo>>` stays out of `classes`.
- Round trip: model → text → model preserves `classes` and `stereotype` for all seven
  diagram types.

Manual/end-to-end (also covered by the follow-up task):
- Set a style with two classes global, apply one to two elements and one to another, open
  preview and export SVG/PNG; both show the same colours, no `«pp-…»` labels, inline
  colours unchanged.
- A document with no class refs renders identically before/after the change (visual diff
  or SVG byte compare where stable).

## 8. Rollout order

1. `style_sheet.py` + models + migration + tests (inert; no UI, no behaviour change).
2. `styles.py` persistence and `resolved_source`; `RenderRequest.classes`; renderer
   composition + warnings. Backend is complete and testable at this point.
3. Element side: `visualModel` field/helpers, codegen, parser, Vitest setup.
4. Style Studio Classes tab + preview.
5. Properties-panel chips + unresolved warnings in the UI.
6. README + release note.

Steps 1–2 ship with no user-visible change until a style defines a class.

## 9. Explicitly out of scope

- Classes on relationships/arrows (PlantUML styles links by colour/skinparam, not
  stereotypes).
- Classes on gantt tasks and C4 (`person`/`system`/`container`) elements.
- Per-scope declaration overrides (use two scoped classes instead, §4.1).
- Per-file class *management*: applying a style to a file writes its composed text, so the
  class definitions travel with the block, but there is no class registry or class editor
  bound to an individual document; classes are always edited on the style record.
- A class inheritance/composition model.
- Rewriting document references when a class is renamed or deleted.
- Re-composing `globalStyleSource` when a style is edited after being set global (today's
  snapshot behaviour is preserved).
- Fixing the `_sanitize_source` render/export parity gap.

## 10. Probe sources (reproduce)

```bash
# jar matches Dockerfile:20
curl -fsSL -o plantuml.jar \
  https://github.com/plantuml/plantuml/releases/download/v1.2026.3/plantuml-1.2026.3.jar
java -DPLANTUML_SECURITY_PROFILE=SECURE -jar plantuml.jar -tsvg probe.puml
```

Precedence, first-listed-wins, duplicate declarations, inline colour (probes 4–8):

```plantuml
@startuml
<style>
.pp-zzz { BackgroundColor #FF0000 }
.pp-aaa { BackgroundColor #00FF00 }
.pp-dup {
  BackgroundColor #0000FF
  BackgroundColor #FFFF00
}
.pp-warn {
  BackgroundColor #FDE68A
  LineColor #B45309
}
</style>
class One <<pp-zzz>> <<pp-aaa>> {
  +x: int
}
class Two <<pp-aaa>> <<pp-zzz>> {
  +y: int
}
class Three <<pp-dup>> {
  +z: int
}
class Four <<pp-warn>> #FF0000 {
  +w: int
}
@enduml
```

Expected: `One` red, `Two` green, `Three` yellow, `Four` red fill with `#B45309` border.

Labels and `hide` (probes 9–11):

```plantuml
@startuml
hide <<pp-warn>> stereotype
<style>
.pp-warn { BackgroundColor #FDE68A }
</style>
skinparam classBackgroundColor #0000FF
interface IFoo <<interface>> <<pp-warn>> {
  +a()
}
class Plain
@enduml
```

Expected: `IFoo` `#FDE68A`, `Plain` `#0000FF`, `«interface»` visible, `«pp-warn»` absent.
Replacing the first line with `hide <<pp-warn>>` leaves the label visible (probe 11).

Scope ordering (probes 20, 21):

```plantuml
@startuml
<style>
.pp-warn { BackgroundColor #FDE68A }
classDiagram {
  .pp-warn { BackgroundColor #FFF7ED }
}
</style>
class Foo <<pp-warn>>
@enduml
```

Expected: `#FFF7ED`. Swap the two rules → `#FDE68A`. `usecaseDiagram`/`mindmapDiagram`
sections are ignored; `usecase`, `objectDiagram` and `class` work.

Media / nesting / naming (probes 13–15):

```plantuml
@startuml
<style>
@media (max-width: 500px) { .pp-warn { BackgroundColor #FF0000 } }
.pp-warn { BackgroundColor #00FF00 }
</style>
class Foo <<pp-warn>>
@enduml
```

Expected: a document-wide `IllegalArgumentException` error image. `class { … }` nested in
a selector is accepted and acts as a type filter for that element kind. `<<my class>>`,
`<<1abc>>`, `<<my-class>>` all render and match their selectors.

Serialized block (probe 22): render the exact text from §4.4 followed by a skinparam theme
and a mix of `Service <<pp-warn>>`, `Legacy <<pp-warn>> #FF0000`, a plain class and
`interface IFoo <<interface>> <<pp-seq-only>>`. Expected: scoped/unscoped rules apply,
inline colour wins, no `«pp-…»` labels, `«interface»` intact.

## 11. Acceptance criteria → where answered

| Criterion | Section |
|---|---|
| spec exists in-repo | this file, `docs/class-based-styles.md` |
| names the files that must change | §6 |
| class-definition shape | §4.1, §5 |
| element-reference shape | §4.3 |
| output format | §4.4 |
| naming/collision + invalid-input policy with justification | §4.6 |
| back-compat behaviour | §4.7 |
| implementable without further questions | §3 (verified renderer behaviour), §4 (decisions), §6 (per-file edits), §7 (tests), §8 (order) |
