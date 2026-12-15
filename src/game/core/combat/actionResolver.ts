import { compileTerrainTable, DEFAULT_BALANCE_CONFIG } from '../balance/balanceConfig';
import { classifyMissFromCoverReport, evaluateVisibilityAndCover } from '../coverLos';
import {
  directionBetween,
  getTile,
  getTileProperties,
  inBounds,
  manhattanDistance,
  posEquals,
  posKey,
  setTile,
  type GridPos,
} from '../grid';
import { computeReachableTiles, findPathAStar, reconstructPath } from '../pathfinding';
import { InvalidActionError } from '../shared/errors';
import type {
  AbilityId,
  DomainId,
  EnemyInstanceState,
  WeaponSlotIndex,
} from '../shared/types';
import { inferAbilityVfx, runAbility } from '../hero/abilityRunner';
import {
  getActiveWeapon,
  getEffectiveWeaponApCost,
  getRaiseShieldBonus,
  getSwitchWeaponApCost,
  getWeaponDefinitionOrUnarmed,
  getWeaponInSlot,
  isShieldActive,
  switchActiveWeapon,
} from '../hero/equipment';
import {
  collectHeroHookProviders,
  createDefaultAttackDraft,
  createDefaultDamageDraft,
  createDefaultIncomingDamageDraft,
  hasHeroFlag,
  runAfterHitHooks,
  runBeforeAttackHooks,
  runCalculateDamageHooks,
  runInteractHooks,
  runTakeDamageHooks,
  runWeaponSwitchHooks,
} from '../hero/modifiers';
import { calculateHeroStats, computeWeaponBaseDamage } from '../hero/statCalculator';
import type {
  InteractableContext,
} from '../registry/definitions';
import {
  addResourcesToBag,
  appendTelemetry,
  applyCombatEffects,
  applyTileStepEffects,
  buildArenaCoverView,
  buildBlockedKeysWithHero,
  buildCombatBoardView,
  checkArenaCleared,
  checkBossPhaseTransitions,
  checkHeroDeath,
  cloneGridMap,
  resolveEnemyDeath,
  type CombatMutableContext,
} from './combatHelpers';
import {
  calculateEnemyCombatStats,
  collectEnemyHookProviders,
  enemyToActorSnapshot,
  getEnemyOrBossDefinition,
  getScaledEnemyDamageRange,
} from './enemyFactory';
import {
  evaluateMoveCost,
  getHeroMovementBudget,
  getMaxReachableMoveCost,
} from './movementEconomy';

function assertHeroCanAct(ctx: CombatMutableContext): void {
  if (ctx.arena.activePhase === 'arena_cleared') return;
  const providers = collectHeroHookProviders(ctx.hero, ctx.registries, {
    includeShield: isShieldActive(ctx.hero, ctx.registries),
  });
  if (hasHeroFlag(providers, 'preventsAction')) {
    throw new InvalidActionError('HERO_STUNNED', 'Bohater jest ogłuszony i nie może wykonać akcji.');
  }
}

export function resolveHeroMove(ctx: CombatMutableContext, targetPos: GridPos): void {
  assertHeroCanAct(ctx);

  const isCleared = ctx.arena.activePhase === 'arena_cleared';
  if (!isCleared && ctx.arena.activePhase !== 'player_turn') {
    throw new InvalidActionError('INVALID_PHASE', 'Ruch możliwy tylko w turze gracza lub po oczyszczeniu areny.');
  }

  const budget = isCleared ? null : getHeroMovementBudget(ctx.arena, ctx.hero, ctx.registries);
  if (budget?.movementBlocked) {
    throw new InvalidActionError('HERO_ROOTED', 'Bohater jest unieruchomiony i nie może się ruszyć.');
  }

  if (posEquals(ctx.arena.heroPos, targetPos)) {
    throw new InvalidActionError('SAME_TILE', 'Bohater już stoi na wskazanym polu.');
  }
  if (!inBounds(ctx.arena.grid, targetPos.x, targetPos.y)) {
    throw new InvalidActionError('OUT_OF_BOUNDS', 'Cel ruchu znajduje się poza areną.');
  }

  const blocked = buildBlockedKeysWithHero(
    ctx.arena,
    ctx.hero.entityId,
    ctx.registries,
    new Set([ctx.hero.entityId]),
  );
  if (blocked.has(posKey(targetPos))) {
    throw new InvalidActionError('TILE_OCCUPIED', 'Docelowe pole jest zajęte.');
  }

  const balance = ctx.balance ?? DEFAULT_BALANCE_CONFIG;
  const tileTable = compileTerrainTable(balance.terrain);
  const maxMp = isCleared ? 99 : getMaxReachableMoveCost(budget!);
  const reachable = computeReachableTiles(ctx.arena.grid, ctx.arena.heroPos, maxMp, {
    blockedKeys: blocked,
    tileTable,
    impassableWhenIgnoringTerrain: balance.terrain.impassableWhenIgnoringTerrain,
  });
  const node = reachable.get(posKey(targetPos));
  if (!node) {
    if (!isCleared && budget) {
      const fullPath = findPathAStar(ctx.arena.grid, ctx.arena.heroPos, targetPos, {
        blockedKeys: blocked,
        tileTable,
        impassableWhenIgnoringTerrain: balance.terrain.impassableWhenIgnoringTerrain,
      });
      if (fullPath && fullPath.length > 0) {
        throw new InvalidActionError(
          'INSUFFICIENT_AP',
          'Za mało punktów akcji (AP) lub darmowego ruchu na osiągnięcie tego pola.',
        );
      }
    }
    throw new InvalidActionError('UNREACHABLE_TILE', 'Brak dostępnej trasy do wskazanego pola.');
  }

  let nextAp = ctx.arena.heroRemainingAp;
  let nextMpBank = ctx.arena.heroRemainingMp;
  if (!isCleared && budget) {
    const evalRes = evaluateMoveCost(node.cost, budget);
    if (!evalRes.reachable || evalRes.apCost > ctx.arena.heroRemainingAp) {
      throw new InvalidActionError(
        'INSUFFICIENT_AP',
        'Za mało punktów akcji (AP) lub darmowego ruchu na osiągnięcie tego pola.',
      );
    }
    nextAp = evalRes.nextAp;
    nextMpBank = evalRes.nextMpBank;
  }

  const path = reconstructPath(reachable, targetPos) ?? [targetPos];
  const fromPos = { x: ctx.arena.heroPos.x, y: ctx.arena.heroPos.y };
  const lastStep = path[path.length - 1] ?? targetPos;
  const newFacing = path.length > 0 ? directionBetween(path[path.length - 2] ?? fromPos, lastStep) : ctx.arena.heroFacing;

  ctx.arena = {
    ...ctx.arena,
    heroPos: { x: targetPos.x, y: targetPos.y },
    heroFacing: newFacing,
    heroRemainingAp: nextAp,
    heroRemainingMp: nextMpBank,
  };

  ctx.events.push({
    type: 'EntityMoved',
    entityId: ctx.hero.entityId,
    from: fromPos,
    to: { x: targetPos.x, y: targetPos.y },
    path,
    moveKind: 'walk',
  });

  if (!isCleared) {
    for (const step of path) {
      applyTileStepEffects(ctx, ctx.hero.entityId, step);
      if (ctx.hero.currentHp <= 0) break;
    }
  }
}

  export function resolveSwitchWeapon(ctx: CombatMutableContext, targetSlot: WeaponSlotIndex): void {
    if (ctx.arena.activePhase !== 'player_turn') {
      throw new InvalidActionError('INVALID_PHASE', 'Zmiana broni możliwa tylko w turze gracza.');
    }
    assertHeroCanAct(ctx);

    const prevSlot = ctx.hero.loadout.activeWeaponSlot;
    if (prevSlot === targetSlot) {
      return;
    }

    const isFirstSwitchThisTurn = !ctx.arena.weaponSwitchedThisTurn;
    const apCost = getSwitchWeaponApCost(ctx.hero, targetSlot, ctx.arena.weaponSwitchedThisTurn, ctx.registries);
    if (ctx.arena.heroRemainingAp < apCost) {
      throw new InvalidActionError('INSUFFICIENT_AP', 'Za mało punktów akcji (AP) na ponowne przełączenie broni w tej turze.');
    }

    ctx.hero = switchActiveWeapon(ctx.hero, targetSlot);
    ctx.arena = {
      ...ctx.arena,
      heroRemainingAp: ctx.arena.heroRemainingAp - apCost,
      weaponSwitchedThisTurn: true,
    };

    ctx.events.push({
      type: 'WeaponSwitched',
      entityId: ctx.hero.entityId,
      slot: targetSlot,
    });

    const providers = collectHeroHookProviders(ctx.hero, ctx.registries, {
      includeShield: isShieldActive(ctx.hero, ctx.registries),
    });
    const board = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
    const switchEffects = runWeaponSwitchHooks(providers, {
      hero: board.hero,
      previousSlot: prevSlot,
      nextSlot: targetSlot,
      newWeapon: getWeaponInSlot(ctx.hero, targetSlot),
      board,
      isFirstSwitchThisTurn,
    });
    if (switchEffects.length > 0) {
      applyCombatEffects(ctx, ctx.hero.entityId, switchEffects);
    }
  }

  /**
   * 10-krokowy atak bronią bohatera (z przełączeniem broni, osłonami 4-ray LOS, krytem, pancerzem i hookami).
   */
  export function resolveHeroWeaponAttack(
    ctx: CombatMutableContext,
    slot: WeaponSlotIndex,
    targetPos: GridPos,
  ): void {
    if (ctx.arena.activePhase !== 'player_turn') {
      throw new InvalidActionError('INVALID_PHASE', 'Atak możliwy tylko w turze gracza.');
    }
    assertHeroCanAct(ctx);

    const targetEnemy = ctx.arena.enemies.find((e) => e.currentHp > 0 && posEquals(e.pos, targetPos));
    if (!targetEnemy) {
      throw new InvalidActionError('NO_TARGET', 'Na wskazanym polu nie ma żywego przeciwnika.');
    }

    const needSwitch = slot !== ctx.hero.loadout.activeWeaponSlot;
    const switchApCost = needSwitch
      ? getSwitchWeaponApCost(ctx.hero, slot, ctx.arena.weaponSwitchedThisTurn, ctx.registries)
      : 0;

    const weaponInst = getWeaponInSlot(ctx.hero, slot);
    const weaponDef = getWeaponDefinitionOrUnarmed(weaponInst, ctx.registries);
    const simulatedHero = needSwitch ? switchActiveWeapon(ctx.hero, slot) : ctx.hero;
    const attackApCost = getEffectiveWeaponApCost(simulatedHero, weaponInst, weaponDef, ctx.registries);

    if (ctx.arena.heroRemainingAp < switchApCost + attackApCost) {
      throw new InvalidActionError('INSUFFICIENT_AP', 'Za mało punktów akcji (AP) na wykonanie ataku.');
    }
    if (weaponDef.manaCost > 0 && simulatedHero.currentMana < weaponDef.manaCost) {
      throw new InvalidActionError('INSUFFICIENT_MANA', 'Za mało Many na atak tą bronią.');
    }

    // Krok 1: Ewentualne automatyczne przełączenie broni przed walidacją ataku
    if (needSwitch) {
      resolveSwitchWeapon(ctx, slot);
    }

    const balance = ctx.balance ?? DEFAULT_BALANCE_CONFIG;
    const combatCfg = balance.combat;
    const tileTable = compileTerrainTable(balance.terrain);

    // Odśwież dane po ewentualnych efektach przełączenia
    const activeWeapon = getActiveWeapon(ctx.hero);
    const activeWeaponDef = getWeaponDefinitionOrUnarmed(activeWeapon, ctx.registries);
    const heroStats = calculateHeroStats(ctx.hero, ctx.registries, {
      extraProviders: undefined,
      balance: balance.hero,
    });
    const heroProviders = collectHeroHookProviders(ctx.hero, ctx.registries, {
      attackingWeapon: activeWeapon,
      includeShield: isShieldActive(ctx.hero, ctx.registries),
    });
    const board = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
    const attackerSnap = board.hero;
    const targetSnap = enemyToActorSnapshot(targetEnemy, ctx.registries);

    // Krok 2: Hooki onBeforeAttack na AttackDraft
    const attackDraft = createDefaultAttackDraft({
      ignoresHalfCover: activeWeaponDef.ignoresHalfCover ?? false,
      ignoresUnitCover: activeWeaponDef.ignoresUnitCover ?? false,
      bypassCoverCheck: activeWeaponDef.bypassCoverCheck ?? false,
      ignoreArmorFlat: 0,
      ignoreArmorRatio: activeWeaponDef.armorPenetrationRatio ?? 0,
    });

    const beforeAttackEffects = runBeforeAttackHooks(
      heroProviders,
      {
        attacker: attackerSnap,
        target: targetSnap,
        weapon: activeWeapon ?? undefined,
        weaponDef: activeWeaponDef,
        board,
        rng: ctx.rng,
      },
      attackDraft,
    );
    if (attackDraft.cancelReason) {
      throw new InvalidActionError('ATTACK_CANCELLED', attackDraft.cancelReason);
    }

    // Krok 3: 4-liniowa widoczność, osłony i wyliczenie hitChance
    const coverView = buildArenaCoverView(
      ctx.arena,
      ctx.registries,
      new Set([posKey(ctx.arena.heroPos), posKey(targetEnemy.pos)]),
    );
    const optimalRange =
      activeWeaponDef.optimalRange !== undefined
        ? activeWeaponDef.optimalRange + attackDraft.optimalRangeBonus
        : undefined;

    const visibilityReport = evaluateVisibilityAndCover(
      coverView,
      ctx.arena.heroPos,
      targetEnemy.pos,
      {
        minRange: activeWeaponDef.minRange,
        maxRange: activeWeaponDef.maxRange,
        requiresLineOfSight: activeWeaponDef.requiresLineOfSight,
        baseAccuracy: activeWeaponDef.baseAccuracy ?? combatCfg.coverLos.defaultWeaponAccuracy,
        bonusAccuracy: attackDraft.bonusAccuracy,
        defenderEvasion: targetSnap.derived.evasionChance,
        optimalRange,
        rangeFalloffPerTile:
          activeWeaponDef.rangeFalloffPerTile ?? combatCfg.coverLos.weaponFallbackRangeFalloff,
        ignoresHalfCover: attackDraft.ignoresHalfCover,
        ignoresUnitCover: attackDraft.ignoresUnitCover,
        coverPenaltyMultiplier: attackDraft.coverPenaltyMultiplier,
        bypassCoverCheck: attackDraft.bypassCoverCheck,
        unavoidable: attackDraft.unavoidable,
      },
      combatCfg,
    );

    if (!visibilityReport.canShoot) {
      throw new InvalidActionError(
        'INVALID_ATTACK_TARGET',
        'Cel jest poza zasięgiem lub linia strzału jest całkowicie zasłonięta pełną osłoną.',
      );
    }

    // Pobranie AP i Many po pomyślnej walidacji
    ctx.arena = {
      ...ctx.arena,
      heroRemainingAp: Math.max(0, ctx.arena.heroRemainingAp - attackApCost),
      heroFacing: directionBetween(ctx.arena.heroPos, targetEnemy.pos),
    };
    if (activeWeaponDef.manaCost > 0) {
      ctx.hero = { ...ctx.hero, currentMana: Math.max(0, ctx.hero.currentMana - activeWeaponDef.manaCost) };
    }
    if (beforeAttackEffects.length > 0) {
      applyCombatEffects(ctx, ctx.hero.entityId, beforeAttackEffects);
    }

    // Krok 4: Pojedynczy rzut na trafienie
    const missRoll = attackDraft.unavoidable ? 0 : ctx.rng.next();
    const didHit = attackDraft.unavoidable || missRoll < visibilityReport.computedHitChance;
    if (!didHit) {
      const miss = classifyMissFromCoverReport(visibilityReport, missRoll);
      ctx.events.push({
        type: 'AttackResolved',
        attackerId: ctx.hero.entityId,
        attackerName: ctx.hero.name,
        targetId: targetEnemy.entityId,
        targetName: targetEnemy.name,
        attackerPos: { x: ctx.arena.heroPos.x, y: ctx.arena.heroPos.y },
        targetPos: { x: targetEnemy.pos.x, y: targetEnemy.pos.y },
        attackCategory: activeWeaponDef.attackCategory,
        damageType: activeWeaponDef.damageType,
        ...(activeWeapon ? { weaponId: activeWeapon.weaponId } : {}),
        hit: false,
        evaded: miss.missReason === 'evaded',
        blocked: false,
        crit: false,
        damage: 0,
        hitChance: visibilityReport.computedHitChance,
        effectiveCover: visibilityReport.effectiveCover,
        missReason: miss.missReason,
        ...(miss.coverObstacleTile ? { coverObstacleTile: miss.coverObstacleTile } : {}),
        ...(miss.coverObstaclePoint ? { coverObstaclePoint: miss.coverObstaclePoint } : {}),
        missSide: miss.missSide,
        remainingHpAfter: targetEnemy.currentHp,
      });
      return;
    }

    // Krok 5: Bazowe obrażenia broni
    const baseDamage = computeWeaponBaseDamage(
      activeWeapon,
      activeWeaponDef,
      heroStats.effectiveBaseStats,
      heroStats.derived,
      ctx.rng,
    );

    // Krok 6: Hooki onCalculateDamage na DamageDraft
    const damageDraft = createDefaultDamageDraft(activeWeaponDef.damageType, {
      armorPenetrationFlat: attackDraft.ignoreArmorFlat,
      armorPenetrationRatio: attackDraft.ignoreArmorRatio,
    });
    const calcEffects = runCalculateDamageHooks(
      heroProviders,
      {
        attacker: attackerSnap,
        target: targetSnap,
        weapon: activeWeapon ?? undefined,
        weaponDef: activeWeaponDef,
        board,
        rng: ctx.rng,
        baseDamage,
      },
      damageDraft,
    );

    // Krok 7: Krytyk
    const totalCritChance = Math.max(
      0,
      Math.min(
        combatCfg.attackCritChanceCap,
        heroStats.derived.critChance + (activeWeaponDef.critChanceBonus ?? 0) + attackDraft.bonusCritChance,
      ),
    );
    const wasCrit = ctx.rng.chance(totalCritChance);
    const critMult = wasCrit
      ? heroStats.derived.critMultiplier + (activeWeaponDef.critMultiplierBonus ?? 0) + attackDraft.bonusCritMultiplier
      : 1.0;

    let rawDmg = (baseDamage + damageDraft.flatBonus) * damageDraft.multiplier * critMult;
    rawDmg = Math.max(1, Math.round(rawDmg));

    // Krok 8–9: Tarcza (wrogowie nie mają tarczy gracza) + Mitigacja pancerzem i terenem
    const targetTile = getTile(ctx.arena.grid, targetEnemy.pos.x, targetEnemy.pos.y);
    const tileDefense = targetTile ? getTileProperties(targetTile, tileTable).defenseBonus : 0;
    const effArmor =
      damageDraft.damageType === 'true'
        ? 0
        : Math.max(
          0,
          (targetSnap.derived.armorRating + tileDefense - damageDraft.armorPenetrationFlat) *
          (1 - Math.max(0, Math.min(1, damageDraft.armorPenetrationRatio))),
        );
    const armorDenom =
      combatCfg.armorMitigationBase + effArmor * combatCfg.armorMitigationFactor;
    const afterArmor = Math.max(
      1,
      Math.round(rawDmg * (armorDenom > 0 ? combatCfg.armorMitigationBase / armorDenom : 1)),
    );

    // Krok 10: Hooki obronne celu onTakeDamage + zastosowanie HP + lifesteal + onAfterHit
    const enemyProviders = collectEnemyHookProviders(targetEnemy, ctx.registries);
    const incomingDraft = createDefaultIncomingDamageDraft();
    const takeDmgEffects = runTakeDamageHooks(
      enemyProviders,
      {
        defender: targetSnap,
        attacker: attackerSnap,
        incomingDamage: afterArmor,
        damageType: damageDraft.damageType,
        attackCategory: activeWeaponDef.attackCategory,
        board,
        rng: ctx.rng,
      },
      incomingDraft,
    );

    const reduced = Math.max(
      incomingDraft.flatReduction > 0 ? 0 : 1,
      Math.round((afterArmor - incomingDraft.flatReduction) * incomingDraft.multiplier),
    );
    const dealt = Math.min(targetEnemy.currentHp, reduced);
    const remainingHp = Math.max(0, targetEnemy.currentHp - dealt);

    ctx.arena = {
      ...ctx.arena,
      enemies: ctx.arena.enemies.map((e) =>
        e.entityId === targetEnemy.entityId ? { ...e, currentHp: remainingHp } : e,
      ),
    };

    ctx.events.push({
      type: 'AttackResolved',
      attackerId: ctx.hero.entityId,
      attackerName: ctx.hero.name,
      targetId: targetEnemy.entityId,
      targetName: targetEnemy.name,
      attackerPos: { x: ctx.arena.heroPos.x, y: ctx.arena.heroPos.y },
      targetPos: { x: targetEnemy.pos.x, y: targetEnemy.pos.y },
      attackCategory: activeWeaponDef.attackCategory,
      damageType: damageDraft.damageType,
      ...(activeWeapon ? { weaponId: activeWeapon.weaponId } : {}),
      hit: true,
      evaded: false,
      blocked: false,
      crit: wasCrit,
      damage: dealt,
      hitChance: visibilityReport.computedHitChance,
      effectiveCover: visibilityReport.effectiveCover,
      remainingHpAfter: remainingHp,
    });
    ctx.events.push({
      type: 'DamageDealt',
      sourceId: activeWeaponDef.id,
      sourceEntityId: ctx.hero.entityId,
      targetId: targetEnemy.entityId,
      targetPos: { x: targetEnemy.pos.x, y: targetEnemy.pos.y },
      amount: dealt,
      damageType: damageDraft.damageType,
      remainingHpAfter: remainingHp,
      fromAttackResolved: true,
    });

    if (calcEffects.length > 0) {
      applyCombatEffects(ctx, ctx.hero.entityId, calcEffects);
    }
    if (damageDraft.lifestealRatio > 0 && dealt > 0 && ctx.hero.currentHp > 0) {
      const healAmt = Math.max(1, Math.floor(dealt * damageDraft.lifestealRatio));
      applyCombatEffects(ctx, ctx.hero.entityId, [
        { type: 'heal_hp', targetEntityId: ctx.hero.entityId, amount: healAmt, sourceId: 'lifesteal' },
      ]);
    }

    const afterHitEffects = runAfterHitHooks(heroProviders, {
      attacker: attackerSnap,
      target: { ...targetSnap, currentHp: remainingHp },
      weapon: activeWeapon ?? undefined,
      weaponDef: activeWeaponDef,
      board: buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries),
      rng: ctx.rng,
      damageDealt: dealt,
      wasCrit,
      wasBlocked: false,
    });
    if (afterHitEffects.length > 0) {
      applyCombatEffects(ctx, ctx.hero.entityId, afterHitEffects);
    }
    if (takeDmgEffects.length > 0) {
      applyCombatEffects(ctx, targetEnemy.entityId, takeDmgEffects);
    }

    if (remainingHp <= 0) {
      resolveEnemyDeath(ctx, targetEnemy.entityId, ctx.hero.entityId, activeWeaponDef);
    } else {
      checkBossPhaseTransitions(ctx, targetEnemy.entityId);
    }
    checkHeroDeath(ctx);
  }

  /**
   * 10-krokowy podstawowy atak wroga przeciwko bohaterowi (wspiera tarczę, blok, Obrona +3..+5 pancerza i kontrę).
   */
  export function resolveEnemyBasicAttack(
    ctx: CombatMutableContext,
    enemy: EnemyInstanceState,
    targetPos: GridPos,
  ): boolean {
    if (!posEquals(ctx.arena.heroPos, targetPos) || ctx.hero.currentHp <= 0) {
      return false;
    }

    const balance = ctx.balance ?? DEFAULT_BALANCE_CONFIG;
    const combatCfg = balance.combat;
    const tileTable = compileTerrainTable(balance.terrain);

    const enemyDef = getEnemyOrBossDefinition(enemy.definitionKind, enemy.definitionId, ctx.registries);
    const enemyStats = calculateEnemyCombatStats(enemy, ctx.registries, balance);
    const enemyProviders = collectEnemyHookProviders(enemy, ctx.registries);
    const board = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
    const attackerSnap = enemyToActorSnapshot(enemy, ctx.registries, balance);
    const heroSnap = board.hero;

    const attackDraft = createDefaultAttackDraft({
      ignoresHalfCover: enemyDef.ignoresHalfCover ?? false,
      ignoresUnitCover: enemyDef.ignoresUnitCover ?? false,
      bypassCoverCheck: enemyDef.bypassCoverCheck ?? false,
      unavoidable: enemyDef.unavoidable ?? false,
      unblockable: enemyDef.unblockable ?? false,
      ignoreArmorRatio: enemyDef.armorPenetrationRatio ?? 0,
      bonusCritChance: enemyDef.critChanceBonus ?? 0,
      bonusCritMultiplier: enemyDef.critMultiplierBonus ?? 0,
    });
    const beforeEffects = runBeforeAttackHooks(
      enemyProviders,
      {
        attacker: attackerSnap,
        target: heroSnap,
        board,
        rng: ctx.rng,
      },
      attackDraft,
    );
    if (attackDraft.cancelReason) {
      return false;
    }

    const coverView = buildArenaCoverView(
      ctx.arena,
      ctx.registries,
      new Set([posKey(enemy.pos), posKey(ctx.arena.heroPos)]),
    );
    const visibility = evaluateVisibilityAndCover(
      coverView,
      enemy.pos,
      ctx.arena.heroPos,
      {
        minRange: 1,
        maxRange: enemyDef.attackRange,
        requiresLineOfSight: enemyDef.requiresLos,
        baseAccuracy: enemyDef.baseAccuracy ?? combatCfg.coverLos.defaultEnemyAccuracy,
        bonusAccuracy: attackDraft.bonusAccuracy,
        defenderEvasion: heroSnap.derived.evasionChance,
        optimalRange: enemyDef.optimalRange,
        rangeFalloffPerTile:
          enemyDef.rangeFalloffPerTile ?? combatCfg.coverLos.weaponFallbackRangeFalloff,
        ignoresHalfCover: attackDraft.ignoresHalfCover,
        ignoresUnitCover: attackDraft.ignoresUnitCover,
        coverPenaltyMultiplier: attackDraft.coverPenaltyMultiplier,
        bypassCoverCheck: attackDraft.bypassCoverCheck,
        unavoidable: attackDraft.unavoidable,
      },
      combatCfg,
    );
    if (!visibility.canShoot) {
      return false;
    }

    // Obrót napastnika w stronę bohatera
    const atkFacing = directionBetween(enemy.pos, ctx.arena.heroPos);
    ctx.arena = {
      ...ctx.arena,
      enemies: ctx.arena.enemies.map((e) =>
        e.entityId === enemy.entityId ? { ...e, facing: atkFacing } : e,
      ),
    };

    if (beforeEffects.length > 0) {
      applyCombatEffects(ctx, enemy.entityId, beforeEffects);
    }

    const missRoll = attackDraft.unavoidable ? 0 : ctx.rng.next();
    const didHit = attackDraft.unavoidable || missRoll < visibility.computedHitChance;
    if (!didHit) {
      const miss = classifyMissFromCoverReport(visibility, missRoll);
      ctx.events.push({
        type: 'AttackResolved',
        attackerId: enemy.entityId,
        attackerName: enemy.name,
        targetId: ctx.hero.entityId,
        targetName: ctx.hero.name,
        attackerPos: { x: enemy.pos.x, y: enemy.pos.y },
        targetPos: { x: ctx.arena.heroPos.x, y: ctx.arena.heroPos.y },
        attackCategory: enemyDef.attackCategory,
        damageType: enemyDef.damageType,
        hit: false,
        evaded: miss.missReason === 'evaded',
        blocked: false,
        crit: false,
        damage: 0,
        hitChance: visibility.computedHitChance,
        effectiveCover: visibility.effectiveCover,
        missReason: miss.missReason,
        ...(miss.coverObstacleTile ? { coverObstacleTile: miss.coverObstacleTile } : {}),
        ...(miss.coverObstaclePoint ? { coverObstaclePoint: miss.coverObstaclePoint } : {}),
        missSide: miss.missSide,
        remainingHpAfter: ctx.hero.currentHp,
      });
      return true;
    }

    const dmgRange = getScaledEnemyDamageRange(enemyDef, enemy, enemyStats.damageMultiplier, balance);
    const baseDamage = ctx.rng.nextInt(dmgRange.min, dmgRange.max);

    const damageDraft = createDefaultDamageDraft(enemyDef.damageType, {
      armorPenetrationFlat: attackDraft.ignoreArmorFlat,
      armorPenetrationRatio: attackDraft.ignoreArmorRatio,
    });
    const calcEffects = runCalculateDamageHooks(
      enemyProviders,
      {
        attacker: attackerSnap,
        target: heroSnap,
        board,
        rng: ctx.rng,
        baseDamage,
      },
      damageDraft,
    );

    const enemyCritChance = Math.max(
      0,
      Math.min(combatCfg.enemyCritChanceCap, enemyStats.derived.critChance + attackDraft.bonusCritChance),
    );
    const wasCrit = ctx.rng.chance(enemyCritChance);
    const enemyCritMult = wasCrit
      ? enemyStats.derived.critMultiplier + attackDraft.bonusCritMultiplier
      : 1.0;
    const rawAfterCrit = Math.max(
      1,
      Math.round((baseDamage + damageDraft.flatBonus) * damageDraft.multiplier * enemyCritMult),
    );

    // Krok 8: Blok tarczą bohatera
    const shieldActive = isShieldActive(ctx.hero, ctx.registries);
    const heroProviders = collectHeroHookProviders(ctx.hero, ctx.registries, { includeShield: shieldActive });
    const canBlockCategory =
      enemyDef.attackCategory !== 'magic' || hasHeroFlag(heroProviders, 'canBlockMagic');
    const defendBonuses = ctx.arena.heroDefending
      ? getRaiseShieldBonus(ctx.hero, ctx.registries, heroSnap.derived.armorRating, undefined, balance.hero)
      : null;

    let wasBlocked = false;
    let blockReduction = 0;
    if (shieldActive && canBlockCategory && !attackDraft.unblockable) {
      const blockChance = Math.min(
        combatCfg.raiseShieldBlockChanceCap,
        heroSnap.derived.blockChance + (defendBonuses?.bonusBlockChance ?? 0),
      );
      if (ctx.rng.chance(blockChance)) {
        wasBlocked = true;
        blockReduction = heroSnap.derived.blockDamageReduction;
      }
    }

    // Krok 9: Pancerz + Bonus obrony + Teren
    const heroTile = getTile(ctx.arena.grid, ctx.arena.heroPos.x, ctx.arena.heroPos.y);
    const tileDefense = heroTile ? getTileProperties(heroTile, tileTable).defenseBonus : 0;
    const defendArmorBonus = defendBonuses?.bonusArmor ?? 0;
    const effArmor =
      damageDraft.damageType === 'true'
        ? 0
        : Math.max(
          0,
          (heroSnap.derived.armorRating + defendArmorBonus + tileDefense - damageDraft.armorPenetrationFlat) *
          (1 - Math.max(0, Math.min(1, damageDraft.armorPenetrationRatio))),
        );
    const enemyArmorDenom =
      combatCfg.armorMitigationBase + effArmor * combatCfg.armorMitigationFactor;
    const afterArmor = Math.max(
      1,
      Math.round(rawAfterCrit * (enemyArmorDenom > 0 ? combatCfg.armorMitigationBase / enemyArmorDenom : 1)),
    );

    // Krok 10: Hooki obronne bohatera onTakeDamage
    const incomingDraft = createDefaultIncomingDamageDraft({
      wasBlocked,
      blockDamageReduction: blockReduction,
    });
    const takeEffects = runTakeDamageHooks(
      heroProviders,
      {
        defender: heroSnap,
        attacker: attackerSnap,
        incomingDamage: afterArmor,
        damageType: damageDraft.damageType,
        attackCategory: enemyDef.attackCategory,
        board,
        rng: ctx.rng,
      },
      incomingDraft,
    );

    const afterBlock = afterArmor * (1 - (incomingDraft.wasBlocked ? incomingDraft.blockDamageReduction : 0));
    let finalDmg = Math.max(
      incomingDraft.wasBlocked || incomingDraft.flatReduction > 0 ? 0 : 1,
      Math.round((afterBlock - incomingDraft.flatReduction) * incomingDraft.multiplier),
    );
    if (incomingDraft.damageAbsorbedByMana > 0 && ctx.hero.currentMana > 0 && finalDmg > 0) {
      const absorbed = Math.min(ctx.hero.currentMana, incomingDraft.damageAbsorbedByMana, finalDmg);
      finalDmg -= absorbed;
      ctx.hero = { ...ctx.hero, currentMana: ctx.hero.currentMana - absorbed };
    }

    const dealt = Math.min(ctx.hero.currentHp, Math.max(0, finalDmg));
    const remainingHeroHp = Math.max(0, ctx.hero.currentHp - dealt);
    ctx.hero = { ...ctx.hero, currentHp: remainingHeroHp };

    ctx.events.push({
      type: 'AttackResolved',
      attackerId: enemy.entityId,
      attackerName: enemy.name,
      targetId: ctx.hero.entityId,
      targetName: ctx.hero.name,
      attackerPos: { x: enemy.pos.x, y: enemy.pos.y },
      targetPos: { x: ctx.arena.heroPos.x, y: ctx.arena.heroPos.y },
      attackCategory: enemyDef.attackCategory,
      damageType: damageDraft.damageType,
      hit: true,
      evaded: false,
      blocked: incomingDraft.wasBlocked,
      crit: wasCrit,
      damage: dealt,
      hitChance: visibility.computedHitChance,
      effectiveCover: visibility.effectiveCover,
      remainingHpAfter: remainingHeroHp,
    });
    ctx.events.push({
      type: 'DamageDealt',
      sourceId: enemyDef.id,
      sourceEntityId: enemy.entityId,
      targetId: ctx.hero.entityId,
      targetPos: { x: ctx.arena.heroPos.x, y: ctx.arena.heroPos.y },
      amount: dealt,
      damageType: damageDraft.damageType,
      remainingHpAfter: remainingHeroHp,
      fromAttackResolved: true,
    });

    if (calcEffects.length > 0) {
      applyCombatEffects(ctx, enemy.entityId, calcEffects);
    }
    if (damageDraft.lifestealRatio > 0 && dealt > 0) {
      const healAmt = Math.max(1, Math.floor(dealt * damageDraft.lifestealRatio));
      applyCombatEffects(ctx, enemy.entityId, [
        { type: 'heal_hp', targetEntityId: enemy.entityId, amount: healAmt, sourceId: 'lifesteal' },
      ]);
    }

    const afterHitEffects = runAfterHitHooks(enemyProviders, {
      attacker: attackerSnap,
      target: { ...heroSnap, currentHp: ctx.hero.currentHp },
      board: buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries),
      rng: ctx.rng,
      damageDealt: dealt,
      wasCrit,
      wasBlocked: incomingDraft.wasBlocked,
    });
    if (afterHitEffects.length > 0) {
      applyCombatEffects(ctx, enemy.entityId, afterHitEffects);
    }
    if (takeEffects.length > 0) {
      applyCombatEffects(ctx, ctx.hero.entityId, takeEffects);
    }

    checkHeroDeath(ctx);
    return true;
  }

  export function resolveHeroAbility(
    ctx: CombatMutableContext,
    abilityId: AbilityId,
    targetPos: GridPos,
  ): void {
    if (ctx.arena.activePhase !== 'player_turn') {
      throw new InvalidActionError('INVALID_PHASE', 'Umiejętności bojowe można rzucać w turze gracza.');
    }
    assertHeroCanAct(ctx);

    const ability = ctx.registries.abilities.get(abilityId);
    const board = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);

    const grantedIds: AbilityId[] = [];
    for (let i = 0; i < ctx.hero.loadout.weapons.length; i += 1) {
      const w = ctx.hero.loadout.weapons[i];
      if (!w) continue;
      const wDef = ctx.registries.weapons.tryGet(w.weaponId);
      if (wDef?.grantedAbilityId && (i === ctx.hero.loadout.activeWeaponSlot || wDef.passiveScope === 'equipped_any_slot')) {
        grantedIds.push(wDef.grantedAbilityId);
      }
    }
    const knownIds = [...new Set([...ctx.hero.abilityIds, ...grantedIds])];

    const runResult = runAbility(
      {
        caster: board.hero,
        targetPos,
        board,
        remainingAp: ctx.arena.heroRemainingAp,
        registries: ctx.registries,
      },
      ability,
      knownIds,
      ctx.hero.abilityCooldowns,
      ctx.rng,
      ctx.balance ?? DEFAULT_BALANCE_CONFIG,
    );

    if (!runResult.ok) {
      throw new InvalidActionError('ABILITY_REJECTED', runResult.reason);
    }

    const nextCooldowns =
      runResult.cooldownSet > 0
        ? { ...ctx.hero.abilityCooldowns, [abilityId]: runResult.cooldownSet }
        : ctx.hero.abilityCooldowns;

    ctx.hero = {
      ...ctx.hero,
      currentMana: Math.max(0, ctx.hero.currentMana - runResult.manaSpent),
      abilityCooldowns: nextCooldowns,
    };
    ctx.arena = {
      ...ctx.arena,
      heroRemainingAp: Math.max(0, ctx.arena.heroRemainingAp - runResult.apSpent),
      heroFacing: posEquals(ctx.arena.heroPos, targetPos)
        ? ctx.arena.heroFacing
        : directionBetween(ctx.arena.heroPos, targetPos),
    };

    const nameById = new Map<string, string>([
      [ctx.hero.entityId, ctx.hero.name],
      ...ctx.arena.enemies.map((e) => [e.entityId, e.name] as const),
    ]);
    const vfx = inferAbilityVfx(ability);
    const outcomes = runResult.targetOutcomes.map((o) => ({
      ...o,
      targetName: o.targetName ?? nameById.get(o.targetId),
    }));

    ctx.events.push({
      type: 'AbilityCast',
      casterId: ctx.hero.entityId,
      casterName: ctx.hero.name,
      casterPos: { x: ctx.arena.heroPos.x, y: ctx.arena.heroPos.y },
      abilityId,
      abilityName: ability.name,
      targetPos,
      affectedTiles: runResult.affectedTiles,
      vfxKind: vfx.kind,
      vfxColor: vfx.color,
      ...(vfx.secondaryColor !== undefined ? { vfxSecondaryColor: vfx.secondaryColor } : {}),
      targetOutcomes: outcomes,
    });

    for (const outcome of outcomes) {
      if (!outcome.hit && outcome.missReason) {
        ctx.events.push({
          type: 'AbilityMissed',
          casterId: ctx.hero.entityId,
          casterName: ctx.hero.name,
          abilityId,
          abilityName: ability.name,
          targetId: outcome.targetId,
          targetName: outcome.targetName ?? outcome.targetId,
          targetPos: outcome.targetPos,
          hitChance: outcome.hitChance,
          effectiveCover: outcome.effectiveCover,
          missReason: outcome.missReason,
          ...(outcome.coverObstacleTile ? { coverObstacleTile: outcome.coverObstacleTile } : {}),
          ...(outcome.coverObstaclePoint ? { coverObstaclePoint: outcome.coverObstaclePoint } : {}),
          missSide: outcome.missSide ?? 1,
        });
      }
    }

    if (runResult.effects.length > 0) {
      applyCombatEffects(ctx, ctx.hero.entityId, runResult.effects);
    }
    appendTelemetry(
      ctx,
      'ability_cast',
      ability.id,
      runResult.domainAffinity ?? {},
      runResult.telemetryScore,
    );

    checkHeroDeath(ctx);
    checkArenaCleared(ctx);
  }

  export function resolveHeroInteract(
    ctx: CombatMutableContext,
    interactableInstanceId: string,
  ): void {
    if (ctx.arena.activePhase !== 'player_turn' && ctx.arena.activePhase !== 'arena_cleared') {
      throw new InvalidActionError('INVALID_PHASE', 'Interakcja możliwa tylko w turze gracza lub po oczyszczeniu areny.');
    }
    assertHeroCanAct(ctx);

    const interIdx = ctx.arena.interactables.findIndex((i) => i.instanceId === interactableInstanceId);
    if (interIdx === -1) {
      throw new InvalidActionError('INTERACTABLE_NOT_FOUND', 'Nie znaleziono wskazanego obiektu na arenie.');
    }
    const inter = ctx.arena.interactables[interIdx];
    if (!inter) {
      throw new InvalidActionError('INTERACTABLE_NOT_FOUND', 'Nie znaleziono wskazanego obiektu na arenie.');
    }

    const interDef = ctx.registries.interactables.get(inter.interactableId);
    const isCleared = ctx.arena.activePhase === 'arena_cleared';

    if (inter.usesRemaining <= 0) {
      throw new InvalidActionError('INTERACTABLE_DEPLETED', 'Ten obiekt został już całkowicie wykorzystany.');
    }

    const dist = manhattanDistance(ctx.arena.heroPos, inter.pos);
    if (dist > interDef.interactionRange) {
      throw new InvalidActionError('OUT_OF_RANGE', 'Bohater stoi zbyt daleko, aby wejść w interakcję z tym obiektem.');
    }

    const interCtx: InteractableContext = {
      grid: ctx.arena.grid,
      heroPos: ctx.arena.heroPos,
      interactable: inter,
      hero: ctx.hero,
      resources: ctx.resources,
      registries: ctx.registries,
      rng: ctx.rng,
      difficultyLevel: ctx.difficultyLevel,
      isArenaCleared: isCleared,
    };

    const check = interDef.canInteract(interCtx);
    if (!check.allowed) {
      throw new InvalidActionError('INTERACT_REJECTED', check.reason ?? 'Interakcja niedostępna.');
    }

    const effectiveApCost = isCleared ? 0 : check.effectiveApCost;
    if (!isCleared && ctx.arena.heroRemainingAp < effectiveApCost) {
      throw new InvalidActionError('INSUFFICIENT_AP', 'Za mało punktów akcji (AP) na interakcję.');
    }

    const effRes = interDef.executeInteract(interCtx);
    const providers = collectHeroHookProviders(ctx.hero, ctx.registries, {
      includeShield: isShieldActive(ctx.hero, ctx.registries),
    });
    const board = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
    const hookEffects = runInteractHooks(providers, {
      hero: board.hero,
      interactable: effRes.updatedInteractable,
      interactableDef: interDef,
      board,
    });

    ctx.arena = {
      ...ctx.arena,
      heroRemainingAp: Math.max(0, ctx.arena.heroRemainingAp - effectiveApCost),
      heroFacing: posEquals(ctx.arena.heroPos, inter.pos)
        ? ctx.arena.heroFacing
        : directionBetween(ctx.arena.heroPos, inter.pos),
    };

    const batchSummary =
      hookEffects.length > 0
        ? applyCombatEffects(ctx, ctx.hero.entityId, hookEffects)
        : { bonusHarvestQuantity: 0, bonusHarvestDomainPoints: {} };

    // Dodaj zasoby (uwzględniając bonus_harvest_yield z featów takich jak Oko Zielarza)
    const itemsGained = (effRes.itemsGained ?? []).map((item, idx) =>
      idx === 0 && batchSummary.bonusHarvestQuantity > 0
        ? { ...item, quantity: item.quantity + batchSummary.bonusHarvestQuantity }
        : item,
    );
    ctx.resources = addResourcesToBag(ctx.resources, itemsGained, effRes.dreamEssenceGained ?? 0);

    if (effRes.itemsConsumed && effRes.itemsConsumed.length > 0) {
      const nextItems: Record<string, number> = { ...(ctx.resources.items as Record<string, number>) };
      for (const consumed of effRes.itemsConsumed) {
        if (consumed.quantity <= 0) continue;
        const current = nextItems[consumed.itemId] ?? 0;
        const left = Math.max(0, current - consumed.quantity);
        if (left > 0) {
          nextItems[consumed.itemId] = left;
        } else {
          delete nextItems[consumed.itemId];
        }
      }
      ctx.resources = {
        ...ctx.resources,
        items: nextItems,
      };
    }

    if (effRes.spendMana && effRes.spendMana > 0) {
      ctx.hero = {
        ...ctx.hero,
        currentMana: Math.max(0, ctx.hero.currentMana - effRes.spendMana),
      };
    }

    if (effRes.healHp && effRes.healHp > 0) {
      applyCombatEffects(ctx, ctx.hero.entityId, [
        { type: 'heal_hp', targetEntityId: ctx.hero.entityId, amount: effRes.healHp, sourceId: interDef.id },
      ]);
    }
    if (effRes.restoreMana && effRes.restoreMana > 0) {
      applyCombatEffects(ctx, ctx.hero.entityId, [
        { type: 'restore_mana', targetEntityId: ctx.hero.entityId, amount: effRes.restoreMana, sourceId: interDef.id },
      ]);
    }
    if (effRes.statusesAppliedToHero) {
      for (const st of effRes.statusesAppliedToHero) {
        applyCombatEffects(ctx, ctx.hero.entityId, [
          {
            type: 'apply_status',
            targetEntityId: ctx.hero.entityId,
            statusId: st.statusId,
            durationTurns: st.remainingTurns,
            stacks: st.stacks,
            sourceEntityId: st.sourceEntityId ?? ctx.hero.entityId,
          },
        ]);
      }
    }

    // Zaktualizuj listę obiektów lub usuń obiekt po wyczerpaniu (np. ścięte drzewo znika i odsłania LOS!)
    const shouldRemove =
      effRes.removeFromArena === true ||
      (interDef.removeOnDeplete && effRes.updatedInteractable.usesRemaining <= 0);

    const nextInteractables = shouldRemove
      ? ctx.arena.interactables.filter((_, idx) => idx !== interIdx)
      : ctx.arena.interactables.map((item, idx) => (idx === interIdx ? effRes.updatedInteractable : item));

    let nextGrid = ctx.arena.grid;
    if (effRes.tileChanges && effRes.tileChanges.length > 0) {
      nextGrid = cloneGridMap(ctx.arena.grid);
      for (const mut of effRes.tileChanges) {
        const prev = getTile(nextGrid, mut.pos.x, mut.pos.y);
        if (prev !== undefined && prev !== mut.newTile) {
          setTile(nextGrid, mut.pos.x, mut.pos.y, mut.newTile);
          ctx.events.push({
            type: 'TileChanged',
            pos: mut.pos,
            previousTile: prev,
            newTile: mut.newTile,
          });
        }
      }
    }

    ctx.arena = {
      ...ctx.arena,
      grid: nextGrid,
      interactables: nextInteractables,
    };

    ctx.events.push({
      type: 'InteractableHarvested',
      interactableInstanceId,
      pos: inter.pos,
      removed: shouldRemove,
      ...(effRes.floatingText !== undefined ? { floatingText: effRes.floatingText } : {}),
    });
    for (const gained of itemsGained) {
      ctx.events.push({ type: 'LootDropped', itemId: gained.itemId, quantity: gained.quantity });
    }
    if (effRes.dreamEssenceGained && effRes.dreamEssenceGained > 0) {
      ctx.events.push({ type: 'LootDropped', dreamEssence: effRes.dreamEssenceGained });
    }
    if (effRes.logMessage) {
      ctx.events.push({
        type: 'CombatLogAdded',
        turn: ctx.arena.turn,
        text: effRes.logMessage,
        category: 'system',
      });
    }

    const mergedDomainRewards: Partial<Record<DomainId, number>> = {
      ...effRes.domainRewards,
    };
    for (const [domId, pts] of Object.entries(batchSummary.bonusHarvestDomainPoints)) {
      if (pts !== undefined && pts > 0) {
        const k = domId as DomainId;
        mergedDomainRewards[k] = (mergedDomainRewards[k] ?? 0) + pts;
      }
    }

    appendTelemetry(ctx, 'interactable_harvest', interDef.id, mergedDomainRewards, effRes.scoreValue);
  }

  export function resolveHeroDefend(ctx: CombatMutableContext): void {
    if (ctx.arena.activePhase !== 'player_turn') {
      throw new InvalidActionError('INVALID_PHASE', 'Obrona możliwa tylko w turze gracza.');
    }
    assertHeroCanAct(ctx);

    if (ctx.arena.heroRemainingAp < 1) {
      throw new InvalidActionError('INSUFFICIENT_AP', 'Za mało punktów akcji (AP) na akcję Obrony.');
    }

    ctx.arena = {
      ...ctx.arena,
      heroRemainingAp: ctx.arena.heroRemainingAp - 1,
      heroDefending: true,
    };

    const shieldActive = isShieldActive(ctx.hero, ctx.registries);
    if (shieldActive && ctx.hero.loadout.shield) {
      const shieldDef = ctx.registries.shields.tryGet(ctx.hero.loadout.shield.shieldId);
      if (shieldDef?.onRaiseShield) {
        const board = buildCombatBoardView(ctx.arena, ctx.hero, ctx.registries);
        const raiseEffects = shieldDef.onRaiseShield({
          actor: board.hero,
          board,
          rng: ctx.rng,
        });
        if (raiseEffects.length > 0) {
          applyCombatEffects(ctx, ctx.hero.entityId, raiseEffects);
        }
      }
    }

    ctx.events.push({
      type: 'EntityDefended',
      entityId: ctx.hero.entityId,
      pos: { x: ctx.arena.heroPos.x, y: ctx.arena.heroPos.y },
      hasShield: shieldActive,
    });
    ctx.events.push({
      type: 'CombatLogAdded',
      turn: ctx.arena.turn,
      text: 'Bohater przyjmuje postawę obronną (bonus pancerza i bloku tarczą do następnej tury).',
      category: 'combat',
    });
  }
