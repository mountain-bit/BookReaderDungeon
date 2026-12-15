/**
 * Liść grafu zależności (ZERO importów zewnętrznych i wewnętrznych).
 * Definiuje prefiksowane typy ID dla wszystkich 19 rejestrów treści oraz aliasy ID instancji runtime.
 */

export const ID_PREFIXES = {
  domain: 'domain:',
  class: 'class:',
  weapon: 'weapon:',
  armor: 'armor:',
  shield: 'shield:',
  item: 'item:',
  feat: 'feat:',
  ability: 'ability:',
  status: 'status:',
  enemy: 'enemy:',
  ai: 'ai:',
  boss: 'boss:',
  interactable: 'interactable:',
  vendor: 'vendor:',
  shelf: 'shelf:',
  decor: 'decor:',
  upgrade: 'upgrade:',
  customer: 'customer:',
  shopEvent: 'shop_event:',
} as const;

export type DomainId = `domain:${string}`;
export type HeroClassId = `class:${string}`;
export type WeaponId = `weapon:${string}`;
export type ArmorId = `armor:${string}`;
export type ShieldId = `shield:${string}`;
export type DreamItemId = `item:${string}`;
export type FeatId = `feat:${string}`;
export type AbilityId = `ability:${string}`;
export type StatusId = `status:${string}`;
export type EnemyId = `enemy:${string}`;
export type AiBehaviorId = `ai:${string}`;
export type BossId = `boss:${string}`;
export type InteractableId = `interactable:${string}`;
export type VendorId = `vendor:${string}`;
export type ShelfId = `shelf:${string}`;
export type DecorationId = `decor:${string}`;
export type MetaUpgradeId = `upgrade:${string}`;
export type CustomerArchetypeId = `customer:${string}`;
export type ShopEventId = `shop_event:${string}`;

// ID instancji runtime (generowane deterministycznie na bazie SaveGameState.nextUid)
export type BookInstanceId = string;
export type EntityInstanceId = string;
export type ArenaNodeId = string;

/**
 * Type guard sprawdzający czy ciąg znaków posiada wymagany prefiks i niepustą część właściwą.
 */
export function hasIdPrefix<P extends `${string}:`>(
  id: string,
  prefix: P,
): id is `${P}${string}` {
  return id.startsWith(prefix) && id.length > prefix.length;
}

/**
 * Deterministycznie formatuje unikalny identyfikator instancji runtime.
 */
export function formatInstanceId(kind: string, seq: number): string {
  return `inst:${kind}:${seq}`;
}
