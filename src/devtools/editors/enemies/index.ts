import type { EditorModuleRegistry } from '../../studio/moduleRegistry';
import { CombatTtkSimulator } from '../../simulators/CombatTtkSimulator';
import { AiBehaviorEditor } from './AiBehaviorEditor';
import { BossEditor } from './BossEditor';
import {
  bossesBalanceSection,
  combatBalanceSection,
  enemiesBalanceSection,
} from './CombatAndScalingBalanceSections';
import { EnemyEditor } from './EnemyEditor';
import { EnemyWeaponProfilesLibrary } from './EnemyWeaponProfilesLibrary';

export {
  AiBehaviorEditor,
  BossEditor,
  CombatTtkSimulator,
  EnemyEditor,
  EnemyWeaponProfilesLibrary,
  bossesBalanceSection,
  combatBalanceSection,
  enemiesBalanceSection,
};

/**
 * Rejestruje wszystkie moduły edycji przeciwników, bossów, AI, balansu walki/skalowania,
 * biblioteki profili broni wrogów oraz symulatora walki TTK w `EditorModuleRegistry`.
 */
export function registerEnemyDevModules(registry: EditorModuleRegistry): void {
  registry
    .registerEditor(EnemyEditor)
    .registerEditor(BossEditor)
    .registerEditor(AiBehaviorEditor)
    .registerBalanceSection(combatBalanceSection)
    .registerBalanceSection(enemiesBalanceSection)
    .registerBalanceSection(bossesBalanceSection)
    .registerLibrary(EnemyWeaponProfilesLibrary)
    .registerSimulator(CombatTtkSimulator);
}
