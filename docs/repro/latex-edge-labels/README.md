# Reproduction: `<latex>` in PlantUML edge labels

Reported as "LaTeX rendering in edge labels", with only this truncated source:

```plantuml
@startuml
A -- B : <latex>\frac{a}{b}</latex>
A -- C : <latex>\text{plain}</latex>
A -- D : <latex>\rotatebox{90}{\text{rot}}</late...
```

The snippet was cut mid-line, so the fourth edge and the closing tag were restored,
and a fifth edge was added with `\frac` inside `\rotatebox` to exercise the nested
parser path. `reproduction.puml` holds the complete source:

```plantuml
@startuml
A -- B : <latex>\frac{a}{b}</latex>
A -- C : <latex>\text{plain}</latex>
A -- D : <latex>\rotatebox{90}{\text{rot}}</latex>
A -- E : <latex>\rotatebox{90}{\frac{a}{b}}</latex>
@enduml
```

## Verdict

PlantUML 1.2026.3 **does** support `<latex>` on edge labels: the arrow-label text
runs through the same `AtomMath` → `ScientificEquationSafe` → `LatexBuilder` path as
notes and node labels, and typeset formulas are emitted as embedded SVG `<image>`
elements. The defect was in the artifact the app shipped, not in PlantUML.

The plain `plantuml-1.2026.3.jar` release bundles JLaTeXMath but **not** Batik. The
SVG conversion of a formula (`net.sourceforge.plantuml.math.ConverterSvg`) calls
`org.apache.batik.dom.GenericDOMImplementation`, so every `<latex>` label throws:

```
java.lang.ClassNotFoundException: org.apache.batik.dom.GenericDOMImplementation
    at net.sourceforge.plantuml.math.ConverterSvg.getSvg(ConverterSvg.java:88)
    at net.sourceforge.plantuml.math.LatexBuilder.getSvg(LatexBuilder.java:77)
    at net.sourceforge.plantuml.math.ScientificEquationSafe.getSvg(ScientificEquationSafe.java:96)
    at net.sourceforge.plantuml.klimt.creole.atom.AtomMath.drawU(AtomMath.java:91)
    at net.sourceforge.plantuml.svek.SvekEdge.drawU(SvekEdge.java:953)
```

PlantUML still exits 0 and writes an SVG, so the render is reported as successful:
each label instead falls back to an un-typeset plain-text rendering of the markup
(`\frac{a}{b}`, `ext{plain}` — the backslash is swallowed, `\rotatebox{90}{...}` is
not rotated). No error panel appears in the preview and the export succeeds, so the
defect is silent from the user's point of view. Notes and node labels fail the same
way; this was never specific to edge labels.

## Fix and evidence

The published `plantuml-pdf-1.2026.3.jar` is the same PlantUML build with
`batik-all` (and `fop`) shaded in. Installing it as `plantuml.jar` makes the
constructs render:

| Construct | Output in the SVG |
|---|---|
| `\frac{a}{b}` | embedded SVG with `jlm_cmmi10` glyph paths and a fraction bar |
| `\text{plain}` | embedded SVG with `jlm_cmr10` glyph paths |
| `\rotatebox{90}{\text{rot}}` | embedded SVG whose group carries `rotate(-90)` |
| `\rotatebox{90}{\frac{a}{b}}` | `rotate(-90)` **and** a fraction bar inside the rotated group |

`reproduction-with-batik.svg` is the exact output of:

```bash
java -DPLANTUML_SECURITY_PROFILE=SECURE -jar plantuml-pdf-1.2026.3.jar -tsvg reproduction.puml
```

`reproduction.png` is the same source rendered with `-tpng` for a quick visual check.
The SVG was produced on OpenJDK 25. The four `<g class="link">` groups each contain
an `<image>` whose `data:image/svg+xml;base64,` payload is the typeset formula,
rotated where the LaTeX asked for it. Rendering the same SVG through CairoSVG (the
PDF/PNG export path) keeps all four labels visible in the PDF.

A non-LaTeX diagram rendered by both jars is byte-identical, so switching artifacts
does not change ordinary diagrams.

## Regenerating

```bash
curl -fsSL -o plantuml-pdf.jar \
  https://github.com/plantuml/plantuml/releases/download/v1.2026.3/plantuml-pdf-1.2026.3.jar
java -DPLANTUML_SECURITY_PROFILE=SECURE -jar plantuml-pdf.jar -tsvg reproduction.puml
```

`backend/tests/test_latex_edge_labels.py` asserts against the committed SVG, so the
suite does not need Java; an optional integration test re-renders the source with
the real jar when one is installed.
