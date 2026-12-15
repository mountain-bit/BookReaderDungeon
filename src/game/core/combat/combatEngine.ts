import type { GridMap, GridPos } from '../grid';
import type { SeededRng } from '../rng';
import type {
  ArenaInteractableState,
  ArenaNodeId,
  ArenaRuntimeState,
  CombatCommand,
  DreamActionLogEntry,
  EntityInstanceId,
  HeroState,
  ResourceBag,
} from '../shared/types';
import type { DomainEvent } from '../shared/domainEvents';
import { InvalidActionError } from '../shared/errors';
import type { GameRegistries } from '../registry/GameRegistries';
import { DEFAULT_BALANCE_CONFIG, type GameBalanceConfig } from '../balance/balanceConfig';
import { clearNonPersistentStatuses } from '../hero/statusSystem';
import {
  resolveHeroAbility,
  resolveHeroDefend,
  resolveHeroInteract,
  resolveHeroMove,
  resolveSwitchWeapon,
  resolveHeroWeaponAttack,
} from './actionResolver';
import { runAllEnemiesTurn } from './aiRunner';
import {
  checkArenaCleared,
  checkHeroDeath,
  type CombatMutableContext,
} from './combatHelpers';
import { createEnemyInstance, type SpawnEnemySpec } from './enemyFactory';
import { detonateDueTelegraphs, endPlayerTurn, startPlayerTurn } from './turnQueue';

export interface InitArenaCombatInput {
  readonly arenaNodeId: ArenaNodeId;
  readonly grid: GridMap;
  readonly hero: HeroState;
  readonly heroStartPos: GridPos;
  readonly enemies: readonly SpawnEnemySpec[];
  readonly interactables: readonly ArenaInteractableState[];
  readonly exitPortalPos: GridPos;
  readonly registries: GameRegistries;
  readonly rng: SeededRng;
  readonly difficultyLevel?: number;
  readonly nextUid?: () => string;
  readonly nextEntityId?: () => EntityInstanceId;
  readonly nextTelemetrySeq?: () => number;
  readonly balance?: GameBalanceConfig;
}

export interface InitArenaCombatResult {
  readonly arena: ArenaRuntimeState;
  readonly hero: HeroState;
  readonly events: readonly DomainEvent[];
}

export interface CombatStepInput {
  readonly arena: ArenaRuntimeState;
  readonly hero: HeroState;
  readonly resources: ResourceBag;
  readonly command: CombatCommand;
  readonly registries: GameRegistries;
  readonly rng: SeededRng;
  readonly nextEntityId: () => EntityInstanceId;
  readonly nextUid: () => string;
  readonly nextTelemetrySeq: () => number;
  readonly difficultyLevel?: number;
  readonly balance?: GameBalanceConfig;
}

export interface CombatStepResult {
  readonly arena: ArenaRuntimeState;
  readonly hero: HeroState;
  readonly resources: ResourceBag;
  readonly events: readonly DomainEvent[];
  readonly telemetryEntries: readonly DreamActionLogEntry[];
  readonly xpGained: number;
  readonly scoreGained: number;
  readonly exitedArena: boolean;
}

/**
 * Inicjalizuje stan walki na nowej arenie i rozpoczyna 1. turę gracza (o ile na arenie są wrogowie).
 */
export function initArenaCombat(input: InitArenaCombatInput): InitArenaCombatResult {
  const difficultyLevel = input.difficultyLevel ?? 1;
  const balance = input.balance ?? DEFAULT_BALANCE_CONFIG;
  const spawnedEnemies = input.enemies.map((spec) =>
    createEnemyInstance(spec, input.registries, difficultyLevel, balance),
  );

  const initialArena: ArenaRuntimeState = {
    arenaNodeId: input.arenaNodeId,
    turn: 1,
    activePhase: spawnedEnemies.length === 0 ? 'arena_cleared' : 'player_turn',
    activeEntityId: input.hero.entityId,
    grid: input.grid,
    heroPos: { x: input.heroStartPos.x, y: input.heroStartPos.y },
    heroFacing: 'E',
    heroRemainingMp: 0,
    heroRemainingAp: 0,
    heroDefending: false,
    weaponSwitchedThisTurn: false,
    enemies: spawnedEnemies,
    interactables: input.interactables,
    activeTelegraphs: [],
    exitPortalUnlocked: spawnedEnemies.length === 0,
    exitPortalPos: { x: input.exitPortalPos.x, y: input.exitPortalPos.y },
  };

  let fallbackSeq = 1;
  const ctx: CombatMutableContext = {
    arena: initialArena,
    hero: input.hero,
    resources: { items: {}, dreamEssence: 0 },
    events: [],
    telemetryEntries: [],
    xpGained: 0,
    scoreGained: 0,
    registries: input.registries,
    rng: input.rng,
    nextEntityId: input.nextEntityId ?? (() => `inst:entity:init_${fallbackSeq++}` as EntityInstanceId),
    nextUid: input.nextUid ?? (() => `uid_init_${fallbackSeq++}`),
    nextTelemetrySeq: input.nextTelemetrySeq ?? (() => fallbackSeq++),
    difficultyLevel,
    balance,
  };

  if (spawnedEnemies.length === 0) {
    ctx.events.push({
      type: 'ArenaCleared',
      arenaNodeId: input.arenaNodeId,
      exitPortalPos: input.exitPortalPos,
      remainingInteractables: input.interactables.filter((i) => i.usesRemaining > 0).length,
    });
  } else {
    startPlayerTurn(ctx, false);
  }

  return {
    arena: ctx.arena,
    hero: ctx.hero,
    events: ctx.events,
  };
}

/**
 * Czysty automat krokowy (state transition) wykonujący pojedynczą komendę CombatCommand.
 */
export function stepArenaCombat(input: CombatStepInput): CombatStepResult {
  const balance = input.balance ?? DEFAULT_BALANCE_CONFIG;
  const ctx: CombatMutableContext = {
    arena: input.arena,
    hero: input.hero,
    resources: input.resources,
    events: [],
    telemetryEntries: [],
    xpGained: 0,
    scoreGained: 0,
    registries: input.registries,
    rng: input.rng,
    nextEntityId: input.nextEntityId,
    nextUid: input.nextUid,
    nextTelemetrySeq: input.nextTelemetrySeq,
    difficultyLevel: input.difficultyLevel ?? 1,
    balance,
  };

  if (ctx.arena.activePhase === 'hero_defeated') {
    throw new InvalidActionError('HERO_DEFEATED', 'Bohater został pokonany i nie może wykonać komendy.');
  }

  let exitedArena = false;
  const cmd = input.command;

  switch (cmd.type) {
    case 'move': {
      resolveHeroMove(ctx, cmd.targetPos);
      break;
    }
    case 'switch_weapon': {
      resolveSwitchWeapon(ctx, cmd.slot);
      break;
    }
    case 'attack_weapon': {
      resolveHeroWeaponAttack(ctx, cmd.slot, cmd.targetPos);
      break;
    }
    case 'use_ability': {
      resolveHeroAbility(ctx, cmd.abilityId, cmd.targetPos);
      break;
    }
    case 'interact': {
      resolveHeroInteract(ctx, cmd.interactableInstanceId);
      break;
    }
    case 'defend': {
      resolveHeroDefend(ctx);
      break;
    }
    case 'end_turn': {
      if (ctx.arena.activePhase !== 'player_turn') {
        throw new InvalidActionError('INVALID_PHASE', 'Zakończenie tury dostępne jest wyłącznie w fazie gracza.');
      }
      endPlayerTurn(ctx);
      if (!checkHeroDeath(ctx) && !checkArenaCleared(ctx, balance)) {
        ctx.arena = { ...ctx.arena, activePhase: 'enemy_turn' };
        ctx.events.push({
          type: 'EnemyTurnPhaseStarted',
          turn: ctx.arena.turn,
          enemyCount: ctx.arena.enemies.filter((e) => e.currentHp > 0).length,
        });
        detonateDueTelegraphs(ctx);
        if (!checkHeroDeath(ctx) && !checkArenaCleared(ctx, balance)) {
          runAllEnemiesTurn(ctx, balance);
        }
        if (!checkHeroDeath(ctx) && !checkArenaCleared(ctx, balance)) {
          startPlayerTurn(ctx, true);
        }
      }
      break;
    }
    case 'exit_arena': {
      if (!ctx.arena.exitPortalUnlocked || ctx.arena.activePhase !== 'arena_cleared') {
        throw new InvalidActionError('PORTAL_LOCKED', 'Portal wyjścia jest jeszcze zamknięty — pokonaj wszystkich przeciwników.');
      }
      ctx.hero = {
        ...ctx.hero,
        abilityCooldowns: {},
        statuses: clearNonPersistentStatuses(ctx.hero.statuses, ctx.registries),
      };
      exitedArena = true;
      break;
    }
  }

  return {
    arena: ctx.arena,
    hero: ctx.hero,
    resources: ctx.resources,
    events: ctx.events,
    telemetryEntries: ctx.telemetryEntries,
    xpGained: ctx.xpGained,
    scoreGained: ctx.scoreGained,
    exitedArena,
  };
}
