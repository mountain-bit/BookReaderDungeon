import { posKey } from '../grid';
import type { AbilityId, EntityInstanceId } from '../shared/types';
import { collectHeroHookProviders, hasHeroFlag, runTurnEndHooks, runTurnStartHooks } from '../hero/modifiers';
import { calculateHeroStats } from '../hero/statCalculator';
import { tickStatuses } from '../hero/statusSystem';
import { isShieldActive } from '../hero/equipment';
import {
  applyCombatEffects,
  applyDirectDamageToEntity,
  applyStatusToEntity,
  buildCombatBoardView,
  checkArenaCleared,
  checkHeroDeath,
  type CombatMutableContext,
} from './combatHelpers';

function decrementCooldowns(
  cooldowns: Partial<Record<AbilityId, number>>,
): Partial<Record<AbilityId, number>> {
  const next: Partial<Record<AbilityId, number>> = {};
  for (const [id, val] of Object.entries(cooldowns)) {
    if (val !== undefined && val > 1) {
      next[id as AbilityId] = val - 1;
    }
  }
  return next;
}

/**
 * Rozpoczyna turę bohatera: odnawia Manę, redukuje cooldowny, odpala statusy turn_start oraz onTurnStart.
 */
export function startPlayerTurn(ctx: CombatMutableContext, incrementTurn: boolean): void {
  if (ctx.hero.currentHp <= 0) {
    checkHeroDeath(ctx);
    return;
  }
  if (ctx.arena.activePhase === 'arena_cleared' && !incrementTurn) {
    return;
  }

  const nextTurn = incrementTurn ? ctx.arena.turn + 1 : ctx.arena.turn;
  const stats = calculateHeroStats(ctx.hero, ctx.registries);
  const carriedBonusMp = incrementTurn ? Math.max(0, ctx.arena.heroRemainingMp) : 0;

  // Odnowienie Many (od tury 2+ — lub 0 w 1. turze jeśli już pełna) i dekrementacja cooldownów
  const restoredMana = incrementTurn
    ? Math.min(stats.derived.maxMana, ctx.hero.currentMana + stats.derived.manaRegenPerTurn)
    : ctx.hero.currentMana;

  ctx.hero = {
    ...ctx.hero,
    currentMana: restoredMana,
    abilityCooldowns: incrementTurn ? decrementCooldowns(ctx.hero.abilityCooldowns) : ctx.hero.abilityCooldowns,
  };

  ctx.arena = {
    ...ctx.arena,
    turn: nextTurn,
    activePhase: 'player_turn',
    activeEntityId: ctx.hero.entityId,
    heroRemainingMp: carriedBonusMp,
    heroRemainingAp: stats.derived.actionPointsPerTurn,
    heroDefending: false,
    weaponSwitchedThisTurn: false,
  };

  ctx.events.push({
    type: 'TurnStarted',
    turn: nextTurn,
    activeEntityId: ctx.hero.entityId,
    isHero: true,
    actorName: ctx.hero.name,
    actorPos: { x: ctx.arena.heroPos.x, y: ctx.arena.heroPos.y },
  });

  // Tick statusów bohatera na turn_start
  const board = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
  const tickRes = tickStatuses(
    ctx.hero.statuses,
    'turn_start',
    { actor: board.hero, board, rng: ctx.rng },
    ctx.registries,
  );
  ctx.hero = { ...ctx.hero, statuses: tickRes.nextStatuses };

  for (const eff of tickRes.effects) {
    if (eff.type === 'deal_damage') {
      ctx.events.push({
        type: 'StatusTicked',
        entityId: ctx.hero.entityId,
        statusId: eff.sourceId as typeof ctx.hero.statuses[number]['statusId'],
        damageOrHeal: -eff.amount,
      });
    } else if (eff.type === 'heal_hp') {
      ctx.events.push({
        type: 'StatusTicked',
        entityId: ctx.hero.entityId,
        statusId: eff.sourceId as typeof ctx.hero.statuses[number]['statusId'],
        damageOrHeal: eff.amount,
      });
    }
  }
  for (const expId of tickRes.expiredIds) {
    ctx.events.push({
      type: 'StatusExpired',
      entityId: ctx.hero.entityId,
      statusId: expId,
    });
  }

  if (tickRes.effects.length > 0) {
    applyCombatEffects(ctx, ctx.hero.entityId, tickRes.effects);
  }
  if (checkHeroDeath(ctx)) return;

  // Hooki onTurnStart (zbroja, featy, zdolności pasywne)
  const freshStats = calculateHeroStats(ctx.hero, ctx.registries);
  const freshProviders = collectHeroHookProviders(ctx.hero, ctx.registries, {
    includeShield: isShieldActive(ctx.hero, ctx.registries),
  });
  const freshBoard = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
  const turnStartEffects = runTurnStartHooks(freshProviders, {
    actor: freshBoard.hero,
    board: freshBoard,
    rng: ctx.rng,
  });
  if (turnStartEffects.length > 0) {
    applyCombatEffects(ctx, ctx.hero.entityId, turnStartEffects);
  }
  if (checkHeroDeath(ctx)) return;

  // Przelicz finalne MP bank / AP po statusach i hookach turn_start
  const postProviders = collectHeroHookProviders(ctx.hero, ctx.registries, {
    includeShield: isShieldActive(ctx.hero, ctx.registries),
  });
  const postStats = calculateHeroStats(ctx.hero, ctx.registries);
  const bonusApDelta = Math.max(0, ctx.arena.heroRemainingAp - stats.derived.actionPointsPerTurn);
  const preventedAction = hasHeroFlag(postProviders, 'preventsAction');
  const preventedMove = preventedAction || hasHeroFlag(postProviders, 'preventsMovement');

  ctx.arena = {
    ...ctx.arena,
    heroRemainingMp: preventedMove ? 0 : Math.max(0, ctx.arena.heroRemainingMp),
    heroRemainingAp: preventedAction ? 0 : postStats.derived.actionPointsPerTurn + bonusApDelta,
  };

  void freshStats;
  checkArenaCleared(ctx);
}

/**
 * Kończy turę bohatera: uruchamia statusy turn_end oraz onTurnEnd.
 */
export function endPlayerTurn(ctx: CombatMutableContext): void {
  const providers = collectHeroHookProviders(ctx.hero, ctx.registries, {
    includeShield: isShieldActive(ctx.hero, ctx.registries),
  });
  const board = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);

  const endHookEffects = runTurnEndHooks(providers, {
    actor: board.hero,
    board,
    rng: ctx.rng,
  });
  if (endHookEffects.length > 0) {
    applyCombatEffects(ctx, ctx.hero.entityId, endHookEffects);
  }

  const postBoard = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
  const tickRes = tickStatuses(
    ctx.hero.statuses,
    'turn_end',
    { actor: postBoard.hero, board: postBoard, rng: ctx.rng },
    ctx.registries,
  );
  ctx.hero = { ...ctx.hero, statuses: tickRes.nextStatuses };

  for (const expId of tickRes.expiredIds) {
    ctx.events.push({
      type: 'StatusExpired',
      entityId: ctx.hero.entityId,
      statusId: expId,
    });
  }
  if (tickRes.effects.length > 0) {
    applyCombatEffects(ctx, ctx.hero.entityId, tickRes.effects);
  }

  ctx.arena = {
    ...ctx.arena,
    heroRemainingAp: 0,
    heroRemainingMp: 0,
  };

  ctx.events.push({
    type: 'TurnEnded',
    turn: ctx.arena.turn,
    activeEntityId: ctx.hero.entityId,
  });

  checkHeroDeath(ctx);
}

/**
 * Detonuje telegrafowane strefy, których licznik tur osiągnął bieżącą turę (przed ruchem AI).
 */
export function detonateDueTelegraphs(ctx: CombatMutableContext): void {
  const dueTelegraphs = ctx.arena.activeTelegraphs.filter((t) => t.triggersOnTurn <= ctx.arena.turn);
  if (dueTelegraphs.length === 0) return;

  ctx.arena = {
    ...ctx.arena,
    activeTelegraphs: ctx.arena.activeTelegraphs.filter((t) => t.triggersOnTurn > ctx.arena.turn),
  };

  for (const tele of dueTelegraphs) {
    ctx.events.push({
      type: 'TelegraphTriggered',
      telegraphId: tele.id,
      tiles: tele.tiles,
      damageType: tele.damageType,
    });

    const tileKeys = new Set(tele.tiles.map((t) => posKey(t)));
    const targetIds: EntityInstanceId[] = [];

    if (tileKeys.has(posKey(ctx.arena.heroPos)) && ctx.hero.currentHp > 0) {
      targetIds.push(ctx.hero.entityId);
    }
    if (tele.affectEnemies) {
      for (const enemy of ctx.arena.enemies) {
        if (enemy.currentHp > 0 && tileKeys.has(posKey(enemy.pos))) {
          targetIds.push(enemy.entityId);
        }
      }
    }

    for (const targetId of targetIds) {
      const dmg = ctx.rng.nextInt(
        Math.min(tele.damageMin, tele.damageMax),
        Math.max(tele.damageMin, tele.damageMax),
      );
      applyDirectDamageToEntity(
        ctx,
        tele.sourceEntityId,
        targetId,
        dmg,
        tele.damageType,
        tele.sourceAbilityId ?? `telegraph:${tele.id}`,
        false,
      );
      if (tele.statusId && tele.statusDuration && tele.statusDuration > 0) {
        applyStatusToEntity(
          ctx,
          targetId,
          tele.statusId,
          tele.statusDuration,
          tele.statusStacks ?? 1,
          tele.sourceEntityId,
        );
      }
    }
  }
}
