export * from './ids';
export * from './roman';
export * from './baseTypes';
export * from './bookHelpers';
export * from './dreamTypes';
export * from './combatTypes';

export type {
  CardinalDir,
  CoverLevel,
  GridMap,
  GridPos,
  TileKind,
  TilePropertyDef,
} from '../grid';

export type {
  CellCoverInfo,
  CoverGridView,
  HitChanceBreakdown,
  Point2D,
  SightlineRayResult,
  SightlineRayStatus,
  VisibilityCoverParams,
  VisibilityCoverReport,
} from '../coverLos';

import type { GridPos } from '../grid';
import type {
  AbilityId,
  ArenaNodeId,
  BookInstanceId,
  DecorationId,
  MetaUpgradeId,
  ShelfId,
  VendorId,
} from './ids';
import type {
  BookInstance,
  BookshopState,
  DreamRunTelemetry,
  GamePhase,
  HeroState,
  MetaProgressionState,
  ResourceBag,
  RunOutcome,
  ShopPricePolicy,
  WeaponSlotIndex,
} from './baseTypes';
import type {
  ActiveVendorState,
  DreamMapState,
  DreamScoreBreakdown,
} from './dreamTypes';
import type { ArenaRuntimeState } from './combatTypes';

export interface DreamSummaryState {
  readonly outcome: RunOutcome;
  readonly telemetry: DreamRunTelemetry;
  readonly scoreBreakdown: DreamScoreBreakdown;
  readonly totalScore: number;
  readonly generatedBooks: readonly BookInstance[];
  readonly claimed: boolean;
}

export interface ActiveDreamState {
  readonly dreamSeed: number;
  readonly rngState: number;
  readonly ritualCommitted: boolean;
  readonly consumedBooks: readonly BookInstance[];
  readonly ritualCandidates: readonly HeroState[];
  readonly rerollsRemaining: number;
  readonly hero: HeroState | null;
  readonly resources: ResourceBag;
  readonly currentNodeId: ArenaNodeId | null;
  readonly mapState: DreamMapState | null;
  readonly activeArenaState: ArenaRuntimeState | null;
  readonly activeVendorState: ActiveVendorState | null;
  readonly telemetry: DreamRunTelemetry;
}

export const SAVE_SCHEMA_VERSION = 2 as const;

export interface SaveGameState {
  readonly schemaVersion: typeof SAVE_SCHEMA_VERSION;
  readonly savedAtIso: string;
  readonly masterSeed: number;
  readonly rngState: number;
  readonly nextUid: number;
  readonly phase: GamePhase;
  readonly booksById: Record<BookInstanceId, BookInstance>;
  readonly bookshop: BookshopState;
  readonly meta: MetaProgressionState;
  readonly activeDream: ActiveDreamState | null;
  readonly lastDreamSummary: DreamSummaryState | null;
}

export type GameCommand =
  // Księgarnia (11)
  | { readonly type: 'bookshop/place_book'; readonly bookId: BookInstanceId; readonly shelfInstanceId: string; readonly slotIndex: number }
  | { readonly type: 'bookshop/remove_book'; readonly shelfInstanceId: string; readonly slotIndex: number }
  | { readonly type: 'bookshop/auto_stock' }
  | { readonly type: 'bookshop/buy_furniture'; readonly kind: 'shelf' | 'decor'; readonly defId: ShelfId | DecorationId; readonly gridPos: GridPos }
  | { readonly type: 'bookshop/move_furniture'; readonly kind: 'shelf' | 'decor'; readonly instanceId: string; readonly gridPos: GridPos }
  | { readonly type: 'bookshop/set_price_policy'; readonly policy: ShopPricePolicy }
  | { readonly type: 'bookshop/fulfill_commission'; readonly commissionId: string; readonly bookId: BookInstanceId }
  | { readonly type: 'bookshop/buy_upgrade'; readonly upgradeId: MetaUpgradeId }
  | { readonly type: 'bookshop/open_shop' }
  | { readonly type: 'bookshop/claim_emergency_book' }
  | { readonly type: 'bookshop/quick_sell_book'; readonly bookId: BookInstanceId }
  // Rytuał Snu (5)
  | { readonly type: 'ritual/open' }
  | { readonly type: 'ritual/cancel' }
  | { readonly type: 'ritual/commit_books'; readonly bookIds: readonly BookInstanceId[] }
  | { readonly type: 'ritual/reroll' }
  | { readonly type: 'ritual/select_hero'; readonly candidateIndex: number }
  // Mapa Snu (2)
  | { readonly type: 'dream/enter_node'; readonly nodeId: ArenaNodeId }
  | { readonly type: 'dream/abandon' }
  // Arena Walki (8)
  | { readonly type: 'arena/move'; readonly target: GridPos }
  | { readonly type: 'arena/attack'; readonly target: GridPos; readonly slot?: WeaponSlotIndex }
  | { readonly type: 'arena/switch_weapon'; readonly slot: WeaponSlotIndex }
  | { readonly type: 'arena/cast_ability'; readonly abilityId: AbilityId; readonly target: GridPos }
  | { readonly type: 'arena/interact'; readonly target?: GridPos; readonly interactableInstanceId?: string }
  | { readonly type: 'arena/defend' }
  | { readonly type: 'arena/end_turn' }
  | { readonly type: 'arena/exit_portal' }
  // NPC (3)
  | { readonly type: 'vendor/select_vendor'; readonly vendorId: VendorId }
  | { readonly type: 'vendor/execute_offer'; readonly offerId: string; readonly targetWeaponSlot?: WeaponSlotIndex }
  | { readonly type: 'vendor/leave' }
  // Podsumowanie Snu (1)
  | { readonly type: 'summary/claim' };
