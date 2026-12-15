export interface HistoryEntry<T> {
  readonly state: T;
  readonly label?: string;
  readonly coalesceKey?: string;
  readonly timestampMs: number;
}

export interface HistoryPushOptions {
  readonly label?: string;
  readonly coalesceKey?: string;
  readonly nowMs?: number;
}

export interface HistoryStackOptions {
  readonly maxSize?: number;
  readonly coalesceMs?: number;
}

/**
 * Niemutowalny stos Undo/Redo z limitem kroków (domyślnie 50)
 * i koalescencją kolejnych zmian dla tego samego `coalesceKey` w oknie 400 ms.
 */
export class HistoryStack<T> {
  public readonly maxSize: number;
  public readonly coalesceMs: number;
  public readonly past: readonly HistoryEntry<T>[];
  public readonly present: T;
  public readonly future: readonly HistoryEntry<T>[];

  private constructor(
    present: T,
    past: readonly HistoryEntry<T>[],
    future: readonly HistoryEntry<T>[],
    maxSize: number,
    coalesceMs: number,
  ) {
    this.present = present;
    this.past = past;
    this.future = future;
    this.maxSize = maxSize;
    this.coalesceMs = coalesceMs;
  }

  static create<T>(initialState: T, options: HistoryStackOptions = {}): HistoryStack<T> {
    return new HistoryStack(
      initialState,
      [],
      [],
      Math.max(1, options.maxSize ?? 50),
      Math.max(0, options.coalesceMs ?? 400),
    );
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  get undoCount(): number {
    return this.past.length;
  }

  get redoCount(): number {
    return this.future.length;
  }

  get lastUndoLabel(): string | undefined {
    const last = this.past[this.past.length - 1];
    return last?.label;
  }

  get nextRedoLabel(): string | undefined {
    const next = this.future[0];
    return next?.label;
  }

  push(nextState: T, options: HistoryPushOptions = {}): HistoryStack<T> {
    if (Object.is(nextState, this.present)) {
      return this;
    }

    const nowMs = options.nowMs ?? Date.now();
    const lastPast = this.past[this.past.length - 1];

    if (
      options.coalesceKey !== undefined &&
      lastPast !== undefined &&
      lastPast.coalesceKey === options.coalesceKey &&
      nowMs - lastPast.timestampMs <= this.coalesceMs
    ) {
      const updatedPast = [
        ...this.past.slice(0, -1),
        {
          ...lastPast,
          label: options.label ?? lastPast.label,
          timestampMs: nowMs,
        },
      ];
      return new HistoryStack(nextState, updatedPast, [], this.maxSize, this.coalesceMs);
    }

    const nextPastRaw: readonly HistoryEntry<T>[] = [
      ...this.past,
      {
        state: this.present,
        label: options.label,
        coalesceKey: options.coalesceKey,
        timestampMs: nowMs,
      },
    ];
    const trimmedPast =
      nextPastRaw.length > this.maxSize
        ? nextPastRaw.slice(nextPastRaw.length - this.maxSize)
        : nextPastRaw;

    return new HistoryStack(nextState, trimmedPast, [], this.maxSize, this.coalesceMs);
  }

  undo(): HistoryStack<T> {
    if (this.past.length === 0) {
      return this;
    }
    const previous = this.past[this.past.length - 1];
    if (previous === undefined) {
      return this;
    }
    const nextPast = this.past.slice(0, -1);
    const nextFuture: readonly HistoryEntry<T>[] = [
      {
        state: this.present,
        label: previous.label,
        timestampMs: previous.timestampMs,
      },
      ...this.future,
    ];
    return new HistoryStack(previous.state, nextPast, nextFuture, this.maxSize, this.coalesceMs);
  }

  redo(): HistoryStack<T> {
    if (this.future.length === 0) {
      return this;
    }
    const next = this.future[0];
    if (next === undefined) {
      return this;
    }
    const nextFuture = this.future.slice(1);
    const nextPastRaw: readonly HistoryEntry<T>[] = [
      ...this.past,
      {
        state: this.present,
        label: next.label,
        timestampMs: next.timestampMs,
      },
    ];
    const trimmedPast =
      nextPastRaw.length > this.maxSize
        ? nextPastRaw.slice(nextPastRaw.length - this.maxSize)
        : nextPastRaw;
    return new HistoryStack(next.state, trimmedPast, nextFuture, this.maxSize, this.coalesceMs);
  }

  reset(newState: T): HistoryStack<T> {
    return new HistoryStack(newState, [], [], this.maxSize, this.coalesceMs);
  }
}
