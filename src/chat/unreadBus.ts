/** Tiny event bus so the chat page can tell the shell that read state changed. */

export const UNREAD_EVENT = 'goyboy:chat-unread';
export const CHAT_NOTIFY_KEY = 'goyboy:chatNotify';

export function announceUnreadChange() {
  window.dispatchEvent(new Event(UNREAD_EVENT));
}

export function chatNotifyEnabled(): boolean {
  try {
    return window.localStorage.getItem(CHAT_NOTIFY_KEY) === '1';
  } catch {
    return false;
  }
}
