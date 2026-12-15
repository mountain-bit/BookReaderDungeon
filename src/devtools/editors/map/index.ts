import type { EditorModuleRegistry } from '../../studio/moduleRegistry';
import { ArenaGenBalanceSection } from './ArenaGenBalanceSection';
import { ArenaPresetsLibrary } from './ArenaPresetsLibrary';
import { DreamMapBalanceSection } from './DreamMapBalanceSection';
import { InteractableEditor } from './InteractableEditor';
import { TerrainBalanceSection } from './TerrainBalanceSection';

export {
  ArenaGenBalanceSection,
  ArenaPresetsLibrary,
  DreamMapBalanceSection,
  InteractableEditor,
  TerrainBalanceSection,
};

/**
 * Rejestruje wszystkie moduły mapy, terenu, obiektów interaktywnych oraz generatorów snu w DevStudio.
 */
export function registerMapDevModules(registry: EditorModuleRegistry): void {
  registry
    .registerEditor(InteractableEditor)
    .registerBalanceSection(TerrainBalanceSection)
    .registerBalanceSection(ArenaGenBalanceSection)
    .registerBalanceSection(DreamMapBalanceSection)
    .registerLibrary(ArenaPresetsLibrary);
}
