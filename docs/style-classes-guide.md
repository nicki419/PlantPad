# Style classes: how to use them, and how to migrate

A style no longer has to paint every element the same way. You can define named
classes in a style and apply each one to the elements that need it — a yellow
"needs attention" box here, a muted participant there, the rest untouched.

This guide is task-oriented. The design rationale, probes and exact API shapes
live in [`class-based-styles.md`](./class-based-styles.md).

## Before and after

**Before** — one global style, every element inherits it:

```text
<style>
element { class { BackGroundColor #FDE68A } }
element { class { LineColor #B45309 } }
root { Shadowing 0 }
</style>
```

```plantuml
@startuml
class Payment
class Logger
@enduml
```

Both boxes are yellow and there is no way to exempt `Logger`.

**After** — the same look becomes a class that only chosen elements use. The
style text now carries a class definition:

```
' PlantPad classes: START
hide <<pp-warn>> stereotype
<style>
.pp-warn {
  BackgroundColor #FDE68A
  LineColor #B45309
  FontColor #7C2D12
}
</style>
' PlantPad classes: END
```

and the diagram marks the element:

```plantuml
@startuml
class Payment <<pp-warn>>
class Logger
@enduml
```

`Payment` is yellow, `Logger` keeps the theme. The two marker lines are PlantUML
comments: they are inert, and they let you see where PlantPad's block starts and
ends. `hide <<pp-warn>> stereotype` is what keeps the `«pp-warn»` label out of
the picture — without it PlantUML prints the token next to the element name.

The server prints exactly that block from the structured class definition below,
so the two routes produce the same text.

## Define a class

### In the app

1. Open **Style Studio** and switch to **+ Create**.
2. Toggle **Visual → Classes** (the tab sits between Visual and Code, and is
   independent of them: it edits only the class list, while Visual/Code decide
   the style block that travels with it).
3. **+ Add class**, then set:
   - **Class name** — lowercase letters, digits and hyphens, starting with a
     letter, 40 characters max (normalised on blur; invalid or duplicate names
     block Save with an inline message).
   - **Declarations** — pick a property (`BackgroundColor`, `LineColor`,
     `FontColor`, `FontName`, `FontSize`, `LineThickness`, `RoundCorner`,
     `Padding`, `shadowing`) or **Other…** for a free-text property, plus a
     single-line value such as `#FDE68A` or `"IBM Plex Sans"`.
   - **Scopes** — leave all unchecked to apply everywhere, or tick the diagram
     types the class belongs to.
4. Give the style a name, **Save style**, then in **Library** choose it and either
   **Set global** (every diagram in the project) or **Apply to file** (the current
   file — the composed block is written into the document itself).
5. Add the class to an element: open a diagram in the **visual editor**, select
   the element, and use the **Classes** chips in the properties panel — pick a
   class from the dropdown and **Add**, or `×` to remove one. In the text editor
   you can type the token instead (§ Apply a class to an element).

The preview always reflects what you are editing: saved styles preview from
their `resolved_source`, and an unsaved class list is sent to the renderer as
`classes`, so the server composes exactly what you will save. When at least one
class exists, the preview gains a **Classes** tab that renders one sample element
per class for the diagram type the classes are scoped to, so you can see every
class colour without hand-writing a diagram.

**Set global** stores the style's `resolved_source` — the text with the class
block already composed in — so a style defined only through the structured
`classes` field renders exactly like one written in the Code tab. The class list
is also remembered in settings, which is what feeds the properties-panel chips.

### Through the API (automation, and what the Classes tab uses)

`POST /api/styles` accepts an optional `classes` list alongside the legacy
`source` text. Authentication is the normal `plantpad_session` cookie.

```json
{
  "name": "Review palette",
  "source": "<style>\nroot { Shadowing 0 }\n</style>",
  "classes": [
    {
      "name": "warn",
      "description": "needs attention",
      "declarations": [
        { "property": "BackgroundColor", "value": "#FDE68A" },
        { "property": "LineColor", "value": "#B45309" },
        { "property": "FontColor", "value": "#7C2D12" }
      ],
      "scopes": []
    }
  ]
}
```

The response is the style record with the same `classes` plus
`resolved_source`, the text to render with:

```text
' PlantPad classes: START
hide <<pp-warn>> stereotype
<style>
.pp-warn {
  BackgroundColor #FDE68A
  LineColor #B45309
  FontColor #7C2D12
}
</style>
' PlantPad classes: END
```

`PATCH /api/styles/{id}` with `classes` replaces the whole list; omit the field
to leave it alone; send `[]` to clear it. Reads of older styles return
`classes: []` and `resolved_source` equal to `source` — nothing to backfill.

**Live preview without saving:** `POST /api/render/svg` accepts the same
`classes` list (plus the legacy `global_style` string). The server composes
them, so the browser never needs its own copy of the serializer:

```json
{
  "source": "@startuml\nclass Payment <<pp-warn>>\nclass Logger\n@enduml",
  "filename": "diagram.puml",
  "global_style": "<style>\nroot { Shadowing 0 }\n</style>",
  "classes": [ { "name": "warn", "declarations": [ { "property": "BackgroundColor", "value": "#FDE68A" } ] } ]
}
```

### Definition rules

| Field | Rule |
|---|---|
| `name` | Trimmed and lowercased. Must match `^[a-z][a-z0-9-]{0,39}$`: lowercase letters, digits and hyphens, starting with a letter, 40 characters max. The token is `pp-<name>` and the selector is `.pp-<name>`. |
| `name` duplicates | Two classes with the same name (after lowercasing) in one style are rejected. |
| `declarations` | 1..n `{property, value}` entries, order preserved. |
| `property` | `^[A-Za-z][A-Za-z0-9]{0,39}$`. Use one of the curated properties — `BackgroundColor, LineColor, FontColor, FontName, FontSize, LineThickness, RoundCorner, Padding, shadowing`; other identifiers are accepted with a warning because PlantUML ignores unknown properties silently. |
| `value` | One line, ≤ 200 characters, no newline, carriage return, `{`, `}` or `;`. Examples: `#FDE68A`, `red`, `2`, `true`, `"IBM Plex Sans"`. |
| repeated property | Last value wins; the declaration keeps its first position. |
| `scopes` | `[]` (default) applies everywhere. Otherwise a subset of `classDiagram`, `sequenceDiagram`, `activityDiagram`, `componentDiagram`, `stateDiagram`, `usecase`. |

The `pp-` prefix is PlantPad's namespace in stereotype space. That is why a
class may be called `interface` or `actor` without colliding with PlantUML's
own kinds or with a semantic stereotype such as `<<Service>>`. A hand-written
stereotype that starts with `pp-` is reserved for classes.

## Apply a class to an element

Put the token after the element's name (and after any semantic stereotype),
before an inline colour:

```plantuml
class Payment <<pp-warn>>
class Service <<Service>> <<pp-warn>> #FF0000
```

- **Several classes:** list them in the order of precedence, e.g.
  `class Audit <<pp-warn>> <<pp-muted>>`. The first one that declares a
  property wins that property; non-conflicting properties from later classes
  still apply.
- **Where it works:** class, participant, component, action/activity node,
  state, usecase and mindmap node. Gantt tasks and C4 macros cannot carry them.
- **Editors:** in the text editor, type the token. In the visual editor, select
  the element and use the **Classes** chips in the properties panel (or type the
  token in the text editor); the parser reads `<<pp-…>>` into that element's
  `classes` list, the code generator writes it back, and the class list survives
  visual round-trips and autosave. A chip whose class is not defined in the
  active style is drawn in the unresolved tone with the reason on hover.
- A token with no matching definition is **not an error**: PlantUML renders it
  harmlessly and the render API reports it in `RenderResponse.warnings` as
  `unresolved style class 'typo' (no definition in the active style)`. Those
  warnings appear in the status bar (after `rendered — …`) and under the Style
  Studio preview, so an element that does not change colour is explained without
  opening the network tab.

## Naming and precedence rules

Precedence, highest first:

1. **Inline colour** on the element (`#FF0000`) wins the background colour over
   every class. Properties the class sets that the element does not (e.g. line
   colour) still apply.
2. **Classes, in the order written on the element.** First class wins a
   conflict; later classes fill in the rest. Stylesheet declaration order does
   not matter.
3. **The global style's widget rules** (plus any legacy `skinparam` text) and
   PlantUML defaults.

Inside one class, a repeated property uses its last value. A `<style>` block
written inside the document sits below the injected sheet and therefore wins
against a same-name selector — that is the escape hatch for one-off overrides.

## Errors and warnings

| Situation | Result |
|---|---|
| Bad name, duplicate name, empty declarations, bad property/value, unknown scope | `422` with `{"detail": {"error": "…", "field": "classes[0].name", "rule": "invalid-name"}}`; nothing is stored or rendered. |
| Property outside the curated list | Saved and rendered; `warnings` contains `unknown style property 'Banana' in class 'warn'`. |
| Element references an undefined class | Rendered; `warnings` contains `unresolved style class 'worn' (no definition in the active style)`. |
| Class defined but unused | Emitted normally, no warning. |
| Class renamed or deleted | Existing documents keep their old token and start warning as unresolved; nothing is rewritten behind your back. |

## Migrating an existing style safely

1. Leave the style's `source` text as it is. When no class is defined, the
   composed text is **byte-identical** to the old text — no new markers, no
   `hide` lines, same injection point, same exports. Existing styles and
   documents keep rendering exactly as before. This is pinned by tests in
   `backend/tests/test_style_classes_e2e.py` (`test_legacy_render_bytes_are_unchanged`,
   and a real-render SVG byte comparison).
2. Optionally move one rule at a time from the theme's widget rules into a class:
   define `.pp-<name>`, add the token to the elements that should keep that look,
   and remove the now-redundant rule. If a property should still
   apply to everything, leave it in the generated style block.
3. Classes are additive across styles and sharing: `GET /api/styles`,
   `GET /api/styles/{id}` and the shared-style endpoints all return `classes`
   and `resolved_source`, so sharing a style carries its classes.

Back-compat guarantees, in one place:

- A style with `classes: []` (every existing row) composes to `source`
  unchanged; `classes IS NULL` reads as `[]`.
- Elements without tokens generate identical PlantUML text; no `hide` line is
  added when no class exists, so semantic stereotypes stay visible.
- `POST /api/export/*` is unchanged — it still takes already-composed text.
- `POST /api/render/svg` without `classes` behaves as before; the new
  `classes` field is additive and validated before PlantUML runs.
- Older clients that ignore `classes` / `resolved_source` keep working.

## Known limitations

- Style classes are edited on the style record, not per document: **Apply to
  file** writes the composed block into the document, but there is no class
  registry or editor bound to an individual `.puml` file. To change a class,
  edit (or re-create) the style and apply it again.
- Saved styles are create-only in the UI: **Fork to edit** starts a new style
  from a built-in, and a saved style can be exported, shared, applied, or
  deleted, but not re-opened in the Classes editor. Use the API (`PATCH
  /api/styles/{id}` with `classes`) to edit an existing style's classes.
- Gantt tasks, C4 macros (`person`/`system`/`container`), activity
  decision/merge/note nodes and start/stop states have no stereotype slot, so the
  properties panel offers no chips for them; mindmap nodes have no properties
  panel at all, so add tokens in the text editor there.
- No `:hover`, `@media` or per-element CSS: a render is a static SVG. `scopes`
  models diagram sections only.
- Applying a class by hand means writing the `hide <<pp-…>> stereotype` line
  too if you author the `<style>` block yourself; the structured `classes`
  route (API or Classes tab) emits it for you.
