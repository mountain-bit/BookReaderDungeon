# Rozszerzanie treści — Przewodnik dla 19 rejestrów polimorficznych

W **GraBookReaders** dodanie nowego elementu rozgrywki (broni, klasy, featu, ścieżki AI, obiektu na arenie, półki czy NPC) polega wyłącznie na utworzeniu jego definicji i zarejestrowaniu jej w odpowiednim rejestrze w `src/game/content/` — **bez dotykania silników w `src/game/core/`**.

## Lista wszystkich 19 rejestrów (`GameRegistries`)

| Rejestr | Typ ID | Prefiks | Interfejs (`definitions.ts`) | Docelowy folder `content/` |
|---|---|---|---|---|
| `domains` | `DomainId` | `domain:` | `DomainDefinition` | `src/game/content/domains/` |
| `classes` | `HeroClassId` | `class:` | `HeroClassDefinition` | `src/game/content/classes/` |
| `weapons` | `WeaponId` | `weapon:` | `WeaponDefinition` | `src/game/content/weapons/` |
| `armors` | `ArmorId` | `armor:` | `ArmorDefinition` | `src/game/content/armors/` |
| `shields` | `ShieldId` | `shield:` | `ShieldDefinition` | `src/game/content/shields/` |
| `items` | `DreamItemId` | `item:` | `DreamItemDefinition` | `src/game/content/items/` |
| `feats` | `FeatId` | `feat:` | `FeatDefinition` | `src/game/content/feats/` |
| `abilities` | `AbilityId` | `ability:` | `AbilityDefinition` | `src/game/content/abilities/` |
| `statuses` | `StatusId` | `status:` | `StatusDefinition` | `src/game/content/statuses/` |
| `enemies` | `EnemyId` | `enemy:` | `EnemyDefinition` | `src/game/content/enemies/` |
| `aiBehaviors` | `AiBehaviorId` | `ai:` | `AiBehaviorDefinition` | `src/game/content/ai/` |
| `bosses` | `BossId` | `boss:` | `BossDefinition` | `src/game/content/bosses/` |
| `interactables` | `InteractableId` | `interactable:` | `InteractableDefinition` | `src/game/content/interactables/` |
| `vendors` | `VendorId` | `vendor:` | `VendorDefinition` | `src/game/content/vendors/` |
| `shelves` | `ShelfId` | `shelf:` | `ShelfDefinition` | `src/game/content/bookshop/shelves/` |
| `decorations` | `DecorationId` | `decor:` | `DecorationDefinition` | `src/game/content/bookshop/decorations/` |
| `upgrades` | `MetaUpgradeId` | `upgrade:` | `MetaUpgradeDefinition` | `src/game/content/bookshop/upgrades/` |
| `customers` | `CustomerArchetypeId` | `customer:` | `CustomerArchetypeDefinition` | `src/game/content/bookshop/customers/` |
| `shopEvents` | `ShopEventId` | `shop_event:` | `ShopEventDefinition` | `src/game/content/bookshop/events/` |

---

## Przepisy krok-po-kroku (bez modyfikacji `core/`)

### 1. Nowa broń (`WeaponDefinition`)
```ts
export const FROST_HALBERD: WeaponDefinition = {
  id: 'weapon:frost_halberd',
  name: 'Halabarda Mrozu',
  description: 'Długa broń 2 AP o zasięgu 2 pól krępująca ruch celu.',
  attackCategory: 'melee',
  damageType: 'arcane',
  handedness: 'two_handed',
  apCost: 2,
  manaCost: 2,
  baseDamageMin: 13,
  baseDamageMax: 19,
  scaling: { strength: 1.0, intelligence: 0.5 },
  minRange: 1,
  maxRange: 2,
  requiresLineOfSight: true,
  ignoresHalfCover: true,
  tier: 2,
  minHeroLevel: 3,
  enhancementScaling: 3,
  iconKey: 'weapon_frost_halberd',
  onAfterHit: (ctx) => [
    { type: 'apply_status', targetEntityId: ctx.target.entityId, statusId: 'status:rooted', durationTurns: 1, sourceEntityId: ctx.attacker.entityId },
  ],
};
```

### 2. Nowy obiekt interaktywny z osłoną (`InteractableDefinition`)
- Pole `coverLevel: 'none' | 'half' | 'full'` automatycznie integruje się z 4-liniowym systemem widoczności `coverLos.ts`.
- Gdy `removeOnDeplete: true` (np. ścinane drzewo z `coverLevel: 'full'`), wyczerpanie obiektu natychmiast odsłania 4 linie strzału i odblokowuje ruch.

### 3. Nowy feat modyfikujący osłony lub 3 bronie (`FeatDefinition`)
- Poprzez `onBeforeAttack(ctx, draft)` feat może mutować `draft.bonusAccuracy`, `draft.ignoresHalfCover`, `draft.coverPenaltyMultiplier`, `draft.optimalRangeBonus`, a przez `flags` włączyć np. `freeWeaponSwitch: true` lub `allowShieldWithTwoHanded: true`.

### 4. Nowa klasa, ścieżka AI, wróg/boss, zdolność lub półka
- **Klasa (`HeroClassDefinition`)**: definiuje `startingStats`, `statGrowthWeights`, `affinityDomains`, `startingAbilityIds`, `classFeatPoolIds` oraz własne hooki `CombatHookProvider`.
- **Ścieżka AI (`AiBehaviorDefinition`)**: implementuje `decideTurn(ctx)` zwracając `nextIntent: null` (intencje AI są ukryte przed graczem; `previewIntent?` pozostaje opcjonalne), korzystając z prymitywów `AiContext` (`selfDerived`, `availableAbilityIds`, `evaluateMoveFrom`, `evaluateShotFrom`, `evaluateDefenseAt`).
- **Wróg (`EnemyDefinition`) / Boss (`BossDefinition`)**: musi określić `weaponLabel` (etykieta widoczna w inspektorze zamiast intencji) oraz `visual.character` (`CharacterVisualSpec` z `bodyStyle`, `headgear` i `weaponArchetype`), aby generator `64×64` w `characterSpriteRenderer.ts` narysował unikalną sylwetkę z bronią.
- **Zdolność (`AbilityDefinition`)**: wspiera deklaratywne `vfx?: AbilityVfxSpec` oraz parametry celności/osłon (`unavoidable`, `baseAccuracy`, `ignoresHalfCover`, `optimalRange`, `rangeFalloffPerTile`).
- **Półka (`ShelfDefinition`)**: implementuje `evaluateBookPlacement(ctx)` obsługując zarówno zwykłe tomy (`primaryDomainId === null`), jak i rzadkie księgi domenowe.

Po dopisaniu definicji do indeksu danego folderu w `src/game/content/`, uruchom `npm test` — `registryIntegrity.test.ts` automatycznie zweryfikuje prefiks ID, unikalność oraz wszystkie referencje (`validateReferences`).
