import type { EnemyWeaponProfileBlueprint } from '../../../game/core/blueprints/contentPackTypes';
import type { CombatHookBlueprint } from '../../../game/core/blueprints/dsl/combatHooks';
import type { AttackCategory, DamageType } from '../../../game/core/shared/baseTypes';
import type { ContentPackJson } from '../../api/types';
import {
  badge,
  btn,
  checkboxInput,
  clearChildren,
  el,
  fieldRow,
  numberInput,
  sectionCard,
  selectInput,
  textInput,
} from '../../components/devDomHelpers';
import type { DevLibraryModule, StudioContext } from '../../studio/moduleRegistry';
import {
  ATTACK_CATEGORY_OPTIONS,
  DAMAGE_TYPE_OPTIONS,
  renderOptionalNumberControl,
  withOptionalField,
} from './EnemyEditor';

const EWEAPON_PREFIX = 'eweapon:';
const SLUG_RE = /^[a-z0-9_]+$/;

let selectedProfileId: string | null = null;
let profileSearchQuery = '';

function asProfiles(items: readonly Record<string, unknown>[]): readonly EnemyWeaponProfileBlueprint[] {
  return items as unknown as readonly EnemyWeaponProfileBlueprint[];
}

function toRecordArray(items: readonly EnemyWeaponProfileBlueprint[]): readonly Record<string, unknown>[] {
  return items as unknown as readonly Record<string, unknown>[];
}

function renameProfileAcrossPack(
  ctx: StudioContext,
  profiles: readonly EnemyWeaponProfileBlueprint[],
  oldId: string,
  newId: string,
): void {
  const state = ctx.store.getState();
  const pack = state.draftPack;
  let refCount = 0;

  const nextProfiles = profiles.map((p) => (p.id === oldId ? { ...p, id: newId } : p));
  const nextEnemies = pack.registries.enemies.map((e) => {
    if (e.weaponProfileId === oldId) {
      refCount += 1;
      return { ...e, weaponProfileId: newId };
    }
    return e;
  });
  const nextBosses = pack.registries.bosses.map((b) => {
    if (b.weaponProfileId === oldId) {
      refCount += 1;
      return { ...b, weaponProfileId: newId };
    }
    return b;
  });

  const nextPack: ContentPackJson = {
    ...pack,
    registries: {
      ...pack.registries,
      enemies: nextEnemies,
      bosses: nextBosses,
    },
    libraries: {
      ...pack.libraries,
      enemyWeaponProfiles: toRecordArray(nextProfiles),
    },
  };

  selectedProfileId = newId;
  ctx.store.replaceAllDraft(
    nextPack,
    state.draftBalance,
    `Zmiana ID profilu broni ${oldId} -> ${newId}`,
  );
  ctx.notify(
    'success',
    refCount > 0
      ? `Zmieniono ID na "${newId}" (zaktualizowano ${refCount} wrogów/bossów).`
      : `Zmieniono ID na "${newId}".`,
  );
}

/**
 * Edytor biblioteki `libraries/enemyWeaponProfiles.json` (`DevLibraryModule<'enemyWeaponProfiles'>`):
 * pełny CRUD profili broni wrogów wraz z parametrami celności/osłon/penetracji, `CombatHookBlueprint`
 * oraz listą wrogów i bossów korzystających z wybranego profilu.
 */
export const EnemyWeaponProfilesLibrary: DevLibraryModule<'enemyWeaponProfiles'> = {
  libraryKey: 'enemyWeaponProfiles',
  title: 'Profile Broni Wrogów',

  renderLibrary(container, rawItems, ctx, onChange) {
    const profiles = asProfiles(rawItems);
    if (!selectedProfileId || !profiles.some((p) => p.id === selectedProfileId)) {
      selectedProfileId = profiles[0]?.id ?? null;
    }

    const commitProfiles = (next: readonly EnemyWeaponProfileBlueprint[], coalesceKey?: string) => {
      onChange(toRecordArray(next), coalesceKey ? { coalesceKey } : undefined);
    };

    const split = el('div', {
      className: 'dev-registry-split',
      style: { minHeight: '560px', border: '1px solid var(--dev-border)', borderRadius: '8px' },
    });

    // Lewy panel listy profili
    const listPane = el('div', { className: 'dev-entry-list-pane' });
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'dev-input';
    searchInput.placeholder = 'Filtruj profile (eweapon:...)';
    searchInput.value = profileSearchQuery;

    const selected = profiles.find((p) => p.id === selectedProfileId) ?? null;

    const toolbar = el(
      'div',
      { className: 'dev-entry-list-toolbar' },
      searchInput,
      el(
        'div',
        { className: 'dev-row' },
        btn(
          '+ Nowy',
          () => {
            let idx = profiles.length + 1;
            let newId = `${EWEAPON_PREFIX}nowa_bron_${idx}`;
            while (profiles.some((p) => p.id === newId)) {
              idx += 1;
              newId = `${EWEAPON_PREFIX}nowa_bron_${idx}`;
            }
            const created: EnemyWeaponProfileBlueprint = {
              id: newId,
              name: `Nowy Profil Broni ${idx}`,
              weaponLabel: `Broń Przeciwnika ${idx}`,
              attackCategory: 'melee',
              damageType: 'physical',
              attackRange: 1,
              requiresLos: false,
              bypassCoverCheck: true,
              damageMin: 5,
              damageMax: 8,
            };
            selectedProfileId = newId;
            commitProfiles([...profiles, created]);
          },
          { size: 'sm', variant: 'primary' },
        ),
        btn(
          'Duplikuj',
          () => {
            if (!selected) return;
            let idx = 1;
            let copyId = `${selected.id}_copy`;
            while (profiles.some((p) => p.id === copyId)) {
              idx += 1;
              copyId = `${selected.id}_copy_${idx}`;
            }
            const cloned = JSON.parse(JSON.stringify(selected)) as EnemyWeaponProfileBlueprint;
            selectedProfileId = copyId;
            commitProfiles([
              ...profiles,
              {
                ...cloned,
                id: copyId,
                name: `${selected.name} (Kopia)`,
              },
            ]);
          },
          { size: 'sm', disabled: !selected },
        ),
        btn(
          'Usuń',
          () => {
            if (!selected) return;
            const next = profiles.filter((p) => p.id !== selected.id);
            selectedProfileId = next[0]?.id ?? null;
            commitProfiles(next);
          },
          { size: 'sm', variant: 'danger', disabled: !selected },
        ),
      ),
    );

    const listItemsEl = el('div', { className: 'dev-entry-list-items' });
    const editorPane = el('div', { className: 'dev-editor-pane' });

    const renderListItems = () => {
      clearChildren(listItemsEl);
      const q = profileSearchQuery.trim().toLowerCase();
      const filtered = q
        ? profiles.filter(
            (p) =>
              p.id.toLowerCase().includes(q) ||
              p.name.toLowerCase().includes(q) ||
              p.weaponLabel.toLowerCase().includes(q),
          )
        : profiles;

      if (filtered.length === 0) {
        listItemsEl.appendChild(
          el('div', { className: 'dev-empty-state', text: 'Brak profili broni w bibliotece.' }),
        );
        return;
      }

      const pack = ctx.store.getState().draftPack;
      for (const prof of filtered) {
        const usageCount =
          pack.registries.enemies.filter((e) => e.weaponProfileId === prof.id).length +
          pack.registries.bosses.filter((b) => b.weaponProfileId === prof.id).length;

        listItemsEl.appendChild(
          el(
            'button',
            {
              className: prof.id === selectedProfileId ? 'dev-entry-row is-active' : 'dev-entry-row',
              attrs: { type: 'button' },
              onClick: () => {
                selectedProfileId = prof.id;
                renderListItems();
                renderSelectedEditor();
              },
            },
            el(
              'div',
              { className: 'dev-entry-row-title' },
              el('span', { text: prof.name || prof.weaponLabel || '(bez nazwy)' }),
              usageCount > 0 ? badge(`${usageCount}×`, 'accent') : badge('0×', 'default'),
            ),
            el('div', { className: 'dev-entry-row-id', text: `${prof.id} • ${prof.damageMin}-${prof.damageMax} DMG` }),
          ),
        );
      }
    };

    const renderSelectedEditor = () => {
      clearChildren(editorPane);
      const profile = profiles.find((p) => p.id === selectedProfileId);
      if (!profile) {
        editorPane.appendChild(
          el('div', {
            className: 'dev-empty-state',
            text: 'Wybierz profil broni z listy po lewej lub utwórz nowy przyciskiem "+ Nowy".',
          }),
        );
        return;
      }

      const updateProfile = (nextProf: EnemyWeaponProfileBlueprint, ck?: string) => {
        const nextList = profiles.map((p) => (p.id === profile.id ? nextProf : p));
        commitProfiles(nextList, ck);
      };
      const patchProfile = (fields: Partial<EnemyWeaponProfileBlueprint>, ck?: string) => {
        updateProfile({ ...profile, ...fields }, ck);
      };
      const patchOpt = <K extends keyof EnemyWeaponProfileBlueprint>(
        key: K,
        value: EnemyWeaponProfileBlueprint[K] | undefined,
        ck?: string,
      ) => {
        updateProfile(withOptionalField(profile, key, value), ck);
      };

      // Zmiana ID z prefiksem eweapon:
      const currentSuffix = profile.id.startsWith(EWEAPON_PREFIX)
        ? profile.id.slice(EWEAPON_PREFIX.length)
        : profile.id;
      let draftSuffix = currentSuffix;
      const idStatusRow = el('div', { className: 'dev-row' });

      const refreshIdStatus = () => {
        clearChildren(idStatusRow);
        const trimmed = draftSuffix.trim();
        const candidateId = `${EWEAPON_PREFIX}${trimmed}`;
        if (trimmed.length === 0) {
          idStatusRow.appendChild(badge('Puste ID', 'error'));
          return;
        }
        if (!SLUG_RE.test(trimmed)) {
          idStatusRow.appendChild(badge('Dozwolone tylko [a-z0-9_]', 'error'));
          return;
        }
        if (candidateId === profile.id) {
          idStatusRow.appendChild(badge('Aktualne ID', 'ok'));
          return;
        }
        if (profiles.some((p) => p.id === candidateId)) {
          idStatusRow.appendChild(badge('Kolizja ID!', 'error'));
          return;
        }
        idStatusRow.append(
          badge('Gotowe do zmiany', 'accent'),
          btn(
            'Zmień ID i zaktualizuj wrogów',
            () => renameProfileAcrossPack(ctx, profiles, profile.id, candidateId),
            { size: 'sm', variant: 'gold' },
          ),
        );
      };

      const suffixInput = textInput(
        draftSuffix,
        (v) => {
          draftSuffix = v;
          refreshIdStatus();
        },
        { mono: true, placeholder: 'identyfikator_broni' },
      );
      const idWrap = el(
        'div',
        { className: 'dev-field-row' },
        el(
          'div',
          { className: 'dev-id-prefix-wrap' },
          el('span', { className: 'dev-id-prefix', text: EWEAPON_PREFIX }),
          suffixInput,
        ),
        idStatusRow,
      );
      refreshIdStatus();

      editorPane.appendChild(
        sectionCard(
          `Profil Broni: ${profile.name}`,
          badge(profile.id, 'accent'),
          fieldRow('ID profilu (eweapon:*)', idWrap, { inline: true }),
          fieldRow(
            'Nazwa profilu (name)',
            textInput(profile.name, (name) => patchProfile({ name }, `${profile.id}.name`)),
            { inline: true },
          ),
          fieldRow(
            'Etykieta wyświetlana (weaponLabel)',
            textInput(profile.weaponLabel, (weaponLabel) =>
              patchProfile({ weaponLabel }, `${profile.id}.weaponLabel`),
            ),
            { inline: true },
          ),
        ),
      );

      editorPane.appendChild(
        sectionCard(
          'Parametry Ataku, Obrażeń, Celności & Osłon',
          null,
          el(
            'div',
            { className: 'dev-grid-3' },
            fieldRow(
              'Kategoria (attackCategory)',
              selectInput(profile.attackCategory, ATTACK_CATEGORY_OPTIONS, (attackCategory: AttackCategory) =>
                patchProfile({ attackCategory }),
              ),
            ),
            fieldRow(
              'Typ obrażeń (damageType)',
              selectInput(profile.damageType, DAMAGE_TYPE_OPTIONS, (damageType: DamageType) =>
                patchProfile({ damageType }),
              ),
            ),
            fieldRow(
              'Zasięg (attackRange)',
              numberInput(
                profile.attackRange,
                (attackRange) => patchProfile({ attackRange }, `${profile.id}.attackRange`),
                { min: 1, step: 1 },
              ),
            ),
            fieldRow(
              'damageMin',
              numberInput(
                profile.damageMin,
                (damageMin) => patchProfile({ damageMin }, `${profile.id}.damageMin`),
                { min: 0, step: 1 },
              ),
            ),
            fieldRow(
              'damageMax',
              numberInput(
                profile.damageMax,
                (damageMax) => patchProfile({ damageMax }, `${profile.id}.damageMax`),
                { min: 0, step: 1 },
              ),
            ),
            fieldRow(
              'Wymaga LOS (requiresLos)',
              checkboxInput(profile.requiresLos, 'Tak', (requiresLos) =>
                patchProfile({ requiresLos }),
              ),
            ),
          ),
          el(
            'div',
            { className: 'dev-grid-3' },
            fieldRow(
              'baseAccuracy',
              renderOptionalNumberControl(
                profile.baseAccuracy,
                (v) => patchOpt('baseAccuracy', v, `${profile.id}.baseAccuracy`),
                { defaultOnEnable: 0.9, min: 0, max: 1, step: 0.01, placeholder: '0.90' },
              ),
            ),
            fieldRow(
              'optimalRange',
              renderOptionalNumberControl(
                profile.optimalRange,
                (v) => patchOpt('optimalRange', v, `${profile.id}.optimalRange`),
                { defaultOnEnable: 3, min: 0, step: 0.5, placeholder: '3' },
              ),
            ),
            fieldRow(
              'rangeFalloffPerTile',
              renderOptionalNumberControl(
                profile.rangeFalloffPerTile,
                (v) => patchOpt('rangeFalloffPerTile', v, `${profile.id}.falloff`),
                { defaultOnEnable: 0.05, min: 0, max: 1, step: 0.01, placeholder: '0.05' },
              ),
            ),
            fieldRow(
              'armorPenetrationRatio',
              renderOptionalNumberControl(
                profile.armorPenetrationRatio,
                (v) => patchOpt('armorPenetrationRatio', v, `${profile.id}.armorPen`),
                { defaultOnEnable: 0.25, min: 0, max: 1, step: 0.05, placeholder: '0.25' },
              ),
            ),
            fieldRow(
              'critChanceBonus',
              renderOptionalNumberControl(
                profile.critChanceBonus,
                (v) => patchOpt('critChanceBonus', v, `${profile.id}.critCh`),
                { defaultOnEnable: 0.1, min: -1, max: 1, step: 0.01, placeholder: '0.10' },
              ),
            ),
            fieldRow(
              'critMultiplierBonus',
              renderOptionalNumberControl(
                profile.critMultiplierBonus,
                (v) => patchOpt('critMultiplierBonus', v, `${profile.id}.critMult`),
                { defaultOnEnable: 0.25, min: 0, max: 5, step: 0.05, placeholder: '0.25' },
              ),
            ),
          ),
          el(
            'div',
            { className: 'dev-grid-3' },
            checkboxInput(Boolean(profile.ignoresHalfCover), 'ignoresHalfCover', (v) =>
              patchOpt('ignoresHalfCover', v ? true : undefined),
            ),
            checkboxInput(Boolean(profile.ignoresUnitCover), 'ignoresUnitCover', (v) =>
              patchOpt('ignoresUnitCover', v ? true : undefined),
            ),
            checkboxInput(Boolean(profile.bypassCoverCheck), 'bypassCoverCheck', (v) =>
              patchOpt('bypassCoverCheck', v ? true : undefined),
            ),
            checkboxInput(Boolean(profile.unavoidable), 'unavoidable', (v) =>
              patchOpt('unavoidable', v ? true : undefined),
            ),
            checkboxInput(Boolean(profile.unblockable), 'unblockable', (v) =>
              patchOpt('unblockable', v ? true : undefined),
            ),
          ),
        ),
      );

      // Hooki profilu
      editorPane.appendChild(
        sectionCard(
          'Hooki Bojowe Profilu (hooks)',
          null,
          ctx.renderCombatHookEditor(profile.id, profile.hooks as CombatHookBlueprint | undefined, (nextHooks) => {
            const hasAny = Object.keys(nextHooks).length > 0;
            patchOpt('hooks', hasAny ? nextHooks : undefined);
          }),
        ),
      );

      // Użycie profilu w paczce
      const pack = ctx.store.getState().draftPack;
      const enemiesUsing = pack.registries.enemies.filter((e) => e.weaponProfileId === profile.id);
      const bossesUsing = pack.registries.bosses.filter((b) => b.weaponProfileId === profile.id);
      const usageWrap = el('div', { className: 'dev-field-row' });

      if (enemiesUsing.length === 0 && bossesUsing.length === 0) {
        usageWrap.appendChild(
          el('div', {
            className: 'dev-field-hint',
            text: 'Żaden przeciwnik ani boss w paczce nie odwołuje się obecnie do tego profilu.',
          }),
        );
      } else {
        for (const e of enemiesUsing) {
          usageWrap.appendChild(
            el(
              'div',
              { className: 'dev-row-between' },
              el('div', { className: 'dev-row' }, badge('Wróg', 'default'), el('span', { text: `${e.name} (${e.id})` })),
              btn('Skocz do wpisu ↗', () => ctx.jumpToEntry('enemies', e.id), {
                size: 'sm',
                variant: 'ghost',
              }),
            ),
          );
        }
        for (const b of bossesUsing) {
          usageWrap.appendChild(
            el(
              'div',
              { className: 'dev-row-between' },
              el('div', { className: 'dev-row' }, badge('Boss', 'accent'), el('span', { text: `${b.name} (${b.id})` })),
              btn('Skocz do wpisu ↗', () => ctx.jumpToEntry('bosses', b.id), {
                size: 'sm',
                variant: 'ghost',
              }),
            ),
          );
        }
      }

      editorPane.appendChild(
        sectionCard(
          `Użycie Profilu w Paczce (${enemiesUsing.length + bossesUsing.length})`,
          null,
          usageWrap,
        ),
      );
    };

    searchInput.addEventListener('input', () => {
      profileSearchQuery = searchInput.value;
      renderListItems();
    });

    renderListItems();
    renderSelectedEditor();

    listPane.append(toolbar, listItemsEl);
    split.append(listPane, editorPane);
    container.appendChild(split);
  },
};
