/**
 * Abstrakcja warstwy trwałego zapisu dla core/ — bez bezpośredniego odwołania do API przeglądarki.
 */
export interface SaveStorageAdapter {
  loadRaw(): string | null;
  saveRaw(payload: string): void;
  clear(): void;
}

/**
 * Deterministyczny adapter zapisu w pamięci operacyjnej (do testów jednostkowych i środowisk bez DOM).
 */
export class MemoryStorageAdapter implements SaveStorageAdapter {
  private payload: string | null = null;

  constructor(initialPayload: string | null = null) {
    this.payload = initialPayload;
  }

  loadRaw(): string | null {
    return this.payload;
  }

  saveRaw(payload: string): void {
    this.payload = payload;
  }

  clear(): void {
    this.payload = null;
  }
}
