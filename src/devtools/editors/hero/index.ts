import { HeroBuildCalculator } from '../../simulators/HeroBuildCalculator';
import type { EditorModuleRegistry } from '../../studio/moduleRegistry';
import { ClassEditor } from './ClassEditor';
import { ArmorEditor, ShieldEditor, WeaponEditor } from './EquipmentEditors';
import { HeroBalanceSection } from './HeroBalanceSection';
import { HeroBuildPresetsLibrary } from './HeroBuildPresetsLibrary';
import {
  AbilityEditor,
  DreamItemEditor,
  FeatEditor,
  StatusEditor,
} from './RpgContentEditors';

export {
  AbilityEditor,
  ArmorEditor,
  ClassEditor,
  DreamItemEditor,
  FeatEditor,
  HeroBalanceSection,
  HeroBuildCalculator,
  HeroBuildPresetsLibrary,
  ShieldEditor,
  StatusEditor,
  WeaponEditor,
};

/**
 * Rejestruje w `EditorModuleRegistry` komplet modułów Wave 3 UI-3:
 * 8 edytorów RPG (`classes`, `weapons`, `armors`, `shields`, `items`, `feats`, `abilities`, `statuses`),
 * sekcję balansu progresji `'hero'`, bibliotekę `'heroBuildPresets'` oraz symulator `'hero_build_calculator'`.
 */
export function registerHeroDevModules(registry: EditorModuleRegistry): void {
  registry
    .registerEditor(ClassEditor)
    .registerEditor(WeaponEditor)
    .registerEditor(ArmorEditor)
    .registerEditor(ShieldEditor)
    .registerEditor(DreamItemEditor)
    .registerEditor(FeatEditor)
    .registerEditor(AbilityEditor)
    .registerEditor(StatusEditor)
    .registerBalanceSection(HeroBalanceSection)
    .registerLibrary(HeroBuildPresetsLibrary)
    .registerSimulator(HeroBuildCalculator);
}
