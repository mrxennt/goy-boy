export type ProfileRow = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
};

export type Member = ProfileRow & {
  role: 'owner' | 'admin' | 'member';
};

export type MessageRow = {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  kind: 'text' | 'system';
  body: string | null;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  reply_to: string | null;
};

export type Conversation = {
  id: string;
  kind: 'dm' | 'group';
  title: string;
  role: 'owner' | 'admin' | 'member';
  members: Member[];
  lastMessage: MessageRow | null;
  lastReadAt: string;
  unreadCount: number;
  mutedUntil: string | null;
  pinnedMessageId: string | null;
};

export type ReactionRow = {
  message_id: string;
  user_id: string;
  emoji: string;
};

export type PollOption = {
  id: string;
  label: string;
  votes: number;
  mine: boolean;
};

export type Poll = {
  id: string;
  question: string;
  created_at: string;
  options: PollOption[];
  totalVotes: number;
};

export const REPORT_REASONS = [
  ['spam', 'Spam oder Werbung'],
  ['harassment', 'Belästigung'],
  ['hate', 'Hassrede'],
  ['sexual', 'Sexuelle Inhalte'],
  ['violence', 'Gewalt'],
  ['other', 'Sonstiges'],
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number][0];

export function displayName(profile: Pick<ProfileRow, 'display_name' | 'username'>): string {
  return (profile.display_name || profile.username || 'Unbekannt').trim();
}

export function initials(name: string): string {
  const cleaned = name.trim();
  return cleaned ? cleaned.slice(0, 2).toUpperCase() : '??';
}

/** Maps Postgres/PostgREST errors onto something a player can act on. */
export function friendlyError(message: string): string {
  const raw = message.toLowerCase();
  if (raw.includes('rate_limited')) return 'Zu viele Nachrichten in der letzten Minute. Kurz durchatmen.';
  if (raw.includes('duplicate_message')) return 'Diesen Text hast du gerade schon mehrfach geschickt.';
  if (raw.includes('blocked')) return 'Zwischen euch besteht ein Block.';
  if (raw.includes('not_authenticated')) return 'Deine Sitzung ist abgelaufen. Bitte neu anmelden.';
  if (raw.includes('no_user')) return 'Dieses Profil gibt es nicht.';
  if (raw.includes('self_dm')) return 'Mit dir selbst brauchst du keinen Chat.';
  if (raw.includes('too_many_members')) return 'Die Gruppe ist voll (maximal 50).';
  if (raw.includes('not_admin') || raw.includes('not_owner')) return 'Dafür fehlen dir die Rechte.';
  if (raw.includes('transfer_ownership')) return 'Übergib die Gruppe erst an jemand anderen.';
  if (raw.includes('last_owner')) return 'Die Gruppe braucht mindestens einen Owner.';
  if (raw.includes('duplicate key') || raw.includes('23505')) return 'Dieser Benutzername ist schon vergeben.';
  if (raw.includes('not_admin')) return 'Dafür fehlen dir Adminrechte.';
  if (raw.includes('cannot_target_self')) return 'Das geht nicht mit dem eigenen Konto.';
  if (raw.includes('cannot_target_admin')) return 'Admin-Konten lassen sich so nicht bearbeiten.';
  if (raw.includes('last_admin')) return 'Der letzte Admin kann sich nicht selbst entfernen.';
  if (raw.includes('weak_password')) return 'Das Passwort braucht mindestens 8 Zeichen.';
  if (raw.includes('password_too_long')) return 'Das Passwort ist zu lang (maximal 72 Zeichen).';
  if (raw.includes('no_user')) return 'Dieses Konto gibt es nicht mehr.';
  if (raw.includes('no_report')) return 'Diese Meldung gibt es nicht mehr.';
  if (raw.includes('no_message')) return 'Diese Nachricht wurde schon entfernt.';
  if (raw.includes('row-level security') || raw.includes('permission denied')) return 'Das darf dein Konto nicht.';
  if (raw.includes('failed to fetch') || raw.includes('network')) return 'Keine Verbindung zu Supabase.';
  return message;
}
