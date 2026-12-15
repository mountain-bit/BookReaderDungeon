import type {
  CharacterBodyStyle,
  CharacterHeadgear,
  CharacterVisualSpec,
  VisualShape,
  VisualSpec,
  WeaponVisualArchetype,
} from '../../game/core/shared/baseTypes';
import { CHARACTER_TEXTURE_SIZE, drawCharacterToSurface } from '../../game/visual/characterSpriteDrawer';
import { drawVisualSpecToSurface } from '../../game/visual/visualSpecDrawer';
import { createCanvas2dDrawSurface } from '../canvas/canvas2dSurface';
import {
  checkboxInput,
  clearChildren,
  colorNumberInput,
  el,
  fieldRow,
  sectionCard,
  selectInput,
  textInput,
  type SelectOption,
} from './devDomHelpers';

const VISUAL_SHAPES: readonly SelectOption<VisualShape>[] = [
  { value: 'circle', label: 'Koło (circle)' },
  { value: 'square', label: 'Kwadrat (square)' },
  { value: 'diamond', label: 'Romb (diamond)' },
  { value: 'hex', label: 'Sześciokąt (hex)' },
  { value: 'book', label: 'Książka (book)' },
  { value: 'tree', label: 'Drzewo (tree)' },
  { value: 'ore', label: 'Ruda (ore)' },
  { value: 'herb', label: 'Zioło (herb)' },
  { value: 'shrine', label: 'Kapliczka (shrine)' },
  { value: 'crate', label: 'Skrzynia (crate)' },
  { value: 'vat', label: 'Kadź (vat)' },
  { value: 'shelf', label: 'Półka (shelf)' },
  { value: 'decor', label: 'Dekoracja (decor)' },
  { value: 'customer', label: 'Klient (customer)' },
  { value: 'npc', label: 'NPC (npc)' },
  { value: 'boss', label: 'Boss (boss)' },
];

const BODY_STYLES: readonly SelectOption<CharacterBodyStyle>[] = [
  { value: 'agile', label: 'Zwinny (agile)' },
  { value: 'hulking', label: 'Masywny (hulking)' },
  { value: 'robed', label: 'Szaty (robed)' },
  { value: 'quadruped', label: 'Czworonożny (quadruped)' },
  { value: 'armored', label: 'Opancerzony (armored)' },
  { value: 'boss_nature', label: 'Boss: Natura (boss_nature)' },
  { value: 'boss_colossus', label: 'Boss: Kolos (boss_colossus)' },
  { value: 'boss_wyrm', label: 'Boss: Żmij (boss_wyrm)' },
];

const HEADGEARS: readonly SelectOption<CharacterHeadgear>[] = [
  { value: 'none', label: 'Brak (none)' },
  { value: 'hood', label: 'Kaptur (hood)' },
  { value: 'mushroom_cap', label: 'Kapelusz grzyba (mushroom_cap)' },
  { value: 'wide_hat', label: 'Szeroki kapelusz (wide_hat)' },
  { value: 'ears', label: 'Uszy (ears)' },
  { value: 'feather_cap', label: 'Czapka z piórem (feather_cap)' },
  { value: 'pointed_hood', label: 'Szpiczasty kaptur (pointed_hood)' },
  { value: 'knight_helm', label: 'Hełm rycerski (knight_helm)' },
  { value: 'goggles', label: 'Gogle + plecak (goggles)' },
  { value: 'antler_crown', label: 'Korona z poroża (antler_crown)' },
  { value: 'furnace_crown', label: 'Korona pieca (furnace_crown)' },
  { value: 'dragon_horns', label: 'Rogi smoka (dragon_horns)' },
];

const WEAPON_ARCHETYPES: readonly SelectOption<WeaponVisualArchetype>[] = [
  { value: 'sword_shield', label: 'Miecz i tarcza (sword_shield)' },
  { value: 'twin_daggers', label: 'Podwójne sztylety (twin_daggers)' },
  { value: 'bow', label: 'Łuk (bow)' },
  { value: 'tome_wand', label: 'Tom i różdżka (tome_wand)' },
  { value: 'herbal_staff', label: 'Kostur zielarza (herbal_staff)' },
  { value: 'thorn_staff', label: 'Cierniowy kostur (thorn_staff)' },
  { value: 'spore_club', label: 'Maczuga zarodników (spore_club)' },
  { value: 'claws_fangs', label: 'Pazury i kły (claws_fangs)' },
  { value: 'alchemical_vial', label: 'Fiolka alchemika (alchemical_vial)' },
  { value: 'colossus_hammer', label: 'Młot kolosa (colossus_hammer)' },
  { value: 'wyrm_scrolls', label: 'Zwoje żmija (wyrm_scrolls)' },
];

export interface VisualSpecEditorOptions {
  readonly spec: VisualSpec | undefined;
  readonly onChange: (nextSpec: VisualSpec, coalesceKey?: string) => void;
}

const DEFAULT_VISUAL_SPEC: VisualSpec = {
  shape: 'circle',
  primaryColor: 0x38bdf8,
  accentColor: 0xf8fafc,
};

const DEFAULT_CHARACTER_SPEC: CharacterVisualSpec = {
  bodyStyle: 'agile',
  headgear: 'hood',
  weaponArchetype: 'sword_shield',
  secondaryColor: 0x334155,
  weaponColor: 0xe2e8f0,
  eyeColor: 0xfef08a,
  isBoss: false,
};

/**
 * Renderuje samodzielny podgląd `VisualSpec` na Canvas 2D poprzez `createCanvas2dDrawSurface`
 * oraz `drawCharacterToSurface` / `drawVisualSpecToSurface`.
 */
export function renderVisualSpecPreviewCanvas(
  spec: VisualSpec | undefined,
  displaySize = 96,
): HTMLCanvasElement {
  const logicalSize = spec?.character ? CHARACTER_TEXTURE_SIZE : 48;
  const canvas = document.createElement('canvas');
  canvas.width = displaySize;
  canvas.height = displaySize;
  const ctx = canvas.getContext('2d');
  if (!ctx || !spec) {
    return canvas;
  }

  ctx.save();
  const scale = displaySize / logicalSize;
  ctx.scale(scale, scale);
  const surface = createCanvas2dDrawSurface(ctx);
  if (spec.character) {
    drawCharacterToSurface(surface, spec, CHARACTER_TEXTURE_SIZE);
  } else {
    drawVisualSpecToSurface(surface, spec, 48);
  }
  ctx.restore();
  return canvas;
}

/**
 * Pełny edytor `VisualSpec` oraz opcjonalnego `CharacterVisualSpec` z podglądem na żywo w Canvas 2D.
 */
export function renderVisualSpecEditor(options: VisualSpecEditorOptions): HTMLElement {
  const current: VisualSpec = options.spec ?? DEFAULT_VISUAL_SPEC;
  const root = el('div', { className: 'dev-field-row' });
  const previewHolder = el('div', { className: 'dev-canvas-stage' });
  const formHolder = el('div', { className: 'dev-field-row' });

  const redrawPreview = (spec: VisualSpec) => {
    clearChildren(previewHolder);
    const canvas1x = renderVisualSpecPreviewCanvas(spec, spec.character ? 64 : 48);
    const canvas2x = renderVisualSpecPreviewCanvas(spec, 112);
    previewHolder.style.gap = '12px';
    previewHolder.append(canvas1x, canvas2x);
  };

  const emitChange = (next: VisualSpec, coalesceKey?: string) => {
    redrawPreview(next);
    options.onChange(next, coalesceKey);
  };

  const renderForm = () => {
    clearChildren(formHolder);

    formHolder.appendChild(
      fieldRow(
        'Kształt bazowy (shape)',
        selectInput(current.shape, VISUAL_SHAPES, (shape) => {
          emitChange({ ...current, shape });
        }),
        { inline: true },
      ),
    );

    formHolder.appendChild(
      fieldRow(
        'Kolor główny',
        colorNumberInput(current.primaryColor, (primaryColor) => {
          emitChange({ ...current, primaryColor }, 'visual.primaryColor');
        }),
        { inline: true },
      ),
    );

    formHolder.appendChild(
      fieldRow(
        'Kolor akcentu',
        colorNumberInput(current.accentColor ?? 0xf8fafc, (accentColor) => {
          emitChange({ ...current, accentColor }, 'visual.accentColor');
        }),
        { inline: true },
      ),
    );

    formHolder.appendChild(
      fieldRow(
        'Klucz tekstury / glif',
        el(
          'div',
          { className: 'dev-grid-2' },
          textInput(
            current.textureKey ?? '',
            (val) => {
              const clean = val.trim();
              emitChange(
                { ...current, textureKey: clean.length > 0 ? clean : undefined },
                'visual.textureKey',
              );
            },
            { placeholder: 'textureKey (opcj.)', mono: true },
          ),
          textInput(
            current.glyph ?? '',
            (val) => {
              const clean = val.trim();
              emitChange(
                { ...current, glyph: clean.length > 0 ? clean : undefined },
                'visual.glyph',
              );
            },
            { placeholder: 'glyph (opcj.)' },
          ),
        ),
        { inline: true },
      ),
    );

    const hasChar = Boolean(current.character);
    formHolder.appendChild(
      checkboxInput(hasChar, 'Użyj proceduralnego spritu postaci 64×64 (CharacterVisualSpec)', (checked) => {
        if (checked) {
          emitChange({
            ...current,
            character: current.character ?? { ...DEFAULT_CHARACTER_SPEC },
          });
        } else {
          const { character: _removed, ...rest } = current;
          emitChange(rest);
        }
      }),
    );

    if (current.character) {
      const charSpec = current.character;
      const updateChar = (patch: Partial<CharacterVisualSpec>, coalesceKey?: string) => {
        emitChange(
          {
            ...current,
            character: {
              ...charSpec,
              ...patch,
            },
          },
          coalesceKey,
        );
      };

      const charCard = sectionCard(
        'Sylwetka Postaci (CharacterVisualSpec)',
        null,
        fieldRow(
          'Sylwetka (bodyStyle)',
          selectInput(charSpec.bodyStyle, BODY_STYLES, (bodyStyle) => updateChar({ bodyStyle })),
          { inline: true },
        ),
        fieldRow(
          'Nakrycie głowy',
          selectInput(charSpec.headgear, HEADGEARS, (headgear) => updateChar({ headgear })),
          { inline: true },
        ),
        fieldRow(
          'Archetyp broni',
          selectInput(charSpec.weaponArchetype, WEAPON_ARCHETYPES, (weaponArchetype) =>
            updateChar({ weaponArchetype }),
          ),
          { inline: true },
        ),
        fieldRow(
          'Kolor dodatkowy',
          colorNumberInput(charSpec.secondaryColor, (secondaryColor) =>
            updateChar({ secondaryColor }, 'visual.char.secondaryColor'),
          ),
          { inline: true },
        ),
        fieldRow(
          'Kolor broni',
          colorNumberInput(charSpec.weaponColor, (weaponColor) =>
            updateChar({ weaponColor }, 'visual.char.weaponColor'),
          ),
          { inline: true },
        ),
        fieldRow(
          'Kolor oczu',
          colorNumberInput(charSpec.eyeColor ?? 0xfef08a, (eyeColor) =>
            updateChar({ eyeColor }, 'visual.char.eyeColor'),
          ),
          { inline: true },
        ),
        checkboxInput(Boolean(charSpec.isBoss), 'Złota aura Bossa (isBoss)', (isBoss) =>
          updateChar({ isBoss }),
        ),
      );

      formHolder.appendChild(charCard);
    }
  };

  redrawPreview(current);
  renderForm();
  root.append(previewHolder, formHolder);
  return root;
}
