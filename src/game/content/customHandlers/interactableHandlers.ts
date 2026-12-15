import type { CustomHandlerCatalog } from '../../core/blueprints/customHandlers';

/**
 * Opcjonalne handlery TypeScript (escape hatch) dla obiektów interaktywnych areny.
 */
export const INTERACTABLE_CUSTOM_HANDLERS: Pick<CustomHandlerCatalog, 'interactables'> = {
  interactables: {},
};
