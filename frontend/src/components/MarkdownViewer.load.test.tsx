// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openFile } from '../api/client';
import { MarkdownViewer, type MarkdownViewerProps } from './MarkdownViewer';

vi.mock('../api/client', () => ({ openFile: vi.fn() }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.mocked(openFile).mockReset();
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function renderViewer(props: MarkdownViewerProps) {
  return act(async () => { root.render(<MarkdownViewer {...props} />); });
}

describe('MarkdownViewer document loading', () => {
  it('shows loading while the custom request is pending and a path-specific status when it rejects', async () => {
    const path = 'docs/missing.md';
    let reject!: (reason: Error) => void;
    const pending = new Promise<string>((_, rejectRequest) => { reject = rejectRequest; });
    const loadDocument = vi.fn().mockReturnValue(pending);

    await renderViewer({ path, loadDocument });

    expect(loadDocument).toHaveBeenCalledExactlyOnceWith(path);
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Loading document…');

    await act(async () => { reject(new Error('File not found')); });

    expect(container.querySelector('[role="status"]')?.textContent).toBe('Could not load “docs/missing.md”.');
  });

  it('renders the custom loader result and reloads when the path changes', async () => {
    const loadDocument = vi.fn()
      .mockResolvedValueOnce('# Loaded')
      .mockResolvedValueOnce('# Next document');

    await renderViewer({ path: 'docs/first.md', loadDocument });

    expect(loadDocument).toHaveBeenCalledExactlyOnceWith('docs/first.md');
    expect(container.querySelector('h1')?.textContent).toBe('Loaded');
    expect(container.querySelector('[role="status"]')).toBeNull();

    await renderViewer({ path: 'docs/next.md', loadDocument });

    expect(loadDocument.mock.calls).toEqual([['docs/first.md'], ['docs/next.md']]);
    expect(container.querySelector('h1')?.textContent).toBe('Next document');
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it('shows a path-specific fallback when openFile rejects', async () => {
    vi.mocked(openFile).mockRejectedValueOnce(new Error('File not found'));

    await renderViewer({ path: 'missing.markdown', projectId: 42 });

    expect(openFile).toHaveBeenCalledExactlyOnceWith('missing.markdown', 42);
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Could not load “missing.markdown”.');
  });

  it('renders the Markdown returned by openFile', async () => {
    vi.mocked(openFile).mockResolvedValueOnce('# Workspace notes');

    await renderViewer({ path: 'notes.markdown', projectId: 42 });

    expect(openFile).toHaveBeenCalledExactlyOnceWith('notes.markdown', 42);
    expect(container.querySelector('h1')?.textContent).toBe('Workspace notes');
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it.each(['', ' \n\t '])('does not load a path when the supplied source is %j', async (source) => {
    const loadDocument = vi.fn().mockResolvedValue('# Should not load');

    await renderViewer({ source, path: 'notes.md', loadDocument, projectId: 42 });

    expect(loadDocument).not.toHaveBeenCalled();
    expect(openFile).not.toHaveBeenCalled();
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Nothing to preview.');
  });
});
