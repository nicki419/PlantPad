# Migrating a style from skinparams to CSS

PlantPad used to write a style as a run of `skinparam` lines. It now writes a PlantUML
`<style>` block — the CSS-like style sheet — plus a short list of `skinparam` lines for
the settings CSS cannot express. This note is the migration reference: what each old line
became, what stayed, and what silently stopped doing anything.

- New to the style studio? Read [`style-studio-guide.md`](./style-studio-guide.md) first.
- The reasoning, probes and per-key evidence are in
  [`skinparam-to-css-mapping.md`](./skinparam-to-css-mapping.md).

Pinned PlantUML: **1.2026.3**. Every mapping below was render-verified against that jar;
the same style definitions produce the same diagrams before and after.

## 1. What changed, in one example

**Before** — the studio emitted one line per setting:

```text
skinparam shadowing false
skinparam backgroundColor #FFFFFF
skinparam classBackgroundColor #FFFFF0
skinparam classBorderColor #94A3B8
skinparam classHeaderBackgroundColor #E8E8FF
skinparam arrowColor #374151
skinparam noteBackgroundColor #FFFFE0
```

**After** — the same look is a style sheet, with the non-CSS settings kept ahead of it:

```text
' PlantPad generated style: START
skinparam defaultFontName "Arial"
skinparam defaultFontSize 13
<style>
root { Shadowing 0 }
document { BackGroundColor #FFFFFF }
element { class { BackGroundColor #FFFFF0 } }
element { class { LineColor #94A3B8 } }
element { class { header { BackGroundColor #E8E8FF } } }
arrow { LineColor #374151 }
note { BackGroundColor #FFFFE0 }
</style>
' PlantPad generated style: END
```

The visible result is identical. What changed is who owns the styling text and how a
user overrides it.

## 2. Three outcomes for every key

| Status | Keys | What it means for you |
|---|---|---|
| **Ported** | 73 skinparam keys (+2 preset-only) | The key is no longer emitted. Use the listed `<style>` rule instead. Hand-written skinparams still render, but new text should be CSS. |
| **Kept** | 11 keys | Still emitted, still supported. CSS cannot reproduce them; leave them as skinparams. |
| **No effect** | 11 keys | The skinparam was already inert in PlantUML 1.2026.3. PlantPad no longer emits it. Deleting it changes nothing. |

"Still renders" is a hard guarantee: `renderer.py` and `export.py` accept any prelude
text, and legacy skinparam styles are byte-for-byte unchanged. The migration is about what
PlantPad *writes*, not about rejecting what you already have.

## 3. Ported keys — the complete replacement table

Use the value from your old line wherever the table says `<value>`, `<color>` or
`<number>`. Selectors are nested blocks; dotted paths such as `element.class` are
silently ignored.

### 3.1 Global (page, title, arrows, layout)

| Old skinparam | Replacement |
|---|---|
| `shadowing` | `root { Shadowing <0\|3> }` — `false` → `0`, `true` → `3` |
| `backgroundColor` | `document { BackGroundColor <color> }` |
| `ArrowColor` | `arrow { LineColor <color> }` |
| `ArrowFontColor` | `arrow { FontColor <color> }` |
| `ArrowFontSize` | `arrow { FontSize <number> }` |
| `TitleFontColor` | `document { title { FontColor <color> } }` |
| `TitleFontSize` | `document { title { FontSize <number> } }` |

### 3.2 Sequence

| Old skinparam | Replacement |
|---|---|
| `SequenceParticipantBackgroundColor` | `participant { BackGroundColor <color> }` |
| `SequenceParticipantBorderColor` | `participant { LineColor <color> }` |
| `SequenceParticipantFontColor` | `participant { FontColor <color> }` |
| `SequenceActorBackgroundColor` | `actor { BackGroundColor <color> }` |
| `SequenceActorBorderColor` | `actor { LineColor <color> }` |
| `SequenceActorFontColor` | `actor { FontColor <color> }` |
| `SequenceArrowColor` | `arrow { LineColor <color> }` |
| `SequenceArrowFontColor` | `arrow { FontColor <color> }` |
| `SequenceArrowFontSize` | `arrow { FontSize <number> }` |
| `SequenceLifeLineBorderColor` | `lifeline { LineColor <color> }` |
| `SequenceLifeLineBackgroundColor` | `activationBox { BackGroundColor <color> }` |
| `SequenceGroupBackgroundColor` | `groupHeader { BackGroundColor <color> }` |
| `SequenceGroupBorderColor` | `group { LineColor <color> }` **and** `groupHeader { LineColor <color> }` |
| `SequenceGroupHeaderFontColor` | `groupHeader { FontColor <color> }` |
| `SequenceDividerBackgroundColor` | `separator { BackGroundColor <color> }` |
| `SequenceDividerBorderColor` | `separator { LineColor <color> }` |
| `SequenceBoxBackgroundColor` | `box { BackGroundColor <color> }` |
| `SequenceBoxBorderColor` | `box { LineColor <color> }` |

Two rows deserve a note:

- **`SequenceLifeLineBackgroundColor` → `activationBox`**, not `activation`. The
  `activation { … }` spelling is accepted and has no effect.
- **`SequenceGroupBorderColor` needs both rules.** `group` paints the frame, `groupHeader`
  the header bar; either alone leaves part of the box unstyled.

### 3.3 Class

| Old skinparam | Replacement |
|---|---|
| `ClassBackgroundColor` | `element { class { BackGroundColor <color> } }` |
| `ClassBorderColor` | `element { class { LineColor <color> } }` |
| `ClassFontColor` | `element { class { header { FontColor <color> } } }` |
| `ClassHeaderBackgroundColor` | `element { class { header { BackGroundColor <color> } } }` |
| `ClassAttributeFontSize` | `element { class { FontSize <number> } }` |
| `ClassAttributeFontColor` | `element { class { FontColor <color> } }` |
| `InterfaceBackgroundColor` | `interface { BackGroundColor <color> }` |
| `InterfaceBorderColor` | `interface { LineColor <color> }` |
| `ClassArrowColor` | `arrow { LineColor <color> }` |
| `ClassArrowFontColor` | `arrow { FontColor <color> }` |
| `StereotypeABackgroundColor` | `spotAbstractClass { BackGroundColor <color> }` |
| `StereotypeCBackgroundColor` | `spotClass { BackGroundColor <color> }` |
| `StereotypeEBackgroundColor` | `spotEnum { BackGroundColor <color> }` |
| `StereotypeIBackgroundColor` | `spotInterface { BackGroundColor <color> }` |
| `PackageBackgroundColor` | `group { BackGroundColor <color> }` |
| `PackageBorderColor` | `group { LineColor <color> }` |

`Interface*` is the component-diagram interface glyph. A class-diagram `interface` is a
class with the `I` spot, so it is styled by `spotInterface` and the `element { class }`
rules. `Package*` maps to `group`, not `package`: `group` also colours sequence `box`
frames, which is what the skinparam did.

### 3.4 Activity

| Old skinparam | Replacement |
|---|---|
| `ActivityBackgroundColor` | `activity { BackGroundColor <color> }` |
| `ActivityBorderColor` | `activity { LineColor <color> }` |
| `ActivityFontColor` | `activity { FontColor <color> }` |
| `ActivityDiamondBackgroundColor` | `diamond { BackGroundColor <color> }` |
| `ActivityDiamondBorderColor` | `diamond { LineColor <color> }` |
| `ActivityDiamondFontColor` | `diamond { FontColor <color> }` |
| `ActivityStartColor` | `circle { start { BackGroundColor <color> } }` |
| `ActivityEndColor` | `circle { end { LineColor <color> } }` |
| `ActivityBarColor` | `activityBar { BackGroundColor <color> }` |
| `ActivityArrowColor` | `arrow { LineColor <color> }` |
| `ActivityArrowFontColor` | `arrow { FontColor <color> }` |

### 3.5 Component

| Old skinparam | Replacement |
|---|---|
| `ComponentBackgroundColor` | `component { BackGroundColor <color> }` |
| `ComponentBorderColor` | `component { LineColor <color> }` |
| `ComponentFontColor` | `component { FontColor <color> }` |
| `DatabaseBackgroundColor` | `database { BackGroundColor <color> }` |
| `DatabaseBorderColor` | `database { LineColor <color> }` |
| `CloudBackgroundColor` | `cloud { BackGroundColor <color> }` |
| `CloudBorderColor` | `cloud { LineColor <color> }` |
| `NodeBackgroundColor` | `node { BackGroundColor <color> }` |
| `NodeBorderColor` | `node { LineColor <color> }` |
| `queueBackgroundColor` *(preset-only)* | `queue { BackGroundColor <color> }` |
| `queueBorderColor` *(preset-only)* | `queue { LineColor <color> }` |

The two `queue*` keys are not exposed in the studio; only the Homelab Infra preset set
them. They are ported in that preset.

### 3.6 State

| Old skinparam | Replacement |
|---|---|
| `StateBackgroundColor` | `state { BackGroundColor <color> }` |
| `StateBorderColor` | `state { LineColor <color> }` |
| `StateFontColor` | `state { FontColor <color> }` |
| `StateArrowColor` | `arrow { LineColor <color> }` |

`StateStartColor` / `StateEndColor` have no replacement — see §5.

### 3.7 Use case

| Old skinparam | Replacement |
|---|---|
| `UsecaseBackgroundColor` | `usecase { BackGroundColor <color> }` |
| `UsecaseBorderColor` | `usecase { LineColor <color> }` |
| `UsecaseFontColor` | `usecase { FontColor <color> }` |
| `UsecaseArrowColor` | `arrow { LineColor <color> }` |

`UsecaseActorBackgroundColor` / `UsecaseActorBorderColor` have no replacement — see §5.
Use the `actor { … }` rules that the Sequence keys already emit.

### 3.8 Notes

| Old skinparam | Replacement |
|---|---|
| `NoteBackgroundColor` | `note { BackGroundColor <color> }` |
| `NoteBorderColor` | `note { LineColor <color> }` |
| `NoteFontColor` | `note { FontColor <color> }` |
| `NoteFontSize` | `note { FontSize <number> }` |

### 3.9 Order-sensitive keys

Several keys write the same widget property. That is not a conflict: the last declaration
wins, and the generator preserves the old skinparam order. If you write these by hand, keep
them in this order:

| Widget property | Keys, in emission order |
|---|---|
| `arrow { LineColor }` | `ArrowColor` → `SequenceArrowColor` → `ClassArrowColor` → `ActivityArrowColor` → `StateArrowColor` → `UsecaseArrowColor` |
| `arrow { FontColor }` | `ArrowFontColor` → `SequenceArrowFontColor` → `ClassArrowFontColor` → `ActivityArrowFontColor` |
| `arrow { FontSize }` | `ArrowFontSize` → `SequenceArrowFontSize` |
| `group { LineColor }` | `SequenceGroupBorderColor` → `PackageBorderColor` |
| `element { class { FontColor } }` | `ClassFontColor` (header path) → `ClassAttributeFontColor` |
| Default font colour | kept `defaultFontColor` first, then the widget `FontColor` rules |

Do not sort alphabetically. The ordering *is* the precedence.

## 4. Value translation

| Old value | New value |
|---|---|
| `shadowing true` / `false` | `Shadowing 3` / `Shadowing 0` |
| `#RRGGBB` colour | unchanged |
| Number (`12`, `1.5`) | unchanged |
| `defaultFontName` value | unchanged; the key stays a skinparam (see §6). A `FontName` inside a rule is CSS. |
| `roundcorner 6` / `RoundCorner 6` | unchanged, kept as a skinparam |
| `linetype ortho` | unchanged, kept as a skinparam |

Font names stay double-quoted. Inside `<style>` a multi-word family is also quoted:
`element { class { FontName "IBM Plex Sans" } }`.

## 5. Keys with no effect in PlantUML

These eleven keys are inert in PlantUML 1.2026.3: no conversion exists, or no selector
names the construct. PlantPad no longer emits them. **Removing them from a legacy style
changes nothing**, which is why the migration could keep output byte-identical.

| Old skinparam | Studio control | Why it does nothing | CSS that would work (not emitted) |
|---|---|---|---|
| `DefaultBorderColor` | Global → Default border color | Absent from PlantUML's conversion table; the skinparam is a no-op | `element { LineColor <color> }` — would recolour **every** border in every diagram |
| `AbstractClassBackgroundColor` | Class → Abstract background | No selector distinguishes abstract classes; the skinparam renders nothing | none exists |
| `AbstractClassBorderColor` | Class → Abstract border | Same | none exists |
| `EnumBackgroundColor` | Class → Enum background | No enum selector; the skinparam renders nothing | none exists |
| `EnumBorderColor` | Class → Enum border | Same | none exists |
| `ComponentInterfaceBackgroundColor` | Component → Interface background | PlantUML maps `interfaceBackgroundColor`, not the `Component*` spelling | `interface { BackGroundColor <color> }` — duplicates `InterfaceBackgroundColor`, already ported |
| `ComponentInterfaceBorderColor` | Component → Interface border | Same | `interface { LineColor <color> }` — duplicates `InterfaceBorderColor` |
| `StateStartColor` | State → Start color | PlantUML maps `activityStartColor` only | `circle { start { BackGroundColor <color> } }` — would turn state start circles green |
| `StateEndColor` | State → End color | Same | `circle { end { LineColor <color> } }` — would turn state end circles red |
| `UsecaseActorBackgroundColor` | Use Case → Actor background | PlantUML maps `actorBackgroundColor`; the `Usecase*` spelling is unknown | `actor { BackGroundColor <color> }` — already emitted by `SequenceActorBackgroundColor` |
| `UsecaseActorBorderColor` | Use Case → Actor border | Same | `actor { LineColor <color> }` — already emitted by `SequenceActorBorderColor` |

The working CSS targets are deliberately **not** emitted: adopting them would visibly
change every existing theme (for `DefaultBorderColor`, all thirteen presets that set it).
They are follow-ups, not part of a behaviour-preserving migration.

The stored `StyleProperties` fields and preset values stay. Saved styles and API payloads
keep parsing, and the controls keep their current value; they simply produce no output.

## 6. Keys that stay skinparams

Eleven keys are emitted before `<style>` in the generated block. They are not deprecated:
they are the supported way to set these things.

| Key | Why CSS cannot replace it | Emitted as |
|---|---|---|
| `defaultFontName` | No selector reaches the class stereotype label (`«entity»`) | `skinparam defaultFontName "Arial"` |
| `defaultFontSize` | Same label | `skinparam defaultFontSize 13` |
| `defaultFontColor` | Same label | `skinparam defaultFontColor #1F2937` |
| `ArrowThickness` | `LineThickness` affects solid arrows only; dashed/dotted stay 1 px | `skinparam ArrowThickness 1` |
| `roundCorner` | Rounds boxes; notes stay square under every CSS spelling | `skinparam roundCorner 8` |
| `padding` | No style property has any effect; PlantUML also warns about the skinparam, so the renderer strips it | `skinparam padding 4` |
| `Nodesep` | Graphviz node spacing, not a style | `skinparam Nodesep 40` |
| `Ranksep` | Graphviz rank spacing, not a style | `skinparam Ranksep 40` |
| `linetype` | Edge-routing algorithm, not a style | `skinparam linetype ortho` |
| `PackageStyle` | Package glyph choice (rectangle/folder/frame/cloud/node) | `skinparam PackageStyle rectangle` |
| `ClassStereotypeFontColor` | Pins the class stereotype label to automatic black instead of inheriting `defaultFontColor` | `skinparam ClassStereotypeFontColor automatic` (no control) |

Two of them, `linetype` and `PackageStyle`, are emitted only when the style sets them; the
studio default leaves both empty. The other nine are always present.

Two placement rules matter:

1. **Kept lines go first, before `<style>`.** A skinparam and a rule that write the same
   property resolve by document position. Emitting `defaultFontSize` after `</style>`
   makes it override the later class-font-size rule: the studio default rendered 13 px
   body text instead of 12 and grew 18 px wider.
2. **Do not move them into `<style>`.** `defaultFont*` would lose the stereotype label,
   `ArrowThickness` would lose dashed arrows, `roundCorner` would square off notes, and
   `padding` has no CSS equivalent at all.

## 7. Converting a style, step by step

1. **Find the old block.** A generated style starts with `' PlantPad generated style:
   START`; a per-file preset with `' PlantPad Style: START`; a hand-written style may have
   no marker at all.
2. **Split the lines.** Every `skinparam <Key> <value>` is one of:
   - in §3 → write the listed rule with the same value;
   - in §6 → leave it exactly as it is, and put it before the `<style>` line;
   - in §5 → delete it (no visual change).
3. **Add the `<style>` wrapper.** One block per style; keep the rules in the original line
   order.
4. **Check the stereotype label and the dashed arrows.** They are the two places where a
   naive conversion loses styling; both are covered by §6.
5. **Render before and after** and compare the SVG. This migration was verified that way:
   the studio default, all 16 presets and a distinct-value probe theme rendered identically
   on the pinned jar across seven diagram families, after normalising non-visual noise
   (comments, source-line attributes, random filter ids).
6. **Keep the markers** if the text is managed by the app: the studio replaces text
   between `' PlantPad generated style: START/END` for styles and `' PlantPad Style:
   START/END` for per-file presets. Class sheets use `' PlantPad classes: START/END` and
   must keep their own markers.

A style saved with classes has two blocks, in this order:

```text
@startuml
' PlantPad classes: START        ← .pp-* class rules
' PlantPad classes: END
' PlantPad generated style: START ← widget rules + kept skinparams
' PlantPad generated style: END
… file body (preset block, user rules) …
@enduml
```

## 8. Mixed mode: legacy skinparams next to CSS

The renderer accepts both spellings indefinitely.

- **A legacy skinparam still works.** Existing saved styles, pasted styles and hand-edited
  files are injected verbatim and render as before.
- **A skinparam and a rule compete by position, per property.** If the skinparam is later
  in the document, it wins; if the rule is later, the rule wins. There is no specificity
  and no "CSS beats skinparam" rule.
- **The generated block is skinparams first, rules second**, reproducing the old order so
  a later widget rule overrides a default set by a skinparam (for example
  `defaultFontSize` vs `element { class { FontSize } }`).
- **Presets and user text follow the injected block**, so they override the global theme,
  exactly as a second skinparam block did.
- **`.pp-*` classes always win** over widget rules and skinparams, regardless of order.

A safe mixed document:

```plantuml
@startuml
skinparam roundCorner 6
<style>
element { class { BackGroundColor #FFFFF0 } }
arrow { LineColor #374151 }
</style>
class Payment
@enduml
```

`roundCorner` is a kept key, the rules are ported keys, and both apply.

## 9. Compatibility guarantees

- **Old styles render unchanged.** `styles.source` is opaque text; nothing rewrites it.
  `compose_global_style()` prepends class rules and otherwise returns the text as-is.
- **The API is unchanged.** `source`, `global_style`, `classes` and `resolved_source` keep
  their shapes; `source` now normally holds a `<style>` block.
- **The storage schema is unchanged.** No migration, no new column.
- **Per-file presets keep their marker semantics.** `applyStylePreset()` replaces text
  between `' PlantPad Style: START/END`; only the content of the block changed.
- **The class system is unchanged.** `.pp-*` rules, markers and precedence are untouched.
- **`padding` is still stripped at render time** (`backend/app/renderer.py`) to suppress
  PlantUML's deprecation banner. Export does not run that sanitiser — a pre-existing
  render/export parity gap, unchanged by this migration.
- **Font rewriting understands both forms.** `backend/app/fonts.py` rewrites unresolved
  families in `skinparam *FontName` lines and in `FontName` declarations inside `<style>`.

## 10. Other surfaces that moved to CSS

These are not skinparams in a style block, but they emitted skinparams before and are part
of the same migration:

| Surface | Before | After |
|---|---|---|
| 16 built-in presets (`styleBlocks.ts`) | 14–66 `skinparam` lines | `<style>` rules plus the kept keys each preset sets |
| Cloud-deployment template (`templates.ts`) | `skinparam rectangle { BackgroundColor … }` | `rectangle { BackGroundColor … }` and `rectangle { LineColor … }` |
| Editor snippet (`plantumlSnippets.ts`) | `skinparam classFontName Arial` | a `<style>` skeleton with `element { class { FontName "Arial" } }` |
| Editor completions (`plantumlCompletions.ts`) | 59 skinparam key suggestions | widget names and property names |
| Formatter (`plantumlFormatter.ts`) | sorted and deduped every skinparam | treats `<style> … </style>` as opaque; legacy skinparam sorting remains for old text |

Legacy text still formats: the skinparam handling was kept for text a user wrote by hand.

## 11. FAQ

**Do I have to convert my saved styles?**
No. They render exactly as before. Convert only if you want to edit them with the current
visual controls, which regenerate CSS.

**Will PlantUML stop accepting skinparams?**
PlantUML already warns that many skinparams are deprecated in favour of CSS, but it still
renders them for now. PlantPad accepts both and emits CSS.

**Why did my "Default border color" stop doing anything?**
It never did anything: PlantUML ignores `DefaultBorderColor`. See §5 for the other
controls in the same position.

**Why is there still a `skinparam` line in my new style?**
It is one of the eleven kept keys (§6). CSS cannot express it, so it is supported and
current, not leftover.

**Why does my rule do nothing?**
Almost always a dotted selector (`element.class`), a diagram-section wrapper, or a widget
name PlantUML does not know — all fail silently. Check the selector against §3 or the
widget table in [`style-studio-guide.md`](./style-studio-guide.md#5-widget-reference).

**Can two rules for the same property coexist?**
Yes. The last one wins. That is why the generated block contains `arrow { LineColor … }`
several times, once per old arrow colour key.

**What happens if I delete the kept skinparams?**
The stereotype label loses its font settings, dashed arrows lose the thickness, notes
lose their rounded corners, and padding is stripped anyway. Leave them in place.
