import { describe, expect, it, vi } from 'vitest';
import { createDefaultBalanceConfig, createDefaultContentPack } from '../api/types';
import { computeStudioDiff } from './DiffService';
import { HistoryStack } from './HistoryStack';
import { buildPackReferenceGraph, StudioStore } from './StudioStore';

describe('HistoryStack', () => {
  it('obsługuje push, undo, redo i koalescencję po kluczu w oknie 400 ms', () => {
    let stack = HistoryStack.create('v0', { maxSize: 3, coalesceMs: 400 });
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(false);

    // Szybkie wpisywanie z tym samym kluczem powinno zlać się w 1 krok cofania
    stack = stack.push('v1', { coalesceKey: 'title', nowMs: 1000 });
    stack = stack.push('v2', { coalesceKey: 'title', nowMs: 1150 });
    stack = stack.push('v3', { coalesceKey: 'title', nowMs: 1350 });

    expect(stack.present).toBe('v3');
    expect(stack.undoCount).toBe(1);

    // Po > 400 ms powstaje nowy krok
    stack = stack.push('v4', { coalesceKey: 'title', nowMs: 1900 });
    expect(stack.undoCount).toBe(2);

    // Inny klucz też tworzy osobny krok od razu
    stack = stack.push('v5', { coalesceKey: 'desc', nowMs: 1950 });
    expect(stack.undoCount).toBe(3);

    // Przekroczenie maxSize=3 przycina najstarszy wpis
    stack = stack.push('v6', { coalesceKey: 'other', nowMs: 2500 });
    expect(stack.undoCount).toBe(3);

    stack = stack.undo();
    expect(stack.present).toBe('v5');
    expect(stack.canRedo).toBe(true);

    stack = stack.redo();
    expect(stack.present).toBe('v6');
  });
});

describe('DiffService', () => {
  it('wykrywa added, modified, removed w rejestrach oraz zmienione klucze GameBalanceConfig', () => {
    const basePack = createDefaultContentPack();
    const baseWithItems = {
      ...basePack,
      registries: {
        ...basePack.registries,
        weapons: [
          { id: 'weapon:old_blade', name: 'Stary Miecz', tier: 1 },
          { id: 'weapon:rusty_axe', name: 'Zardzewiały Topór', tier: 1 },
        ],
      },
    };

    const draftPack = {
      ...basePack,
      registries: {
        ...basePack.registries,
        weapons: [
          { id: 'weapon:old_blade', name: 'Ulepszony Miecz', tier: 2 },
          { id: 'weapon:new_staff', name: 'Nowy Kostur', tier: 3 },
        ],
      },
    };

    const baseBalance = createDefaultBalanceConfig();
    const draftBalance = {
      ...baseBalance,
      combat: {
        ...baseBalance.combat,
        armorMitigationBase: 120,
      },
    };

    const diff = computeStudioDiff(baseWithItems, draftPack, baseBalance, draftBalance);
    expect(diff.hasChanges).toBe(true);
    expect(diff.totalAdded).toBe(1);
    expect(diff.totalModified).toBe(1);
    expect(diff.totalRemoved).toBe(1);
    expect(diff.totalBalanceChanges).toBe(1);
    expect(diff.balanceChanges[0]).toEqual({
      path: 'combat.armorMitigationBase',
      before: 100,
      after: 120,
    });

    const weaponsDiff = diff.registries.find((r) => r.registryKey === 'weapons');
    expect(weaponsDiff?.added.map((x) => x.id)).toEqual(['weapon:new_staff']);
    expect(weaponsDiff?.removed.map((x) => x.id)).toEqual(['weapon:rusty_axe']);
    expect(weaponsDiff?.modified[0]?.changedFields.map((f) => f.path)).toEqual(['name', 'tier']);
  });
});

describe('StudioStore', () => {
  it('zarządza szkicem, wykonuje wstrzyknięty compileAndValidate, bezpiecznie zmienia ID i cofa zmiany', () => {
    const basePack = createDefaultContentPack();
    const populatedPack = {
      ...basePack,
      registries: {
        ...basePack.registries,
        domains: [{ id: 'domain:botany', name: 'Botanika' }],
        abilities: [{ id: 'ability:thorn_lash', name: 'Bicz Cierni', domainId: 'domain:botany' }],
        weapons: [
          {
            id: 'weapon:thorn_whip',
            name: 'Cierniowy Bicz',
            domainId: 'domain:botany',
            grantedAbilityId: 'ability:thorn_lash',
          },
        ],
      },
    };

    const compileMock = vi.fn(() => ({ ok: true, errors: [], warnings: [] }));
    const store = new StudioStore({
      initialPack: populatedPack,
      initialBalance: createDefaultBalanceConfig(),
      compileAndValidate: compileMock,
    });

    expect(store.getState().dirty).toBe(false);
    expect(compileMock).toHaveBeenCalledTimes(1);

    // Sprawdzenie grafu referencji
    const graph = buildPackReferenceGraph(store.getState().draftPack);
    expect(graph.incomingByNode['domain:botany']?.length).toBe(2);
    expect(graph.outgoingByNode['weapon:thorn_whip']?.map((e) => e.toId)).toEqual([
      'domain:botany',
      'ability:thorn_lash',
    ]);

    // Bezpieczna zmiana ID w całej paczce
    const renameRes = store.renameEntryId('domains', 'domain:botany', 'domain:flora');
    expect(renameRes.ok).toBe(true);
    expect(renameRes.updatedReferencesCount).toBe(2);
    expect(store.getState().dirty).toBe(true);
    expect(store.getState().draftPack.registries.weapons[0]?.domainId).toBe('domain:flora');
    expect(store.getState().draftPack.registries.abilities[0]?.domainId).toBe('domain:flora');

    // Undo przywraca stan bazowy i dirty staje się false
    expect(store.undo()).toBe(true);
    expect(store.getState().draftPack.registries.weapons[0]?.domainId).toBe('domain:botany');
    expect(store.getState().dirty).toBe(false);

    // Redo ponownie aplikuje zmianę
    expect(store.redo()).toBe(true);
    expect(store.getState().draftPack.registries.weapons[0]?.domainId).toBe('domain:flora');
    expect(store.getState().dirty).toBe(true);

    // Mark saved jako baseline czyści dirty
    store.markSavedAsBaseline('rev-123');
    expect(store.getState().dirty).toBe(false);
    expect(store.getState().revision).toBe('rev-123');
  });

  it('wykrywa zerwane referencje w domyślnym walidatorze', () => {
    const basePack = createDefaultContentPack();
    const brokenPack = {
      ...basePack,
      registries: {
        ...basePack.registries,
        weapons: [
          {
            id: 'weapon:broken_sword',
            name: 'Zepsuty Miecz',
            grantedAbilityId: 'ability:non_existent',
          },
        ],
      },
    };

    const store = new StudioStore({
      initialPack: brokenPack,
      initialBalance: createDefaultBalanceConfig(),
    });

    const errors = store.getState().validationIssues.filter((i) => i.severity === 'error');
    expect(errors.length).toBe(1);
    expect(errors[0]?.entryId).toBe('weapon:broken_sword');
    expect(errors[0]?.message).toContain('ability:non_existent');
  });
});
