import { referenceName, resolutionLabels } from './browse.ts';
import type { CatalogView, Link } from './browse.ts';
import { catalogLabels, qualified } from './types.ts';
import type { Workspace } from '../bods/types.ts';
import { children, expressionPolicy, tag } from '../bods/xml.ts';
import { safeName } from './safety.ts';

export type Target =
  | { kind: 'definition'; id: string; child?: string; field?: number; focus?: string }
  | { kind: 'schema'; datastore: string | null; owner: string | null }
  | { kind: 'group'; datastore: string | null }
  | { kind: 'occurrence'; id: string }
  | { kind: 'conflict'; id: string };
export interface TreeRow {
  key: string;
  label: string;
  tooltip?: string;
  icon: string;
  note?: string;
  count?: number;
  target?: Target;
  children?: TreeRow[];
}
export const rowKey = (...parts: (string | null)[]) => JSON.stringify(parts);
export function tabKey(target: Target) {
  return target.kind === 'definition' ? rowKey(target.kind, target.id, target.child ?? null)
    : target.kind === 'schema' ? rowKey(target.kind, target.datastore, target.owner)
    : target.kind === 'group' ? rowKey(target.kind, target.datastore) : rowKey(target.kind, target.id);
}
export function supportedTarget(view: CatalogView, target: Target) {
  if (target.kind === 'definition') return !!view.entries.has(target.id) && (!target.child
    || view.definitions.get(target.id)?.nodes.some(n => n.id === target.child));
  if (target.kind === 'occurrence') return view.occurrences.has(target.id);
  if (target.kind === 'conflict') return view.conflicts.has(target.id);
  const group = groupedTables(view).get(target.datastore);
  return target.kind === 'schema' ? !!group?.has(target.owner) : !!group;
}

type Groups = Map<string | null, Map<string | null, { ids: string[]; references: Link[] }>>;
export function groupedTables(view: CatalogView): Groups {
  const groups: Groups = new Map();
  function bucket(datastore: string | null, owner: string | null) {
    const group = groups.get(datastore) ?? new Map();
    const result = group.get(owner) ?? { ids: [], references: [] };
    group.set(owner, result);
    groups.set(datastore, group);
    return result;
  }
  for (const [id, { content }] of view.entries) {
    if (content.table) bucket(content.table.datastore, content.table.owner).ids.push(id);
  }
  for (const link of view.occurrences.values()) {
    const ref = link.reference;
    if (ref?.kind === 'table' && link.resolution.status !== 'available') bucket(ref.datastore, ref.owner).references.push(link);
    if (ref?.kind === 'datastore' && !view.entries.has(rowKey('datastore', ref.name)) && !groups.has(ref.name)) {
      groups.set(ref.name, new Map());
    }
  }
  return groups;
}

export function buildHierarchy(view: CatalogView) {
  function record(id: string): TreeRow {
    const { content } = view.entries.get(id)!;
    const nodes = view.definitions.get(id)?.nodes ?? [];
    const use = view.links.get(id) ?? [];
    const children = content.kind === 'dataflow' ? nodes.map(node => ({
      key: rowKey('node', node.id), label: node.label, tooltip: `${content.name} / ${node.label}`, icon: node.kind,
      target: { kind: 'definition', id, child: node.id } as Target,
    })) : use.filter(link => link.role === 'Call' || link.role === 'Project membership').map(occurrence);
    return { key: rowKey('record', id), label: content.name, tooltip: qualified(content), icon: content.kind,
      note: view.conflicts.has(id) ? 'Conflict' : undefined, target: { kind: 'definition', id }, children: children.length ? children : undefined };
  }
  function occurrence(link: Link): TreeRow {
    return { key: rowKey('occurrence', link.id), label: link.reference?.name ?? 'Identity unavailable',
      tooltip: `${link.role} · ${referenceName(link.reference)}`, icon: link.reference?.kind ?? 'unknown',
      note: link.resolution.status === 'available' ? 'Link' : resolutionLabels[link.resolution.status],
      target: link.resolution.status === 'available' ? { kind: 'definition', id: link.resolution.id } : { kind: 'occurrence', id: link.id } };
  }
  const groups = groupedTables(view);
  for (const { content } of view.entries.values()) {
    if (content.kind === 'datastore' && !groups.has(content.name)) groups.set(content.name, new Map());
  }
  const stores: TreeRow[] = [...groups].sort(([a],[b]) => (a ?? '').localeCompare(b ?? '')).map(([datastore, owners]) => {
    const key = rowKey('datastore', datastore);
    const actual = view.entries.has(key);
    return {
      key: actual ? rowKey('record', key) : rowKey('group', datastore),
      label: datastore ?? 'Datastore unknown', icon: 'datastore', note: view.conflicts.has(key) ? 'Conflict' : actual ? undefined : 'Reference only',
      target: actual ? { kind: 'definition', id: key } : { kind: 'group', datastore },
      children: [...owners].sort(([a],[b]) => (a ?? '').localeCompare(b ?? '')).map(([owner, group]) => ({
        key: rowKey('schema', datastore, owner), label: owner ?? 'Owner unknown', icon: 'schema', count: group.ids.length,
        target: { kind: 'schema', datastore, owner } as Target,
        children: [...group.ids.map(record).sort((a,b) => a.label.localeCompare(b.label)),
          ...[...new Map(group.references.map(ref => [referenceName(ref.reference), ref])).values()].map(occurrence)],
      })),
    };
  });
  const roots: TreeRow[] = [{ key: 'Datastores', label: 'Datastores', icon: 'datastore', count: stores.filter(row => row.target?.kind === 'definition').length, children: stores }];
  const categories = [['project','Projects'], ['job','Jobs'], ['workflow','Workflows'], ['dataflow','Data Flows'],
    ['fileFormat','File Formats'], ['scriptFunction','Functions'], ['unknown','Other / unsupported']] as const;
  for (const [kind, label] of categories) {
    const children = [...view.entries].filter(([, entry]) => entry.content.kind === kind)
      .map(([id]) => record(id)).sort((a,b) => a.label.localeCompare(b.label));
    roots.push({ key: kind, label, icon: kind, count: children.length, children });
  }
  const unresolved = [...view.occurrences.values()].filter(link => link.resolution.status !== 'available');
  const conflicts: TreeRow[] = [...view.conflicts].map(([id, conflict]) => ({
    key: rowKey('conflict', id), label: view.entries.get(id)?.content.name ?? (JSON.parse(id) as string[]).at(-1)!,
    tooltip: id, icon: 'unknown', note: conflict.ambiguous ? 'Ambiguous' : 'Conflict', target: { kind: 'conflict', id },
  }));
  roots.push({ key: 'unresolved', label: 'Unresolved references / conflicts', icon: 'unknown',
    count: unresolved.length + conflicts.length, children: [...conflicts, ...unresolved.map(occurrence)] });
  const paths = new Map<string, { key: string; index: number }[]>();
  function index(rows: TreeRow[], parent: { key: string; index: number }[]) {
    rows.forEach((row, ordinal) => {
      const path = [...parent, { key: row.key, index: ordinal }];
      paths.set(row.key, path);
      if (row.children) index(row.children, path);
    });
  }
  index(roots, []);
  return { roots, paths, groups };
}
export type Hierarchy = ReturnType<typeof buildHierarchy>;

export interface WorkingProject {
  id: string;
  name: string;
  members: readonly { name: string; id?: string; ambiguous: boolean }[];
}
export function readWorkingProjects(workspace: Workspace): WorkingProject[] {
  const elements = [...workspace.document.documentElement.children];
  if (!elements.some(el => tag(el) === 'DIProject')) return [];
  const show = expressionPolicy(workspace.document.documentElement);
  const allowed = (text: string | null) => safeName(text) && show(text).state === 'visible' ? text : null;
  const jobs = new Map<string, string[]>();
  elements.forEach((el, index) => {
    if (tag(el) !== 'DIJob') return;
    const name = allowed(el.getAttribute('name'));
    const def = workspace.model.definitions[index];
    if (!name || !def) return;
    jobs.set(name, [...jobs.get(name) ?? [], def.id]);
  });
  return elements.flatMap((el, index) => {
    if (tag(el) !== 'DIProject') return [];
    const def = workspace.model.definitions[index];
    if (!def) return [];
    const members = children(el, 'DIJobRef').map(ref => {
      const name = allowed(ref.getAttribute('name'));
      const matches = name ? jobs.get(name) ?? [] : [];
      return { name: name ?? 'Identity unavailable', id: matches.length === 1 ? matches[0] : undefined, ambiguous: matches.length > 1 };
    });
    return [{ id: def.id, name: allowed(el.getAttribute('name')) ?? 'Project name unavailable', members }];
  });
}

export function targetInfo(view: CatalogView, target: Target) {
  if (target.kind === 'group') return { label: target.datastore ?? 'Datastore unknown', path: 'Reference-only datastore' };
  if (target.kind === 'schema') return { label: target.owner ?? 'Owner unknown', path: `${target.datastore ?? 'Datastore unknown'} / ${target.owner ?? 'Owner unknown'}` };
  if (target.kind === 'occurrence') {
    const link = view.occurrences.get(target.id);
    return { label: link?.reference?.name ?? 'Unresolved reference', path: link ? referenceName(link.reference) : 'Stale reference' };
  }
  const entry = view.entries.get(target.id);
  const child = target.kind === 'definition' && view.definitions.get(target.id)?.nodes.find(n => n.id === target.child);
  return { label: child ? child.label : entry?.content.name ?? (JSON.parse(target.id) as string[]).at(-1)!,
    path: entry ? [catalogLabels[entry.content.kind], qualified(entry.content), child ? child.label : null].filter(Boolean).join(' / ') : 'Conflict' };
}
