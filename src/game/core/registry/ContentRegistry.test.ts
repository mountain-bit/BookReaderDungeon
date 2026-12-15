import { describe, expect, it } from 'vitest';
import {
  DuplicateRegistryIdError,
  FrozenRegistryError,
  InvalidRegistryPrefixError,
  UnknownRegistryIdError,
} from '../shared/errors';
import { clampBookLevel, toRomanLevel } from '../shared/roman';
import { ContentRegistry, type RegistryEntry } from './ContentRegistry';
import {
  createEmptyGameRegistries,
  freezeGameRegistries,
  type DomainDefinition,
  type GameRegistries,
} from './GameRegistries';
import { validateGameRegistries } from './validation';

interface MockEntry extends RegistryEntry<`mock:${string}`> {
  readonly value: number;
}

describe('ContentRegistry, walidacja i helpery BookLevel', () => {
  it('waliduje prefiksy ID, duplikaty, zamrożenie i get vs tryGet', () => {
    const reg = new ContentRegistry<MockEntry, `mock:${string}`>('mocks', 'mock:');

    expect(() =>
      reg.register({ id: 'bad:one' as `mock:${string}`, name: 'Zły', value: 1 }),
    ).toThrow(InvalidRegistryPrefixError);

    reg.registerMany([
      { id: 'mock:alpha', name: 'Alfa', value: 10, tags: ['core'] },
      { id: 'mock:beta', name: 'Beta', value: 20 },
    ]);

    expect(() =>
      reg.register({ id: 'mock:alpha', name: 'Duplikat', value: 99 }),
    ).toThrow(DuplicateRegistryIdError);

    expect(reg.get('mock:alpha').value).toBe(10);
    expect(reg.tryGet('mock:missing')).toBeUndefined();
    expect(() => reg.get('mock:missing')).toThrow(UnknownRegistryIdError);
    expect(reg.filter((e) => e.value >= 15)).toHaveLength(1);
    expect(reg.ids()).toEqual(['mock:alpha', 'mock:beta']);

    reg.freeze();
    expect(reg.isFrozen()).toBe(true);
    expect(() =>
      reg.register({ id: 'mock:gamma', name: 'Gamma', value: 30 }),
    ).toThrow(FrozenRegistryError);
  });

  it('tworzy 19 rejestrów w createEmptyGameRegistries i wykrywa zepsute referencje', () => {
    const registries = createEmptyGameRegistries();
    expect(Object.keys(registries)).toHaveLength(19);
    expect(validateGameRegistries(registries)).toEqual([]);

    const brokenDomain: DomainDefinition = {
      id: 'domain:biology',
      name: 'Biologia',
      description: 'Test',
      colorHex: '#3FA34D',
      iconKey: 'dom_bio',
      statWeights: { intelligence: 1 },
      preferredClassTags: [],
      preferredWeaponTags: [],
      preferredArmorTags: [],
      preferredShieldTags: [],
      preferredFeatTags: [],
      unlockTiers: [{ minLevel: 3, title: 'T', description: 'D', abilityIds: ['ability:missing'] }],
      actionCategoryWeights: {},
      preferredSourceTags: [],
      titleTemplate: {
        domainGenitive: 'Biologii',
        motifsGenitive: ['Ziół'],
        motifsLocative: ['Ziołach'],
        secondarySuffixes: ['i Cierni'],
      },
      validateReferences(regs: GameRegistries): string[] {
        const errs: string[] = [];
        for (const tier of this.unlockTiers) {
          for (const abId of tier.abilityIds ?? []) {
            if (!regs.abilities.has(abId)) {
              errs.push(`Brak zdolności ${abId}`);
            }
          }
        }
        return errs;
      },
    };

    registries.domains.register(brokenDomain);
    freezeGameRegistries(registries);

    const errors = validateGameRegistries(registries);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('ability:missing');
  });

  it('konwertuje poziomy książek 1..20 na rzymskie I..XX oraz przycina wartości graniczne', () => {
    expect(toRomanLevel(1)).toBe('I');
    expect(toRomanLevel(2)).toBe('II');
    expect(toRomanLevel(4)).toBe('IV');
    expect(toRomanLevel(9)).toBe('IX');
    expect(toRomanLevel(14)).toBe('XIV');
    expect(toRomanLevel(20)).toBe('XX');

    expect(clampBookLevel(-5)).toBe(1);
    expect(clampBookLevel(3.6)).toBe(4);
    expect(clampBookLevel(99)).toBe(20);
    expect(clampBookLevel(Number.NaN)).toBe(1);
  });
});
