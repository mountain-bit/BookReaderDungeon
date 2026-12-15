import { UnsupportedSaveVersionError } from '../shared/errors';
import { SAVE_SCHEMA_VERSION } from '../shared/types';

export interface MigrateResult {
  readonly data: Record<string, unknown>;
  readonly migratedFromVersion: number;
  readonly warnings: readonly string[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Przeprowadza deterministyczną migrację surowego obiektu JSON zapisu gry krok po kroku do aktualnego SAVE_SCHEMA_VERSION.
 */
export function migrateSaveData(raw: unknown): MigrateResult {
  if (!isPlainRecord(raw)) {
    throw new Error('Dane zapisu muszą być obiektem JSON.');
  }

  const rawVersion = raw.schemaVersion;
  const startVersion =
    typeof rawVersion === 'number' && Number.isInteger(rawVersion) && rawVersion >= 0
      ? rawVersion
      : 0;

  if (startVersion > SAVE_SCHEMA_VERSION) {
    throw new UnsupportedSaveVersionError(startVersion, SAVE_SCHEMA_VERSION);
  }

  let current: Record<string, unknown> = { ...raw };
  let version = startVersion;
  const warnings: string[] = [];

  while (version < SAVE_SCHEMA_VERSION) {
    if (version === 0) {
      current = {
        ...current,
        schemaVersion: 1,
        savedAtIso:
          typeof current.savedAtIso === 'string' && current.savedAtIso.length > 0
            ? current.savedAtIso
            : '1970-01-01T00:00:00.000Z',
        nextUid:
          typeof current.nextUid === 'number' && Number.isFinite(current.nextUid) && current.nextUid >= 1
            ? Math.floor(current.nextUid)
            : 1,
        activeDream: current.activeDream ?? null,
        lastDreamSummary: current.lastDreamSummary ?? null,
      };
      warnings.push('Zmigrowano zapis ze starszego formatu v0 do schematu v1.');
      version = 1;
      continue;
    }
    if (version === 1) {
      let nextActiveDream = current.activeDream;
      if (isPlainRecord(nextActiveDream) && isPlainRecord(nextActiveDream.activeArenaState)) {
        const arena = nextActiveDream.activeArenaState;
        const nextEnemies = Array.isArray(arena.enemies)
          ? arena.enemies.map((enemy) => (isPlainRecord(enemy) ? { ...enemy, intent: null } : enemy))
          : arena.enemies;
        const nextRemainingMp =
          arena.activePhase === 'player_turn' ? 0 : arena.heroRemainingMp;

        nextActiveDream = {
          ...nextActiveDream,
          activeArenaState: {
            ...arena,
            heroRemainingMp: nextRemainingMp,
            enemies: nextEnemies,
          },
        };
        warnings.push('Zmigrowano zapis areny v1 -> v2 (nowa ekonomia Ruchu za AP).');
      }
      current = {
        ...current,
        schemaVersion: 2,
        activeDream: nextActiveDream,
      };
      version = 2;
      continue;
    }
    break;
  }

  return {
    data: current,
    migratedFromVersion: startVersion,
    warnings,
  };
}
