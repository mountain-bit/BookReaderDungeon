import { setTile, type CardinalDir, type GridMap, type GridPos } from '../../core/grid';
import { calculateHeroStats } from '../../core/hero/statCalculator';
import type { GameRegistries } from '../../core/registry/GameRegistries';
import type { DomainEvent } from '../../core/shared/domainEvents';
import type {
  ArenaNodeId,
  ArenaPhase,
  BossId,
  EnemyId,
  EntityInstanceId,
  HeroClassId,
  InteractableId,
  SaveGameState,
  StatusInstance,
  TelegraphZone,
} from '../../core/shared/types';
import type { ArenaVisualVitalsPayload } from '../../events';

/**
 * Czysty wizualny snapshot jednostki na arenie (bez ukrytego pola `intent` — Resolution K-1).
 */
export interface VisualEntitySnapshot {
  entityId: EntityInstanceId;
  isHero: boolean;
  definitionKind?: 'enemy' | 'boss';
  definitionId: HeroClassId | EnemyId | BossId;
  name: string;
  pos: GridPos;
  facing: CardinalDir;
  maxHp: number;
  currentHp: number;
  mana: number;
  maxMana: number;
  remainingAp: number;
  remainingMp: number;
  defending: boolean;
  bossPhaseIndex?: number;
  statuses: StatusInstance[];
  alive: boolean;
}

export interface VisualInteractableSnapshot {
  instanceId: string;
  interactableId: InteractableId;
  pos: GridPos;
  usesRemaining: number;
}

export interface VisualBoardSnapshot {
  arenaNodeId: ArenaNodeId;
  turn: number;
  activePhase: ArenaPhase;
  grid: GridMap;
  entities: Map<EntityInstanceId, VisualEntitySnapshot>;
  heroEntityId: EntityInstanceId;
  interactables: VisualInteractableSnapshot[];
  activeTelegraphs: TelegraphZone[];
  exitPortalUnlocked: boolean;
  exitPortalPos: GridPos;
  heroMaxHp: number;
  heroMaxMana: number;
}

function clonePos(pos: GridPos): GridPos {
  return { x: pos.x, y: pos.y };
}

function cloneStatuses(statuses: readonly StatusInstance[]): StatusInstance[] {
  return statuses.map((s) => ({ ...s }));
}

function cloneGrid(grid: GridMap): GridMap {
  return {
    width: grid.width,
    height: grid.height,
    tiles: [...grid.tiles],
  };
}

function cloneTelegraph(tele: TelegraphZone): TelegraphZone {
  return {
    ...tele,
    tiles: tele.tiles.map(clonePos),
  };
}

/**
 * Tworzy początkowy wizualny snapshot areny z aktualnego stanu `SaveGameState`.
 */
export function createVisualBoardSnapshot(
  state: SaveGameState,
  registries: GameRegistries,
): VisualBoardSnapshot | null {
  const dream = state.activeDream;
  const hero = dream?.hero;
  const arena = dream?.activeArenaState;
  if (!dream || !hero || !arena) {
    return null;
  }

  const heroStats = calculateHeroStats(hero, registries);
  const heroMaxHp = heroStats.derived.maxHp;
  const heroMaxMana = heroStats.derived.maxMana;

  const entities = new Map<EntityInstanceId, VisualEntitySnapshot>();

  entities.set(hero.entityId, {
    entityId: hero.entityId,
    isHero: true,
    definitionId: hero.classId,
    name: hero.name,
    pos: clonePos(arena.heroPos),
    facing: arena.heroFacing,
    maxHp: heroMaxHp,
    currentHp: hero.currentHp,
    mana: hero.currentMana,
    maxMana: heroMaxMana,
    remainingAp: arena.heroRemainingAp,
    remainingMp: arena.heroRemainingMp,
    defending: arena.heroDefending,
    statuses: cloneStatuses(hero.statuses),
    alive: hero.currentHp > 0 && arena.activePhase !== 'hero_defeated',
  });

  for (const enemy of arena.enemies) {
    entities.set(enemy.entityId, {
      entityId: enemy.entityId,
      isHero: false,
      definitionKind: enemy.definitionKind,
      definitionId: enemy.definitionId,
      name: enemy.name,
      pos: clonePos(enemy.pos),
      facing: enemy.facing,
      maxHp: enemy.maxHp,
      currentHp: enemy.currentHp,
      mana: 0,
      maxMana: 0,
      remainingAp: 0,
      remainingMp: 0,
      defending: false,
      ...(enemy.currentBossPhaseIndex !== undefined
        ? { bossPhaseIndex: enemy.currentBossPhaseIndex }
        : {}),
      statuses: cloneStatuses(enemy.statuses),
      alive: enemy.currentHp > 0,
    });
  }

  return {
    arenaNodeId: arena.arenaNodeId,
    turn: arena.turn,
    activePhase: arena.activePhase,
    grid: cloneGrid(arena.grid),
    entities,
    heroEntityId: hero.entityId,
    interactables: arena.interactables.map((inter) => ({
      instanceId: inter.instanceId,
      interactableId: inter.interactableId,
      pos: clonePos(inter.pos),
      usesRemaining: inter.usesRemaining,
    })),
    activeTelegraphs: arena.activeTelegraphs.map(cloneTelegraph),
    exitPortalUnlocked: arena.exitPortalUnlocked,
    exitPortalPos: clonePos(arena.exitPortalPos),
    heroMaxHp,
    heroMaxMana,
  };
}

/**
 * Tworzy głęboką kopię `VisualBoardSnapshot` bezpieczną do krokowych mutacji animacyjnych.
 */
export function cloneVisualBoardSnapshot(snap: VisualBoardSnapshot): VisualBoardSnapshot {
  const entities = new Map<EntityInstanceId, VisualEntitySnapshot>();
  for (const [id, ent] of snap.entities.entries()) {
    entities.set(id, {
      ...ent,
      pos: clonePos(ent.pos),
      statuses: cloneStatuses(ent.statuses),
    });
  }

  return {
    arenaNodeId: snap.arenaNodeId,
    turn: snap.turn,
    activePhase: snap.activePhase,
    grid: cloneGrid(snap.grid),
    entities,
    heroEntityId: snap.heroEntityId,
    interactables: snap.interactables.map((i) => ({
      ...i,
      pos: clonePos(i.pos),
    })),
    activeTelegraphs: snap.activeTelegraphs.map(cloneTelegraph),
    exitPortalUnlocked: snap.exitPortalUnlocked,
    exitPortalPos: clonePos(snap.exitPortalPos),
    heroMaxHp: snap.heroMaxHp,
    heroMaxMana: snap.heroMaxMana,
  };
}

/**
 * Konwertuje bieżący snapshot wizualny do payloadu HUD (`arena:visual_vitals`).
 */
export function toVisualVitalsPayload(snap: VisualBoardSnapshot): ArenaVisualVitalsPayload {
  const hero = snap.entities.get(snap.heroEntityId);
  const enemyHpById: Record<EntityInstanceId, number> = {};

  for (const ent of snap.entities.values()) {
    if (!ent.isHero) {
      enemyHpById[ent.entityId] = ent.alive ? ent.currentHp : 0;
    }
  }

  return {
    turn: snap.turn,
    activePhase: snap.activePhase,
    heroCurrentHp: hero ? (hero.alive ? hero.currentHp : 0) : 0,
    heroMaxHp: snap.heroMaxHp,
    heroMana: hero?.mana ?? 0,
    heroMaxMana: snap.heroMaxMana,
    heroRemainingAp: hero?.remainingAp ?? 0,
    heroRemainingMp: hero?.remainingMp ?? 0,
    enemyHpById,
  };
}

function updateHorizontalFacing(ent: VisualEntitySnapshot, fromX: number, toX: number): void {
  if (toX > fromX) {
    ent.facing = 'E';
  } else if (toX < fromX) {
    ent.facing = 'W';
  }
}

/**
 * Aplikuje pojedynczy `DomainEvent` na roboczy `VisualBoardSnapshot` podczas sekwencji animacji.
 */
export function applyEventToVisualSnapshot(snap: VisualBoardSnapshot, evt: DomainEvent): void {
  switch (evt.type) {
    case 'EnemyTurnPhaseStarted': {
      snap.activePhase = 'enemy_turn';
      const hero = snap.entities.get(snap.heroEntityId);
      if (hero) {
        hero.remainingAp = 0;
        hero.remainingMp = 0;
      }
      break;
    }
    case 'TurnStarted': {
      snap.turn = evt.turn;
      if (evt.isHero) {
        snap.activePhase = 'player_turn';
        const hero = snap.entities.get(snap.heroEntityId);
        if (hero) {
          hero.defending = false;
        }
      }
      break;
    }
    case 'EntityMoved': {
      const ent = snap.entities.get(evt.entityId);
      if (ent) {
        updateHorizontalFacing(ent, evt.from.x, evt.to.x);
        ent.pos = clonePos(evt.to);
      }
      break;
    }
    case 'EntityDefended': {
      const ent = snap.entities.get(evt.entityId) ?? snap.entities.get(snap.heroEntityId);
      if (ent) {
        ent.defending = true;
      }
      break;
    }
    case 'AttackResolved': {
      const attacker = snap.entities.get(evt.attackerId);
      if (attacker) {
        updateHorizontalFacing(attacker, attacker.pos.x, evt.targetPos.x);
      }
      const target = snap.entities.get(evt.targetId);
      if (target && evt.remainingHpAfter !== undefined) {
        target.currentHp = Math.max(0, evt.remainingHpAfter);
      }
      break;
    }
    case 'DamageDealt': {
      const target = snap.entities.get(evt.targetId);
      if (target) {
        if (evt.remainingHpAfter !== undefined) {
          target.currentHp = Math.max(0, evt.remainingHpAfter);
        } else if (!evt.fromAttackResolved) {
          target.currentHp = Math.max(0, target.currentHp - evt.amount);
        }
      }
      break;
    }
    case 'EntityHealed': {
      const ent = snap.entities.get(evt.entityId);
      if (ent) {
        if (evt.currentHpAfter !== undefined) {
          ent.currentHp = Math.min(ent.maxHp, Math.max(0, evt.currentHpAfter));
        } else {
          ent.currentHp = Math.min(ent.maxHp, ent.currentHp + Math.max(0, evt.amount));
        }
      }
      break;
    }
    case 'StatusApplied': {
      const ent = snap.entities.get(evt.entityId);
      if (ent) {
        const existingIdx = ent.statuses.findIndex((s) => s.statusId === evt.statusId);
        if (existingIdx >= 0) {
          const existing = ent.statuses[existingIdx];
          if (existing) {
            ent.statuses[existingIdx] = {
              ...existing,
              stacks: Math.max(existing.stacks, evt.stacks),
              remainingTurns: Math.max(existing.remainingTurns, evt.durationTurns),
            };
          }
        } else {
          ent.statuses.push({
            statusId: evt.statusId,
            stacks: evt.stacks,
            remainingTurns: evt.durationTurns,
          });
        }
      }
      break;
    }
    case 'StatusExpired': {
      const ent = snap.entities.get(evt.entityId);
      if (ent) {
        const idx = ent.statuses.findIndex((s) => s.statusId === evt.statusId);
        if (idx >= 0) {
          ent.statuses.splice(idx, 1);
        }
      }
      break;
    }
    case 'StatusTicked': {
      // Zmiany PŻ przy ticku niosą zdarzenia DamageDealt / EntityHealed.
      break;
    }
    case 'EnemyTelegraphed': {
      if (!snap.activeTelegraphs.some((t) => t.id === evt.telegraphId)) {
        snap.activeTelegraphs.push({
          id: evt.telegraphId,
          sourceEntityId: evt.sourceEntityId,
          label: evt.label,
          tiles: evt.tiles.map(clonePos),
          triggersOnTurn: evt.triggersOnTurn,
          damageMin: 0,
          damageMax: 0,
          damageType: evt.damageType,
        });
      }
      break;
    }
    case 'TelegraphTriggered': {
      snap.activeTelegraphs = snap.activeTelegraphs.filter((t) => t.id !== evt.telegraphId);
      break;
    }
    case 'TileChanged': {
      setTile(snap.grid, evt.pos.x, evt.pos.y, evt.newTile);
      break;
    }
    case 'InteractableHarvested': {
      if (evt.removed) {
        snap.interactables = snap.interactables.filter(
          (i) => i.instanceId !== evt.interactableInstanceId,
        );
      } else {
        snap.interactables = snap.interactables.map((i) =>
          i.instanceId === evt.interactableInstanceId
            ? { ...i, usesRemaining: Math.max(0, i.usesRemaining - 1) }
            : i,
        );
      }
      break;
    }
    case 'BossPhaseChanged': {
      const boss = snap.entities.get(evt.bossEntityId);
      if (boss) {
        boss.bossPhaseIndex = evt.phaseIndex;
      }
      break;
    }
    case 'EntitySummoned': {
      if (!snap.entities.has(evt.entityId) && evt.definitionId) {
        const maxHp = evt.maxHp ?? 10;
        snap.entities.set(evt.entityId, {
          entityId: evt.entityId,
          isHero: false,
          definitionKind: evt.definitionKind ?? 'enemy',
          definitionId: evt.definitionId,
          name: evt.name ?? 'Przyzwaniec',
          pos: clonePos(evt.pos),
          facing: evt.facing ?? 'W',
          maxHp,
          currentHp: maxHp,
          mana: 0,
          maxMana: 0,
          remainingAp: 0,
          remainingMp: 0,
          defending: false,
          statuses: [],
          alive: true,
        });
      }
      break;
    }
    case 'EntityDefeated': {
      const ent = snap.entities.get(evt.entityId);
      if (ent) {
        ent.alive = false;
        ent.currentHp = 0;
      }
      if (!evt.isHero) {
        snap.activeTelegraphs = snap.activeTelegraphs.filter(
          (t) => t.sourceEntityId !== evt.entityId,
        );
      }
      break;
    }
    case 'ArenaCleared': {
      snap.activePhase = 'arena_cleared';
      snap.exitPortalUnlocked = true;
      snap.activeTelegraphs = [];
      break;
    }
    case 'HeroDefeated': {
      snap.activePhase = 'hero_defeated';
      const hero = snap.entities.get(snap.heroEntityId);
      if (hero) {
        hero.alive = false;
        hero.currentHp = 0;
      }
      break;
    }
    default:
      break;
  }
}
