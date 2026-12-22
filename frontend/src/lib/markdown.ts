/** Cap the amount of source sent to the Markdown renderer. */
export const MARKDOWN_MAX_CHARS = 200_000;

/** Match Markdown file extensions on non-hidden workspace basenames. */
export function isMarkdownPath(name: string): boolean {
  const basename = name.slice(name.lastIndexOf('/') + 1).toLowerCase();
  return !basename.startsWith('.') && (basename.endsWith('.md') || basename.endsWith('.markdown'));
}

export type MarkdownSourceState =
  | { kind: 'empty' }
  | { kind: 'too-large'; chars: number }
  | { kind: 'ok'; content: string };

/** Check preview eligibility without changing Markdown's significant whitespace. */
export function classifyMarkdownSource(source: string | null | undefined): MarkdownSourceState {
  if (!source?.trim()) return { kind: 'empty' };
  if (source.length > MARKDOWN_MAX_CHARS) return { kind: 'too-large', chars: source.length };
  return { kind: 'ok', content: source };
}
