import type { CallStep, Definition, FlowNode, MetadataReference, Step } from '../bods/types.ts';
import { catalogLabels, identity, qualified } from './types.ts';
import type { CatalogKind, CatalogStep, Reference, Snapshot } from './types.ts';

type Resolution = { status: 'available'; id: string }
  | { status: 'missing' | 'unknown' }
  | { status: 'ambiguous' | 'conflict'; id: string };
export const resolutionLabels = {
  available: 'Available', missing: 'Missing in this profile', unknown: 'Unknown or withheld identity',
  ambiguous: 'Ambiguous identity', conflict: 'Conflict',
};
export function referenceName(ref: Reference | null) {
  if (!ref) return 'Unsupported call';
  return ref.kind === 'table' ? [ref.datastore, ref.owner, ref.name].map(name => name ?? 'Unknown').join(' / ') : ref.name ?? 'Unavailable name';
}
export interface Link {
  id: string;
  ownerId: string;
  label: string;
  role: string;
  child?: string;
  reference: Reference | null;
  resolution: Resolution;
}
export function referenceKey(ref: Reference | null) {
  if (!ref?.name || ref.kind === 'table' && (!ref.datastore || !ref.owner)) return undefined;
  return JSON.stringify(ref.kind === 'table' ? ['table', ref.datastore, ref.owner, ref.name] : [ref.kind, ref.name]);
}
export interface Hit {
  id: string;
  child?: string;
  field?: number;
  label: string;
  context: string;
  kind: CatalogKind | 'query';
  search: string;
}
export function catalogLookup(snapshot: Snapshot) {
  const entries = new Map(snapshot.records.map(record => [identity(record.content), record]));
  const conflicts = new Map(snapshot.conflicts.map(conflict => [conflict.key, conflict]));
  function resolve(ref: Reference | null): Resolution {
    const key = referenceKey(ref);
    if (!key) return { status: 'unknown' };
    const conflict = conflicts.get(key);
    if (conflict) return { status: conflict.ambiguous ? 'ambiguous' : 'conflict', id: key };
    if (ref?.kind === 'table' && ref.databaseWithheld) return { status: 'unknown' };
    const entry = entries.get(key);
    return entry ? { status: 'available', id: key } : { status: 'missing' };
  }
  return { entries, conflicts, resolve };
}

export function catalogView(snapshot: Snapshot, buildSearch = true) {
  const { entries, conflicts, resolve } = catalogLookup(snapshot);
  const definitions = new Map<string, Definition>();
  const links = new Map<string, Link[]>();
  const reverse = new Map<string, Link[]>();
  const unresolved = new Map<string, Link[]>();
  const occurrences = new Map<string, Link>();
  const hits: Hit[] = [];
  const tables = new Map<string, string[]>();
  function addHit(hit: Omit<Hit, 'search'>) {
    if (buildSearch) hits.push({ ...hit, search: `${hit.label} ${hit.context} ${hit.kind}`.toLocaleLowerCase() });
  }
  for (const [id, { content }] of entries) {
    const context = qualified(content);
    const local = (part: string) => `${id}/${part}`;
    const related: Link[] = [];
    links.set(id, related);
    function link(label: string, reference: Reference | null, role: string, child?: string) {
      const resolution = resolve(reference);
      const occurrence = { id: `${id}/reference-${related.length}`, ownerId: id, label, role, reference, resolution, child };
      related.push(occurrence);
      occurrences.set(occurrence.id, occurrence);
      const target = resolution.status === 'available' ? resolution.id : referenceKey(reference);
      const index = resolution.status === 'available' && !conflicts.has(id) ? reverse : unresolved;
      if (target) {
        const list = index.get(target) ?? [];
        list.push(occurrence);
        index.set(target, list);
      }
      return resolution;
    }
    function step(item: CatalogStep): Step {
      const base = { id: local(item.id), block: item.block && local(item.block) };
      if (item.kind === 'call') {
        const ref = item.reference;
        const result = link(referenceName(ref), ref, 'Call', base.id);
        const outcome: CallStep['outcome'] = ref && (ref.kind === 'workflow' || ref.kind === 'dataflow')
          ? result.status === 'available' ? { status: 'resolved', targetKind: ref.kind, targetId: result.id }
            : { status: result.status === 'missing' ? 'missing' : 'ambiguous', targetKind: ref.kind }
          : { status: 'unsupported' };
        return { ...base, kind: 'call', label: referenceName(ref), outcome };
      }
      if (item.kind === 'try' || item.kind === 'catch') {
        return { ...base, kind: item.kind, tryId: item.tryId && local(item.tryId), steps: item.steps.map(step) };
      }
      return { ...base, kind: item.kind, label: item.kind === 'script' ? 'Script' : 'Unsupported step',
        actions: 'actions' in item ? item.actions : undefined };
    }
    const nodes: FlowNode[] = content.nodes.map(node => {
      const child = local(node.id);
      if (node.query) {
        addHit({ id, child, label: node.label, context, kind: 'query' });
        node.fields.forEach((field, ordinal) => addHit({ id, child, field: ordinal, label: field.name,
          context: `${context} / ${node.label}`, kind: 'query' }));
      } else {
        addHit({ id, child, label: node.label, context, kind: content.kind });
        node.fields.forEach((field, ordinal) => addHit({ id, child, field: ordinal, label: field.name,
          context: `${context} / ${node.label}`, kind: content.kind }));
      }
      const { reference: ref } = node;
      let metadata: MetadataReference | undefined;
      if (ref) {
        const role = node.kind === 'source' || node.kind === 'fileSource' ? 'Source' : 'Target';
        const result = link(node.label, ref, role, child);
        if (ref.kind === 'table') link(node.label, { kind: 'datastore', name: ref.datastore }, `${role} datastore`, child);
        metadata = { name: ref.name, status: result.status === 'available' ? 'resolved' : result.status === 'missing' ? 'missing' : 'ambiguous',
          targetId: result.status === 'available' ? result.id : undefined,
          owner: ref.kind === 'table' ? ref.owner : undefined, datastore: ref.kind === 'table' ? ref.datastore : undefined };
      }
      return { id: child, kind: node.kind, label: node.label, tag: node.tag, fields: node.fields, properties: node.properties, metadata,
        inputs: node.inputs.map(port => ({ ...port, id: local(port.id), sourceId: port.sourceId && local(port.sourceId) })),
        outputs: node.outputs.map(port => ({ ...port, id: local(port.id) })),
        query: node.query && { ...node.query, fields: node.fields }, queryFields: node.query && node.fields.length };
    });
    const definition: Definition = {
      id, kind: content.kind === 'project' ? 'unknown' : content.kind, label: content.name,
      fields: content.fields, properties: content.properties, owner: content.table?.owner, datastore: content.table?.datastore,
      nodes, steps: content.steps.map(step), tableIds: [],
      edges: content.edges.map(e => ({ id: local(e.id), source: local(e.source), target: local(e.target),
        inputId: local(e.inputId), outputId: local(e.outputId) })),
    };
    definitions.set(id, definition);
    for (const member of content.members) link(referenceName(member), member, 'Project membership');
    if (content.table) {
      const target = link('Datastore', { kind: 'datastore', name: content.table.datastore }, 'Table datastore');
      if (target.status === 'available' && !conflicts.has(id)) {
        const list = tables.get(target.id) ?? [];
        list.push(id);
        tables.set(target.id, list);
      }
    }
    addHit({ id, label: context, context: catalogLabels[content.kind], kind: content.kind });
    content.fields.forEach((field, ordinal) => addHit({ id, field: ordinal, label: field.name,
      context: `${catalogLabels[content.kind]} / ${context}`, kind: content.kind }));
  }
  for (const [id, tableIds] of tables) {
    const def = definitions.get(id)!;
    definitions.set(id, { ...def, tableIds });
  }
  return { entries, conflicts, definitions, links, hits, resolve, reverse, unresolved, occurrences };
}
export type CatalogView = ReturnType<typeof catalogView>;
