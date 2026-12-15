import { DEFAULT_CUSTOM_HANDLERS } from '../../../game/content/customHandlers';
import type {
  AiActionStepBlueprint,
  AiBehaviorBlueprint,
} from '../../../game/core/blueprints/contentPackTypes';
import type { ConditionExpr } from '../../../game/core/blueprints/dsl/condition';
import type { TargetPattern } from '../../../game/core/pathfinding';
import type { AiParamSchemaField } from '../../../game/core/registry/definitions';
import type {
  AbilityId,
  AiBehaviorId,
  DamageType,
  StatusId,
} from '../../../game/core/shared/types';
import type { ContentEntryJson } from '../../api/types';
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
import type { DevEditorModule } from '../../studio/moduleRegistry';
import {
  DAMAGE_TYPE_OPTIONS,
  omitRecordKey,
  renderOptionalNumberControl,
  withOptionalField,
} from './EnemyEditor';

type AiActionKind = AiActionStepBlueprint['action'];
type AiTargetMode = NonNullable<AiActionStepBlueprint['targetMode']>;

const AI_ACTION_OPTIONS: readonly SelectOption<AiActionKind>[] = [
  { value: 'move_patrol', label: 'Patroluj trasę (move_patrol)' },
  { value: 'move_approach', label: 'Podejdź do celu (move_approach)' },
  { value: 'move_optimal_range', label: 'Zajmij optymalny dystans/osłonę (move_optimal_range)' },
  { value: 'move_flank', label: 'Flankuj bohatera (move_flank)' },
  { value: 'basic_attack', label: 'Atak podstawowy bronią (basic_attack)' },
  { value: 'cast_ability', label: 'Użyj zdolności (cast_ability)' },
  { value: 'telegraph', label: 'Stwórz telegraf AoE (telegraph)' },
  { value: 'wait', label: 'Czekaj / pomiń (wait)' },
];

const AI_TARGET_MODE_OPTIONS: readonly SelectOption<'' | AiTargetMode>[] = [
  { value: '', label: '— domyślny dla akcji —' },
  { value: 'hero', label: 'Bohater (hero)' },
  { value: 'wounded_ally', label: 'Ranny sojusznik (wounded_ally)' },
  { value: 'self', label: 'Siebie (self)' },
  { value: 'optimal_tile', label: 'Optymalne pole (optimal_tile)' },
  { value: 'flank_tile', label: 'Pole flankujące (flank_tile)' },
];

const PATTERN_SHAPE_OPTIONS: readonly SelectOption<TargetPattern['shape']>[] = [
  { value: 'single', label: 'Pojedyncze pole (single)' },
  { value: 'circle_manhattan', label: 'Koło Manhattan (circle_manhattan)' },
  { value: 'square_chebyshev', label: 'Kwadrat Chebyshev (square_chebyshev)' },
  { value: 'cross', label: 'Krzyż (cross)' },
  { value: 'line', label: 'Linia (line)' },
  { value: 'cone', label: 'Stożek (cone)' },
];

const COMMON_AI_PARAM_SUGGESTIONS: readonly {
  readonly key: string;
  readonly label: string;
  readonly defaultVal: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly description: string;
}[] = [
  {
    key: 'aggroRange',
    label: 'Zasięg wykrycia',
    defaultVal: 9,
    min: 2,
    max: 20,
    step: 1,
    description: 'Maksymalny dystans wykrycia bohatera.',
  },
  {
    key: 'preferredMinRange',
    label: 'Preferowany zasięg min.',
    defaultVal: 2,
    min: 1,
    max: 10,
    step: 1,
    description: 'Minimalny preferowany dystans od celu.',
  },
  {
    key: 'preferredMaxRange',
    label: 'Preferowany zasięg maks.',
    defaultVal: 5,
    min: 1,
    max: 12,
    step: 1,
    description: 'Maksymalny preferowany dystans od celu.',
  },
  {
    key: 'fleeHpRatio',
    label: 'Próg HP ucieczki',
    defaultVal: 0.25,
    min: 0.05,
    max: 0.9,
    step: 0.05,
    description: 'Poniżej tego % HP jednostka próbuje zwiększyć dystans.',
  },
  {
    key: 'healThreshold',
    label: 'Próg leczenia',
    defaultVal: 0.72,
    min: 0.1,
    max: 0.95,
    step: 0.05,
    description: 'Próg % HP uruchamiający leczenie sojusznika lub siebie.',
  },
  {
    key: 'telegraphDelay',
    label: 'Opóźnienie telegrafu (tury)',
    defaultVal: 1,
    min: 1,
    max: 3,
    step: 1,
    description: 'Liczba tur przed detonacją telegrafu.',
  },
];

const expandedStepsByBehaviorId = new Map<string, Set<number>>();

function getExpandedSet(behaviorId: string): Set<number> {
  let set = expandedStepsByBehaviorId.get(behaviorId);
  if (!set) {
    set = new Set([0]);
    expandedStepsByBehaviorId.set(behaviorId, set);
  }
  return set;
}

function asAiBehavior(entry: ContentEntryJson): AiBehaviorBlueprint {
  return entry as unknown as AiBehaviorBlueprint;
}

function createDefaultPattern(shape: TargetPattern['shape']): TargetPattern {
  switch (shape) {
    case 'single':
      return { shape: 'single' };
    case 'circle_manhattan':
      return { shape: 'circle_manhattan', radius: 1, includeOrigin: true };
    case 'square_chebyshev':
      return { shape: 'square_chebyshev', radius: 1, includeOrigin: true };
    case 'cross':
      return { shape: 'cross', length: 2, includeOrigin: true };
    case 'line':
      return { shape: 'line', length: 4, stopAtWall: true };
    case 'cone':
      return { shape: 'cone', length: 3, spread: 'narrow' };
  }
}

function renderTargetPatternEditor(
  pattern: TargetPattern,
  onChange: (next: TargetPattern) => void,
): HTMLElement {
  const wrap = el('div', { className: 'dev-hook-item' });
  wrap.appendChild(
    fieldRow(
      'Kształt wzorca (telegraphPattern.shape)',
      selectInput(pattern.shape, PATTERN_SHAPE_OPTIONS, (shape) =>
        onChange(createDefaultPattern(shape)),
      ),
      { inline: true },
    ),
  );

  if (pattern.shape === 'circle_manhattan' || pattern.shape === 'square_chebyshev') {
    wrap.appendChild(
      el(
        'div',
        { className: 'dev-grid-2' },
        fieldRow(
          'Promień (radius)',
          numberInput(pattern.radius, (radius) => onChange({ ...pattern, radius }), {
            min: 0,
            max: 8,
            step: 1,
          }),
        ),
        fieldRow(
          'Środek włącznie (includeOrigin)',
          checkboxInput(pattern.includeOrigin !== false, 'Tak', (includeOrigin) =>
            onChange({ ...pattern, includeOrigin }),
          ),
        ),
      ),
    );
  } else if (pattern.shape === 'cross') {
    wrap.appendChild(
      el(
        'div',
        { className: 'dev-grid-2' },
        fieldRow(
          'Długość ramion (length)',
          numberInput(pattern.length, (length) => onChange({ ...pattern, length }), {
            min: 1,
            max: 8,
            step: 1,
          }),
        ),
        fieldRow(
          'Środek włącznie (includeOrigin)',
          checkboxInput(pattern.includeOrigin !== false, 'Tak', (includeOrigin) =>
            onChange({ ...pattern, includeOrigin }),
          ),
        ),
      ),
    );
  } else if (pattern.shape === 'line') {
    wrap.appendChild(
      el(
        'div',
        { className: 'dev-grid-2' },
        fieldRow(
          'Długość linii (length)',
          numberInput(pattern.length, (length) => onChange({ ...pattern, length }), {
            min: 1,
            max: 12,
            step: 1,
          }),
        ),
        fieldRow(
          'Zatrzymaj na ścianie (stopAtWall)',
          checkboxInput(pattern.stopAtWall !== false, 'Tak', (stopAtWall) =>
            onChange({ ...pattern, stopAtWall }),
          ),
        ),
      ),
    );
  } else if (pattern.shape === 'cone') {
    wrap.appendChild(
      el(
        'div',
        { className: 'dev-grid-2' },
        fieldRow(
          'Długość stożka (length)',
          numberInput(pattern.length, (length) => onChange({ ...pattern, length }), {
            min: 1,
            max: 8,
            step: 1,
          }),
        ),
        fieldRow(
          'Szerokość (spread)',
          selectInput(
            pattern.spread ?? 'narrow',
            [
              { value: 'narrow', label: 'Wąski (narrow)' },
              { value: 'wide', label: 'Szeroki (wide)' },
            ],
            (spread) => onChange({ ...pattern, spread }),
          ),
        ),
      ),
    );
  }

  return wrap;
}

function summarizeStep(step: AiActionStepBlueprint): string {
  const parts: string[] = [step.action];
  if (step.abilityId) parts.push(step.abilityId);
  if (step.targetMode) parts.push(`cel:${step.targetMode}`);
  if (step.telegraphLabel) parts.push(`"${step.telegraphLabel}"`);
  if (step.when) parts.push(`[warunek:${step.when.kind}]`);
  if (step.onlyOnce) parts.push('[raz]');
  return parts.join(' • ');
}

/**
 * Specjalizowany edytor dwupoziomowego AI (`aiBehaviors` / `AiBehaviorBlueprint`):
 * - Poziom 1: `customHandlerId`, `defaultParams`, interaktywny kreator `paramSchema`, `usesPatrolWaypoints`, `preferredAbilityIds`.
 * - Poziom 2: uporządkowany priorytetowy kreator kroków deklaratywnych `steps[]` (`AiActionStepBlueprint`).
 */
export const AiBehaviorEditor: DevEditorModule<'aiBehaviors'> = {
  registryKey: 'aiBehaviors',
  title: 'Edytor Zachowań AI',

  createDefaultEntry(id: string): ContentEntryJson {
    const blueprint: AiBehaviorBlueprint = {
      id: id as AiBehaviorId,
      name: 'Nowe Zachowanie AI',
      description: 'Dwupoziomowe zachowanie AI zbudowane z deklaratywnych kroków lub handlera.',
      defaultParams: {
        aggroRange: 9,
      },
      paramSchema: [
        {
          key: 'aggroRange',
          label: 'Zasięg wykrycia',
          description: 'Maksymalny dystans wykrycia bohatera.',
          min: 2,
          max: 20,
          step: 1,
        },
      ],
      usesPatrolWaypoints: true,
      preferredAbilityIds: [],
      steps: [
        {
          when: { kind: 'flag', name: 'canSeeHero', expected: false },
          action: 'move_patrol',
        },
        {
          action: 'move_approach',
        },
        {
          action: 'basic_attack',
        },
      ],
    };
    return blueprint as unknown as ContentEntryJson;
  },

  renderForm(container, entry, ctx, onChange) {
    const bp = asAiBehavior(entry);
    const expandedSet = getExpandedSet(bp.id);

    const commit = (next: AiBehaviorBlueprint, coalesceKey?: string) => {
      onChange(next as unknown as ContentEntryJson, coalesceKey ? { coalesceKey } : undefined);
    };

    const patch = (fields: Partial<AiBehaviorBlueprint>, coalesceKey?: string) => {
      commit({ ...bp, ...fields }, coalesceKey);
    };

    const patchOpt = <K extends keyof AiBehaviorBlueprint>(
      key: K,
      value: AiBehaviorBlueprint[K] | undefined,
      coalesceKey?: string,
    ) => {
      commit(withOptionalField(bp, key, value), coalesceKey);
    };

    const isLevel1 = Boolean(bp.customHandlerId && bp.customHandlerId.trim().length > 0);
    const hasSteps = (bp.steps?.length ?? 0) > 0;
    const knownHandlers = Object.keys(DEFAULT_CUSTOM_HANDLERS.aiBehaviors ?? {});

    // 1. Tożsamość & Tryb 2-poziomowy
    container.appendChild(
      sectionCard(
        'Tożsamość & Architektura AI (2 Poziomy)',
        isLevel1
          ? badge(`Poziom 1: Handler TS (${bp.customHandlerId})`, 'accent')
          : hasSteps
            ? badge(`Poziom 2: Deklaratywny DSL (${bp.steps?.length ?? 0} kroków)`, 'ok')
            : badge('Puste AI (fallback wait)', 'warn'),
        fieldRow(
          'ID wpisu (zmiana po prawej)',
          textInput(bp.id, () => undefined, { mono: true, disabled: true }),
          { inline: true },
        ),
        fieldRow(
          'Nazwa',
          textInput(bp.name ?? '', (name) => patch({ name }, `${bp.id}.name`)),
          { inline: true },
        ),
        fieldRow(
          'Opis',
          textareaInput(
            bp.description ?? '',
            (description) => patch({ description }, `${bp.id}.description`),
            { rows: 2 },
          ),
        ),
        fieldRow(
          'Tagi',
          ctx.renderTagEditor(bp.tags ?? [], (tags) => patch({ tags: [...tags] })),
        ),
      ),
    );

    // 2. Poziom 1 — Handler wbudowany, defaultParams i paramSchema
    const datalistId = `dev-ai-handlers-${bp.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const datalist = document.createElement('datalist');
    datalist.id = datalistId;
    for (const hId of knownHandlers) {
      const opt = document.createElement('option');
      opt.value = hId;
      datalist.appendChild(opt);
    }

    const handlerSelect = document.createElement('select');
    handlerSelect.className = 'dev-select';
    const noneHandlerOpt = document.createElement('option');
    noneHandlerOpt.value = '';
    noneHandlerOpt.textContent = '— brak (użyj kroków Poziomu 2: steps[]) —';
    if (!bp.customHandlerId) noneHandlerOpt.selected = true;
    handlerSelect.appendChild(noneHandlerOpt);
    for (const hId of knownHandlers) {
      const opt = document.createElement('option');
      opt.value = hId;
      opt.textContent = `Wbudowany handler: ${hId}`;
      if (bp.customHandlerId === hId) opt.selected = true;
      handlerSelect.appendChild(opt);
    }
    handlerSelect.addEventListener('change', () => {
      const v = handlerSelect.value.trim();
      patchOpt('customHandlerId', v.length > 0 ? v : undefined);
    });

    // Edytor defaultParams
    const defaultParams = bp.defaultParams ?? {};
    const defaultParamsEl = el('div', { className: 'dev-field-row' });
    for (const [k, val] of Object.entries(defaultParams)) {
      defaultParamsEl.appendChild(
        el(
          'div',
          { className: 'dev-row' },
          el('code', { text: k, style: { minWidth: '175px' } }),
          el(
            'div',
            { style: { width: '115px' } },
            numberInput(
              val,
              (nextVal) =>
                patch({ defaultParams: { ...defaultParams, [k]: nextVal } }, `${bp.id}.dp.${k}`),
              { step: 0.05 },
            ),
          ),
          btn(
            'Usuń',
            () => patch({ defaultParams: omitRecordKey({ ...defaultParams }, k) }),
            { size: 'sm', variant: 'danger' },
          ),
        ),
      );
    }

    let newParamKey = '';
    let newParamVal = 1;
    const newParamRow = el(
      'div',
      { className: 'dev-row' },
      el(
        'div',
        { style: { flex: '1' } },
        textInput('', (v) => { newParamKey = v; }, { mono: true, placeholder: 'nowy klucz, np. fleeHpRatio' }),
      ),
      el(
        'div',
        { style: { width: '90px' } },
        numberInput(newParamVal, (v) => { newParamVal = v; }, { step: 0.05 }),
      ),
      btn(
        '+ Dodaj parametr',
        () => {
          const clean = newParamKey.trim();
          if (!clean) return;
          patch({ defaultParams: { ...defaultParams, [clean]: newParamVal } });
        },
        { size: 'sm', variant: 'primary' },
      ),
    );

    const quickParamBtns = el('div', { className: 'dev-row' });
    for (const sug of COMMON_AI_PARAM_SUGGESTIONS) {
      if (defaultParams[sug.key] !== undefined) continue;
      quickParamBtns.appendChild(
        btn(
          `+ ${sug.key}`,
          () => {
            const nextDefaults = { ...defaultParams, [sug.key]: sug.defaultVal };
            const currentSchema = bp.paramSchema ?? [];
            const hasSchema = currentSchema.some((f) => f.key === sug.key);
            const nextSchema = hasSchema
              ? currentSchema
              : [
                  ...currentSchema,
                  {
                    key: sug.key,
                    label: sug.label,
                    description: sug.description,
                    min: sug.min,
                    max: sug.max,
                    step: sug.step,
                  },
                ];
            patch({ defaultParams: nextDefaults, paramSchema: nextSchema });
          },
          { size: 'sm', variant: 'ghost', title: `${sug.label} (${sug.defaultVal})` },
        ),
      );
    }

    // Kreator paramSchema
    const paramSchema = bp.paramSchema ?? [];
    const schemaListEl = el('div', { className: 'dev-field-row' });
    paramSchema.forEach((field, idx) => {
      const updateField = (fields: Partial<AiParamSchemaField>, ck?: string) => {
        const next = [...paramSchema];
        next[idx] = { ...field, ...fields };
        patchOpt('paramSchema', next, ck);
      };
      const moveSchema = (delta: -1 | 1) => {
        const targetIdx = idx + delta;
        if (targetIdx < 0 || targetIdx >= paramSchema.length) return;
        const next = [...paramSchema];
        const a = next[idx];
        const b = next[targetIdx];
        if (!a || !b) return;
        next[idx] = b;
        next[targetIdx] = a;
        patchOpt('paramSchema', next);
      };

      schemaListEl.appendChild(
        el(
          'div',
          { className: 'dev-hook-item' },
          el(
            'div',
            { className: 'dev-row-between' },
            badge(`Pole schematu #${idx + 1}`, 'accent'),
            el(
              'div',
              { className: 'dev-row' },
              btn('↑', () => moveSchema(-1), { size: 'sm', disabled: idx === 0 }),
              btn('↓', () => moveSchema(1), { size: 'sm', disabled: idx === paramSchema.length - 1 }),
              btn(
                '×',
                () => {
                  const next = paramSchema.filter((_, i) => i !== idx);
                  patchOpt('paramSchema', next.length > 0 ? next : undefined);
                },
                { size: 'sm', variant: 'danger' },
              ),
            ),
          ),
          el(
            'div',
            { className: 'dev-grid-2' },
            fieldRow(
              'key',
              textInput(field.key, (key) => updateField({ key }, `${bp.id}.ps.${idx}.key`), {
                mono: true,
              }),
            ),
            fieldRow(
              'label',
              textInput(field.label, (label) => updateField({ label }, `${bp.id}.ps.${idx}.lbl`)),
            ),
          ),
          el(
            'div',
            { className: 'dev-grid-3' },
            fieldRow(
              'min',
              renderOptionalNumberControl(
                field.min,
                (v) => {
                  const next = [...paramSchema];
                  next[idx] = withOptionalField(field, 'min', v);
                  patchOpt('paramSchema', next, `${bp.id}.ps.${idx}.min`);
                },
                { defaultOnEnable: 0, step: 0.5, placeholder: '0' },
              ),
            ),
            fieldRow(
              'max',
              renderOptionalNumberControl(
                field.max,
                (v) => {
                  const next = [...paramSchema];
                  next[idx] = withOptionalField(field, 'max', v);
                  patchOpt('paramSchema', next, `${bp.id}.ps.${idx}.max`);
                },
                { defaultOnEnable: 20, step: 0.5, placeholder: '20' },
              ),
            ),
            fieldRow(
              'step',
              renderOptionalNumberControl(
                field.step,
                (v) => {
                  const next = [...paramSchema];
                  next[idx] = withOptionalField(field, 'step', v);
                  patchOpt('paramSchema', next, `${bp.id}.ps.${idx}.step`);
                },
                { defaultOnEnable: 1, min: 0.01, step: 0.05, placeholder: '1' },
              ),
            ),
          ),
          fieldRow(
            'Opis pola (description — opcj.)',
            textInput(
              field.description ?? '',
              (desc) => {
                const clean = desc.trim();
                const next = [...paramSchema];
                next[idx] = withOptionalField(field, 'description', clean.length > 0 ? desc : undefined);
                patchOpt('paramSchema', next, `${bp.id}.ps.${idx}.desc`);
              },
              { placeholder: 'Podpowiedź wyświetlana w edytorze wroga...' },
            ),
          ),
        ),
      );
    });

    container.appendChild(
      sectionCard(
        'Poziom 1: Handler Wbudowany, Parametry & Schemat (paramSchema)',
        btn(
          'Wyczyść handler → Poziom 2',
          () => patchOpt('customHandlerId', undefined),
          { size: 'sm', variant: 'ghost', disabled: !isLevel1 },
        ),
        fieldRow('Szybki wybór wbudowanego handlera', handlerSelect, { inline: true }),
        fieldRow(
          'customHandlerId (opcj.)',
          el(
            'div',
            { className: 'dev-field-row' },
            textInput(
              bp.customHandlerId ?? '',
              (v) => {
                const clean = v.trim();
                patchOpt('customHandlerId', clean.length > 0 ? clean : undefined, `${bp.id}.handler`);
              },
              {
                mono: true,
                placeholder: 'np. ai:melee_charger lub pozostaw puste dla Poziomu 2',
                listId: datalistId,
              },
            ),
            datalist,
          ),
          {
            inline: true,
            hint: 'Jeśli customHandlerId jest ustawione, kompilator użyje handlera TS zamiast kroków steps[].',
          },
        ),
        checkboxInput(
          Boolean(bp.usesPatrolWaypoints),
          'Obsługuje punkty patrolu (usesPatrolWaypoints)',
          (checked) => patchOpt('usesPatrolWaypoints', checked ? true : undefined),
        ),
        fieldRow(
          'Preferowane zdolności (preferredAbilityIds)',
          ctx.renderIdPicker({
            mode: 'multi',
            registryKey: 'abilities',
            value: bp.preferredAbilityIds ?? [],
            onChange: (nextIds) =>
              patchOpt('preferredAbilityIds', nextIds.length > 0 ? (nextIds as AbilityId[]) : undefined),
          }),
        ),
        fieldRow(
          'Domyślne parametry (defaultParams)',
          el('div', { className: 'dev-field-row' }, defaultParamsEl, quickParamBtns, newParamRow),
        ),
        fieldRow(
          `Schemat parametrów dla edytora wroga (paramSchema: ${paramSchema.length})`,
          el(
            'div',
            { className: 'dev-field-row' },
            el(
              'div',
              { className: 'dev-row' },
              btn(
                '+ Dodaj pole paramSchema',
                () =>
                  patchOpt('paramSchema', [
                    ...paramSchema,
                    { key: 'newParam', label: 'Nowy parametr', min: 0, max: 20, step: 1 },
                  ]),
                { size: 'sm', variant: 'primary' },
              ),
              btn(
                'Generuj brakujące z defaultParams',
                () => {
                  const existingKeys = new Set(paramSchema.map((f) => f.key));
                  const next = [...paramSchema];
                  for (const [k, v] of Object.entries(defaultParams)) {
                    if (existingKeys.has(k)) continue;
                    const sug = COMMON_AI_PARAM_SUGGESTIONS.find((s) => s.key === k);
                    next.push(
                      sug
                        ? {
                            key: k,
                            label: sug.label,
                            description: sug.description,
                            min: sug.min,
                            max: sug.max,
                            step: sug.step,
                          }
                        : {
                            key: k,
                            label: k,
                            min: 0,
                            max: Math.max(20, Math.ceil(v * 2)),
                            step: Number.isInteger(v) ? 1 : 0.05,
                          },
                    );
                  }
                  patchOpt('paramSchema', next);
                },
                { size: 'sm', variant: 'ghost' },
              ),
            ),
            schemaListEl,
          ),
        ),
      ),
    );

    // 3. Poziom 2 — Kreator Deklaratywnych Kroków AI (steps[])
    const steps = bp.steps ?? [];
    const stepsWrap = el('div', { className: 'dev-field-row' });

    const commitSteps = (nextSteps: readonly AiActionStepBlueprint[], coalesceKey?: string) => {
      patchOpt('steps', nextSteps.length > 0 ? nextSteps : undefined, coalesceKey);
    };

    if (steps.length === 0) {
      stepsWrap.appendChild(
        el('div', {
          className: 'dev-empty-state',
          text: isLevel1
            ? 'Zachowanie korzysta z Poziomu 1 (customHandlerId). Dodaj kroki tutaj i wyczyść customHandlerId, aby przejść na Poziom 2.'
            : 'Brak zdefiniowanych kroków steps[]. Kliknij "+ Dodaj krok AI", aby zbudować logikę tury wroga.',
        }),
      );
    } else {
      steps.forEach((step, idx) => {
        const isExpanded = expandedSet.has(idx);
        const updateStep = (nextStep: AiActionStepBlueprint, ck?: string) => {
          const next = [...steps];
          next[idx] = nextStep;
          commitSteps(next, ck);
        };
        const patchStep = (fields: Partial<AiActionStepBlueprint>, ck?: string) => {
          updateStep({ ...step, ...fields }, ck);
        };
        const patchStepOpt = <K extends keyof AiActionStepBlueprint>(
          key: K,
          val: AiActionStepBlueprint[K] | undefined,
          ck?: string,
        ) => {
          updateStep(withOptionalField(step, key, val), ck);
        };

        const moveStep = (delta: -1 | 1) => {
          const targetIdx = idx + delta;
          if (targetIdx < 0 || targetIdx >= steps.length) return;
          const next = [...steps];
          const a = next[idx];
          const b = next[targetIdx];
          if (!a || !b) return;
          next[idx] = b;
          next[targetIdx] = a;
          const nextExpanded = new Set<number>();
          for (const ex of expandedSet) {
            if (ex === idx) nextExpanded.add(targetIdx);
            else if (ex === targetIdx) nextExpanded.add(idx);
            else nextExpanded.add(ex);
          }
          expandedStepsByBehaviorId.set(bp.id, nextExpanded);
          commitSteps(next);
        };

        const bodyEl = el('div', {
          className: 'dev-field-row',
          style: { display: isExpanded ? 'flex' : 'none', marginTop: '6px' },
        });

        const toggleBtn = btn(
          isExpanded ? 'Zwiń' : 'Rozwiń',
          () => {
            const willExpand = bodyEl.style.display === 'none';
            if (willExpand) {
              expandedSet.add(idx);
              bodyEl.style.display = 'flex';
              toggleBtn.textContent = 'Zwiń';
            } else {
              expandedSet.delete(idx);
              bodyEl.style.display = 'none';
              toggleBtn.textContent = 'Rozwiń';
            }
          },
          { size: 'sm', variant: 'ghost' },
        );

        const stepCard = el('div', { className: 'dev-hook-item' });
        const stepHeader = el(
          'div',
          { className: 'dev-row-between' },
          el(
            'div',
            { className: 'dev-row' },
            badge(`Krok #${idx + 1}`, 'accent'),
            el('strong', { text: summarizeStep(step) }),
          ),
          el(
            'div',
            { className: 'dev-row' },
            btn('↑', () => moveStep(-1), { size: 'sm', disabled: idx === 0 }),
            btn('↓', () => moveStep(1), { size: 'sm', disabled: idx === steps.length - 1 }),
            btn(
              'Duplikuj',
              () => {
                const clone = JSON.parse(JSON.stringify(step)) as AiActionStepBlueprint;
                const next = [...steps.slice(0, idx + 1), clone, ...steps.slice(idx + 1)];
                expandedSet.add(idx + 1);
                commitSteps(next);
              },
              { size: 'sm' },
            ),
            toggleBtn,
            btn(
              'Usuń',
              () => {
                expandedSet.delete(idx);
                commitSteps(steps.filter((_, i) => i !== idx));
              },
              { size: 'sm', variant: 'danger' },
            ),
          ),
        );

        bodyEl.appendChild(
          el(
            'div',
            { className: 'dev-grid-2' },
            fieldRow(
              'Akcja (action)',
              selectInput(step.action, AI_ACTION_OPTIONS, (action) => patchStep({ action })),
            ),
            fieldRow(
              'Tryb celu (targetMode)',
              selectInput(
                (step.targetMode ?? '') as '' | AiTargetMode,
                AI_TARGET_MODE_OPTIONS,
                (mode) => patchStepOpt('targetMode', mode ? mode : undefined),
              ),
            ),
          ),
        );

        bodyEl.appendChild(
          el(
            'div',
            { className: 'dev-row' },
            checkboxInput(
              Boolean(step.onlyOnce),
              'Wykonaj tylko raz na walkę (onlyOnce)',
              (checked) => patchStepOpt('onlyOnce', checked ? true : undefined),
            ),
            checkboxInput(
              Boolean(step.preferCover),
              'Preferuj osłonę (preferCover)',
              (checked) => patchStepOpt('preferCover', checked ? true : undefined),
            ),
            checkboxInput(
              step.requireLos === true,
              'Wymagaj LOS (requireLos)',
              (checked) => patchStepOpt('requireLos', checked ? true : undefined),
            ),
          ),
        );

        bodyEl.appendChild(
          el(
            'div',
            { className: 'dev-grid-2' },
            fieldRow(
              'minDist (opcj.)',
              renderOptionalNumberControl(
                step.minDist,
                (v) => patchStepOpt('minDist', v, `${bp.id}.st.${idx}.minD`),
                { defaultOnEnable: 2, min: 0, max: 15, step: 1, placeholder: '2' },
              ),
            ),
            fieldRow(
              'maxDist (opcj.)',
              renderOptionalNumberControl(
                step.maxDist,
                (v) => patchStepOpt('maxDist', v, `${bp.id}.st.${idx}.maxD`),
                { defaultOnEnable: 5, min: 1, max: 20, step: 1, placeholder: '5' },
              ),
            ),
          ),
        );

        if (step.action === 'cast_ability') {
          bodyEl.appendChild(
            fieldRow(
              'Zdolność (abilityId — puste = użyj preferredAbilityIds)',
              ctx.renderIdPicker({
                mode: 'single',
                registryKey: 'abilities',
                value: step.abilityId,
                allowEmpty: true,
                emptyLabel: '— automatycznie z preferredAbilityIds —',
                onChange: (abId) => patchStepOpt('abilityId', abId as AbilityId | undefined),
              }),
            ),
          );
        }

        if (step.action === 'telegraph') {
          const pattern: TargetPattern = step.telegraphPattern ?? {
            shape: 'circle_manhattan',
            radius: 1,
            includeOrigin: true,
          };
          bodyEl.appendChild(
            sectionCard(
              'Konfiguracja Telegrafu AoE',
              null,
              el(
                'div',
                { className: 'dev-grid-2' },
                fieldRow(
                  'Etykieta (telegraphLabel)',
                  textInput(
                    step.telegraphLabel ?? '',
                    (lbl) =>
                      patchStepOpt(
                        'telegraphLabel',
                        lbl.trim().length > 0 ? lbl : undefined,
                        `${bp.id}.st.${idx}.tlbl`,
                      ),
                    { placeholder: 'np. Nawałnica Cierni' },
                  ),
                ),
                fieldRow(
                  'Opóźnienie tur (telegraphDelayTurns)',
                  renderOptionalNumberControl(
                    step.telegraphDelayTurns,
                    (v) => patchStepOpt('telegraphDelayTurns', v, `${bp.id}.st.${idx}.tdel`),
                    { defaultOnEnable: 1, min: 1, max: 5, step: 1, placeholder: '1' },
                  ),
                ),
              ),
              renderTargetPatternEditor(pattern, (telegraphPattern) =>
                patchStep({ telegraphPattern }),
              ),
              el(
                'div',
                { className: 'dev-grid-3' },
                fieldRow(
                  'telegraphDamageMin',
                  renderOptionalNumberControl(
                    step.telegraphDamageMin,
                    (v) => patchStepOpt('telegraphDamageMin', v, `${bp.id}.st.${idx}.tdmin`),
                    { defaultOnEnable: 8, min: 0, step: 1, placeholder: 'auto' },
                  ),
                ),
                fieldRow(
                  'telegraphDamageMax',
                  renderOptionalNumberControl(
                    step.telegraphDamageMax,
                    (v) => patchStepOpt('telegraphDamageMax', v, `${bp.id}.st.${idx}.tdmax`),
                    { defaultOnEnable: 12, min: 0, step: 1, placeholder: 'auto' },
                  ),
                ),
                fieldRow(
                  'telegraphDamageType',
                  selectInput(
                    (step.telegraphDamageType ?? 'physical') as DamageType,
                    DAMAGE_TYPE_OPTIONS,
                    (telegraphDamageType) => patchStep({ telegraphDamageType }),
                  ),
                ),
              ),
              fieldRow(
                'Status przy trafieniu (telegraphStatusId — opcj.)',
                ctx.renderIdPicker({
                  mode: 'single',
                  registryKey: 'statuses',
                  value: step.telegraphStatusId,
                  allowEmpty: true,
                  emptyLabel: '— brak statusu —',
                  onChange: (stId) => patchStepOpt('telegraphStatusId', stId as StatusId | undefined),
                }),
              ),
              step.telegraphStatusId
                ? el(
                    'div',
                    { className: 'dev-grid-2' },
                    fieldRow(
                      'telegraphStatusDuration',
                      numberInput(
                        step.telegraphStatusDuration ?? 2,
                        (v) =>
                          patchStepOpt('telegraphStatusDuration', v, `${bp.id}.st.${idx}.tsdur`),
                        { min: 1, step: 1 },
                      ),
                    ),
                    fieldRow(
                      'telegraphStatusStacks',
                      numberInput(
                        step.telegraphStatusStacks ?? 1,
                        (v) => patchStepOpt('telegraphStatusStacks', v, `${bp.id}.st.${idx}.tsstk`),
                        { min: 1, step: 1 },
                      ),
                    ),
                  )
                : null,
            ),
          );
        }

        // Warunek aktywacji kroku (when)
        bodyEl.appendChild(
          checkboxInput(Boolean(step.when), 'Warunek aktywacji kroku (when)', (checked) => {
            const defaultCond: ConditionExpr = { kind: 'flag', name: 'canSeeHero', expected: true };
            patchStepOpt('when', checked ? defaultCond : undefined);
          }),
        );
        if (step.when) {
          bodyEl.appendChild(
            ctx.renderConditionEditor(step.when, (when) => patchStep({ when })),
          );
        }

        stepCard.append(stepHeader, bodyEl);
        stepsWrap.appendChild(stepCard);
      });
    }

    container.appendChild(
      sectionCard(
        `Poziom 2: Kolejność Kroków Deklaratywnych (${steps.length})`,
        btn(
          '+ Dodaj krok AI',
          () => {
            const nextIdx = steps.length;
            expandedSet.add(nextIdx);
            commitSteps([...steps, { action: 'basic_attack' }]);
          },
          { size: 'sm', variant: 'primary' },
        ),
        el('div', {
          className: 'dev-field-hint',
          text: 'Dostępne zmienne w warunkach AI: self.hpRatio, distance, apLeft, mpBank, aggroRange, turnsSinceLastAbility. Flagi: canSeeHero, preventsMovement, isPatrol, isAlert, hasWoundedAlly.',
        }),
        isLevel1
          ? el('div', {
              className: 'dev-hook-item',
              text: 'Uwaga: ustawione jest pole customHandlerId — kroki Poziomu 2 zostaną zignorowane, dopóki customHandlerId nie zostanie wyczyszczone.',
            })
          : null,
        stepsWrap,
      ),
    );
  },

  renderPreview(container, entry, ctx) {
    const bp = asAiBehavior(entry);
    const pack = ctx.store.getState().draftPack;
    const isLevel1 = Boolean(bp.customHandlerId && bp.customHandlerId.trim().length > 0);

    const usedByEnemies = pack.registries.enemies.filter((e) => e.aiBehaviorId === bp.id);
    const usedByBosses = pack.registries.bosses.filter(
      (b) =>
        b.aiBehaviorId === bp.id ||
        (Array.isArray(b.phases) &&
          b.phases.some(
            (p: unknown) =>
              typeof p === 'object' &&
              p !== null &&
              (p as { aiBehaviorId?: string }).aiBehaviorId === bp.id,
          )),
    );

    const usageList = el('div', { className: 'dev-field-row' });
    if (usedByEnemies.length === 0 && usedByBosses.length === 0) {
      usageList.appendChild(
        el('div', { className: 'dev-field-hint', text: 'Żaden wróg ani boss nie używa tego AI.' }),
      );
    } else {
      for (const e of usedByEnemies) {
        usageList.appendChild(
          el(
            'div',
            { className: 'dev-row-between' },
            badge(`Wróg: ${e.name}`, 'default'),
            btn('Skocz ↗', () => ctx.jumpToEntry('enemies', e.id), { size: 'sm', variant: 'ghost' }),
          ),
        );
      }
      for (const b of usedByBosses) {
        usageList.appendChild(
          el(
            'div',
            { className: 'dev-row-between' },
            badge(`Boss: ${b.name}`, 'accent'),
            btn('Skocz ↗', () => ctx.jumpToEntry('bosses', b.id), { size: 'sm', variant: 'ghost' }),
          ),
        );
      }
    }

    const stepsPreview = el('div', { className: 'dev-field-row' });
    if (isLevel1) {
      stepsPreview.appendChild(badge(`Handler TS: ${bp.customHandlerId}`, 'accent'));
    } else if ((bp.steps?.length ?? 0) > 0) {
      (bp.steps ?? []).forEach((st, i) => {
        stepsPreview.appendChild(
          el('div', { className: 'dev-field-hint', text: `${i + 1}. ${summarizeStep(st)}` }),
        );
      });
    } else {
      stepsPreview.appendChild(badge('Brak kroków (wait)', 'warn'));
    }

    container.appendChild(
      sectionCard(
        `Podgląd AI: ${bp.name}`,
        badge(isLevel1 ? 'Poziom 1' : 'Poziom 2', isLevel1 ? 'accent' : 'ok'),
        el('div', { className: 'dev-field-label', text: 'Pipeline decyzji:' }),
        stepsPreview,
        el('div', { className: 'dev-field-label', text: 'Używane przez:' }),
        usageList,
      ),
    );
  },
};
