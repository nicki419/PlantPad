import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StyleCreator } from './StyleCreator';

const actions = { onSave: () => {}, onCancel: () => {}, saving: false, saveError: '' };

describe('StyleCreator', () => {
  it('prefills a class-only saved style without generating default source', () => {
    const markup = renderToStaticMarkup(<StyleCreator {...actions} initialStyle={{
      name: 'Team style',
      description: 'Existing note',
      source: '',
      classes: [{ name: 'warning', declarations: [{ property: 'LineColor', value: 'red' }], scopes: [] }],
    }} />);

    expect(markup).toContain('value="Team style"');
    expect(markup).toContain('value="Existing note"');
    expect(markup).toMatch(/<textarea[^>]*class="style-raw-editor"[^>]*><\/textarea>/);
    expect(markup).toContain('class="sc-preview-tab">Classes</button>');
    expect(markup).toContain('>Save changes</button>');
  });

  it('still starts a new style in the Visual builder', () => {
    const markup = renderToStaticMarkup(<StyleCreator {...actions} />);
    expect(markup).toContain('class="active">Visual</button>');
    expect(markup).toContain('disabled="">Save style</button>');
  });
});
