# Skinparam inventory — style studio

Status: historical audit, pre-migration · commit `a71ea6c` · 2026-12-03 · PlantUML **1.2026.3** (the pinned jar) · scope: whole repository, excluding `node_modules/`, `.git/` and build output.

> **This describes the code before the CSS migration.** It records what emitted
> `skinparam` and why, so the mapping could be derived from evidence. For the
> state of the product today read [`skinparam-migration.md`](./skinparam-migration.md)
> (old key → CSS replacement) and [`style-studio-guide.md`](./style-studio-guide.md)
> (how to write styles now); the keys the studio still emits are listed in
> §8 of the guide.

Goal: list every place the product still relies on `skinparam` at `a71ea6c`, what each one does, where it is surfaced to a user, and whether CSS (`<style>`) can carry it. This is the input for the skinparam→CSS mapping spec (`t_46bc8039`) and the migration itself.

## 1. How to read this document

**Search.** Case-insensitive `skinparam` over the whole tree (`rg -in skinparam`), 595 matching lines in 29 files. The raw index in Appendix B lists every one of them, so nothing depends on a judgement call about relevance.

The 595 lines split into three kinds:

| Kind | Lines | What it is |
|---|---|---|
| Emitted statements | 359 | A line that writes `skinparam …` into diagram text (presets, fixtures, tests, docs snippets, template). |
| Generator template lines | 95 | One line per key inside `generateSkinparams()`; each produces one `skinparam` statement at runtime. |
| Other references | 141 | Regexes, sanitizers, formatter, autocomplete, UI copy, prose in docs and tests. |

**Classification.** Each key gets one of three classes:

| Class | Meaning | Migration consequence |
|---|---|---|
| **a** | Direct CSS equivalent: a single `<style>` declaration (selector + property) reproduces the skinparam's effect. | Port to the generated stylesheet; drop the skinparam. |
| **b** | Partial/indirect: CSS can express it, but not with one declaration — it maps to several selectors, needs value translation, or covers only part of the skinparam's reach. | Port with an explicit rule set; verify visually. |
| **c** | No CSS equivalent: layout parameter, render mode, or a construct with no selector. | Keep as a skinparam (if still wanted) or drop it. |

**Evidence.** Classification is not guesswork:

1. PlantUML 1.2026.3 ships its own skinparam→style table in `src/main/java/net/sourceforge/plantuml/style/FromSkinparamToStyle.java` (upstream tag `v1.2026.3`). Every `(a)` claim derived from it names the exact selector path and property PlantUML itself uses.
2. Keys absent from that table were tested by rendering with the **pinned jar** (`plantuml-pdf-1.2026.3.jar`, copied from the app image): one diagram per key with a unique colour, then checking the SVG. 100 keys probed; results are in the “Observed” column.
3. Where the table left room — keys it does not map, and selector shapes that could plausibly differ — the candidate CSS was rendered as well: 32 `<style>` probes (class/sequence/activity/state/component/usecase/root). The target column therefore names either PlantUML's own selector path from the table, or a selector a probe actually coloured; where the probe disagreed, the row says so.

Reproduction: `rg -in skinparam` gives the 595 lines in Appendix B. The 100 key probes are one-diagram-per-key files (a class/component/activity/state/usecase/sequence diagram containing the element the key styles) rendered with `java -jar plantuml-pdf-1.2026.3.jar -tsvg`, each key set to a unique hex colour; a key counts as “yes” when that colour appears in the SVG. The 32 CSS probes are the same idea with a `<style>` rule instead of a skinparam. Probe sources are throwaway (scratch, not committed); every claim they support is written out in the tables, so the report stands alone.

“Observed” means: `yes` = the skinparam changed the rendered SVG in the probe; `no` = same diagram without the key looked identical (treated as a no-op); `invalid value` = the probe passed a colour to a numeric/boolean key, so the probe says nothing.

## 2. Summary

| Measure | Count |
|---|---|
| Files containing `skinparam` | 29 |
| Matching lines | 595 |
| Emitting lines (inline + generator) | 454 |
| Distinct keys in statements | 98 |
| Built-in presets | 16 |
| Visual-editor controls bound to a key | 96 |

| Class | Distinct keys | Emitting lines |
|---|---|---|
| a — direct CSS | 85 | 432 |
| b — partial CSS | 3 | 12 |
| c — no CSS | 10 | 10 |
| **total** | **98** | **454** |

The headline for scoping: the great majority of what the studio emits is class **(a)** and can move into a generated `<style>` block mechanically. The class **(c)** residue is small and specific: layout spacing (`nodesep`, `ranksep`, `linetype`), render flags (`dpi`, `monochrome`, `handwritten`, `PackageStyle`) and constructs with no selector (`padding`, abstract-class/enum backgrounds, the hardcoded stereotype font colour).

## 3. Where skinparams enter the product

| # | Surface | Code | Lines | Role |
|---|---|---|---|---|
| 1 | Visual editor → generated text | `frontend/src/lib/styleProperties.ts` | 241–364 | `generateSkinparams()` turns `StyleProperties` (8 sections) into 95 `skinparam` lines. Defaults in `DEFAULT_PROPERTIES` (116–229). |
| 2 | Visual editor save | `frontend/src/components/StyleCreator.tsx` | 9, 177, 192 | Calls the generator for the style text on save; “Code” tab (228–234) edits the same text freely. |
| 3 | Raw paste import | `frontend/src/components/StyleAssistant.tsx` | 46–56, 450–451, 467 | Accepts any pasted `skinparam` / `!option` block and stores it verbatim; only checks that it looks like a block. |
| 4 | Built-in presets | `frontend/src/editor/styleBlocks.ts` | 24–451 | 16 preset blocks, 319 `skinparam` statements; `applyStylePreset()` (453–464) writes one between the `' PlantPad Style: START/END` markers (12–13). |
| 5 | Preset application | `frontend/src/App.tsx`, `frontend/src/components/StyleAssistant.tsx` | App 828–830, Assistant 11, 190 | Preset cards in the style assistant; applying one merges the block into the open file. |
| 6 | Global style at render/export | `backend/app/renderer.py`, `backend/app/export.py` | renderer 106–115, export 57–69 | `global_style` is composed with the class sheet (`style_sheet.py:119`) and inserted on the line after `@startuml`. Built from the saved style `source` / `settings.globalStyleSource`. |
| 7 | Renderer sanitizer | `backend/app/renderer.py` | 19–40 | Rewrites `skinparam handwritten` → `!option handwritten`, drops `skinparam padding`. Render only, not export. |
| 8 | Font alignment | `backend/app/fonts.py` | 19–70 | Rewrites `*FontName` values to installed families before render/export. |
| 9 | Source formatter | `frontend/src/lib/plantumlFormatter.ts` | 1–185 | Parses, normalises, hoists, sorts and dedupes `skinparam` lines. |
| 10 | Editor autocomplete | `frontend/src/editor/plantumlCompletions.ts` | 139–212, 366–371 | Static catalogue of 59 keys plus the `skinparam` keyword snippet. |
| 11 | Snippets / language / template | `frontend/src/editor/plantumlSnippets.ts` (13), `plantumlLanguage.ts` (17), `templates.ts` (379–382) | — | Editor affordances and one diagram template using a `skinparam rectangle { … }` block. |
| 12 | Round-trip preservation | `frontend/src/lib/plantumlParser.ts` (201, 223), `plantumlCodegen.ts` (14, 155) | — | Parser keeps directive lines (incl. `skinparam`) verbatim so visual edits do not drop them. |

Two delivery paths, both relevant: the **global style** (API `global_style` / style `source`, injected server-side) and the **per-file preset** (merged into file text in the browser). A migration that only changes the generator would leave the 16 presets and every pasted style untouched.

## 4. Visual editor: `generateSkinparams()`

Every row is one line of `frontend/src/lib/styleProperties.ts` that emits a statement. `Default` is the value from `DEFAULT_PROPERTIES` (the “Reset” state); `Control` is the Style Studio field bound to it (`StyleCreator.tsx`).

| line | key | field (section) | default | control | class | target / note |
|---|---|---|---|---|---|---|
| 253 | `shadowing` | global.shadowing | `false` | Shadows (Toggle) | a | `root { Shadowing N }` (true→3, false→0) |
| 254 | `backgroundColor` | global.backgroundColor | `#FFFFFF` | Background (Color) | a | `document { BackGroundColor }` |
| 255 | `defaultFontName` | global.fontName | `Arial` | Font (Select) | a | `root { FontName }` |
| 256 | `defaultFontSize` | global.fontSize | `13` | Default font size (Num) | a | `element { FontSize }` |
| 257 | `defaultFontColor` | global.fontColor | `#1F2937` | Default font color (Color) | a | `root { FontColor }` |
| 258 | `ArrowColor` | global.arrowColor | `#374151` | Arrow color (fallback) (Color) | a | `arrow { LineColor }` |
| 259 | `ArrowThickness` | global.arrowThickness | `1` | Arrow thickness (Num) | a | `arrow { LineThickness }` |
| 260 | `ArrowFontColor` | global.arrowFontColor | `#374151` | Arrow font color (Color) | a | `arrow { FontColor }` |
| 261 | `ArrowFontSize` | global.arrowFontSize | `11` | Arrow font size (Num) | a | `arrow { FontSize }` |
| 262 | `roundCorner` | global.roundCorner | `8` | Round corner (Num) | a | `root { RoundCorner }` |
| 263 | `padding` | global.padding | `4` | Padding (Num) | c | Layout padding: the CSS `Padding` property had no effect on root/element/class in the 1.2026.3 probes, and the renderer already drops this skinparam (`renderer.py:26`). |
| 264 | `Nodesep` | global.nodesep | `40` | Node separation (Num) | c | Graphviz node spacing — a layout parameter, absent from both PName and the skinparam→style table. |
| 265 | `Ranksep` | global.ranksep | `40` | Rank separation (Num) | c | Graphviz rank spacing — a layout parameter, no CSS property. |
| 266 | `DefaultBorderColor` | global.defaultBorderColor | `#CBD5E1` | Default border color (Color) | a | `element { LineColor }` |
| 267 | `TitleFontColor` | global.titleFontColor | `#0F172A` | Title font color (Color) | a | `document.title { FontColor }` |
| 268 | `TitleFontSize` | global.titleFontSize | `18` | Title font size (Num) | a | `document.title { FontSize }` |
| 269 | `linetype` | global.lineType | `(blank = omitted)` | Line type (Select) | c | Edge-routing algorithm (ortho/polyline), not a style declaration. |
| 272 | `SequenceParticipantBackgroundColor` | sequence.participantBg | `#E8F4FF` | Participant background (Color) | a | `sequenceDiagram { participant { BackGroundColor } }` |
| 273 | `SequenceParticipantBorderColor` | sequence.participantBorder | `#5B9BD5` | Participant border (Color) | a | `sequenceDiagram { participant { LineColor } }` |
| 274 | `SequenceParticipantFontColor` | sequence.participantFontColor | `#0F172A` | Participant font color (Color) | a | `sequenceDiagram { participant { FontColor } }` |
| 275 | `SequenceActorBackgroundColor` | sequence.actorBg | `#FFF3E0` | Actor background (Color) | a | `sequenceDiagram { actor { BackGroundColor } }` |
| 276 | `SequenceActorBorderColor` | sequence.actorBorder | `#D97706` | Actor border (Color) | a | `sequenceDiagram { actor { LineColor } }` |
| 277 | `SequenceActorFontColor` | sequence.actorFontColor | `#0F172A` | Actor font color (Color) | a | `sequenceDiagram { actor { FontColor } }` |
| 278 | `SequenceArrowColor` | sequence.arrowColor | `#374151` | Arrow color (Color) | a | `sequenceDiagram { arrow { LineColor } }` |
| 279 | `SequenceArrowFontColor` | sequence.arrowFontColor | `#374151` | Arrow font color (Color) | a | `sequenceDiagram { arrow { FontColor } }` |
| 280 | `SequenceArrowFontSize` | sequence.arrowFontSize | `11` | Arrow font size (Num) | a | `sequenceDiagram { arrow { FontSize } }` |
| 281 | `SequenceLifeLineBorderColor` | sequence.lifelineBorder | `#9CA3AF` | Lifeline border (Color) | a | `lifeline { LineColor }` |
| 282 | `SequenceLifeLineBackgroundColor` | sequence.lifelineBackground | `#F3F4F6` | Lifeline background (Color) | a | `activation { BackGroundColor }` |
| 283 | `SequenceGroupBackgroundColor` | sequence.groupBg | `#F3F4F6` | Group background (Color) | a | `groupHeader { BackGroundColor }` |
| 284 | `SequenceGroupBorderColor` | sequence.groupBorder | `#9CA3AF` | Group border (Color) | b | Drives both `group` and `groupHeader` borders; two declarations are required to stay equivalent. |
| 285 | `SequenceGroupHeaderFontColor` | sequence.groupHeaderFontColor | `#0F172A` | Group header font (Color) | a | `groupHeader { FontColor }` |
| 286 | `SequenceDividerBackgroundColor` | sequence.dividerBg | `#E5E7EB` | Divider background (Color) | a | `separator { BackGroundColor }` |
| 287 | `SequenceDividerBorderColor` | sequence.dividerBorder | `#9CA3AF` | Divider border (Color) | a | `separator { LineColor }` |
| 288 | `SequenceBoxBackgroundColor` | sequence.boxBg | `#FFFFFF` | Box background (Color) | a | `box { BackGroundColor }` |
| 289 | `SequenceBoxBorderColor` | sequence.boxBorder | `#D1D5DB` | Box border (Color) | a | `box { LineColor }` |
| 292 | `ClassBackgroundColor` | classdiagram.classBg | `#FFFFF0` | Class background (Color) | a | `element.class { BackGroundColor }` |
| 293 | `ClassBorderColor` | classdiagram.classBorder | `#94A3B8` | Class border (Color) | a | `element.class { LineColor }` |
| 294 | `ClassFontColor` | classdiagram.classFontColor | `#0F172A` | Class font (Color) | a | `element.class.header { FontColor }` |
| 295 | `ClassHeaderBackgroundColor` | classdiagram.classHeaderBg | `#E8E8FF` | Class header background (Color) | a | `classDiagram { class { header { BackGroundColor } } }` |
| 296 | `ClassAttributeFontSize` | classdiagram.classAttributeFontSize | `12` | Attribute font size (Num) | a | `element.class { FontSize }` |
| 297 | `ClassAttributeFontColor` | classdiagram.classAttributeFontColor | `#374151` | Attribute font color (Color) | a | `element.class { FontColor }` |
| 298 | `InterfaceBackgroundColor` | classdiagram.interfaceBg | `#F0FFF0` | Interface background (Color) | a | `interface { BackGroundColor }` |
| 299 | `InterfaceBorderColor` | classdiagram.interfaceBorder | `#10B981` | Interface border (Color) | a | `interface { LineColor }` |
| 300 | `AbstractClassBackgroundColor` | classdiagram.abstractBg | `#FFF0F0` | Abstract background (Color) | c | No selector distinguishes abstract classes (SName has no abstractClass); the skinparam also produced no colour in the probe. |
| 301 | `AbstractClassBorderColor` | classdiagram.abstractBorder | `#94A3B8` | Abstract border (Color) | c | No selector distinguishes abstract classes; the skinparam also produced no colour in the probe. |
| 302 | `EnumBackgroundColor` | classdiagram.enumBg | `#F0F9FF` | Enum background (Color) | c | No enum selector exists (SName has no enum); the skinparam produced no colour in the probe. |
| 303 | `EnumBorderColor` | classdiagram.enumBorder | `#94A3B8` | Enum border (Color) | c | No enum selector exists; the skinparam produced no colour in the probe. |
| 304 | `ClassArrowColor` | classdiagram.arrowColor | `#374151` | Arrow color (Color) | a | `classDiagram { arrow { LineColor } }` |
| 305 | `ClassArrowFontColor` | classdiagram.arrowFontColor | `#374151` | Arrow font color (Color) | a | `classDiagram { arrow { FontColor } }` |
| 306 | `ClassStereotypeFontColor` | — | `—` | none — hardcoded | c | Hardcoded to the literal `automatic` (no UI control); `classDiagram { stereotype { FontColor } }` had no effect in the probe. Drop, do not migrate. |
| 307 | `StereotypeABackgroundColor` | classdiagram.stereotypeABg | `#FFE0B2` | Stereotype A (annotation) (Color) | a | `spotAbstractClass { BackGroundColor }` |
| 308 | `StereotypeCBackgroundColor` | classdiagram.stereotypeCBg | `#FFFFE0` | Stereotype C (class) (Color) | a | `spotClass { BackGroundColor }` |
| 309 | `StereotypeEBackgroundColor` | classdiagram.stereotypeEBg | `#FFE4E1` | Stereotype E (enum) (Color) | a | `spotEnum { BackGroundColor }` |
| 310 | `StereotypeIBackgroundColor` | classdiagram.stereotypeIBg | `#E0F7FA` | Stereotype I (interface) (Color) | a | `spotInterface { BackGroundColor }` |
| 311 | `PackageBackgroundColor` | classdiagram.packageBg | `#FAFAFA` | Package background (Color) | b | One skinparam drives two selectors (`group` and `package`); reproducing it needs two rules, and the `group` half overlaps sequence diagrams. |
| 312 | `PackageBorderColor` | classdiagram.packageBorder | `#94A3B8` | Package border (Color) | b | One skinparam drives two selectors (`group` and `package`); two rules required. |
| 315 | `ActivityBackgroundColor` | activity.bg | `#E8F4FF` | Activity background (Color) | a | `activity { BackGroundColor }` |
| 316 | `ActivityBorderColor` | activity.border | `#5B9BD5` | Activity border (Color) | a | `activity { LineColor }` |
| 317 | `ActivityFontColor` | activity.fontColor | `#0F172A` | Activity font color (Color) | a | `activity { FontColor }` |
| 318 | `ActivityDiamondBackgroundColor` | activity.diamondBg | `#FFF3E0` | Diamond background (Color) | a | `diamond { BackGroundColor }` |
| 319 | `ActivityDiamondBorderColor` | activity.diamondBorder | `#D97706` | Diamond border (Color) | a | `diamond { LineColor }` |
| 320 | `ActivityDiamondFontColor` | activity.diamondFontColor | `#0F172A` | Diamond font color (Color) | a | `diamond { FontColor }` |
| 321 | `ActivityStartColor` | activity.startColor | `#22C55E` | Start color (Color) | a | `circle.start { BackGroundColor }` |
| 322 | `ActivityEndColor` | activity.endColor | `#EF4444` | End color (Color) | a | `activityDiagram { circle { LineColor } }` (end circle) |
| 323 | `ActivityBarColor` | activity.barColor | `#374151` | Bar color (Color) | a | `activityBar { BackGroundColor }` |
| 324 | `ActivityArrowColor` | activity.arrowColor | `#374151` | Arrow color (Color) | a | `activityDiagram { arrow { LineColor } }` |
| 325 | `ActivityArrowFontColor` | activity.arrowFontColor | `#374151` | Arrow font color (Color) | a | `activityDiagram { arrow { FontColor } }` |
| 328 | `ComponentBackgroundColor` | component.componentBg | `#FFFFFF` | Component background (Color) | a | `component { BackGroundColor }` |
| 329 | `ComponentBorderColor` | component.componentBorder | `#5B9BD5` | Component border (Color) | a | `component { LineColor }` |
| 330 | `ComponentFontColor` | component.componentFontColor | `#0F172A` | Component font color (Color) | a | `component { FontColor }` |
| 331 | `ComponentInterfaceBackgroundColor` | component.interfaceBg | `#F0FFF0` | Interface background (Color) | a | `componentDiagram { interface { BackGroundColor } }` |
| 332 | `ComponentInterfaceBorderColor` | component.interfaceBorder | `#10B981` | Interface border (Color) | a | `componentDiagram { interface { LineColor } }` |
| 333 | `DatabaseBackgroundColor` | component.databaseBg | `#FEF3C7` | Database background (Color) | a | `database { BackGroundColor }` |
| 334 | `DatabaseBorderColor` | component.databaseBorder | `#D97706` | Database border (Color) | a | `database { LineColor }` |
| 335 | `CloudBackgroundColor` | component.cloudBg | `#F3F4F6` | Cloud background (Color) | a | `cloud { BackGroundColor }` |
| 336 | `CloudBorderColor` | component.cloudBorder | `#9CA3AF` | Cloud border (Color) | a | `cloud { LineColor }` |
| 337 | `NodeBackgroundColor` | component.nodeBg | `#E0E7FF` | Node background (Color) | a | `node { BackGroundColor }` |
| 338 | `NodeBorderColor` | component.nodeBorder | `#6366F1` | Node border (Color) | a | `node { LineColor }` |
| 339 | `PackageStyle` | component.packageStyle | `(blank = omitted)` | Package style (Select) | c | Selects the package glyph (rectangle/folder/frame/cloud/node) — a structural shape, not a style. |
| 342 | `StateBackgroundColor` | state.stateBg | `#F0F9FF` | State background (Color) | a | `state { BackGroundColor }` |
| 343 | `StateBorderColor` | state.stateBorder | `#0EA5E9` | State border (Color) | a | `state { LineColor }` |
| 344 | `StateFontColor` | state.stateFontColor | `#0F172A` | State font color (Color) | a | `state { FontColor }` |
| 345 | `StateStartColor` | state.startColor | `#22C55E` | Start color (Color) | a | `stateDiagram { circle { BackGroundColor } }` (start circle) |
| 346 | `StateEndColor` | state.endColor | `#EF4444` | End color (Color) | a | `stateDiagram { circle { LineColor } }` (end circle) |
| 347 | `StateArrowColor` | state.arrowColor | `#374151` | Arrow color (Color) | a | `stateDiagram { arrow { LineColor } }` |
| 350 | `UsecaseActorBackgroundColor` | usecase.actorBg | `#FFF3E0` | Actor background (Color) | a | `actor { BackGroundColor }` (global actor selector) |
| 351 | `UsecaseActorBorderColor` | usecase.actorBorder | `#D97706` | Actor border (Color) | a | `actor { LineColor }` (global actor selector) |
| 352 | `UsecaseBackgroundColor` | usecase.usecaseBg | `#E8F4FF` | Use case background (Color) | a | `usecase { BackGroundColor }` |
| 353 | `UsecaseBorderColor` | usecase.usecaseBorder | `#5B9BD5` | Use case border (Color) | a | `usecase { LineColor }` |
| 354 | `UsecaseFontColor` | usecase.usecaseFontColor | `#0F172A` | Use case font (Color) | a | `usecase { FontColor }` |
| 355 | `UsecaseArrowColor` | usecase.arrowColor | `#374151` | Arrow color (Color) | a | `arrow { LineColor }` (document root; no usecase-scoped arrow selector) |
| 358 | `NoteBackgroundColor` | notes.bg | `#FFFFE0` | Note background (Color) | a | `note { BackGroundColor }` |
| 359 | `NoteBorderColor` | notes.border | `#CA8A04` | Note border (Color) | a | `note { LineColor }` |
| 360 | `NoteFontColor` | notes.fontColor | `#374151` | Note font color (Color) | a | `note { FontColor }` |
| 361 | `NoteFontSize` | notes.fontSize | `11` | Note font size (Num) | a | `note { FontSize }` |

`ClassStereotypeFontColor` (line 306) is the one hardcoded literal: `automatic`, no control, no CSS replacement that worked.

## 5. Built-in presets (`STYLE_PRESETS`)

16 presets, 319 statements. Each table is one preset; `line` points into `frontend/src/editor/styleBlocks.ts`. The class column is per key, so repeated keys repeat their class — that is deliberate: it shows which lines of a preset must be ported, kept or dropped.

Preset summary:

| preset | category | lines | distinct keys | class a/b/c keys (distinct) |
|---|---|---|---|---|
| Minimal Light (`minimalLight`) | serious | 27–45 | 15 | 15/0/0 |
| Blueprint (`blueprint`) | serious | 48–68 | 17 | 15/2/0 |
| Corporate (`corporate`) | serious | 71–88 | 14 | 14/0/0 |
| Modern SaaS (`modernSaas`) | stylish | 93–114 | 18 | 16/2/0 |
| Sunset (`sunsetGradient`) | stylish | 117–134 | 14 | 14/0/0 |
| Ocean Mist (`oceanMist`) | stylish | 137–154 | 14 | 14/0/0 |
| Candy Pop (`candy`) | fun | 159–181 | 19 | 19/0/0 |
| Sticky Notes (`sticky`) | fun | 184–203 | 16 | 16/0/0 |
| Dark Technical (`darkTechnical`) | dark | 208–277 | 65 | 62/3/0 |
| Midnight Neon (`midnightNeon`) | dark | 280–308 | 25 | 23/2/0 |
| Matrix Green (`matrixGreen`) | dark | 311–332 | 18 | 18/0/0 |
| Paper Docs (`paperDocs`) | paper | 337–355 | 15 | 15/0/0 |
| Parchment (`parchment`) | paper | 358–377 | 16 | 16/0/0 |
| Homelab Infra (`homelabInfra`) | advanced | 382–405 | 20 | 20/0/0 |
| Graphite (`graphite`) | advanced | 408–428 | 17 | 17/0/0 |
| Forest (`forest`) | advanced | 431–449 | 15 | 15/0/0 |

### Minimal Light (`minimalLight`, serious) — lines 27–45

| line | key | value | class |
|---|---|---|---|
| 31 | `shadowing` | `false` | a |
| 32 | `defaultFontName` | `"IBM Plex Sans"` | a |
| 33 | `defaultFontSize` | `13` | a |
| 34 | `backgroundColor` | `#FFFFFF` | a |
| 35 | `defaultFontColor` | `#1F2937` | a |
| 36 | `ArrowColor` | `#64748B` | a |
| 37 | `DefaultBorderColor` | `#CBD5E1` | a |
| 38 | `roundcorner` | `6` | a |
| 39 | `classBackgroundColor` | `#FFFFFF` | a |
| 40 | `classBorderColor` | `#CBD5E1` | a |
| 41 | `componentBackgroundColor` | `#FFFFFF` | a |
| 42 | `componentBorderColor` | `#CBD5E1` | a |
| 43 | `sequenceParticipantBackgroundColor` | `#FFFFFF` | a |
| 44 | `sequenceParticipantBorderColor` | `#CBD5E1` | a |
| 45 | `SequenceArrowColor` | `#64748B` | a |

### Blueprint (`blueprint`, serious) — lines 48–68

| line | key | value | class |
|---|---|---|---|
| 52 | `shadowing` | `false` | a |
| 53 | `defaultFontName` | `"IBM Plex Sans"` | a |
| 54 | `backgroundColor` | `#F4F9FF` | a |
| 55 | `defaultFontColor` | `#0F2A43` | a |
| 56 | `ArrowColor` | `#2563EB` | a |
| 57 | `DefaultBorderColor` | `#2B6CB0` | a |
| 58 | `classBackgroundColor` | `#EAF4FF` | a |
| 59 | `classBorderColor` | `#2B6CB0` | a |
| 60 | `componentBackgroundColor` | `#EAF4FF` | a |
| 61 | `componentBorderColor` | `#2B6CB0` | a |
| 62 | `nodeBackgroundColor` | `#DBEAFE` | a |
| 63 | `nodeBorderColor` | `#1D4ED8` | a |
| 64 | `packageBackgroundColor` | `#EFF6FF` | b |
| 65 | `packageBorderColor` | `#60A5FA` | b |
| 66 | `SequenceArrowColor` | `#2563EB` | a |
| 67 | `SequenceParticipantBackgroundColor` | `#EAF4FF` | a |
| 68 | `SequenceParticipantBorderColor` | `#2B6CB0` | a |

### Corporate (`corporate`, serious) — lines 71–88

| line | key | value | class |
|---|---|---|---|
| 75 | `shadowing` | `false` | a |
| 76 | `defaultFontName` | `"Helvetica"` | a |
| 77 | `defaultFontSize` | `12` | a |
| 78 | `backgroundColor` | `#FFFFFF` | a |
| 79 | `defaultFontColor` | `#111111` | a |
| 80 | `ArrowColor` | `#555555` | a |
| 81 | `DefaultBorderColor` | `#888888` | a |
| 82 | `classBackgroundColor` | `#F5F5F5` | a |
| 83 | `classBorderColor` | `#444444` | a |
| 84 | `componentBackgroundColor` | `#F5F5F5` | a |
| 85 | `componentBorderColor` | `#444444` | a |
| 86 | `SequenceArrowColor` | `#555555` | a |
| 87 | `SequenceParticipantBackgroundColor` | `#ECECEC` | a |
| 88 | `SequenceParticipantBorderColor` | `#444444` | a |

### Modern SaaS (`modernSaas`, stylish) — lines 93–114

| line | key | value | class |
|---|---|---|---|
| 97 | `shadowing` | `false` | a |
| 98 | `roundcorner` | `12` | a |
| 99 | `defaultFontName` | `"Inter"` | a |
| 100 | `backgroundColor` | `#F8FAFC` | a |
| 101 | `defaultFontColor` | `#1E293B` | a |
| 102 | `ArrowColor` | `#7C3AED` | a |
| 103 | `DefaultBorderColor` | `#DDD6FE` | a |
| 104 | `classBackgroundColor` | `#FFFFFF` | a |
| 105 | `classBorderColor` | `#DDD6FE` | a |
| 106 | `componentBackgroundColor` | `#FFFFFF` | a |
| 107 | `componentBorderColor` | `#A78BFA` | a |
| 108 | `nodeBackgroundColor` | `#F1F5F9` | a |
| 109 | `nodeBorderColor` | `#818CF8` | a |
| 110 | `packageBackgroundColor` | `#FFFFFF` | b |
| 111 | `packageBorderColor` | `#CBD5E1` | b |
| 112 | `SequenceArrowColor` | `#7C3AED` | a |
| 113 | `SequenceParticipantBackgroundColor` | `#F5F3FF` | a |
| 114 | `SequenceParticipantBorderColor` | `#A78BFA` | a |

### Sunset (`sunsetGradient`, stylish) — lines 117–134

| line | key | value | class |
|---|---|---|---|
| 121 | `shadowing` | `true` | a |
| 122 | `roundcorner` | `14` | a |
| 123 | `defaultFontName` | `"Inter"` | a |
| 124 | `backgroundColor` | `#FFF7ED` | a |
| 125 | `defaultFontColor` | `#7C2D12` | a |
| 126 | `ArrowColor` | `#EA580C` | a |
| 127 | `DefaultBorderColor` | `#FB923C` | a |
| 128 | `classBackgroundColor` | `#FFEDD5` | a |
| 129 | `classBorderColor` | `#F97316` | a |
| 130 | `componentBackgroundColor` | `#FFEDD5` | a |
| 131 | `componentBorderColor` | `#F97316` | a |
| 132 | `SequenceArrowColor` | `#EA580C` | a |
| 133 | `SequenceParticipantBackgroundColor` | `#FFEDD5` | a |
| 134 | `SequenceParticipantBorderColor` | `#F97316` | a |

### Ocean Mist (`oceanMist`, stylish) — lines 137–154

| line | key | value | class |
|---|---|---|---|
| 141 | `shadowing` | `false` | a |
| 142 | `roundcorner` | `10` | a |
| 143 | `defaultFontName` | `"Inter"` | a |
| 144 | `backgroundColor` | `#ECFEFF` | a |
| 145 | `defaultFontColor` | `#134E4A` | a |
| 146 | `ArrowColor` | `#0D9488` | a |
| 147 | `DefaultBorderColor` | `#5EEAD4` | a |
| 148 | `classBackgroundColor` | `#FFFFFF` | a |
| 149 | `classBorderColor` | `#14B8A6` | a |
| 150 | `componentBackgroundColor` | `#F0FDFA` | a |
| 151 | `componentBorderColor` | `#14B8A6` | a |
| 152 | `SequenceArrowColor` | `#0D9488` | a |
| 153 | `SequenceParticipantBackgroundColor` | `#CCFBF1` | a |
| 154 | `SequenceParticipantBorderColor` | `#14B8A6` | a |

### Candy Pop (`candy`, fun) — lines 159–181

| line | key | value | class |
|---|---|---|---|
| 163 | `shadowing` | `true` | a |
| 164 | `roundcorner` | `16` | a |
| 165 | `defaultFontName` | `"Comic Sans MS"` | a |
| 166 | `defaultFontSize` | `13` | a |
| 167 | `backgroundColor` | `#FDF4FF` | a |
| 168 | `defaultFontColor` | `#6B21A8` | a |
| 169 | `ArrowColor` | `#D946EF` | a |
| 170 | `DefaultBorderColor` | `#F0ABFC` | a |
| 171 | `classBackgroundColor` | `#FAE8FF` | a |
| 172 | `classBorderColor` | `#C026D3` | a |
| 173 | `componentBackgroundColor` | `#FAE8FF` | a |
| 174 | `componentBorderColor` | `#D946EF` | a |
| 175 | `noteBackgroundColor` | `#FEF3C7` | a |
| 176 | `noteBorderColor` | `#F59E0B` | a |
| 177 | `SequenceArrowColor` | `#D946EF` | a |
| 178 | `SequenceParticipantBackgroundColor` | `#FAE8FF` | a |
| 179 | `SequenceParticipantBorderColor` | `#C026D3` | a |
| 180 | `ActivityBackgroundColor` | `#FCE7F3` | a |
| 181 | `ActivityBorderColor` | `#DB2777` | a |

### Sticky Notes (`sticky`, fun) — lines 184–203

| line | key | value | class |
|---|---|---|---|
| 188 | `shadowing` | `true` | a |
| 189 | `roundcorner` | `4` | a |
| 190 | `defaultFontName` | `"Comic Sans MS"` | a |
| 191 | `backgroundColor` | `#FFFBEB` | a |
| 192 | `defaultFontColor` | `#422006` | a |
| 193 | `ArrowColor` | `#92400E` | a |
| 194 | `DefaultBorderColor` | `#D97706` | a |
| 195 | `classBackgroundColor` | `#FEF3C7` | a |
| 196 | `classBorderColor` | `#D97706` | a |
| 197 | `componentBackgroundColor` | `#FEF3C7` | a |
| 198 | `componentBorderColor` | `#D97706` | a |
| 199 | `noteBackgroundColor` | `#FDE68A` | a |
| 200 | `noteBorderColor` | `#B45309` | a |
| 201 | `SequenceArrowColor` | `#92400E` | a |
| 202 | `SequenceParticipantBackgroundColor` | `#FEF3C7` | a |
| 203 | `SequenceParticipantBorderColor` | `#D97706` | a |

### Dark Technical (`darkTechnical`, dark) — lines 208–277

| line | key | value | class |
|---|---|---|---|
| 212 | `shadowing` | `false` | a |
| 213 | `defaultFontName` | `"IBM Plex Sans"` | a |
| 214 | `backgroundColor` | `#0B1120` | a |
| 215 | `defaultFontColor` | `#E5EDF7` | a |
| 216 | `ArrowColor` | `#38BDF8` | a |
| 217 | `ArrowFontColor` | `#E5EDF7` | a |
| 218 | `TitleFontColor` | `#E5EDF7` | a |
| 219 | `DefaultBorderColor` | `#334155` | a |
| 220 | `DefaultFontColor` | `#E5EDF7` | a |
| 221 | `classBackgroundColor` | `#111827` | a |
| 222 | `classBorderColor` | `#38BDF8` | a |
| 223 | `classHeaderBackgroundColor` | `#1E293B` | a |
| 224 | `ClassFontColor` | `#E5EDF7` | a |
| 225 | `ClassAttributeFontColor` | `#CBD5E1` | a |
| 226 | `componentBackgroundColor` | `#111827` | a |
| 227 | `componentBorderColor` | `#38BDF8` | a |
| 228 | `ComponentFontColor` | `#E5EDF7` | a |
| 229 | `nodeBackgroundColor` | `#111827` | a |
| 230 | `nodeBorderColor` | `#60A5FA` | a |
| 231 | `databaseBackgroundColor` | `#182235` | a |
| 232 | `databaseBorderColor` | `#A78BFA` | a |
| 233 | `cloudBackgroundColor` | `#1E293B` | a |
| 234 | `cloudBorderColor` | `#38BDF8` | a |
| 235 | `packageBackgroundColor` | `#0F172A` | b |
| 236 | `packageBorderColor` | `#475569` | b |
| 237 | `interfaceBackgroundColor` | `#064E3B` | a |
| 238 | `interfaceBorderColor` | `#34D399` | a |
| 239 | `noteBackgroundColor` | `#1E293B` | a |
| 240 | `noteBorderColor` | `#FBBF24` | a |
| 241 | `NoteFontColor` | `#FEF3C7` | a |
| 242 | `SequenceArrowColor` | `#38BDF8` | a |
| 243 | `SequenceArrowFontColor` | `#E5EDF7` | a |
| 244 | `SequenceParticipantBackgroundColor` | `#111827` | a |
| 245 | `SequenceParticipantBorderColor` | `#38BDF8` | a |
| 246 | `SequenceParticipantFontColor` | `#E5EDF7` | a |
| 247 | `SequenceActorBackgroundColor` | `#1E293B` | a |
| 248 | `SequenceActorBorderColor` | `#38BDF8` | a |
| 249 | `SequenceActorFontColor` | `#E5EDF7` | a |
| 250 | `SequenceLifeLineBorderColor` | `#475569` | a |
| 251 | `SequenceGroupBackgroundColor` | `#1E293B` | a |
| 252 | `SequenceGroupBorderColor` | `#475569` | b |
| 253 | `SequenceGroupHeaderFontColor` | `#E5EDF7` | a |
| 254 | `SequenceDividerBackgroundColor` | `#1E293B` | a |
| 255 | `SequenceDividerBorderColor` | `#475569` | a |
| 256 | `SequenceBoxBackgroundColor` | `#0F172A` | a |
| 257 | `SequenceBoxBorderColor` | `#475569` | a |
| 258 | `ActivityBackgroundColor` | `#1E293B` | a |
| 259 | `ActivityBorderColor` | `#38BDF8` | a |
| 260 | `ActivityFontColor` | `#E5EDF7` | a |
| 261 | `ActivityDiamondBackgroundColor` | `#1E293B` | a |
| 262 | `ActivityDiamondBorderColor` | `#FBBF24` | a |
| 263 | `ActivityDiamondFontColor` | `#E5EDF7` | a |
| 264 | `ActivityArrowColor` | `#38BDF8` | a |
| 265 | `ActivityStartColor` | `#22C55E` | a |
| 266 | `ActivityEndColor` | `#EF4444` | a |
| 267 | `ActivityBarColor` | `#475569` | a |
| 268 | `StateBackgroundColor` | `#1E293B` | a |
| 269 | `StateBorderColor` | `#38BDF8` | a |
| 270 | `StateFontColor` | `#E5EDF7` | a |
| 271 | `StateArrowColor` | `#38BDF8` | a |
| 272 | `UsecaseBackgroundColor` | `#1E293B` | a |
| 273 | `UsecaseBorderColor` | `#38BDF8` | a |
| 274 | `UsecaseFontColor` | `#E5EDF7` | a |
| 275 | `UsecaseActorBackgroundColor` | `#1E293B` | a |
| 276 | `UsecaseActorBorderColor` | `#38BDF8` | a |
| 277 | `UsecaseArrowColor` | `#38BDF8` | a |

### Midnight Neon (`midnightNeon`, dark) — lines 280–308

| line | key | value | class |
|---|---|---|---|
| 284 | `shadowing` | `false` | a |
| 285 | `defaultFontName` | `"JetBrains Mono"` | a |
| 286 | `backgroundColor` | `#050816` | a |
| 287 | `defaultFontColor` | `#F5F3FF` | a |
| 288 | `ArrowColor` | `#F472B6` | a |
| 289 | `ArrowFontColor` | `#F5F3FF` | a |
| 290 | `DefaultBorderColor` | `#1E1B4B` | a |
| 291 | `classBackgroundColor` | `#0F172A` | a |
| 292 | `classBorderColor` | `#F472B6` | a |
| 293 | `classHeaderBackgroundColor` | `#1E1B4B` | a |
| 294 | `componentBackgroundColor` | `#0F172A` | a |
| 295 | `componentBorderColor` | `#22D3EE` | a |
| 296 | `nodeBackgroundColor` | `#0F172A` | a |
| 297 | `nodeBorderColor` | `#C084FC` | a |
| 298 | `packageBackgroundColor` | `#0B0F2A` | b |
| 299 | `packageBorderColor` | `#4338CA` | b |
| 300 | `SequenceArrowColor` | `#F472B6` | a |
| 301 | `SequenceArrowFontColor` | `#F5F3FF` | a |
| 302 | `SequenceParticipantBackgroundColor` | `#0F172A` | a |
| 303 | `SequenceParticipantBorderColor` | `#22D3EE` | a |
| 304 | `SequenceParticipantFontColor` | `#F5F3FF` | a |
| 305 | `SequenceLifeLineBorderColor` | `#4338CA` | a |
| 306 | `NoteBackgroundColor` | `#1E1B4B` | a |
| 307 | `NoteBorderColor` | `#C084FC` | a |
| 308 | `NoteFontColor` | `#F5F3FF` | a |

### Matrix Green (`matrixGreen`, dark) — lines 311–332

| line | key | value | class |
|---|---|---|---|
| 315 | `shadowing` | `false` | a |
| 316 | `defaultFontName` | `"Courier New"` | a |
| 317 | `backgroundColor` | `#000000` | a |
| 318 | `defaultFontColor` | `#22FF55` | a |
| 319 | `ArrowColor` | `#22FF55` | a |
| 320 | `DefaultBorderColor` | `#22FF55` | a |
| 321 | `classBackgroundColor` | `#001500` | a |
| 322 | `classBorderColor` | `#22FF55` | a |
| 323 | `classHeaderBackgroundColor` | `#002A00` | a |
| 324 | `componentBackgroundColor` | `#001500` | a |
| 325 | `componentBorderColor` | `#22FF55` | a |
| 326 | `SequenceArrowColor` | `#22FF55` | a |
| 327 | `SequenceParticipantBackgroundColor` | `#001500` | a |
| 328 | `SequenceParticipantBorderColor` | `#22FF55` | a |
| 329 | `SequenceParticipantFontColor` | `#22FF55` | a |
| 330 | `SequenceLifeLineBorderColor` | `#1A8033` | a |
| 331 | `ClassFontColor` | `#22FF55` | a |
| 332 | `ComponentFontColor` | `#22FF55` | a |

### Paper Docs (`paperDocs`, paper) — lines 337–355

| line | key | value | class |
|---|---|---|---|
| 341 | `shadowing` | `false` | a |
| 342 | `defaultFontName` | `"Georgia"` | a |
| 343 | `backgroundColor` | `#FFF8E7` | a |
| 344 | `defaultFontColor` | `#2B2720` | a |
| 345 | `ArrowColor` | `#776845` | a |
| 346 | `DefaultBorderColor` | `#B89E52` | a |
| 347 | `classBackgroundColor` | `#FFFDF4` | a |
| 348 | `classBorderColor` | `#B89E52` | a |
| 349 | `componentBackgroundColor` | `#FFFDF4` | a |
| 350 | `componentBorderColor` | `#B89E52` | a |
| 351 | `noteBackgroundColor` | `#FFF3C4` | a |
| 352 | `noteBorderColor` | `#D6A700` | a |
| 353 | `SequenceArrowColor` | `#776845` | a |
| 354 | `SequenceParticipantBackgroundColor` | `#FFFDF4` | a |
| 355 | `SequenceParticipantBorderColor` | `#B89E52` | a |

### Parchment (`parchment`, paper) — lines 358–377

| line | key | value | class |
|---|---|---|---|
| 362 | `shadowing` | `true` | a |
| 363 | `defaultFontName` | `"Garamond"` | a |
| 364 | `roundcorner` | `4` | a |
| 365 | `backgroundColor` | `#F1E4C9` | a |
| 366 | `defaultFontColor` | `#3B2A18` | a |
| 367 | `ArrowColor` | `#6B4A2B` | a |
| 368 | `DefaultBorderColor` | `#8A6437` | a |
| 369 | `classBackgroundColor` | `#FBEFD2` | a |
| 370 | `classBorderColor` | `#8A6437` | a |
| 371 | `componentBackgroundColor` | `#FBEFD2` | a |
| 372 | `componentBorderColor` | `#8A6437` | a |
| 373 | `noteBackgroundColor` | `#F6DEA7` | a |
| 374 | `noteBorderColor` | `#8A6437` | a |
| 375 | `SequenceArrowColor` | `#6B4A2B` | a |
| 376 | `SequenceParticipantBackgroundColor` | `#FBEFD2` | a |
| 377 | `SequenceParticipantBorderColor` | `#8A6437` | a |

### Homelab Infra (`homelabInfra`, advanced) — lines 382–405

| line | key | value | class |
|---|---|---|---|
| 386 | `shadowing` | `false` | a |
| 387 | `defaultFontName` | `"IBM Plex Sans"` | a |
| 388 | `backgroundColor` | `#0F172A` | a |
| 389 | `defaultFontColor` | `#E2E8F0` | a |
| 390 | `ArrowColor` | `#22D3EE` | a |
| 391 | `DefaultBorderColor` | `#475569` | a |
| 392 | `cloudBackgroundColor` | `#1E3A8A` | a |
| 393 | `cloudBorderColor` | `#60A5FA` | a |
| 394 | `nodeBackgroundColor` | `#172554` | a |
| 395 | `nodeBorderColor` | `#38BDF8` | a |
| 396 | `componentBackgroundColor` | `#1E293B` | a |
| 397 | `componentBorderColor` | `#2DD4BF` | a |
| 398 | `databaseBackgroundColor` | `#312E81` | a |
| 399 | `databaseBorderColor` | `#A78BFA` | a |
| 400 | `queueBackgroundColor` | `#064E3B` | a |
| 401 | `queueBorderColor` | `#34D399` | a |
| 402 | `SequenceArrowColor` | `#22D3EE` | a |
| 403 | `SequenceParticipantBackgroundColor` | `#1E293B` | a |
| 404 | `SequenceParticipantBorderColor` | `#2DD4BF` | a |
| 405 | `SequenceParticipantFontColor` | `#E2E8F0` | a |

### Graphite (`graphite`, advanced) — lines 408–428

| line | key | value | class |
|---|---|---|---|
| 412 | `shadowing` | `false` | a |
| 413 | `roundcorner` | `6` | a |
| 414 | `defaultFontName` | `"IBM Plex Sans"` | a |
| 415 | `backgroundColor` | `#F7F7F8` | a |
| 416 | `defaultFontColor` | `#18181B` | a |
| 417 | `ArrowColor` | `#27272A` | a |
| 418 | `ArrowThickness` | `1.5` | a |
| 419 | `DefaultBorderColor` | `#71717A` | a |
| 420 | `classBackgroundColor` | `#FFFFFF` | a |
| 421 | `classBorderColor` | `#52525B` | a |
| 422 | `classHeaderBackgroundColor` | `#E4E4E7` | a |
| 423 | `componentBackgroundColor` | `#FFFFFF` | a |
| 424 | `componentBorderColor` | `#52525B` | a |
| 425 | `SequenceArrowColor` | `#27272A` | a |
| 426 | `SequenceParticipantBackgroundColor` | `#FAFAFA` | a |
| 427 | `SequenceParticipantBorderColor` | `#52525B` | a |
| 428 | `SequenceLifeLineBorderColor` | `#A1A1AA` | a |

### Forest (`forest`, advanced) — lines 431–449

| line | key | value | class |
|---|---|---|---|
| 435 | `shadowing` | `false` | a |
| 436 | `defaultFontName` | `"Inter"` | a |
| 437 | `backgroundColor` | `#F5F3EE` | a |
| 438 | `defaultFontColor` | `#1F2937` | a |
| 439 | `ArrowColor` | `#166534` | a |
| 440 | `DefaultBorderColor` | `#15803D` | a |
| 441 | `classBackgroundColor` | `#ECFCCB` | a |
| 442 | `classBorderColor` | `#15803D` | a |
| 443 | `componentBackgroundColor` | `#DCFCE7` | a |
| 444 | `componentBorderColor` | `#15803D` | a |
| 445 | `nodeBackgroundColor` | `#BBF7D0` | a |
| 446 | `nodeBorderColor` | `#16A34A` | a |
| 447 | `SequenceArrowColor` | `#166534` | a |
| 448 | `SequenceParticipantBackgroundColor` | `#DCFCE7` | a |
| 449 | `SequenceParticipantBorderColor` | `#15803D` | a |

## 6. Other code references

These lines do not emit a diagram statement themselves (except the generator rows above), but they parse, rewrite, offer or preserve skinparam text. `a/b/c` is not applicable here — what matters for the migration is the role.

| file | lines | what it does | migration impact |
|---|---|---|---|
| `frontend/src/lib/plantumlFormatter.ts` | 1, 11, 12, 20, 23, 34, 36, 47–51, 60, 69, 78, 91, 126–128, 142–143, 149–161, 181–185 | Tokenises `skinparam` lines into `{skinKey, skinValue}`, hoists them above the body, dedupes (last write wins), sorts by key, re-emits the block. | Formatting skill; still useful for CSS-syntax input only if re-implemented. `App.tsx:496` surfaces the dedupe count. |
| `frontend/src/components/StyleAssistant.tsx` | 46, 54, 55, 56, 450, 451, 467 | Raw paste import: validates that the text mentions `skinparam`, `!option` or `!include`, otherwise stores it verbatim. | Must keep accepting legacy text after migration; it is a bypass around the visual editor. |
| `frontend/src/editor/plantumlCompletions.ts` | 139, 140, 212, 366, 367, 368, 371 | Catalogue of 59 skinparam keys (140–211) and the `skinparam` keyword snippet; completion context after `skinparam `. | Replace with CSS property/selector completions; catalogue is editor-only and has no runtime effect. |
| `frontend/src/lib/plantumlParser.ts` | 201, 223 | Regex `PRESERVE_LINE_RE` treats `skinparam` as a preserved directive so a visual round-trip does not drop it. | Keep while legacy styles exist; CSS `<style>` blocks need the same preserve treatment. |
| `frontend/src/lib/plantumlCodegen.ts` | 14, 155 | Documents precedence (inline colour > class > skinparam) and emits preserved directives after `@startuml`. | Precedence statement stays true; update the comment when skinparams leave. |
| `frontend/src/editor/templates.ts` | 379 | `deployment-cloud` template opens a `skinparam rectangle { BackgroundColor #EEF2FF; BorderColor #6366F1 }` block (379–382). | Block form; one template to port. |
| `frontend/src/editor/plantumlSnippets.ts` | 13 | `skinparam` snippet; inserts `skinparam ${1:classFontName} ${2:Arial}`. | Replace with a `<style>` snippet. |
| `frontend/src/editor/plantumlLanguage.ts` | 17 | `skinparam` listed as a language keyword for highlighting. | Keep (legacy syntax still parses) or add `<style>` highlighting. |
| `frontend/src/App.tsx` | 496 | Status-bar message “N dup skinparams removed” from the formatter stats. | Follows the formatter. |
| `frontend/src/components/StyleCreator.tsx` | 9, 177 | Imports and calls `generateSkinparams()` to build `styleSource`. | Single call site to swap for the CSS generator. |
| `backend/app/renderer.py` | 17–40 | Sanitises deprecated skinparams before rendering: `handwritten` → `!option handwritten`, drops `padding`. | Removal target once presets stop emitting them; note it does **not** run on export (existing parity gap, `docs/class-based-styles.md:73`). |
| `backend/app/fonts.py` | 19–70 | `_FONT_SKINPARAM_RE` rewrites `*FontName` values to installed font families on render and export. | Must learn to rewrite `<style>` font names too, or fonts will diverge after migration. |

## 7. Tests and fixtures

| file | lines | what the test pins |
|---|---|---|
| `backend/tests/test_style_classes_e2e.py` | 11, 79–80, 99–124, 148–156, 161, 175, 218, 350 | Render path: a style `source` of `skinparam …` is injected and the deprecated-key rewrite still runs; asserts the written file keeps the style text byte-for-byte. |
| `backend/tests/test_fonts.py` | 52–56, 62–63, 68–73, 80, 93, 100–101, 111, 123, 140 | Font-name skinparam rewriting: matching, quoting, case-insensitivity, and that other skinparams/lines are untouched. |
| `backend/tests/test_renderer.py` | 97, 119, 242, 263, 280 | Global style injection around `@startuml` and legacy `skinparam monochrome` / `shadowing` handling. |
| `backend/tests/test_styles.py` | 2, 17, 179 | Style CRUD stores and returns `source` verbatim; legacy source with CRLF/tabs. |
| `backend/tests/test_style_sheet.py` | 68, 76 | Legacy skinparam source is preserved when class styles are composed. |
| `frontend/src/lib/styleClassEditor.test.ts` | 18, 127 | Style block markers plus a `skinparam shadowing false` payload survive extraction. |

Fixtures: `docs/repro/pdf-text-overflow/*.puml` (7 files, 31 statements) reproduce the PDF font/overflow investigation; they are inputs to manual repro, not product code.

## 8. Documentation references

| file | lines | context |
|---|---|---|
| `README.md` | 73, 102 | Architecture note (“sanitizer for deprecated skinparams”) and feature note on `handwritten`/`padding` rewriting. |
| `docs/class-based-styles.md` | 13, 44–45, 73–74, 95, 97, 121, 136, 211, 366, 382, 442, 480, 614, 677, 721 | Design spec for class-based styles; states that `source` remains “the legacy skinparam text” and that presets are untouched. §2.2 documents the sanitizer gap. |
| `docs/style-classes-guide.md` | 15–17, 43, 70, 109, 139, 154, 215, 239–242 | User guide: before/after examples (skinparam → class), migration steps that still mention leaving global skinparams in place. |
| `docs/pdf-export-text-overflow.md` | 249, 292, 338 | Font investigation: preset font names and the `*FontName` rewrite. |

## 9. Findings that affect the migration

1. **Most of the surface is mechanical.** 85 of 98 distinct keys are class (a); the generator is a flat list of colour/size fields.
2. **Class (c) is small and identifiable**: AbstractClassBackgroundColor, AbstractClassBorderColor, ClassStereotypeFontColor, EnumBackgroundColor, EnumBorderColor, Nodesep, PackageStyle, Ranksep, linetype, padding. None of these can be reproduced by a `<style>` declaration; the mapping spec has to decide per key whether to keep it as a skinparam or drop it.
3. **A few preset keys are no-ops in 1.2026.3.** Colour probes produced no change for `AbstractClassBackgroundColor`, `AbstractClassBorderColor`, `EnumBackgroundColor`, `EnumBorderColor`, `DefaultBorderColor`, `UsecaseActorBackgroundColor`, `UsecaseActorBorderColor`, `StateStartColor` and `StateEndColor`. They cost nothing but they also do nothing; the migration can drop them rather than port them. (Where a CSS selector was verified — `DefaultBorderColor`, `State*`, `UsecaseActor*` — the class is (a) because the CSS replacement exists.)
4. **`padding` is a trap.** The visual editor exposes a Padding control (`StyleCreator.tsx:260`) and the generator emits `skinparam padding` (`styleProperties.ts:263`), but the renderer strips it (`renderer.py:26`) and the CSS `Padding` property had no layout effect in probes. Users can set it and nothing happens.
5. **Presets are the bulk of the occurrences** — 319 of 359 inline statements, all 16 blocks between 14 and 66 lines. Any migration that starts with the generator will miss 89% of the skinparam text in the product.
6. **Sequence styling relies on keys outside PlantUML's own conversion table** but the scoped CSS selectors work (`sequenceDiagram { participant | actor | arrow { … } }`, verified), so sequence presets port cleanly.
7. **Two delivery paths** — global style (server injection) and per-file preset (browser merge). Both must be migrated; `docs/class-based-styles.md:442` explicitly leaves presets untouched today.
8. **Font rewriting is skinparam-shaped.** `fonts.py` only matches `skinparam … FontName`; once styles are emitted as `<style>` declarations, unresolved fonts return unless that path learns the CSS form.
9. **Autocomplete advertises skinparams.** 59 keys are offered by the editor (`plantumlCompletions.ts:140–211`), including ones no preset uses. It is the only place users are taught the syntax, so it has to change with the migration or the product will keep teaching the old model.

## Appendix A — key rollup

`Lines` counts emitting lines (presets, fixtures, docs snippets, tests, template) plus the generator template line. `Observed` is the pinned-jar probe: `yes`, `no`, or `invalid value` when the key is not colour-valued.

| key | class | lines | files | target selector (a) / justification (b, c) | observed |
|---|---|---|---|---|---|
| `ActivityArrowColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `activityDiagram { arrow { LineColor } }` | yes |
| `ActivityArrowFontColor` | a | 1 | styleProperties.ts | `activityDiagram { arrow { FontColor } }` | yes |
| `ActivityBackgroundColor` | a | 3 | styleBlocks.ts, styleProperties.ts | `activity { BackGroundColor }` | yes |
| `ActivityBarColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `activityBar { BackGroundColor }` | yes |
| `ActivityBorderColor` | a | 3 | styleBlocks.ts, styleProperties.ts | `activity { LineColor }` | yes |
| `ActivityDiamondBackgroundColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `diamond { BackGroundColor }` | yes |
| `ActivityDiamondBorderColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `diamond { LineColor }` | yes |
| `ActivityDiamondFontColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `diamond { FontColor }` | yes |
| `ActivityEndColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `activityDiagram { circle { LineColor } }` (end circle) | no |
| `ActivityFontColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `activity { FontColor }` | yes |
| `ActivityStartColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `circle.start { BackGroundColor }` | yes |
| `ArrowColor` | a | 19 | activity-mono-courier.puml, class-paper-serif.puml, styleBlocks.ts, styleProperties.ts | `arrow { LineColor }` | yes |
| `ArrowFontColor` | a | 3 | styleBlocks.ts, styleProperties.ts | `arrow { FontColor }` | no |
| `ArrowFontSize` | a | 1 | styleProperties.ts | `arrow { FontSize }` | invalid value |
| `ArrowThickness` | a | 2 | styleBlocks.ts, styleProperties.ts | `arrow { LineThickness }` | invalid value |
| `backgroundColor` | a | 20 | activity-mono-courier.puml, class-mono-courier.puml, class-paper-serif.puml, styleBlocks.ts, styleProperties.ts | `document { BackGroundColor }` | yes |
| `ClassArrowColor` | a | 1 | styleProperties.ts | `classDiagram { arrow { LineColor } }` | yes |
| `ClassArrowFontColor` | a | 1 | styleProperties.ts | `classDiagram { arrow { FontColor } }` | yes |
| `ClassAttributeFontColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `element.class { FontColor }` | yes |
| `ClassAttributeFontSize` | a | 1 | styleProperties.ts | `element.class { FontSize }` | invalid value |
| `ClassBackgroundColor` | a | 20 | class-based-styles.md, class-mono-courier.puml, class-paper-serif.puml, style-classes-guide.md, styleBlocks.ts, styleProperties.ts | `element.class { BackGroundColor }` | yes |
| `ClassBorderColor` | a | 20 | activity-mono-courier.puml, class-mono-courier.puml, class-paper-serif.puml, style-classes-guide.md, styleBlocks.ts, styleProperties.ts | `element.class { LineColor }` | yes |
| `ClassFontColor` | a | 3 | styleBlocks.ts, styleProperties.ts | `element.class.header { FontColor }` | yes |
| `ClassHeaderBackgroundColor` | a | 5 | styleBlocks.ts, styleProperties.ts | `classDiagram { class { header { BackGroundColor } } }` | yes |
| `CloudBackgroundColor` | a | 3 | styleBlocks.ts, styleProperties.ts | `cloud { BackGroundColor }` | yes |
| `CloudBorderColor` | a | 3 | styleBlocks.ts, styleProperties.ts | `cloud { LineColor }` | yes |
| `ComponentBackgroundColor` | a | 18 | class-paper-serif.puml, styleBlocks.ts, styleProperties.ts | `component { BackGroundColor }` | yes |
| `ComponentBorderColor` | a | 18 | class-paper-serif.puml, styleBlocks.ts, styleProperties.ts | `component { LineColor }` | yes |
| `ComponentFontColor` | a | 3 | styleBlocks.ts, styleProperties.ts | `component { FontColor }` | yes |
| `ComponentInterfaceBackgroundColor` | a | 1 | styleProperties.ts | `componentDiagram { interface { BackGroundColor } }` | no |
| `ComponentInterfaceBorderColor` | a | 1 | styleProperties.ts | `componentDiagram { interface { LineColor } }` | no |
| `DatabaseBackgroundColor` | a | 3 | styleBlocks.ts, styleProperties.ts | `database { BackGroundColor }` | yes |
| `DatabaseBorderColor` | a | 3 | styleBlocks.ts, styleProperties.ts | `database { LineColor }` | yes |
| `DefaultBorderColor` | a | 20 | activity-mono-courier.puml, class-mono-courier.puml, class-paper-serif.puml, styleBlocks.ts, styleProperties.ts | `element { LineColor }` | no |
| `defaultFontColor` | a | 21 | activity-mono-courier.puml, class-mono-courier.puml, class-paper-serif.puml, styleBlocks.ts, styleProperties.ts | `root { FontColor }` | yes |
| `defaultFontName` | a | 20 | activity-mono-courier.puml, class-mono-courier.puml, class-paper-serif.puml, styleBlocks.ts, styleProperties.ts | `root { FontName }` | yes |
| `defaultFontSize` | a | 4 | styleBlocks.ts, styleProperties.ts | `element { FontSize }` | invalid value |
| `InterfaceBackgroundColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `interface { BackGroundColor }` | yes |
| `InterfaceBorderColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `interface { LineColor }` | yes |
| `NodeBackgroundColor` | a | 7 | styleBlocks.ts, styleProperties.ts | `node { BackGroundColor }` | yes |
| `NodeBorderColor` | a | 7 | styleBlocks.ts, styleProperties.ts | `node { LineColor }` | yes |
| `NoteBackgroundColor` | a | 8 | class-paper-serif.puml, styleBlocks.ts, styleProperties.ts | `note { BackGroundColor }` | yes |
| `NoteBorderColor` | a | 8 | class-paper-serif.puml, styleBlocks.ts, styleProperties.ts | `note { LineColor }` | yes |
| `NoteFontColor` | a | 3 | styleBlocks.ts, styleProperties.ts | `note { FontColor }` | yes |
| `NoteFontSize` | a | 1 | styleProperties.ts | `note { FontSize }` | invalid value |
| `queueBackgroundColor` | a | 1 | styleBlocks.ts | `queue { BackGroundColor }` | yes |
| `queueBorderColor` | a | 1 | styleBlocks.ts | `queue { LineColor }` | yes |
| `rectangle` | a | 1 | templates.ts | `rectangle { BackGroundColor / LineColor }` (block form) | — |
| `roundCorner` | a | 9 | styleBlocks.ts, styleProperties.ts | `root { RoundCorner }` | invalid value |
| `SequenceActorBackgroundColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `sequenceDiagram { actor { BackGroundColor } }` | yes |
| `SequenceActorBorderColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `sequenceDiagram { actor { LineColor } }` | yes |
| `SequenceActorFontColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `sequenceDiagram { actor { FontColor } }` | yes |
| `SequenceArrowColor` | a | 18 | class-paper-serif.puml, styleBlocks.ts, styleProperties.ts | `sequenceDiagram { arrow { LineColor } }` | yes |
| `SequenceArrowFontColor` | a | 3 | styleBlocks.ts, styleProperties.ts | `sequenceDiagram { arrow { FontColor } }` | yes |
| `SequenceArrowFontSize` | a | 1 | styleProperties.ts | `sequenceDiagram { arrow { FontSize } }` | invalid value |
| `SequenceBoxBackgroundColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `box { BackGroundColor }` | yes |
| `SequenceBoxBorderColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `box { LineColor }` | yes |
| `SequenceDividerBackgroundColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `separator { BackGroundColor }` | yes |
| `SequenceDividerBorderColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `separator { LineColor }` | yes |
| `SequenceGroupBackgroundColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `groupHeader { BackGroundColor }` | yes |
| `SequenceGroupHeaderFontColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `groupHeader { FontColor }` | yes |
| `SequenceLifeLineBackgroundColor` | a | 1 | styleProperties.ts | `activation { BackGroundColor }` | yes |
| `SequenceLifeLineBorderColor` | a | 5 | styleBlocks.ts, styleProperties.ts | `lifeline { LineColor }` | yes |
| `SequenceParticipantBackgroundColor` | a | 18 | class-paper-serif.puml, styleBlocks.ts, styleProperties.ts | `sequenceDiagram { participant { BackGroundColor } }` | yes |
| `SequenceParticipantBorderColor` | a | 18 | class-paper-serif.puml, styleBlocks.ts, styleProperties.ts | `sequenceDiagram { participant { LineColor } }` | yes |
| `SequenceParticipantFontColor` | a | 5 | styleBlocks.ts, styleProperties.ts | `sequenceDiagram { participant { FontColor } }` | yes |
| `shadowing` | a | 27 | activity-long-labels.puml, activity-mono-courier.puml, class-long-identifier.puml, class-mono-courier.puml, class-paper-serif.puml, style-classes-guide.md, styleBlocks.ts, styleClassEditor.test.ts, styleProperties.ts, test_renderer.py | `root { Shadowing N }` (true→3, false→0) | invalid value |
| `StateArrowColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `stateDiagram { arrow { LineColor } }` | yes |
| `StateBackgroundColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `state { BackGroundColor }` | yes |
| `StateBorderColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `state { LineColor }` | yes |
| `StateEndColor` | a | 1 | styleProperties.ts | `stateDiagram { circle { LineColor } }` (end circle) | no |
| `StateFontColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `state { FontColor }` | yes |
| `StateStartColor` | a | 1 | styleProperties.ts | `stateDiagram { circle { BackGroundColor } }` (start circle) | no |
| `StereotypeABackgroundColor` | a | 1 | styleProperties.ts | `spotAbstractClass { BackGroundColor }` | yes |
| `StereotypeCBackgroundColor` | a | 1 | styleProperties.ts | `spotClass { BackGroundColor }` | yes |
| `StereotypeEBackgroundColor` | a | 1 | styleProperties.ts | `spotEnum { BackGroundColor }` | yes |
| `StereotypeIBackgroundColor` | a | 1 | styleProperties.ts | `spotInterface { BackGroundColor }` | yes |
| `TitleFontColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `document.title { FontColor }` | yes |
| `TitleFontSize` | a | 1 | styleProperties.ts | `document.title { FontSize }` | invalid value |
| `UsecaseActorBackgroundColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `actor { BackGroundColor }` (global actor selector) | no |
| `UsecaseActorBorderColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `actor { LineColor }` (global actor selector) | no |
| `UsecaseArrowColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `arrow { LineColor }` (document root; no usecase-scoped arrow selector) | yes |
| `UsecaseBackgroundColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `usecase { BackGroundColor }` | yes |
| `UsecaseBorderColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `usecase { LineColor }` | yes |
| `UsecaseFontColor` | a | 2 | styleBlocks.ts, styleProperties.ts | `usecase { FontColor }` | yes |
| `PackageBackgroundColor` | b | 5 | styleBlocks.ts, styleProperties.ts | One skinparam drives two selectors (`group` and `package`); reproducing it needs two rules, and the `group` half overlaps sequence diagrams. | yes |
| `PackageBorderColor` | b | 5 | styleBlocks.ts, styleProperties.ts | One skinparam drives two selectors (`group` and `package`); two rules required. | yes |
| `SequenceGroupBorderColor` | b | 2 | styleBlocks.ts, styleProperties.ts | Drives both `group` and `groupHeader` borders; two declarations are required to stay equivalent. | yes |
| `AbstractClassBackgroundColor` | c | 1 | styleProperties.ts | No selector distinguishes abstract classes (SName has no abstractClass); the skinparam also produced no colour in the probe. | no |
| `AbstractClassBorderColor` | c | 1 | styleProperties.ts | No selector distinguishes abstract classes; the skinparam also produced no colour in the probe. | no |
| `ClassStereotypeFontColor` | c | 1 | styleProperties.ts | Hardcoded to the literal `automatic` (no UI control); `classDiagram { stereotype { FontColor } }` had no effect in the probe. Drop, do not migrate. | yes |
| `EnumBackgroundColor` | c | 1 | styleProperties.ts | No enum selector exists (SName has no enum); the skinparam produced no colour in the probe. | no |
| `EnumBorderColor` | c | 1 | styleProperties.ts | No enum selector exists; the skinparam produced no colour in the probe. | no |
| `linetype` | c | 1 | styleProperties.ts | Edge-routing algorithm (ortho/polyline), not a style declaration. | invalid value |
| `Nodesep` | c | 1 | styleProperties.ts | Graphviz node spacing — a layout parameter, absent from both PName and the skinparam→style table. | invalid value |
| `PackageStyle` | c | 1 | styleProperties.ts | Selects the package glyph (rectangle/folder/frame/cloud/node) — a structural shape, not a style. | invalid value |
| `padding` | c | 1 | styleProperties.ts | Layout padding: the CSS `Padding` property had no effect on root/element/class in the 1.2026.3 probes, and the renderer already drops this skinparam (`renderer.py:26`). | invalid value |
| `Ranksep` | c | 1 | styleProperties.ts | Graphviz rank spacing — a layout parameter, no CSS property. | invalid value |

## Appendix B — raw occurrence index

Every one of the 595 matching lines, grouped by file. Line numbers are 1-based. This appendix is the completeness check: a re-run of `rg -in skinparam` should produce exactly this set.

### `README.md` (2 matches)

```text
73: │       ├── renderer.py     PlantUML SVG rendering + sanitizer for deprecated skinparams
102: - **Deprecated skinparams**: `skinparam handwritten` is rewritten to `!option handwritten`, `skinparam padding` is dropped server-side, so user-imported styles render cleanly.
```

### `backend/app/fonts.py` (4 matches)

```text
21: _FONT_SKINPARAM_RE = re.compile(
22: r'^(?P<prefix>[^\S\r\n]*skinparam[^\S\r\n]+\w*FontName[^\S\r\n]+)'
53: """Rewrite resolvable font-name skinparams without changing surrounding source."""
56: for match in _FONT_SKINPARAM_RE.finditer(source):
```

### `backend/app/renderer.py` (7 matches)

```text
19: # PlantUML deprecated `skinparam handwritten <bool>` in favor of `!option handwritten <bool>`
21: _HANDWRITTEN_SKINPARAM_RE = re.compile(r'^\s*skinparam\s+handwritten\s+(true|false)\s*$', re.IGNORECASE | re.MULTILINE)
23: # Other skinparams PlantUML now flags as "Please use CSS style instead of skinparam ...".
26: _DEPRECATED_DROP_SKINPARAMS = ('padding',)
28: r'^\s*skinparam\s+(' + '|'.join(_DEPRECATED_DROP_SKINPARAMS) + r')\s+[^\n]*$',
34: """Remove/rewrite deprecated skinparams so PlantUML doesn't emit warning banners."""
38: out = _HANDWRITTEN_SKINPARAM_RE.sub(_hw, source)
```

### `backend/tests/test_fonts.py` (18 matches)

```text
52: source = ('@startuml\r\n\r\n\tskinparam defaultFontName "Georgia" \t\r\n'
53: "skinparam classFontName 'Courier New'\r\nclass Example\r\n@enduml")
55: '@startuml\r\n\r\n\tskinparam defaultFontName "DejaVu Serif" \t\r\n'
56: "skinparam classFontName 'DejaVu Sans Mono'\r\nclass Example\r\n@enduml"
62: assert fonts.align_font_families('SkInPaRaM DefaultFontName Georgia \t') == (
63: 'SkInPaRaM DefaultFontName DejaVu Serif \t'
68: def test_other_skinparams_and_nonmatching_lines_are_untouched(mock_fc_match) -> None:
70: source = ('skinparam defaultFontSize 14\nskinparam defaultFontColor Georgia\n'
71: "skinparam defaultFontName \"Georgia'\n"
72: "' skinparam defaultFontName Georgia\n"
73: 'skinparam defaultFontName\nGeorgia')
80: source = 'skinparam defaultFontName DejaVu Sans Mono'
93: source = 'skinparam defaultFontName "Georgia"'
100: source = 'skinparam defaultFontName "Georgia"\n' * 8
101: assert fonts.align_font_families(source) == 'skinparam defaultFontName "DejaVu Serif"\n' * 8
111: families = re.findall(r'^\s*skinparam\s+defaultFontName\s+"([^"\r\n]+)"',
123: style = 'skinparam defaultFontName "Georgia"'
140: assert written_sources == ['@startuml\nskinparam defaultFontName "DejaVu Serif"\n'
```

### `backend/tests/test_renderer.py` (5 matches)

```text
242: skinparam shadowing false
97: legacy = 'skinparam monochrome true'
119: legacy = 'skinparam monochrome true'
263: global_style = 'skinparam shadowing false'
280: b'skinparam shadowing false\n'
```

### `backend/tests/test_style_classes_e2e.py` (18 matches)

```text
11: deprecated-skinparam rewrite.
79: 'skinparam monochrome true',
80: id='sequence-with-skinparam',
99: 'skinparam shadowing false\r\nskinparam monochrome true',
104: 'skinparam shadowing false',
109: 'skinparam shadowing false',
114: 'skinparam shadowing false',
119: 'skinparam handwritten false\nskinparam padding 5\nskinparam shadowing false',
120: id='deprecated-skinparams-are-rewritten',
124: 'skinparam shadowing false',
148: response = _post_render(admin_client, project_id, source, global_style='skinparam monochrome true')
151: assert written == b'@startuml\nskinparam monochrome true\nAlice -> Bob\n@enduml\n'
153: orphan = _post_render(admin_client, project_id, 'class Orphan\n@enduml\n', global_style='skinparam shadowing false')
156: assert second == b'skinparam shadowing false\nclass Orphan\n@enduml\n'
161: legacy = 'skinparam shadowing false\r\nskinparam monochrome true\r\n\t'
175: _LEGACY_TEXT = 'skinparam shadowing false'
218: 'skinparam shadowing false\n'
350: legacy_style = 'skinparam shadowing false\nskinparam classBackgroundColor #EEEEEE'
```

### `backend/tests/test_style_sheet.py` (2 matches)

```text
68: legacy = ' \r\nskinparam shadowing false\r\n\t'
76: legacy = ' \r\nskinparam shadowing false\r\n\t'
```

### `backend/tests/test_styles.py` (3 matches)

```text
2: style = {'name': 'My Style', 'source': 'skinparam shadowing false', 'description': 'test'}
17: LEGACY_SOURCE = 'skinparam shadowing false\r\n\t'
179: legacy_source = 'skinparam shadowing false\r\n'
```

### `docs/class-based-styles.md` (17 matches)

```text
677: skinparam classBackgroundColor #0000FF
13: Today a "style" is one blob of PlantUML prelude text (`skinparam …`) injected once above
44: | Style Studio | `StyleProperties` (8 sections) → `generateSkinparams()` → **skinparam** text; `parseSkinparams()` | `frontend/src/lib/styleProperties.ts:241,366` |
45: | Per-file presets | `STYLE_PRESETS[]` skinparam blocks; `applyStylePreset()` writes them between `' PlantPad Style: START/END` | `frontend/src/editor/styleBlocks.ts:12,24,453` |
73: `renderer._sanitize_source()` (`backend/app/renderer.py:31`) rewrites `skinparam
74: handwritten` and drops `skinparam padding`; it runs only on render, not export. That is an
95: | `frontend/src/components/StyleCreator.tsx` | visual↔raw editor, `generateSkinparams()` on save (line 74), `onSave(name, source)` |
97: | `frontend/src/lib/styleProperties.ts` | `StyleProperties`, `DEFAULT_PROPERTIES`, `generateSkinparams`, `parseSkinparams`, `PREVIEW_TEMPLATES` |
121: | 7 | Class vs `skinparam` (existing presets)? | Class wins. |
136: | 22 | Full serialized block from §4.4 (markers, `hide`, `<style>`, then legacy skinparam)? | Renders cleanly in class and sequence diagrams: classes apply, the scoped rule applies only in its section, inline colour wins, `«interface»` stays intact, no `«pp-…»` labels. |
211: `source` keeps its meaning (the legacy skinparam text).
366: Probe 7 confirms classes beat skinparams regardless; stylesheet-first also makes the
382: 3. **Legacy global style text** (skinparam presets) and PlantUML defaults (probe 7).
442: 6. **`applyStylePreset` / per-file presets are untouched** — same skinparam text between
480: { "name": "...", "source": "skinparam …", "description": "...", "classes": [StyleClass] }
614: - Classes on relationships/arrows (PlantUML styles links by colour/skinparam, not
721: Serialized block (probe 22): render the exact text from §4.4 followed by a skinparam theme
```

### `docs/pdf-export-text-overflow.md` (3 matches)

```text
249: `"Helvetica"` in the presets to installed substitutes), or set `skinparam defaultFontName`
292: Before invoking PlantUML, the render and export paths rewrite `*FontName` skinparams in
338: backend/app/fonts.py            family resolution + skinparam rewrite (new)
```

### `docs/repro/pdf-text-overflow/activity-long-labels.puml` (1 matches)

```text
3: skinparam shadowing false
```

### `docs/repro/pdf-text-overflow/activity-mono-courier.puml` (7 matches)

```text
4: skinparam shadowing false
5: skinparam defaultFontName "Courier New"
6: skinparam backgroundColor #FFFFFF
7: skinparam defaultFontColor #000000
8: skinparam ArrowColor #333333
9: skinparam DefaultBorderColor #333333
10: skinparam classBorderColor #333333
```

### `docs/repro/pdf-text-overflow/class-long-identifier.puml` (1 matches)

```text
4: skinparam shadowing false
```

### `docs/repro/pdf-text-overflow/class-mono-courier.puml` (7 matches)

```text
5: skinparam shadowing false
6: skinparam defaultFontName "Courier New"
7: skinparam backgroundColor #FFFFFF
8: skinparam defaultFontColor #000000
9: skinparam DefaultBorderColor #22AA55
10: skinparam classBackgroundColor #FFFFFF
11: skinparam classBorderColor #22AA55
```

### `docs/repro/pdf-text-overflow/class-paper-serif.puml` (15 matches)

```text
4: skinparam shadowing false
5: skinparam defaultFontName "Georgia"
6: skinparam backgroundColor #FFF8E7
7: skinparam defaultFontColor #2B2720
8: skinparam ArrowColor #776845
9: skinparam DefaultBorderColor #B89E52
10: skinparam classBackgroundColor #FFFDF4
11: skinparam classBorderColor #B89E52
12: skinparam componentBackgroundColor #FFFDF4
13: skinparam componentBorderColor #B89E52
14: skinparam noteBackgroundColor #FFF3C4
15: skinparam noteBorderColor #D6A700
16: skinparam SequenceArrowColor #776845
17: skinparam SequenceParticipantBackgroundColor #FFFDF4
18: skinparam SequenceParticipantBorderColor #B89E52
```

### `docs/style-classes-guide.md` (12 matches)

```text
15: skinparam classBackgroundColor #FDE68A
16: skinparam classBorderColor #B45309
17: skinparam shadowing false
43: skinparam shadowing false
139: skinparam shadowing false
70: the `skinparam` text that travels with it).
109: "source": "skinparam shadowing false",
154: "global_style": "skinparam shadowing false",
215: 3. **Legacy global style text** (`skinparam …`) and PlantUML defaults.
239: 2. Optionally move one rule at a time from `skinparam` text into a class:
241: and remove the now-redundant `skinparam` line. If a property should still
242: apply to everything, leave it in `skinparam`.
```

### `frontend/src/App.tsx` (1 matches)

```text
496: if (stats.duplicateSkinparamsRemoved) bits.push(`${stats.duplicateSkinparamsRemoved} dup skinparam${stats.duplicateSkinparamsRemoved > 1 ? 's' : ''}`);
```

### `frontend/src/components/StyleAssistant.tsx` (7 matches)

```text
46: // Raw skinparam paste import
54: if (!cleaned) { setRawPasteError('Paste a block of skinparam / !option lines first.'); return; }
55: if (!/skinparam|!option|!include/i.test(cleaned)) {
56: setRawPasteError("Doesn't look like a PlantUML style block — expected `skinparam` or `!option` lines.");
450: <div className="ttl small">Or paste raw <code>skinparam</code> block</div>
451: <p className="style-import-hint">Drop any PlantUML style snippet (lines starting with <code>skinparam</code>, <code>!option</code>, etc.). Comments and blank lines are kept.</p>
467: placeholder={`skinparam backgroundColor #EAF4F6\nskinparam ArrowColor #06485A\nskinparam ClassBorderColor #0B8EA0\n…`}
```

### `frontend/src/components/StyleCreator.tsx` (2 matches)

```text
9: DEFAULT_PROPERTIES, FONT_OPTIONS, generateSkinparams,
177: const styleSource = rawMode ? rawSource : generateSkinparams(props);
```

### `frontend/src/editor/plantumlCompletions.ts` (8 matches)

```text
139: // ── skinparam property keys ───────────────────────────────────────────────────
140: const SKINPARAM_KEYS: Completion[] = [
212: { label: 'skinparam',type: 'keyword', apply: snippet('skinparam ${key} ${value}'),                       detail: 'Style property' },
366: // 4. skinparam <key> on the same line → property names
367: const skinparamLine = textBefore.match(/^\s*skinparam\s+(\w*)$/i);
368: if (skinparamLine) {
370: from: context.pos - skinparamLine[1].length,
371: options: SKINPARAM_KEYS,
```

### `frontend/src/editor/plantumlLanguage.ts` (1 matches)

```text
17: 'state','transition','concurrency','skinparam','scale',
```

### `frontend/src/editor/plantumlSnippets.ts` (1 matches)

```text
13: { label: 'skinparam', detail: 'skinparam block', apply: 'skinparam ${1:classFontName} ${2:Arial}' },
```

### `frontend/src/editor/styleBlocks.ts` (319 matches)

```text
31: block: `skinparam shadowing false
32: skinparam defaultFontName "IBM Plex Sans"
33: skinparam defaultFontSize 13
34: skinparam backgroundColor #FFFFFF
35: skinparam defaultFontColor #1F2937
36: skinparam ArrowColor #64748B
37: skinparam DefaultBorderColor #CBD5E1
38: skinparam roundcorner 6
39: skinparam classBackgroundColor #FFFFFF
40: skinparam classBorderColor #CBD5E1
41: skinparam componentBackgroundColor #FFFFFF
42: skinparam componentBorderColor #CBD5E1
43: skinparam sequenceParticipantBackgroundColor #FFFFFF
44: skinparam sequenceParticipantBorderColor #CBD5E1
45: skinparam SequenceArrowColor #64748B`,
52: block: `skinparam shadowing false
53: skinparam defaultFontName "IBM Plex Sans"
54: skinparam backgroundColor #F4F9FF
55: skinparam defaultFontColor #0F2A43
56: skinparam ArrowColor #2563EB
57: skinparam DefaultBorderColor #2B6CB0
58: skinparam classBackgroundColor #EAF4FF
59: skinparam classBorderColor #2B6CB0
60: skinparam componentBackgroundColor #EAF4FF
61: skinparam componentBorderColor #2B6CB0
62: skinparam nodeBackgroundColor #DBEAFE
63: skinparam nodeBorderColor #1D4ED8
64: skinparam packageBackgroundColor #EFF6FF
65: skinparam packageBorderColor #60A5FA
66: skinparam SequenceArrowColor #2563EB
67: skinparam SequenceParticipantBackgroundColor #EAF4FF
68: skinparam SequenceParticipantBorderColor #2B6CB0`,
75: block: `skinparam shadowing false
76: skinparam defaultFontName "Helvetica"
77: skinparam defaultFontSize 12
78: skinparam backgroundColor #FFFFFF
79: skinparam defaultFontColor #111111
80: skinparam ArrowColor #555555
81: skinparam DefaultBorderColor #888888
82: skinparam classBackgroundColor #F5F5F5
83: skinparam classBorderColor #444444
84: skinparam componentBackgroundColor #F5F5F5
85: skinparam componentBorderColor #444444
86: skinparam SequenceArrowColor #555555
87: skinparam SequenceParticipantBackgroundColor #ECECEC
88: skinparam SequenceParticipantBorderColor #444444`,
97: block: `skinparam shadowing false
98: skinparam roundcorner 12
99: skinparam defaultFontName "Inter"
100: skinparam backgroundColor #F8FAFC
101: skinparam defaultFontColor #1E293B
102: skinparam ArrowColor #7C3AED
103: skinparam DefaultBorderColor #DDD6FE
104: skinparam classBackgroundColor #FFFFFF
105: skinparam classBorderColor #DDD6FE
106: skinparam componentBackgroundColor #FFFFFF
107: skinparam componentBorderColor #A78BFA
108: skinparam nodeBackgroundColor #F1F5F9
109: skinparam nodeBorderColor #818CF8
110: skinparam packageBackgroundColor #FFFFFF
111: skinparam packageBorderColor #CBD5E1
112: skinparam SequenceArrowColor #7C3AED
113: skinparam SequenceParticipantBackgroundColor #F5F3FF
114: skinparam SequenceParticipantBorderColor #A78BFA`,
121: block: `skinparam shadowing true
122: skinparam roundcorner 14
123: skinparam defaultFontName "Inter"
124: skinparam backgroundColor #FFF7ED
125: skinparam defaultFontColor #7C2D12
126: skinparam ArrowColor #EA580C
127: skinparam DefaultBorderColor #FB923C
128: skinparam classBackgroundColor #FFEDD5
129: skinparam classBorderColor #F97316
130: skinparam componentBackgroundColor #FFEDD5
131: skinparam componentBorderColor #F97316
132: skinparam SequenceArrowColor #EA580C
133: skinparam SequenceParticipantBackgroundColor #FFEDD5
134: skinparam SequenceParticipantBorderColor #F97316`,
141: block: `skinparam shadowing false
142: skinparam roundcorner 10
143: skinparam defaultFontName "Inter"
144: skinparam backgroundColor #ECFEFF
145: skinparam defaultFontColor #134E4A
146: skinparam ArrowColor #0D9488
147: skinparam DefaultBorderColor #5EEAD4
148: skinparam classBackgroundColor #FFFFFF
149: skinparam classBorderColor #14B8A6
150: skinparam componentBackgroundColor #F0FDFA
151: skinparam componentBorderColor #14B8A6
152: skinparam SequenceArrowColor #0D9488
153: skinparam SequenceParticipantBackgroundColor #CCFBF1
154: skinparam SequenceParticipantBorderColor #14B8A6`,
163: block: `skinparam shadowing true
164: skinparam roundcorner 16
165: skinparam defaultFontName "Comic Sans MS"
166: skinparam defaultFontSize 13
167: skinparam backgroundColor #FDF4FF
168: skinparam defaultFontColor #6B21A8
169: skinparam ArrowColor #D946EF
170: skinparam DefaultBorderColor #F0ABFC
171: skinparam classBackgroundColor #FAE8FF
172: skinparam classBorderColor #C026D3
173: skinparam componentBackgroundColor #FAE8FF
174: skinparam componentBorderColor #D946EF
175: skinparam noteBackgroundColor #FEF3C7
176: skinparam noteBorderColor #F59E0B
177: skinparam SequenceArrowColor #D946EF
178: skinparam SequenceParticipantBackgroundColor #FAE8FF
179: skinparam SequenceParticipantBorderColor #C026D3
180: skinparam ActivityBackgroundColor #FCE7F3
181: skinparam ActivityBorderColor #DB2777`,
188: block: `skinparam shadowing true
189: skinparam roundcorner 4
190: skinparam defaultFontName "Comic Sans MS"
191: skinparam backgroundColor #FFFBEB
192: skinparam defaultFontColor #422006
193: skinparam ArrowColor #92400E
194: skinparam DefaultBorderColor #D97706
195: skinparam classBackgroundColor #FEF3C7
196: skinparam classBorderColor #D97706
197: skinparam componentBackgroundColor #FEF3C7
198: skinparam componentBorderColor #D97706
199: skinparam noteBackgroundColor #FDE68A
200: skinparam noteBorderColor #B45309
201: skinparam SequenceArrowColor #92400E
202: skinparam SequenceParticipantBackgroundColor #FEF3C7
203: skinparam SequenceParticipantBorderColor #D97706`,
212: block: `skinparam shadowing false
213: skinparam defaultFontName "IBM Plex Sans"
214: skinparam backgroundColor #0B1120
215: skinparam defaultFontColor #E5EDF7
216: skinparam ArrowColor #38BDF8
217: skinparam ArrowFontColor #E5EDF7
218: skinparam TitleFontColor #E5EDF7
219: skinparam DefaultBorderColor #334155
220: skinparam DefaultFontColor #E5EDF7
221: skinparam classBackgroundColor #111827
222: skinparam classBorderColor #38BDF8
223: skinparam classHeaderBackgroundColor #1E293B
224: skinparam ClassFontColor #E5EDF7
225: skinparam ClassAttributeFontColor #CBD5E1
226: skinparam componentBackgroundColor #111827
227: skinparam componentBorderColor #38BDF8
228: skinparam ComponentFontColor #E5EDF7
229: skinparam nodeBackgroundColor #111827
230: skinparam nodeBorderColor #60A5FA
231: skinparam databaseBackgroundColor #182235
232: skinparam databaseBorderColor #A78BFA
233: skinparam cloudBackgroundColor #1E293B
234: skinparam cloudBorderColor #38BDF8
235: skinparam packageBackgroundColor #0F172A
236: skinparam packageBorderColor #475569
237: skinparam interfaceBackgroundColor #064E3B
238: skinparam interfaceBorderColor #34D399
239: skinparam noteBackgroundColor #1E293B
240: skinparam noteBorderColor #FBBF24
241: skinparam NoteFontColor #FEF3C7
242: skinparam SequenceArrowColor #38BDF8
243: skinparam SequenceArrowFontColor #E5EDF7
244: skinparam SequenceParticipantBackgroundColor #111827
245: skinparam SequenceParticipantBorderColor #38BDF8
246: skinparam SequenceParticipantFontColor #E5EDF7
247: skinparam SequenceActorBackgroundColor #1E293B
248: skinparam SequenceActorBorderColor #38BDF8
249: skinparam SequenceActorFontColor #E5EDF7
250: skinparam SequenceLifeLineBorderColor #475569
251: skinparam SequenceGroupBackgroundColor #1E293B
252: skinparam SequenceGroupBorderColor #475569
253: skinparam SequenceGroupHeaderFontColor #E5EDF7
254: skinparam SequenceDividerBackgroundColor #1E293B
255: skinparam SequenceDividerBorderColor #475569
256: skinparam SequenceBoxBackgroundColor #0F172A
257: skinparam SequenceBoxBorderColor #475569
258: skinparam ActivityBackgroundColor #1E293B
259: skinparam ActivityBorderColor #38BDF8
260: skinparam ActivityFontColor #E5EDF7
261: skinparam ActivityDiamondBackgroundColor #1E293B
262: skinparam ActivityDiamondBorderColor #FBBF24
263: skinparam ActivityDiamondFontColor #E5EDF7
264: skinparam ActivityArrowColor #38BDF8
265: skinparam ActivityStartColor #22C55E
266: skinparam ActivityEndColor #EF4444
267: skinparam ActivityBarColor #475569
268: skinparam StateBackgroundColor #1E293B
269: skinparam StateBorderColor #38BDF8
270: skinparam StateFontColor #E5EDF7
271: skinparam StateArrowColor #38BDF8
272: skinparam UsecaseBackgroundColor #1E293B
273: skinparam UsecaseBorderColor #38BDF8
274: skinparam UsecaseFontColor #E5EDF7
275: skinparam UsecaseActorBackgroundColor #1E293B
276: skinparam UsecaseActorBorderColor #38BDF8
277: skinparam UsecaseArrowColor #38BDF8`,
284: block: `skinparam shadowing false
285: skinparam defaultFontName "JetBrains Mono"
286: skinparam backgroundColor #050816
287: skinparam defaultFontColor #F5F3FF
288: skinparam ArrowColor #F472B6
289: skinparam ArrowFontColor #F5F3FF
290: skinparam DefaultBorderColor #1E1B4B
291: skinparam classBackgroundColor #0F172A
292: skinparam classBorderColor #F472B6
293: skinparam classHeaderBackgroundColor #1E1B4B
294: skinparam componentBackgroundColor #0F172A
295: skinparam componentBorderColor #22D3EE
296: skinparam nodeBackgroundColor #0F172A
297: skinparam nodeBorderColor #C084FC
298: skinparam packageBackgroundColor #0B0F2A
299: skinparam packageBorderColor #4338CA
300: skinparam SequenceArrowColor #F472B6
301: skinparam SequenceArrowFontColor #F5F3FF
302: skinparam SequenceParticipantBackgroundColor #0F172A
303: skinparam SequenceParticipantBorderColor #22D3EE
304: skinparam SequenceParticipantFontColor #F5F3FF
305: skinparam SequenceLifeLineBorderColor #4338CA
306: skinparam NoteBackgroundColor #1E1B4B
307: skinparam NoteBorderColor #C084FC
308: skinparam NoteFontColor #F5F3FF`,
315: block: `skinparam shadowing false
316: skinparam defaultFontName "Courier New"
317: skinparam backgroundColor #000000
318: skinparam defaultFontColor #22FF55
319: skinparam ArrowColor #22FF55
320: skinparam DefaultBorderColor #22FF55
321: skinparam classBackgroundColor #001500
322: skinparam classBorderColor #22FF55
323: skinparam classHeaderBackgroundColor #002A00
324: skinparam componentBackgroundColor #001500
325: skinparam componentBorderColor #22FF55
326: skinparam SequenceArrowColor #22FF55
327: skinparam SequenceParticipantBackgroundColor #001500
328: skinparam SequenceParticipantBorderColor #22FF55
329: skinparam SequenceParticipantFontColor #22FF55
330: skinparam SequenceLifeLineBorderColor #1A8033
331: skinparam ClassFontColor #22FF55
332: skinparam ComponentFontColor #22FF55`,
341: block: `skinparam shadowing false
342: skinparam defaultFontName "Georgia"
343: skinparam backgroundColor #FFF8E7
344: skinparam defaultFontColor #2B2720
345: skinparam ArrowColor #776845
346: skinparam DefaultBorderColor #B89E52
347: skinparam classBackgroundColor #FFFDF4
348: skinparam classBorderColor #B89E52
349: skinparam componentBackgroundColor #FFFDF4
350: skinparam componentBorderColor #B89E52
351: skinparam noteBackgroundColor #FFF3C4
352: skinparam noteBorderColor #D6A700
353: skinparam SequenceArrowColor #776845
354: skinparam SequenceParticipantBackgroundColor #FFFDF4
355: skinparam SequenceParticipantBorderColor #B89E52`,
362: block: `skinparam shadowing true
363: skinparam defaultFontName "Garamond"
364: skinparam roundcorner 4
365: skinparam backgroundColor #F1E4C9
366: skinparam defaultFontColor #3B2A18
367: skinparam ArrowColor #6B4A2B
368: skinparam DefaultBorderColor #8A6437
369: skinparam classBackgroundColor #FBEFD2
370: skinparam classBorderColor #8A6437
371: skinparam componentBackgroundColor #FBEFD2
372: skinparam componentBorderColor #8A6437
373: skinparam noteBackgroundColor #F6DEA7
374: skinparam noteBorderColor #8A6437
375: skinparam SequenceArrowColor #6B4A2B
376: skinparam SequenceParticipantBackgroundColor #FBEFD2
377: skinparam SequenceParticipantBorderColor #8A6437`,
386: block: `skinparam shadowing false
387: skinparam defaultFontName "IBM Plex Sans"
388: skinparam backgroundColor #0F172A
389: skinparam defaultFontColor #E2E8F0
390: skinparam ArrowColor #22D3EE
391: skinparam DefaultBorderColor #475569
392: skinparam cloudBackgroundColor #1E3A8A
393: skinparam cloudBorderColor #60A5FA
394: skinparam nodeBackgroundColor #172554
395: skinparam nodeBorderColor #38BDF8
396: skinparam componentBackgroundColor #1E293B
397: skinparam componentBorderColor #2DD4BF
398: skinparam databaseBackgroundColor #312E81
399: skinparam databaseBorderColor #A78BFA
400: skinparam queueBackgroundColor #064E3B
401: skinparam queueBorderColor #34D399
402: skinparam SequenceArrowColor #22D3EE
403: skinparam SequenceParticipantBackgroundColor #1E293B
404: skinparam SequenceParticipantBorderColor #2DD4BF
405: skinparam SequenceParticipantFontColor #E2E8F0`,
412: block: `skinparam shadowing false
413: skinparam roundcorner 6
414: skinparam defaultFontName "IBM Plex Sans"
415: skinparam backgroundColor #F7F7F8
416: skinparam defaultFontColor #18181B
417: skinparam ArrowColor #27272A
418: skinparam ArrowThickness 1.5
419: skinparam DefaultBorderColor #71717A
420: skinparam classBackgroundColor #FFFFFF
421: skinparam classBorderColor #52525B
422: skinparam classHeaderBackgroundColor #E4E4E7
423: skinparam componentBackgroundColor #FFFFFF
424: skinparam componentBorderColor #52525B
425: skinparam SequenceArrowColor #27272A
426: skinparam SequenceParticipantBackgroundColor #FAFAFA
427: skinparam SequenceParticipantBorderColor #52525B
428: skinparam SequenceLifeLineBorderColor #A1A1AA`,
435: block: `skinparam shadowing false
436: skinparam defaultFontName "Inter"
437: skinparam backgroundColor #F5F3EE
438: skinparam defaultFontColor #1F2937
439: skinparam ArrowColor #166534
440: skinparam DefaultBorderColor #15803D
441: skinparam classBackgroundColor #ECFCCB
442: skinparam classBorderColor #15803D
443: skinparam componentBackgroundColor #DCFCE7
444: skinparam componentBorderColor #15803D
445: skinparam nodeBackgroundColor #BBF7D0
446: skinparam nodeBorderColor #16A34A
447: skinparam SequenceArrowColor #166534
448: skinparam SequenceParticipantBackgroundColor #DCFCE7
449: skinparam SequenceParticipantBorderColor #15803D`,
```

### `frontend/src/editor/templates.ts` (1 matches)

```text
379: skinparam rectangle {
```

### `frontend/src/lib/plantumlCodegen.ts` (2 matches)

```text
14: * precedence holds: inline colour > first class on the element > skinparam.
155: // Preserved directives (!include, !define, skinparam, etc.) come right after @startuml/title
```

### `frontend/src/lib/plantumlFormatter.ts` (29 matches)

```text
1: // PlantUML source formatter — tidies whitespace, normalises skinparams,
11: const HANDWRITTEN_RE = /^(\s*)skinparam\s+handwritten\s+(true|false)\s*$/i;
12: const SKINPARAM_RE = /^(\s*)skinparam\s+([\w]+)\s+(.+?)\s*$/i;
20: kind: 'start' | 'end' | 'skinparam' | 'directive' | 'block-open' | 'block-close' | 'comment' | 'blank' | 'content';
23: // For skinparams, store key/value separately so we can normalise + dedupe.
34: const sp = trimmed.match(SKINPARAM_RE);
36: return { kind: 'skinparam', raw: line, trimmed, skinKey: sp[2], skinValue: sp[3] };
47: /** Sort skinparams alphabetically (default true). */
48: sortSkinparams?: boolean;
49: /** Drop deprecated skinparams (default true). */
51: /** Replace `skinparam handwritten true|false` with `!option handwritten ...` (default true). */
60: duplicateSkinparamsRemoved: number;
69: sortSkinparams: opts.sortSkinparams ?? true,
78: duplicateSkinparamsRemoved: 0,
91: if (line.kind === 'skinparam' && line.skinKey) {
126: // 3. Within the body, gather all top-level skinparams together at the top
128: const topSkinparams: ParsedLine[] = [];
142: if (depth === 0 && line.kind === 'skinparam') {
143: topSkinparams.push(line);
149: // Deduplicate skinparams — last write wins.
151: for (const sp of topSkinparams) {
153: if (skinMap.has(key)) stats.duplicateSkinparamsRemoved++;
156: let sortedSkinparams = Array.from(skinMap.values());
157: if (options.sortSkinparams) {
158: sortedSkinparams.sort((a, b) => (a.skinKey ?? '').toLowerCase().localeCompare((b.skinKey ?? '').toLowerCase()));
161: // 4. Reindent body (after skinparams stripped) by counting brace depth.
181: // Skinparams block
182: for (const sp of sortedSkinparams) {
185: if (sortedSkinparams.length > 0) {
```

### `frontend/src/lib/plantumlParser.ts` (2 matches)

```text
201: const PRESERVE_LINE_RE = /^\s*(!include|!includesub|!includeurl|!define|!definelong|!undef|!option|!pragma|!startsub|!endsub|!ifdef|!ifndef|!if\b|!elseif|!else|!endif|!log|!assert|!function|!return|!procedure|!endfunction|!endprocedure|skinparam\b|hide\b|show\b|left to right direction|top to bottom direction|scale\b|legend\b)/i;
223: // Preserve PlantUML directives & skinparams as-is so round-trip doesn't drop them.
```

### `frontend/src/lib/styleClassEditor.test.ts` (2 matches)

```text
18: skinparam shadowing false
127: const source = "@startuml\n' PlantPad Style: START\nskinparam shadowing false\n' PlantPad Style: END\nclass Test\n@enduml";
```

### `frontend/src/lib/styleProperties.ts` (98 matches)

```text
241: export function generateSkinparams(props: StyleProperties): string {
253: lines.push(`skinparam shadowing ${G.shadowing ? 'true' : 'false'}`);
254: lines.push(`skinparam backgroundColor ${G.backgroundColor}`);
255: lines.push(`skinparam defaultFontName ${q(G.fontName)}`);
256: lines.push(`skinparam defaultFontSize ${G.fontSize}`);
257: lines.push(`skinparam defaultFontColor ${G.fontColor}`);
258: lines.push(`skinparam ArrowColor ${G.arrowColor}`);
259: lines.push(`skinparam ArrowThickness ${G.arrowThickness}`);
260: lines.push(`skinparam ArrowFontColor ${G.arrowFontColor}`);
261: lines.push(`skinparam ArrowFontSize ${G.arrowFontSize}`);
262: lines.push(`skinparam roundCorner ${G.roundCorner}`);
263: lines.push(`skinparam padding ${G.padding}`);
264: lines.push(`skinparam Nodesep ${G.nodesep}`);
265: lines.push(`skinparam Ranksep ${G.ranksep}`);
266: lines.push(`skinparam DefaultBorderColor ${G.defaultBorderColor}`);
267: lines.push(`skinparam TitleFontColor ${G.titleFontColor}`);
268: lines.push(`skinparam TitleFontSize ${G.titleFontSize}`);
269: if (G.lineType) lines.push(`skinparam linetype ${G.lineType}`);
272: lines.push(`skinparam SequenceParticipantBackgroundColor ${S.participantBg}`);
273: lines.push(`skinparam SequenceParticipantBorderColor ${S.participantBorder}`);
274: lines.push(`skinparam SequenceParticipantFontColor ${S.participantFontColor}`);
275: lines.push(`skinparam SequenceActorBackgroundColor ${S.actorBg}`);
276: lines.push(`skinparam SequenceActorBorderColor ${S.actorBorder}`);
277: lines.push(`skinparam SequenceActorFontColor ${S.actorFontColor}`);
278: lines.push(`skinparam SequenceArrowColor ${S.arrowColor}`);
279: lines.push(`skinparam SequenceArrowFontColor ${S.arrowFontColor}`);
280: lines.push(`skinparam SequenceArrowFontSize ${S.arrowFontSize}`);
281: lines.push(`skinparam SequenceLifeLineBorderColor ${S.lifelineBorder}`);
282: lines.push(`skinparam SequenceLifeLineBackgroundColor ${S.lifelineBackground}`);
283: lines.push(`skinparam SequenceGroupBackgroundColor ${S.groupBg}`);
284: lines.push(`skinparam SequenceGroupBorderColor ${S.groupBorder}`);
285: lines.push(`skinparam SequenceGroupHeaderFontColor ${S.groupHeaderFontColor}`);
286: lines.push(`skinparam SequenceDividerBackgroundColor ${S.dividerBg}`);
287: lines.push(`skinparam SequenceDividerBorderColor ${S.dividerBorder}`);
288: lines.push(`skinparam SequenceBoxBackgroundColor ${S.boxBg}`);
289: lines.push(`skinparam SequenceBoxBorderColor ${S.boxBorder}`);
292: lines.push(`skinparam ClassBackgroundColor ${C.classBg}`);
293: lines.push(`skinparam ClassBorderColor ${C.classBorder}`);
294: lines.push(`skinparam ClassFontColor ${C.classFontColor}`);
295: lines.push(`skinparam ClassHeaderBackgroundColor ${C.classHeaderBg}`);
296: lines.push(`skinparam ClassAttributeFontSize ${C.classAttributeFontSize}`);
297: lines.push(`skinparam ClassAttributeFontColor ${C.classAttributeFontColor}`);
298: lines.push(`skinparam InterfaceBackgroundColor ${C.interfaceBg}`);
299: lines.push(`skinparam InterfaceBorderColor ${C.interfaceBorder}`);
300: lines.push(`skinparam AbstractClassBackgroundColor ${C.abstractBg}`);
301: lines.push(`skinparam AbstractClassBorderColor ${C.abstractBorder}`);
302: lines.push(`skinparam EnumBackgroundColor ${C.enumBg}`);
303: lines.push(`skinparam EnumBorderColor ${C.enumBorder}`);
304: lines.push(`skinparam ClassArrowColor ${C.arrowColor}`);
305: lines.push(`skinparam ClassArrowFontColor ${C.arrowFontColor}`);
306: lines.push(`skinparam ClassStereotypeFontColor automatic`);
307: lines.push(`skinparam StereotypeABackgroundColor ${C.stereotypeABg}`);
308: lines.push(`skinparam StereotypeCBackgroundColor ${C.stereotypeCBg}`);
309: lines.push(`skinparam StereotypeEBackgroundColor ${C.stereotypeEBg}`);
310: lines.push(`skinparam StereotypeIBackgroundColor ${C.stereotypeIBg}`);
311: lines.push(`skinparam PackageBackgroundColor ${C.packageBg}`);
312: lines.push(`skinparam PackageBorderColor ${C.packageBorder}`);
315: lines.push(`skinparam ActivityBackgroundColor ${A.bg}`);
316: lines.push(`skinparam ActivityBorderColor ${A.border}`);
317: lines.push(`skinparam ActivityFontColor ${A.fontColor}`);
318: lines.push(`skinparam ActivityDiamondBackgroundColor ${A.diamondBg}`);
319: lines.push(`skinparam ActivityDiamondBorderColor ${A.diamondBorder}`);
320: lines.push(`skinparam ActivityDiamondFontColor ${A.diamondFontColor}`);
321: lines.push(`skinparam ActivityStartColor ${A.startColor}`);
322: lines.push(`skinparam ActivityEndColor ${A.endColor}`);
323: lines.push(`skinparam ActivityBarColor ${A.barColor}`);
324: lines.push(`skinparam ActivityArrowColor ${A.arrowColor}`);
325: lines.push(`skinparam ActivityArrowFontColor ${A.arrowFontColor}`);
328: lines.push(`skinparam ComponentBackgroundColor ${Comp.componentBg}`);
329: lines.push(`skinparam ComponentBorderColor ${Comp.componentBorder}`);
330: lines.push(`skinparam ComponentFontColor ${Comp.componentFontColor}`);
331: lines.push(`skinparam ComponentInterfaceBackgroundColor ${Comp.interfaceBg}`);
332: lines.push(`skinparam ComponentInterfaceBorderColor ${Comp.interfaceBorder}`);
333: lines.push(`skinparam DatabaseBackgroundColor ${Comp.databaseBg}`);
334: lines.push(`skinparam DatabaseBorderColor ${Comp.databaseBorder}`);
335: lines.push(`skinparam CloudBackgroundColor ${Comp.cloudBg}`);
336: lines.push(`skinparam CloudBorderColor ${Comp.cloudBorder}`);
337: lines.push(`skinparam NodeBackgroundColor ${Comp.nodeBg}`);
338: lines.push(`skinparam NodeBorderColor ${Comp.nodeBorder}`);
339: if (Comp.packageStyle) lines.push(`skinparam PackageStyle ${Comp.packageStyle}`);
342: lines.push(`skinparam StateBackgroundColor ${St.stateBg}`);
343: lines.push(`skinparam StateBorderColor ${St.stateBorder}`);
344: lines.push(`skinparam StateFontColor ${St.stateFontColor}`);
345: lines.push(`skinparam StateStartColor ${St.startColor}`);
346: lines.push(`skinparam StateEndColor ${St.endColor}`);
347: lines.push(`skinparam StateArrowColor ${St.arrowColor}`);
350: lines.push(`skinparam UsecaseActorBackgroundColor ${U.actorBg}`);
351: lines.push(`skinparam UsecaseActorBorderColor ${U.actorBorder}`);
352: lines.push(`skinparam UsecaseBackgroundColor ${U.usecaseBg}`);
353: lines.push(`skinparam UsecaseBorderColor ${U.usecaseBorder}`);
354: lines.push(`skinparam UsecaseFontColor ${U.usecaseFontColor}`);
355: lines.push(`skinparam UsecaseArrowColor ${U.arrowColor}`);
358: lines.push(`skinparam NoteBackgroundColor ${N.bg}`);
359: lines.push(`skinparam NoteBorderColor ${N.border}`);
360: lines.push(`skinparam NoteFontColor ${N.fontColor}`);
361: lines.push(`skinparam NoteFontSize ${N.fontSize}`);
366: export function parseSkinparams(source: string): Partial<StyleProperties> {
369: const m = source.match(new RegExp(`skinparam\\s+${key}\\s+([^\\n]+)`, 'i'));
```

