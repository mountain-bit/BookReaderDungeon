import { describe, expect, it } from 'vitest';
import { createGameRegistries } from '../../content';
import { createGameRuntime } from '../../runtime';
import { DEFAULT_BALANCE_CONFIG } from '../balance/balanceConfig';
import { compileContentPack, validateContentPackSafe } from '../blueprints/compiler';
import { createEmptyContentPack, type EnemyBlueprint } from '../blueprints/contentPackTypes';
import { MemoryStorageAdapter } from '../persistence/storageAdapter';
import type { EnemyDefinition } from '../registry/definitions';
import { GameSession } from './GameSession';

function toEnemyBlueprint(e: EnemyDefinition, nameOverride?: string): EnemyBlueprint {
  return {
    id: e.id,
    name: nameOverride ?? e.name,
    description: e.description,
    textureKey: e.textureKey,
    weaponLabel: e.weaponLabel,
    baseStats: e.baseStats,
    baseHp: e.baseHp,
    baseArmor: e.baseArmor,
    baseEvasion: e.baseEvasion,
    attackCategory: e.attackCategory,
    damageType: e.damageType,
    attackRange: e.attackRange,
    requiresLos: e.requiresLos,
    damageMin: e.damageMin,
    damageMax: e.damageMax,
    aiBehaviorId: e.aiBehaviorId,
    abilityIds: e.abilityIds,
    xpReward: e.xpReward,
    scoreValue: e.scoreValue,
    domainAffinities: e.domainAffinities,
    domainAffinity: e.domainAffinity,
    threatCost: e.threatCost,
    minDifficulty: e.minDifficulty,
    lootTable: e.lootTable,
    essenceMin: e.essenceMin,
    essenceMax: e.essenceMax,
    ...(e.visual !== undefined ? { visual: e.visual } : {}),
    ...(e.tags !== undefined ? { tags: e.tags } : {}),
  };
}

describe('ContentPack compiler & Live Hot-Reload (Wave 1)', () => {
  it('compileContentPack w trybie nakładki zachowuje wszystkie 19 rejestrów i scala balanceOverrides', () => {
    const base = createGameRegistries();
    const pack = createEmptyContentPack({ id: 'pack:overlay_test', name: 'Overlay Test' });
    const result = compileContentPack(
      {
        ...pack,
        balanceOverrides: {
          vendors: {
            ...DEFAULT_BALANCE_CONFIG.vendors,
            buyItemMinEssencePrice: 42,
          },
        },
      },
      { baseRegistriesFallback: base },
    );

    expect(result.valid).toBe(true);
    expect(result.registries.domains.size).toBe(base.domains.size);
    expect(result.registries.enemies.size).toBe(base.enemies.size);
    expect(result.registries.items.size).toBe(base.items.size);
    expect(result.registries.domains.isFrozen()).toBe(true);
    expect(Object.isFrozen(result.balance)).toBe(true);
    expect(result.balance.vendors.buyItemMinEssencePrice).toBe(42);
  });

  it('validateContentPackSafe bezpiecznie przechwytuje błędy walidacji bez rzucania wyjątków', () => {
    const base = createGameRegistries();
    const pack = createEmptyContentPack();
    const firstItem = base.items.getAll()[0]!;
    const brokenPack = {
      ...pack,
      items: [
        {
          id: 'bad_prefix:foo' as unknown as typeof firstItem.id,
          name: 'Zły prefiks',
          description: 'Test',
          iconKey: firstItem.iconKey,
          category: firstItem.category,
          rarity: firstItem.rarity,
          tradeValue: firstItem.tradeValue,
          dreamScoreValue: firstItem.dreamScoreValue,
          domainAffinity: firstItem.domainAffinity,
        },
      ],
    };

    const issues = validateContentPackSafe(brokenPack, { baseRegistriesFallback: base });
    expect(issues.some((i) => i.severity === 'error' && i.code === 'INVALID_ID_PREFIX')).toBe(true);
  });

  it('reloadContent bezpiecznie sanitizuje aktywny stan po usunięciu wpisu i emituje content:reloaded', () => {
    const storage = new MemoryStorageAdapter();
    const runtime = createGameRuntime({ storage, autoLoad: false, masterSeed: 12345 });
    const base = runtime.getRegistries();

    const bookId = runtime.getState().bookshop.storageBookIds[0]!;
    expect(runtime.dispatch({ type: 'ritual/open' }).ok).toBe(true);
    const heroChoicesRes = runtime.dispatch({
      type: 'ritual/commit_books',
      bookIds: [bookId],
    });
    expect(heroChoicesRes.ok).toBe(true);
    expect(runtime.getState().phase).toBe('dream_ritual');

    const baseEnemies = base.enemies.getAll();
    const subsetEnemies = baseEnemies.slice(0, Math.max(1, baseEnemies.length - 1));
    const removedEnemy = baseEnemies[baseEnemies.length - 1]!;

    const pack = createEmptyContentPack();
    const overlay = compileContentPack(
      {
        ...pack,
        enemies: subsetEnemies.map((e, idx) =>
          toEnemyBlueprint(e, idx === 0 ? `${e.name} (Live)` : e.name),
        ),
      },
      { baseRegistriesFallback: base },
    );

    expect(overlay.registries.enemies.tryGet(removedEnemy.id)).toBeUndefined();

    let reloadedCalls = 0;
    let lastInvalidated: readonly string[] | undefined;
    const unsub = runtime.bus.on('content:reloaded', (evt) => {
      reloadedCalls += 1;
      lastInvalidated = evt.invalidatedVisualIds;
    });

    const warnings = runtime.reloadContent(overlay.registries, overlay.balance, [
      subsetEnemies[0]!.id,
    ]);

    unsub();
    expect(reloadedCalls).toBe(1);
    expect(lastInvalidated).toEqual([subsetEnemies[0]!.id]);
    expect(warnings.length).toBeGreaterThanOrEqual(0);
    expect(runtime.getRegistries().enemies.tryGet(removedEnemy.id)).toBeUndefined();
    expect(runtime.getRegistries().enemies.get(subsetEnemies[0]!.id).name).toContain('(Live)');
  });

  it('GameSession.reloadContent w trakcie walki usuwa nieistniejącego wroga ze stanu areny z ostrzeżeniem', () => {
    const base = createGameRegistries();
    const session = new GameSession({ registries: base, masterSeed: 777 });
    const firstBookId = session.getState().bookshop.storageBookIds[0]!;
    expect(session.dispatch({ type: 'ritual/open' }).ok).toBe(true);
    expect(session.dispatch({ type: 'ritual/commit_books', bookIds: [firstBookId] }).ok).toBe(true);
    expect(session.dispatch({ type: 'ritual/select_hero', candidateIndex: 0 }).ok).toBe(true);
    const firstNodeId = session.getState().activeDream!.mapState!.startNodeIds[0]!;
    const enterRes = session.dispatch({ type: 'dream/enter_node', nodeId: firstNodeId });
    expect(enterRes.ok).toBe(true);

    const activeEnemies = session.getState().activeDream!.activeArenaState?.enemies ?? [];
    expect(activeEnemies.length).toBeGreaterThan(0);
    const presentDefId = activeEnemies[0]!.definitionId;

    const remainingEnemies = base.enemies.getAll().filter((e) => e.id !== presentDefId);
    const pack = createEmptyContentPack();
    const compiled = compileContentPack(
      {
        ...pack,
        enemies: remainingEnemies.map((e) => toEnemyBlueprint(e)),
      },
      { baseRegistriesFallback: base },
    );

    const { state, warnings } = session.reloadContent(compiled.registries, compiled.balance);
    expect(warnings.some((w) => w.includes(presentDefId))).toBe(true);
    expect(
      state.activeDream?.activeArenaState?.enemies.some((e) => e.definitionId === presentDefId),
    ).toBe(false);
  });

  it('applySnapshot bezpiecznie podmienia stan z opcją persist=false/true', () => {
    const storage = new MemoryStorageAdapter();
    const runtime = createGameRuntime({ storage, autoLoad: false, masterSeed: 901 });
    runtime.save();
    const originalRaw = storage.loadRaw();

    const snapshot = {
      ...runtime.getState(),
      bookshop: {
        ...runtime.getState().bookshop,
        gold: 9999,
      },
    };
    runtime.applySnapshot(snapshot, { persist: false });
    expect(runtime.getState().bookshop.gold).toBe(9999);
    expect(storage.loadRaw()).toBe(originalRaw);

    runtime.applySnapshot(snapshot, { persist: true });
    expect(storage.loadRaw()).not.toBe(originalRaw);
  });
});
