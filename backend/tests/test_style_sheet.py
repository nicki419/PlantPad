import pytest

from app import style_sheet
from app.models import StyleClass, StyleDeclaration


def make_class(name='warn', declarations=None, scopes=()):
    if declarations is None:
        declarations = [('BackgroundColor', '#FDE68A')]
    return StyleClass(
        name=name,
        declarations=[StyleDeclaration(property=prop, value=value) for prop, value in declarations],
        scopes=list(scopes),
    )


def test_serialize_empty_sheet():
    assert style_sheet.serialize_style_sheet([]) == ''
    assert style_sheet.serialize_style_sheet(None) == ''


def test_serialize_golden_sheet():
    classes = [
        make_class(declarations=[
            ('BackgroundColor', '#FDE68A'), ('LineColor', '#B45309'), ('FontColor', '#7C2D12'),
        ]),
        make_class('seq-only', [('LineStyle', 'dashed')], ['sequenceDiagram']),
    ]
    assert style_sheet.serialize_style_sheet(classes) == """' PlantPad classes: START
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
"""


def test_unscoped_classes_follow_registry_order():
    sheet = style_sheet.serialize_style_sheet([make_class('zebra'), make_class('ant')])
    assert sheet.index('.pp-zebra {') < sheet.index('.pp-ant {')
    assert sheet.index('hide <<pp-zebra>>') < sheet.index('hide <<pp-ant>>')


def test_scoped_classes_appear_only_in_ordered_sections():
    classes = [
        make_class('zebra', scopes=['usecase', 'classDiagram']),
        make_class('ant', scopes=['classDiagram']),
    ]
    lines = style_sheet.serialize_style_sheet(classes).splitlines()
    assert lines[lines.index('<style>') + 1:lines.index('</style>')] == [
        'classDiagram {', '  .pp-zebra {', '    BackgroundColor #FDE68A', '  }',
        '  .pp-ant {', '    BackgroundColor #FDE68A', '  }', '}',
        'usecase {', '  .pp-zebra {', '    BackgroundColor #FDE68A', '  }', '}',
    ]


def test_compose_legacy_style_preserves_exact_text():
    legacy = ' \r\nskinparam shadowing false\r\n\t'
    assert style_sheet.compose_global_style([], legacy) == legacy
    assert style_sheet.compose_global_style([], '') == ''
    assert style_sheet.compose_global_style(None, None) == ''


def test_compose_prepends_sheet_without_altering_legacy():
    classes = [make_class()]
    legacy = ' \r\nskinparam shadowing false\r\n\t'
    sheet = style_sheet.serialize_style_sheet(classes)
    assert style_sheet.compose_global_style(classes, legacy) == sheet + legacy
    assert style_sheet.compose_global_style(classes, None) == sheet


def test_compose_prepends_classes_without_altering_generated_css():
    classes = [make_class()]
    generated = (
        "' PlantPad generated style: START\r\n"
        "<style>\r\nroot { Shadowing 0 }  \r\n</style>\r\n"
        "' PlantPad generated style: END"
    )
    assert style_sheet.compose_global_style([], generated) == generated
    assert style_sheet.compose_global_style(classes, generated) == style_sheet.serialize_style_sheet(classes) + generated


def test_validation_normalizes_name_value_and_scopes():
    original = make_class(' WarN ', [('fontColor', ' red ')], ['USECASE', 'CLASSDIAGRAM', 'usecase'])
    original.description = '  Keep this verbatim  '
    classes, warnings = style_sheet.validate_classes([original])
    assert classes == [StyleClass(
        name='warn', description=original.description,
        declarations=[StyleDeclaration(property='fontColor', value='red')],
        scopes=['classDiagram', 'usecase'],
    )]
    assert warnings == []


def test_validation_is_idempotent():
    original = make_class(' WarN ', [('LineStyle', ' dashed ')], ['USECASE', 'CLASSDIAGRAM', 'usecase'])
    normalized, warnings = style_sheet.validate_classes([original])
    assert style_sheet.validate_classes(normalized) == (normalized, warnings)
    assert style_sheet.validate_classes(None) == ([], [])


def test_repeated_property_keeps_first_position_and_last_value():
    original = make_class(declarations=[('FontColor', 'red'), ('LineColor', 'blue'), ('FontColor', 'black')])
    classes, _ = style_sheet.validate_classes([original])
    lines = style_sheet.serialize_style_sheet(classes).splitlines()
    assert lines[lines.index('.pp-warn {') + 1:lines.index('}')] == ['  FontColor black', '  LineColor blue']


@pytest.mark.parametrize('name', ['my class', 'my_class', 'Warn!', '1abc', 'a' * 41, '', '  '])
def test_invalid_names(name):
    with pytest.raises(style_sheet.StyleClassesInvalid) as exc:
        style_sheet.validate_classes([make_class(name)])
    assert exc.value.rule == 'invalid-name'
    assert exc.value.field == 'classes[0].name'


def test_duplicate_normalized_name():
    with pytest.raises(style_sheet.StyleClassesInvalid) as exc:
        style_sheet.validate_classes([make_class('Warn'), make_class('warn')])
    assert exc.value.rule == 'duplicate-name'
    assert exc.value.field == 'classes[1].name'
    assert 'warn' in exc.value.error


def test_empty_declarations_are_invalid():
    with pytest.raises(style_sheet.StyleClassesInvalid) as exc:
        style_sheet.validate_classes([make_class(declarations=[])])
    assert exc.value.rule == 'empty-declarations'
    assert exc.value.field == 'classes[0].declarations'


@pytest.mark.parametrize('prop', ['Bad Prop', '1x', 'FontColor\n'])
def test_invalid_properties(prop):
    with pytest.raises(style_sheet.StyleClassesInvalid) as exc:
        style_sheet.validate_classes([make_class(declarations=[(prop, 'red')])])
    assert exc.value.rule == 'invalid-property'
    assert exc.value.field == 'classes[0].declarations[0].property'


@pytest.mark.parametrize('value', ['a;b', 'a{b', 'a}b', 'a\nb', 'a\rb', '', '  ', 'a' * 201])
def test_invalid_values(value):
    with pytest.raises(style_sheet.StyleClassesInvalid) as exc:
        style_sheet.validate_classes([make_class(declarations=[('FontColor', value)])])
    assert exc.value.rule == 'invalid-value'
    assert exc.value.field == 'classes[0].declarations[0].value'


def test_unknown_scope_is_invalid():
    with pytest.raises(style_sheet.StyleClassesInvalid) as exc:
        style_sheet.validate_classes([make_class(scopes=['usecaseDiagram'])])
    assert exc.value.rule == 'unknown-scope'
    assert exc.value.field == 'classes[0].scopes'


def test_unknown_property_is_warned_and_serialized():
    classes, warnings = style_sheet.validate_classes([make_class(declarations=[('LineStyle', 'dashed')])])
    assert warnings == ["unknown style property 'LineStyle' in class 'warn'"]
    assert '  LineStyle dashed\n' in style_sheet.serialize_style_sheet(classes)


def test_selectors_are_normalized_and_deduplicated_in_first_seen_order():
    assert style_sheet.selectors('.pp-Zed {} .pp-ab-c {} .pp-zed {} .other {}') == ['zed', 'ab-c']


def test_selectors_from_inline_style_read_only_style_blocks():
    source = '.pp-outside\n<style>\n.pp-Zed {}\n</style>\n<style>.pp-zed {} .pp-abc {}</style>'
    assert style_sheet.selectors_from_inline_style(source) == ['zed', 'abc']


def test_unresolved_references_are_sorted_and_unique():
    source = 'class One <<pp-Zed>> <<pp-abc>> <<pp-zed>> <<semantic>>'
    assert style_sheet.unresolved_references(source) == [
        "unresolved style class 'abc' (no definition in the active style)",
        "unresolved style class 'zed' (no definition in the active style)",
    ]


def test_structured_class_resolves_reference():
    assert style_sheet.unresolved_references('class One <<pp-Warn>>', [make_class()]) == []


def test_composed_global_class_resolves_reference():
    prelude = style_sheet.compose_global_style([make_class()], '')
    assert style_sheet.unresolved_references('class One <<pp-warn>>', global_style=prelude) == []


def test_inline_class_resolves_reference():
    source = '<style>\n.pp-warn {\n  FontColor red\n}\n</style>\nclass One <<pp-warn>>'
    assert style_sheet.unresolved_references(source) == []


def test_injected_hide_is_not_scanned_as_reference():
    prelude = 'hide <<pp-injected-only>> stereotype\n'
    assert style_sheet.unresolved_references('class One', global_style=prelude) == []
