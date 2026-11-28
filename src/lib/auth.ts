/**
 * Chat accounts are username + password only. Supabase Auth needs an address,
 * so every account gets a synthetic one that never receives mail; the server
 * function `create_account` writes it with a bcrypt hash and a confirmed
 * address, which keeps the whole flow offline.
 */
export const ACCOUNT_MAIL_DOMAIN = 'users.goyboy.app';

export const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20);
}

export function usernameToEmail(username: string): string {
  return `${normalizeUsername(username)}@${ACCOUNT_MAIL_DOMAIN}`;
}

export function authError(message: string): string {
  const raw = message.toLowerCase();
  if (raw.includes('username_taken')) return 'Dieser Benutzername ist schon vergeben.';
  if (raw.includes('bad_username')) return '3–20 Zeichen: nur a–z, 0–9 und _.';
  if (raw.includes('weak_password')) return 'Das Passwort braucht mindestens 8 Zeichen.';
  if (raw.includes('password_too_long')) return 'Das Passwort ist zu lang (maximal 72 Zeichen).';
  if (raw.includes('invalid login credentials')) return 'Benutzername oder Passwort ist falsch.';
  if (raw.includes('email not confirmed')) return 'Das Konto ist noch nicht freigeschaltet.';
  if (raw.includes('user already registered')) return 'Dieser Benutzername ist schon vergeben.';
  if (raw.includes('rate limit') || raw.includes('too many requests')) return 'Zu viele Versuche. Warte einen Moment.';
  if (raw.includes('failed to fetch') || raw.includes('network')) return 'Keine Verbindung zum Server.';
  if (raw.includes('signups not allowed')) return 'Registrierung ist gerade deaktiviert.';
  return message;
}
