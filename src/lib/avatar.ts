import { supabase } from './supabase';
import { updateProfile } from './store';

/**
 * Profile pictures: the browser crops the chosen photo to a small square, keeps
 * a copy for itself (so the picture also works without an account) and, when
 * someone is signed in, uploads it to the public `avatars` bucket and points
 * `profiles.avatar_url` at it – that is what the chat shows.
 *
 * Every remote change runs through one queue, so clearing a picture can never
 * land between an upload's storage write and its profile update.
 */

const MAX_INPUT_BYTES = 12 * 1024 * 1024;
const AVATAR_SIZE = 256;
/* Matches the limit in store.ts: a data URL has to fit into localStorage. */
const MAX_STORED_CHARS = 400_000;
const AVATAR_FILE = 'avatar';

let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Das Bild konnte nicht gelesen werden.'));
    };
    image.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Das Bild konnte nicht gespeichert werden.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Centre-crops any picture to a 256 px square. Returns the upload blob and a
 * data URL the local profile can show immediately.
 */
export async function prepareAvatar(file: File): Promise<{ blob: Blob; dataUrl: string }> {
  if (!file.type.startsWith('image/')) throw new Error('Bitte wähle eine Bilddatei aus.');
  if (file.size > MAX_INPUT_BYTES) throw new Error('Das Bild ist zu groß (maximal 12 MB).');

  const image = await loadImage(file);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) throw new Error('Das Bild konnte nicht gelesen werden.');

  const side = Math.min(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Dein Browser kann das Bild nicht verarbeiten.');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(
    image,
    (width - side) / 2,
    (height - side) / 2,
    side,
    side,
    0,
    0,
    AVATAR_SIZE,
    AVATAR_SIZE,
  );

  const blob =
    (await canvasToBlob(canvas, 'image/webp', 0.85)) ??
    (await canvasToBlob(canvas, 'image/jpeg', 0.85));
  if (!blob) throw new Error('Das Bild konnte nicht umgewandelt werden.');

  const dataUrl = await readAsDataUrl(blob);
  if (dataUrl.length > MAX_STORED_CHARS) throw new Error('Das Bild ist zu groß. Bitte wähle ein kleineres.');
  return { blob, dataUrl };
}

export type AvatarUpload =
  | { ok: true; url: string }
  | { ok: false; reason: 'unavailable' | 'signed_out' | 'failed' };

export type AvatarClear = { ok: true } | { ok: false; reason: 'failed' };

/** A photo belongs to a chat account; the profile page asks before offering it. */
export async function accountReady(): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { data } = await supabase.auth.getSession();
    return Boolean(data.session?.user);
  } catch {
    return false;
  }
}

/**
 * Uploads to `<user id>/avatar`, the only path the storage policies allow, and
 * stores the public link on the profile. The `?v=` marker makes browsers pick
 * up a replacement straight away.
 */
export function uploadAvatar(blob: Blob): Promise<AvatarUpload> {
  return enqueue(() => uploadAvatarNow(blob));
}

async function uploadAvatarNow(blob: Blob): Promise<AvatarUpload> {
  if (!supabase) return { ok: false, reason: 'unavailable' };
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) return { ok: false, reason: 'signed_out' };

    const path = `${user.id}/${AVATAR_FILE}`;
    const { error } = await supabase.storage.from('avatars').upload(path, blob, {
      upsert: true,
      cacheControl: '3600',
      contentType: blob.type || 'image/webp',
    });
    if (error) return { ok: false, reason: 'failed' };

    const { data: publicUrl } = supabase.storage.from('avatars').getPublicUrl(path);
    const url = `${publicUrl.publicUrl}?v=${Date.now().toString(36)}`;
    const { data: updated, error: profileError } = await supabase
      .from('profiles')
      .update({ avatar_url: url })
      .eq('id', user.id)
      .select('id');
    /* A missing chat profile would silently drop the link otherwise. */
    if (profileError || !updated?.length) return { ok: false, reason: 'failed' };
    return { ok: true, url };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/**
 * The picture the signed-in account carries. `undefined` means it could not be
 * checked, so a caller must not treat it as "there is none".
 */
export function fetchAccountAvatar(): Promise<string | null | undefined> {
  return enqueue(fetchAccountAvatarNow);
}

async function fetchAccountAvatarNow(): Promise<string | null | undefined> {
  if (!supabase) return undefined;
  try {
    const { data: session } = await supabase.auth.getSession();
    const user = session.session?.user;
    if (!user) return undefined;
    const { data, error } = await supabase
      .from('profiles')
      .select('avatar_url')
      .eq('id', user.id)
      .maybeSingle();
    if (error) return undefined;
    return typeof data?.avatar_url === 'string' && data.avatar_url ? data.avatar_url : null;
  } catch {
    return undefined;
  }
}

/** The profile row is cleared first; the file only goes once that worked. */
function clearRemoteAvatar(): Promise<AvatarClear> {
  return enqueue(clearRemoteAvatarNow);
}

async function clearRemoteAvatarNow(): Promise<AvatarClear> {
  if (!supabase) return { ok: true };
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) return { ok: true };
    const { error } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', user.id);
    if (error) return { ok: false, reason: 'failed' };
    await supabase.storage.from('avatars').remove([`${user.id}/${AVATAR_FILE}`]);
    return { ok: true };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** An emoji replaces the photo everywhere, including the chat profile. */
export function chooseEmojiAvatar(avatar: string) {
  updateProfile({ avatar, avatarUrl: null });
  void clearRemoteAvatar();
}

/** Back to the stored emoji, without a photo anywhere. */
export async function removeAvatarPicture(): Promise<AvatarClear> {
  updateProfile({ avatarUrl: null });
  return clearRemoteAvatar();
}

/**
 * Only a picture from this account's own object in our `avatars` bucket may be
 * rendered. The chat must not turn a hand-edited `avatar_url` into a request to
 * somebody else's server (or another account's picture).
 */
export function avatarSrc(url: string | null | undefined, userId?: string): string | null {
  if (typeof url !== 'string' || url.length > 1000 || !userId) return null;
  try {
    const parsed = new URL(url);
    const base = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
    if (!base) return null;
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    if (parsed.origin !== new URL(base).origin) return null;
    /* Exact path, so `../<other user>/avatar` can never pass as one's own. */
    if (parsed.pathname !== `/storage/v1/object/public/avatars/${userId}/avatar`) return null;
    return url;
  } catch {
    return null;
  }
}
