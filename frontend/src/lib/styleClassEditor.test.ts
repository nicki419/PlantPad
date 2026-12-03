import { describe, expect, it } from 'vitest';
import { STYLE_BLOCK_END, STYLE_BLOCK_START } from '../editor/styleBlocks';
import { DEFAULT_PROPERTIES, generateStyleSheet } from './styleProperties';
import type { StyleClass } from '../api/client';
import { classDefinitionWarnings, newStyleClass, normaliseStyleClassName, splitAppliedClassStyle, styleClassesInSource, validateStyleClasses } from './styleClassEditor';

describe('style classes in source', () => {
  it('does not mistake generated markers for applied preset markers', () => {
    const block = generateStyleSheet(DEFAULT_PROPERTIES);
    const lines = block.split('\n');
    expect(lines[0]).not.toBe(STYLE_BLOCK_START);
    expect(lines[lines.length - 1]).not.toBe(STYLE_BLOCK_END);
    // Even a generated-wrapper lookalike with a leading class marker is not a preset.
    const source = block.replace('\n', "\n' PlantPad classes: START\n");
    expect(splitAppliedClassStyle(source)).toEqual({ diagramSource: source });
  });

  it('finds a class in an applied style block', () => {
    const source = `@startuml
' PlantPad Style: START
' PlantPad classes: START
hide <<pp-alert>> stereotype
<style>
.pp-alert {
  BackgroundColor #FDE68A
  LineColor #B45309
}
</style>
' PlantPad classes: END
skinparam shadowing false
' PlantPad Style: END
class Payment <<pp-alert>>
@enduml`;
    expect(styleClassesInSource(source)).toEqual(['alert']);
  });

  it('deduplicates inline selectors in first-seen order', () => {
    expect(styleClassesInSource('<style>.pp-warn {} .pp-info-2 {} .pp-warn {}</style>')).toEqual(['warn', 'info-2']);
  });

  it('does not count stereotype references as definitions', () => {
    expect(styleClassesInSource('class Payment <<pp-warn>>')).toEqual([]);
  });

  it('does not count hide directives as definitions', () => {
    expect(styleClassesInSource('hide <<pp-x>> stereotype')).toEqual([]);
  });

  it('skips selectors with an uppercase prefix or name', () => {
    expect(styleClassesInSource('<style>.Pp-Upper {} .pp-Upper {} .pp-mixedCase {}</style>')).toEqual([]);
  });

  it('returns no classes for empty or undefined source', () => {
    expect(styleClassesInSource('')).toEqual([]);
    expect(styleClassesInSource(undefined)).toEqual([]);
  });

  it('ignores commented-out selectors and selectors outside style blocks', () => {
    const source = `@startuml
' <style>.pp-line-comment {}</style>
/' <style>.pp-block-comment {}</style> '/
.pp-outside {}
<style>
  ' .pp-comment {}
  /* .pp-css-comment {} */
  .pp-real {}
</style>
@enduml`;
    expect(styleClassesInSource(source)).toEqual(['real']);
  });
});

const warn: StyleClass = { name: 'warn', declarations: [{ property: 'BackgroundColor', value: '#FDE68A' }] };

describe('style class definitions', () => {
  it('normalises names by trimming and lowercasing', () => {
    expect(normaliseStyleClassName('  Needs-Review-2  ')).toBe('needs-review-2');
  });

  it('rejects invalid names with the class index', () => {
    for (const name of ['', '2warn', 'a_b', 'a b', 'a'.repeat(41)]) {
      expect(validateStyleClasses([warn, { ...warn, name }])).toEqual(['class 2: name must match ^[a-z][a-z0-9-]{0,39}$']);
    }
  });

  it('rejects duplicate names after normalisation', () => {
    expect(validateStyleClasses([warn, { ...warn, name: ' WARN ' }])).toEqual(['class "warn": duplicate class name']);
  });

  it('requires a declaration in a new class skeleton', () => {
    expect(validateStyleClasses([newStyleClass('warn')])).toEqual(['class "warn": at least one declaration is required']);
  });

  it('reports the index of a declaration with an invalid property', () => {
    for (const property of ['', '2color', 'Line-Color', ' Padding', 'A'.repeat(41)]) {
      expect(validateStyleClasses([{ ...warn, declarations: [...warn.declarations, { property, value: 'red' }] }])).toEqual([
        'class "warn": declaration 2: property must match ^[A-Za-z][A-Za-z0-9]{0,39}$',
      ]);
    }
  });

  it('rejects empty, multiline, overlong, and unsafe declaration values', () => {
    for (const value of ['', '  ', 'a\nb', 'a\rb', 'x'.repeat(201), 'a{b', 'a}b', 'a;b']) {
      expect(validateStyleClasses([{ ...warn, declarations: [{ property: 'FontName', value }] }])).toEqual([
        'class "warn": declaration 1: value must be a nonempty single line of 200 characters or fewer without {, } or ;',
      ]);
    }
  });

  it('rejects unknown scopes', () => {
    expect(validateStyleClasses([{ ...warn, scopes: ['classDiagram', 'nightly'] }])).toEqual(['class "warn": unknown scope "nightly"']);
  });

  it('warns once per unknown property without blocking the class', () => {
    const classes = [{ ...warn, name: ' WARN ', declarations: [
      { property: 'backgroundcolor', value: 'red' },
      { property: 'LineStyle', value: 'solid' }, { property: 'LineStyle', value: 'dashed' },
    ] }];
    expect(validateStyleClasses(classes)).toEqual([]);
    expect(classDefinitionWarnings(classes)).toEqual(["unknown style property 'LineStyle' in class 'warn'"]);
  });

  it('accepts a valid class and an empty class list without warnings', () => {
    const valid = [{ ...warn, scopes: ['SEQUENCEDIAGRAM'], declarations: [{ property: 'FontName', value: '🌱'.repeat(200) }] }];
    expect(validateStyleClasses(valid)).toEqual([]);
    expect(classDefinitionWarnings(valid)).toEqual([]);
    expect(validateStyleClasses([])).toEqual([]);
  });

  it('separates the server-composed class preset from the visual diagram', () => {
    const block = "' PlantPad classes: START\nhide <<pp-warn>> stereotype\n<style>\n.pp-warn { BackgroundColor red }\n</style>\n' PlantPad classes: END";
    const source = `@startuml\n' PlantPad Style: START\n${block}\n' PlantPad Style: END\nclass Test <<pp-warn>>\n@enduml`;
    expect(splitAppliedClassStyle(source)).toEqual({
      diagramSource: '@startuml\nclass Test <<pp-warn>>\n@enduml', block,
    });
  });

  it('leaves legacy styles and standalone text untouched', () => {
    const source = "@startuml\n' PlantPad Style: START\nskinparam shadowing false\n' PlantPad Style: END\nclass Test\n@enduml";
    expect(splitAppliedClassStyle(source)).toEqual({ diagramSource: source });
  });
});
