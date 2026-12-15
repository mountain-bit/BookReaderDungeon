import {
  createDefaultBalanceConfig,
  createDefaultContentPack,
  LIBRARY_META,
  REGISTRY_META,
  type ContentEntryJson,
  type ContentPackJson,
  type GameBalanceConfig,
  type LibraryKey,
  type RegistryKey,
} from './types';

export interface DevContentGetResponse {
  readonly pack: ContentPackJson | null;
  readonly balance: GameBalanceConfig | null;
  readonly revision: string;
  readonly filesPresent: readonly string[];
}

export interface DevValidateResponse {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export interface DevContentPutResponse {
  readonly ok: boolean;
  readonly revision: string;
  readonly changedFiles: readonly string[];
  readonly backupId: string | null;
  readonly warnings: readonly string[];
}

export interface DevBackupSummary {
  readonly id: string;
  readonly createdAtIso: string;
  readonly filesCount: number;
  readonly files: readonly string[];
  readonly reason?: string;
}

export interface DevBackupRestoreResponse {
  readonly ok: boolean;
  readonly backupId: string;
  readonly revision: string;
  readonly restoredFiles: readonly string[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Normalizuje niekompletny lub surowy obiekt paczki z dysku do pełnego kontraktu ContentPackJson.
 */
export function normalizeContentPack(rawPack: unknown): ContentPackJson {
  const defaults = createDefaultContentPack();
  if (!isPlainRecord(rawPack)) {
    return defaults;
  }

  const rawRegistries = isPlainRecord(rawPack.registries) ? rawPack.registries : rawPack;
  const registries = {} as Record<RegistryKey, readonly ContentEntryJson[]>;
  for (const meta of REGISTRY_META) {
    const list = rawRegistries[meta.key];
    registries[meta.key] = Array.isArray(list) ? (list as ContentEntryJson[]) : [];
  }

  const rawLibraries = isPlainRecord(rawPack.libraries) ? rawPack.libraries : rawPack;
  const libraries = {} as Record<LibraryKey, readonly Record<string, unknown>[]>;
  for (const meta of LIBRARY_META) {
    const list = rawLibraries[meta.key];
    libraries[meta.key] = Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
  }

  const rawManifest = isPlainRecord(rawPack.manifest) ? rawPack.manifest : {};
  return {
    manifest: {
      ...defaults.manifest,
      ...rawManifest,
    },
    registries,
    libraries,
  };
}

/**
 * Normalizuje obiekt balansu z dysku uzupełniając brakujące sekcje wartościami domyślnymi.
 */
export function normalizeBalanceConfig(rawBalance: unknown): GameBalanceConfig {
  const defaults = createDefaultBalanceConfig();
  if (!isPlainRecord(rawBalance)) {
    return defaults;
  }

  const merged: GameBalanceConfig = {};
  for (const [sectionKey, defaultSection] of Object.entries(defaults)) {
    const incoming = rawBalance[sectionKey];
    merged[sectionKey] = isPlainRecord(incoming)
      ? { ...defaultSection, ...incoming }
      : { ...defaultSection };
  }
  for (const [sectionKey, incoming] of Object.entries(rawBalance)) {
    if (merged[sectionKey] === undefined && isPlainRecord(incoming)) {
      merged[sectionKey] = { ...incoming };
    }
  }
  return merged;
}

/**
 * Klient HTTP dla Vite Dev Middleware API (/__dev_api/*) oraz eksportu/importu JSON.
 */
export class DevApiClient {
  constructor(private readonly baseUrl = '') {}

  private async requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${url}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });

    const data = (await res.json().catch(() => ({}))) as T & { error?: string; errors?: string[] };
    if (!res.ok) {
      const msg =
        data.error ??
        (Array.isArray(data.errors) && data.errors.length > 0
          ? data.errors.join(' | ')
          : `Błąd HTTP ${res.status}`);
      throw new Error(msg);
    }
    return data;
  }

  async fetchContent(): Promise<DevContentGetResponse> {
    const raw = await this.requestJson<{
      pack: unknown;
      balance: unknown;
      revision: string;
      filesPresent: readonly string[];
    }>('/__dev_api/content', { method: 'GET' });

    return {
      pack: raw.pack ? normalizeContentPack(raw.pack) : null,
      balance: raw.balance ? normalizeBalanceConfig(raw.balance) : null,
      revision: raw.revision,
      filesPresent: raw.filesPresent ?? [],
    };
  }

  async validateContent(
    pack: ContentPackJson,
    balance: GameBalanceConfig,
  ): Promise<DevValidateResponse> {
    return this.requestJson<DevValidateResponse>('/__dev_api/validate', {
      method: 'POST',
      body: JSON.stringify({ pack, balance }),
    });
  }

  async saveContent(
    pack: ContentPackJson,
    balance: GameBalanceConfig,
  ): Promise<DevContentPutResponse> {
    return this.requestJson<DevContentPutResponse>('/__dev_api/content', {
      method: 'PUT',
      body: JSON.stringify({ pack, balance }),
    });
  }

  async listBackups(): Promise<readonly DevBackupSummary[]> {
    const data = await this.requestJson<{ backups?: DevBackupSummary[] }>('/__dev_api/backups', {
      method: 'GET',
    });
    return Array.isArray(data.backups) ? data.backups : [];
  }

  async restoreBackup(backupId: string): Promise<DevBackupRestoreResponse> {
    return this.requestJson<DevBackupRestoreResponse>('/__dev_api/backups/restore', {
      method: 'POST',
      body: JSON.stringify({ backupId }),
    });
  }

  exportBundleAsJson(pack: ContentPackJson, balance: GameBalanceConfig): string {
    return `${JSON.stringify({ pack, balance }, null, 2)}\n`;
  }

  downloadBundleJson(
    pack: ContentPackJson,
    balance: GameBalanceConfig,
    filename = 'gbr-content-bundle.json',
  ): void {
    const json = this.exportBundleAsJson(pack, balance);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async readBundleFromFile(
    file: File,
  ): Promise<{ readonly pack?: ContentPackJson; readonly balance?: GameBalanceConfig }> {
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('Nie udało się odczytać wybranego pliku JSON.'));
      reader.readAsText(file, 'utf8');
    });

    const parsed = JSON.parse(text) as unknown;
    if (!isPlainRecord(parsed)) {
      throw new Error('Zaimportowany plik nie zawiera poprawnego obiektu JSON.');
    }

    const pack = parsed.pack !== undefined ? normalizeContentPack(parsed.pack) : undefined;
    const balance = parsed.balance !== undefined ? normalizeBalanceConfig(parsed.balance) : undefined;

    if (!pack && !balance && (isPlainRecord(parsed.registries) || isPlainRecord(parsed.manifest))) {
      return { pack: normalizeContentPack(parsed) };
    }
    if (!pack && !balance) {
      throw new Error('Plik JSON nie zawiera klucza "pack" ani "balance".');
    }

    return { pack, balance };
  }
}
