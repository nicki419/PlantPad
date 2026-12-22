import { useState } from 'react';
import { resolveAvatar } from '../lib/gravatar';

interface AvatarProps {
  email: string;
  /** Optional custom avatar URL; when blank, Gravatar is used for the email. */
  avatarUrl?: string;
  nickname?: string | null;
  size?: number;
  onClick?: () => void;
  title?: string;
  className?: string;
  /** Render as a non-interactive span (for embedding inside a parent button) */
  inline?: boolean;
}

export function Avatar({
  email, avatarUrl, nickname, size = 30,
  onClick, title, className = 'avatar-img', inline = false,
}: AvatarProps) {
  // Track the URL that failed so a new email/avatar URL automatically retries.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const model = resolveAvatar({ email, avatarUrl, nickname, size });
  const src = model.src && model.src !== failedUrl ? model.src : null;

  const content = src ? (
    <img
      src={src}
      alt={model.initial}
      referrerPolicy="no-referrer"
      decoding="async"
      style={{ width: '100%', height: '100%', borderRadius: '50%', display: 'block', objectFit: 'cover' }}
      onError={() => setFailedUrl(src)}
    />
  ) : model.initial;

  if (inline) {
    return (
      <span
        className={className}
        style={{ width: size, height: size, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: '50%', flexShrink: 0 }}
        title={title ?? model.title}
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
      title={title ?? model.title}
    >
      {content}
    </button>
  );
}
