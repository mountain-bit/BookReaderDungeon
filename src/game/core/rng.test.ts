import { describe, expect, it } from 'vitest';
import { SeededRng } from './rng';

describe('SeededRng (rozszerzony)', () => {
  it('zapisuje i odtwarza stan wewnętrzny dokładnie w środku sekwencji', () => {
    const rng = new SeededRng(98765);
    rng.next();
    rng.next();
    const savedState = rng.getState();

    const expected = [rng.next(), rng.nextInt(1, 100), rng.chance(0.5)];

    const restored = new SeededRng(1);
    restored.setState(savedState);
    const actual = [restored.next(), restored.nextInt(1, 100), restored.chance(0.5)];

    expect(actual).toEqual(expected);
  });

  it('tworzy deterministyczne, niezależne sub-generatory przez fork()', () => {
    const a = new SeededRng(500);
    const b = new SeededRng(500);

    const forkA1 = a.fork(1);
    const forkB1 = b.fork(1);
    const forkA2 = a.fork(2);

    expect(forkA1.next()).toBe(forkB1.next());
    expect(forkA1.next()).toBe(forkB1.next());
    expect(forkA1.next()).not.toBe(forkA2.next());
    // fork nie zmienia stanu rodzica
    expect(a.next()).toBe(b.next());
  });

  it('losuje w zakresie nextFloat oraz obsługuje pick i błędy pustej tablicy', () => {
    const rng = new SeededRng(42);
    for (let i = 0; i < 50; i += 1) {
      const f = rng.nextFloat(2.5, 5.5);
      expect(f).toBeGreaterThanOrEqual(2.5);
      expect(f).toBeLessThan(5.5);
    }

    const items = ['a', 'b', 'c'] as const;
    const picked = rng.pick(items);
    expect(items).toContain(picked);
    expect(() => rng.pick([])).toThrow();
  });

  it('losuje ważone elementy przez pickWeighted i waliduje wagi', () => {
    const rng = new SeededRng(77);
    let rareCount = 0;
    let commonCount = 0;

    for (let i = 0; i < 200; i += 1) {
      const choice = rng.pickWeighted([
        { item: 'common', weight: 9 },
        { item: 'rare', weight: 1 },
        { item: 'zero', weight: 0 },
      ]);
      expect(choice).not.toBe('zero');
      if (choice === 'rare') rareCount += 1;
      if (choice === 'common') commonCount += 1;
    }

    expect(commonCount).toBeGreaterThan(rareCount);
    expect(() => rng.pickWeighted([])).toThrow();
    expect(() => rng.pickWeighted([{ item: 'x', weight: 0 }])).toThrow();
  });

  it('tasuje tablicę bez mutowania oryginału (shuffle)', () => {
    const rngA = new SeededRng(123);
    const rngB = new SeededRng(123);
    const original = [1, 2, 3, 4, 5, 6, 7, 8];

    const shuffledA = rngA.shuffle(original);
    const shuffledB = rngB.shuffle(original);

    expect(original).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(shuffledA).toEqual(shuffledB);
    expect([...shuffledA].sort((x, y) => x - y)).toEqual(original);
  });
});
