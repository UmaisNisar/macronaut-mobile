/**
 * Writes made outside the provider — a reply to a notification, handled by
 * lib/replies.ts whether or not a screen is up — announce themselves here, so
 * an open app redraws and sends them rather than waiting for the next sync.
 */

type Listener = () => void;
const listeners = new Set<Listener>();

export function onDataChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function dataChanged(): void {
  for (const listener of listeners) listener();
}
