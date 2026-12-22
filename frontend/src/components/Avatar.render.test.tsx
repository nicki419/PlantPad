// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Avatar } from './Avatar';

const gravatar = 'https://secure.gravatar.com/avatar/484f70e21a3d3480e013519f8236bb86?d=mp&s=60';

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

describe('Avatar', () => {
  it('renders a normalized Gravatar image for an email', async () => {
    await act(() => { root.render(<Avatar email=" Nick@Example.com " size={30} inline />); });
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe(gravatar);
    expect(img?.getAttribute('alt')).toBe('N');
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(img?.getAttribute('loading')).toBeNull();
  });

  it('uses the first letter of the nickname as alt and prefers a custom avatar URL', async () => {
    await act(() => {
      root.render(<Avatar email="nick@example.com" nickname=" ada " avatarUrl="https://cdn.example.com/me.png" size={30} inline />);
    });
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('https://cdn.example.com/me.png');
    expect(img?.getAttribute('alt')).toBe('A');
  });

  it('falls back to the local initial when the image errors, and retries after email changes', async () => {
    await act(() => { root.render(<Avatar email="nick@example.com" size={30} inline />); });
    const img = container.querySelector('img');
    expect(img).not.toBeNull();

    await act(() => { img!.dispatchEvent(new Event('error')); });
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('N');

    await act(() => { root.render(<Avatar email="ada@example.com" nickname="Ada" size={30} inline />); });
    const retried = container.querySelector('img');
    expect(retried).not.toBeNull();
    expect(retried?.getAttribute('src')).toContain('https://secure.gravatar.com/avatar/');
    expect(retried?.getAttribute('src')).not.toBe(gravatar);
  });

  it('shows the local initial without an image for empty or whitespace emails', async () => {
    for (const [email, nickname, initial] of [['', '', '?'], ['   ', '  ada ', 'A']] as const) {
      await act(() => { root.render(<Avatar email={email} nickname={nickname} size={30} inline />); });
      expect(container.querySelector('img')).toBeNull();
      expect(container.textContent).toBe(initial);
    }
  });
});
