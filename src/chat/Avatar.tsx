import { useEffect, useState, type ReactNode } from 'react';
import { avatarSrc } from '../lib/avatar';

/**
 * A chat avatar: the account picture when it is this member's own file in our
 * `avatars` bucket, initials (or a group icon) otherwise. Keeping the guard in
 * one component means a hand-edited `avatar_url` can never turn into a request
 * to another host inside the chat.
 */
export function ChatAvatar({
  className,
  url,
  userId,
  children,
  badge,
}: {
  className: string;
  url?: string | null;
  userId?: string;
  children: ReactNode;
  badge?: ReactNode;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  const src = broken ? null : avatarSrc(url, userId);
  return (
    <span className={className}>
      {src ? (
        <img className="chat-avatar-img" src={src} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        children
      )}
      {badge}
    </span>
  );
}
