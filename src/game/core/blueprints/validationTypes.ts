import type { GameRegistries } from '../registry/definitions';

export type ValidationSeverity = 'error' | 'warning';

export type RegistryKey = keyof GameRegistries;

export interface ValidationIssue {
  readonly severity: ValidationSeverity;
  readonly code: string;
  readonly message: string;
  readonly registryKey?: RegistryKey | 'balance' | 'libraries';
  readonly sourceId?: string;
  readonly path?: string;
}

export interface ReferenceEdge {
  readonly fromRegistry: RegistryKey | 'libraries';
  readonly fromId: string;
  readonly toRegistry: RegistryKey;
  readonly toId: string;
  readonly fieldPath: string;
}

export interface ReferenceGraph {
  readonly edges: readonly ReferenceEdge[];
  readonly outgoingByNode: Readonly<Record<string, readonly ReferenceEdge[]>>;
  readonly incomingByNode: Readonly<Record<string, readonly ReferenceEdge[]>>;
}
