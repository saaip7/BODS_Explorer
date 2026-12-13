import { catalogView, referenceName, resolutionLabels } from '../catalog/browse.ts';
import type { CatalogView } from '../catalog/browse.ts';
import { validateSnapshot } from '../catalog/schema.ts';
import type { CatalogStep, Content, Snapshot } from '../catalog/types.ts';

export const MAX_CONTEXT_RECORDS = 100;
const MAX_CONTEXT_BYTES = 2 * 1024 * 1024;
export const contextRules = [
  'Use exact approved, qualified object and column names within this snapshot.',
  'Keep existing registered objects distinct from new prerequisites. Report unresolved, withheld and missing metadata.',
  'Use separately approved BODS XML templates to establish construction syntax. Do not invent syntax from this metadata.',
  'Obtain business rules and data definitions separately. Validate any generated XML in authorized native BODS.',
] as const;

export function suggestedDependencies(view: CatalogView, selected: ReadonlySet<string>) {
  const seen = new Set(selected);
  const order = [...selected];
  for (let i = 0; i < order.length; i++) {
    for (const { resolution } of view.links.get(order[i]!) ?? []) {
      if (resolution.status !== 'available' || seen.has(resolution.id)) continue;
      if (seen.size >= MAX_CONTEXT_RECORDS) return { additions: order.filter(key => !selected.has(key)), limited: true };
      seen.add(resolution.id);
      order.push(resolution.id);
    }
  }
  return { additions: order.filter(key => !selected.has(key)), limited: false };
}

function selectedContent(content: Content) {
  function stepShape(step: CatalogStep): object {
    if (step.kind === 'call') return { id: step.id, kind: step.kind, block: step.block, reference: step.reference };
    if (step.kind === 'try' || step.kind === 'catch') {
      return { id: step.id, kind: step.kind, block: step.block, tryId: step.tryId, steps: step.steps.map(stepShape) };
    }
    return { id: step.id, kind: step.kind, block: step.block };
  }
  return {
    kind: content.kind, name: content.name,
    identity: content.table ? { datastore: content.table.datastore, owner: content.table.owner, databaseWithheld: content.table.databaseWithheld } : undefined,
    coverage: content.coverage, fields: content.fields, steps: content.steps.map(stepShape),
    nodes: content.nodes.map(node => ({
      id: node.id, kind: node.kind, label: node.label, inputs: node.inputs, outputs: node.outputs,
      fields: node.fields, query: node.query, reference: node.reference,
    })),
    edges: content.edges,
  };
}

function compose(snapshot: Snapshot, selected: ReadonlySet<string>, additions: ReadonlySet<string>, view: CatalogView) {
  if (!selected.size || selected.size + additions.size > MAX_CONTEXT_RECORDS)
    throw new Error(`Select between 1 and ${MAX_CONTEXT_RECORDS} approved records.`);
  const eligible = new Set(suggestedDependencies(view, selected).additions);
  for (const key of additions) if (!eligible.has(key)) throw new Error('Review the currently suggested dependencies.');
  const included = new Set([...selected, ...additions]);
  const definitions = [...included].map(key => {
    const entry = view.entries.get(key);
    if (!entry || view.conflicts.has(key)) throw new Error('A selected definition is missing or conflicted. Refresh the selection.');
    return {
      key, selection: selected.has(key) ? 'selected' : 'dependency',
      ...selectedContent(entry.content),
      sources: entry.sources.map(source => ({ label: source.sourceLabel, importedAt: source.importedAt, productVersion: source.productVersion })),
    };
  });
  const unresolvedReferences = [...included].flatMap(key => (view.links.get(key) ?? []).flatMap(link => {
    if (link.resolution.status === 'available' && included.has(link.resolution.id)) return [];
    return [{
      from: key, relation: link.label, reference: link.reference, name: referenceName(link.reference),
      status: link.resolution.status === 'available' ? 'Approved dependency omitted by selection' : resolutionLabels[link.resolution.status],
    }];
  }));
  return {
    packageKind: 'bods-reference-context', schemaVersion: 1, profileLabel: snapshot.profileLabel,
    catalogRevision: snapshot.revision, definitions, unresolvedReferences, constraints: contextRules,
  };
}

export interface ContextReview {
  snapshot: Snapshot;
  selected: readonly string[];
  additions: readonly string[];
  text: string;
  bytes: number;
}
export function previewContext(snapshot: Snapshot, selected: ReadonlySet<string>, additions: ReadonlySet<string>, view = catalogView(snapshot, false)): ContextReview {
  const payload = compose(snapshot, selected, additions, view);
  const text = JSON.stringify(payload, null, 2);
  const bytes = new TextEncoder().encode(text).byteLength;
  if (bytes > MAX_CONTEXT_BYTES) throw new Error('The context exceeds 2 MiB. Select fewer definitions.');
  return { snapshot, selected: [...selected], additions: [...additions], text, bytes };
}

export async function exportContext(snapshot: Snapshot, review: ContextReview, approved: boolean) {
  if (!approved) throw new Error('Confirm authorization for the reviewed metadata and its intended transfer.');
  if (snapshot !== review.snapshot) throw new Error('The repository revision changed. Review a fresh package.');
  await validateSnapshot(snapshot);
  const fresh = previewContext(snapshot, new Set(review.selected), new Set(review.additions));
  if (fresh.text !== review.text || fresh.bytes !== review.bytes) throw new Error('Context review changed. Preview the package again.');
  return fresh.text;
}
