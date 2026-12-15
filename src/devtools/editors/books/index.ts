import { DreamSynthesisSimulator } from '../../simulators/DreamSynthesisSimulator';
import type { EditorModuleRegistry } from '../../studio/moduleRegistry';
import { BookPresetsLibrary } from './BookPresetsLibrary';
import { BooksBalanceSection } from './BooksBalanceSection';
import { DomainEditor } from './DomainEditor';
import { DreamSynthesisBalanceSection } from './DreamSynthesisBalanceSection';

export {
  BookPresetsLibrary,
  BooksBalanceSection,
  DomainEditor,
  DreamSynthesisBalanceSection,
  DreamSynthesisSimulator,
};

/**
 * Rejestruje wszystkie moduły Dev Studio dla Domen, Książek, Presetów oraz Symulatora Syntezy Snu.
 */
export function registerBooksDevModules(registry: EditorModuleRegistry): void {
  registry
    .registerEditor(DomainEditor)
    .registerBalanceSection(BooksBalanceSection)
    .registerBalanceSection(DreamSynthesisBalanceSection)
    .registerLibrary(BookPresetsLibrary)
    .registerSimulator(DreamSynthesisSimulator);
}
