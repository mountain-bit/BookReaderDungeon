import { bookshopEconomySimulator } from '../../simulators/BookshopEconomySimulatorView';
import type { EditorModuleRegistry } from '../../studio/moduleRegistry';
import {
  BOOKSHOP_AND_VENDOR_BALANCE_SECTIONS,
  bookshopEconomyBalanceSection,
  bookshopPricingBalanceSection,
  vendorsBalanceSection,
} from './BookshopAndVendorBalanceSections';
import {
  BOOKSHOP_CONTENT_EDITORS,
  customerEditor,
  decorationEditor,
  metaUpgradeEditor,
  shelfEditor,
  shopEventEditor,
} from './BookshopContentEditors';
import { vendorEditor, VendorEditor } from './VendorEditor';

/**
 * Rejestruje edytory księgarni i handlarzy (6 rejestrów), 3 sekcje balansu oraz symulator ekonomii księgarni.
 */
export function registerBookshopDevModules(registry: EditorModuleRegistry): void {
  registry.registerEditor(vendorEditor);
  registry.registerEditor(shelfEditor);
  registry.registerEditor(decorationEditor);
  registry.registerEditor(metaUpgradeEditor);
  registry.registerEditor(customerEditor);
  registry.registerEditor(shopEventEditor);

  for (const section of BOOKSHOP_AND_VENDOR_BALANCE_SECTIONS) {
    registry.registerBalanceSection(section);
  }

  registry.registerSimulator(bookshopEconomySimulator);
}

export {
  BOOKSHOP_AND_VENDOR_BALANCE_SECTIONS,
  BOOKSHOP_CONTENT_EDITORS,
  bookshopEconomyBalanceSection,
  bookshopPricingBalanceSection,
  customerEditor,
  decorationEditor,
  metaUpgradeEditor,
  shelfEditor,
  shopEventEditor,
  vendorEditor,
  VendorEditor,
  vendorsBalanceSection,
};
