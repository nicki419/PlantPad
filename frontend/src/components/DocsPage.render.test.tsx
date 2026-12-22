// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../settings';
import { DocsPage } from './DocsPage';

const props = {
  settings: DEFAULT_SETTINGS,
  darkMode: false,
  onToggleDark: () => {},
  onSettingsChange: () => {},
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.body.appendChild(document.createElement('div'));
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('DocsPage', () => {
  it('keeps docs navigation visible when the slug cannot be resolved', async () => {
    await act(() => { root.render(<DocsPage {...props} slug="does-not-exist" />); });

    const nav = container.querySelector('nav[aria-label="Documentation"]');
    expect(nav?.querySelector('a[href="/docs/index"]')?.textContent).toBe('Overview');
    expect(nav?.querySelector('a[aria-current]')).toBeNull();
    expect(container.querySelector('.markdown-viewer [role="status"]')?.textContent)
      .toBe('Could not load “docs/does-not-exist.md”.');
  });

  it.each([null, 'index'])('selects and renders the bundled Overview for slug %j', async (slug) => {
    await act(() => { root.render(<DocsPage {...props} slug={slug} />); });
    await act(async () => { await vi.dynamicImportSettled(); });

    const currentLink = container.querySelector('nav[aria-label="Documentation"] a[aria-current="page"]');
    expect(currentLink?.textContent).toBe('Overview');
    expect(currentLink?.getAttribute('href')).toBe('/docs/index');
    expect(container.querySelector('.markdown-viewer h1')?.textContent).toBe('PlantPad Documentation');
    expect(container.querySelector('.markdown-viewer [role="status"]')).toBeNull();
  });
});
