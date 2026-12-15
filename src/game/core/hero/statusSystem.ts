import type {
  CombatEffect,
  HeroRegistries,
  StatusTickContext,
} from '../registry/definitions';
import type {
  EntityInstanceId,
  StatusId,
  StatusInstance,
  StatusPolarity,
} from '../shared/types';

export interface ApplyStatusRequest {
  readonly statusId: StatusId;
  readonly durationTurns: number;
  readonly stacks?: number;
  readonly sourceEntityId?: EntityInstanceId;
}

/**
 * Aplikuje status na listę statusów jednostki wg polityki stackowania (refresh / stack_intensity / stack_duration / independent).
 */
export function applyStatus(
  statuses: readonly StatusInstance[],
  req: ApplyStatusRequest,
  registries: Pick<HeroRegistries, 'statuses'>,
): readonly StatusInstance[] {
  if (req.durationTurns <= 0) {
    return statuses;
  }
  const def = registries.statuses.get(req.statusId);
  const addStacks = Math.max(1, req.stacks ?? 1);

  if (def.stackPolicy === 'independent') {
    const existingCount = statuses.filter((s) => s.statusId === req.statusId).length;
    if (existingCount >= def.maxStacks) {
      // Odśwież najkrótszą instancję jeśli osiągnięto limit maxStacks
      let minIdx = -1;
      let minTurns = Infinity;
      for (let i = 0; i < statuses.length; i += 1) {
        const s = statuses[i];
        if (s && s.statusId === req.statusId && s.remainingTurns < minTurns) {
          minTurns = s.remainingTurns;
          minIdx = i;
        }
      }
      if (minIdx >= 0) {
        return statuses.map((s, idx) =>
          idx === minIdx
            ? {
                ...s,
                remainingTurns: Math.max(s.remainingTurns, req.durationTurns),
                sourceEntityId: req.sourceEntityId ?? s.sourceEntityId,
              }
            : s,
        );
      }
      return statuses;
    }

    return [
      ...statuses,
      {
        statusId: req.statusId,
        remainingTurns: req.durationTurns,
        stacks: 1,
        sourceEntityId: req.sourceEntityId,
      },
    ];
  }

  const existingIdx = statuses.findIndex((s) => s.statusId === req.statusId);
  if (existingIdx === -1) {
    return [
      ...statuses,
      {
        statusId: req.statusId,
        remainingTurns: req.durationTurns,
        stacks: Math.min(def.maxStacks, addStacks),
        sourceEntityId: req.sourceEntityId,
      },
    ];
  }

  return statuses.map((s, idx) => {
    if (idx !== existingIdx) return s;
    if (def.stackPolicy === 'refresh') {
      return {
        ...s,
        remainingTurns: Math.max(s.remainingTurns, req.durationTurns),
        stacks: Math.min(def.maxStacks, Math.max(s.stacks, addStacks)),
        sourceEntityId: req.sourceEntityId ?? s.sourceEntityId,
      };
    }
    if (def.stackPolicy === 'stack_intensity') {
      return {
        ...s,
        remainingTurns: Math.max(s.remainingTurns, req.durationTurns),
        stacks: Math.min(def.maxStacks, s.stacks + addStacks),
        sourceEntityId: req.sourceEntityId ?? s.sourceEntityId,
      };
    }
    // stack_duration
    return {
      ...s,
      remainingTurns: s.remainingTurns + req.durationTurns,
      stacks: Math.min(def.maxStacks, Math.max(s.stacks, addStacks)),
      sourceEntityId: req.sourceEntityId ?? s.sourceEntityId,
    };
  });
}

export interface TickStatusesResult {
  readonly nextStatuses: readonly StatusInstance[];
  readonly effects: readonly CombatEffect[];
  readonly expiredIds: readonly StatusId[];
}

/**
 * Wykonuje ticki oraz dekrementację czasu trwania statusów dla podanej fazy tury ('turn_start' lub 'turn_end').
 */
export function tickStatuses(
  statuses: readonly StatusInstance[],
  timing: 'turn_start' | 'turn_end',
  baseCtx: Omit<StatusTickContext, 'status'>,
  registries: Pick<HeroRegistries, 'statuses'>,
): TickStatusesResult {
  const nextStatuses: StatusInstance[] = [];
  const effects: CombatEffect[] = [];
  const expiredIds: StatusId[] = [];

  for (const inst of statuses) {
    const def = registries.statuses.tryGet(inst.statusId);
    if (!def) continue;

    if (def.tickTiming === timing && def.onTick) {
      effects.push(
        ...def.onTick({
          ...baseCtx,
          status: inst,
          sourceMeta: {
            stacks: inst.stacks,
            remainingTurns: inst.remainingTurns,
          },
        }),
      );
    }

    const nextTurns =
      def.decrementTiming === timing ? inst.remainingTurns - 1 : inst.remainingTurns;

    if (nextTurns <= 0) {
      expiredIds.push(inst.statusId);
    } else {
      nextStatuses.push({
        ...inst,
        remainingTurns: nextTurns,
      });
    }
  }

  return { nextStatuses, effects, expiredIds };
}

export function removeStatus(
  statuses: readonly StatusInstance[],
  statusId: StatusId,
  stacksToRemove?: number,
): readonly StatusInstance[] {
  if (stacksToRemove === undefined) {
    return statuses.filter((s) => s.statusId !== statusId);
  }

  let toRemove = stacksToRemove;
  const result: StatusInstance[] = [];

  for (const inst of statuses) {
    if (inst.statusId !== statusId || toRemove <= 0) {
      result.push(inst);
      continue;
    }
    if (inst.stacks > toRemove) {
      result.push({ ...inst, stacks: inst.stacks - toRemove });
      toRemove = 0;
    } else {
      toRemove -= inst.stacks;
    }
  }

  return result;
}

export function dispelStatuses(
  statuses: readonly StatusInstance[],
  polarity: StatusPolarity,
  maxCount: number,
  registries: Pick<HeroRegistries, 'statuses'>,
): { readonly nextStatuses: readonly StatusInstance[]; readonly removedIds: readonly StatusId[] } {
  const nextStatuses: StatusInstance[] = [];
  const removedIds: StatusId[] = [];
  let removed = 0;

  for (const inst of statuses) {
    const def = registries.statuses.tryGet(inst.statusId);
    if (def && def.polarity === polarity && removed < maxCount) {
      removed += 1;
      removedIds.push(inst.statusId);
    } else {
      nextStatuses.push(inst);
    }
  }

  return { nextStatuses, removedIds };
}

/**
 * Czyści statusy nieprzechodzące między arenami (K-17).
 */
export function clearNonPersistentStatuses(
  statuses: readonly StatusInstance[],
  registries: Pick<HeroRegistries, 'statuses'>,
): readonly StatusInstance[] {
  return statuses.filter((inst) => {
    const def = registries.statuses.tryGet(inst.statusId);
    return def?.persistsBetweenArenas === true;
  });
}
