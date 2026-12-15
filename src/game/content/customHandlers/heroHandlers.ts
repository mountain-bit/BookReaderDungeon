import type { CustomHandlerCatalog } from '../../core/blueprints/customHandlers';

/**
 * Niestandardowe handlery TypeScript (escape hatch) dla zachowań klas, ekwipunku i zdolności,
 * których warunki lub efekty (np. `teleport_entity`, `rawDerived.maxMana`, porównanie `entityId`)
 * wykraczają poza czysty DSL JSON.
 */
export const HERO_CUSTOM_HANDLERS: Pick<CustomHandlerCatalog, 'hooks' | 'feats' | 'abilities'> = {
  hooks: {
    'class:dream_arcanist': {
      modifyDerivedStats(ctx, _base, add) {
        const maxManaApprox =
          ctx.rawDerived?.maxMana ??
          10 + (ctx.hero.level - 1) * 2 + ctx.hero.baseStats.intelligence * 3;
        if (ctx.hero.currentMana >= maxManaApprox * 0.5) {
          add({
            sourceId: 'class:dream_arcanist',
            target: 'spellPower',
            op: 'percent',
            value: 0.1,
          });
        }
      },
    },
    'armor:briar_mail': {
      onTakeDamage(ctx) {
        if (ctx.attackCategory === 'melee' && ctx.attacker.entityId !== ctx.defender.entityId) {
          return [
            {
              type: 'deal_damage',
              targetEntityId: ctx.attacker.entityId,
              amount: 4,
              damageType: 'nature',
              sourceId: 'armor:briar_mail',
            },
            {
              type: 'apply_status',
              targetEntityId: ctx.attacker.entityId,
              statusId: 'status:poisoned',
              durationTurns: 2,
              stacks: 1,
              sourceEntityId: ctx.defender.entityId,
            },
          ];
        }
        return [];
      },
    },
    'shield:iron_kite_shield': {
      onTakeDamage(ctx, draft) {
        if (
          draft.wasBlocked &&
          ctx.attackCategory === 'melee' &&
          ctx.attacker.entityId !== ctx.defender.entityId
        ) {
          return [
            {
              type: 'deal_damage',
              targetEntityId: ctx.attacker.entityId,
              amount: Math.max(3, ctx.defender.derived.armorRating),
              damageType: 'physical',
              sourceId: 'shield:iron_kite_shield',
            },
          ];
        }
        return [];
      },
    },
  },
  feats: {},
  abilities: {
    'ability:shadow_step': {
      execute(ctx) {
        return {
          effects: [
            {
              type: 'teleport_entity',
              targetEntityId: ctx.caster.entityId,
              targetPos: ctx.targetPos,
            },
            {
              type: 'apply_status',
              targetEntityId: ctx.caster.entityId,
              statusId: 'status:haste',
              durationTurns: 1,
              sourceEntityId: ctx.caster.entityId,
            },
          ],
          domainAffinity: { 'domain:forestry': 4, 'domain:warfare': 3 },
          telemetryScore: 8,
        };
      },
    },
  },
};
