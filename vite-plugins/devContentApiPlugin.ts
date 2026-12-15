import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Connect, Plugin, ViteDevServer } from 'vite';

/**
 * Dozwolone klucze 19 rejestrów treści oraz odpowiadające im pliki JSON.
 */
export const REGISTRY_FILE_MAP = {
  domains: 'domains.json',
  classes: 'classes.json',
  weapons: 'weapons.json',
  armors: 'armors.json',
  shields: 'shields.json',
  items: 'items.json',
  feats: 'feats.json',
  abilities: 'abilities.json',
  statuses: 'statuses.json',
  aiBehaviors: 'aiBehaviors.json',
  enemies: 'enemies.json',
  bosses: 'bosses.json',
  interactables: 'interactables.json',
  vendors: 'vendors.json',
  shelves: 'shelves.json',
  decorations: 'decorations.json',
  upgrades: 'upgrades.json',
  customers: 'customers.json',
  shopEvents: 'shopEvents.json',
} as const;

export type DevRegistryFileKey = keyof typeof REGISTRY_FILE_MAP;

/**
 * Prefiksy ID przypisane do 19 rejestrów (spójne z src/game/core/shared/ids.ts).
 */
export const REGISTRY_ID_PREFIX_MAP: Readonly<Record<DevRegistryFileKey, `${string}:`>> = {
  domains: 'domain:',
  classes: 'class:',
  weapons: 'weapon:',
  armors: 'armor:',
  shields: 'shield:',
  items: 'item:',
  feats: 'feat:',
  abilities: 'ability:',
  statuses: 'status:',
  aiBehaviors: 'ai:',
  enemies: 'enemy:',
  bosses: 'boss:',
  interactables: 'interactable:',
  vendors: 'vendor:',
  shelves: 'shelf:',
  decorations: 'decor:',
  upgrades: 'upgrade:',
  customers: 'customer:',
  shopEvents: 'shop_event:',
};

/**
 * 4 pliki bibliotek pomocniczych w podkatalogu libraries/.
 */
export const LIBRARY_FILE_MAP = {
  bookPresets: 'libraries/bookPresets.json',
  enemyWeaponProfiles: 'libraries/enemyWeaponProfiles.json',
  arenaPresets: 'libraries/arenaPresets.json',
  heroBuildPresets: 'libraries/heroBuildPresets.json',
} as const;

export type DevLibraryFileKey = keyof typeof LIBRARY_FILE_MAP;

export const MANIFEST_FILE = 'manifest.json' as const;
export const BALANCE_FILE = 'balanceConfig.json' as const;

/**
 * Ścisła biała lista 25 plików JSON dopuszczonych do odczytu i zapisu przez Dev Content API.
 */
export const ALLOWED_CONTENT_FILES: readonly string[] = [
  MANIFEST_FILE,
  BALANCE_FILE,
  ...Object.values(REGISTRY_FILE_MAP),
  ...Object.values(LIBRARY_FILE_MAP),
] as const;

const ALLOWED_CONTENT_FILE_SET: ReadonlySet<string> = new Set(ALLOWED_CONTENT_FILES);
const BACKUP_META_FILE = '_meta.json';
const DEFAULT_MAX_BACKUPS = 30;
const MAX_BODY_BYTES = 16 * 1024 * 1024;
const SAFE_BACKUP_ID_RE = /^[A-Za-z0-9._-]+$/;

export interface DevContentValidateResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

export interface DevBackupEntry {
  readonly id: string;
  readonly createdAtIso: string;
  readonly filesCount: number;
  readonly files: readonly string[];
  readonly reason?: string;
}

export interface DevContentGetPayload {
  readonly pack: Record<string, unknown> | null;
  readonly balance: Record<string, unknown> | null;
  readonly revision: string;
  readonly filesPresent: readonly string[];
}

export interface DevContentPutResult {
  readonly ok: boolean;
  readonly revision: string;
  readonly changedFiles: readonly string[];
  readonly backupId: string | null;
  readonly warnings: readonly string[];
}

export interface DevContentRestoreResult {
  readonly ok: boolean;
  readonly backupId: string;
  readonly revision: string;
  readonly restoredFiles: readonly string[];
}

export interface DevContentApiOptions {
  readonly contentDataDir?: string;
  readonly backupDir?: string;
  readonly maxBackups?: number;
  readonly validate?: (payload: {
    pack: unknown;
    balance: unknown;
  }) => Promise<DevContentValidateResult> | DevContentValidateResult;
  readonly onContentUpdated?: (event: {
    revision: string;
    changedFiles: readonly string[];
  }) => void;
}

export class DevApiHttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'DevApiHttpError';
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Waliduje relatywną ścieżkę pliku względem białej listy 25 plików i blokuje path traversal.
 */
export function resolveSafeContentPath(rootDir: string, relativeFile: string): string {
  if (typeof relativeFile !== 'string' || relativeFile.length === 0 || relativeFile.includes('\0')) {
    throw new DevApiHttpError(400, 'Nieprawidłowa nazwa pliku treści.');
  }

  const normalized = relativeFile.replace(/\\/g, '/').replace(/^\.\//, '');
  if (
    normalized.startsWith('/') ||
    normalized.includes('..') ||
    !ALLOWED_CONTENT_FILE_SET.has(normalized)
  ) {
    throw new DevApiHttpError(403, `Plik "${relativeFile}" nie znajduje się na dozwolonej białej liście.`);
  }

  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, normalized);
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    throw new DevApiHttpError(403, 'Odmowa dostępu: wykryto próbę wyjścia poza katalog treści.');
  }

  return resolvedTarget;
}

function resolveSafeBackupPath(backupRootDir: string, backupId: string): string {
  if (typeof backupId !== 'string' || !SAFE_BACKUP_ID_RE.test(backupId) || backupId.includes('..')) {
    throw new DevApiHttpError(400, 'Nieprawidłowy identyfikator backupu.');
  }
  const resolvedRoot = path.resolve(backupRootDir);
  const resolvedTarget = path.resolve(resolvedRoot, backupId);
  if (!resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    throw new DevApiHttpError(403, 'Odmowa dostępu do katalogu backupu.');
  }
  return resolvedTarget;
}

function formatDeterministicJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function atomicWriteTextFile(targetPath: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const suffix = `${process.pid}-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const tmpPath = `${targetPath}.tmp-${suffix}`;
  try {
    await fs.writeFile(tmpPath, content, 'utf8');
    await fs.rename(tmpPath, targetPath);
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    throw err;
  }
}

async function readJsonIfExists(filePath: string): Promise<{ exists: boolean; raw: string; parsed: unknown }> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return {
      exists: true,
      raw,
      parsed: JSON.parse(raw) as unknown,
    };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ENOENT') {
      return { exists: false, raw: '', parsed: undefined };
    }
    throw err;
  }
}

function computeRevisionHash(chunks: readonly { file: string; raw: string }[]): string {
  if (chunks.length === 0) {
    return 'empty';
  }
  const hash = crypto.createHash('sha256');
  for (const chunk of chunks) {
    hash.update(chunk.file);
    hash.update('\0');
    hash.update(chunk.raw);
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 12);
}

/**
 * Domyślna podstawowa walidacja struktury paczki oraz balansu (używana zawsze, a także jako fallback).
 */
export function runBasicPackValidation(pack: unknown, balance: unknown): DevContentValidateResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (pack !== null && pack !== undefined) {
    if (!isPlainRecord(pack)) {
      errors.push('Pole "pack" musi być obiektem JSON.');
    } else {
      const registriesNode = isPlainRecord(pack.registries) ? pack.registries : pack;
      for (const regKey of Object.keys(REGISTRY_FILE_MAP) as DevRegistryFileKey[]) {
        const list = registriesNode[regKey];
        if (list === undefined) continue;
        if (!Array.isArray(list)) {
          errors.push(`Rejestr "${regKey}" musi być tablicą wpisów.`);
          continue;
        }
        const expectedPrefix = REGISTRY_ID_PREFIX_MAP[regKey];
        const seenIds = new Set<string>();
        for (let i = 0; i < list.length; i += 1) {
          const item = list[i];
          if (!isPlainRecord(item)) {
            errors.push(`[${regKey}][${i}] Wpis musi być obiektem JSON.`);
            continue;
          }
          const id = item.id;
          if (typeof id !== 'string' || !id.startsWith(expectedPrefix) || id.length <= expectedPrefix.length) {
            errors.push(
              `[${regKey}][${i}] Niepoprawne ID "${String(id)}" (wymagany prefiks "${expectedPrefix}").`,
            );
            continue;
          }
          if (seenIds.has(id)) {
            errors.push(`[${regKey}] Zduplikowane ID "${id}".`);
          }
          seenIds.add(id);
        }
      }
    }
  }

  if (balance !== null && balance !== undefined && !isPlainRecord(balance)) {
    errors.push('Pole "balance" musi być obiektem JSON.');
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
  };
}

function extractPackFilePayloads(pack: unknown, balance: unknown): Map<string, unknown> {
  const out = new Map<string, unknown>();

  if (balance !== undefined && balance !== null) {
    out.set(BALANCE_FILE, balance);
  }

  if (!isPlainRecord(pack)) {
    return out;
  }

  if (pack.manifest !== undefined) {
    out.set(MANIFEST_FILE, pack.manifest);
  }

  const registriesNode = isPlainRecord(pack.registries) ? pack.registries : pack;
  for (const [regKey, fileName] of Object.entries(REGISTRY_FILE_MAP) as [DevRegistryFileKey, string][]) {
    if (registriesNode[regKey] !== undefined) {
      out.set(fileName, registriesNode[regKey]);
    }
  }

  const librariesNode = isPlainRecord(pack.libraries) ? pack.libraries : pack;
  for (const [libKey, fileName] of Object.entries(LIBRARY_FILE_MAP) as [DevLibraryFileKey, string][]) {
    if (librariesNode[libKey] !== undefined) {
      out.set(fileName, librariesNode[libKey]);
    }
  }

  return out;
}

function makeTimestampBackupId(existingIds: ReadonlySet<string>): string {
  const base = new Date().toISOString().replace(/[:.]/g, '-');
  if (!existingIds.has(base)) {
    return base;
  }
  let idx = 1;
  while (existingIds.has(`${base}-${idx}`)) {
    idx += 1;
  }
  return `${base}-${idx}`;
}

export interface DevContentApiService {
  getContent(): Promise<DevContentGetPayload>;
  validateContent(payload: { pack: unknown; balance: unknown }): Promise<DevContentValidateResult>;
  saveContent(payload: {
    pack?: unknown;
    balance?: unknown;
    files?: Readonly<Record<string, unknown>>;
  }): Promise<DevContentPutResult>;
  listBackups(): Promise<readonly DevBackupEntry[]>;
  restoreBackup(backupId: string): Promise<DevContentRestoreResult>;
}

/**
 * Tworzy czysty serwis operacji na 25 plikach JSON treści i backupach (testowalny na os.tmpdir()).
 */
export function createDevContentApiService(
  options: DevContentApiOptions = {},
  ssrServer?: ViteDevServer,
): DevContentApiService {
  const contentDataDir = path.resolve(
    options.contentDataDir ?? path.resolve(process.cwd(), 'src/game/content/data'),
  );
  const backupDir = path.resolve(
    options.backupDir ?? path.resolve(process.cwd(), '.devtools-backups'),
  );
  const maxBackups = Math.max(1, options.maxBackups ?? DEFAULT_MAX_BACKUPS);

  const runValidation = async (pack: unknown, balance: unknown): Promise<DevContentValidateResult> => {
    const basic = runBasicPackValidation(pack, balance);
    const errors = [...basic.errors];
    const warnings = [...basic.warnings];

    if (options.validate) {
      const custom = await options.validate({ pack, balance });
      errors.push(...custom.errors);
      warnings.push(...custom.warnings);
      return {
        ok: errors.length === 0,
        errors,
        warnings,
      };
    }

    if (ssrServer) {
      const packObj = isPlainRecord(pack) ? pack : undefined;
      const registriesNode =
        packObj && isPlainRecord(packObj.registries) ? packObj.registries : packObj;
      const normalizedPackForCompiler = packObj
        ? {
            schemaVersion: typeof packObj.schemaVersion === 'number' ? packObj.schemaVersion : 1,
            manifest: isPlainRecord(packObj.manifest) ? packObj.manifest : { id: 'core', name: 'Core', version: '1.0.0' },
            ...(registriesNode ?? {}),
            libraries: isPlainRecord(packObj.libraries) ? packObj.libraries : {},
          }
        : undefined;

      let compiledViaContentCompiler = false;
      try {
        const compilerMod = await ssrServer.ssrLoadModule('/src/game/core/blueprints/compiler.ts');
        const handlersMod = await ssrServer
          .ssrLoadModule('/src/game/content/customHandlers/index.ts')
          .catch(() => ({} as Record<string, unknown>));
        const compileFn =
          (compilerMod.compileContentPack as ((p: unknown, opts?: unknown) => unknown) | undefined) ??
          (compilerMod.validateContentPackSafe as ((p: unknown, opts?: unknown) => unknown) | undefined);

        if (typeof compileFn === 'function' && normalizedPackForCompiler !== undefined) {
          const res = compileFn(normalizedPackForCompiler, {
            balance: isPlainRecord(balance) ? balance : undefined,
            handlers: (handlersMod as { DEFAULT_CUSTOM_HANDLERS?: unknown }).DEFAULT_CUSTOM_HANDLERS,
          }) as
            | {
                valid?: boolean;
                issues?: readonly { severity?: string; code?: string; message?: string; path?: string }[];
                ok?: boolean;
                errors?: unknown[];
                warnings?: unknown[];
              }
            | undefined;
          if (res && Array.isArray(res.issues)) {
            compiledViaContentCompiler = true;
            for (const issue of res.issues) {
              const msg = issue.path
                ? `${issue.path}: ${issue.message ?? ''}`
                : (issue.message ?? JSON.stringify(issue));
              if (issue.severity === 'warning') {
                warnings.push(msg);
              } else {
                errors.push(msg);
              }
            }
          } else {
            if (res && Array.isArray(res.errors)) {
              for (const err of res.errors) {
                errors.push(typeof err === 'string' ? err : JSON.stringify(err));
              }
            }
            if (res && Array.isArray(res.warnings)) {
              for (const warn of res.warnings) {
                warnings.push(typeof warn === 'string' ? warn : JSON.stringify(warn));
              }
            }
          }
        }
      } catch {
        // Moduł kompilatora jeszcze nie jest dostępny lub nie został utworzony — bazowa walidacja pozostaje aktywna.
      }

      if (!compiledViaContentCompiler) {
        try {
          const balanceMod = await ssrServer.ssrLoadModule('/src/game/core/balance/balanceConfig.ts');
          const validateBalanceFn = balanceMod.validateBalanceConfig as
            | ((b: unknown) => Array<{ severity?: string; message?: string; path?: string }>)
            | undefined;
          if (typeof validateBalanceFn === 'function' && isPlainRecord(balance)) {
            const issues = validateBalanceFn(balance);
            if (Array.isArray(issues)) {
              for (const issue of issues) {
                const msg = issue.path ? `${issue.path}: ${issue.message ?? ''}` : (issue.message ?? JSON.stringify(issue));
                if (issue.severity === 'warning') {
                  warnings.push(msg);
                } else {
                  errors.push(msg);
                }
              }
            }
          }
        } catch {
          // Brak modułu balanceConfig.ts — ignorujemy gracefully.
        }
      }
    }

    return {
      ok: errors.length === 0,
      errors,
      warnings,
    };
  };

  const readCurrentDiskSnapshot = async (): Promise<{
    filesPresent: string[];
    rawByFile: Map<string, string>;
    parsedByFile: Map<string, unknown>;
    revision: string;
  }> => {
    const filesPresent: string[] = [];
    const rawByFile = new Map<string, string>();
    const parsedByFile = new Map<string, unknown>();
    const hashChunks: { file: string; raw: string }[] = [];

    for (const relFile of ALLOWED_CONTENT_FILES) {
      const safePath = resolveSafeContentPath(contentDataDir, relFile);
      const readRes = await readJsonIfExists(safePath);
      if (readRes.exists) {
        filesPresent.push(relFile);
        rawByFile.set(relFile, readRes.raw);
        parsedByFile.set(relFile, readRes.parsed);
        hashChunks.push({ file: relFile, raw: readRes.raw });
      }
    }

    return {
      filesPresent,
      rawByFile,
      parsedByFile,
      revision: computeRevisionHash(hashChunks),
    };
  };

  const createSnapshotBackup = async (
    rawByFile: ReadonlyMap<string, string>,
    reason: string,
  ): Promise<string | null> => {
    if (rawByFile.size === 0) {
      return null;
    }

    await fs.mkdir(backupDir, { recursive: true });
    const existingEntries = await fs.readdir(backupDir, { withFileTypes: true }).catch(() => []);
    const existingIds = new Set(existingEntries.filter((d) => d.isDirectory()).map((d) => d.name));

    const backupId = makeTimestampBackupId(existingIds);
    const snapshotDir = resolveSafeBackupPath(backupDir, backupId);
    await fs.mkdir(snapshotDir, { recursive: true });

    const backedUpFiles: string[] = [];
    for (const [relFile, rawContent] of rawByFile.entries()) {
      const target = resolveSafeContentPath(snapshotDir, relFile);
      await atomicWriteTextFile(target, rawContent);
      backedUpFiles.push(relFile);
    }

    const meta: DevBackupEntry = {
      id: backupId,
      createdAtIso: new Date().toISOString(),
      filesCount: backedUpFiles.length,
      files: backedUpFiles,
      reason,
    };
    await atomicWriteTextFile(path.join(snapshotDir, BACKUP_META_FILE), formatDeterministicJson(meta));

    // Przycinanie starych backupów ponad limit maxBackups
    const updatedEntries = await fs.readdir(backupDir, { withFileTypes: true }).catch(() => []);
    const dirNames = updatedEntries
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b));

    if (dirNames.length > maxBackups) {
      const toRemove = dirNames.slice(0, dirNames.length - maxBackups);
      for (const oldId of toRemove) {
        const oldPath = resolveSafeBackupPath(backupDir, oldId);
        await fs.rm(oldPath, { recursive: true, force: true });
      }
    }

    return backupId;
  };

  return {
    async getContent(): Promise<DevContentGetPayload> {
      const snap = await readCurrentDiskSnapshot();
      const balanceRaw = snap.parsedByFile.get(BALANCE_FILE);
      const balance = isPlainRecord(balanceRaw) ? balanceRaw : null;

      const hasAnyPackFile = snap.filesPresent.some((f) => f !== BALANCE_FILE);
      if (!hasAnyPackFile) {
        return {
          pack: null,
          balance,
          revision: snap.revision,
          filesPresent: snap.filesPresent,
        };
      }

      const registries: Record<string, unknown> = {};
      for (const [regKey, fileName] of Object.entries(REGISTRY_FILE_MAP)) {
        if (snap.parsedByFile.has(fileName)) {
          registries[regKey] = snap.parsedByFile.get(fileName);
        }
      }

      const libraries: Record<string, unknown> = {};
      for (const [libKey, fileName] of Object.entries(LIBRARY_FILE_MAP)) {
        if (snap.parsedByFile.has(fileName)) {
          libraries[libKey] = snap.parsedByFile.get(fileName);
        }
      }

      const manifestRaw = snap.parsedByFile.get(MANIFEST_FILE);
      const pack: Record<string, unknown> = {
        manifest: isPlainRecord(manifestRaw) ? manifestRaw : { schemaVersion: 1 },
        registries,
        libraries,
      };

      return {
        pack,
        balance,
        revision: snap.revision,
        filesPresent: snap.filesPresent,
      };
    },

    async validateContent(payload): Promise<DevContentValidateResult> {
      return runValidation(payload.pack, payload.balance);
    },

    async saveContent(payload): Promise<DevContentPutResult> {
      const validation = await runValidation(payload.pack, payload.balance);
      if (!validation.ok) {
        throw new DevApiHttpError(400, validation.errors.join(' | '));
      }

      const incomingFiles = extractPackFilePayloads(payload.pack, payload.balance);
      if (isPlainRecord(payload.files)) {
        for (const [relFile, data] of Object.entries(payload.files)) {
          // Walidujemy białą listę i path traversal dla każdego podanego klucza
          resolveSafeContentPath(contentDataDir, relFile);
          incomingFiles.set(relFile, data);
        }
      }

      if (incomingFiles.size === 0) {
        throw new DevApiHttpError(400, 'Brak danych paczki lub balansu do zapisania.');
      }

      const currentSnap = await readCurrentDiskSnapshot();
      const pendingWrites = new Map<string, string>();

      for (const [relFile, value] of incomingFiles.entries()) {
        const serialized = formatDeterministicJson(value);
        const existingCanonical = currentSnap.parsedByFile.has(relFile)
          ? formatDeterministicJson(currentSnap.parsedByFile.get(relFile))
          : undefined;
        if (existingCanonical !== serialized) {
          pendingWrites.set(relFile, serialized);
        }
      }

      if (pendingWrites.size === 0) {
        return {
          ok: true,
          revision: currentSnap.revision,
          changedFiles: [],
          backupId: null,
          warnings: validation.warnings,
        };
      }

      const backupId = await createSnapshotBackup(currentSnap.rawByFile, 'content_save');

      const changedFiles: string[] = [];
      for (const [relFile, serialized] of pendingWrites.entries()) {
        const targetPath = resolveSafeContentPath(contentDataDir, relFile);
        await atomicWriteTextFile(targetPath, serialized);
        changedFiles.push(relFile);
      }
      changedFiles.sort((a, b) => a.localeCompare(b));

      const nextSnap = await readCurrentDiskSnapshot();
      options.onContentUpdated?.({
        revision: nextSnap.revision,
        changedFiles,
      });

      return {
        ok: true,
        revision: nextSnap.revision,
        changedFiles,
        backupId,
        warnings: validation.warnings,
      };
    },

    async listBackups(): Promise<readonly DevBackupEntry[]> {
      const entries = await fs.readdir(backupDir, { withFileTypes: true }).catch(() => []);
      const dirs = entries.filter((d) => d.isDirectory()).map((d) => d.name);

      const list: DevBackupEntry[] = [];
      for (const dirName of dirs) {
        let dirPath: string;
        try {
          dirPath = resolveSafeBackupPath(backupDir, dirName);
        } catch {
          continue;
        }
        const metaRes = await readJsonIfExists(path.join(dirPath, BACKUP_META_FILE)).catch(() => ({
          exists: false,
          raw: '',
          parsed: undefined,
        }));
        if (metaRes.exists && isPlainRecord(metaRes.parsed)) {
          const files = Array.isArray(metaRes.parsed.files)
            ? metaRes.parsed.files.filter((x): x is string => typeof x === 'string')
            : [];
          list.push({
            id: dirName,
            createdAtIso:
              typeof metaRes.parsed.createdAtIso === 'string' ? metaRes.parsed.createdAtIso : dirName,
            filesCount:
              typeof metaRes.parsed.filesCount === 'number' ? metaRes.parsed.filesCount : files.length,
            files,
            reason: typeof metaRes.parsed.reason === 'string' ? metaRes.parsed.reason : undefined,
          });
        } else {
          const present: string[] = [];
          for (const relFile of ALLOWED_CONTENT_FILES) {
            const p = resolveSafeContentPath(dirPath, relFile);
            const stat = await fs.stat(p).catch(() => null);
            if (stat?.isFile()) {
              present.push(relFile);
            }
          }
          list.push({
            id: dirName,
            createdAtIso: dirName,
            filesCount: present.length,
            files: present,
          });
        }
      }

      list.sort((a, b) => b.id.localeCompare(a.id));
      return list;
    },

    async restoreBackup(backupId: string): Promise<DevContentRestoreResult> {
      const snapshotDir = resolveSafeBackupPath(backupDir, backupId);
      const stat = await fs.stat(snapshotDir).catch(() => null);
      if (!stat || !stat.isDirectory()) {
        throw new DevApiHttpError(404, `Snapshot backupu "${backupId}" nie istnieje.`);
      }

      const restoredFiles: string[] = [];
      for (const relFile of ALLOWED_CONTENT_FILES) {
        const srcPath = resolveSafeContentPath(snapshotDir, relFile);
        const destPath = resolveSafeContentPath(contentDataDir, relFile);
        const readRes = await readJsonIfExists(srcPath);
        if (readRes.exists) {
          await atomicWriteTextFile(destPath, readRes.raw);
          restoredFiles.push(relFile);
        } else {
          await fs.rm(destPath, { force: true }).catch(() => undefined);
        }
      }

      const nextSnap = await readCurrentDiskSnapshot();
      options.onContentUpdated?.({
        revision: nextSnap.revision,
        changedFiles: restoredFiles,
      });

      return {
        ok: true,
        backupId,
        revision: nextSnap.revision,
        restoredFiles,
      };
    },
  };
}

async function readJsonRequestBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : (chunk as Buffer);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new DevApiHttpError(413, 'Przekroczono maksymalny rozmiar żądania JSON (16 MB).');
    }
    chunks.push(buf);
  }

  const rawText = Buffer.concat(chunks).toString('utf8').trim();
  if (!rawText) {
    return {};
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw new DevApiHttpError(400, 'Niepoprawny format JSON w treści żądania.');
  }
}

function sendJsonResponse(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

/**
 * Tworzy middleware HTTP obsługujące wszystkie endpointy /__dev_api/*.
 * Wydzielone jako czysta funkcja dla testów jednostkowych bez uruchamiania pełnego serwera HTTP.
 */
export function createDevContentMiddleware(
  service: DevContentApiService,
): Connect.NextHandleFunction {
  return (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
    const urlPath = (req.url ?? '').split('?')[0] ?? '';
    if (!urlPath.startsWith('/__dev_api/')) {
      next();
      return;
    }

    const method = (req.method ?? 'GET').toUpperCase();

    void (async () => {
      try {
        if (urlPath === '/__dev_api/content' && method === 'GET') {
          const data = await service.getContent();
          sendJsonResponse(res, 200, data);
          return;
        }

        if (urlPath === '/__dev_api/validate' && method === 'POST') {
          const body = await readJsonRequestBody(req);
          if (!isPlainRecord(body)) {
            throw new DevApiHttpError(400, 'Treść żądania musi być obiektem JSON { pack, balance }.');
          }
          const result = await service.validateContent({
            pack: body.pack,
            balance: body.balance,
          });
          sendJsonResponse(res, 200, result);
          return;
        }

        if (urlPath === '/__dev_api/content' && method === 'PUT') {
          const body = await readJsonRequestBody(req);
          if (!isPlainRecord(body)) {
            throw new DevApiHttpError(400, 'Treść żądania musi być obiektem JSON { pack, balance }.');
          }
          const result = await service.saveContent({
            pack: body.pack,
            balance: body.balance,
            files: isPlainRecord(body.files) ? body.files : undefined,
          });
          sendJsonResponse(res, 200, result);
          return;
        }

        if (urlPath === '/__dev_api/backups' && method === 'GET') {
          const backups = await service.listBackups();
          sendJsonResponse(res, 200, { backups });
          return;
        }

        if (urlPath === '/__dev_api/backups/restore' && method === 'POST') {
          const body = await readJsonRequestBody(req);
          if (!isPlainRecord(body) || typeof body.backupId !== 'string') {
            throw new DevApiHttpError(400, 'Wymagane jest pole "backupId: string".');
          }
          const result = await service.restoreBackup(body.backupId);
          sendJsonResponse(res, 200, result);
          return;
        }

        sendJsonResponse(res, 404, {
          ok: false,
          error: `Nieznany endpoint Dev API: ${method} ${urlPath}`,
        });
      } catch (err) {
        if (err instanceof DevApiHttpError) {
          sendJsonResponse(res, err.statusCode, {
            ok: false,
            error: err.message,
            errors: [err.message],
          });
          return;
        }
        const message = err instanceof Error ? err.message : 'Nieznany błąd serwera Dev API.';
        sendJsonResponse(res, 500, {
          ok: false,
          error: message,
          errors: [message],
        });
      }
    })();
  };
}

/**
 * Plugin Vite dostępny WYŁĄCZNIE w trybie deweloperskim (`apply: 'serve'`).
 * Udostępnia REST API /__dev_api/* do odczytu, walidacji, atomowego zapisu i backupów 25 plików JSON.
 */
export function devContentApiPlugin(options: DevContentApiOptions = {}): Plugin {
  return {
    name: 'gbr-dev-content-api',
    apply: 'serve',
    configureServer(server) {
      const service = createDevContentApiService(
        {
          ...options,
          onContentUpdated: (event) => {
            options.onContentUpdated?.(event);
            server.ws.send({
              type: 'custom',
              event: 'gbr:content-updated',
              data: event,
            });
          },
        },
        server,
      );

      server.middlewares.use(createDevContentMiddleware(service));
    },
  };
}
