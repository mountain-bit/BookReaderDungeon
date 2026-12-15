import type {
  BossBlueprint,
  BossPhaseBlueprint,
  BossPhaseEnterBlueprint,
  BossPhaseTelegraphBlueprint,
} from '../../../game/core/blueprints/contentPackTypes';
import type { CombatHookBlueprint } from '../../../game/core/blueprints/dsl/combatHooks';
import type { GridPos, TileKind } from '../../../game/core/grid';
import type {
  AbilityId,
  AiBehaviorId,
  BossId,
  DamageType,
  DreamInventoryItem,
  DreamItemId,
  EnemyId,
  StatusId,
  StatusInstance,
} from '../../../game/core/shared/types';
import type { ContentEntryJson } from '../../api/types';
import { renderSvgLineChart } from '../../canvas/svgChart';
import {
  badge,
  btn,
  checkboxInput,
  el,
  fieldRow,
  numberInput,
  sectionCard,
  selectInput,
  textInput,
  textareaInput,
  type SelectOption,
} from '../../components/devDomHelpers';
import type { DevEditorModule, StudioContext } from '../../studio/moduleRegistry';
import {
  computeScaledEnemyPreviewRows,
  DAMAGE_TYPE_OPTIONS,
  omitRecordKey,
  renderAiParamsOverrideEditor,
  renderCharacterSpriteCanvas,
  renderDomainNumberMapEditor,
  renderEnemyBaseFormSections,
  renderEnemyLevelScalingCard,
  renderOptionalNumberControl,
  withOptionalField,
} from './EnemyEditor';

const TILE_KIND_OPTIONS: readonly SelectOption<TileKind>[] = [
  { value: 'floor', label: 'Podłoga (floor)' },
  { value: 'brush', label: 'Zarośla — półosłona (brush)' },
  { value: 'hazard', label: 'Zagrożenie — obrażenia (hazard)' },
  { value: 'low_cover', label: 'Niski murek (low_cover)' },
  { value: 'wall', label: 'Ściana (wall)' },
  { value: 'water', label: 'Woda (water)' },
  { value: 'exit_portal', label: 'Portal wyjścia (exit_portal)' },
];

const selectedPhaseIdxByBossId = new Map<string, number>();

function asBossBlueprint(entry: ContentEntryJson): BossBlueprint {
  return entry as unknown as BossBlueprint;
}

function renderBossScalingCharts(
  bossBp: BossBlueprint,
  ctx: StudioContext,
  options: { readonly compact?: boolean } = {},
): HTMLElement {
  const rows = computeScaledEnemyPreviewRows(bossBp, ctx, { isBoss: true, maxLevel: 20 });
  const xLabels = rows.map((r) => String(r.level));
  const width = options.compact ? 300 : 480;
  const height = options.compact ? 145 : 175;

  const hpChartWrap = el('div');
  renderSvgLineChart(hpChartWrap, {
    width,
    height,
    xLabels,
    yUnit: 'HP',
    series: [
      {
        id: 'boss_hp',
        label: 'HP Bossa (Poz. 1–20)',
        color: '#f59e0b',
        values: rows.map((r) => r.hp),
      },
    ],
  });

  const dmgChartWrap = el('div');
  renderSvgLineChart(dmgChartWrap, {
    width,
    height,
    xLabels,
    yUnit: 'DMG',
    series: [
      {
        id: 'boss_dmg_max',
        label: 'DMG Max',
        color: '#f87171',
        values: rows.map((r) => r.damageMax),
      },
      {
        id: 'boss_dmg_min',
        label: 'DMG Min',
        color: '#38bdf8',
        values: rows.map((r) => r.damageMin),
        dashed: true,
      },
    ],
  });

  return el('div', { className: options.compact ? 'dev-field-row' : 'dev-grid-2' }, hpChartWrap, dmgChartWrap);
}

function renderTelegraphOffsetsGridEditor(
  offsets: readonly GridPos[],
  onChange: (nextOffsets: readonly GridPos[]) => void,
): HTMLElement {
  const activeSet = new Set(offsets.map((p) => `${p.x},${p.y}`));
  const grid = el('div', {
    style: {
      display: 'grid',
      gridTemplateColumns: 'repeat(5, 34px)',
      gap: '4px',
      padding: '6px',
      background: '#0c1220',
      border: '1px solid var(--dev-border)',
      borderRadius: '6px',
      width: 'fit-content',
    },
  });

  for (let y = -2; y <= 2; y += 1) {
    for (let x = -2; x <= 2; x += 1) {
      const key = `${x},${y}`;
      const isSelected = activeSet.has(key);
      const isCenter = x === 0 && y === 0;
      const cellBtn = document.createElement('button');
      cellBtn.type = 'button';
      cellBtn.className = isSelected ? 'dev-btn dev-btn-sm dev-btn-danger' : 'dev-btn dev-btn-sm dev-btn-ghost';
      cellBtn.style.justifyContent = 'center';
      cellBtn.style.padding = '3px 0';
      cellBtn.style.fontFamily = 'var(--dev-font-mono)';
      cellBtn.style.fontSize = '10px';
      cellBtn.style.border = isCenter
        ? '1px solid var(--dev-gold)'
        : '1px solid var(--dev-border)';
      cellBtn.textContent = isCenter ? '0,0' : `${x},${y}`;
      cellBtn.title = `Offset (${x}, ${y})${isCenter ? ' — pozycja bohatera' : ''}`;
      cellBtn.addEventListener('click', () => {
        if (isSelected) {
          onChange(offsets.filter((p) => !(p.x === x && p.y === y)));
        } else {
          onChange([...offsets, { x, y }]);
        }
      });
      grid.appendChild(cellBtn);
    }
  }

  const presetRow = el(
    'div',
    { className: 'dev-row' },
    btn(
      'Krzyż (+)',
      () =>
        onChange([
          { x: 0, y: 0 },
          { x: -1, y: 0 },
          { x: 1, y: 0 },
          { x: 0, y: -1 },
          { x: 0, y: 1 },
        ]),
      { size: 'sm', variant: 'ghost' },
    ),
    btn(
      'Kwadrat 3×3',
      () => {
        const pts: GridPos[] = [];
        for (let py = -1; py <= 1; py += 1) {
          for (let px = -1; px <= 1; px += 1) {
            pts.push({ x: px, y: py });
          }
        }
        onChange(pts);
      },
      { size: 'sm', variant: 'ghost' },
    ),
    btn('Tylko (0,0)', () => onChange([{ x: 0, y: 0 }]), { size: 'sm', variant: 'ghost' }),
    btn('Wyczyść', () => onChange([]), { size: 'sm', variant: 'danger' }),
  );

  const manualCoords = offsets.map((p) => `${p.x}:${p.y}`).join(', ');
  const coordInput = textInput(
    manualCoords,
    (raw) => {
      const parsed: GridPos[] = [];
      for (const token of raw.split(',')) {
        const parts = token.trim().split(':');
        if (parts.length === 2) {
          const px = Number(parts[0]);
          const py = Number(parts[1]);
          if (Number.isInteger(px) && Number.isInteger(py)) {
            parsed.push({ x: px, y: py });
          }
        }
      }
      if (parsed.length > 0 || raw.trim().length === 0) {
        onChange(parsed);
      }
    },
    { mono: true, placeholder: 'x:y, np. 0:0, -1:0, 1:0' },
  );

  return el('div', { className: 'dev-field-row' }, presetRow, grid, fieldRow('Współrzędne (x:y)', coordInput));
}

function summarizePhaseTriggers(phase: BossPhaseBlueprint): string {
  const parts: string[] = [];
  if (phase.triggerHpRatioLte !== undefined) {
    parts.push(`HP ≤ ${Math.round(phase.triggerHpRatioLte * 100)}%`);
  }
  if (phase.triggerTurnGte !== undefined) {
    parts.push(`Tura ≥ ${phase.triggerTurnGte}`);
  }
  if (phase.triggerMinionsAliveLte !== undefined) {
    parts.push(`Słudzy ≤ ${phase.triggerMinionsAliveLte}`);
  }
  return parts.length > 0 ? parts.join(' • ') : 'Startowa / natychmiastowa';
}

function renderBossSpecificsSection(
  boss: BossBlueprint,
  ctx: StudioContext,
  patchBoss: (fields: Partial<BossBlueprint>, coalesceKey?: string) => void,
): HTMLElement {
  const guaranteedLoot = boss.guaranteedLoot ?? [];
  const lootRows = el('div', { className: 'dev-field-row' });

  if (guaranteedLoot.length === 0) {
    lootRows.appendChild(
      el('div', { className: 'dev-field-hint', text: 'Brak gwarantowanego łupu (guaranteedLoot).' }),
    );
  } else {
    guaranteedLoot.forEach((item, idx) => {
      const updateItem = (fields: Partial<DreamInventoryItem>, ck?: string) => {
        const next = [...guaranteedLoot];
        next[idx] = { ...item, ...fields };
        patchBoss({ guaranteedLoot: next }, ck);
      };
      lootRows.appendChild(
        el(
          'div',
          { className: 'dev-row' },
          el(
            'div',
            { style: { flex: '1' } },
            ctx.renderIdPicker({
              mode: 'single',
              registryKey: 'items',
              value: item.itemId,
              allowEmpty: false,
              onChange: (nextId) => {
                if (nextId) updateItem({ itemId: nextId as DreamItemId });
              },
            }),
          ),
          el(
            'div',
            { style: { width: '90px' } },
            numberInput(
              item.quantity,
              (quantity) => updateItem({ quantity }, `${boss.id}.gloot.${idx}.qty`),
              { min: 1, step: 1 },
            ),
          ),
          btn(
            '×',
            () => patchBoss({ guaranteedLoot: guaranteedLoot.filter((_, i) => i !== idx) }),
            { size: 'sm', variant: 'danger' },
          ),
        ),
      );
    });
  }

  const firstItemId = (ctx.store.getState().draftPack.registries.items[0]?.id ?? 'item:ancient_page') as DreamItemId;

  return sectionCard(
    'Specyfika Bossa & Nagrody Gwarantowane',
    badge(`Boss Score: ${boss.bossScoreValue ?? 0}`, 'accent'),
    el(
      'div',
      { className: 'dev-grid-2' },
      fieldRow(
        'Punkty wyniku Bossa (bossScoreValue)',
        numberInput(
          boss.bossScoreValue ?? 150,
          (bossScoreValue) => patchBoss({ bossScoreValue }, `${boss.id}.bossScoreValue`),
          { min: 0, step: 5 },
        ),
      ),
      fieldRow(
        'Czyszczenie sług po śmierci',
        checkboxInput(
          Boolean(boss.clearsMinionsOnDeath),
          'clearsMinionsOnDeath',
          (clearsMinionsOnDeath) => patchBoss({ clearsMinionsOnDeath }),
        ),
      ),
    ),
    fieldRow(
      'Gwarantowane punkty domen (guaranteedDomainPoints)',
      renderDomainNumberMapEditor(
        boss.guaranteedDomainPoints ?? {},
        ctx,
        (guaranteedDomainPoints) => patchBoss({ guaranteedDomainPoints }),
        {
          emptyText: 'Brak gwarantowanych punktów domen.',
          syncFromDomains: boss.domainAffinities ?? [],
        },
      ),
    ),
    fieldRow(
      'Gwarantowany łup (guaranteedLoot)',
      el(
        'div',
        { className: 'dev-field-row' },
        lootRows,
        btn(
          '+ Dodaj gwarantowany przedmiot',
          () =>
            patchBoss({
              guaranteedLoot: [...guaranteedLoot, { itemId: firstItemId, quantity: 1 }],
            }),
          { size: 'sm', variant: 'primary' },
        ),
      ),
    ),
  );
}

function renderBossPhasesTimelineEditor(
  boss: BossBlueprint,
  ctx: StudioContext,
  patchBoss: (fields: Partial<BossBlueprint>, coalesceKey?: string) => void,
): HTMLElement {
  const phases = boss.phases ?? [];
  let selectedIdx = selectedPhaseIdxByBossId.get(boss.id) ?? 0;
  if (selectedIdx >= phases.length) {
    selectedIdx = Math.max(0, phases.length - 1);
  }
  selectedPhaseIdxByBossId.set(boss.id, selectedIdx);

  const root = el('div', { className: 'dev-field-row' });

  const commitPhases = (nextPhases: readonly BossPhaseBlueprint[], coalesceKey?: string) => {
    patchBoss({ phases: nextPhases }, coalesceKey);
  };

  // Pasek Timeline faz
  const timelineBar = el('div', { className: 'dev-tabs' });
  phases.forEach((ph, idx) => {
    const isActive = idx === selectedIdx;
    const triggerLabel =
      ph.triggerHpRatioLte !== undefined ? `≤${Math.round(ph.triggerHpRatioLte * 100)}% HP` : 'Start';
    timelineBar.appendChild(
      btn(
        `Faza ${ph.phaseIndex}: ${ph.title || '(bez tytułu)'} [${triggerLabel}]`,
        () => {
          selectedIdx = idx;
          selectedPhaseIdxByBossId.set(boss.id, idx);
          renderTimelineContent();
        },
        { size: 'sm', active: isActive },
      ),
    );
  });

  const phaseDetailHost = el('div', { className: 'dev-field-row' });

  const renderTimelineContent = () => {
    // Aktualizuj aktywność przycisków w pasku timeline
    Array.from(timelineBar.children).forEach((child, idx) => {
      if (idx === selectedIdx) {
        child.classList.add('is-active');
      } else {
        child.classList.remove('is-active');
      }
    });

    phaseDetailHost.innerHTML = '';
    const phase = phases[selectedIdx];
    if (!phase) {
      phaseDetailHost.appendChild(
        el('div', {
          className: 'dev-empty-state',
          text: 'Ten boss nie ma jeszcze żadnej fazy. Kliknij "+ Dodaj fazę", aby utworzyć fazę początkową.',
        }),
      );
      return;
    }

    const updatePhase = (
      nextPhase: BossPhaseBlueprint,
      coalesceKey?: string,
    ) => {
      const nextList = [...phases];
      nextList[selectedIdx] = nextPhase;
      commitPhases(nextList, coalesceKey);
    };

    const patchPhase = (
      fields: Partial<BossPhaseBlueprint>,
      coalesceKey?: string,
    ) => {
      updatePhase({ ...phase, ...fields }, coalesceKey);
    };

    const patchPhaseOpt = <K extends keyof BossPhaseBlueprint>(
      key: K,
      val: BossPhaseBlueprint[K] | undefined,
      coalesceKey?: string,
    ) => {
      updatePhase(withOptionalField(phase, key, val), coalesceKey);
    };

    // Pasek operacji na fazie
    const actionsRow = el(
      'div',
      { className: 'dev-row-between' },
      el(
        'div',
        { className: 'dev-row' },
        badge(`Faza #${phase.phaseIndex}`, 'accent'),
        badge(summarizePhaseTriggers(phase), 'default'),
      ),
      el(
        'div',
        { className: 'dev-row' },
        btn(
          '← Wyżej',
          () => {
            if (selectedIdx <= 0) return;
            const next = [...phases];
            const prev = next[selectedIdx - 1];
            const cur = next[selectedIdx];
            if (!prev || !cur) return;
            next[selectedIdx - 1] = cur;
            next[selectedIdx] = prev;
            selectedPhaseIdxByBossId.set(boss.id, selectedIdx - 1);
            commitPhases(next);
          },
          { size: 'sm', disabled: selectedIdx <= 0 },
        ),
        btn(
          'Niżej →',
          () => {
            if (selectedIdx >= phases.length - 1) return;
            const next = [...phases];
            const cur = next[selectedIdx];
            const nxt = next[selectedIdx + 1];
            if (!cur || !nxt) return;
            next[selectedIdx] = nxt;
            next[selectedIdx + 1] = cur;
            selectedPhaseIdxByBossId.set(boss.id, selectedIdx + 1);
            commitPhases(next);
          },
          { size: 'sm', disabled: selectedIdx >= phases.length - 1 },
        ),
        btn(
          'Duplikuj fazę',
          () => {
            const clone = JSON.parse(JSON.stringify(phase)) as BossPhaseBlueprint;
            const maxIdx = phases.reduce((acc, p) => Math.max(acc, p.phaseIndex), -1);
            const nextPhases = [
              ...phases,
              {
                ...clone,
                phaseIndex: maxIdx + 1,
                title: `${clone.title} (Kopia)`,
              },
            ];
            selectedPhaseIdxByBossId.set(boss.id, nextPhases.length - 1);
            commitPhases(nextPhases);
          },
          { size: 'sm' },
        ),
        btn(
          'Przeindeksuj 0..N',
          () => {
            const reindexed = phases.map((p, i) => ({ ...p, phaseIndex: i }));
            commitPhases(reindexed);
          },
          { size: 'sm', variant: 'ghost' },
        ),
        btn(
          'Usuń fazę',
          () => {
            const filtered = phases.filter((_, i) => i !== selectedIdx);
            selectedPhaseIdxByBossId.set(boss.id, Math.max(0, selectedIdx - 1));
            commitPhases(filtered);
          },
          { size: 'sm', variant: 'danger', disabled: phases.length <= 1 },
        ),
      ),
    );

    // Podstawowe dane fazy + triggery
    const hpTriggerActive = phase.triggerHpRatioLte !== undefined;
    const hpSlider = document.createElement('input');
    hpSlider.type = 'range';
    hpSlider.min = '0.05';
    hpSlider.max = '1';
    hpSlider.step = '0.05';
    hpSlider.value = String(phase.triggerHpRatioLte ?? 0.5);
    hpSlider.style.flex = '1';
    hpSlider.addEventListener('input', () => {
      const val = Number(hpSlider.value);
      if (Number.isFinite(val)) {
        patchPhaseOpt('triggerHpRatioLte', val, `${boss.id}.ph.${selectedIdx}.hpTrig`);
      }
    });

    const triggerSection = sectionCard(
      'Identyfikacja Fazy & Warunki Przejścia (Triggers)',
      null,
      el(
        'div',
        { className: 'dev-grid-2' },
        fieldRow(
          'Indeks fazy (phaseIndex)',
          numberInput(
            phase.phaseIndex,
            (phaseIndex) => patchPhase({ phaseIndex }, `${boss.id}.ph.${selectedIdx}.index`),
            { min: 0, step: 1 },
          ),
        ),
        fieldRow(
          'Tytuł fazy (title)',
          textInput(phase.title ?? '', (title) =>
            patchPhase({ title }, `${boss.id}.ph.${selectedIdx}.title`),
          ),
        ),
      ),
      el(
        'div',
        { className: 'dev-hook-item' },
        checkboxInput(hpTriggerActive, 'Warunek HP ≤ próg (triggerHpRatioLte)', (checked) =>
          patchPhaseOpt('triggerHpRatioLte', checked ? 0.65 : undefined),
        ),
        hpTriggerActive
          ? el(
              'div',
              { className: 'dev-row' },
              hpSlider,
              el(
                'div',
                { style: { width: '90px' } },
                numberInput(
                  phase.triggerHpRatioLte ?? 0.65,
                  (v) => patchPhaseOpt('triggerHpRatioLte', v, `${boss.id}.ph.${selectedIdx}.hpTrig`),
                  { min: 0.01, max: 1, step: 0.05 },
                ),
              ),
              badge(`${Math.round((phase.triggerHpRatioLte ?? 0.65) * 100)}% HP`, 'warn'),
            )
          : null,
      ),
      el(
        'div',
        { className: 'dev-grid-2' },
        fieldRow(
          'Warunek tury ≥ (triggerTurnGte)',
          renderOptionalNumberControl(
            phase.triggerTurnGte,
            (v) => patchPhaseOpt('triggerTurnGte', v, `${boss.id}.ph.${selectedIdx}.turnTrig`),
            { defaultOnEnable: 3, min: 1, step: 1, placeholder: '3' },
          ),
        ),
        fieldRow(
          'Warunek żywych sług ≤ (triggerMinionsAliveLte)',
          renderOptionalNumberControl(
            phase.triggerMinionsAliveLte,
            (v) => patchPhaseOpt('triggerMinionsAliveLte', v, `${boss.id}.ph.${selectedIdx}.minionsTrig`),
            { defaultOnEnable: 0, min: 0, step: 1, placeholder: '0' },
          ),
        ),
      ),
    );

    // Nadpisania fazy
    const statBonuses: NonNullable<BossPhaseBlueprint['statBonuses']> = phase.statBonuses ?? {};
    const updateStatBonus = (
      key: 'movementPoints' | 'armorRating' | 'evasionChance',
      val: number | undefined,
      ck?: string,
    ) => {
      const nextBonuses = withOptionalField(statBonuses, key, val);
      patchPhaseOpt(
        'statBonuses',
        Object.keys(nextBonuses).length > 0 ? nextBonuses : undefined,
        ck,
      );
    };

    const overridesSection = sectionCard(
      'Modyfikatory AI, Zdolności i Statystyk Fazy',
      null,
      fieldRow(
        'Zachowanie AI w tej fazie (aiBehaviorId)',
        ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'aiBehaviors',
          value: phase.aiBehaviorId,
          allowEmpty: false,
          onChange: (nextAi) => {
            if (nextAi) patchPhase({ aiBehaviorId: nextAi as AiBehaviorId });
          },
        }),
      ),
      fieldRow(
        'Nadpisania parametrów AI (aiParamsOverride)',
        renderAiParamsOverrideEditor(
          phase.aiBehaviorId ?? boss.aiBehaviorId ?? '',
          phase.aiParamsOverride,
          ctx,
          (nextParams, ck) => patchPhaseOpt('aiParamsOverride', nextParams, ck),
          `${boss.id}.ph.${selectedIdx}.aiParams`,
        ),
      ),
      fieldRow(
        'Odblokowane zdolności fazy (unlockedAbilityIds)',
        ctx.renderIdPicker({
          mode: 'multi',
          registryKey: 'abilities',
          value: phase.unlockedAbilityIds ?? [],
          onChange: (nextAbs) =>
            patchPhaseOpt(
              'unlockedAbilityIds',
              nextAbs.length > 0 ? (nextAbs as AbilityId[]) : undefined,
            ),
        }),
      ),
      el(
        'div',
        { className: 'dev-grid-2' },
        fieldRow(
          'Mnożnik obrażeń (damageMultiplier)',
          renderOptionalNumberControl(
            phase.damageMultiplier,
            (v) => patchPhaseOpt('damageMultiplier', v, `${boss.id}.ph.${selectedIdx}.dmgMult`),
            { defaultOnEnable: 1.35, min: 0.1, max: 5, step: 0.05, placeholder: '1.35' },
          ),
        ),
        fieldRow(
          'Bonus MP (statBonuses.movementPoints)',
          renderOptionalNumberControl(
            statBonuses.movementPoints,
            (v) => updateStatBonus('movementPoints', v, `${boss.id}.ph.${selectedIdx}.mp`),
            { defaultOnEnable: 2, min: -5, max: 15, step: 1, placeholder: '2' },
          ),
        ),
        fieldRow(
          'Bonus Pancerza (statBonuses.armorRating)',
          renderOptionalNumberControl(
            statBonuses.armorRating,
            (v) => updateStatBonus('armorRating', v, `${boss.id}.ph.${selectedIdx}.armor`),
            { defaultOnEnable: 3, min: -20, max: 100, step: 1, placeholder: '3' },
          ),
        ),
        fieldRow(
          'Bonus Uniku (statBonuses.evasionChance)',
          renderOptionalNumberControl(
            statBonuses.evasionChance,
            (v) => updateStatBonus('evasionChance', v, `${boss.id}.ph.${selectedIdx}.evasion`),
            { defaultOnEnable: 0.1, min: -0.5, max: 0.75, step: 0.01, placeholder: '0.10' },
          ),
        ),
      ),
    );

    // phaseHooks
    const phaseHooksSection = sectionCard(
      `Hooki Fazy #${phase.phaseIndex} (phaseHooks)`,
      null,
      ctx.renderCombatHookEditor(
        `${boss.id}:phase:${phase.phaseIndex}`,
        phase.phaseHooks as CombatHookBlueprint | undefined,
        (nextHooks) => {
          const hasAny = Object.keys(nextHooks).length > 0;
          patchPhaseOpt('phaseHooks', hasAny ? nextHooks : undefined);
        },
      ),
    );

    // onPhaseEnter
    const enterBp: BossPhaseEnterBlueprint = phase.onPhaseEnter ?? { narrativeLog: '' };
    const updateEnter = (nextEnter: BossPhaseEnterBlueprint, ck?: string) => {
      patchPhase({ onPhaseEnter: nextEnter }, ck);
    };
    const patchEnter = (fields: Partial<BossPhaseEnterBlueprint>, ck?: string) => {
      updateEnter({ ...enterBp, ...fields }, ck);
    };

    // 1) appliedSelfStatuses
    const selfStatuses = enterBp.appliedSelfStatuses ?? [];
    const selfStatusesEl = el('div', { className: 'dev-field-row' });
    selfStatuses.forEach((st, stIdx) => {
      const updSt = (fields: Partial<StatusInstance>, ck?: string) => {
        const next = [...selfStatuses];
        next[stIdx] = { ...st, ...fields };
        patchEnter({ appliedSelfStatuses: next }, ck);
      };
      selfStatusesEl.appendChild(
        el(
          'div',
          { className: 'dev-hook-item' },
          el(
            'div',
            { className: 'dev-row-between' },
            badge(`Status własny #${stIdx + 1}`, 'accent'),
            btn(
              '×',
              () => {
                const next = selfStatuses.filter((_, i) => i !== stIdx);
                updateEnter(
                  withOptionalField(enterBp, 'appliedSelfStatuses', next.length > 0 ? next : undefined),
                );
              },
              { size: 'sm', variant: 'danger' },
            ),
          ),
          ctx.renderIdPicker({
            mode: 'single',
            registryKey: 'statuses',
            value: st.statusId,
            allowEmpty: false,
            onChange: (nextId) => {
              if (nextId) updSt({ statusId: nextId as StatusId });
            },
          }),
          el(
            'div',
            { className: 'dev-grid-2' },
            fieldRow(
              'Czas trwania (tury)',
              numberInput(
                st.remainingTurns,
                (remainingTurns) =>
                  updSt({ remainingTurns }, `${boss.id}.ph.${selectedIdx}.st.${stIdx}.turns`),
                { min: 1, step: 1 },
              ),
            ),
            fieldRow(
              'Stosy (stacks)',
              numberInput(
                st.stacks,
                (stacks) => updSt({ stacks }, `${boss.id}.ph.${selectedIdx}.st.${stIdx}.stacks`),
                { min: 1, step: 1 },
              ),
            ),
          ),
        ),
      );
    });

    // 2) summonedEnemies
    const summons = enterBp.summonedEnemies ?? [];
    const summonsEl = el('div', { className: 'dev-field-row' });
    const firstEnemyId = (ctx.store.getState().draftPack.registries.enemies[0]?.id ?? 'enemy:spore_shambler') as EnemyId;
    summons.forEach((sum, sumIdx) => {
      const updSum = (
        fields: Partial<{ enemyId: EnemyId; pos: GridPos; levelOffset?: number }>,
        ck?: string,
      ) => {
        const next = [...summons];
        next[sumIdx] = { ...sum, ...fields };
        patchEnter({ summonedEnemies: next }, ck);
      };
      summonsEl.appendChild(
        el(
          'div',
          { className: 'dev-hook-item' },
          el(
            'div',
            { className: 'dev-row-between' },
            badge(`Przyzwanie #${sumIdx + 1}`, 'accent'),
            btn(
              '×',
              () => {
                const next = summons.filter((_, i) => i !== sumIdx);
                updateEnter(
                  withOptionalField(enterBp, 'summonedEnemies', next.length > 0 ? next : undefined),
                );
              },
              { size: 'sm', variant: 'danger' },
            ),
          ),
          ctx.renderIdPicker({
            mode: 'single',
            registryKey: 'enemies',
            value: sum.enemyId,
            allowEmpty: false,
            onChange: (nextId) => {
              if (nextId) updSum({ enemyId: nextId as EnemyId });
            },
          }),
          el(
            'div',
            { className: 'dev-grid-3' },
            fieldRow(
              'Offset X (od bossa)',
              numberInput(
                sum.pos.x,
                (x) => updSum({ pos: { x, y: sum.pos.y } }, `${boss.id}.ph.${selectedIdx}.sum.${sumIdx}.x`),
                { step: 1 },
              ),
            ),
            fieldRow(
              'Offset Y (od bossa)',
              numberInput(
                sum.pos.y,
                (y) => updSum({ pos: { x: sum.pos.x, y } }, `${boss.id}.ph.${selectedIdx}.sum.${sumIdx}.y`),
                { step: 1 },
              ),
            ),
            fieldRow(
              'levelOffset (opcj.)',
              renderOptionalNumberControl(
                sum.levelOffset,
                (lvlOff) => {
                  const next = [...summons];
                  next[sumIdx] = withOptionalField(sum, 'levelOffset', lvlOff);
                  patchEnter({ summonedEnemies: next }, `${boss.id}.ph.${selectedIdx}.sum.${sumIdx}.lvl`);
                },
                { defaultOnEnable: 0, min: -5, max: 10, step: 1, placeholder: '0' },
              ),
            ),
          ),
        ),
      );
    });

    // 3) addedTelegraphs
    const telegraphs = enterBp.addedTelegraphs ?? [];
    const telegraphsEl = el('div', { className: 'dev-field-row' });
    telegraphs.forEach((tele, tIdx) => {
      const updTele = (fields: Partial<BossPhaseTelegraphBlueprint>, ck?: string) => {
        const next = [...telegraphs];
        next[tIdx] = { ...tele, ...fields };
        patchEnter({ addedTelegraphs: next }, ck);
      };
      const updTeleOpt = <K extends keyof BossPhaseTelegraphBlueprint>(
        key: K,
        val: BossPhaseTelegraphBlueprint[K] | undefined,
        ck?: string,
      ) => {
        const next = [...telegraphs];
        next[tIdx] = withOptionalField(tele, key, val);
        patchEnter({ addedTelegraphs: next }, ck);
      };

      telegraphsEl.appendChild(
        el(
          'div',
          { className: 'dev-hook-item' },
          el(
            'div',
            { className: 'dev-row-between' },
            badge(`Telegraf #${tIdx + 1} (${tele.tileOffsets.length} pól)`, 'warn'),
            btn(
              '×',
              () => {
                const next = telegraphs.filter((_, i) => i !== tIdx);
                updateEnter(
                  withOptionalField(enterBp, 'addedTelegraphs', next.length > 0 ? next : undefined),
                );
              },
              { size: 'sm', variant: 'danger' },
            ),
          ),
          el(
            'div',
            { className: 'dev-grid-2' },
            fieldRow(
              'Etykieta (label)',
              textInput(tele.label, (label) =>
                updTele({ label }, `${boss.id}.ph.${selectedIdx}.tel.${tIdx}.lbl`),
              ),
            ),
            fieldRow(
              'Typ obrażeń (damageType)',
              selectInput(tele.damageType, DAMAGE_TYPE_OPTIONS, (damageType: DamageType) =>
                updTele({ damageType }),
              ),
            ),
          ),
          el(
            'div',
            { className: 'dev-grid-3' },
            fieldRow(
              'damageMin',
              numberInput(
                tele.damageMin,
                (damageMin) => updTele({ damageMin }, `${boss.id}.ph.${selectedIdx}.tel.${tIdx}.dmin`),
                { min: 0, step: 1 },
              ),
            ),
            fieldRow(
              'damageMax',
              numberInput(
                tele.damageMax,
                (damageMax) => updTele({ damageMax }, `${boss.id}.ph.${selectedIdx}.tel.${tIdx}.dmax`),
                { min: 0, step: 1 },
              ),
            ),
            fieldRow(
              'Opóźnienie (delayTurns)',
              renderOptionalNumberControl(
                tele.delayTurns,
                (v) => updTeleOpt('delayTurns', v, `${boss.id}.ph.${selectedIdx}.tel.${tIdx}.delay`),
                { defaultOnEnable: 1, min: 1, max: 5, step: 1, placeholder: '1' },
              ),
            ),
          ),
          fieldRow(
            'Kształt strefy względem bohatera (tileOffsets)',
            renderTelegraphOffsetsGridEditor(tele.tileOffsets, (tileOffsets) =>
              updTele({ tileOffsets }),
            ),
          ),
          fieldRow(
            'Status po trafieniu (statusId — opcj.)',
            ctx.renderIdPicker({
              mode: 'single',
              registryKey: 'statuses',
              value: tele.statusId,
              allowEmpty: true,
              emptyLabel: '— brak statusu —',
              onChange: (nextStatus) => updTeleOpt('statusId', nextStatus as StatusId | undefined),
            }),
          ),
          tele.statusId
            ? el(
                'div',
                { className: 'dev-grid-2' },
                fieldRow(
                  'statusDuration',
                  numberInput(
                    tele.statusDuration ?? 2,
                    (v) => updTeleOpt('statusDuration', v, `${boss.id}.ph.${selectedIdx}.tel.${tIdx}.sdur`),
                    { min: 1, step: 1 },
                  ),
                ),
                fieldRow(
                  'statusStacks',
                  numberInput(
                    tele.statusStacks ?? 1,
                    (v) => updTeleOpt('statusStacks', v, `${boss.id}.ph.${selectedIdx}.tel.${tIdx}.sstk`),
                    { min: 1, step: 1 },
                  ),
                ),
              )
            : null,
          el(
            'div',
            { className: 'dev-grid-2' },
            checkboxInput(
              Boolean(tele.affectEnemies),
              'Rani także innych wrogów (affectEnemies)',
              (checked) => updTeleOpt('affectEnemies', checked ? true : undefined),
            ),
            fieldRow(
              'sourceAbilityId (opcj.)',
              ctx.renderIdPicker({
                mode: 'single',
                registryKey: 'abilities',
                value: tele.sourceAbilityId,
                allowEmpty: true,
                emptyLabel: '— brak —',
                onChange: (nextAb) => updTeleOpt('sourceAbilityId', nextAb as AbilityId | undefined),
              }),
            ),
          ),
        ),
      );
    });

    // 4) mutatedTiles
    const mutatedTiles = enterBp.mutatedTiles ?? [];
    const mutatedEl = el('div', { className: 'dev-field-row' });
    mutatedTiles.forEach((mut, mIdx) => {
      const updMut = (fields: Partial<{ pos: GridPos; newTile: TileKind }>, ck?: string) => {
        const next = [...mutatedTiles];
        next[mIdx] = { ...mut, ...fields };
        patchEnter({ mutatedTiles: next }, ck);
      };
      mutatedEl.appendChild(
        el(
          'div',
          { className: 'dev-row' },
          el(
            'div',
            { style: { width: '74px' } },
            numberInput(
              mut.pos.x,
              (x) => updMut({ pos: { x, y: mut.pos.y } }, `${boss.id}.ph.${selectedIdx}.mut.${mIdx}.x`),
              { step: 1 },
            ),
          ),
          el(
            'div',
            { style: { width: '74px' } },
            numberInput(
              mut.pos.y,
              (y) => updMut({ pos: { x: mut.pos.x, y } }, `${boss.id}.ph.${selectedIdx}.mut.${mIdx}.y`),
              { step: 1 },
            ),
          ),
          el(
            'div',
            { style: { flex: '1' } },
            selectInput(mut.newTile, TILE_KIND_OPTIONS, (newTile) => updMut({ newTile })),
          ),
          btn(
            '×',
            () => {
              const next = mutatedTiles.filter((_, i) => i !== mIdx);
              updateEnter(
                withOptionalField(enterBp, 'mutatedTiles', next.length > 0 ? next : undefined),
              );
            },
            { size: 'sm', variant: 'danger' },
          ),
        ),
      );
    });

    const firstStatusId = (ctx.store.getState().draftPack.registries.statuses[0]?.id ?? 'status:haste') as StatusId;
    const enterSection = sectionCard(
      `Efekty Wejścia w Fazę #${phase.phaseIndex} (onPhaseEnter)`,
      null,
      fieldRow(
        'Komunikat narracyjny (narrativeLog)',
        textareaInput(
          enterBp.narrativeLog ?? '',
          (narrativeLog) => patchEnter({ narrativeLog }, `${boss.id}.ph.${selectedIdx}.log`),
          { rows: 2 },
        ),
      ),
      checkboxInput(
        Boolean(enterBp.cleanseNegativeStatuses),
        'Oczyść negatywne statusy przy wejściu w fazę (cleanseNegativeStatuses)',
        (checked) =>
          updateEnter(
            withOptionalField(enterBp, 'cleanseNegativeStatuses', checked ? true : undefined),
          ),
      ),
      fieldRow(
        `Statusy nakładane na siebie (${selfStatuses.length})`,
        el(
          'div',
          { className: 'dev-field-row' },
          selfStatusesEl,
          btn(
            '+ Dodaj status własny',
            () =>
              patchEnter({
                appliedSelfStatuses: [
                  ...selfStatuses,
                  { statusId: firstStatusId, remainingTurns: 2, stacks: 1 },
                ],
              }),
            { size: 'sm', variant: 'primary' },
          ),
        ),
      ),
      fieldRow(
        `Przywołania sojuszników (${summons.length})`,
        el(
          'div',
          { className: 'dev-field-row' },
          summonsEl,
          btn(
            '+ Dodaj przyzwanie',
            () =>
              patchEnter({
                summonedEnemies: [...summons, { enemyId: firstEnemyId, pos: { x: -1, y: 0 } }],
              }),
            { size: 'sm', variant: 'primary' },
          ),
        ),
      ),
      fieldRow(
        `Telegrafy AoE dodawane przy wejściu (${telegraphs.length})`,
        el(
          'div',
          { className: 'dev-field-row' },
          telegraphsEl,
          btn(
            '+ Dodaj telegraf fazy',
            () =>
              patchEnter({
                addedTelegraphs: [
                  ...telegraphs,
                  {
                    label: 'Gniew Bossa',
                    tileOffsets: [
                      { x: 0, y: 0 },
                      { x: -1, y: 0 },
                      { x: 1, y: 0 },
                      { x: 0, y: -1 },
                      { x: 0, y: 1 },
                    ],
                    damageMin: 10,
                    damageMax: 15,
                    damageType: boss.damageType ?? 'physical',
                    delayTurns: 1,
                  },
                ],
              }),
            { size: 'sm', variant: 'primary' },
          ),
        ),
      ),
      fieldRow(
        `Mutacje kafelków areny (${mutatedTiles.length})`,
        el(
          'div',
          { className: 'dev-field-row' },
          mutatedEl,
          btn(
            '+ Dodaj mutację kafelka',
            () =>
              patchEnter({
                mutatedTiles: [...mutatedTiles, { pos: { x: -1, y: 0 }, newTile: 'hazard' }],
              }),
            { size: 'sm', variant: 'primary' },
          ),
        ),
      ),
    );

    phaseDetailHost.append(actionsRow, triggerSection, overridesSection, phaseHooksSection, enterSection);
  };

  renderTimelineContent();

  root.append(timelineBar, phaseDetailHost);

  return sectionCard(
    `Edytor Osi Czasu Faz Bossa (${phases.length})`,
    btn(
      '+ Dodaj fazę',
      () => {
        const maxIdx = phases.reduce((acc, p) => Math.max(acc, p.phaseIndex), -1);
        const nextIdx = maxIdx + 1;
        const newPhase: BossPhaseBlueprint = {
          phaseIndex: nextIdx,
          title: nextIdx === 0 ? 'Faza Początkowa' : `Faza ${nextIdx}`,
          ...(nextIdx > 0 ? { triggerHpRatioLte: Math.max(0.2, Number((0.7 - nextIdx * 0.2).toFixed(2))) } : {}),
          aiBehaviorId: boss.aiBehaviorId ?? 'ai:melee_charger',
          onPhaseEnter: {
            narrativeLog: `${boss.name} wchodzi w fazę ${nextIdx}!`,
          },
        };
        const nextList = [...phases, newPhase];
        selectedPhaseIdxByBossId.set(boss.id, nextList.length - 1);
        commitPhases(nextList);
      },
      { size: 'sm', variant: 'primary' },
    ),
    root,
  );
}

/**
 * Specjalizowany edytor rejestru `bosses` (`BossBlueprint`):
 * pełne pola bazowe przeciwnika, nagrody gwarantowane bossa,
 * interaktywna oś czasu faz (`phases[]`) wraz z przywołaniami, telegrafami, mutacjami terenu i `phaseHooks`,
 * oraz wykresy SVG skalowania HP/DMG dla poziomów 1–20.
 */
export const BossEditor: DevEditorModule<'bosses'> = {
  registryKey: 'bosses',
  title: 'Edytor Bossów',

  createDefaultEntry(id: string): ContentEntryJson {
    const blueprint: BossBlueprint = {
      id: id as BossId,
      name: 'Nowy Boss',
      description: 'Opis wielofazowego strażnika areny.',
      textureKey: id.replace(/^boss:/, 'boss_'),
      weaponLabel: 'Młot Strażnika',
      visual: {
        shape: 'boss',
        primaryColor: 0x3f3f46,
        accentColor: 0xf59e0b,
        character: {
          bodyStyle: 'boss_colossus',
          headgear: 'furnace_crown',
          weaponArchetype: 'colossus_hammer',
          secondaryColor: 0x18181b,
          weaponColor: 0xfb923c,
          eyeColor: 0xfacc15,
          isBoss: true,
        },
      },
      baseStats: { speed: 7, reflex: 9, strength: 13, agility: 7, intelligence: 10 },
      baseHp: 120,
      baseArmor: 6,
      baseEvasion: 0.05,
      attackCategory: 'melee',
      damageType: 'physical',
      attackRange: 1,
      requiresLos: false,
      bypassCoverCheck: true,
      damageMin: 9,
      damageMax: 14,
      aiBehaviorId: 'ai:melee_charger',
      abilityIds: [],
      xpReward: 130,
      scoreValue: 100,
      domainAffinities: [],
      domainAffinity: {},
      threatCost: 10,
      minDifficulty: 1,
      lootTable: [],
      essenceMin: 20,
      essenceMax: 30,
      clearsMinionsOnDeath: true,
      guaranteedDomainPoints: {},
      guaranteedLoot: [],
      bossScoreValue: 180,
      phases: [
        {
          phaseIndex: 0,
          title: 'Faza Początkowa',
          aiBehaviorId: 'ai:melee_charger',
          onPhaseEnter: {
            narrativeLog: 'Strażnik areny rozpoczyna starcie.',
          },
        },
      ],
    };
    return blueprint as unknown as ContentEntryJson;
  },

  renderForm(container, entry, ctx, onChange) {
    const boss = asBossBlueprint(entry);
    const patchBoss = (fields: Partial<BossBlueprint>, coalesceKey?: string) => {
      onChange({ ...boss, ...fields } as unknown as ContentEntryJson, coalesceKey ? { coalesceKey } : undefined);
    };

    renderEnemyBaseFormSections<BossId>(container, entry, ctx, onChange, { isBoss: true });
    container.appendChild(renderBossSpecificsSection(boss, ctx, patchBoss));
    container.appendChild(renderBossPhasesTimelineEditor(boss, ctx, patchBoss));
    container.appendChild(
      sectionCard(
        'Krzywa Skalowania Bossa (Poziomy 1–20 • SVG)',
        badge('balance.bosses', 'accent'),
        renderBossScalingCharts(boss, ctx, { compact: false }),
      ),
    );
    container.appendChild(renderEnemyLevelScalingCard(boss, ctx, true));
  },

  renderPreview(container, entry, ctx) {
    const boss = asBossBlueprint(entry);
    const phasesSummary = el('div', { className: 'dev-field-row' });
    for (const ph of boss.phases ?? []) {
      phasesSummary.appendChild(
        el(
          'div',
          { className: 'dev-row-between' },
          badge(`Faza ${ph.phaseIndex}: ${ph.title}`, 'accent'),
          el('span', { className: 'dev-field-hint', text: summarizePhaseTriggers(ph) }),
        ),
      );
    }

    container.appendChild(
      sectionCard(
        `Podgląd Bossa: ${boss.name}`,
        badge(`${(boss.phases ?? []).length} faz`, 'accent'),
        el('div', { className: 'dev-canvas-stage' }, renderCharacterSpriteCanvas(boss.visual, 112)),
        phasesSummary,
        el('div', { className: 'dev-field-label', text: 'Skalowanie HP & Obrażeń (Poziomy 1–20)' }),
        renderBossScalingCharts(boss, ctx, { compact: true }),
      ),
    );
  },
};

export { omitRecordKey };
