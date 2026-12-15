import { evaluateDefaultShelfPlacement } from '../../core/blueprints/bookshopCompiler';
import type { CustomHandlerCatalog } from '../../core/blueprints/customHandlers';
import {
  canExecuteStandardVendorOffer,
  computeBuyItemEssencePrice,
  computeSellItemEssenceGain,
  executeStandardVendorOffer,
  findFirstSellableItem,
} from '../../core/dream/vendorSystem';
import { canHeroTakeFeat } from '../../core/hero/statCalculator';
import { isSpecialDomainBook, type VendorOffer } from '../../core/shared/types';

/**
 * Ręczne handlery TypeScript (escape hatch) dla dynamicznego generowania asortymentu handlarzy NPC
 * oraz nietypowych reguł półek/dekoracji księgarni wykraczających poza deklaratywny JSON.
 */
export const BOOKSHOP_VENDOR_CUSTOM_HANDLERS: Pick<
  CustomHandlerCatalog,
  'vendors' | 'shelves' | 'decorations' | 'upgrades' | 'customers' | 'shopEvents'
> = {
  vendors: {
    'vendor:blacksmith': {
      generateOffers(ctx) {
        const offers: VendorOffer[] = [];
        const craftWeaponPool = ctx.registries.weapons
          .getAll()
          .filter((w) => w.attackCategory !== 'magic');
        const craftedWeapon =
          craftWeaponPool.length > 0
            ? ctx.rng.pick(craftWeaponPool)
            : ctx.registries.weapons.getAll()[0];

        offers.push({
          offerId: 'blacksmith_upgrade_weapon',
          vendorId: 'vendor:blacksmith',
          title: 'Wzmocnij broń (+1)',
          description: 'Hartuje wybraną broń w ekwipunku (+1 do poziomu ulepszenia).',
          effectKind: 'upgrade_weapon',
          price: {
            dreamEssence: 10,
            anyCategoryItems: [{ category: 'ore', quantity: 1 }],
          },
          purchased: false,
          domainAffinity: { 'domain:metallurgy': 8 },
          scoreValue: 16,
          payload: { enhancementDelta: 1 },
        });

        if (ctx.hero.loadout.armor) {
          offers.push({
            offerId: 'blacksmith_upgrade_armor',
            vendorId: 'vendor:blacksmith',
            title: 'Ulepsz zbroję (+1)',
            description: 'Wzmacnia płyty noszonej zbroi o +1 poziom.',
            effectKind: 'upgrade_armor',
            price: {
              dreamEssence: 10,
              anyCategoryItems: [{ category: 'ore', quantity: 1 }],
            },
            purchased: false,
            domainAffinity: { 'domain:metallurgy': 8 },
            scoreValue: 16,
            payload: { enhancementDelta: 1 },
          });
        } else {
          const armorDef =
            ctx.registries.armors.tryGet('armor:briar_mail') ??
            ctx.registries.armors.getAll()[0];
          if (armorDef) {
            offers.push({
              offerId: 'blacksmith_craft_armor',
              vendorId: 'vendor:blacksmith',
              title: `Wykuj: ${armorDef.name}`,
              description: 'Wykuwa nową zbroję i natychmiast zakłada ją na bohatera.',
              effectKind: 'craft_armor',
              price: {
                dreamEssence: 14,
                anyCategoryItems: [{ category: 'ore', quantity: 1 }],
              },
              purchased: false,
              domainAffinity: { 'domain:metallurgy': 10 },
              scoreValue: 20,
              payload: { armorId: armorDef.id },
            });
          }
        }

        if (craftedWeapon) {
          offers.push({
            offerId: 'blacksmith_craft_weapon',
            vendorId: 'vendor:blacksmith',
            title: `Wykuj broń: ${craftedWeapon.name}`,
            description: 'Tworzy nowy oręż i umieszcza go w wolnym lub wybranym slocie z 3.',
            effectKind: 'craft_weapon',
            price: {
              dreamEssence: 14,
              anyCategoryItems: [{ category: 'ore', quantity: 1 }],
            },
            purchased: false,
            domainAffinity: { 'domain:metallurgy': 9, 'domain:warfare': 5 },
            scoreValue: 20,
            payload: { weaponId: craftedWeapon.id },
          });
        }

        if (ctx.hero.loadout.shield) {
          offers.push({
            offerId: 'blacksmith_upgrade_shield',
            vendorId: 'vendor:blacksmith',
            title: 'Wzmocnij tarczę (+1)',
            description: 'Poprawia pancerz i szansę bloku noszonej tarczy.',
            effectKind: 'upgrade_shield',
            price: {
              dreamEssence: 9,
              anyCategoryItems: [{ category: 'wood', quantity: 1 }],
            },
            purchased: false,
            domainAffinity: { 'domain:metallurgy': 7 },
            scoreValue: 15,
            payload: { enhancementDelta: 1 },
          });
        } else {
          const shieldDef =
            ctx.registries.shields.tryGet('shield:iron_kite_shield') ??
            ctx.registries.shields.getAll()[0];
          if (shieldDef) {
            offers.push({
              offerId: 'blacksmith_craft_shield',
              vendorId: 'vendor:blacksmith',
              title: `Wykuj tarczę: ${shieldDef.name}`,
              description: 'Przygotowuje solidną tarczę gotową do bloku.',
              effectKind: 'craft_shield',
              price: {
                dreamEssence: 12,
                anyCategoryItems: [{ category: 'ore', quantity: 1 }],
              },
              purchased: false,
              domainAffinity: { 'domain:metallurgy': 8 },
              scoreValue: 18,
              payload: { shieldId: shieldDef.id },
            });
          }
        }

        return offers;
      },
      canExecuteOffer: canExecuteStandardVendorOffer,
      executeOffer: (ctx, offer, targetWeaponSlot) =>
        executeStandardVendorOffer('Kowal', ctx, offer, targetWeaponSlot),
    },
    'vendor:mage': {
      generateOffers(ctx) {
        const offers: VendorOffer[] = [];
        const domainName = ctx.registries.domains.get(ctx.themeDomainId).name;

        offers.push({
          offerId: 'mage_enchant_weapon',
          vendorId: 'vendor:mage',
          title: `Zaklnij broń (${domainName})`,
          description: `Wypala runy domeny ${domainName} i podnosi poziom ulepszenia broni o +1.`,
          effectKind: 'enchant_weapon_domain',
          price: {
            dreamEssence: 11,
            anyCategoryItems: [{ category: 'essence', quantity: 1 }],
          },
          purchased: false,
          domainAffinity: { 'domain:arcana': 9, [ctx.themeDomainId]: 5 },
          scoreValue: 18,
          payload: {
            enchantDomainId: ctx.themeDomainId,
            enhancementDelta: 1,
          },
        });

        const unlearnedAbilities = ctx.registries.abilities
          .getAll()
          .filter((a) => !ctx.hero.abilityIds.includes(a.id));
        const pickedAbility =
          unlearnedAbilities.length > 0
            ? ctx.rng.pick(unlearnedAbilities)
            : ctx.registries.abilities.getAll()[0];
        if (pickedAbility) {
          offers.push({
            offerId: 'mage_learn_ability',
            vendorId: 'vendor:mage',
            title: `Naucz zaklęcia: ${pickedAbility.name}`,
            description: pickedAbility.description,
            effectKind: 'learn_ability',
            price: { dreamEssence: 14 },
            purchased: false,
            domainAffinity: { 'domain:arcana': 10 },
            scoreValue: 20,
            payload: { abilityId: pickedAbility.id },
          });
        }

        const eligibleFeats = ctx.registries.feats
          .getAll()
          .filter((f) => canHeroTakeFeat(ctx.hero, f, ctx.registries));
        const pickedFeat =
          eligibleFeats.length > 0
            ? ctx.rng.pick(eligibleFeats)
            : ctx.registries.feats.getAll().find((f) => !ctx.hero.featIds.includes(f.id));
        if (pickedFeat) {
          offers.push({
            offerId: 'mage_learn_feat',
            vendorId: 'vendor:mage',
            title: `Przebudź talent: ${pickedFeat.name}`,
            description: pickedFeat.description,
            effectKind: 'learn_feat',
            price: { dreamEssence: 16 },
            purchased: false,
            domainAffinity: { 'domain:arcana': 10, 'domain:warfare': 4 },
            scoreValue: 22,
            payload: { featId: pickedFeat.id },
          });
        }

        const arcaneWeapon =
          ctx.registries.weapons.tryGet('weapon:spellblade') ??
          ctx.registries.weapons.tryGet('weapon:runic_staff') ??
          ctx.registries.weapons.getAll()[0];
        if (arcaneWeapon) {
          offers.push({
            offerId: 'mage_craft_arcane_weapon',
            vendorId: 'vendor:mage',
            title: `Uformuj oręż: ${arcaneWeapon.name}`,
            description: 'Tworzy broń nasyconą arkanami i umieszcza ją w wybranym slocie.',
            effectKind: 'craft_weapon',
            price: {
              dreamEssence: 15,
              anyCategoryItems: [{ category: 'essence', quantity: 1 }],
            },
            purchased: false,
            domainAffinity: { 'domain:arcana': 11 },
            scoreValue: 22,
            payload: { weaponId: arcaneWeapon.id, enchantDomainId: ctx.themeDomainId },
          });
        }

        return offers;
      },
      canExecuteOffer: canExecuteStandardVendorOffer,
      executeOffer: (ctx, offer, targetWeaponSlot) =>
        executeStandardVendorOffer('Mag', ctx, offer, targetWeaponSlot),
    },
    'vendor:shopkeeper': {
      generateOffers(ctx) {
        const offers: VendorOffer[] = [
          {
            offerId: 'shopkeeper_restore_vitals',
            vendorId: 'vendor:shopkeeper',
            title: 'Eliksir Odnowy (50% PŻ / 60% Many)',
            description:
              'Leczy połowę maksymalnego zdrowia i uzupełnia większość Many przed walką z Bossem.',
            effectKind: 'restore_vitals',
            price: { dreamEssence: 8 },
            purchased: false,
            domainAffinity: { 'domain:alchemy': 6, 'domain:biology': 4 },
            scoreValue: 12,
            payload: {},
          },
        ];

        const allItems = ctx.registries.items.getAll();
        const rarePool = allItems.filter((i) => i.rarity === 'uncommon' || i.rarity === 'rare');
        const offerPool = rarePool.length >= 2 ? rarePool : allItems;
        if (offerPool.length > 0) {
          const item1 = ctx.rng.pick(offerPool);
          offers.push({
            offerId: 'shopkeeper_buy_item_1',
            vendorId: 'vendor:shopkeeper',
            title: `Kup: ${item1.name}`,
            description: item1.description,
            effectKind: 'buy_item',
            price: {
              dreamEssence: computeBuyItemEssencePrice(item1.tradeValue, ctx.difficultyLevel),
            },
            purchased: false,
            domainAffinity: { ...item1.domainAffinity, 'domain:alchemy': 3 },
            scoreValue: item1.dreamScoreValue,
            payload: { itemId: item1.id, itemQuantity: 1 },
          });
        }

        const relicItem =
          ctx.registries.items.tryGet('item:ancient_page') ??
          ctx.registries.items.tryGet('item:alchemical_catalyst') ??
          offerPool[0];
        if (relicItem) {
          offers.push({
            offerId: 'shopkeeper_buy_item_2',
            vendorId: 'vendor:shopkeeper',
            title: `Kup: ${relicItem.name}`,
            description: relicItem.description,
            effectKind: 'buy_item',
            price: { dreamEssence: Math.max(10, relicItem.tradeValue) },
            purchased: false,
            domainAffinity: { ...relicItem.domainAffinity, 'domain:alchemy': 4 },
            scoreValue: relicItem.dreamScoreValue,
            payload: { itemId: relicItem.id, itemQuantity: 1 },
          });
        }

        const sellCandidateId = findFirstSellableItem(ctx);
        const sellDef = sellCandidateId ? ctx.registries.items.tryGet(sellCandidateId) : undefined;
        const sellGain = sellDef ? computeSellItemEssenceGain(sellDef.tradeValue) : undefined;
        offers.push({
          offerId: 'shopkeeper_sell_item',
          vendorId: 'vendor:shopkeeper',
          title: sellDef ? `Sprzedaj: ${sellDef.name}` : 'Skup surowca za Esencję Snu',
          description: sellDef
            ? `Wymienia 1× ${sellDef.name} na ${sellGain} Esencji Snu.`
            : 'Wymienia 1 posiadany surowiec z plecaka na Esencję Snu wg jego wartości handlowej.',
          effectKind: 'sell_item_for_essence',
          price: sellCandidateId ? { items: [{ itemId: sellCandidateId, quantity: 1 }] } : {},
          purchased: false,
          domainAffinity: { 'domain:alchemy': 6 },
          scoreValue: 10,
          payload: {
            itemId: sellCandidateId ?? undefined,
            itemQuantity: 1,
            essenceGained: sellGain,
          },
        });

        return offers;
      },
      canExecuteOffer: canExecuteStandardVendorOffer,
      executeOffer: (ctx, offer, targetWeaponSlot) =>
        executeStandardVendorOffer('Sklepikarz', ctx, offer, targetWeaponSlot),
    },
  },
  shelves: {
    'shelf:oak_general': {
      evaluateBookPlacement: ({ book }) => {
        if (!isSpecialDomainBook(book)) {
          return {
            priceMultiplier: 1.0,
            demandBonus: book.level >= 5 ? 0.08 : 0.06,
            reputationBonus: 0,
            appliedSynergies: ['Dębowy Regał: dobra ekspozycja zwykłego tomu'],
          };
        }
        return {
          priceMultiplier: 1.0,
          demandBonus: book.level >= 5 ? 0.04 : 0.02,
          reputationBonus: 0,
          appliedSynergies: [],
        };
      },
    },
    'shelf:alchemist_cabinet': {
      evaluateBookPlacement: ({ book, registries }) =>
        evaluateDefaultShelfPlacement(
          {
            name: 'Szafka Alchemika',
            preferredDomains: ['domain:alchemy', 'domain:biology'],
            basePriceMultiplier: 1.0,
            baseDemandBonus: 0.03,
            domainMatchPriceMultiplier: 1.28,
            domainMatchDemandBonus: 0.16,
          },
          book,
          (id) => registries.domains.tryGet(id)?.name ?? id,
        ),
      onBookSold: ({ book }) => ({
        bonusGold: book.primaryDomainId === 'domain:alchemy' ? 5 : 0,
      }),
    },
    'shelf:royal_showcase': {
      evaluateBookPlacement: ({ book }) => {
        const isSpecial = isSpecialDomainBook(book);
        if (isSpecial) {
          if (book.level >= 6) {
            return {
              priceMultiplier: 1.45,
              demandBonus: 0.22,
              reputationBonus: 5,
              appliedSynergies: ['Królewska Witryna: blask rzadkiego arcydzieła (+45%)'],
            };
          }
          return {
            priceMultiplier: 1.28,
            demandBonus: 0.14,
            reputationBonus: 2,
            appliedSynergies: ['Królewska Witryna: ekspozycja rzadkiego tomu (+28%)'],
          };
        }
        if (book.level >= 6) {
          return {
            priceMultiplier: 1.35,
            demandBonus: 0.15,
            reputationBonus: 3,
            appliedSynergies: ['Królewska Witryna: premia wysokiego tomu (+35%)'],
          };
        }
        return {
          priceMultiplier: 1.1,
          demandBonus: 0.06,
          reputationBonus: 1,
          appliedSynergies: [],
        };
      },
      onBookSold: ({ book }) => {
        const isSpecial = isSpecialDomainBook(book);
        if (isSpecial) {
          return { bonusReputation: book.level >= 6 ? 5 : 2 };
        }
        return { bonusReputation: book.level >= 6 ? 3 : 1 };
      },
    },
  },
  decorations: {
    'decor:potted_fern': {
      computeShelfAura: ({ book }) => {
        if (
          book.primaryDomainId === 'domain:biology' ||
          book.primaryDomainId === 'domain:forestry'
        ) {
          return {
            priceMultiplierDelta: 0.15,
            demandBonusDelta: 0.08,
            reputationPerSaleDelta: 1,
            sourceLabel: 'Aura Paproci (+15% natury)',
          };
        }
        return {
          priceMultiplierDelta: 0.03,
          demandBonusDelta: 0.02,
          reputationPerSaleDelta: 0,
          sourceLabel: 'Aura Paproci',
        };
      },
    },
  },
  upgrades: {},
  customers: {},
  shopEvents: {},
};
