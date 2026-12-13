import type { CallableKind, ClauseName, Field, FlowEdge, FlowNode, Property, Query } from '../bods/types.ts';

export const catalogKinds = ['project', 'job', 'workflow', 'dataflow', 'table', 'fileFormat', 'datastore', 'scriptFunction', 'unknown'] as const;
export type CatalogKind = typeof catalogKinds[number];
export const catalogLabels: Record<CatalogKind, string> = {
  project: 'Project', job: 'Job', workflow: 'Workflow', dataflow: 'Data Flow', table: 'Table',
  fileFormat: 'File format', datastore: 'Datastore', scriptFunction: 'Function', unknown: 'Unsupported definition',
};
export const coverageStates = ['complete', 'partial', 'unknown', 'withheld', 'unsupported'] as const;
export type Coverage = typeof coverageStates[number];
export interface CoverageInfo {
  structure: Coverage;
  fields: Coverage;
  types: Coverage;
  keys: Coverage;
  nullability: Coverage;
  expressions: Coverage;
}
export type Reference =
  | { kind: 'job' | CallableKind | 'fileFormat' | 'datastore'; name: string | null }
  | { kind: 'table'; name: string | null; owner: string | null; datastore: string | null; databaseWithheld: boolean };

export type CatalogStep =
  | { id: string; kind: 'call'; block?: string; reference: Reference | null }
  | { id: string; kind: 'try' | 'catch'; block?: string; tryId?: string; steps: CatalogStep[] }
  | { id: string; kind: 'script' | 'unknown'; block?: string; actions?: ('Assignment' | 'Function call')[] };

export interface CatalogNode extends Omit<FlowNode, 'metadata' | 'queryFields' | 'query'> {
  reference?: Reference;
  query?: Omit<Query, 'fields'>;
}

export interface Content {
  kind: CatalogKind;
  name: string;
  tag: string;
  table?: { datastore: string | null; owner: string | null; databaseWithheld: boolean };
  coverage: CoverageInfo;
  fields: readonly Field[];
  properties: readonly Property[];
  steps: readonly CatalogStep[];
  nodes: readonly CatalogNode[];
  edges: readonly FlowEdge[];
  members: readonly Reference[];
}

export interface Provenance {
  importId: string;
  sourceLabel: string;
  importedAt: string;
  repositoryVersion: string | null;
  productVersion: string | null;
  attestation: 'approved-export';
}
export type Source = Omit<Provenance, 'attestation'>;
export interface Candidate {
  content: Content;
  fingerprint: string;
  sources: readonly Source[];
}
export interface RecordEntry extends Candidate {
  sources: readonly Provenance[];
}
export interface Conflict {
  key: string;
  ambiguous: boolean;
  alternatives: readonly { fingerprint: string; sources: readonly Provenance[] }[];
}
export interface Snapshot {
  schemaVersion: 1;
  profileId: string;
  profileLabel: string;
  revision: number;
  updatedAt: string;
  records: readonly RecordEntry[];
  conflicts: readonly Conflict[];
}
export type Clause = Query['clauses'][ClauseName];

export function identity(content: Content): string {
  if (content.table) return JSON.stringify(['table', content.table.datastore, content.table.owner, content.name]);
  return JSON.stringify(content.kind === 'unknown' ? [content.kind, content.tag, content.name] : [content.kind, content.name]);
}

export function qualified(content: Content): string {
  return content.table ? [content.table.datastore ?? 'Unknown datastore', content.table.owner ?? 'Unknown owner', content.name].join(' / ') : content.name;
}
