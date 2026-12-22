import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MARKDOWN_MAX_CHARS } from '../lib/markdown';
import { MarkdownViewer } from './MarkdownViewer';

describe('MarkdownViewer', () => {
  it('renders Markdown and GFM as semantic elements', () => {
    const source = [
      '# Hi',
      '- List item',
      '[External](https://example.com) [Local](/guide.md)',
      '```ts\nconst answer = 42;\n```',
      '| Heading |\n| --- |\n| Cell |',
      '> Quoted text',
      '![Diagram](/diagram.png)',
    ].join('\n\n');
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} className="extra" />);

    expect(markup).toContain('class="markdown-viewer extra"');
    expect(markup).toContain('<h1>Hi</h1>');
    expect(markup).toContain('<ul>');
    expect(markup).toContain('<li>List item</li>');
    expect(markup).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">External</a>');
    expect(markup).toContain('<a href="/guide.md">Local</a>');
    expect(markup).toContain('<pre><code class="language-ts">const answer = 42;');
    expect(markup).toContain('<table>');
    expect(markup).toContain('<th>Heading</th>');
    expect(markup).toContain('<td>Cell</td>');
    expect(markup).toMatch(/<blockquote>\s*<p>Quoted text<\/p>/);
    expect(markup).toMatch(/<img(?=[^>]*src="\/diagram\.png")(?=[^>]*alt="Diagram")(?=[^>]*loading="lazy")/);
  });

  it('keeps footnote anchor IDs and accessibility metadata', () => {
    const source = 'A note[^one].\n\n[^one]: Note text.';
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} />);

    expect(markup).toContain('id="user-content-fnref-one"');
    expect(markup).toContain('href="#user-content-fnref-one"');
    expect(markup).toContain('aria-describedby="footnote-label"');
  });

  it('ignores raw HTML and strips unsafe URL schemes', () => {
    const source = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '[x](javascript:alert(1))',
      '![Blocked image](data:image/png;base64,AAAA)',
    ].join('\n\n');
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} />);

    expect(markup).not.toContain('<script');
    expect(markup).not.toContain('onerror=');
    expect(markup).toContain('>x</a>');
    expect(markup).not.toMatch(/href="javascript:/i);
    expect(markup).not.toMatch(/src="data:/i);
  });

  it.each(['', ' \n\t '])('renders the empty fallback for %j even when a path is set', (source) => {
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} path="notes.md" />);

    expect(markup).toMatch(/<p class="markdown-viewer-fallback"[^>]*>Nothing to preview\.<\/p>/);
  });

  it('renders the size fallback before parsing oversized content', () => {
    const source = 'x'.repeat(MARKDOWN_MAX_CHARS + 1);
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} />);

    expect(markup).toContain('Document is too large to preview (200,001 characters; limit 200,000).');
  });

  it('renders a path-specific fallback immediately without a loader or project ID', () => {
    const markup = renderToStaticMarkup(<MarkdownViewer path="docs/notes.md" />);

    expect(markup).toContain('<div class="markdown-viewer">');
    expect(markup).toContain('Could not load “docs/notes.md”.');
  });

  it('renders the initial loading fallback before effects run for either loader', () => {
    const custom = renderToStaticMarkup(<MarkdownViewer path="docs/notes.md" loadDocument={async () => '# Hi'} />);
    const project = renderToStaticMarkup(<MarkdownViewer path="docs/notes.md" projectId={1} />);

    expect(custom).toContain('Loading document…');
    expect(project).toContain('Loading document…');
  });
});
