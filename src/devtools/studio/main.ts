import '../styles/devtools.css';
import { DEFAULT_CUSTOM_HANDLERS } from '../../game/content/customHandlers';
import {
  validateBalanceConfig,
  type GameBalanceConfig as CoreGameBalanceConfig,
} from '../../game/core/balance/balanceConfig';
import { compileContentPack } from '../../game/core/blueprints/compiler';
import { DevApiClient } from '../api/devApiClient';
import { DevSyncChannel } from '../api/devSyncChannel';
import {
  createDefaultBalanceConfig,
  createDefaultContentPack,
  toCoreContentPack,
  type ContentPackJson,
  type GameBalanceConfig,
  type ValidationIssue,
  type ValidationReport,
} from '../api/types';
import { registerBooksDevModules } from '../editors/books';
import { registerBookshopDevModules } from '../editors/bookshop';
import { registerEnemyDevModules } from '../editors/enemies';
import { registerHeroDevModules } from '../editors/hero';
import { registerMapDevModules } from '../editors/map';
import { defaultCompileAndValidate, StudioStore } from '../state/StudioStore';
import { createEditorRegistry } from './moduleRegistry';
import { StudioShell } from './StudioShell';

function mapRegistryKey(
  raw: string | undefined,
): ValidationIssue['registry'] {
  if (!raw) return undefined;
  if (raw === 'balance' || raw === 'libraries' || raw === 'manifest') {
    return raw;
  }
  return raw as ValidationIssue['registry'];
}

function compileAndValidateStudioDraft(
  pack: ContentPackJson,
  balance: GameBalanceConfig,
): ValidationReport {
  const baseReport = defaultCompileAndValidate(pack, balance);
  const errors: ValidationIssue[] = [...baseReport.errors];
  const warnings: ValidationIssue[] = [...baseReport.warnings];
  const seen = new Set<string>(
    [...errors, ...warnings].map(
      (i) => `${i.severity}|${i.registry ?? ''}|${i.entryId ?? ''}|${i.path ?? ''}|${i.message}`,
    ),
  );

  const pushUnique = (issue: ValidationIssue): void => {
    const key = `${issue.severity}|${issue.registry ?? ''}|${issue.entryId ?? ''}|${issue.path ?? ''}|${issue.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (issue.severity === 'warning') {
      warnings.push(issue);
    } else {
      errors.push(issue);
    }
  };

  try {
    const compiled = compileContentPack(toCoreContentPack(pack), {
      balance: balance as unknown as CoreGameBalanceConfig,
      handlers: DEFAULT_CUSTOM_HANDLERS,
    });
    for (const issue of compiled.issues) {
      pushUnique({
        severity: issue.severity,
        code: issue.code,
        message: issue.message,
        registry: mapRegistryKey(issue.registryKey),
        entryId: issue.sourceId,
        path: issue.path,
      });
    }
  } catch (err) {
    try {
      const balanceIssues = validateBalanceConfig(balance as unknown as CoreGameBalanceConfig);
      for (const issue of balanceIssues) {
        pushUnique({
          severity: issue.severity,
          code: issue.code,
          message: issue.message,
          registry: mapRegistryKey(issue.registryKey),
          entryId: issue.sourceId,
          path: issue.path,
        });
      }
    } catch {
      // Ignoruj dodatkowy błąd walidacji awaryjnej
    }
    pushUnique({
      severity: 'error',
      code: 'STUDIO_COMPILE_EXCEPTION',
      registry: 'manifest',
      message: `Błąd kompilacji paczki treści: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
  };
}

async function bootstrapDevStudio(): Promise<void> {
  const root = document.getElementById('devtools-root');
  if (!root) {
    return;
  }

  const api = new DevApiClient();
  const sync = new DevSyncChannel();
  const moduleRegistry = createEditorRegistry();
  registerBooksDevModules(moduleRegistry);
  registerHeroDevModules(moduleRegistry);
  registerEnemyDevModules(moduleRegistry);
  registerMapDevModules(moduleRegistry);
  registerBookshopDevModules(moduleRegistry);

  let initialPack = createDefaultContentPack();
  let initialBalance = createDefaultBalanceConfig();
  let baselinePack: ContentPackJson | null = null;
  let baselineBalance: GameBalanceConfig | null = null;
  let revision = 'offline-defaults';
  let loadWarning: string | null = null;

  try {
    const content = await api.fetchContent();
    revision = content.revision;
    if (content.pack) {
      initialPack = content.pack;
      baselinePack = content.pack;
    } else {
      loadWarning = 'Brak plików JSON w src/game/content/data/ — załadowano pusty szablon paczki.';
    }
    if (content.balance) {
      initialBalance = content.balance;
      baselineBalance = content.balance;
    }
  } catch (err) {
    loadWarning = `Nie udało się połączyć z /__dev_api/content (${err instanceof Error ? err.message : 'offline'}) — tryb domyślny.`;
  }

  const store = new StudioStore({
    initialPack,
    initialBalance,
    baselinePack,
    baselineBalance,
    revision,
    compileAndValidate: compileAndValidateStudioDraft,
  });

  const shell = new StudioShell({
    root,
    store,
    api,
    sync,
    moduleRegistry,
  });

  if (loadWarning) {
    shell.showToast('warning', loadWarning);
  }

  // Globalne skróty klawiszowe Studio: Undo / Redo / Diff & Save
  window.addEventListener('keydown', (event) => {
    const isMod = event.ctrlKey || event.metaKey;
    if (!isMod) return;

    const target = event.target as HTMLElement | null;
    const isTextInput =
      target !== null &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable);

    const key = event.key.toLowerCase();
    if (key === 's') {
      event.preventDefault();
      shell.openSaveDiffModal();
      return;
    }

    if (isTextInput) {
      return;
    }

    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      store.undo();
    } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
      event.preventDefault();
      store.redo();
    }
  });
}

void bootstrapDevStudio();
