# Skinparam → CSS mapping spec

Status: implemented · 2026-12-03 · PlantUML **1.2026.3** (pinned jar) ·
inputs: `docs/skinparam-inventory.md` (audit), `docs/class-based-styles.md` (existing class system)

> **Implemented.** This document is the design and verification record for the migration.
> §1–§2 and the "today" columns describe the pre-migration baseline on purpose; the
> current user-facing model is [`style-studio-guide.md`](./style-studio-guide.md) and the
> key-by-key conversion table is [`skinparam-migration.md`](./skinparam-migration.md).

This document is the authoritative mapping for the style-studio migration. It answers three
questions for every key the product emits today: **what CSS replaces it**, **where that CSS
lives**, and **what happens to the keys CSS cannot express**. It supersedes the "target" column of
the inventory wherever the two disagree; every disagreement is listed in §2 with the probe that
settled it.

Read this document top to bottom before touching code. §3 defines the target model, §5 the
override rules, §6 the per-key table, §8 the exception list, §10 the file-by-file change list.

## 1. Scope and vocabulary

| Term | Meaning here |
|---|---|
| **skinparam block** | A run of `skinparam <key> <value>` lines, today produced by the visual editor (`generateSkinparams`), by the 16 built-in presets, or pasted by a user. |
| **style sheet** | PlantUML's `<style> … </style>` block. Its syntax is CSS-*like*, not CSS: selector paths are widget names, property names are PlantUML's (`BackGroundColor`, `LineColor`, …). |
| **widget** | A PlantUML style target: `root`, `document`, `element`, `class`, `participant`, `actor`, `arrow`, … The full vocabulary used by this spec is in §4.2. |
| **class rule** | A `.pp-<name> { … }` rule from the existing class-based style system. Not part of this migration; it coexists (§5.2). |
| **(a)/(b)/(c)** | Inventory classes: direct CSS, multi-rule CSS, no CSS. This spec adds an **action** (`PORT` / `KEEP` / `DROP`) because "has a CSS equivalent" and "can be ported without changing output" turned out to be different questions (§8.2). |

Out of scope: the per-element class system (`.pp-*`), the visual editor UI layout, and any change to
what a skinparam *means*. The migration is behaviour-preserving: after it lands, the same style
definitions must render the same diagrams.

## 2. Corrections to the inventory

The inventory's target column was derived from PlantUML's own skinparam→style table
(`FromSkinparamToStyle.java`, upstream `v1.2026.3`). That table gives the right **widget path** but
two things had to be re-verified against the renderer, and five keys were misclassified because the
skinparam itself is a no-op. An independent render diff later found four partial CSS equivalents. All claims
below were re-probed with the pinned jar.

| # | Inventory says | This spec says | Evidence |
|---|---|---|---|
| 1 | Targets written as dotted paths: `element.class`, `element.class.header`, `document.title`, `circle.start`, `circle.end` | **Dotted paths do not parse.** Write the path as nested blocks: `element { class { … } }`, `document { title { … } }`, `circle { start { … } }`. A dotted selector renders exactly like no rule at all — silently. | every dotted spelling probed (`element.class` at top level and inside a section, `element.class.header`, `document.title`, `circle.start`, `circle.end`) rendered byte-identically to the unmodified diagram, while the nested spellings changed it |
| 2 | `SequenceLifeLineBackgroundColor` → `activation` | Widget is **`activationBox`**. `activation { … }` has no effect. | activation: colour absent; activationBox: byte-identical to the skinparam |
| 3 | `PackageBackgroundColor` / `PackageBorderColor` are class (b) ("drives two selectors") | Class **(a)**: one `group { … }` rule is exactly equivalent. `package { … }` alone is *not* enough — it misses sequence `box` frames, which the skinparam colours. | `group` alone == skinparam; `package` alone missed the box frame in a sequence diagram |
| 4 | `roundCorner` is class (a) | Class **(c)**: `root { RoundCorner }` rounds boxes but leaves note corners square; `note`/`hnote`/`rnote { RoundCorner }` have no effect; only the skinparam rounds notes. | round-corner probe on class + note + package diagram |
| 5 | `padding` is class (c) | Stays (c), and must stay a **skinparam**: `Padding` has no effect on `root`, `element`, `note` or `activity`. | 4 CSS probes, all no-ops |
| 6 | `DefaultBorderColor` is class (a) → `element { LineColor }` | **DROP**: the skinparam is inert (absent from the conversion table), while `element { LineColor }` paints every widget's border — porting it would visibly change all 13 presets that set it. | skinparam: no effect; CSS: recolours every border |
| 7 | `ComponentInterface*`, `UsecaseActor*`, `StateStart*`, `StateEnd*` are class (a) | **DROP**: the skinparams are inert in 1.2026.3 (they are not the key names PlantUML maps), the CSS targets do work, but adopting them changes output. §8.2 records the target for a future, visually-reviewed change. | skinparam no-op vs CSS effective, measured per key |
| 8 | Targets wrapped in diagram sections, e.g. `sequenceDiagram { participant { … } }` | **Drop the wrapper.** Skinparams are global; a section wrapper narrows the rule and breaks shared widgets (`actor` in use-case diagrams, `circle start/end` in state diagrams, `group` in sequence `box` frames). All tolerances were measured with unscoped rules. | three separate regressions appeared only with section wrappers, and disappeared when unwrapped |
| 9 | `Stereotype*BackgroundColor` targets are four separate spots | Spots confirmed (a). | per-key probe |
| 10 | Port `defaultFontName`, `defaultFontColor`, `defaultFontSize` and `ArrowThickness` to CSS | **KEEP** all four: CSS misses the class stereotype label and the thickness of dashed/dotted arrows. | On 1.2026.3, the `«entity»` label of `class User <<entity>>` stayed black, 12 px and sans-serif under `stereotype`, `element { stereotype { … } }`, `element { class { stereotype { … } } }`, `element { class { header { … } } }`, `element { class { … } }`, `root` and `document`; the class name and attributes did respond to class-scoped rules. The font skinparams styled the label. `arrow { LineThickness 1.5 }` changed solid arrows only; dashed links (`A .> B`, `A ..\|> B`, dependencies) stayed at 1 px under probes of `arrow`, `link`, `dependency`, `dotted`, `line`, `arrowHead`, `element`, `package` and `usecase`. Graphite’s `skinparam ArrowThickness 1.5` preserved their width. |
| 11 | `ClassStereotypeFontColor` "observed yes" | **KEEP** the hardcoded `automatic`: CSS cannot reach the class stereotype label, and without this key the label inherits `defaultFontColor`. | Pinned PlantUML 1.2026.3, studio-default `class User <<entity>>`: `«entity»` rendered black (`#000000`) with the key and `#1F2937` without it. |

## 3. Target styling model

### 3.1 The four text sources

Today a diagram's effective text is assembled from up to four places. After the migration the
assembly points are unchanged; only the *content* of three of them becomes `<style>` blocks.

| # | Source | Today | After | Code |
|---|---|---|---|---|
| **C** | Class sheet (`.pp-*`) | `<style>` block | unchanged | `backend/app/style_sheet.py:serialize_style_sheet` |
| **G** | Generated studio style | 95 `skinparam` lines | `<style>` block + kept `skinparam` lines (§3.3) | `frontend/src/lib/styleProperties.ts` (rename `generateSkinparams` → `generateStyleSheet`), stored as the style's `source`, injected as `global_style` |
| **P** | Per-file preset | 14–66 `skinparam` lines between `' PlantPad Style: START/END` | `<style>` block + kept `skinparam` lines where set between the same markers | `frontend/src/editor/styleBlocks.ts` |
| **U** | User text | any legacy text | unchanged — legacy skinparams must keep working forever | raw editor, `StyleAssistant` paste import, manually edited files |

**Where the CSS lives, concretely:**

- **G** is generated in the browser, saved through `POST/PATCH /api/styles` into `styles.source`
  (and snapshotted into `settings.globalStyleSource` by "Set as global"), then injected server-side
  on the line after `@startuml` by `backend/app/renderer.py:106-115` and
  `backend/app/export.py:57-69`. No new storage, no new API field.
- **P** is a static string per preset in `frontend/src/editor/styleBlocks.ts`, merged into the open
  document by `applyStylePreset()` between the existing markers. No new marker, no new storage.
- **T** (editor templates and snippets) is a literal in `frontend/src/editor/templates.ts` and
  `frontend/src/editor/plantumlSnippets.ts`.
- **U** is whatever the user wrote. It is never rewritten; it only has to keep rendering (§5.4).

### 3.2 Emitted block format

The generated sheet is one text value with this shape (the complete studio-default output is in
Appendix A):

```text
' PlantPad generated style: START
skinparam defaultFontName "Arial"
skinparam defaultFontSize 13
skinparam defaultFontColor #1F2937
skinparam ArrowThickness 1
skinparam roundCorner 8
skinparam padding 4
skinparam Nodesep 40
skinparam Ranksep 40
skinparam ClassStereotypeFontColor automatic
<style>
root { Shadowing 0 }
document { BackGroundColor #FFFFFF }
...
note { FontSize 11 }
</style>
' PlantPad generated style: END
```

Rules:

1. **Markers.** `' PlantPad generated style: START` / `END` for **G**; the existing
   `' PlantPad Style: START` / `END` stay for **P**; `' PlantPad classes: START` / `END` stays for
   **C**. The three sets must differ: the editor's class extractor
   (`frontend/src/lib/styleClassEditor.ts:83`) looks for the preset markers and must not find the
   generated block.
2. **One `<style>` block.** Not one per section. PlantUML merges multiple blocks anyway; one block
   keeps the output readable and the ordering obvious.
3. **Rules in generator order.** One rule per skinparam key, in the same order the skinparam lines
   are emitted today. **Do not sort, group or dedupe** — duplicates are meaningful because the last
   declaration wins (§5.1). Concretely, `arrow { LineColor … }` appears once per arrow key and the
   last one is the effective one, exactly like the last `skinparam …ArrowColor` line today.
4. **Kept skinparams go first, before `<style>`.** This is not cosmetic: a skinparam and a style
   rule that write the same property resolve by document position (§5.1 rule 3), so the kept
   lines must keep the early position they have in today's block. Emitted *after* the block they
   would override the ported rules that followed them — measured: with `skinparam defaultFontSize`
   after `</style>`, class body text rendered at 13 instead of the configured 12 and the diagram
   grew by 18 px. The render matrix in §11 separately checks the retained CSS mappings.
5. **No comments inside `<style>`.** PlantUML's style parser is stricter than its diagram parser;
   `'` comments between rules were not probed and are not needed.
6. **Value formatting.** Colours as `#RRGGBB` (unquoted), numbers bare, font names double-quoted,
   `Shadowing` as a number (§7.1).

### 3.3 What still ships as a skinparam

Eleven keys stay skinparams and are emitted at the top of the same block, before the `<style>` line:

| key | why it stays |
|---|---|
| `defaultFontName` | CSS cannot set the family of the class stereotype label (§2 #10) |
| `defaultFontSize` | CSS cannot size the class stereotype label (§2 #10) |
| `defaultFontColor` | CSS cannot colour the class stereotype label (§2 #10) |
| `ArrowThickness` | CSS sets solid arrow thickness only; dashed/dotted arrows retain 1 px (§2 #10) |
| `roundCorner` | CSS rounds boxes but not notes (§8.1) |
| `padding` | no CSS property has any effect (§8.1) |
| `Nodesep`, `Ranksep` | Graphviz layout, no style property |
| `linetype` | edge-routing algorithm, not a style |
| `PackageStyle` | structural glyph choice (rectangle/folder/frame/cloud/node) |
| `ClassStereotypeFontColor` | pins the class stereotype label to automatic black rather than inheriting `defaultFontColor` (§2 #11) |

Of the remaining keys, the eleven dropped keys (§8.2) are simply not emitted; their
`StyleProperties` fields stay in the data model so saved styles and API payloads keep parsing.
All other keys are ported to CSS.

## 4. Selector and property syntax

### 4.1 Rules

1. **Nest path segments; never use dots.** `element { class { header { FontColor #123456 } } }`.
   This is the single most important rule in this document: dotted paths fail *silently*.
2. **Do not wrap a rule in a diagram section.** Skinparams are global, so widget selectors must be
   global too. `sequenceDiagram { participant { … } }` looks tidier but changes behaviour for
   `actor`, `circle start/end` and `group`, which are shared across diagram types.
3. **One declaration per line, one property per rule** is fine; multiple properties per rule are
   only used for the class system (`.pp-*`).
4. **No `@media`, no pseudo-classes.** A render is a static SVG; `@media` breaks the renderer
   outright (`docs/class-based-styles.md` probe 13).
5. **Case.** Widget names and property names are case-insensitive in practice, but emit PlantUML's
   spelling: `BackGroundColor` (capital **G**), `LineColor`, `FontColor`, `FontName`, `FontSize`,
   `LineThickness`, `RoundCorner`, `Shadowing`.

### 4.2 Widget vocabulary used by this spec

`root`, `document`, `document { title }`, `element`, `element { class }`, `element { class { header } }`,
`interface`, `group`, `package` (only for template text — see §2 #3), `note`, `spotClass`,
`spotAbstractClass`, `spotEnum`, `spotInterface`, `arrow`, `participant`, `actor`, `lifeline`,
`activationBox`, `groupHeader`, `separator`, `box`, `activity`, `activityBar`, `diamond`,
`circle { start }`, `circle { end }`, `component`, `database`, `cloud`, `node`, `queue`, `state`,
`usecase`.

A selector that is not a known widget is accepted and ignored, which is why mistakes here are
invisible until someone looks at the picture. Keep the table in §6 as the source of truth.

## 5. Precedence and override model

PlantUML has **no cascade and no specificity**. Each widget property resolves to the last matching
declaration in document order. Every row below was verified with the pinned jar.

### 5.1 Verified resolution rules

| # | Situation | Winner | Notes |
|---|---|---|---|
| 1 | Same selector twice in one `<style>` block | the **later** rule | no specificity, both orders probed |
| 2 | Same selector in two `<style>` blocks | the **later block** | blocks are merged in document order |
| 3 | Style rule vs `skinparam`, same property | whichever appears **later in the document** | skinparam first → CSS wins; CSS first → skinparam wins |
| 4 | `.pp-*` class rule vs widget rule | the **class**, order-independent | also true for class vs skinparam |
| 5 | Two classes on one element | the **first listed on the element** | `docs/class-based-styles.md` probe 5 |
| 6 | Shallow path (`root { FontColor }`) vs deep path (`element { class { header { FontColor } } }`) | the **later** one, even if shallower | no depth-based specificity |
| 7 | Diagram-section wrapper vs bare widget | not a precedence axis at all — the wrapper only restricts *where* the rule applies | §2 #8 |

Rule 3 is the reason mixed documents keep working during the migration: legacy skinparams and CSS
rules can coexist in one file, and the relative behaviour of "injected style vs file body" is the
same as it is today for two skinparam blocks.

### 5.2 Composition order (fixed)

The renderer builds the prelude as `C + G` (`style_sheet.compose_global_style(classes, legacy_source)`)
and inserts it as a single chunk after `@startuml`; the file body follows. So the effective order is:

```text
@startuml
  ' PlantPad classes: START        ← .pp-* rules (win over everything, rule 4)
  <style> … class rules … </style>
  ' PlantPad classes: END
  ' PlantPad generated style: START ← G: widget rules + kept skinparams
  skinparam roundCorner 8 …
  <style> … widget rules … </style>
  ' PlantPad generated style: END
  … file body …                    ← P preset block and any user text (later ⇒ wins)
@enduml
```

Consequences, all intentional and all matching today's behaviour:

- A preset applied to a file **overrides** the global generated style. Today the preset's skinparams
  come later than the injected global skinparams and win; the same holds for two style blocks.
- A user's own skinparam written below the injected block overrides the generated CSS (rule 3) —
  the escape hatch users have today keeps working.
- `.pp-*` classes always win over both (§5.1 rule 4), so per-element styling overrides theme
  defaults exactly as before.

### 5.3 Rules the generator must respect

1. **Preserve key order.** The generator's output order *is* the precedence order. Never sort the
   rules alphabetically (the current formatter sorts skinparams; do not copy that here).
2. **One rule per key, duplicates allowed.** Do not collapse repeated selectors at generation time.
   (A readability-only dedupe — keeping the last value per selector+property — is equivalent by
   rule 1 and may be done later, but it is not required and must be re-verified if done.)
3. **Kept skinparams first** (see §3.2 rule 4, §5.4).

### 5.4 Mixed mode: placement decides

A skinparam and a CSS rule that write the same widget property resolve by document position
(rule 3). The generator therefore has to keep the kept skinparams in the position they occupy
today — at the head of the block, before the ported rules — so that a later, more specific ported
rule still wins, exactly as the later skinparam line did.

Measured both ways with the studio default (`defaultFontSize` 13, `ClassAttributeFontSize` 12):

| placement | class body text | diagram |
|---|---|---|
| before `<style>` — today's position, **required** | 12 | identical to the skinparam rendering |
| after `</style>` | **13** | 18 px wider — a visible regression |

With `defaultFontSize` kept first, the later `ClassAttributeFontSize` CSS rule still controls the
class body, while the stereotype label keeps the configured default size (§2 #10).

## 6. Mapping table

Columns: **current value** is the studio default (`DEFAULT_PROPERTIES`), i.e. what the visual editor
emits when a style is created from scratch; preset values differ per preset and are listed in
`docs/skinparam-inventory.md` §5. **action** is what the implementer must do. **where** is the
location that must carry the rule, from §3.1: `G` generated studio style, `P` preset block,
`T` template/snippet, `U` user text (no action).

### 6.1 Global (root, document, arrows, layout)

| skinparam key | current value (studio default) | action | CSS selector + declaration | where | notes |
|---|---|---|---|---|---|
| `shadowing` | `false` | PORT (a) | `root { Shadowing 0 }` | G, P | Boolean → number: `true`→`3`, `false`→`0` (PlantUML's own conversion). Verified byte-identical. |
| `backgroundColor` | `#FFFFFF` | PORT (a) | `document { BackGroundColor #FFFFFF }` | G, P | Page background (`document`, not `root`). Verified byte-identical. |
| `defaultFontName` | `"Arial"` | KEEP | Tried `root { FontName "Arial" }` | G, P | CSS misses the class stereotype label (§2 #10). Keep the font name double-quoted. |
| `defaultFontSize` | `13` | KEEP | Tried `element { FontSize 13 }` | G, P | CSS misses the class stereotype label (§2 #10). Emit before `ClassAttributeFontSize` (§5.4). |
| `defaultFontColor` | `#1F2937` | KEEP | Tried `root { FontColor #1F2937 }` | G, P | CSS misses the class stereotype label (§2 #10). |
| `ArrowColor` | `#374151` | PORT (a) | `arrow { LineColor #374151 }` | G, P | `arrow` is document-wide: it also styles class, state, activity and use-case arrows, exactly like the skinparam. |
| `ArrowThickness` | `1` | KEEP | Tried `arrow { LineThickness 1 }` | G, P | CSS only changes solid arrows; dashed/dotted arrows stay at 1 px (§2 #10). |
| `ArrowFontColor` | `#374151` | PORT (a) | `arrow { FontColor #374151 }` | G, P | Arrow-label colour (font on the arrow widget). |
| `ArrowFontSize` | `11` | PORT (a) | `arrow { FontSize 11 }` | G, P | Arrow-label size, 1:1. |
| `roundCorner` | `8` | KEEP (c) | — | G, P | KEEP — see §8.1. `root { RoundCorner }` rounds boxes but leaves notes square; no CSS property rounds notes. |
| `padding` | `4` | KEEP (c) | — | G, P | KEEP — see §8.1. No CSS effect on any widget (probed root/element/note/activity); `renderer.py` strips the skinparam at render time. |
| `Nodesep` | `40` | KEEP (c) | — | G, P | KEEP — Graphviz node spacing, no style property (absent from `FromSkinparamToStyle`). |
| `Ranksep` | `40` | KEEP (c) | — | G, P | KEEP — Graphviz rank spacing, no style property. |
| `DefaultBorderColor` | `#CBD5E1` | DROP | — | G, P | DROP — see §8.2. The skinparam is inert in 1.2026.3 (absent from the conversion table); `element { LineColor }` does paint, which would change every preset. |
| `TitleFontColor` | `#0F172A` | PORT (a) | `document { title { FontColor #0F172A } }` | G, P | Dotted `document.title { … }` does **not** parse; the nested block does (verified). |
| `TitleFontSize` | `18` | PORT (a) | `document { title { FontSize 18 } }` | G, P | Nested block required, same as `TitleFontColor`. |
| `linetype` | `—` | KEEP (c) | — | G, P | KEEP — edge-routing algorithm (ortho/polyline), not a style property. |

### 6.2 Sequence

| skinparam key | current value (studio default) | action | CSS selector + declaration | where | notes |
|---|---|---|---|---|---|
| `SequenceParticipantBackgroundColor` | `#E8F4FF` | PORT (a) | `participant { BackGroundColor #E8F4FF }` | G, P | `participant` is sequence-only, so no scope wrapper is needed or wanted. |
| `SequenceParticipantBorderColor` | `#5B9BD5` | PORT (a) | `participant { LineColor #5B9BD5 }` | G, P |  |
| `SequenceParticipantFontColor` | `#0F172A` | PORT (a) | `participant { FontColor #0F172A }` | G, P |  |
| `SequenceActorBackgroundColor` | `#FFF3E0` | PORT (a) | `actor { BackGroundColor #FFF3E0 }` | G, P | `actor` is shared with use-case diagrams — the skinparam is global too, so do **not** wrap in `sequenceDiagram { }`. |
| `SequenceActorBorderColor` | `#D97706` | PORT (a) | `actor { LineColor #D97706 }` | G, P | Shared `actor` widget, as above. |
| `SequenceActorFontColor` | `#0F172A` | PORT (a) | `actor { FontColor #0F172A }` | G, P | Shared `actor` widget, as above. |
| `SequenceArrowColor` | `#374151` | PORT (a) | `arrow { LineColor #374151 }` | G, P | Maps to the global `arrow` widget; later arrow rules (class/activity/state/use-case) win in emission order, matching the skinparam order. |
| `SequenceArrowFontColor` | `#374151` | PORT (a) | `arrow { FontColor #374151 }` | G, P |  |
| `SequenceArrowFontSize` | `11` | PORT (a) | `arrow { FontSize 11 }` | G, P |  |
| `SequenceLifeLineBorderColor` | `#9CA3AF` | PORT (a) | `lifeline { LineColor #9CA3AF }` | G, P | `lifeline`, not `SequenceLifeLine*`. |
| `SequenceLifeLineBackgroundColor` | `#F3F4F6` | PORT (a) | `activationBox { BackGroundColor #F3F4F6 }` | G, P | Widget is `activationBox`; `activation { … }` has no effect (inventory said `activation` — wrong). |
| `SequenceGroupBackgroundColor` | `#F3F4F6` | PORT (a) | `groupHeader { BackGroundColor #F3F4F6 }` | G, P | Only `groupHeader` takes the background; `group` does not. |
| `SequenceGroupBorderColor` | `#9CA3AF` | PORT (b) | `group { LineColor #9CA3AF }`<br>`groupHeader { LineColor #9CA3AF }` | G, P | Class (b): two rules required — `group` covers the frame, `groupHeader` the header bar. |
| `SequenceGroupHeaderFontColor` | `#0F172A` | PORT (a) | `groupHeader { FontColor #0F172A }` | G, P |  |
| `SequenceDividerBackgroundColor` | `#E5E7EB` | PORT (a) | `separator { BackGroundColor #E5E7EB }` | G, P | `separator` is the divider widget. |
| `SequenceDividerBorderColor` | `#9CA3AF` | PORT (a) | `separator { LineColor #9CA3AF }` | G, P |  |
| `SequenceBoxBackgroundColor` | `#FFFFFF` | PORT (a) | `box { BackGroundColor #FFFFFF }` | G, P | `box` is the participant box. |
| `SequenceBoxBorderColor` | `#D1D5DB` | PORT (a) | `box { LineColor #D1D5DB }` | G, P |  |

### 6.3 Class

| skinparam key | current value (studio default) | action | CSS selector + declaration | where | notes |
|---|---|---|---|---|---|
| `ClassBackgroundColor` | `#FFFFF0` | PORT (a) | `element { class { BackGroundColor #FFFFF0 } }` | G, P | Nested `element { class { … } }`; dotted `element.class` silently does nothing (§4). |
| `ClassBorderColor` | `#94A3B8` | PORT (a) | `element { class { LineColor #94A3B8 } }` | G, P |  |
| `ClassFontColor` | `#0F172A` | PORT (a) | `element { class { header { FontColor #0F172A } } }` | G, P | The class **name** lives in `header`; this rule is overridden by `ClassAttributeFontColor` because that rule also matches the header and is emitted later (§7.3). |
| `ClassHeaderBackgroundColor` | `#E8E8FF` | PORT (a) | `element { class { header { BackGroundColor #E8E8FF } } }` | G, P |  |
| `ClassAttributeFontSize` | `12` | PORT (a) | `element { class { FontSize 12 } }` | G, P | Body text size. Keep the emission order after `ClassFontColor`. |
| `ClassAttributeFontColor` | `#374151` | PORT (a) | `element { class { FontColor #374151 } }` | G, P | Body text colour; this rule also matches the header widget, so emission order matters — see §7.3. |
| `InterfaceBackgroundColor` | `#F0FFF0` | PORT (a) | `interface { BackGroundColor #F0FFF0 }` | G, P | `interface` is the component-diagram interface widget; class-diagram interfaces are classes and use `StereotypeIBackgroundColor` instead. |
| `InterfaceBorderColor` | `#10B981` | PORT (a) | `interface { LineColor #10B981 }` | G, P | As above. |
| `AbstractClassBackgroundColor` | `#FFF0F0` | DROP | — | G, P | DROP — §8.2. No selector distinguishes abstract classes (`SName` has no abstractClass); the skinparam is inert too. |
| `AbstractClassBorderColor` | `#94A3B8` | DROP | — | G, P | DROP — §8.2, same as above. |
| `EnumBackgroundColor` | `#F0F9FF` | DROP | — | G, P | DROP — §8.2. No enum selector exists; the skinparam is inert. |
| `EnumBorderColor` | `#94A3B8` | DROP | — | G, P | DROP — §8.2, same as above. |
| `ClassArrowColor` | `#374151` | PORT (a) | `arrow { LineColor #374151 }` | G, P | Global `arrow` widget; do not wrap in `classDiagram { }` — the skinparam is not scoped. |
| `ClassArrowFontColor` | `#374151` | PORT (a) | `arrow { FontColor #374151 }` | G, P | Global `arrow` widget, as above. |
| `ClassStereotypeFontColor` | `automatic` | KEEP | `skinparam ClassStereotypeFontColor automatic` | G | Pins the class stereotype label to automatic black. No CSS rule reaches the label; no UI control or preset sets this key (§8.1). |
| `StereotypeABackgroundColor` | `#FFE0B2` | PORT (a) | `spotAbstractClass { BackGroundColor #FFE0B2 }` | G, P | `spotAbstractClass` colours the little "A" spot in the class header. |
| `StereotypeCBackgroundColor` | `#FFFFE0` | PORT (a) | `spotClass { BackGroundColor #FFFFE0 }` | G, P | `spotClass` — the "C" spot. |
| `StereotypeEBackgroundColor` | `#FFE4E1` | PORT (a) | `spotEnum { BackGroundColor #FFE4E1 }` | G, P | `spotEnum` — the "E" spot. |
| `StereotypeIBackgroundColor` | `#E0F7FA` | PORT (a) | `spotInterface { BackGroundColor #E0F7FA }` | G, P | `spotInterface` — the "I" spot. |
| `PackageBackgroundColor` | `#FAFAFA` | PORT (a) | `group { BackGroundColor #FAFAFA }` | G, P | Class (a) in practice: one `group` rule reproduces it. `package { … }` alone does **not** cover sequence `box` frames, which the skinparam does colour. |
| `PackageBorderColor` | `#94A3B8` | PORT (a) | `group { LineColor #94A3B8 }` | G, P | Same: `group`, not `package`. |

### 6.4 Activity

| skinparam key | current value (studio default) | action | CSS selector + declaration | where | notes |
|---|---|---|---|---|---|
| `ActivityBackgroundColor` | `#E8F4FF` | PORT (a) | `activity { BackGroundColor #E8F4FF }` | G, P |  |
| `ActivityBorderColor` | `#5B9BD5` | PORT (a) | `activity { LineColor #5B9BD5 }` | G, P |  |
| `ActivityFontColor` | `#0F172A` | PORT (a) | `activity { FontColor #0F172A }` | G, P |  |
| `ActivityDiamondBackgroundColor` | `#FFF3E0` | PORT (a) | `diamond { BackGroundColor #FFF3E0 }` | G, P | `diamond` is the decision node. |
| `ActivityDiamondBorderColor` | `#D97706` | PORT (a) | `diamond { LineColor #D97706 }` | G, P |  |
| `ActivityDiamondFontColor` | `#0F172A` | PORT (a) | `diamond { FontColor #0F172A }` | G, P |  |
| `ActivityStartColor` | `#22C55E` | PORT (a) | `circle { start { BackGroundColor #22C55E } }` | G, P | Nested `circle { start { … } }` — `circle.start { … }` does not parse. Shared with state-diagram start circles (see §8.2). |
| `ActivityEndColor` | `#EF4444` | PORT (a) | `circle { end { LineColor #EF4444 } }` | G, P | Nested `circle { end { … } }`. Applies to diagrams that use `end`; diagrams that use `stop` render `circle.stop` and were already unstyled. |
| `ActivityBarColor` | `#374151` | PORT (a) | `activityBar { BackGroundColor #374151 }` | G, P | `activityBar` is the fork/join bar. |
| `ActivityArrowColor` | `#374151` | PORT (a) | `arrow { LineColor #374151 }` | G, P | Global `arrow` widget. |
| `ActivityArrowFontColor` | `#374151` | PORT (a) | `arrow { FontColor #374151 }` | G, P | Global `arrow` widget. |

### 6.5 Component

| skinparam key | current value (studio default) | action | CSS selector + declaration | where | notes |
|---|---|---|---|---|---|
| `ComponentBackgroundColor` | `#FFFFFF` | PORT (a) | `component { BackGroundColor #FFFFFF }` | G, P |  |
| `ComponentBorderColor` | `#5B9BD5` | PORT (a) | `component { LineColor #5B9BD5 }` | G, P |  |
| `ComponentFontColor` | `#0F172A` | PORT (a) | `component { FontColor #0F172A }` | G, P |  |
| `ComponentInterfaceBackgroundColor` | `#F0FFF0` | DROP | — | G, P | DROP — §8.2. Inert: PlantUML maps `interfaceBackgroundColor`, not `componentInterfaceBackgroundColor`; `InterfaceBackgroundColor` already styles the same widget. |
| `ComponentInterfaceBorderColor` | `#10B981` | DROP | — | G, P | DROP — §8.2, same as above. |
| `DatabaseBackgroundColor` | `#FEF3C7` | PORT (a) | `database { BackGroundColor #FEF3C7 }` | G, P |  |
| `DatabaseBorderColor` | `#D97706` | PORT (a) | `database { LineColor #D97706 }` | G, P |  |
| `CloudBackgroundColor` | `#F3F4F6` | PORT (a) | `cloud { BackGroundColor #F3F4F6 }` | G, P |  |
| `CloudBorderColor` | `#9CA3AF` | PORT (a) | `cloud { LineColor #9CA3AF }` | G, P |  |
| `NodeBackgroundColor` | `#E0E7FF` | PORT (a) | `node { BackGroundColor #E0E7FF }` | G, P |  |
| `NodeBorderColor` | `#6366F1` | PORT (a) | `node { LineColor #6366F1 }` | G, P |  |
| `PackageStyle` | `—` | KEEP (c) | — | G, P | KEEP — selects the package glyph (rectangle/folder/frame/cloud/node), a structural choice with no style property. |

### 6.6 State

| skinparam key | current value (studio default) | action | CSS selector + declaration | where | notes |
|---|---|---|---|---|---|
| `StateBackgroundColor` | `#F0F9FF` | PORT (a) | `state { BackGroundColor #F0F9FF }` | G, P |  |
| `StateBorderColor` | `#0EA5E9` | PORT (a) | `state { LineColor #0EA5E9 }` | G, P |  |
| `StateFontColor` | `#0F172A` | PORT (a) | `state { FontColor #0F172A }` | G, P |  |
| `StateStartColor` | `#22C55E` | DROP | — | G, P | DROP — §8.2. Inert today; `circle { start { BackGroundColor } }` works but would turn every default state start circle from black to the configured green. |
| `StateEndColor` | `#EF4444` | DROP | — | G, P | DROP — §8.2. Inert today; `circle { end { LineColor } }` works and would recolour the end circle red. |
| `StateArrowColor` | `#374151` | PORT (a) | `arrow { LineColor #374151 }` | G, P | Global `arrow` widget. |

### 6.7 Use case

| skinparam key | current value (studio default) | action | CSS selector + declaration | where | notes |
|---|---|---|---|---|---|
| `UsecaseActorBackgroundColor` | `#FFF3E0` | DROP | — | G, P | DROP — §8.2. Inert: PlantUML maps `actorBackgroundColor`, so only the `SequenceActor*` keys ever colour actors. `actor { BackGroundColor }` works and is already covered by that port. |
| `UsecaseActorBorderColor` | `#D97706` | DROP | — | G, P | DROP — §8.2, same as above. |
| `UsecaseBackgroundColor` | `#E8F4FF` | PORT (a) | `usecase { BackGroundColor #E8F4FF }` | G, P | `usecase` is the use-case ellipse. This one *does* need the widget name; it is not a diagram scope. |
| `UsecaseBorderColor` | `#5B9BD5` | PORT (a) | `usecase { LineColor #5B9BD5 }` | G, P |  |
| `UsecaseFontColor` | `#0F172A` | PORT (a) | `usecase { FontColor #0F172A }` | G, P |  |
| `UsecaseArrowColor` | `#374151` | PORT (a) | `arrow { LineColor #374151 }` | G, P | Global `arrow` widget; same target as `ArrowColor`/`ClassArrowColor`, so the last one emitted wins — exactly the skinparam order. |

### 6.8 Notes

| skinparam key | current value (studio default) | action | CSS selector + declaration | where | notes |
|---|---|---|---|---|---|
| `NoteBackgroundColor` | `#FFFFE0` | PORT (a) | `note { BackGroundColor #FFFFE0 }` | G, P |  |
| `NoteBorderColor` | `#CA8A04` | PORT (a) | `note { LineColor #CA8A04 }` | G, P |  |
| `NoteFontColor` | `#374151` | PORT (a) | `note { FontColor #374151 }` | G, P |  |
| `NoteFontSize` | `11` | PORT (a) | `note { FontSize 11 }` | G, P |  |

### 6.9 Preset-only keys (no studio control)

| skinparam key | current value (studio default) | action | CSS selector + declaration | where | notes |
|---|---|---|---|---|---|
| `queueBackgroundColor` | `#064E3B (Homelab Infra)` | PORT (a) | `queue { BackGroundColor #064E3B }` | P | not exposed in the studio; only the Homelab Infra preset. Verified equivalent. |
| `queueBorderColor` | `#34D399 (Homelab Infra)` | PORT (a) | `queue { LineColor #34D399 }` | P | not exposed in the studio; only the Homelab Infra preset. Verified equivalent. |
### 6.10 Template and snippet literals

These are not `skinparam key value` lines and therefore have no row above, but they emit skinparams
and must be converted by the same implementer.

| current text | location | replacement | verified |
|---|---|---|---|
| `skinparam rectangle {` / `BackgroundColor #EEF2FF` / `BorderColor #6366F1` / `}` | `frontend/src/editor/templates.ts:379-382` (the `cloud-deployment` template) | `<style>` block with `rectangle { BackGroundColor #EEF2FF }` and `rectangle { LineColor #6366F1 }` | yes — block-form skinparam and the two rules render identically |
| snippet inserting `skinparam ${1:classFontName} ${2:Arial}` | `frontend/src/editor/plantumlSnippets.ts:13` | snippet inserting a `<style>` skeleton: `element { class { FontName "Arial" } }` | by construction (same grammar as the table) |
| completion catalogue of 59 skinparam keys | `frontend/src/editor/plantumlCompletions.ts:139-212` | completions for widget names + the property vocabulary of §4.2 | not a render concern |

## 7. Value translation and the class (b) items

### 7.1 Value translations

Most keys map 1:1: a colour string stays a colour string, a number stays a number, a font name
becomes a quoted token. Shadowing uses PlantUML's numeric conversion
(`FromSkinparamToStyle.convertNow`); font names and edge routing stay in skinparams:

| skinparam value | style value | note |
|---|---|---|
| `shadowing true` / `false` | `Shadowing 3` / `Shadowing 0` | any other value passes through unchanged |
| `defaultFontName "IBM Plex Sans"` | *not ported* | keep the double quotes around the full family name in the skinparam |
| `linetype ortho` | *not ported* | edge routing, stays a skinparam |

`roundCorner` needs no translation when kept as a skinparam (§8.1).

### 7.2 The one class (b) item

`SequenceGroupBorderColor` drives two widgets, so it needs two rules in this order:

```text
group { LineColor #9CA3AF }
groupHeader { LineColor #9CA3AF }
```

`group` covers the frame and `groupHeader` the header bar; each alone leaves part of the box
unstyled (measured: 2 of 3 coloured occurrences with `group` only, 1 of 3 with `groupHeader` only).

`PackageBackgroundColor` / `PackageBorderColor` were listed as (b) in the inventory but are simple:
one `group { … }` rule reproduces both the class-diagram package and the sequence `box` frame, which
is exactly the skinparam's reach (§2 #3).

### 7.3 Order-sensitive keys

The following keys write the same widget property as another key. That is not a conflict — the
later one wins (§5.1 rule 1) and matches the skinparam order — but the generator must not reorder
them:

| widget property | keys, in the order they must be emitted |
|---|---|
| `arrow { LineColor }` | `ArrowColor` → `SequenceArrowColor` → `ClassArrowColor` → `ActivityArrowColor` → `StateArrowColor` → `UsecaseArrowColor` |
| `arrow { FontColor }` | `ArrowFontColor` → `SequenceArrowFontColor` → `ClassArrowFontColor` → `ActivityArrowFontColor` |
| `arrow { FontSize }` | `ArrowFontSize` → `SequenceArrowFontSize` |
| `group { LineColor }` | `SequenceGroupBorderColor` → `PackageBorderColor` |
| `group { BackGroundColor }` | `PackageBackgroundColor` (only writer) |
| `element { class { FontColor } }` | `ClassFontColor` (header path) → `ClassAttributeFontColor` — the attribute rule also matches the header, so it wins for the class name, exactly as the last skinparam line does today |
| Default font colour | kept `defaultFontColor` first; later `FontColor` rules override it on the widgets they reach |

## 8. Exceptions

Two lists: keys that stay skinparams (**8.1**) and keys that are dropped (**8.2**). Everything not
listed here is ported per §6.

### 8.1 Keys that remain skinparams (11)

| key | rationale | what was probed |
|---|---|---|
| `defaultFontName` | Only the skinparam sets the class stereotype label’s font family. | Class stereotype selector probes (§2 #10) |
| `defaultFontSize` | Only the skinparam sets the class stereotype label’s font size. | Same probes; keeping it also removes the spot-size delta (§9). |
| `defaultFontColor` | Only the skinparam sets the class stereotype label’s font colour. | Class stereotype selector probes (§2 #10) |
| `ArrowThickness` | Dashed/dotted arrows ignore the CSS thickness. | Solid and dashed arrows at 1.5 px, eight CSS selectors (§2 #10) |
| `roundCorner` | `root { RoundCorner }` rounds boxes only. Notes keep square corners under every CSS spelling (`note`, `hnote`, `rnote`); only `skinparam roundCorner` rounds them. Porting would visibly square off notes in the eight presets that set a corner radius. | class/package/note/component diagrams, 4 CSS spellings |
| `padding` | No style property has any effect: `Padding` on `root`, `element`, `note` and `activity` produced byte-identical output. The skinparam itself works in raw PlantUML, but `renderer.py:26` strips it before rendering to suppress PlantUML's deprecation banner. | 4 CSS probes |
| `Nodesep` | Graphviz node spacing; absent from `FromSkinparamToStyle`, no style property. | inventory probe (effective as a skinparam) |
| `Ranksep` | Graphviz rank spacing; same. | as above |
| `linetype` | Selects the edge-routing algorithm (`ortho`, `polyline`), not a style declaration. | as above |
| `PackageStyle` | Selects the package glyph (`rectangle`/`folder`/`frame`/`cloud`/`node`) — structure, not style. | as above |
| `ClassStereotypeFontColor` | CSS cannot reach the class stereotype label. The hardcoded `automatic` pins it to PlantUML’s automatic black; there is no UI control. | Studio default on PlantUML 1.2026.3: `«entity»` rendered black (`#000000`) with the key, `#1F2937` without it (§2 #11). |

The studio default emits nine `skinparam` lines: the three `defaultFont*` keys, `ArrowThickness`,
`roundCorner`, `padding`, `Nodesep`, `Ranksep` and `ClassStereotypeFontColor`. Seven presets emit
two kept lines, six emit three, and three emit four; see Appendix B.

### 8.2 Keys that are dropped (11)

These keys are **inert in PlantUML 1.2026.3**: either PlantUML has no conversion for them, or there
is no selector for the construct they name. Some of them have a CSS target that *does* work — but
adopting it changes rendered output, so it is deferred to a separate, visually reviewed change
(§12). Dropping them is a no-op for the user and keeps this migration behaviour-preserving.

| key | why it is inert | CSS target (deferred) | adopt impact |
|---|---|---|---|
| `DefaultBorderColor` | not in `FromSkinparamToStyle`; probe changed nothing | `element { LineColor … }` | every border in every diagram changes colour; 13 presets set it |
| `UsecaseActorBackgroundColor` | PlantUML maps `actorBackgroundColor`; the `Usecase*` spelling is unknown | `actor { BackGroundColor … }` | actors take the configured colour; already covered for sequence diagrams by `SequenceActorBackgroundColor` |
| `UsecaseActorBorderColor` | as above | `actor { LineColor … }` | as above |
| `ComponentInterfaceBackgroundColor` | PlantUML maps `interfaceBackgroundColor`; the `Component*` spelling is unknown | `interface { BackGroundColor … }` | duplicates `InterfaceBackgroundColor`, which is already ported |
| `ComponentInterfaceBorderColor` | as above | `interface { LineColor … }` | as above |
| `StateStartColor` | PlantUML maps `activityStartColor` only; the state spelling is unknown | `circle { start { BackGroundColor … } }` | state start circles turn green (#22C55E in the studio default) |
| `StateEndColor` | as above | `circle { end { LineColor … } }` | state end circles turn red (#EF4444) |
| `AbstractClassBackgroundColor` | no selector distinguishes abstract classes (`SName` has no `abstractClass`); the skinparam also renders nothing | none exists | — |
| `AbstractClassBorderColor` | as above | none exists | — |
| `EnumBackgroundColor` | no enum selector exists (`SName` has no `enum`); the skinparam renders nothing | none exists | — |
| `EnumBorderColor` | as above | none exists | — |

Implementation note: keep the dropped keys’ `StyleProperties` fields (preset lines are simply not
converted). Removing the fields would break saved styles and the API payload shape for no benefit;
marking them deprecated belongs in the docs task (`t_ba804f11`).

## 9. Known cosmetic deltas

The initial port exposed three cosmetic deltas. Only random filter ids still need normalising
in the regression suite (`t_fe9c8692`); the two font deltas below are historical.

| # | Delta | Where | Handling |
|---|---|---|---|
| 1 | **Font-name quoting.** The skinparam path writes `font-family="'Georgia'"`; the style path writes `font-family="Georgia"`. Same rendered font, different bytes. | every diagram that sets `defaultFontName` (all presets do) | No delta under the corrected mapping: `defaultFontName` stays a skinparam. |
| 2 | **Spot glyph size.** The style-path `FontSize` also feeds the class spot icon, so spots render 1 px larger and class boxes grow by ~1 px. Text metrics (font size, `textLength`, positions) are identical. | class diagrams only; only when `defaultFontSize`/`ClassAttributeFontSize` is emitted (studio default, Minimal Light, Corporate, Candy Pop) | No delta under the corrected mapping: `defaultFontSize` stays a skinparam. |
| 3 | **Random filter ids.** Shadowed output embeds `filter="url(#f…)"` with a per-render id. | any diagram with `shadowing true` | rewrite `id="f[0-9a-z]+"` and `url(#f[0-9a-z]+)` to a constant |

The former fallback for delta 2 is now the adopted mapping: `defaultFontSize` is on the KEEP list
(§8.1) and is emitted before `<style>` (§5.4). No font-size spot delta remains.

Also normalise `data-source-line="…"` and `codeLine="…"` before diffing: a `<style>` block changes
line numbers without changing the drawing.

## 10. Implementation checklist

Order matters: do the generator and presets first, then the surfaces that parse text, then the
backend helpers.

### 10.1 Frontend — producers

| file | change |
|---|---|
| `frontend/src/lib/styleProperties.ts` | Rename `generateSkinparams(props)` → `generateStyleSheet(props)` and return the §3.2 block. Drive it from a declarative table `SKINPARAM_TO_CSS: Record<key, { rules: string[]; action: 'port' \| 'keep' \| 'drop' }>` so §6 is represented in one place. Keep `StyleProperties`, `DEFAULT_PROPERTIES` and `FONT_OPTIONS` unchanged. Update `parseSkinparams()` (currently a one-key stub) or leave it documented as legacy-only; the visual editor starts from `DEFAULT_PROPERTIES`, not from parsed text. |
| `frontend/src/components/StyleCreator.tsx` | Line 9 import and line 177 call site: switch to `generateStyleSheet`. The "Code" tab keeps accepting free text (legacy skinparams included). |
| `frontend/src/editor/styleBlocks.ts` | Rewrite all 16 `block` values: `<style>` rules from §6 plus the kept skinparams where the preset sets them. Keep `STYLE_BLOCK_START/END` and `applyStylePreset()` byte-for-byte. |
| `frontend/src/editor/templates.ts` | The `cloud-deployment` template's `skinparam rectangle { … }` → `<style>` block (§6.10). |
| `frontend/src/editor/plantumlSnippets.ts` | Replace the skinparam snippet with a `<style>` skeleton. |

### 10.2 Frontend — parsers and editors

| file | change |
|---|---|
| `frontend/src/lib/plantumlFormatter.ts` | Treat `<style>` … `</style>` as an opaque region: no sorting, hoisting, dedenting or dedupe inside it. Skinparam handling stays for legacy text. Do not extend `DEPRECATED_DROP` to the kept keys — `padding` must survive formatting if a user writes it. |
| `frontend/src/lib/plantumlParser.ts` | `PRESERVE_LINE_RE` (201) handles single directive lines; add a block pass-through so a `<style>` region in a file survives the visual round-trip verbatim. |
| `frontend/src/lib/plantumlCompletions.ts` | Replace the 59-key skinparam catalogue (139-212) and the `skinparam` context trigger (366-371) with the widget/property vocabulary of §4.2. |
| `frontend/src/lib/plantumlCodegen.ts` | Update the precedence comment at 14-17: inline colour > first class on the element > generated widget rule > legacy skinparam. |
| `frontend/src/App.tsx` | No functional change. The status-bar message "N dup skinparams removed" only fires for legacy text; consider rewording when no skinparams remain (docs task). |

### 10.3 Backend

| file | change |
|---|---|
| `backend/app/style_sheet.py` | No API change: `compose_global_style(classes, legacy_source)` keeps working — `legacy_source` now holds the generated CSS block. Update the docstring/module comment that calls it "the legacy skinparam text". |
| `backend/app/renderer.py` | Keep `_sanitize_source()` (it still strips `skinparam padding` and rewrites `handwritten`). Injection point unchanged. |
| `backend/app/export.py` | Injection unchanged; confirm parity with render after the change (it does not run the sanitizer today — existing gap, not this task's). |
| `backend/app/fonts.py` | **Required.** `_FONT_SKINPARAM_RE` only matches `skinparam … FontName`. Add a second pattern for style rules — `^\s*FontName\s+"?([^"\n}]+)"?\s*$` inside a `<style>` region — so unresolved families are still rewritten to installed ones. Without this, exports fall back to whatever the browser has. |
| `backend/tests/test_fonts.py` | Add cases for the CSS form (quoted, multi-word, unresolved, and "other declarations untouched"). |
| `backend/tests/test_style_classes_e2e.py`, `test_renderer.py`, `test_style_sheet.py`, `test_styles.py` | Fixtures that assert skinparam text now assert the block; the "source is preserved byte-for-byte" assertions stay (the source is CSS now). |
| `frontend/src/lib/styleClassEditor.test.ts` | Marker test: assert the generated markers are *not* the preset markers. |

### 10.4 What must not change

- The API (`global_style`, `source`, `classes`) and the storage schema.
- `applyStylePreset()` semantics and the marker strings for presets and classes.
- `compose_global_style()`'s concatenation order.
- Legacy skinparam text must keep rendering: the raw editor, the paste importer and existing saved
  styles are not rewritten by this migration.

## 11. Verification performed

Everything in §2, §5, §6 and §8 was measured with the pinned jar (`plantuml-1.2026.3.jar`,
OpenJDK 25), rendering `-tsvg` and diffing SVG payloads after normalising comments,
`data-source-line`, `codeLine`, random filter ids (§9).

| Test | What it shows | Result |
|---|---|---|
| Per-key matrix (98 comparisons) | each skinparam alone vs its proposed rule alone, each against an unmodified baseline | 74 byte-identical; 4 differing only by a §9 cosmetic; every dropped key's skinparam reproduced the baseline exactly; every kept key's CSS alternative failed to reproduce the baseline — which is why those keys stay skinparams |
| Initial full-block conversion, 17 configurations | studio default + all 16 presets converted with the original mapping, rendered as class/sequence/activity/component/state/use-case diagrams (102 paired renders) | 14/17 byte-identical after normalising font-name quoting; the other 3 differ only by the spot-glyph delta of §9 #2 (proven by re-running with the font-size rule kept, which made them byte-identical) |
| Independent correction matrix (PlantUML 1.2026.3, `plantpad:local`) | 17 configurations × 6 diagram families, before the correction | 84/102 identical. All differences traced to the class stereotype label losing the default font (layout changed in all 17 class diagrams) or Graphite’s dashed arrows rendering at 1 px instead of 1.5 px. The correction keeps those four skinparams (§2 #10). |
| Kept-key placement | required order (§3.2 rule 4) vs kept keys after `</style>` | before: same 4 known class-only deltas, i.e. no new difference; after: 18 px layout regression on the studio default |
| Synthetic block, one distinct value per key | catches aliasing and ordering mistakes that equal preset values would hide | sequence/activity/component/state/use-case byte-identical; class differs only by §9 #2 |
| Precedence probes | the seven rows of §5.1 | reproduced in both orders where order matters |
| Round-trip of the kept keys | `padding`, `roundCorner`, `Nodesep`, `Ranksep` inside the same block | output identical to their skinparam-only rendering |

Reproduction recipe: for each case write two `.puml` files that differ only in the modifier
(skinparam lines vs `<style>` block), render both with
`java -jar plantuml-1.2026.3.jar -tsvg -nometadata`, strip `<!--…-->`, `data-source-line="…"`,
`codeLine="…"`, rewrite `id="f…"`/`url(#f…)` and `font-family="'X'"` to their stable forms, then
compare. A diagram family per diagram type (class with abstract/interface/enum/package/note,
sequence with actor/group/box/divider/activation, activity with fork/diamond/start/end, component
with interface/database/cloud/node/queue, state with start/end, use case with two actors) is enough
to exercise every widget in §4.2.

## 12. Follow-ups (not part of this migration)

1. **Adopt the deferred CSS targets** (`DefaultBorderColor`, `UsecaseActor*`, `ComponentInterface*`,
   `StateStart/End`) with a visual review: they are real PlantUML capabilities the studio silently
   ignores today. Each needs its own before/after render — `DefaultBorderColor` in particular
   changes every preset.
2. **Retire or wire the inert controls**: padding, default border colour, abstract/enum colours,
   component-interface colours, use-case actor colours. Today a user can set them and nothing
   happens; the docs task should at least say so.
3. **Render/export parity for `padding`**: the renderer strips it, the exporter does not.
4. **Deprecation messaging** for the eleven dropped keys and the eleven kept ones — belongs to
   `t_ba804f11`.
## Appendix A — complete studio-default output

This is exactly what `generateStyleSheet(DEFAULT_PROPERTIES)` must return: 74 rules, nine kept
skinparams, eleven dropped keys. Use it as the reference output when implementing §10.1.

```text
' PlantPad generated style: START
skinparam defaultFontName "Arial"
skinparam defaultFontSize 13
skinparam defaultFontColor #1F2937
skinparam ArrowThickness 1
skinparam roundCorner 8
skinparam padding 4
skinparam Nodesep 40
skinparam Ranksep 40
skinparam ClassStereotypeFontColor automatic
<style>
root { Shadowing 0 }
document { BackGroundColor #FFFFFF }
arrow { LineColor #374151 }
arrow { FontColor #374151 }
arrow { FontSize 11 }
document { title { FontColor #0F172A } }
document { title { FontSize 18 } }
participant { BackGroundColor #E8F4FF }
participant { LineColor #5B9BD5 }
participant { FontColor #0F172A }
actor { BackGroundColor #FFF3E0 }
actor { LineColor #D97706 }
actor { FontColor #0F172A }
arrow { LineColor #374151 }
arrow { FontColor #374151 }
arrow { FontSize 11 }
lifeline { LineColor #9CA3AF }
activationBox { BackGroundColor #F3F4F6 }
groupHeader { BackGroundColor #F3F4F6 }
group { LineColor #9CA3AF }
groupHeader { LineColor #9CA3AF }
groupHeader { FontColor #0F172A }
separator { BackGroundColor #E5E7EB }
separator { LineColor #9CA3AF }
box { BackGroundColor #FFFFFF }
box { LineColor #D1D5DB }
element { class { BackGroundColor #FFFFF0 } }
element { class { LineColor #94A3B8 } }
element { class { header { FontColor #0F172A } } }
element { class { header { BackGroundColor #E8E8FF } } }
element { class { FontSize 12 } }
element { class { FontColor #374151 } }
interface { BackGroundColor #F0FFF0 }
interface { LineColor #10B981 }
arrow { LineColor #374151 }
arrow { FontColor #374151 }
spotAbstractClass { BackGroundColor #FFE0B2 }
spotClass { BackGroundColor #FFFFE0 }
spotEnum { BackGroundColor #FFE4E1 }
spotInterface { BackGroundColor #E0F7FA }
group { BackGroundColor #FAFAFA }
group { LineColor #94A3B8 }
activity { BackGroundColor #E8F4FF }
activity { LineColor #5B9BD5 }
activity { FontColor #0F172A }
diamond { BackGroundColor #FFF3E0 }
diamond { LineColor #D97706 }
diamond { FontColor #0F172A }
circle { start { BackGroundColor #22C55E } }
circle { end { LineColor #EF4444 } }
activityBar { BackGroundColor #374151 }
arrow { LineColor #374151 }
arrow { FontColor #374151 }
component { BackGroundColor #FFFFFF }
component { LineColor #5B9BD5 }
component { FontColor #0F172A }
database { BackGroundColor #FEF3C7 }
database { LineColor #D97706 }
cloud { BackGroundColor #F3F4F6 }
cloud { LineColor #9CA3AF }
node { BackGroundColor #E0E7FF }
node { LineColor #6366F1 }
state { BackGroundColor #F0F9FF }
state { LineColor #0EA5E9 }
state { FontColor #0F172A }
arrow { LineColor #374151 }
usecase { BackGroundColor #E8F4FF }
usecase { LineColor #5B9BD5 }
usecase { FontColor #0F172A }
arrow { LineColor #374151 }
note { BackGroundColor #FFFFE0 }
note { LineColor #CA8A04 }
note { FontColor #374151 }
note { FontSize 11 }
</style>
' PlantPad generated style: END
```

A preset uses the same shape but keeps the preset markers:

```text
' PlantPad Style: START
skinparam defaultFontName "IBM Plex Sans"
skinparam defaultFontSize 13
skinparam defaultFontColor #1F2937
skinparam roundcorner 6
<style>
root { Shadowing 0 }
document { BackGroundColor #FFFFFF }
arrow { LineColor #64748B }
element { class { BackGroundColor #FFFFFF } }
element { class { LineColor #CBD5E1 } }
component { BackGroundColor #FFFFFF }
component { LineColor #CBD5E1 }
participant { BackGroundColor #FFFFFF }
participant { LineColor #CBD5E1 }
arrow { LineColor #64748B }
</style>
' PlantPad Style: END
```

(That is the Minimal Light preset from `styleBlocks.ts`. Note that `roundcorner` is
kept verbatim, including its original casing, and that the duplicated `arrow { LineColor … }` rules
are intentional — last one wins.)

## Appendix B — per-preset conversion summary

Rule counts and kept skinparams per preset, produced by applying §6 to each block in
`frontend/src/editor/styleBlocks.ts` and the studio default (`default`). "Dropped" counts the
inert keys of §8.2 present in the original block.

| preset | rules emitted | kept skinparams | dropped |
|---|---|---|---|
| `default` | 74 | defaultFontName "Arial", defaultFontSize 13, defaultFontColor #1F2937, ArrowThickness 1, roundCorner 8, padding 4, Nodesep 40, Ranksep 40, ClassStereotypeFontColor automatic | 11 |
| `minimalLight` | 10 | defaultFontName "IBM Plex Sans", defaultFontSize 13, defaultFontColor #1F2937, roundcorner 6 | 1 |
| `blueprint` | 14 | defaultFontName "IBM Plex Sans", defaultFontColor #0F2A43 | 1 |
| `corporate` | 10 | defaultFontName "Helvetica", defaultFontSize 12, defaultFontColor #111111 | 1 |
| `modernSaas` | 14 | roundcorner 12, defaultFontName "Inter", defaultFontColor #1E293B | 1 |
| `sunsetGradient` | 10 | roundcorner 14, defaultFontName "Inter", defaultFontColor #7C2D12 | 1 |
| `oceanMist` | 10 | roundcorner 10, defaultFontName "Inter", defaultFontColor #134E4A | 1 |
| `candy` | 14 | roundcorner 16, defaultFontName "Comic Sans MS", defaultFontSize 13, defaultFontColor #6B21A8 | 1 |
| `sticky` | 12 | roundcorner 4, defaultFontName "Comic Sans MS", defaultFontColor #422006 | 1 |
| `darkTechnical` | 61 | defaultFontName "IBM Plex Sans", defaultFontColor #E5EDF7 | 3 |
| `midnightNeon` | 22 | defaultFontName "JetBrains Mono", defaultFontColor #F5F3FF | 1 |
| `matrixGreen` | 15 | defaultFontName "Courier New", defaultFontColor #22FF55 | 1 |
| `paperDocs` | 12 | defaultFontName "Georgia", defaultFontColor #2B2720 | 1 |
| `parchment` | 12 | defaultFontName "Garamond", roundcorner 4, defaultFontColor #3B2A18 | 1 |
| `homelabInfra` | 17 | defaultFontName "IBM Plex Sans", defaultFontColor #E2E8F0 | 1 |
| `graphite` | 12 | roundcorner 6, defaultFontName "IBM Plex Sans", defaultFontColor #18181B, ArrowThickness 1.5 | 1 |
| `forest` | 12 | defaultFontName "Inter", defaultFontColor #1F2937 | 1 |

Every preset keeps `defaultFontName` and `defaultFontColor`. Dark Technical emits one
`defaultFontColor` line for the two original spellings of that key; duplicate ported rules
for other keys are preserved.

## Appendix C — source of the mapping

The widget paths in §6 are the `SName` paths from PlantUML 1.2026.3's
`src/main/java/net/sourceforge/plantuml/style/FromSkinparamToStyle.java`, rendered as nested blocks
(§4.1). Where that table and the renderer disagreed, the renderer won and §2 records it. Property
names are `PName` values (`BackGroundColor`, `LineColor`, `FontColor`, `FontName`, `FontSize`,
`LineThickness`, `RoundCorner`, `Shadowing`).
