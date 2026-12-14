export const definitionLabels = {
  job: 'Job',
  workflow: 'Workflow',
  dataflow: 'Dataflow',
  table: 'Table',
  fileFormat: 'File format',
  datastore: 'Datastore',
  scriptFunction: 'Script function',
  unknown: 'Unsupported definition',
} as const;

export type DefinitionKind = keyof typeof definitionLabels;
export type CallableKind = 'workflow' | 'dataflow';

export const nodeLabels = {
  query: 'Query',
  source: 'Database source',
  fileSource: 'File source',
  databaseTarget: 'Database target',
  fileTarget: 'File target',
  merge: 'Merge',
  unknown: 'Unsupported node',
} as const;

export type NodeKind = keyof typeof nodeLabels;

export interface Property {
  name: string;
  value: string;
}

export interface Field {
  name: string;
  datatype: string | null;
  size: string | null;
  precision: string | null;
  scale: string | null;
  nullable: string | null;
  key: string | null;
  parameter?: string | null;
}

export type SafeText =
  | { state: 'visible'; text: string }
  | { state: 'missing' | 'protected' };

export interface Mapping {
  ui: SafeText;
  projection?: SafeText;
  inconsistent: boolean;
}

export const clauseNames = ['SELECT', 'FROM', 'WHERE', 'GROUP BY', 'ORDER BY'] as const;
export type ClauseName = typeof clauseNames[number];
export interface Clause {
  state: 'present' | 'absent' | 'unsupported';
  entries: readonly { text: SafeText; direction?: string }[];
}

export interface Query {
  fields: readonly Field[];
  mappings: readonly Mapping[];
  paired: boolean;
  clauses: Record<ClauseName, Clause>;
}

export interface Port {
  id: string;
  label: string;
}

export interface InputPort extends Port {
  status: 'resolved' | 'missing' | 'ambiguous';
  sourceId?: string;
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  outputId: string;
  inputId: string;
}

export interface MetadataReference {
  status: 'resolved' | 'missing' | 'ambiguous';
  targetId?: string;
  name: string | null;
  owner?: string | null;
  datastore?: string | null;
}

export interface FlowNode {
  id: string;
  kind: NodeKind;
  label: string;
  tag: string;
  inputs: readonly InputPort[];
  outputs: readonly Port[];
  fields: readonly Field[];
  properties: readonly Property[];
  metadata?: MetadataReference;
  query?: Query;
  queryFields?: number;
}

export interface CallStep {
  id: string;
  kind: 'call';
  label: string;
  block?: string;
  outcome:
    | { status: 'resolved'; targetId: string; targetKind: CallableKind }
    | { status: 'missing' | 'ambiguous'; targetKind: CallableKind }
    | { status: 'unsupported' };
}

export type Step = (
  | CallStep
  | { id: string; kind: 'try' | 'catch'; steps: readonly Step[]; block?: string; tryId?: string }
  | { id: string; kind: 'script' | 'unknown'; label: string; block?: string; actions?: readonly string[] }
) & { structure?: 'parallel' | 'conditional' | 'branch'; nested?: readonly Step[] };

export interface Definition {
  id: string;
  kind: DefinitionKind;
  label: string;
  steps: readonly Step[];
  nodes: readonly FlowNode[];
  edges: readonly FlowEdge[];
  fields: readonly Field[];
  properties: readonly Property[];
  owner?: string | null;
  datastore?: string | null;
  tableIds: readonly string[];
}

export interface Diagnostic {
  code: string;
  message: string;
  definitionId?: string;
  nodeId?: string;
}

export interface Inventory {
  definitions: Record<DefinitionKind, number>;
  nodes: Record<NodeKind, number>;
  nodeCount: number;
  queryFields: number;
}

export interface ExplorerModel {
  repositoryVersion: string | null;
  productVersion: string | null;
  definitions: readonly Definition[];
  definitionsById: ReadonlyMap<string, Definition>;
  referencedIds: ReadonlySet<string>;
  inventory: Inventory;
  diagnostics: readonly Diagnostic[];
}

export interface Workspace {
  originalBytes: Uint8Array;
  document: Document;
  model: ExplorerModel;
}
