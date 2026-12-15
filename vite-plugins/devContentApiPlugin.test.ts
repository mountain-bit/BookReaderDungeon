import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALLOWED_CONTENT_FILES,
  createDevContentApiService,
  createDevContentMiddleware,
  DevApiHttpError,
  devContentApiPlugin,
  resolveSafeContentPath,
} from './devContentApiPlugin';

interface MockResponse {
  statusCode: number;
  headers: Record<string, string>;
  bodyText: string;
  parseJson<T>(): T;
}

function invokeMiddleware(
  middleware: ReturnType<typeof createDevContentMiddleware>,
  method: string,
  url: string,
  body?: unknown,
): Promise<MockResponse> {
  return new Promise((resolve, reject) => {
    const rawBody = body === undefined ? '' : JSON.stringify(body);
    const req = Readable.from(rawBody ? [Buffer.from(rawBody, 'utf8')] : []) as unknown as IncomingMessage;
    req.method = method;
    req.url = url;

    const headers: Record<string, string> = {};
    let bodyText = '';
    const res = {
      statusCode: 200,
      setHeader(name: string, value: string | number | readonly string[]) {
        headers[name.toLowerCase()] = Array.isArray(value) ? value.join(',') : String(value);
      },
      end(chunk?: string | Buffer) {
        if (chunk !== undefined) {
          bodyText += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
        }
        resolve({
          statusCode: res.statusCode,
          headers,
          bodyText,
          parseJson<T>() {
            return JSON.parse(bodyText) as T;
          },
        });
      },
    } as unknown as ServerResponse;

    middleware(req, res, (err?: unknown) => {
      if (err) {
        reject(err);
      } else {
        resolve({
          statusCode: 404,
          headers,
          bodyText: 'NEXT_CALLED',
          parseJson<T>() {
            return {} as T;
          },
        });
      }
    });
  });
}

describe('devContentApiPlugin & DevContentApiService', () => {
  let tempRoot: string;
  let contentDataDir: string;
  let backupDir: string;

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'gbr-dev-api-'));
    contentDataDir = path.join(tempRoot, 'data');
    backupDir = path.join(tempRoot, 'backups');
  });

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('udostępnia plugin wyłącznie dla serve i posiada dokładną białą listę 25 plików', () => {
    const plugin = devContentApiPlugin({ contentDataDir, backupDir });
    expect(plugin.apply).toBe('serve');
    expect(ALLOWED_CONTENT_FILES).toHaveLength(25);
    expect(new Set(ALLOWED_CONTENT_FILES).size).toBe(25);
  });

  it('blokuje próby path traversal i nieznane pliki', () => {
    expect(() => resolveSafeContentPath(contentDataDir, '../secret.json')).toThrow(DevApiHttpError);
    expect(() => resolveSafeContentPath(contentDataDir, 'libraries/../../evil.json')).toThrow(
      DevApiHttpError,
    );
    expect(() => resolveSafeContentPath(contentDataDir, '/etc/passwd')).toThrow(DevApiHttpError);
    expect(() => resolveSafeContentPath(contentDataDir, 'unknownRegistry.json')).toThrow(
      DevApiHttpError,
    );

    const safeWeapon = resolveSafeContentPath(contentDataDir, 'weapons.json');
    const safeLib = resolveSafeContentPath(contentDataDir, 'libraries/bookPresets.json');
    expect(safeWeapon).toBe(path.join(path.resolve(contentDataDir), 'weapons.json'));
    expect(safeLib).toBe(path.join(path.resolve(contentDataDir), 'libraries', 'bookPresets.json'));
  });

  it('zwraca { pack: null, balance: null } gdy katalog treści nie istnieje', async () => {
    const service = createDevContentApiService({ contentDataDir, backupDir });
    const result = await service.getContent();

    expect(result.pack).toBeNull();
    expect(result.balance).toBeNull();
    expect(result.revision).toBe('empty');
    expect(result.filesPresent).toEqual([]);
  });

  it('zapisuje atomowo w deterministycznym formacie, raportuje tylko zmienione pliki i wysyła powiadomienie', async () => {
    const onUpdated = vi.fn();
    const service = createDevContentApiService({
      contentDataDir,
      backupDir,
      onContentUpdated: onUpdated,
    });

    const initialPack = {
      manifest: { schemaVersion: 1, packId: 'core', name: 'Core Pack', version: '0.1.0' },
      registries: {
        weapons: [{ id: 'weapon:iron_sword', name: 'Żelazny Miecz' }],
      },
      libraries: {
        bookPresets: [{ id: 'preset_1', title: 'Księga Snu' }],
      },
    };
    const initialBalance = {
      combat: { baseHitChance: 0.85 },
    };

    const put1 = await service.saveContent({ pack: initialPack, balance: initialBalance });
    expect(put1.ok).toBe(true);
    expect(put1.changedFiles).toEqual([
      'balanceConfig.json',
      'libraries/bookPresets.json',
      'manifest.json',
      'weapons.json',
    ]);
    expect(onUpdated).toHaveBeenCalledTimes(1);

    const rawWeapons = await fs.readFile(path.join(contentDataDir, 'weapons.json'), 'utf8');
    expect(rawWeapons).toBe(`${JSON.stringify(initialPack.registries.weapons, null, 2)}\n`);

    // Brak pozostałości .tmp
    const filesInDir = await fs.readdir(contentDataDir);
    expect(filesInDir.some((f) => f.includes('.tmp'))).toBe(false);

    // Ponowny zapis z identycznymi danymi nie zapisuje plików ani nie robi zbędnego backupu
    const putSame = await service.saveContent({ pack: initialPack, balance: initialBalance });
    expect(putSame.changedFiles).toEqual([]);
    expect(putSame.backupId).toBeNull();

    // Zmiana tylko jednego pliku zapisuje wyłącznie ten zmieniony plik
    const updatedPack = {
      ...initialPack,
      registries: {
        weapons: [{ id: 'weapon:iron_sword', name: 'Stalowy Miecz' }],
      },
    };
    const put2 = await service.saveContent({ pack: updatedPack, balance: initialBalance });
    expect(put2.changedFiles).toEqual(['weapons.json']);
    expect(put2.backupId).not.toBeNull();

    const loaded = await service.getContent();
    expect(loaded.pack).not.toBeNull();
    expect(loaded.balance).toEqual(initialBalance);
    expect((loaded.pack?.registries as Record<string, unknown[]>).weapons).toEqual([
      { id: 'weapon:iron_sword', name: 'Stalowy Miecz' },
    ]);
  });

  it('odrzuca nieprawidłowe ID/duplikaty oraz błędy walidatora z kodem 400', async () => {
    const service = createDevContentApiService({
      contentDataDir,
      backupDir,
      validate: ({ balance }) => {
        const b = balance as { combat?: { baseHitChance?: number } } | null;
        if (b?.combat?.baseHitChance !== undefined && b.combat.baseHitChance > 1) {
          return { ok: false, errors: ['baseHitChance nie może przekraczać 1.0'], warnings: [] };
        }
        return { ok: true, errors: [], warnings: ['Test warning'] };
      },
    });
    const middleware = createDevContentMiddleware(service);

    const badPrefixRes = await invokeMiddleware(middleware, 'PUT', '/__dev_api/content', {
      pack: {
        manifest: { schemaVersion: 1 },
        registries: {
          weapons: [{ id: 'armor:wrong_prefix', name: 'Zły prefiks' }],
        },
      },
      balance: { combat: { baseHitChance: 0.8 } },
    });
    expect(badPrefixRes.statusCode).toBe(400);
    expect(badPrefixRes.parseJson<{ ok: boolean }>().ok).toBe(false);

    const customErrorRes = await invokeMiddleware(middleware, 'PUT', '/__dev_api/content', {
      pack: {
        manifest: { schemaVersion: 1 },
        registries: {
          weapons: [{ id: 'weapon:ok', name: 'OK' }],
        },
      },
      balance: { combat: { baseHitChance: 1.5 } },
    });
    expect(customErrorRes.statusCode).toBe(400);
    expect(customErrorRes.parseJson<{ errors: string[] }>().errors).toContain(
      'baseHitChance nie może przekraczać 1.0',
    );

    const validCheck = await invokeMiddleware(middleware, 'POST', '/__dev_api/validate', {
      pack: {
        manifest: { schemaVersion: 1 },
        registries: {
          weapons: [{ id: 'weapon:ok', name: 'OK' }],
        },
      },
      balance: { combat: { baseHitChance: 0.9 } },
    });
    expect(validCheck.statusCode).toBe(200);
    expect(validCheck.parseJson<{ ok: boolean; warnings: string[] }>()).toEqual({
      ok: true,
      errors: [],
      warnings: ['Test warning'],
    });
  });

  it('utrzymuje limit backupów, usuwa najstarsze i wiernie przywraca wybrany snapshot', async () => {
    const onUpdated = vi.fn();
    const service = createDevContentApiService({
      contentDataDir,
      backupDir,
      maxBackups: 3,
      onContentUpdated: onUpdated,
    });

    // Zapis 1 (brak wcześniejszych plików -> brak backupu przed zapisem)
    await service.saveContent({
      pack: { manifest: { schemaVersion: 1 }, registries: { weapons: [{ id: 'weapon:v1', name: 'V1' }] } },
      balance: { step: 1 },
    });

    // Zapisy 2, 3, 4, 5 -> powstają 4 backupy, z czego zostają 3 najnowsze (v2, v3, v4)
    for (const v of [2, 3, 4, 5]) {
      await service.saveContent({
        pack: {
          manifest: { schemaVersion: 1 },
          registries: {
            weapons: [{ id: `weapon:v${v}`, name: `V${v}` }],
            ...(v >= 4 ? { armors: [{ id: `armor:v${v}`, name: `Armor ${v}` }] } : {}),
          },
        },
        balance: { step: v },
      });
    }

    const backups = await service.listBackups();
    expect(backups).toHaveLength(3);

    // Przywracamy najstarszy z zachowanych backupów (stan z V2, bez armors.json)
    const oldestAvailable = backups[backups.length - 1];
    expect(oldestAvailable).toBeDefined();

    const middleware = createDevContentMiddleware(service);
    const badRestore = await invokeMiddleware(middleware, 'POST', '/__dev_api/backups/restore', {
      backupId: '../escape',
    });
    expect(badRestore.statusCode).toBe(400);

    const restoreRes = await invokeMiddleware(middleware, 'POST', '/__dev_api/backups/restore', {
      backupId: oldestAvailable!.id,
    });
    expect(restoreRes.statusCode).toBe(200);

    const restoredContent = await service.getContent();
    expect(restoredContent.balance).toEqual({ step: 2 });
    expect((restoredContent.pack?.registries as Record<string, unknown>).armors).toBeUndefined();
    expect((restoredContent.pack?.registries as Record<string, unknown[]>).weapons).toEqual([
      { id: 'weapon:v2', name: 'V2' },
    ]);
    expect(onUpdated).toHaveBeenLastCalledWith(
      expect.objectContaining({
        revision: restoredContent.revision,
      }),
    );
  });
});
