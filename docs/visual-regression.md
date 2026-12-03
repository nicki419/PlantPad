# Visual regression checks for the style studio

`backend/tests/test_style_visual_regression.py` renders the style studio's
themes through the real render pipeline and compares the SVG with golden files
that were produced by the **pre-migration** (skinparam) code. It exists to prove
the migration to `<style>` blocks did not change a single rendered pixel for an
existing theme, and to keep it that way.

## What is covered

| Theme | Sources it is rendered against |
|---|---|
| `studio-default` (the visual editor's `DEFAULT_PROPERTIES`) | all 7 families |
| `distinct-values` (every property gets a unique, clearly visible value) | all 7 families |
| All 16 `STYLE_PRESETS` | sequence, class, component |
| User overrides on top of `studio-default` and `distinct-values` | 2 override documents |

Diagram sources live in `backend/tests/fixtures/visual/sources/`:

| File | Exercises |
|---|---|
| `sequence.puml` | participant, actor, database, box, lifeline/activation, divider, note, **group/alt (class (b) `SequenceGroupBorderColor`)** |
| `classdiagram.puml` | class, abstract class, interface, enum, package/group, notes |
| `component.puml` | component, database, cloud, node, interface, package |
| `activity.puml` | activity, diamond, bar (fork), start/end |
| `state.puml` | state, start/end, transitions |
| `usecase.puml` | actor, usecase, rectangle |
| `notes.puml` | note shapes on elements and links |
| `overrides-legacy-skinparam.puml` | user `skinparam` override written after the theme — must still win |
| `overrides-user-style.puml` | user `<style>` override written after the theme — must still win |

The `distinct-values` theme is the important one for wiring bugs: every colour,
number and boolean is unique, so a rule that targets the wrong widget (or a
property that silently stopped being emitted) cannot hide behind a default that
happens to have the same value.

`test_every_multi_rule_key_has_a_fixture` enforces the class (b) requirement
from `docs/skinparam-to-css-mapping.md` §7.2: every key whose CSS equivalent is
two or more rules must (a) have all of its rules present in the generated sheet
and (b) have a fixture that contains the widgets those rules target. The
`WIDGET_FIXTURES` map in the test names that fixture; a new multi-rule key fails
the test until a fixture is added.

## Running the checks

Prerequisites:

* the pinned PlantUML jar (the version is recorded in the golden manifest;
  the Dockerfile pins the same one),
* node ≥ 23.6 (it imports the frontend's TypeScript modules directly via type
  stripping; on 22.6–23.5 set `NODE_OPTIONS=--experimental-strip-types`),
* the backend test dependencies.

```bash
cd backend
PLANTUML_JAR=/path/to/plantuml.jar python -m pytest tests/test_style_visual_regression.py
```

`PLANTUML_JAR` defaults to `settings.plantuml_jar_path` (`/opt/plantuml/plantuml.jar`).
Without a jar the module skips instead of failing, so the rest of the backend
suite stays runnable on a machine without Java.

A full run does 66 renders and takes roughly a minute.

If a render changes, the failure prints a line diff of the normalised SVG and
writes the actual SVG to pytest's `tmp_path`:

```
rendered output for distinct-values__sequence changed (20 diff lines, first 80 shown).
...
-<path ... fill="#ABDF3A" style="stroke:#3ADF4A;stroke-width:1.5;"/>
+<path ... fill="#ABDF3A" style="stroke:#000000;stroke-width:1.5;"/>
```

## How it works

1. `scripts/visual-regression/dump-style-themes.mjs` imports
   `frontend/src/lib/styleProperties.ts` and `frontend/src/editor/styleBlocks.ts`
   and prints the style block of every theme. It calls `generateStyleSheet` and
   falls back to the old `generateSkinparams`, so the same harness can run on
   both sides of the migration.
2. Each case is rendered with `app.renderer.render_svg(...)`, i.e. through
   style injection, `_sanitize_source`, `align_font_families` and the pinned
   PlantUML jar — not by calling the jar directly, so the whole pipeline is
   covered.
3. The SVG is normalised for things that depend on the input text rather than
   the styling, and nothing else:
   * the random `<filter>` id (new on every render),
   * `data-source-line` / `codeLine` (the injected block has a different line
     count, so line numbers shift),
   * the embedded `<?plantuml-src ...?>` copy of the source,
   * `><` → `>\n<` so a failure produces a readable line diff.
4. The result is compared byte-for-byte with
   `backend/tests/fixtures/visual/golden/<theme>__<source>.svg`.

The golden set was rendered from `main` (commit `a71ea6c`, the last commit
before the migration) with the pinned PlantUML 1.2026.3 jar. The manifest
(`golden/index.json`) records the generator, the jar version and the git ref so
a baseline produced by the new CSS path is rejected
(`test_baselines_come_from_the_skinparam_generator`) instead of quietly
blessing the migration.

## Regenerating the baselines

Only do this when the intended rendering genuinely changes (a new pinned
PlantUML version, a deliberate design change). The baselines must keep coming
from a **pre-migration** tree, otherwise the suite would only compare the CSS
path with itself.

One command, from the repository root:

```bash
PLANTUML_JAR=/path/to/plantuml.jar scripts/regenerate-visual-baselines.sh main
```

The script extracts `main` (or the ref you pass / `BASELINE_REF`) into a
scratch directory, copies the current harness (test module, fixture sources,
theme dump script) into it, renders the goldens with that tree's
frontend/backend, and copies the results back into
`backend/tests/fixtures/visual/golden`. Useful environment variables:
`PYTHON_BIN` (interpreter with the backend requirements plus pytest),
`NODE_BINARY`, `PLANTUML_JAR`.

Afterwards:

```bash
git diff --stat -- backend/tests/fixtures/visual/golden
```

Review the SVG diffs like any other generated artifact. To regenerate from an
already extracted tree, run inside its `backend/`:

```bash
PLANTUML_VISUAL_UPDATE=1 PLANTUML_JAR=/path/to/plantuml.jar \
PLANTUML_VISUAL_BASELINE_REF=main python -m pytest tests/test_style_visual_regression.py
```

## Verifying the suite can fail

The suite is only useful if it notices a styling change. Both halves were
checked by hand:

* changing a ported rule (`SequenceGroupBorderColor` emitting only the `group`
  rule, dropping `groupHeader`) fails `distinct-values__sequence` with the
  header frame border turning black;
* changing a colour inside a preset (`Graphite`'s
  `element { class { BackGroundColor ... } }`) fails
  `preset-graphite__classdiagram`.

Changing a *stylesheet* fact that does not affect the drawing (whitespace,
rule order that resolves to the same declarations, the generator's comments)
does not fail the suite — that is intended.
