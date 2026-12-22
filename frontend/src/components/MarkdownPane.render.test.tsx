import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { MarkdownPane } from './MarkdownPane';

it('shows the workspace path, preview label and rendered Markdown', () => {
  const markup = renderToStaticMarkup(
    <MarkdownPane source="# Project notes" path="docs/notes.markdown" maximized={false} onMaximize={() => {}} />,
  );

  expect(markup).toContain('Markdown preview');
  expect(markup).toContain('>docs/notes.markdown</span>');
  expect(markup).toContain('<div class="markdown-viewer"><h1>Project notes</h1></div>');
});
