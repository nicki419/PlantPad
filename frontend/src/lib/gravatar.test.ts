import { describe, expect, it } from 'vitest';
import { gravatarHash, gravatarUrl, normalizeGravatarEmail, resolveAvatar } from './gravatar';

describe('Gravatar URL generation', () => {
  it('normalizes the email by trimming and lowercasing', () => {
    expect(normalizeGravatarEmail('  Nick@Example.COM \n')).toBe('nick@example.com');
    expect(gravatarHash(' Nick@Example.COM ')).toBe('484f70e21a3d3480e013519f8236bb86');
  });

  it('matches the Gravatar documentation hash', () => {
    expect(gravatarHash('MyEmailAddress@example.com ')).toBe('0bc83cb571cd1c50ba6f3e8a78ef1346');
  });

  it('builds a secure Gravatar URL with a 2x size and mp default', () => {
    const url = gravatarUrl('Nick@Example.com', 30);
    expect(url).toBe('https://secure.gravatar.com/avatar/484f70e21a3d3480e013519f8236bb86?d=mp&s=60');
    expect(url).not.toContain('nick@example.com');
  });

  it('returns no hash or URL for missing, empty or whitespace-only emails', () => {
    for (const email of ['', '   ', '\t\n']) {
      expect(gravatarHash(email)).toBeNull();
      expect(gravatarUrl(email, 32)).toBeNull();
    }
  });
});

describe('resolveAvatar', () => {
  it('uses Gravatar by default and prefers an explicit custom avatar URL', () => {
    expect(resolveAvatar({ email: 'nick@example.com', size: 30 })).toMatchObject({
      src: 'https://secure.gravatar.com/avatar/484f70e21a3d3480e013519f8236bb86?d=mp&s=60',
      initial: 'N',
    });
    expect(resolveAvatar({
      email: 'nick@example.com',
      avatarUrl: '  https://cdn.example.com/me.png ',
    }).src).toBe('https://cdn.example.com/me.png');
  });

  it('falls back to the local initial when the image fails or email is empty', () => {
    expect(resolveAvatar({
      email: 'nick@example.com',
      size: 30,
      imageFailed: true,
    })).toMatchObject({ src: null, initial: 'N' });

    expect(resolveAvatar({ email: '', nickname: '  ada  ' })).toMatchObject({
      src: null,
      initial: 'A',
    });
    expect(resolveAvatar({ email: '   ' })).toMatchObject({ src: null, initial: '?' });
  });
});
