import type { VisibilityCoverReport } from './core/coverLos';
import type { GridPos } from './core/grid';
import type { DomainEvent } from './core/shared/domainEvents';
import type {
  AbilityId,
  ArenaNodeId,
  ArenaPhase,
  DecorationId,
  EntityInstanceId,
  GameCommand,
  GamePhase,
  SaveGameState,
  ShelfId,
  WeaponSlotIndex,
} from './core/shared/types';

export interface HudStatusPayload {
  seed: number;
  playerPos: GridPos;
  hoveredTile: GridPos | null;
}

export type ArenaTargetingMode =
  | { readonly kind: 'default' }
  | { readonly kind: 'attack'; readonly slot: WeaponSlotIndex }
  | { readonly kind: 'ability'; readonly abilityId: AbilityId }
  | { readonly kind: 'interact' };

export type BookshopInteractionMode =
  | { readonly kind: 'inspect' }
  | {
      readonly kind: 'place_furniture';
      readonly furnitureKind: 'shelf' | 'decor';
      readonly defId: ShelfId | DecorationId;
    }
  | {
      readonly kind: 'move_furniture';
      readonly furnitureKind: 'shelf' | 'decor';
      readonly instanceId: string;
    };

export interface MoveHoverPreview {
  readonly reachable: boolean;
  readonly pathCost: number;
  readonly apCost: number;
  readonly remainingMpAfter: number;
  readonly freeExploration: boolean;
}

export interface ArenaTileHoverPayload {
  readonly pos: GridPos | null;
  readonly coverReport: VisibilityCoverReport | null;
  readonly hoveredEnemyId: EntityInstanceId | null;
  readonly hoveredInteractableId: string | null;
  readonly movePreview: MoveHoverPreview | null;
}

export type PlaybackSpeedMultiplier = 1 | 2;

export interface ArenaPlaybackStatePayload {
  readonly playing: boolean;
  readonly phaseBanner: string | null;
  readonly activeActorId: EntityInstanceId | null;
  readonly activeActorName: string | null;
  readonly isEnemyTurn: boolean;
  readonly speedMultiplier: PlaybackSpeedMultiplier;
  readonly pendingDefeatTransition: boolean;
}

export type ArenaPlaybackControlPayload =
  | { readonly action: 'set_speed'; readonly speed: PlaybackSpeedMultiplier }
  | { readonly action: 'toggle_speed' }
  | { readonly action: 'skip' };

export interface ArenaVisualVitalsPayload {
  readonly turn: number;
  readonly activePhase: ArenaPhase;
  readonly heroCurrentHp: number;
  readonly heroMaxHp: number;
  readonly heroMana: number;
  readonly heroMaxMana: number;
  readonly heroRemainingAp: number;
  readonly heroRemainingMp: number;
  readonly enemyHpById: Readonly<Record<EntityInstanceId, number>>;
}

export interface ContentReloadedEventPayload {
  readonly registries: import('./core/registry/GameRegistries').GameRegistries;
  readonly balance: import('./core/balance/balanceConfig').GameBalanceConfig;
  readonly invalidatedVisualIds?: readonly string[];
  readonly warnings: readonly string[];
}

export interface GameEvents {
  'hud:status': HudStatusPayload;
  'state:changed': SaveGameState;
  'domain:event': DomainEvent;
  'phase:changed': { readonly prev: GamePhase; readonly next: GamePhase };
  'toast': { readonly kind: 'info' | 'success' | 'warning' | 'error'; readonly message: string };
  'command:request': GameCommand;
  'arena:targeting_changed': ArenaTargetingMode;
  'arena:tile_hovered': ArenaTileHoverPayload;
  'arena:playback_state': ArenaPlaybackStatePayload;
  'arena:playback_control': ArenaPlaybackControlPayload;
  'arena:visual_event_played': DomainEvent;
  'arena:visual_vitals': ArenaVisualVitalsPayload;
  'bookshop:mode_changed': BookshopInteractionMode;
  'bookshop:shelf_selected': { readonly shelfInstanceId: string | null };
  'dreammap:node_hovered': { readonly nodeId: ArenaNodeId | null };
  'content:reloaded': ContentReloadedEventPayload;
}

type RegisteredListener = {
  readonly fn: (payload: unknown) => void;
  readonly context?: unknown;
  readonly once: boolean;
};

/**
 * Czysta szyna zdarzeń w TypeScript (ZERO zależności od Phaser/DOM).
 */
export class TypedEventBus {
  private readonly listeners = new Map<keyof GameEvents, Set<RegisteredListener>>();

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const bucket = this.listeners.get(event);
    if (!bucket || bucket.size === 0) return;

    for (const entry of [...bucket]) {
      if (entry.once) {
        bucket.delete(entry);
      }
      entry.fn.call(entry.context, payload);
    }
  }

  on<K extends keyof GameEvents>(
    event: K,
    listener: (payload: GameEvents[K]) => void,
    context?: unknown,
  ): () => void {
    const bucket = this.getOrCreateBucket(event);
    const entry: RegisteredListener = {
      fn: listener as (payload: unknown) => void,
      context,
      once: false,
    };
    bucket.add(entry);
    return () => {
      bucket.delete(entry);
    };
  }

  once<K extends keyof GameEvents>(
    event: K,
    listener: (payload: GameEvents[K]) => void,
    context?: unknown,
  ): () => void {
    const bucket = this.getOrCreateBucket(event);
    const entry: RegisteredListener = {
      fn: listener as (payload: unknown) => void,
      context,
      once: true,
    };
    bucket.add(entry);
    return () => {
      bucket.delete(entry);
    };
  }

  off<K extends keyof GameEvents>(
    event: K,
    listener: (payload: GameEvents[K]) => void,
    context?: unknown,
  ): void {
    const bucket = this.listeners.get(event);
    if (!bucket) return;
    for (const entry of [...bucket]) {
      if (
        entry.fn === (listener as (payload: unknown) => void) &&
        (context === undefined || entry.context === context)
      ) {
        bucket.delete(entry);
      }
    }
  }

  clear(): void {
    this.listeners.clear();
  }

  private getOrCreateBucket<K extends keyof GameEvents>(event: K): Set<RegisteredListener> {
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set<RegisteredListener>();
      this.listeners.set(event, bucket);
    }
    return bucket;
  }
}

export const eventBus = new TypedEventBus();
