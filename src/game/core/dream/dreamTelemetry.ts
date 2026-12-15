import type { GameRegistries } from '../registry/GameRegistries';
import type {
  BookInstance,
  BossId,
  DomainId,
  DreamActionLogEntry,
  DreamRunTelemetry,
  HeroState,
  ResourceBag,
} from '../shared/types';

export interface CreateDreamTelemetryInput {
  readonly dreamSeed: number;
  readonly consumedBooks: readonly BookInstance[];
  readonly hero: HeroState;
  readonly totalArenas: number;
}

export interface RecordTelemetryMeta {
  readonly elitesDefeatedDelta?: number;
  readonly damageDealtDelta?: number;
  readonly damageTakenDelta?: number;
}

export type DreamTelemetryLogEntryInput = DreamActionLogEntry & {
  readonly isElite?: boolean;
};

export function createEmptyResourceBag(): ResourceBag {
  return {
    items: {},
    dreamEssence: 0,
  };
}

/**
 * Inicjalizuje strukturę telemetrii na starcie nowego snu na bazie spalonych książek i wylosowanego bohatera.
 */
export function createInitialDreamTelemetry(input: CreateDreamTelemetryInput): DreamRunTelemetry {
  const consumedBookIds = input.consumedBooks.map((b) => b.id);
  let consumedBookPowerTotal = 0;

  const rawDomainWeights: Partial<Record<DomainId, number>> = {};
  let totalTraitWeight = 0;

  for (const book of input.consumedBooks) {
    consumedBookPowerTotal += book.powerScore;
    for (const trait of book.traits) {
      const w = trait.level * book.level;
      if (w > 0) {
        rawDomainWeights[trait.domainId] = (rawDomainWeights[trait.domainId] ?? 0) + w;
        totalTraitWeight += w;
      }
    }
  }

  const consumedDomainWeights: Partial<Record<DomainId, number>> = {};
  if (totalTraitWeight > 0) {
    for (const [domId, w] of Object.entries(rawDomainWeights)) {
      if (w !== undefined && w > 0) {
        consumedDomainWeights[domId as DomainId] = Number((w / totalTraitWeight).toFixed(4));
      }
    }
  }

  return {
    dreamSeed: input.dreamSeed,
    consumedBookIds,
    consumedBookPowerTotal,
    consumedDomainWeights,
    heroClassId: input.hero.classId,
    heroStartingLevel: input.hero.level,
    heroEndingLevel: input.hero.level,
    arenasCleared: 0,
    totalArenas: Math.max(0, input.totalArenas),
    enemiesDefeated: 0,
    bossesDefeated: [],
    turnsElapsed: 0,
    interactablesUsed: 0,
    vendorTradesCount: 0,
    domainPoints: {},
    actionScoreTotal: 0,
    remainingResources: createEmptyResourceBag(),
    actionLog: [],
    elitesDefeated: 0,
    damageDealtTotal: 0,
    damageTakenTotal: 0,
  };
}

/**
 * Rejestruje paczkę wpisów telemetrii z areny lub obozu NPC, ważąc punkty domen wg DomainDefinition.actionCategoryWeights.
 */
export function recordTelemetryEntries(
  telemetry: DreamRunTelemetry,
  entries: readonly DreamTelemetryLogEntryInput[],
  registries?: Pick<GameRegistries, 'domains'>,
  meta?: RecordTelemetryMeta,
): DreamRunTelemetry {
  if (entries.length === 0 && !meta) {
    return telemetry;
  }

  const nextDomainPoints: Partial<Record<DomainId, number>> = { ...telemetry.domainPoints };
  const nextBosses = [...telemetry.bossesDefeated];
  let actionScoreTotal = telemetry.actionScoreTotal;
  let enemiesDefeated = telemetry.enemiesDefeated;
  let elitesDefeated = telemetry.elitesDefeated ?? 0;
  let interactablesUsed = telemetry.interactablesUsed;
  let vendorTradesCount = telemetry.vendorTradesCount;
  let arenasCleared = telemetry.arenasCleared;

  for (const entry of entries) {
    actionScoreTotal += entry.scoreValue;

    for (const [rawDomId, rawPts] of Object.entries(entry.domainAffinity)) {
      if (rawPts === undefined || rawPts <= 0) continue;
      const domId = rawDomId as DomainId;
      const domDef = registries?.domains.tryGet(domId);
      const catWeight = domDef?.actionCategoryWeights?.[entry.category] ?? 1.0;
      const weightedPts = Math.round(rawPts * catWeight * 100) / 100;
      if (weightedPts > 0) {
        nextDomainPoints[domId] = Number(((nextDomainPoints[domId] ?? 0) + weightedPts).toFixed(2));
      }
    }

    switch (entry.category) {
      case 'combat_kill':
        enemiesDefeated += 1;
        if (entry.isElite === true || entry.sourceDefId.endsWith(':elite')) {
          elitesDefeated += 1;
        }
        break;
      case 'boss_kill':
        if (!entry.sourceDefId.endsWith(':milestone')) {
          enemiesDefeated += 1;
          const bossId = entry.sourceDefId as BossId;
          if (!nextBosses.includes(bossId)) {
            nextBosses.push(bossId);
          }
        }
        break;
      case 'interactable_harvest':
        interactablesUsed += 1;
        break;
      case 'vendor_trade':
        vendorTradesCount += 1;
        break;
      case 'arena_cleared':
        arenasCleared += 1;
        break;
      default:
        break;
    }
  }

  if (meta?.elitesDefeatedDelta !== undefined && meta.elitesDefeatedDelta > 0) {
    elitesDefeated += meta.elitesDefeatedDelta;
  }

  const damageDealtTotal =
    (telemetry.damageDealtTotal ?? 0) + Math.max(0, meta?.damageDealtDelta ?? 0);
  const damageTakenTotal =
    (telemetry.damageTakenTotal ?? 0) + Math.max(0, meta?.damageTakenDelta ?? 0);

  return {
    ...telemetry,
    arenasCleared,
    enemiesDefeated,
    elitesDefeated,
    bossesDefeated: nextBosses,
    interactablesUsed,
    vendorTradesCount,
    domainPoints: nextDomainPoints,
    actionScoreTotal,
    damageDealtTotal,
    damageTakenTotal,
    actionLog: entries.length > 0 ? [...telemetry.actionLog, ...entries] : telemetry.actionLog,
  };
}

/**
 * Akumuluje łączne obrażenia zadane i otrzymane w bieżącym śnie (opcjonalne pola telemetrii).
 */
export function addTelemetryDamageTotals(
  telemetry: DreamRunTelemetry,
  damageDealtDelta = 0,
  damageTakenDelta = 0,
): DreamRunTelemetry {
  const dealt = Math.max(0, damageDealtDelta);
  const taken = Math.max(0, damageTakenDelta);
  if (dealt === 0 && taken === 0) {
    return telemetry;
  }

  return {
    ...telemetry,
    damageDealtTotal: (telemetry.damageDealtTotal ?? 0) + dealt,
    damageTakenTotal: (telemetry.damageTakenTotal ?? 0) + taken,
  };
}

/**
 * Synchronizuje bieżący poziom bohatera, licznik tur i pozostałe zasoby na końcu areny / handlu / przed podsumowaniem.
 */
export function syncTelemetrySnapshot(
  telemetry: DreamRunTelemetry,
  hero: HeroState,
  resources: ResourceBag,
  turnsDelta = 0,
): DreamRunTelemetry {
  return {
    ...telemetry,
    heroEndingLevel: Math.max(telemetry.heroEndingLevel, hero.level),
    remainingResources: {
      items: { ...resources.items },
      dreamEssence: resources.dreamEssence,
    },
    turnsElapsed: telemetry.turnsElapsed + Math.max(0, turnsDelta),
  };
}
