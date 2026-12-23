import { md5Hex } from './md5';

export const DEFAULT_GRAVATAR_BASE_URL = 'https://secure.gravatar.com/avatar/';
export const DEFAULT_GRAVATAR_DEFAULT_IMAGE = 'mp';

function configuredBaseUrl(): string {
  const base = (import.meta.env.VITE_GRAVATAR_BASE_URL ?? '').trim() || DEFAULT_GRAVATAR_BASE_URL;
  return base.endsWith('/') ? base : `${base}/`;
}

export const GRAVATAR_BASE_URL = configuredBaseUrl();
export const GRAVATAR_DEFAULT_IMAGE =
  (import.meta.env.VITE_GRAVATAR_DEFAULT_IMAGE ?? '').trim() || DEFAULT_GRAVATAR_DEFAULT_IMAGE;

/**
 * Normalize an email the way Gravatar expects: trim surrounding whitespace and
 * lowercase the whole address before hashing.
 */
export function normalizeGravatarEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** MD5 hash of the normalized email, or null when there is no usable email. */
export function gravatarHash(email: string): string | null {
  const normalized = normalizeGravatarEmail(email);
  if (!normalized) return null;
  return md5Hex(normalized);
}

/**
 * Build a Gravatar URL for the normalized email. The image is requested at
 * 2x the display size, and `d=mp` asks Gravatar for a 200-response default
 * image instead of a 404 (so missing accounts do not log network errors).
 * Returns null for empty/missing emails so callers can use their local fallback.
 */
export function gravatarUrl(email: string, size: number): string | null {
  const hash = gravatarHash(email);
  if (!hash) return null;
  const pixels = Math.max(1, Math.round(size * 2));
  const params = new URLSearchParams({
    d: GRAVATAR_DEFAULT_IMAGE,
    s: String(pixels),
  });
  return `${GRAVATAR_BASE_URL}${hash}?${params.toString()}`;
}

export interface AvatarModelInput {
  email: string;
  /** Explicit custom avatar URL; takes precedence over Gravatar. */
  avatarUrl?: string;
  nickname?: string | null;
  size?: number;
  imageFailed?: boolean;
}

export interface AvatarModel {
  /** Image URL to render, or null when the local fallback should be shown. */
  src: string | null;
  /** Local fallback (first letter of nickname, else email, else '?'). */
  initial: string;
  /** Hover label. */
  title: string;
}

/** Pure resolution of what an Avatar should display. */
export function resolveAvatar({
  email,
  avatarUrl,
  nickname,
  size = 30,
  imageFailed = false,
}: AvatarModelInput): AvatarModel {
  const initial = ((nickname?.trim() || email.trim()) || '?').charAt(0).toUpperCase();
  const candidate = avatarUrl?.trim() || gravatarUrl(email, size);
  return {
    src: candidate && !imageFailed ? candidate : null,
    initial,
    title: email,
  };
}
