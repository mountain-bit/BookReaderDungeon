import { describe, expect, it } from 'vitest';
import { MemoryStorageAdapter } from './core/persistence/storageAdapter';
import { TypedEventBus } from './events';
import { createGameRuntime } from './runtime';

describe('Composition Root (src/game/runtime.ts + 19 rejestrów)', () => {
  it('łączy 19 rejestrów, TypedEventBus oraz pamięć zapisu przez pełną pętlę rozgrywki', () => {
    const storage = new MemoryStorageAdapter();
    const bus = new TypedEventBus();

    const stateChanges: number[] = [];
    const phaseTransitions: Array<{ readonly prev: string; readonly next: string }> = [];
    const domainEventTypes: string[] = [];

    bus.on('state:changed', (s) => stateChanges.push(s.nextUid));
    bus.on('phase:changed', (p) => phaseTransitions.push(p));
    bus.on('domain:event', (e) => domainEventTypes.push(e.type));

    const runtime = createGameRuntime({
      storage,
      bus,
      masterSeed: 909,
      nowIso: () => '2026-11-21T12:00:00.000Z',
    });

    expect(runtime.getRegistries().shelves.size).toBe(6);
    expect(runtime.getState().phase).toBe('bookshop');
    expect(stateChanges.length).toBeGreaterThanOrEqual(1);

    // Komenda przez command:request na czystej szynie zdarzeń
    bus.emit('command:request', { type: 'bookshop/auto_stock' });
    bus.emit('command:request', { type: 'bookshop/open_shop' });
    expect(runtime.getState().bookshop.day).toBe(2);

    // Gdyby po sprzedaży zabrakło książek, można odebrać awaryjną broszurę
    if (Object.keys(runtime.getState().booksById).length === 0) {
      runtime.dispatch({ type: 'bookshop/claim_emergency_book' });
    }

    const firstBook = Object.keys(runtime.getState().booksById)[0]!;
    expect(runtime.dispatch({ type: 'ritual/open' }).ok).toBe(true);
    expect(runtime.dispatch({ type: 'ritual/commit_books', bookIds: [firstBook] }).ok).toBe(true);
    expect(runtime.dispatch({ type: 'ritual/select_hero', candidateIndex: 0 }).ok).toBe(true);

    const startNodeId = runtime.getState().activeDream!.mapState!.startNodeIds[0]!;
    expect(runtime.dispatch({ type: 'dream/enter_node', nodeId: startNodeId }).ok).toBe(true);
    expect(runtime.getState().phase).toBe('dream_arena');

    // Restart runtime ze storage przywraca dokładnie zapisaną arenę i ziarno!
    const snapshotJsonBeforeRestart = JSON.parse(runtime.session.exportSaveJson());
    runtime.dispose();

    const bus2 = new TypedEventBus();
    const restartedPhaseTransitions: Array<{ readonly prev: string; readonly next: string }> = [];
    bus2.on('phase:changed', (p) => restartedPhaseTransitions.push(p));
    bus2.on('domain:event', (e) => domainEventTypes.push(e.type));

    const restarted = createGameRuntime({
      storage,
      bus: bus2,
      masterSeed: 1,
      autoLoad: true,
    });
    expect(JSON.parse(restarted.session.exportSaveJson())).toEqual(snapshotJsonBeforeRestart);

    // Zakończenie snu i powrót z nowymi książkami do księgarni
    expect(restarted.dispatch({ type: 'dream/abandon' }).ok).toBe(true);
    expect(restarted.getState().phase).toBe('dream_summary');
    expect(restarted.dispatch({ type: 'summary/claim' }).ok).toBe(true);
    expect(restarted.getState().phase).toBe('bookshop');
    expect(restarted.getState().meta.totalDreamsCompleted).toBe(1);
    expect(phaseTransitions).toHaveLength(3);
    expect(restartedPhaseTransitions).toHaveLength(2);
    expect(domainEventTypes).toContain('DreamBooksSynthesized');

    restarted.dispose();
  });
});
