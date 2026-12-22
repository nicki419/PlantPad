import { describe, expect, it } from 'vitest';
import { classifyMarkdownSource, isMarkdownPath, MARKDOWN_MAX_CHARS } from './markdown';

describe('isMarkdownPath', () => {
  it('accepts Markdown basenames and workspace paths case-insensitively', () => {
    expect(isMarkdownPath('README.md')).toBe(true);
    expect(isMarkdownPath('docs/Release.MARKDOWN')).toBe(true);
    expect(isMarkdownPath('.docs/README.MD')).toBe(true);
  });

  it('rejects dotfiles and other extensions', () => {
    expect(isMarkdownPath('docs/.hidden.md')).toBe(false);
    expect(isMarkdownPath('.markdown')).toBe(false);
    expect(isMarkdownPath('notes.md.txt')).toBe(false);
    expect(isMarkdownPath('')).toBe(false);
  });
});

describe('classifyMarkdownSource', () => {
  it.each([undefined, null, '', ' \n\t '])('classifies %j as empty', (source) => {
    expect(classifyMarkdownSource(source)).toEqual({ kind: 'empty' });
  });

  it('preserves the original content, including significant whitespace', () => {
    const source = '    code\n\n';
    expect(classifyMarkdownSource(source)).toEqual({ kind: 'ok', content: source });
  });

  it('accepts exactly the limit and rejects one character beyond it', () => {
    const source = 'x'.repeat(MARKDOWN_MAX_CHARS);
    expect(classifyMarkdownSource(source)).toEqual({ kind: 'ok', content: source });
    expect(classifyMarkdownSource(`${source}x`)).toEqual({
      kind: 'too-large',
      chars: MARKDOWN_MAX_CHARS + 1,
    });
  });
});
