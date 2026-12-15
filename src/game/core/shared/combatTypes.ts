import type { CardinalDir, GridMap, GridPos } from '../grid';
import type {
  AbilityId,
  AiBehaviorId,
  ArenaNodeId,
  BossId,
  EnemyId,
  EntityInstanceId,
  InteractableId,
  StatusId,
} from './ids';
import type {
  BaseStats,
  DamageType,
  StatusInstance,
  WeaponSlotIndex,
} from './baseTypes';

export type ArenaPhase = 'player_turn' | 'enemy_turn' | 'arena_cleared' | 'hero_defeated';

export interface EnemyIntent {
  readonly kind: 'attack' | 'ability' | 'telegraph' | 'move' | 'buff' | 'summon' | 'patrol' | 'wait';
  readonly label: string;
  readonly targetPos?: GridPos;
  readonly estimatedDamageMin?: number;
  readonly estimatedDamageMax?: number;
  readonly abilityId?: AbilityId;
  readonly telegraphId?: string;
}

export interface EnemyAiMemory {
  readonly mode: 'patrol' | 'alert' | 'enraged';
  readonly patrolIndex: number;
  readonly patrolDirection: 1 | -1;
  readonly lastKnownHeroPos?: GridPos;
  readonly turnsSinceLastAbility: number;
  readonly customFlags: Readonly<Record<string, number | boolean | string>>;
}

export interface EnemyInstanceState {
  readonly entityId: EntityInstanceId;
  readonly definitionKind: 'enemy' | 'boss';
  readonly definitionId: EnemyId | BossId;
  readonly isElite?: boolean;
  readonly name: string;
  readonly pos: GridPos;
  readonly facing: CardinalDir;
  readonly level: number;
  readonly maxHp: number;
  readonly currentHp: number;
  readonly baseStats: BaseStats;
  readonly armorRating: number;
  readonly evasionChance: number;
  readonly statuses: readonly StatusInstance[];
  readonly abilityCooldowns: Partial<Record<AbilityId, number>>;
  readonly aiBehaviorId: AiBehaviorId;
  readonly aiMemory: EnemyAiMemory;
  readonly patrolWaypoints?: readonly GridPos[];
  readonly currentBossPhaseIndex?: number;
  readonly triggeredBossPhaseIndices?: readonly number[];
  /**
   * Zachowane w strukturze JSON wyłącznie dla zgodności zapisów gry; silnik walki ZAWSZE utrzymuje `null`,
   * ponieważ intencje przeciwników są ukryte przed graczem.
   */
  readonly intent: EnemyIntent | null;
}

export interface TelegraphZone {
  readonly id: string;
  readonly sourceEntityId: EntityInstanceId;
  readonly label: string;
  readonly tiles: readonly GridPos[];
  readonly triggersOnTurn: number;
  readonly damageMin: number;
  readonly damageMax: number;
  readonly damageType: DamageType;
  readonly statusId?: StatusId;
  readonly statusDuration?: number;
  readonly statusStacks?: number;
  readonly affectEnemies?: boolean;
  readonly sourceAbilityId?: AbilityId;
}

export interface ArenaInteractableState {
  readonly instanceId: string;
  readonly interactableId: InteractableId;
  readonly pos: GridPos;
  readonly usesRemaining: number;
  readonly stateFlags: Readonly<Record<string, boolean | number | string>>;
}

export interface ArenaRuntimeState {
  readonly arenaNodeId: ArenaNodeId;
  readonly turn: number;
  readonly activePhase: ArenaPhase;
  readonly activeEntityId: EntityInstanceId;
  readonly grid: GridMap;
  readonly heroPos: GridPos;
  readonly heroFacing: CardinalDir;
  /**
   * Bank niewykorzystanych punktów ruchu w bieżącej turze bohatera
   * (`0` na początku tury + ewentualne bonusy `grant_mp` lub resztka MP po ruchu za AP; zerowany przy `endPlayerTurn`).
   */
  readonly heroRemainingMp: number;
  readonly heroRemainingAp: number;
  readonly heroDefending: boolean;
  readonly weaponSwitchedThisTurn: boolean;
  readonly enemies: readonly EnemyInstanceState[];
  readonly interactables: readonly ArenaInteractableState[];
  readonly activeTelegraphs: readonly TelegraphZone[];
  readonly exitPortalUnlocked: boolean;
  readonly exitPortalPos: GridPos;
}

export type CombatCommand =
  | { readonly type: 'move'; readonly targetPos: GridPos }
  | { readonly type: 'attack_weapon'; readonly slot: WeaponSlotIndex; readonly targetPos: GridPos }
  | { readonly type: 'switch_weapon'; readonly slot: WeaponSlotIndex }
  | { readonly type: 'use_ability'; readonly abilityId: AbilityId; readonly targetPos: GridPos }
  | { readonly type: 'interact'; readonly interactableInstanceId: string }
  | { readonly type: 'defend' }
  | { readonly type: 'end_turn' }
  | { readonly type: 'exit_arena' };

export type AiStep =
  | { readonly kind: 'move_to'; readonly targetPos: GridPos }
  | { readonly kind: 'basic_attack'; readonly targetPos: GridPos }
  | { readonly kind: 'use_ability'; readonly abilityId: AbilityId; readonly targetPos: GridPos }
  | {
      readonly kind: 'create_telegraph';
      readonly spec: Omit<TelegraphZone, 'id' | 'sourceEntityId' | 'triggersOnTurn'>;
      readonly delayTurns?: number;
    }
  | { readonly kind: 'wait' };

export interface AiPlan {
  readonly steps: readonly AiStep[];
  readonly updatedMemory: EnemyAiMemory;
  readonly nextIntent: EnemyIntent | null;
}
