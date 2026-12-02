/**
 * Lightweight client-side active work guard.
 * Tracks whether the user currently has unsaved edits, an active conversational
 * interview, or an in-progress form submission so deployment updates never
 * force-reload or interrupt active work (Sections 6.2 & 17.12).
 */

const activeWorkTokens = new Set<string>();
const listeners = new Set<() => void>();

export function registerActiveWork(token: string): () => void {
  activeWorkTokens.add(token);
  listeners.forEach((fn) => fn());
  return () => {
    activeWorkTokens.delete(token);
    listeners.forEach((fn) => fn());
  };
}

export function hasActiveWork(): boolean {
  return activeWorkTokens.size > 0;
}

export function subscribeActiveWork(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
