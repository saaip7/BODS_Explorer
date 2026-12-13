import { MAX_RECORDS, safeName } from './safety.ts';
import { validateCandidate, validateSnapshot } from './schema.ts';
import { identity } from './types.ts';
import type { Candidate, Conflict, Content, Provenance, RecordEntry, Snapshot } from './types.ts';

export function newCatalog(label: string): Snapshot {
  if (!safeName(label) || label !== label.trim()) throw new Error('Enter an approved profile label using letters, numbers, spaces or underscores.');
  return { schemaVersion: 1, profileId: crypto.randomUUID(), profileLabel: label,
    revision: 0, updatedAt: new Date().toISOString(), records: [], conflicts: [] };
}

interface Group {
  key: string;
  name: string;
  current?: RecordEntry;
  candidates: readonly Candidate[];
  status: 'new' | 'identical' | 'changed' | 'conflict' | 'ambiguous';
  inherited?: Conflict;
}
export interface Review {
  base: Snapshot;
  groups: readonly Group[];
}

function combine(conflicts: readonly Conflict[]): Map<string, Conflict> {
  const result = new Map<string, Conflict>();
  for (const conflict of conflicts) {
    const old = result.get(conflict.key);
    result.set(conflict.key, old ? {
      key: conflict.key, ambiguous: old.ambiguous || conflict.ambiguous,
      alternatives: [...old.alternatives, ...conflict.alternatives],
    } : conflict);
  }
  return result;
}

export async function prepareReview(base: Snapshot, candidates: readonly Candidate[], ambiguous = new Set<string>(),
  restore?: Snapshot): Promise<Review> {
  if (restore) {
    await validateSnapshot(restore);
    if (restore.profileId !== base.profileId) throw new Error('This backup belongs to a different profile. Use Open Catalog JSON to switch profiles.');
    candidates = restore.records.map(entry => ({ ...entry, sources: entry.sources.map(({ attestation: _, ...source }) => source) }));
  }
  if (candidates.length > MAX_RECORDS) throw new Error('The import exceeds the catalog definition limit.');
  const active = new Map(base.records.map(entry => [identity(entry.content), entry]));
  const conflicts = combine([...base.conflicts, ...(restore?.conflicts ?? [])]);
  const buckets = new Map<string, Map<string, Candidate>>();
  for (let i = 0; i < candidates.length; i += 64) {
    await Promise.all(candidates.slice(i, i + 64).map(validateCandidate));
  }
  for (const entry of candidates) {
    const key = identity(entry.content);
    const byFingerprint = buckets.get(key) ?? new Map();
    const duplicate = byFingerprint.get(entry.fingerprint);
    byFingerprint.set(entry.fingerprint, duplicate ? { ...entry, sources: [...duplicate.sources, ...entry.sources] } : entry);
    buckets.set(key, byFingerprint);
  }
  for (const item of restore?.conflicts ?? []) if (!buckets.has(item.key)) buckets.set(item.key, new Map());
  const groups: Group[] = [];
  for (const [key, entries] of buckets) {
    const current = active.get(key);
    const list = [...entries.values()];
    const inherited = conflicts.get(key);
    const databaseScopeWithheld = [current, ...list].some(entry => entry?.content.table?.databaseWithheld);
    const variants = new Set([current?.fingerprint, ...list.map(entry => entry.fingerprint)].filter(Boolean));
    const opaqueCollision = ambiguous.has(key) || inherited?.ambiguous || databaseScopeWithheld && variants.size > 1;
    const status = opaqueCollision ? 'ambiguous' : inherited || list.length !== 1 ? 'conflict' : !current ? 'new'
      : current.fingerprint === list[0]!.fingerprint ? 'identical' : 'changed';
    groups.push({ key, current, candidates: list, status, inherited,
      name: (current?.content ?? list[0]?.content)?.name ?? (JSON.parse(key) as string[]).at(-1)! });
  }
  return { base, groups };
}

function approve(entry: Candidate): RecordEntry {
  return { content: entry.content, fingerprint: entry.fingerprint, sources: distinctSources(entry.sources.map(source => ({
    ...source, attestation: 'approved-export',
  }))) };
}
function distinctSources(sources: readonly Provenance[]) {
  return [...new Map(sources.map(source => [source.importId, source])).values()];
}
function advance(base: Snapshot, records: readonly RecordEntry[], conflicts: readonly Conflict[]) {
  return validateSnapshot({ ...base, records, conflicts, revision: base.revision + 1, updatedAt: new Date().toISOString() });
}

export function canSelectVersion(current: Content | undefined, candidate: Content) {
  // An explicit replacement may update existing data. It must not drop fields,
  // nodes or structural evidence solely because an export is partial.
  if (!current) return true;
  const retainsFields = (old: Content['fields'], next: Content['fields']) => {
    const byName = new Map(next.map(f => [f.name, f]));
    return old.every(f => {
      const field = byName.get(f.name);
      return !!field && (['datatype', 'size', 'precision', 'scale', 'nullable', 'key'] as const)
        .every(key => f[key] === null || field[key] !== null);
    });
  };
  if (!retainsFields(current.fields, candidate.fields) || candidate.nodes.length < current.nodes.length
    || candidate.edges.length < current.edges.length
    || current.kind === 'project' && candidate.members.length < current.members.length
    || current.coverage.structure === 'complete' && candidate.coverage.structure !== 'complete') return false;
  const byId = new Map(candidate.nodes.map(n => [n.id, n]));
  return current.nodes.every(node => {
    const next = byId.get(node.id);
    return !!next && next.kind === node.kind && retainsFields(node.fields, next.fields);
  });
}

export async function commitReview(base: Snapshot, review: Review, choices: ReadonlyMap<string, string>, approved: boolean) {
  if (!approved) throw new Error('Confirm approved origins, profile and local retention before registering metadata.');
  if (base !== review.base) throw new Error('The catalog changed during review. Review the selected files again.');
  const records = new Map(base.records.map(entry => [identity(entry.content), entry]));
  const conflicts = new Map(base.conflicts.map(entry => [entry.key, entry]));
  for (const group of review.groups) {
    const { current, key, status, candidates } = group;
    const choice = choices.get(key);
    if (choice === 'skip') continue;
    if ((status === 'new' || status === 'identical') && candidates[0]) {
      const entry = approve(candidates[0]);
      records.set(key, { ...entry, sources: distinctSources([...(current?.sources ?? []), ...entry.sources]) });
      continue;
    }
    if (choice === 'keep' && current && status !== 'ambiguous') {
      conflicts.delete(key);
      continue;
    }
    if (choice?.startsWith('use:')) {
      const candidate = candidates.find(entry => entry.fingerprint === choice.slice(4));
      if (!candidate || status === 'ambiguous' || !canSelectVersion(current?.content, candidate.content)) {
        throw new Error('The chosen version cannot safely replace this definition.');
      }
      records.set(key, approve(candidate));
      conflicts.delete(key);
      continue;
    }
    const alternatives = new Map<string, Provenance[]>();
    for (const entry of [...(group.inherited?.alternatives ?? []), ...candidates.map(approve)]) {
      if (entry.fingerprint === current?.fingerprint) continue;
      alternatives.set(entry.fingerprint, distinctSources([...(alternatives.get(entry.fingerprint) ?? []), ...entry.sources]));
    }
    conflicts.set(key, { key, ambiguous: status === 'ambiguous',
      alternatives: [...alternatives].map(([fingerprint, sources]) => ({ fingerprint, sources })) });
  }
  const nextRecords = [...records.values()];
  const nextConflicts = [...conflicts.values()];
  if (JSON.stringify([nextRecords, nextConflicts]) === JSON.stringify([base.records, base.conflicts])) return base;
  return advance(base, nextRecords, nextConflicts);
}

export function removeDefinition(base: Snapshot, key: string) {
  return advance(base, base.records.filter(entry => identity(entry.content) !== key), base.conflicts.filter(entry => entry.key !== key));
}

export function clearCatalog(base: Snapshot) {
  return advance(base, [], []);
}
