/**
 * Not every end of a session is a sign-out. An expired token ends the session
 * on its own and must not throw away the progress on this device; only the
 * person pressing "Abmelden" should clear it.
 *
 * The intent is recorded in `sessionStorage`, so it belongs to this tab and
 * disappears with it, and it is consumed by the one auth event it explains.
 */

const KEY = 'goyboy.signout.requested';

export function markExplicitSignOut() {
  try {
    sessionStorage.setItem(KEY, '1');
  } catch {
    /* storage blocked – treated as an automatic end of session */
  }
}

/** Clears the marker when the sign-out itself failed (offline, server error). */
export function clearExplicitSignOut() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing recorded */
  }
}

/** True exactly once, for the sign-out that the person asked for. */
export function takeExplicitSignOut(): boolean {
  try {
    const requested = sessionStorage.getItem(KEY) === '1';
    sessionStorage.removeItem(KEY);
    return requested;
  } catch {
    return false;
  }
}
