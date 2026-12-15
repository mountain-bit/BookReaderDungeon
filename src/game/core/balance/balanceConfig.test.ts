import { describe, expect, it } from 'vitest';
import { createEmptyGameRegistries } from '../registry/GameRegistries';
import { TILE_PROPERTIES, type TileKind } from '../grid';
import { computeBookBaseValue, computeBookPowerScore } from '../books/bookFactory';
import { xpToNextLevel } from '../hero/statCalculator';
import {
  BALANCE_SCHEMA_VERSION,
  compileTerrainTable,
  DEFAULT_BALANCE_CONFIG,
  deepFreezeBalanceConfig,
  validateBalanceConfig,
  type BalanceSectionKey,
  type GameBalanceConfig,
} from './balanceConfig';
import {
  evaluateNumericCurve,
  validateNumericCurve,
  type NumericCurveSpec,
} from './curves';

describe('curves', () => {
  it('ewaluuje poprawnie wszystkie 4 rodzaje krzywych liczbowych', () => {
    const linear: NumericCurveSpec = { kind: 'linear', base: 40, perLevel: 35 };
    expect(evaluateNumericCurve(linear, 1)).toBe(40);
    expect(evaluateNumericCurve(linear, 5)).toBe(180);
    for (let lvl = 1; lvl <= 20; lvl += 1) {
      expect(evaluateNumericCurve(linear, lvl)).toBe(xpToNextLevel(lvl));
    }

    const exp: NumericCurveSpec = { kind: 'exponential', base: 100, growthRate: 0.2 };
    expect(evaluateNumericCurve(exp, 1)).toBeCloseTo(100, 6);
    expect(evaluateNumericCurve(exp, 3)).toBeCloseTo(144, 6);

    const poly: NumericCurveSpec = DEFAULT_BALANCE_CONFIG.books.powerCurve.levelBaseCurve;
    for (let lvl = 1; lvl <= 20; lvl += 1) {
      expect(evaluateNumericCurve(poly, lvl)).toBe(computeBookPowerScore(lvl as 1, []));
    }

    const baseValPoly: NumericCurveSpec = DEFAULT_BALANCE_CONFIG.books.baseValueCurve.commonCurve;
    for (let lvl = 1; lvl <= 20; lvl += 1) {
      expect(Math.round(evaluateNumericCurve(baseValPoly, lvl))).toBe(
        computeBookBaseValue(lvl as 1, []),
      );
    }

    const table: NumericCurveSpec = {
      kind: 'table',
      valuesByLevel: [10, 25, 50],
      overflowPerLevel: 15,
    };
    expect(evaluateNumericCurve(table, 1)).toBe(10);
    expect(evaluateNumericCurve(table, 2)).toBe(25);
    expect(evaluateNumericCurve(table, 3)).toBe(50);
    expect(evaluateNumericCurve(table, 5)).toBe(80);
  });

  it('waliduje niepoprawne parametry krzywych', () => {
    expect(validateNumericCurve({ kind: 'linear', base: 10, perLevel: 5 }, 'test.lin')).toEqual([]);
    expect(
      validateNumericCurve({ kind: 'exponential', base: 10, growthRate: -1 }, 'test.exp').length,
    ).toBeGreaterThan(0);
    expect(
      validateNumericCurve({ kind: 'table', valuesByLevel: [] }, 'test.tbl').length,
    ).toBeGreaterThan(0);
    expect(
      validateNumericCurve({ kind: 'polynomial', base: Number.NaN, linear: 1, quadratic: 1 }, 'test.poly').length,
    ).toBeGreaterThan(0);
  });
});

describe('balanceConfig', () => {
  it('zawiera dokładnie 12 rozłącznych sekcji i jest głęboko zamrożone', () => {
    expect(BALANCE_SCHEMA_VERSION).toBe(1);
    const expectedKeys: readonly BalanceSectionKey[] = [
      'books',
      'dreamSynthesis',
      'hero',
      'combat',
      'terrain',
      'enemies',
      'bosses',
      'arenaGen',
      'dreamMap',
      'bookshopPricing',
      'bookshopEconomy',
      'vendors',
    ];
    expect(Object.keys(DEFAULT_BALANCE_CONFIG).sort()).toEqual([...expectedKeys].sort());

    expect(Object.isFrozen(DEFAULT_BALANCE_CONFIG)).toBe(true);
    expect(Object.isFrozen(DEFAULT_BALANCE_CONFIG.combat.coverLos)).toBe(true);
    expect(Object.isFrozen(DEFAULT_BALANCE_CONFIG.terrain.tiles.hazard)).toBe(true);
    expect(Object.isFrozen(DEFAULT_BALANCE_CONFIG.hero.progression.generator.firstNames)).toBe(true);

    expect(() => {
      (DEFAULT_BALANCE_CONFIG.combat as { armorMitigationBase: number }).armorMitigationBase = 999;
    }).toThrow(TypeError);
  });

  it('compileTerrainTable(DEFAULT_BALANCE_CONFIG.terrain) jest identyczne z TILE_PROPERTIES', () => {
    const compiled = compileTerrainTable(DEFAULT_BALANCE_CONFIG.terrain);
    expect(compiled).toEqual(TILE_PROPERTIES);

    const impassableKinds: readonly TileKind[] = ['wall', 'low_cover', 'water'];
    for (const kind of impassableKinds) {
      expect(compiled[kind].moveCost).toBe(Number.POSITIVE_INFINITY);
    }
    expect(compiled.hazard.onStepDamage).toBe(4);
    expect(compiled.brush.defenseBonus).toBe(1);
  });

  it('validateBalanceConfig przechodzi pozytywnie dla DEFAULT_BALANCE_CONFIG i wykrywa naruszenie K-14', () => {
    expect(validateBalanceConfig(DEFAULT_BALANCE_CONFIG)).toEqual([]);

    const registries = createEmptyGameRegistries();
    registries.shelves.register({
      id: 'shelf:oak_general',
      name: 'Regał',
      description: 'Test',
      slotCapacity: 4,
      preferredDomains: [],
      basePriceMultiplier: 1,
      baseDemandBonus: 0,
      domainMatchPriceMultiplier: 1,
      domainMatchDemandBonus: 0,
      purchaseCost: 45,
      requiredShopTier: 1,
      evaluateBookPlacement: () => ({
        priceMultiplier: 1,
        demandBonus: 0,
        reputationBonus: 0,
        appliedSynergies: [],
      }),
    });
    registries.items.register({
      id: 'item:valid_ore',
      name: 'Ruda',
      description: 'Test',
      iconKey: 'ore',
      category: 'ore',
      rarity: 'common',
      dreamScoreValue: 8,
      domainAffinity: {},
      tradeValue: 8,
    });

    expect(validateBalanceConfig(DEFAULT_BALANCE_CONFIG, registries)).toEqual([]);

    registries.items.register({
      id: 'item:arbitrage_relic',
      name: 'Błędny Relikt',
      description: 'Narusza K-14',
      iconKey: 'relic',
      category: 'relic',
      rarity: 'rare',
      dreamScoreValue: 10,
      domainAffinity: {},
      tradeValue: 20, // 20 * 0.75 = 15 > 10 -> naruszenie K-14!
    });

    const issues = validateBalanceConfig(DEFAULT_BALANCE_CONFIG, registries);
    expect(issues.some((i) => i.code === 'K14_ESSENCE_ARBITRAGE' && i.sourceId === 'item:arbitrage_relic')).toBe(true);
  });

  it('validateBalanceConfig wyłapuje błędne wartości konfiguracji', () => {
    const broken: GameBalanceConfig = deepFreezeBalanceConfig({
      ...DEFAULT_BALANCE_CONFIG,
      combat: {
        ...DEFAULT_BALANCE_CONFIG.combat,
        armorMitigationBase: 0,
        attackCritChanceCap: 1.5,
      },
    });
    const issues = validateBalanceConfig(broken);
    expect(issues.length).toBeGreaterThanOrEqual(2);
    expect(issues.some((i) => i.path === 'combat.armorMitigationBase')).toBe(true);
    expect(issues.some((i) => i.path === 'combat.attackCritChanceCap')).toBe(true);
  });
});
