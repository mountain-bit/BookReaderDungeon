import type { GameBalanceConfig } from '../balance/balanceConfig';
import type {
  GameRegistries,
  InteractableCheckResult,
  InteractableContext,
  InteractableDefinition,
  InteractableEffectResult,
} from '../registry/definitions';
import type {
  DomainId,
  DreamInventoryItem,
  StatusInstance,
} from '../shared/types';
import type { ContentPack, InteractableBlueprint } from './contentPackTypes';
import type { CustomHandlerCatalog } from './customHandlers';
import type { ValidationIssue } from './validationTypes';

function validateCompiledInteractableReferences(
  bp: InteractableBlueprint,
  regs: GameRegistries,
): string[] {
  const errs: string[] = [];

  for (const domId of bp.domainAffinities) {
    if (!regs.domains.has(domId)) {
      errs.push(`Brak domeny ${domId}`);
    }
  }
  for (const domId of Object.keys(bp.domainRewards)) {
    if (!regs.domains.has(domId as DomainId)) {
      errs.push(`Brak domeny nagrody ${domId}`);
    }
  }
  for (const item of bp.guaranteedItems ?? []) {
    if (!regs.items.has(item.itemId)) {
      errs.push(`Brak gwarantowanego przedmiotu ${item.itemId}`);
    }
  }
  for (const drop of bp.bonusItems ?? []) {
    if (!regs.items.has(drop.itemId)) {
      errs.push(`Brak dodatkowego przedmiotu ${drop.itemId}`);
    }
  }
  for (const consumed of bp.itemsConsumed ?? []) {
    if (!regs.items.has(consumed.itemId)) {
      errs.push(`Brak wymaganego przedmiotu ${consumed.itemId}`);
    }
  }
  for (const st of bp.statusesAppliedToHero ?? []) {
    if (!regs.statuses.has(st.statusId)) {
      errs.push(`Brak statusu ${st.statusId}`);
    }
  }

  return errs;
}

function buildDeclarativeCanInteract(
  bp: InteractableBlueprint,
): (ctx: InteractableContext) => InteractableCheckResult {
  return (ctx: InteractableContext): InteractableCheckResult => {
    const effectiveApCost = ctx.isArenaCleared ? 0 : bp.apCost;

    if (ctx.interactable.usesRemaining <= 0) {
      return {
        allowed: false,
        reason: 'Ten obiekt został już całkowicie wykorzystany.',
        effectiveApCost,
      };
    }

    if (bp.requireCombatCleared === true && !ctx.isArenaCleared) {
      return {
        allowed: false,
        reason: 'Interakcja dostępna dopiero po pokonaniu wszystkich przeciwników.',
        effectiveApCost,
      };
    }

    if (bp.requireNotCleared === true && ctx.isArenaCleared) {
      return {
        allowed: false,
        reason: 'Interakcja dostępna wyłącznie podczas trwania walki.',
        effectiveApCost,
      };
    }

    if (bp.spendMana !== undefined && bp.spendMana > 0 && ctx.hero.currentMana < bp.spendMana) {
      return {
        allowed: false,
        reason: `Za mało Many (wymagane ${bp.spendMana}, posiadane ${ctx.hero.currentMana}).`,
        effectiveApCost,
      };
    }

    if (bp.itemsConsumed && bp.itemsConsumed.length > 0) {
      const workingCounts: Record<string, number> = {};
      for (const [id, qty] of Object.entries(ctx.resources.items)) {
        if (qty !== undefined && qty > 0) {
          workingCounts[id] = qty;
        }
      }
      for (const req of bp.itemsConsumed) {
        if (req.quantity <= 0) continue;
        const avail = workingCounts[req.itemId] ?? 0;
        if (avail < req.quantity) {
          const itemName = ctx.registries.items.tryGet(req.itemId)?.name ?? req.itemId;
          return {
            allowed: false,
            reason: `Brak wymaganego przedmiotu "${itemName}" (${avail}/${req.quantity}).`,
            effectiveApCost,
          };
        }
        workingCounts[req.itemId] = avail - req.quantity;
      }
    }

    return {
      allowed: true,
      effectiveApCost,
    };
  };
}

function buildDeclarativeExecuteInteract(
  bp: InteractableBlueprint,
): (ctx: InteractableContext) => InteractableEffectResult {
  return (ctx: InteractableContext): InteractableEffectResult => {
    const nextUses = Math.max(0, ctx.interactable.usesRemaining - 1);
    const removeFromArena = bp.removeOnDeplete && nextUses <= 0;

    const itemsGained: DreamInventoryItem[] = [];
    for (const item of bp.guaranteedItems ?? []) {
      if (item.quantity > 0) {
        itemsGained.push({ itemId: item.itemId, quantity: item.quantity });
      }
    }
    for (const drop of bp.bonusItems ?? []) {
      if (drop.chance <= 0) continue;
      if (drop.chance >= 1 || ctx.rng.chance(drop.chance)) {
        const lo = Math.min(drop.minQty, drop.maxQty);
        const hi = Math.max(drop.minQty, drop.maxQty);
        const qty = lo === hi ? lo : ctx.rng.nextInt(lo, hi);
        if (qty > 0) {
          itemsGained.push({ itemId: drop.itemId, quantity: qty });
        }
      }
    }

    const itemsConsumed: DreamInventoryItem[] = (bp.itemsConsumed ?? [])
      .filter((i) => i.quantity > 0)
      .map((i) => ({ itemId: i.itemId, quantity: i.quantity }));

    const statusesAppliedToHero: StatusInstance[] = (bp.statusesAppliedToHero ?? []).map((st) => ({
      statusId: st.statusId,
      remainingTurns: st.remainingTurns,
      stacks: st.stacks,
      sourceEntityId: st.sourceEntityId ?? ctx.hero.entityId,
    }));

    const tileChanges =
      bp.changeSelfTileTo !== undefined
        ? [{ pos: { x: ctx.interactable.pos.x, y: ctx.interactable.pos.y }, newTile: bp.changeSelfTileTo }]
        : undefined;

    const logParts: string[] = [];
    for (const item of itemsGained) {
      const name = ctx.registries.items.tryGet(item.itemId)?.name ?? item.itemId;
      logParts.push(`+${item.quantity} ${name}`);
    }
    if (bp.healHp && bp.healHp > 0) {
      logParts.push(`+${bp.healHp} PŻ`);
    }
    if (bp.restoreMana && bp.restoreMana > 0) {
      logParts.push(`+${bp.restoreMana} Many`);
    }
    if (bp.dreamEssenceGained && bp.dreamEssenceGained > 0) {
      logParts.push(`+${bp.dreamEssenceGained} Esencji`);
    }
    const logMessage =
      logParts.length > 0 ? `Użyto ${bp.name} (${logParts.join(', ')}).` : `Użyto ${bp.name}.`;

    return {
      updatedInteractable: {
        ...ctx.interactable,
        usesRemaining: nextUses,
      },
      removeFromArena,
      ...(tileChanges !== undefined ? { tileChanges } : {}),
      ...(itemsGained.length > 0 ? { itemsGained } : {}),
      ...(itemsConsumed.length > 0 ? { itemsConsumed } : {}),
      ...(bp.dreamEssenceGained !== undefined ? { dreamEssenceGained: bp.dreamEssenceGained } : {}),
      ...(bp.healHp !== undefined ? { healHp: bp.healHp } : {}),
      ...(bp.restoreMana !== undefined ? { restoreMana: bp.restoreMana } : {}),
      ...(bp.spendMana !== undefined ? { spendMana: bp.spendMana } : {}),
      ...(statusesAppliedToHero.length > 0 ? { statusesAppliedToHero } : {}),
      domainRewards: { ...bp.domainRewards },
      scoreValue: bp.scoreValue,
      logMessage,
      ...(bp.floatingText !== undefined
        ? { floatingText: { text: bp.floatingText.text, color: bp.floatingText.color } }
        : {}),
    };
  };
}

/**
 * Kompiluje deklaratywny blueprint obiektu interaktywnego (`InteractableBlueprint`)
 * do definicji runtime `InteractableDefinition` (z opcjonalnym escape-hatchem w `handlers.interactables`).
 */
export function compileInteractableBlueprint(
  bp: InteractableBlueprint,
  _pack: ContentPack,
  _balance: GameBalanceConfig,
  handlers: CustomHandlerCatalog,
  issues: ValidationIssue[],
): InteractableDefinition {
  if (bp.name.trim().length === 0) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_NAME',
      message: `[interactables:${bp.id}] Nazwa obiektu interaktywnego nie może być pusta.`,
      registryKey: 'interactables',
      sourceId: bp.id,
      path: 'name',
    });
  }

  if (bp.maxUses < 1) {
    issues.push({
      severity: 'error',
      code: 'INVALID_INTERACTABLE_USES',
      message: `[interactables:${bp.id}] maxUses musi wynosić co najmniej 1 (otrzymano ${bp.maxUses}).`,
      registryKey: 'interactables',
      sourceId: bp.id,
      path: 'maxUses',
    });
  }

  if (bp.interactionRange < 0) {
    issues.push({
      severity: 'error',
      code: 'INVALID_INTERACTION_RANGE',
      message: `[interactables:${bp.id}] interactionRange nie może być ujemny (${bp.interactionRange}).`,
      registryKey: 'interactables',
      sourceId: bp.id,
      path: 'interactionRange',
    });
  }

  if (bp.requireCombatCleared && bp.requireNotCleared) {
    issues.push({
      severity: 'error',
      code: 'CONFLICTING_COMBAT_STATE_REQUIREMENT',
      message: `[interactables:${bp.id}] requireCombatCleared i requireNotCleared nie mogą być jednocześnie true.`,
      registryKey: 'interactables',
      sourceId: bp.id,
    });
  }

  if (bp.spendMana !== undefined && bp.spendMana < 0) {
    issues.push({
      severity: 'error',
      code: 'INVALID_SPEND_MANA',
      message: `[interactables:${bp.id}] spendMana nie może być ujemne (${bp.spendMana}).`,
      registryKey: 'interactables',
      sourceId: bp.id,
      path: 'spendMana',
    });
  }

  let customHandler: Pick<InteractableDefinition, 'canInteract' | 'executeInteract'> | undefined;
  if (bp.customHandlerId && bp.customHandlerId.trim().length > 0) {
    customHandler = handlers.interactables?.[bp.customHandlerId];
    if (!customHandler) {
      issues.push({
        severity: 'error',
        code: 'MISSING_CUSTOM_HANDLER',
        message: `[interactables:${bp.id}] Nie znaleziono customHandlerId "${bp.customHandlerId}" w handlers.interactables.`,
        registryKey: 'interactables',
        sourceId: bp.id,
        path: 'customHandlerId',
      });
    }
  }

  const defaultCanInteract = buildDeclarativeCanInteract(bp);
  const defaultExecuteInteract = buildDeclarativeExecuteInteract(bp);

  return {
    id: bp.id,
    name: bp.name,
    description: bp.description,
    textureKey: bp.textureKey,
    ...(bp.depletedTextureKey !== undefined ? { depletedTextureKey: bp.depletedTextureKey } : {}),
    ...(bp.depletedVisual !== undefined
      ? { depletedVisual: structuredClone(bp.depletedVisual) }
      : {}),
    ...(bp.keepCoverWhenDepleted !== undefined
      ? { keepCoverWhenDepleted: bp.keepCoverWhenDepleted }
      : {}),
    apCost: bp.apCost,
    maxUses: bp.maxUses,
    blocksMovement: bp.blocksMovement,
    coverLevel: bp.coverLevel,
    removeOnDeplete: bp.removeOnDeplete,
    interactionRange: bp.interactionRange,
    spawnWeight: bp.spawnWeight,
    domainAffinities: [...bp.domainAffinities],
    domainRewards: { ...bp.domainRewards },
    scoreValue: bp.scoreValue,
    ...(bp.visual !== undefined ? { visual: structuredClone(bp.visual) } : {}),
    ...(bp.tags !== undefined ? { tags: [...bp.tags] } : {}),
    canInteract(ctx: InteractableContext): InteractableCheckResult {
      if (customHandler?.canInteract) {
        return customHandler.canInteract(ctx);
      }
      return defaultCanInteract(ctx);
    },
    executeInteract(ctx: InteractableContext): InteractableEffectResult {
      if (customHandler?.executeInteract) {
        return customHandler.executeInteract(ctx);
      }
      return defaultExecuteInteract(ctx);
    },
    validateReferences(regs: GameRegistries): string[] {
      return validateCompiledInteractableReferences(bp, regs);
    },
  };
}
