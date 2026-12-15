import type { SaveStorageAdapter } from '../core/persistence/storageAdapter';

export const DEFAULT_SAVE_STORAGE_KEY = 'grabookreaders_save_v1';

/**
 * Adapter zapisu oparty o localStorage przeglądarki z bezpieczną obsługą błędów (quota / prywatny tryb / SSR).
 */
export class LocalStorageAdapter implements SaveStorageAdapter {
  constructor(private readonly storageKey = DEFAULT_SAVE_STORAGE_KEY) {}

  loadRaw(): string | null {
    try {
      if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
        return null;
      }
      return globalThis.localStorage.getItem(this.storageKey);
    } catch {
      return null;
    }
  }

  saveRaw(payload: string): void {
    try {
      if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
        return;
      }
      globalThis.localStorage.setItem(this.storageKey, payload);
    } catch {
      // Ignoruj błędy limitu przestrzeni lub zablokowanego storage
    }
  }

  clear(): void {
    try {
      if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
        return;
      }
      globalThis.localStorage.removeItem(this.storageKey);
    } catch {
      // Ignoruj błędy niedostępnego localStorage
    }
  }
}
