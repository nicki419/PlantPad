import { useState, useEffect } from 'react';

interface AvatarProps {
  email: string;
  gravatarUrl?: string;
  nickname?: string | null;
  size?: number;
  onClick?: () => void;
  title?: string;
  className?: string;
  /** Render as a non-interactive div (for embedding inside a parent button) */
  inline?: boolean;
}

const gravatarCache = new Map<string, string>();

async function computeGravatarUrl(email: string, size: number): Promise<string> {
  const key = email.trim().toLowerCase();
  const cached = gravatarCache.get(key);
  if (cached) return `${cached}?d=mp&s=${size * 2}`;
  const bytes = new TextEncoder().encode(key);
  const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(hashBuf))
    .map(b => b.toString(16).padStart(2, '0')).join('');
  const url = `https://www.gravatar.com/avatar/${hash}`;
  gravatarCache.set(key, url);
  return `${url}?d=mp&s=${size * 2}`;
}

export function Avatar({
  email, gravatarUrl, nickname, size = 30,
  onClick, title, className = 'avatar-img', inline = false,
}: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [computedUrl, setComputedUrl] = useState<string | null>(null);
  const initial = ((nickname?.trim() || email) || '?').charAt(0).toUpperCase();

  useEffect(() => {
    let cancelled = false;
    if (!gravatarUrl && email) {
      computeGravatarUrl(email, size).then(url => {
        if (!cancelled) setComputedUrl(url);
      }).catch(() => {});
    }
    return () => { cancelled = true; };
  }, [email, size, gravatarUrl]);

  const effectiveUrl = gravatarUrl ?? computedUrl;
  const content = effectiveUrl && !imgFailed ? (
    <img
      src={effectiveUrl}
      alt={initial}
      style={{ width: '100%', height: '100%', borderRadius: '50%', display: 'block', objectFit: 'cover' }}
      onError={() => setImgFailed(true)}
    />
  ) : initial;

  if (inline) {
    return (
      <span
        className={className}
        style={{ width: size, height: size, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: '50%', flexShrink: 0 }}
        title={title ?? email}
        aria-hidden="true"
      >
        {content}
      </span>
    );
  }

  return (
    <button
      className={className}
      style={{ width: size, height: size, padding: 0, overflow: 'hidden' }}
      onClick={onClick}
      title={title ?? email}
    >
      {content}
    </button>
  );
}
