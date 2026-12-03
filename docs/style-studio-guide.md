# Styling diagrams: the style studio guide

PlantPad styles diagrams with **PlantUML style sheets** — the `<style> … </style>` blocks
PlantUML calls CSS. A style is one small block of prelude text: a `<style>` sheet of
widget rules plus a handful of `skinparam` lines for the few settings CSS cannot express.
The Style Studio writes that block for you, you can edit it as text, and it is stored and
rendered unchanged.

This guide is for anyone who wants to change how diagrams look — from one colour on one
diagram type to a complete theme. It assumes no CSS knowledge beyond "selector and
property". PlantUML's style language is CSS-*like*, not real CSS: selectors are widget
names, and properties are PlantUML's own (`BackGroundColor`, `LineColor`, `FontColor`, …).

- Coming from the old skinparam-only studio? Read
  [`skinparam-migration.md`](./skinparam-migration.md) for the key-by-key replacement
  table.
- Styling individual elements with named classes (`<<pp-warn>>`)? That is a separate layer
  on top of this one: [`style-classes-guide.md`](./style-classes-guide.md).
- The design and every verified PlantUML behaviour behind these rules live in
  [`skinparam-to-css-mapping.md`](./skinparam-to-css-mapping.md).

## 1. The five-minute tour

1. Open **Style Studio** and choose **+ Create**.
2. Pick a section in **Visual** — *Global, Sequence, Class, Activity, Component, State,
   Use Case, Notes* — and change colours, fonts and spacing. The preview re-renders as
   you type (Auto-render is on by default; untick it to render on demand).
3. Switch to **Code** to see exactly what will be saved. It is the block described in §3;
   you can edit it by hand there.
4. **Save style**, then open **Library** and either **Set global** (every diagram in the
   project) or **Apply to file** (writes the block into the open document, so the theme
   travels with the file).
5. To change a built-in theme later, **Fork to edit** it from the library — it becomes a
   new editable copy. A style shared with you can be **Copy to library**'d. A saved style
   is not reopened in the editor; save the fork under a new name.

**Visual** and **Code** are two views of the same text: the visual controls regenerate the
block, and Code lets you write rules the controls do not cover. **Classes** is independent
of both — it edits reusable per-element classes that are sent alongside the style text.

The 16 built-in themes (Minimal Light, Blueprint, Corporate, Dark Technical, Graphite, …)
are ordinary style blocks in the same format. Applying one copies its block into the file
between its own markers; it is not a special code path.

## 2. Where a style is applied

| Route | What happens | Scope |
|---|---|---|
| **Set global** | The style text is stored in settings and sent with every render/export request as `global_style`. The server inserts it on the line after `@startuml`. | Every diagram in the project, unless the file overrides it. |
| **Apply to file** | The style block is written into the document itself, between `' PlantPad Style: START` and `' PlantPad Style: END`. | That file only, and it travels with the file (download, share, git). |
| **API / shared style** | `POST /api/styles` stores the same text in `source`; `Set global` snapshots `resolved_source`. | Whatever the caller applies it to. |

If both a global style and a per-file preset are present, the **file wins** — the preset
sits lower in the document, and in PlantUML's style language the later declaration wins
(§7).

## 3. What the studio writes

A generated style has this shape (abbreviated; the real studio default has 74 rules):

```text
' PlantPad generated style: START
skinparam defaultFontName "Arial"
skinparam defaultFontSize 13
skinparam roundCorner 8
<style>
root { Shadowing 0 }
document { BackGroundColor #FFFFFF }
element { class { BackGroundColor #FFFFF0 } }
element { class { LineColor #94A3B8 } }
arrow { LineColor #374151 }
note { BackGroundColor #FFFFE0 }
</style>
' PlantPad generated style: END
```

Four things to know:

1. **The markers are comments.** `' PlantPad generated style: START/END` delimit the
   generated block; presets use `' PlantPad Style: START/END`; the class sheet uses
   `' PlantPad classes: START/END`. They are inert and greppable, and the editor uses them
   to replace a block instead of duplicating it.
2. **The `skinparam` lines come first, before `<style>`.** These are the settings CSS
   cannot reproduce (§8). Their position matters: a CSS rule and a skinparam that write
   the same property resolve by document order, and the ported rules must stay later.
3. **One `<style>` block per style.** PlantUML would merge several, but one block keeps
   the output readable and the precedence obvious.
4. **Rule order is the style's order.** The generator emits rules in the same order as the
   old skinparam lines; a key that paints two widgets (the sequence group border) emits two
   rules. Duplicate selectors are intentional: the last one wins, exactly like the last
   `skinparam …ArrowColor` line used to.

## 4. Writing a rule

### 4.1 Selectors are widgets, written as nested blocks

```text
<selector> { <Property> <value> }
```

```text
element { class { BackGroundColor #FFFFF0 } }
document { title { FontColor #0F172A } }
circle { start { BackGroundColor #22C55E } }
```

- **Nest path segments; never use dots.** `element.class { … }`, `document.title { … }` and
  `circle.start { … }` are accepted by the parser and then silently ignored. This is the
  most common reason a rule "does nothing".
- **Do not wrap a rule in a diagram section.** Skinparams were global; widget rules must be
  global too. `sequenceDiagram { participant { … } }` narrows the rule and breaks shared
  widgets (`actor` in use-case diagrams, `group` in sequence `box` frames, `circle start/end`
  in state diagrams).
- **An unknown widget name is silently ignored.** Misspell `activationBox` as `activation`
  and the rule is simply not applied. Use the table in §5.
- **One declaration per line is fine.** Several properties in one rule are allowed, but the
  studio emits one per rule so the text stays diffable.
- **No `@media`, no pseudo-classes, no `:hover`.** A render is a static SVG, and `@media`
  makes PlantUML fail outright.

Names and properties are case-insensitive in practice; the studio emits PlantUML's
spelling (`BackGroundColor` with a capital **G**).

### 4.2 Properties

| Property | Sets | Value |
|---|---|---|
| `BackGroundColor` | Fill colour | `#RRGGBB`, `transparent`, a colour name |
| `LineColor` | Border / arrow / line colour | `#RRGGBB` |
| `FontColor` | Text colour | `#RRGGBB` |
| `FontName` | Font family | `"IBM Plex Sans"` (quoted) |
| `FontSize` | Text size | `12` |
| `LineThickness` | Line width | `1.5` |
| `RoundCorner` | Corner radius | `8` |
| `Shadowing` | Drop shadow | `0` (off) … `3` (deep) |

PlantUML accepts many more properties than the studio writes; the table above is the
vocabulary the generated block uses. Settings that have no effect are listed in §9.

### 4.3 Values

- Colours: `#RRGGBB` (unquoted), `#RGB`, or a name such as `red`.
- Numbers: bare (`12`, `1.5`).
- Font families: double-quoted; quote the whole family name (`"Times New Roman"`).
- `Shadowing` takes a number. The visual "Shadows" toggle writes `3` for on and `0` for
  off — PlantUML's own conversion from the old boolean skinparam.

### 4.4 A first complete example

```plantuml
@startuml
' PlantPad generated style: START
skinparam defaultFontName "Arial"
skinparam defaultFontSize 13
<style>
root { Shadowing 0 }
document { BackGroundColor #FFFFFF }
element { class { BackGroundColor #FFFFF0 } }
element { class { header { BackGroundColor #E8E8FF } } }
element { class { LineColor #94A3B8 } }
arrow { LineColor #374151 }
note { BackGroundColor #FFFFE0 }
note { LineColor #CA8A04 }
</style>
' PlantPad generated style: END

class Payment
class Logger
note right of Payment : retries three times
@enduml
```

Both classes get the cream body and lavender header, arrows are dark grey, the note is
pale yellow. Nothing here depends on the diagram being a class diagram — the same block
styles the same widgets in every diagram type that uses them.

## 5. Widget reference

These are the selectors the studio emits and the ones you can safely use. "Styles" says
what the widget paints.

| Selector | Styles | Example |
|---|---|---|
| `root` | Properties inherited by everything (shadowing, default font) | `root { Shadowing 0 }` |
| `document` | Page background, default text | `document { BackGroundColor #FFFFFF }` |
| `document { title }` | Diagram title text | `document { title { FontSize 18 } }` |
| `element` | Base for class-like elements | `element { FontColor #1F2937 }` |
| `element { class }` | Class body (attributes) | `element { class { BackGroundColor #FFFFF0 } }` |
| `element { class { header } }` | Class name bar | `element { class { header { BackGroundColor #E8E8FF } } }` |
| `interface` | Component-diagram interface (lollipop) | `interface { LineColor #10B981 }` |
| `spotClass` | The "C" glyph on a class | `spotClass { BackGroundColor #FFFFE0 }` |
| `spotAbstractClass` | The "A" glyph on an abstract class | `spotAbstractClass { BackGroundColor #FFE0B2 }` |
| `spotEnum` | The "E" glyph on an enum | `spotEnum { BackGroundColor #FFE4E1 }` |
| `spotInterface` | The "I" glyph on a class-diagram interface | `spotInterface { BackGroundColor #E0F7FA }` |
| `group` | Packages, frames and sequence boxes | `group { BackGroundColor #FAFAFA }` |
| `participant` | Sequence participants | `participant { BackGroundColor #E8F4FF }` |
| `actor` | Actors (sequence **and** use case) | `actor { BackGroundColor #FFF3E0 }` |
| `lifeline` | Sequence lifelines | `lifeline { LineColor #9CA3AF }` |
| `activationBox` | Activation bars | `activationBox { BackGroundColor #F3F4F6 }` |
| `groupHeader` | Sequence group header bar | `groupHeader { BackGroundColor #F3F4F6 }` |
| `separator` | Sequence dividers | `separator { BackGroundColor #E5E7EB }` |
| `box` | Sequence participant boxes | `box { BackGroundColor #FFFFFF }` |
| `activity` | Activity action nodes | `activity { BackGroundColor #E8F4FF }` |
| `diamond` | Decision diamonds | `diamond { BackGroundColor #FFF3E0 }` |
| `activityBar` | Fork / join bars | `activityBar { BackGroundColor #374151 }` |
| `circle { start }` | Start circles | `circle { start { BackGroundColor #22C55E } }` |
| `circle { end }` | End circles | `circle { end { LineColor #EF4444 } }` |
| `component` | Components | `component { BackGroundColor #FFFFFF }` |
| `database` | Databases | `database { BackGroundColor #FEF3C7 }` |
| `cloud` | Clouds | `cloud { BackGroundColor #F3F4F6 }` |
| `node` | Nodes | `node { BackGroundColor #E0E7FF }` |
| `queue` | Queues (presets only) | `queue { BackGroundColor #064E3B }` |
| `state` | States | `state { BackGroundColor #F0F9FF }` |
| `usecase` | Use-case ellipses | `usecase { BackGroundColor #E8F4FF }` |
| `note` | Notes, in every diagram type | `note { BackGroundColor #FFFFE0 }` |
| `arrow` | All arrows and links | `arrow { LineColor #374151 }` |

`arrow` is document-wide: one rule colours class, sequence, activity, state and use-case
arrows. That is why the generated block contains it several times with different values —
the last occurrence wins.

The class **stereotype label** (`«entity»`) is the one text that no selector here reaches.
It is controlled by the kept `defaultFont*` lines (§8).

## 6. Recipes

Each recipe is a complete `<style>` body; put it between `<style>` and `</style>` in a
style, or paste it in the Code tab.

### 6.1 Class diagram

```text
element { class { BackGroundColor #FFFFF0 } }
element { class { LineColor #94A3B8 } }
element { class { header { BackGroundColor #E8E8FF } } }
element { class { FontSize 12 } }
element { class { FontColor #374151 } }
interface { BackGroundColor #F0FFF0 }
interface { LineColor #10B981 }
spotClass { BackGroundColor #FFFFE0 }
spotAbstractClass { BackGroundColor #FFE0B2 }
spotEnum { BackGroundColor #FFE4E1 }
spotInterface { BackGroundColor #E0F7FA }
group { BackGroundColor #FAFAFA }
group { LineColor #94A3B8 }
arrow { LineColor #374151 }
```

`element { class { FontColor … } }` sets both the class name and the body; emit it after
the header rules if you want the body colour to win on the name too. A more specific path
is not more specific in PlantUML — only *later* matters (§7).

### 6.2 Sequence diagram

```text
participant { BackGroundColor #E8F4FF }
participant { LineColor #5B9BD5 }
actor { BackGroundColor #FFF3E0 }
actor { LineColor #D97706 }
lifeline { LineColor #9CA3AF }
activationBox { BackGroundColor #F3F4F6 }
group { BackGroundColor #F3F4F6 }
group { LineColor #9CA3AF }
groupHeader { BackGroundColor #F3F4F6 }
groupHeader { LineColor #9CA3AF }
separator { BackGroundColor #E5E7EB }
separator { LineColor #9CA3AF }
box { BackGroundColor #FFFFFF }
box { LineColor #D1D5DB }
arrow { LineColor #374151 }
```

A sequence `alt`/`loop` frame needs **both** `group` (frame) and `groupHeader` (header
bar). `box` is the participant box drawn by `box "Name"` blocks.

### 6.3 Activity diagram

```text
activity { BackGroundColor #E8F4FF }
activity { LineColor #5B9BD5 }
diamond { BackGroundColor #FFF3E0 }
diamond { LineColor #D97706 }
activityBar { BackGroundColor #374151 }
circle { start { BackGroundColor #22C55E } }
circle { end { LineColor #EF4444 } }
arrow { LineColor #374151 }
```

`circle { start }` is shared with state diagrams: PlantUML has one start-circle widget.
An end circle written with `stop` renders as `circle.stop`, which the studio does not style.

### 6.4 Component diagram

```text
component { BackGroundColor #FFFFFF }
component { LineColor #5B9BD5 }
interface { BackGroundColor #F0FFF0 }
interface { LineColor #10B981 }
database { BackGroundColor #FEF3C7 }
database { LineColor #D97706 }
cloud { BackGroundColor #F3F4F6 }
cloud { LineColor #9CA3AF }
node { BackGroundColor #E0E7FF }
node { LineColor #6366F1 }
group { BackGroundColor #FAFAFA }
group { LineColor #94A3B8 }
```

### 6.5 State diagram

```text
state { BackGroundColor #F0F9FF }
state { LineColor #0EA5E9 }
state { FontColor #0F172A }
arrow { LineColor #374151 }
```

State start/end circles use the same `circle { start }` / `circle { end }` selectors as
activity diagrams. The studio does not emit them for state themes, because the old
`StateStartColor`/`StateEndColor` settings never reached the renderer; writing the rules
yourself will colour state start/end circles (§9).

### 6.6 Use case diagram

```text
usecase { BackGroundColor #E8F4FF }
usecase { LineColor #5B9BD5 }
usecase { FontColor #0F172A }
actor { BackGroundColor #FFF3E0 }
actor { LineColor #D97706 }
arrow { LineColor #374151 }
```

The `actor` rules are the same ones a sequence theme uses; there is no separate use-case
actor widget that PlantUML honours.

### 6.7 Notes, titles and page

```text
document { BackGroundColor #FFFFFF }
document { title { FontColor #0F172A } }
document { title { FontSize 18 } }
note { BackGroundColor #FFFFE0 }
note { LineColor #CA8A04 }
note { FontColor #374151 }
note { FontSize 11 }
```

Notes are styled by one `note` selector in class, sequence, activity, component and state
diagrams.

## 7. Precedence and overrides

PlantUML has **no cascade and no specificity**. Each widget property resolves to the last
declaration that matches, in document order. That single sentence explains every override
question:

| Situation | Winner |
|---|---|
| Two rules for the same selector in one `<style>` block | The later rule |
| Two `<style>` blocks | The later block |
| A widget rule and a class rule (`.pp-*`) | The **class**, regardless of order |
| Two classes on one element | The **first class listed on the element** |
| A widget rule and a `skinparam`, same property | Whichever is later in the document |
| A shallow path (`root`) and a deep path (`element { class { header } }`) | The later one — depth is not specificity |
| A diagram-section wrapper and a bare widget | Not a precedence question: the wrapper only limits where the rule applies |

The generated block is inserted directly after `@startuml`. The file body follows it, so:

```text
@startuml
  ' PlantPad classes: START          ← classes (win over everything)
  ' PlantPad generated style: START  ← global theme (skinparams first, then rules)
  ' PlantPad generated style: END
  ' PlantPad Style: START            ← per-file preset: later, so it wins
  ' PlantPad Style: END
  … the diagram …
@enduml
```

Practical consequences:

- **A preset applied to a file overrides the global theme** — same as two skinparam blocks
  before.
- **A rule you write in the document overrides the injected theme** — this is the escape
  hatch for a one-off diagram.
- **A class always overrides both**, so per-element styling keeps working.
- **Editing the Visual controls after hand-editing Code replaces your text.** The saved text
  is what renders, but a Visual change regenerates the whole block from the form values and
  discards manual edits to it.

To override one widget without touching the global style, write the rule in the document
body:

```plantuml
@startuml
<style>
element { class { BackGroundColor #FEF3C7 } }
</style>
class Payment
@enduml
```

## 8. What still uses skinparams

Eleven settings cannot be expressed in CSS today. When a style sets one, it is emitted as
a `skinparam` line at the top of the generated block; you do not need to add it yourself,
and you should not move it into `<style>`.

| `skinparam` | Studio control | Why it stays |
|---|---|---|
| `defaultFontName` | Font | CSS cannot set the class stereotype label's family |
| `defaultFontSize` | Default font size | CSS cannot size the class stereotype label |
| `defaultFontColor` | Default font color | CSS cannot colour the class stereotype label |
| `ArrowThickness` | Arrow thickness | CSS sets solid arrows only; dashed and dotted arrows stay 1 px |
| `roundCorner` | Round corner | `root { RoundCorner }` rounds boxes but leaves notes square |
| `padding` | Padding | No style property has any effect; PlantUML's deprecation banner is suppressed |
| `Nodesep` | Node separation | Graphviz layout, not a style |
| `Ranksep` | Rank separation | Graphviz layout, not a style |
| `linetype` | Line type | Selects the edge-routing algorithm, not a property |
| `PackageStyle` | Package style | Selects the package glyph (rectangle/folder/frame/cloud/node) |
| `ClassStereotypeFontColor` | — (fixed `automatic`) | Pins the class stereotype label to automatic black instead of inheriting the font colour |

These are **supported and current**, not legacy. Their skinparam spelling is the only way
to set them; the studio continues to write them.

Everything else the studio writes is CSS. Hand-written skinparams are still accepted
anywhere — the editor, the paste importer, saved styles and existing files are never
rewritten — but new styles should use the rules above.

## 9. Controls that currently have no effect

A few visual controls are stored for compatibility but produce no output, because the
corresponding PlantUML skinparam is inert in the pinned PlantUML version (1.2026.3). They
are kept so existing styles and presets still load and save without losing values.

| Control | Old key | What happens |
|---|---|---|
| Global → Default border color | `DefaultBorderColor` | Not emitted. PlantUML ignores the key; the working CSS equivalent (`element { LineColor }`) would recolour every border in every theme. |
| Class → Abstract background / border | `AbstractClassBackgroundColor`, `AbstractClassBorderColor` | Not emitted. PlantUML has no selector for abstract classes and the skinparams render nothing. |
| Class → Enum background / border | `EnumBackgroundColor`, `EnumBorderColor` | Not emitted. No enum selector exists and the skinparams render nothing. |
| Component → Interface background / border | `ComponentInterfaceBackgroundColor`, `ComponentInterfaceBorderColor` | Not emitted. PlantUML maps `interfaceBackgroundColor`, not the `Component*` spelling; use the Class → Interface controls instead. |
| State → Start / End color | `StateStartColor`, `StateEndColor` | Not emitted. PlantUML only maps `activityStartColor`; writing `circle { start }` yourself works but would colourize state start/end circles. |
| Use Case → Actor background / border | `UsecaseActorBackgroundColor`, `UsecaseActorBorderColor` | Not emitted. PlantUML maps `actorBackgroundColor`; the Sequence → Actor controls (same `actor` widget) are effective. |

The full rationale and the deferred CSS targets are in
[`skinparam-migration.md`](./skinparam-migration.md#5-keys-with-no-effect-in-plantuml).

## 10. Existing styles and legacy text

- **Nothing is rewritten.** A style saved before the migration keeps rendering exactly as
  it did; `skinparam` text is still accepted and still wins where it appears later than a
  rule.
- **New saves are CSS.** Creating a style from the studio, forking a preset, or resetting
  the Visual form emits the new block.
- **Mixed documents work.** A legacy skinparam and a CSS rule can coexist; the later one
  wins per property. The generated block deliberately keeps its skinparam lines first so
  the ported rules stay effective.
- **`padding` is stripped at render time.** The renderer removes `skinparam padding` to
  suppress PlantUML's deprecation banner; this was true before the migration and is
  unchanged.

To convert an old style, follow [`skinparam-migration.md`](./skinparam-migration.md). The
short version: look each `skinparam <Key> <value>` up in its table, emit the listed rule
with the same value, and leave the eleven kept keys alone.

## 11. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| A rule has no effect at all | Dotted selector (`element.class`, `document.title`, `circle.start`) | Nest blocks: `element { class { … } }`, `document { title { … } }`, `circle { start { … } }` |
| A rule has no effect in one diagram type | Rule wrapped in `sequenceDiagram { … }` or similar | Remove the wrapper; widget rules are global |
| Activation bars stay unstyled | Selector spelled `activation` | Use `activationBox` |
| Note corners are still square | `RoundCorner` written in `<style>` | Keep `skinparam roundCorner`; CSS does not round notes |
| Dashed arrow thickness did not change | `LineThickness` in `<style>` | Keep `skinparam ArrowThickness` |
| The `«entity»` label uses the wrong font | Tried `root { FontName … }` | Keep `skinparam defaultFontName` / `defaultFontSize` / `defaultFontColor` |
| An arrow colour is not the one you set | Several `arrow { LineColor … }` rules; the last wins | Put your rule later in the block or in the document |
| The global theme beats your preset | Preset is above the injected block in the document | Presets live in the body; check the markers and order (§7) |
| Padding has no effect | Renderer strips `skinparam padding` | Expected; padding is a layout-only legacy setting |
| A Visual control changes nothing | The key is inert (§9) | Use the effective control listed there |
| A `.pp-*` class is ignored | Class not defined in the active style | Define it in Classes, or apply the style that defines it |

## 12. Automation (API)

The API stores the same text; nothing about the payload changed.

```json
{
  "name": "Review palette",
  "description": "Cream classes, green start circles",
  "source": "' PlantPad generated style: START\nskinparam defaultFontName \"Arial\"\n<style>\nelement { class { BackGroundColor #FFFFF0 } }\ncircle { start { BackGroundColor #22C55E } }\n</style>\n' PlantPad generated style: END"
}
```

- `POST /api/styles` and `PATCH /api/styles/{id}` accept `source` (the block) and an
  optional `classes` list.
- `GET` responses include `resolved_source`: the class sheet composed with `source`.
- Render and export take the block as `global_style`; it is inserted after `@startuml`.
- Existing skinparam strings in `source` remain valid input.

## 13. Further reading

- [`skinparam-migration.md`](./skinparam-migration.md) — every old key, its CSS
  replacement, and the keys that remain skinparams.
- [`skinparam-to-css-mapping.md`](./skinparam-to-css-mapping.md) — the mapping spec with
  the render probes and the full studio-default block.
- [`style-classes-guide.md`](./style-classes-guide.md) — per-element classes.
- [`class-based-styles.md`](./class-based-styles.md) — the class system design and its
  precedence guarantees.
- [`visual-regression.md`](./visual-regression.md) — how the migration is proven
  pixel-identical against pre-migration render goldens, and how to regenerate them.
