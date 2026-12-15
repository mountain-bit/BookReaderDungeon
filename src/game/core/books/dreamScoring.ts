import {
  DEFAULT_BALANCE_CONFIG,
  type DreamSynthesisBalanceConfig,
} from '../balance/balanceConfig';
import type { GameRegistries } from '../registry/GameRegistries';
import type {
  DomainId,
  DreamItemId,
  DreamRunTelemetry,
  DreamScoreBreakdown,
  RunOutcome,
} from '../shared/types';

export type DreamScoringRegistriesView = Pick<GameRegistries, 'domains' | 'items'>;

export const MIN_DREAM_SCORE = DEFAULT_BALANCE_CONFIG.dreamSynthesis.scoring.minDreamScore;
export const VICTORY_SCORE_MULTIPLIER =
  DEFAULT_BALANCE_CONFIG.dreamSynthesis.scoring.victoryScoreMultiplier;
export const DEFEAT_SCORE_MULTIPLIER =
  DEFAULT_BALANCE_CONFIG.dreamSynthesis.scoring.defeatScoreMultiplier;
/** Kanoniczny przelicznik esencji na punkty (eliminuje arbitraż sprzedaży u Sklepikarza — K-14). */
export const DREAM_ESSENCE_SCORE_RATE =
  DEFAULT_BALANCE_CONFIG.dreamSynthesis.scoring.dreamEssenceScoreRate;

function addDomainPoints(
  target: Partial<Record<DomainId, number>>,
  domainId: DomainId,
  delta: number,
): void {
  if (delta <= 0) return;
  target[domainId] = (target[domainId] ?? 0) + delta;
}

/**
 * Wylicza kompletny rozkład punktów snu oraz prawdopodobieństwa domen wiedzy
 * wyłącznie na podstawie DreamRunTelemetry i definicji z rejestrów (zero importu z core/dream).
 */
export function scoreDreamRun(
  telemetry: DreamRunTelemetry,
  outcome: RunOutcome,
  registries: DreamScoringRegistriesView,
  fullRegistriesForHooks?: GameRegistries,
  balance: DreamSynthesisBalanceConfig = DEFAULT_BALANCE_CONFIG.dreamSynthesis,
): DreamScoreBreakdown {
  const scoring = balance.scoring;
  const actionScore = Math.max(0, telemetry.actionScoreTotal);

  const levelsGained = Math.max(0, telemetry.heroEndingLevel - telemetry.heroStartingLevel);
  const fullClearBonus =
    telemetry.totalArenas > 0 && telemetry.arenasCleared >= telemetry.totalArenas
      ? scoring.fullClearBonus
      : 0;
  const milestoneBonus =
    levelsGained * scoring.levelGainScoreBonus +
    telemetry.bossesDefeated.length * scoring.bossDefeatedScoreBonus +
    fullClearBonus;

  let remainingItemsScore = 0;
  const resourceDomainPoints: Partial<Record<DomainId, number>> = {};

  for (const [rawItemId, qty] of Object.entries(telemetry.remainingResources.items)) {
    if (qty === undefined || qty <= 0) continue;
    const itemDef = registries.items.tryGet(rawItemId as DreamItemId);
    if (!itemDef) continue;
    remainingItemsScore += itemDef.dreamScoreValue * qty;
    for (const [rawDomainId, affinityVal] of Object.entries(itemDef.domainAffinity)) {
      if (affinityVal !== undefined && affinityVal > 0) {
        addDomainPoints(resourceDomainPoints, rawDomainId as DomainId, affinityVal * qty);
      }
    }
  }

  const essenceScore = Math.floor(
    Math.max(0, telemetry.remainingResources.dreamEssence) * scoring.dreamEssenceScoreRate,
  );
  const remainingResourceScore = remainingItemsScore + essenceScore;
  const consumedResonanceBonus = Math.floor(
    Math.max(0, telemetry.consumedBookPowerTotal) * scoring.consumedResonanceRate,
  );

  const rawSubtotal =
    actionScore + milestoneBonus + remainingResourceScore + consumedResonanceBonus;
  const outcomeMultiplier =
    outcome === 'victory' ? scoring.victoryScoreMultiplier : scoring.defeatScoreMultiplier;
  const totalScore = Math.max(scoring.minDreamScore, Math.round(rawSubtotal * outcomeMultiplier));

  // Wektor punktów domenowych (aktywna gra w śnie + echo spalonych książek)
  const activeDomainPts: Partial<Record<DomainId, number>> = {};
  let activeTotal = 0;

  for (const domainDef of registries.domains.getAll()) {
    const id = domainDef.id;
    const fromTelemetry = Math.max(0, telemetry.domainPoints[id] ?? 0);
    const fromResources = Math.max(0, resourceDomainPoints[id] ?? 0) * scoring.resourceDomainWeight;
    const fromHook =
      fullRegistriesForHooks && domainDef.computeBonusDreamPoints
        ? Math.max(0, domainDef.computeBonusDreamPoints(telemetry, fullRegistriesForHooks))
        : 0;
    const sum = fromTelemetry + fromResources + fromHook;
    if (sum > 0) {
      activeDomainPts[id] = sum;
      activeTotal += sum;
    }
  }

  const echoBudget = Math.max(scoring.echoBudgetMin, scoring.echoBudgetActiveRate * activeTotal);
  const effectiveDomainScores: Partial<Record<DomainId, number>> = {};
  let effectiveTotal = 0;

  for (const domainDef of registries.domains.getAll()) {
    const id = domainDef.id;
    const active = activeDomainPts[id] ?? 0;
    const consumedWeight = Math.max(0, telemetry.consumedDomainWeights[id] ?? 0);
    const echo =
      activeTotal > 0
        ? consumedWeight * echoBudget
        : consumedWeight * scoring.echoFallbackMultiplier;
    const totalForDomain = active + echo;
    if (totalForDomain > 0) {
      effectiveDomainScores[id] = Number(totalForDomain.toFixed(4));
      effectiveTotal += totalForDomain;
    }
  }

  const domainProbabilities: Partial<Record<DomainId, number>> = {};
  if (effectiveTotal > 0) {
    for (const [rawDomainId, score] of Object.entries(effectiveDomainScores)) {
      if (score !== undefined && score > 0) {
        domainProbabilities[rawDomainId as DomainId] = score / effectiveTotal;
      }
    }
  }

  const activeDomainPointsTotal = Number(activeTotal.toFixed(2));

  return {
    actionScore,
    milestoneBonus,
    remainingResourceScore,
    consumedResonanceBonus,
    rawSubtotal,
    outcomeMultiplier,
    totalScore,
    activeDomainPointsTotal,
    effectiveDomainScores,
    domainProbabilities,
  };
}
