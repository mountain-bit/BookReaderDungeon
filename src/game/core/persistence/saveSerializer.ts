import {
  DEFAULT_BALANCE_CONFIG,
  type GameBalanceConfig,
} from '../balance/balanceConfig';
import {
  computeBookBaseValue,
  computeBookPowerScore,
  normalizeBookTraits,
} from '../books/bookFactory';
import { recalculateBeautyScore, computeShopTier } from '../bookshop/bookshopPricing';
import type { GameRegistries } from '../registry/GameRegistries';
import {
  clampBookLevel,
  SAVE_SCHEMA_VERSION,
  type ActiveDreamState,
  type ArmorInstance,
  type BookDomainTrait,
  type BookInstance,
  type BookInstanceId,
  type BookshopState,
  type BossId,
  type CustomerVisitState,
  type DomainId,
  type DreamItemId,
  type DreamSummaryState,
  type EnemyId,
  type EnemyInstanceState,
  type GamePhase,
  type HeroState,
  type MetaProgressionState,
  type MetaUpgradeId,
  type SaveGameState,
  type ShieldInstance,
  type VendorId,
  type VendorOffer,
  type WeaponInstance,
} from '../shared/types';
import { migrateSaveData } from './migrations';

export type SaveLoadResult =
  | { readonly ok: true; readonly state: SaveGameState; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly error: string };

const VALID_PHASES: ReadonlySet<GamePhase> = new Set([
  'bookshop',
  'dream_ritual',
  'dream_map',
  'dream_arena',
  'dream_vendor',
  'dream_summary',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeBook(
  book: BookInstance,
  registries: GameRegistries,
  warnings: string[],
): BookInstance {
  const level = clampBookLevel(book.level);
  const rawTraits = Array.isArray(book.traits) ? book.traits : [];
  const validTraits: BookDomainTrait[] = [];

  for (const t of rawTraits) {
    if (!t || typeof t.domainId !== 'string') continue;
    if (registries.domains.tryGet(t.domainId)) {
      validTraits.push({
        domainId: t.domainId,
        level: clampBookLevel(t.level),
      });
    } else {
      warnings.push(`Usunięto nieznaną domenę "${t.domainId}" z książki "${book.id}".`);
    }
  }

  const normalizedTraits = normalizeBookTraits(level, validTraits);
  const primaryDomainId = normalizedTraits[0]?.domainId ?? null;

  return {
    ...book,
    level,
    primaryDomainId,
    traits: normalizedTraits,
    baseValue:
      book.baseValue > 0 ? book.baseValue : computeBookBaseValue(level, normalizedTraits),
    powerScore:
      book.powerScore > 0 ? book.powerScore : computeBookPowerScore(level, normalizedTraits),
  };
}

function sanitizeHero(
  hero: HeroState,
  registries: GameRegistries,
  warnings: string[],
): HeroState {
  const fallbackClass = registries.classes.ids()[0] ?? hero.classId;
  let classId = hero.classId;
  if (!registries.classes.tryGet(classId)) {
    warnings.push(`Nieznana klasa bohatera "${classId}" — zastąpiono przez "${fallbackClass}".`);
    classId = fallbackClass;
  }

  const sanitizedWeapons = hero.loadout.weapons.map((w): WeaponInstance | null => {
    if (!w) return null;
    if (!registries.weapons.tryGet(w.weaponId)) {
      warnings.push(`Usunięto nieznaną broń "${w.weaponId}" z ekwipunku bohatera.`);
      return null;
    }
    const validBonusDomain =
      w.bonusDomainId && registries.domains.tryGet(w.bonusDomainId) ? w.bonusDomainId : undefined;
    return {
      ...w,
      bonusDomainId: validBonusDomain,
    };
  }) as [WeaponInstance | null, WeaponInstance | null, WeaponInstance | null];

  let sanitizedArmor: ArmorInstance | null = hero.loadout.armor;
  if (sanitizedArmor && !registries.armors.tryGet(sanitizedArmor.armorId)) {
    warnings.push(`Usunięto nieznaną zbroję "${sanitizedArmor.armorId}" z ekwipunku.`);
    sanitizedArmor = null;
  }

  let sanitizedShield: ShieldInstance | null = hero.loadout.shield;
  if (sanitizedShield && !registries.shields.tryGet(sanitizedShield.shieldId)) {
    warnings.push(`Usunięto nieznaną tarczę "${sanitizedShield.shieldId}" z ekwipunku.`);
    sanitizedShield = null;
  }

  const validDomainLevels: Partial<Record<DomainId, BookInstance['level']>> = {};
  for (const [domId, lvl] of Object.entries(hero.domainLevels)) {
    if (lvl !== undefined && registries.domains.tryGet(domId as DomainId)) {
      validDomainLevels[domId as DomainId] = clampBookLevel(lvl);
    }
  }

  const validFeats = hero.featIds.filter((fid) => {
    const ok = registries.feats.tryGet(fid) !== undefined;
    if (!ok) warnings.push(`Usunięto nieznany talent "${fid}".`);
    return ok;
  });

  const validAbilities = hero.abilityIds.filter((aid) => {
    const ok = registries.abilities.tryGet(aid) !== undefined;
    if (!ok) warnings.push(`Usunięto nieznaną umiejętność "${aid}".`);
    return ok;
  });

  const validStatuses = hero.statuses.filter((st) => registries.statuses.tryGet(st.statusId) !== undefined);

  return {
    ...hero,
    classId,
    domainLevels: validDomainLevels,
    loadout: {
      weapons: sanitizedWeapons,
      activeWeaponSlot: hero.loadout.activeWeaponSlot,
      armor: sanitizedArmor,
      shield: sanitizedShield,
    },
    featIds: validFeats,
    abilityIds: validAbilities,
    statuses: validStatuses,
  };
}

function sanitizeVendorOffer(
  offer: VendorOffer,
  registries: GameRegistries,
  warnings: string[],
): VendorOffer | null {
  if (!registries.vendors.tryGet(offer.vendorId)) {
    warnings.push(`Usunięto ofertę "${offer.offerId}" nieznanego sprzedawcy "${offer.vendorId}".`);
    return null;
  }

  const p = offer.payload;
  const missingRef =
    (p.weaponId !== undefined && !registries.weapons.tryGet(p.weaponId) && `broń ${p.weaponId}`) ||
    (p.armorId !== undefined && !registries.armors.tryGet(p.armorId) && `zbroja ${p.armorId}`) ||
    (p.shieldId !== undefined && !registries.shields.tryGet(p.shieldId) && `tarcza ${p.shieldId}`) ||
    (p.enchantDomainId !== undefined &&
      !registries.domains.tryGet(p.enchantDomainId) &&
      `domena ${p.enchantDomainId}`) ||
    (p.abilityId !== undefined &&
      !registries.abilities.tryGet(p.abilityId) &&
      `zdolność ${p.abilityId}`) ||
    (p.featId !== undefined && !registries.feats.tryGet(p.featId) && `talent ${p.featId}`) ||
    (p.itemId !== undefined && !registries.items.tryGet(p.itemId) && `przedmiot ${p.itemId}`) ||
    (offer.price.items?.find((req) => !registries.items.tryGet(req.itemId))
      ? `przedmiot ceny ${offer.price.items.find((req) => !registries.items.tryGet(req.itemId))!.itemId}`
      : false);

  if (missingRef) {
    warnings.push(
      `Usunięto ofertę "${offer.offerId}" sprzedawcy "${offer.vendorId}" (brak referencji: ${missingRef}).`,
    );
    return null;
  }

  const cleanAffinity: Partial<Record<DomainId, number>> = {};
  let affinityCleaned = false;
  for (const [rawDomId, pts] of Object.entries(offer.domainAffinity ?? {})) {
    if (pts === undefined) continue;
    if (registries.domains.tryGet(rawDomId as DomainId)) {
      cleanAffinity[rawDomId as DomainId] = pts;
    } else {
      affinityCleaned = true;
      warnings.push(
        `Usunięto nieznaną domenę "${rawDomId}" z powinowactwa oferty "${offer.offerId}".`,
      );
    }
  }

  return affinityCleaned ? { ...offer, domainAffinity: cleanAffinity } : offer;
}

/**
 * Bezpiecznie oczyszcza wczytany stan zapisu względem bieżących rejestrów przez `registry.tryGet`.
 */
export function sanitizeSaveState(
  state: SaveGameState,
  registries: GameRegistries,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): { readonly state: SaveGameState; readonly warnings: readonly string[] } {
  const warnings: string[] = [];
  const allDomainIds = registries.domains.ids();

  // 1. Książki w booksById
  const nextBooksById: Record<BookInstanceId, BookInstance> = {};
  for (const [bId, book] of Object.entries(state.booksById)) {
    nextBooksById[bId] = sanitizeBook(book, registries, warnings);
  }

  // 2. Półki, dekoracje i rozłączny podział książek
  const placedBookIds = new Set<BookInstanceId>();
  const nextShelves = state.bookshop.shelves
    .filter((shelf) => {
      const exists = registries.shelves.tryGet(shelf.shelfId) !== undefined;
      if (!exists) {
        warnings.push(
          `Usunięto półkę "${shelf.shelfId}" (brak definicji); jej książki wracają do magazynu.`,
        );
      }
      return exists;
    })
    .map((shelf) => {
      const def = registries.shelves.get(shelf.shelfId);
      const nextSlots: Array<BookInstanceId | null> = new Array<BookInstanceId | null>(
        def.slotCapacity,
      ).fill(null);

      for (let i = 0; i < def.slotCapacity; i += 1) {
        const candidateId = shelf.slotBookIds[i] ?? null;
        if (candidateId && nextBooksById[candidateId] && !placedBookIds.has(candidateId)) {
          nextSlots[i] = candidateId;
          placedBookIds.add(candidateId);
        }
      }
      return {
        ...shelf,
        slotBookIds: nextSlots,
      };
    });

  const nextDecorations = state.bookshop.decorations.filter((decor) => {
    const ok = registries.decorations.tryGet(decor.decorationId) !== undefined;
    if (!ok) {
      warnings.push(`Usunięto nieznaną dekorację "${decor.decorationId}".`);
    }
    return ok;
  });

  const nextStorageIds: BookInstanceId[] = [];
  for (const bId of state.bookshop.storageBookIds) {
    if (nextBooksById[bId] && !placedBookIds.has(bId)) {
      nextStorageIds.push(bId);
      placedBookIds.add(bId);
    }
  }
  // Wszystkie nieprzypisane książki z booksById (np. po usunięciu półki) wracają do magazynu
  for (const bId of Object.keys(nextBooksById).sort()) {
    if (!placedBookIds.has(bId)) {
      nextStorageIds.push(bId);
      placedBookIds.add(bId);
    }
  }

  const fallbackEvent = registries.shopEvents.ids()[0] ?? state.bookshop.dailyEventId;
  const dailyEventId = registries.shopEvents.tryGet(state.bookshop.dailyEventId)
    ? state.bookshop.dailyEventId
    : fallbackEvent;
  if (dailyEventId !== state.bookshop.dailyEventId) {
    warnings.push(`Zastąpiono nieznane wydarzenie dnia "${state.bookshop.dailyEventId}".`);
  }

  const nextCommissions = state.bookshop.activeCommissions.filter(
    (c) =>
      registries.customers.tryGet(c.customerArchetypeId) !== undefined &&
      (c.requiredDomainId === null || registries.domains.tryGet(c.requiredDomainId) !== undefined),
  );

  const nextSalesLog = state.bookshop.dailySalesLog.map((record) => {
    if (record.primaryDomainId === null) {
      return record;
    }
    if (registries.domains.tryGet(record.primaryDomainId) !== undefined) {
      return record;
    }
    warnings.push(
      `Usunięto nieznaną domenę "${record.primaryDomainId}" z wpisu sprzedaży książki "${record.bookId}".`,
    );
    return {
      ...record,
      primaryDomainId: null,
    };
  });

  const knownSalesBookIds = new Set(nextSalesLog.map((r) => r.bookId));
  const nextCustomers: CustomerVisitState[] = [];
  for (const visit of state.bookshop.activeCustomers ?? []) {
    if (!registries.customers.tryGet(visit.archetypeId)) {
      warnings.push(`Usunięto wizytę nieznanego klienta "${visit.archetypeId}".`);
      continue;
    }
    const validPreferredDomains = visit.preferredDomainIds.filter((domId) => {
      const ok = registries.domains.tryGet(domId) !== undefined;
      if (!ok) {
        warnings.push(
          `Usunięto nieznaną domenę "${domId}" z preferencji klienta "${visit.visitId}".`,
        );
      }
      return ok;
    });
    let targetBookId = visit.targetBookId;
    if (
      targetBookId !== null &&
      !nextBooksById[targetBookId] &&
      !knownSalesBookIds.has(targetBookId)
    ) {
      warnings.push(
        `Wyczyszczono nieistniejący cel książki "${targetBookId}" u klienta "${visit.visitId}".`,
      );
      targetBookId = null;
    }
    nextCustomers.push({
      ...visit,
      preferredDomainIds: validPreferredDomains,
      targetBookId,
    });
  }

  const beautyScore = recalculateBeautyScore({ decorations: nextDecorations }, registries);
  const nextBookshop: BookshopState = {
    ...state.bookshop,
    beautyScore,
    shopTier: Math.max(
      state.bookshop.shopTier,
      computeShopTier(state.bookshop.reputation, balance),
    ),
    dailyEventId,
    storageBookIds: nextStorageIds,
    shelves: nextShelves,
    decorations: nextDecorations,
    activeCustomers: nextCustomers,
    activeCommissions: nextCommissions,
    dailySalesLog: nextSalesLog,
  };

  // 3. Meta-progresja
  const filteredDomains = state.meta.unlockedDomainIds.filter(
    (d) => registries.domains.tryGet(d) !== undefined,
  );
  const filteredClasses = state.meta.unlockedClassIds.filter(
    (c) => registries.classes.tryGet(c) !== undefined,
  );
  const filteredUpgrades: Partial<Record<MetaUpgradeId, number>> = {};
  for (const [uId, lvl] of Object.entries(state.meta.upgradeLevels)) {
    if (lvl === undefined) continue;
    const upgradeDef = registries.upgrades.tryGet(uId as MetaUpgradeId);
    if (!upgradeDef) {
      warnings.push(`Pominięto nieznane ulepszenie "${uId}".`);
      continue;
    }
    const numericLvl = typeof lvl === 'number' && Number.isFinite(lvl) ? Math.floor(lvl) : 0;
    const clampedLvl = Math.max(0, Math.min(upgradeDef.maxLevel, numericLvl));
    if (clampedLvl !== lvl) {
      warnings.push(
        `Przycięto poziom ulepszenia "${uId}" z ${String(lvl)} do ${clampedLvl} (zakres 0..${upgradeDef.maxLevel}).`,
      );
    }
    filteredUpgrades[uId as MetaUpgradeId] = clampedLvl;
  }

  const nextMeta: MetaProgressionState = {
    ...state.meta,
    unlockedDomainIds: filteredDomains.length > 0 ? filteredDomains : allDomainIds,
    unlockedClassIds:
      filteredClasses.length > 0 ? filteredClasses : registries.classes.ids(),
    upgradeLevels: filteredUpgrades,
  };

  // 4. Aktywny sen (jeśli zapisano w trakcie snu)
  let nextActiveDream: ActiveDreamState | null = state.activeDream;
  if (nextActiveDream) {
    const cleanConsumed = nextActiveDream.consumedBooks.map((b) =>
      sanitizeBook(b, registries, warnings),
    );
    const cleanCandidates = nextActiveDream.ritualCandidates.map((h) =>
      sanitizeHero(h, registries, warnings),
    );
    const cleanHero = nextActiveDream.hero
      ? sanitizeHero(nextActiveDream.hero, registries, warnings)
      : null;

    const cleanItems: Partial<Record<DreamItemId, number>> = {};
    for (const [itemId, qty] of Object.entries(nextActiveDream.resources.items)) {
      if (qty !== undefined && qty > 0 && registries.items.tryGet(itemId as DreamItemId)) {
        cleanItems[itemId as DreamItemId] = qty;
      } else if (qty !== undefined && qty > 0) {
        warnings.push(`Usunięto nieznany przedmiot "${itemId}" z plecaka snu.`);
      }
    }

    let nextArena = nextActiveDream.activeArenaState;
    if (nextArena) {
      const fallbackAi = registries.aiBehaviors.ids()[0];
      const cleanEnemies: EnemyInstanceState[] = [];
      for (const en of nextArena.enemies) {
        const hasDef =
          en.definitionKind === 'boss'
            ? registries.bosses.tryGet(en.definitionId as BossId) !== undefined
            : registries.enemies.tryGet(en.definitionId as EnemyId) !== undefined;
        if (!hasDef) {
          warnings.push(`Usunięto z areny nieznanego przeciwnika "${en.definitionId}".`);
          continue;
        }
        const safeAi = registries.aiBehaviors.tryGet(en.aiBehaviorId)
          ? en.aiBehaviorId
          : (fallbackAi ?? en.aiBehaviorId);
        const safeStatuses = en.statuses.filter(
          (st) => registries.statuses.tryGet(st.statusId) !== undefined,
        );
        cleanEnemies.push({
          ...en,
          aiBehaviorId: safeAi,
          statuses: safeStatuses,
          intent: null,
        });
      }

      const cleanInteractables = nextArena.interactables.filter((inter) => {
        const ok = registries.interactables.tryGet(inter.interactableId) !== undefined;
        if (!ok) {
          warnings.push(`Usunięto z areny nieznany obiekt "${inter.interactableId}".`);
        }
        return ok;
      });

      const arenaCleared =
        cleanEnemies.length === 0 && nextArena.activePhase !== 'hero_defeated';
      const safeRemainingAp =
        typeof nextArena.heroRemainingAp === 'number' && Number.isFinite(nextArena.heroRemainingAp)
          ? Math.max(0, Math.floor(nextArena.heroRemainingAp))
          : 0;
      const safeRemainingMp =
        typeof nextArena.heroRemainingMp === 'number' && Number.isFinite(nextArena.heroRemainingMp)
          ? Math.max(0, Math.floor(nextArena.heroRemainingMp))
          : 0;
      nextArena = {
        ...nextArena,
        heroRemainingAp: safeRemainingAp,
        heroRemainingMp: safeRemainingMp,
        enemies: cleanEnemies,
        interactables: cleanInteractables,
        activePhase: arenaCleared ? 'arena_cleared' : nextArena.activePhase,
        exitPortalUnlocked: arenaCleared ? true : nextArena.exitPortalUnlocked,
      };
    }

    let nextVendorState = nextActiveDream.activeVendorState;
    if (nextVendorState) {
      const cleanVendors = nextVendorState.availableVendorIds.filter((vId) => {
        const ok = registries.vendors.tryGet(vId) !== undefined;
        if (!ok) {
          warnings.push(`Usunięto z obozu nieznanego sprzedawcę "${vId}".`);
        }
        return ok;
      });
      if (cleanVendors.length === 0) {
        warnings.push('Brak zdefiniowanych vendorów NPC — zamknięto obóz.');
        nextVendorState = null;
      } else {
        const selected = cleanVendors.includes(nextVendorState.selectedVendorId)
          ? nextVendorState.selectedVendorId
          : cleanVendors[0]!;
        const cleanOffersByVendor: Partial<Record<VendorId, readonly VendorOffer[]>> = {};
        for (const [rawVendorId, rawOffers] of Object.entries(nextVendorState.offersByVendor)) {
          if (!rawOffers) continue;
          const vId = rawVendorId as VendorId;
          if (!registries.vendors.tryGet(vId)) {
            warnings.push(`Usunięto oferty nieznanego sprzedawcy "${vId}".`);
            continue;
          }
          const validOffers: VendorOffer[] = [];
          for (const offer of rawOffers) {
            const sanitizedOffer = sanitizeVendorOffer(offer, registries, warnings);
            if (sanitizedOffer) {
              validOffers.push(sanitizedOffer);
            }
          }
          cleanOffersByVendor[vId] = validOffers;
        }
        nextVendorState = {
          ...nextVendorState,
          availableVendorIds: cleanVendors,
          selectedVendorId: selected,
          offersByVendor: cleanOffersByVendor,
        };
      }
    }

    nextActiveDream = {
      ...nextActiveDream,
      consumedBooks: cleanConsumed,
      ritualCandidates: cleanCandidates,
      hero: cleanHero,
      resources: {
        items: cleanItems,
        dreamEssence: nextActiveDream.resources.dreamEssence,
      },
      activeArenaState: nextArena,
      activeVendorState: nextVendorState,
    };
  }

  let nextSummary: DreamSummaryState | null = state.lastDreamSummary;
  if (nextSummary) {
    nextSummary = {
      ...nextSummary,
      generatedBooks: nextSummary.generatedBooks.map((b) =>
        sanitizeBook(b, registries, warnings),
      ),
    };
  }

  // 5. Spójność bieżącej fazy po sanitizacji
  let nextPhase: GamePhase = VALID_PHASES.has(state.phase) ? state.phase : 'bookshop';
  if (
    (nextPhase === 'dream_ritual' ||
      nextPhase === 'dream_map' ||
      nextPhase === 'dream_arena' ||
      nextPhase === 'dream_vendor') &&
    !nextActiveDream
  ) {
    nextPhase = 'bookshop';
  } else if (nextPhase === 'dream_arena' && nextActiveDream && !nextActiveDream.activeArenaState) {
    nextPhase = nextActiveDream.mapState ? 'dream_map' : 'bookshop';
  } else if (nextPhase === 'dream_vendor' && nextActiveDream && !nextActiveDream.activeVendorState) {
    nextPhase = nextActiveDream.mapState ? 'dream_map' : 'bookshop';
  } else if (nextPhase === 'dream_summary' && !nextSummary) {
    nextPhase = 'bookshop';
  }

  return {
    state: {
      ...state,
      schemaVersion: SAVE_SCHEMA_VERSION,
      phase: nextPhase,
      booksById: nextBooksById,
      bookshop: nextBookshop,
      meta: nextMeta,
      activeDream: nextActiveDream,
      lastDreamSummary: nextSummary,
    },
    warnings,
  };
}

/**
 * Serializuje stan gry do JSON po walidacji numeru wersji schematu.
 */
export function serializeSaveState(state: SaveGameState): string {
  if (state.schemaVersion !== SAVE_SCHEMA_VERSION) {
    throw new Error(`Nieprawidłowa wersja zapisu podczas serializacji: ${state.schemaVersion}.`);
  }
  return JSON.stringify(state);
}

/**
 * Parsuje JSON zapisu, wykonuje migracje schematu i sanitizuje referencje przez `tryGet`.
 */
export function deserializeSaveState(
  rawJson: string,
  registries: GameRegistries,
  balance: GameBalanceConfig = DEFAULT_BALANCE_CONFIG,
): SaveLoadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Błąd składni JSON.';
    return { ok: false, error: `Uszkodzony format JSON zapisu: ${msg}` };
  }

  try {
    const migrated = migrateSaveData(parsed);
    const data = migrated.data;
    if (
      !isPlainRecord(data.booksById) ||
      !isPlainRecord(data.bookshop) ||
      !isPlainRecord(data.meta) ||
      typeof data.phase !== 'string'
    ) {
      return {
        ok: false,
        error: 'Brak wymaganych pól zapisu (booksById, bookshop, meta, phase).',
      };
    }

    const sanitized = sanitizeSaveState(data as unknown as SaveGameState, registries, balance);
    return {
      ok: true,
      state: sanitized.state,
      warnings: [...migrated.warnings, ...sanitized.warnings],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Nieznany błąd wczytywania zapisu.';
    return { ok: false, error: msg };
  }
}
