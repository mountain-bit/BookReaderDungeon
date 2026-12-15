import type { CardinalDir, CoverLevel, GridPos, TileKind } from '../grid';
import type {
  AbilityId,
  ArenaNodeId,
  BookInstanceId,
  BossId,
  DomainId,
  DreamItemId,
  EnemyId,
  EntityInstanceId,
  MetaUpgradeId,
  ShopEventId,
  StatusId,
  VendorId,
  WeaponId,
} from './ids';
import type {
  AbilityVfxKind,
  AttackCategory,
  AttackMissReason,
  BookCommissionState,
  BookInstance,
  BookLevel,
  DamageType,
  GamePhase,
  HeroState,
  MoveKind,
  ResourceBag,
  RunOutcome,
  WeaponSlotIndex,
} from './types';

export interface AbilityTargetOutcome {
  readonly targetId: EntityInstanceId;
  readonly targetPos: GridPos;
  readonly targetName?: string;
  readonly hit: boolean;
  readonly hitChance: number;
  readonly effectiveCover: CoverLevel;
  readonly missReason?: AttackMissReason;
  readonly coverObstacleTile?: GridPos;
  readonly coverObstaclePoint?: { readonly x: number; readonly y: number };
  readonly missSide?: -1 | 1;
}

export type DomainEvent =
  // Walka i Arena
  | { readonly type: 'EnemyTurnPhaseStarted'; readonly turn: number; readonly enemyCount: number }
  | {
      readonly type: 'TurnStarted';
      readonly turn: number;
      readonly activeEntityId: EntityInstanceId;
      readonly isHero: boolean;
      readonly actorName: string;
      readonly actorPos?: GridPos;
    }
  | { readonly type: 'TurnEnded'; readonly turn: number; readonly activeEntityId: EntityInstanceId }
  | {
      readonly type: 'EntityMoved';
      readonly entityId: EntityInstanceId;
      readonly from: GridPos;
      readonly to: GridPos;
      readonly path: readonly GridPos[];
      readonly moveKind?: MoveKind;
    }
  | { readonly type: 'EntityDefended'; readonly entityId: EntityInstanceId; readonly pos: GridPos; readonly hasShield: boolean }
  | { readonly type: 'WeaponSwitched'; readonly entityId: EntityInstanceId; readonly slot: WeaponSlotIndex }
  | {
      readonly type: 'AttackResolved';
      readonly attackerId: EntityInstanceId;
      readonly attackerName: string;
      readonly targetId: EntityInstanceId;
      readonly targetName: string;
      readonly attackerPos: GridPos;
      readonly targetPos: GridPos;
      readonly attackCategory: AttackCategory;
      readonly damageType: DamageType;
      readonly weaponId?: WeaponId;
      readonly hit: boolean;
      readonly evaded: boolean;
      readonly blocked: boolean;
      readonly crit: boolean;
      readonly damage: number;
      readonly hitChance: number;
      readonly effectiveCover: CoverLevel;
      readonly missReason?: AttackMissReason;
      readonly coverObstacleTile?: GridPos;
      readonly coverObstaclePoint?: { readonly x: number; readonly y: number };
      readonly missSide?: -1 | 1;
      readonly remainingHpAfter?: number;
    }
  | {
      readonly type: 'AbilityCast';
      readonly casterId: EntityInstanceId;
      readonly casterName: string;
      readonly casterPos: GridPos;
      readonly abilityId: AbilityId;
      readonly abilityName: string;
      readonly targetPos: GridPos;
      readonly affectedTiles: readonly GridPos[];
      readonly vfxKind: AbilityVfxKind;
      readonly vfxColor: number;
      readonly vfxSecondaryColor?: number;
      readonly targetOutcomes: readonly AbilityTargetOutcome[];
    }
  | {
      readonly type: 'AbilityMissed';
      readonly casterId: EntityInstanceId;
      readonly casterName: string;
      readonly abilityId: AbilityId;
      readonly abilityName: string;
      readonly targetId: EntityInstanceId;
      readonly targetName: string;
      readonly targetPos: GridPos;
      readonly hitChance: number;
      readonly effectiveCover: CoverLevel;
      readonly missReason: AttackMissReason;
      readonly coverObstacleTile?: GridPos;
      readonly coverObstaclePoint?: { readonly x: number; readonly y: number };
      readonly missSide: -1 | 1;
    }
  | {
      readonly type: 'DamageDealt';
      readonly sourceId: string;
      readonly sourceEntityId?: EntityInstanceId;
      readonly targetId: EntityInstanceId;
      readonly targetPos?: GridPos;
      readonly amount: number;
      readonly damageType: DamageType;
      readonly remainingHpAfter?: number;
      readonly fromAttackResolved?: boolean;
    }
  | { readonly type: 'EntityHealed'; readonly entityId: EntityInstanceId; readonly amount: number; readonly currentHpAfter?: number }
  | { readonly type: 'StatusApplied'; readonly entityId: EntityInstanceId; readonly statusId: StatusId; readonly stacks: number; readonly durationTurns: number }
  | { readonly type: 'StatusTicked'; readonly entityId: EntityInstanceId; readonly statusId: StatusId; readonly damageOrHeal: number }
  | { readonly type: 'StatusExpired'; readonly entityId: EntityInstanceId; readonly statusId: StatusId }
  | {
      readonly type: 'EnemyTelegraphed';
      readonly sourceEntityId: EntityInstanceId;
      readonly telegraphId: string;
      readonly tiles: readonly GridPos[];
      readonly triggersOnTurn: number;
      readonly damageType: DamageType;
      readonly label: string;
    }
  | {
      readonly type: 'TelegraphTriggered';
      readonly telegraphId: string;
      readonly tiles: readonly GridPos[];
      readonly damageType: DamageType;
    }
  | {
      readonly type: 'InteractableHarvested';
      readonly interactableInstanceId: string;
      readonly pos: GridPos;
      readonly removed: boolean;
      readonly floatingText?: { readonly text: string; readonly color: string };
    }
  | { readonly type: 'TileChanged'; readonly pos: GridPos; readonly previousTile: TileKind; readonly newTile: TileKind }
  | { readonly type: 'BossPhaseChanged'; readonly bossEntityId: EntityInstanceId; readonly bossId: BossId; readonly phaseIndex: number; readonly title: string }
  | {
      readonly type: 'EntitySummoned';
      readonly entityId: EntityInstanceId;
      readonly pos: GridPos;
      readonly definitionKind?: 'enemy' | 'boss';
      readonly definitionId?: EnemyId | BossId;
      readonly name?: string;
      readonly maxHp?: number;
      readonly facing?: CardinalDir;
    }
  | { readonly type: 'LootDropped'; readonly itemId?: DreamItemId; readonly quantity?: number; readonly dreamEssence?: number }
  | { readonly type: 'HeroLeveledUp'; readonly entityId: EntityInstanceId; readonly newLevel: number }
  | { readonly type: 'EntityDefeated'; readonly entityId: EntityInstanceId; readonly pos: GridPos; readonly isHero: boolean }
  | { readonly type: 'ArenaCleared'; readonly arenaNodeId: ArenaNodeId; readonly exitPortalPos: GridPos; readonly remainingInteractables: number }
  | { readonly type: 'HeroDefeated'; readonly entityId: EntityInstanceId }
  | { readonly type: 'CombatLogAdded'; readonly turn: number; readonly text: string; readonly category: 'combat' | 'status' | 'ability' | 'feat' | 'system' }
  // Rytuał i Synteza Książek
  | { readonly type: 'RitualBooksConsumed'; readonly consumedBooks: readonly BookInstance[]; readonly startingHeroLevel: number; readonly domainLevels: Partial<Record<DomainId, BookLevel>> }
  | { readonly type: 'RitualCandidatesRolled'; readonly candidates: readonly HeroState[]; readonly rerollsRemaining: number }
  | { readonly type: 'RitualHeroSelected'; readonly hero: HeroState }
  | { readonly type: 'DreamBooksSynthesized'; readonly outcome: RunOutcome; readonly totalScore: number; readonly books: readonly BookInstance[] }
  // Mapa i NPC
  | { readonly type: 'DreamNodeEntered'; readonly nodeId: ArenaNodeId }
  | { readonly type: 'ResourceBagChanged'; readonly resources: ResourceBag }
  | { readonly type: 'VendorCampOpened'; readonly arenaNodeId: ArenaNodeId; readonly vendorIds: readonly VendorId[] }
  | { readonly type: 'VendorOfferPurchased'; readonly vendorId: VendorId; readonly offerId: string }
  // Księgarnia i Sesja
  | { readonly type: 'PhaseChanged'; readonly prev: GamePhase; readonly next: GamePhase }
  | { readonly type: 'BookshopDayStarted'; readonly day: number; readonly dailyEventId: ShopEventId }
  | { readonly type: 'BookshopDayClosed'; readonly day: number; readonly booksSold: number; readonly goldEarned: number; readonly reputationEarned: number; readonly newCommissionsCount: number }
  | { readonly type: 'BookSold'; readonly bookId: BookInstanceId; readonly goldEarned: number; readonly customerVisitId: string }
  | { readonly type: 'CommissionCreated'; readonly commission: BookCommissionState }
  | { readonly type: 'CommissionFulfilled'; readonly commissionId: string; readonly bookId: BookInstanceId; readonly rewardGold: number; readonly rewardReputation: number }
  | { readonly type: 'MetaUpgradePurchased'; readonly upgradeId: MetaUpgradeId; readonly newLevel: number; readonly goldSpent: number }
  | { readonly type: 'EmergencyBookGranted'; readonly book: BookInstance }
  | { readonly type: 'ToastEmitted'; readonly kind: 'info' | 'success' | 'warning' | 'error'; readonly message: string };
