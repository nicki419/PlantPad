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
    expect(markup).toMatch(/<img(?=[^>]*src="\/diagram\.png")(?=[^>]*alt="Diagram")(?=[^>]*loading="lazy")(?=[^>]*referrerPolicy="no-referrer")/i);
  });

  it('renders all six Markdown heading levels as heading elements', () => {
    const levels = [1, 2, 3, 4, 5, 6];
    const source = levels.map(level => `${'#'.repeat(level)} Level ${level}`).join('\n\n');
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} />);

    for (const level of levels) {
      expect(markup).toContain(`<h${level}>Level ${level}</h${level}>`);
    }
  });

  it('renders ordered, nested and GFM task lists', () => {
    const source = [
      '1. First\n   - Nested item\n2. Second',
      '- [x] Done\n- [ ] To do',
    ].join('\n\n');
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} />);

    expect(markup).toMatch(/<ol>\s*<li>First\s*<ul>\s*<li>Nested item<\/li>\s*<\/ul>\s*<\/li>\s*<li>Second<\/li>\s*<\/ol>/);
    expect(markup).toContain('<ul class="contains-task-list">');
    expect(markup).toMatch(/<li class="task-list-item"><input(?=[^>]*\btype="checkbox")(?=[^>]*\bdisabled="")(?=[^>]*\bchecked="")[^>]*> Done<\/li>/);
    expect(markup).toMatch(/<li class="task-list-item"><input(?=[^>]*\btype="checkbox")(?=[^>]*\bdisabled="")(?![^>]*\bchecked=)[^>]*> To do<\/li>/);
  });

  it('opens external links and GFM autolinks separately from local links', () => {
    const source = [
      '[HTTP](http://example.com) [Protocol relative](//example.com/docs)',
      '[Relative](./guide.md) [Fragment](#overview)',
      'https://example.com/autolink',
    ].join('\n\n');
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} />);

    expect(markup).toContain('<a href="http://example.com" target="_blank" rel="noopener noreferrer">HTTP</a>');
    expect(markup).toContain('<a href="//example.com/docs" target="_blank" rel="noopener noreferrer">Protocol relative</a>');
    expect(markup).toContain('<a href="https://example.com/autolink" target="_blank" rel="noopener noreferrer">https://example.com/autolink</a>');
    expect(markup).toContain('<a href="./guide.md">Relative</a>');
    expect(markup).toContain('<a href="#overview">Fragment</a>');
  });

  it('escapes code metacharacters and only wraps fenced code in pre', () => {
    const source = 'Inline `<b>&</b>` here.\n\n```html\n<b>&</b>\n```';
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} />);

    expect(markup).toContain('<p>Inline <code>&lt;b&gt;&amp;&lt;/b&gt;</code> here.</p>');
    expect(markup).toContain('<pre><code class="language-html">&lt;b&gt;&amp;&lt;/b&gt;\n</code></pre>');
    expect(markup.match(/<pre\b/g)).toHaveLength(1);
    expect(markup).not.toContain('<b>');
  });

  it('keeps footnote anchor IDs and accessibility metadata', () => {
    const source = 'A note[^one].\n\n[^one]: Note text.';
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} />);

    expect(markup).toContain('id="user-content-fnref-one"');
    expect(markup).toContain('href="#user-content-fnref-one"');
    expect(markup).toContain('aria-describedby="footnote-label"');
  });

  it('drops raw HTML and event handlers from rendered markup', () => {
    const source = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '<iframe src="https://example.com"></iframe>',
      '<div onclick="alert(1)">Raw div</div>',
      '<style>p { display: none; }</style>',
      'Visible **Markdown**',
    ].join('\n\n');
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} />);

    expect(markup).toContain('<p>Visible <strong>Markdown</strong></p>');
    expect(markup).not.toMatch(/<(?:script|img|iframe|style)\b/i);
    expect(markup).not.toMatch(/\b(?:onerror|onclick)=/i);
    expect(markup).not.toContain('Raw div');
  });

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'vbscript:noop',
    'data:image/png;base64,AAAA',
  ])('neutralizes %s in Markdown links and images', (destination) => {
    const source = `[Blocked link](${destination})\n\n![Blocked image](${destination})`;
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} />);

    expect(markup).toContain('<a>Blocked link</a>');
    expect(markup).toMatch(/<img(?=[^>]*\balt="Blocked image")(?![^>]*\bsrc=)[^>]*>/);
    expect(markup).not.toMatch(/(?:href|src)="(?:javascript|vbscript|data):/i);
  });

  it.each([undefined, null, '', ' \n\t '])('renders the empty status for %j', (source) => {
    const markup = renderToStaticMarkup(<MarkdownViewer source={source} />);
    expect(markup).toContain('<p class="markdown-viewer-fallback" role="status">Nothing to preview.</p>');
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
