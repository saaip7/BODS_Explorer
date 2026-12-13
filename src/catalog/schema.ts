import { clauseNames, nodeLabels } from '../bods/types.ts';
import { isKnownSetting, isTableSetting } from '../bods/xml.ts';
import { catalogIndexName, expressionColumns, fingerprint, MAX_DEPTH, MAX_JSON_BYTES, MAX_RECORDS, safeName, safeTag } from './safety.ts';
import { catalogKinds, coverageStates, identity } from './types.ts';
import type { Candidate, CatalogNode, CatalogStep, Content, Snapshot } from './types.ts';

type Check = (value: unknown) => boolean;
const match = (pattern: RegExp): Check => value => typeof value === 'string' && value.length <= 256 && pattern.test(value);
const oneOf = (...values: readonly string[]): Check => value => typeof value === 'string' && values.includes(value);
const bool: Check = value => typeof value === 'boolean';
const nullable = (check: Check): Check => value => value === null || check(value);
const optional = (check: Check): Check => value => value === undefined || check(value);
const array = (check: Check, max = MAX_RECORDS): Check => value => Array.isArray(value) && value.length <= max && value.every(check);
const plain = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
function shape(fields: Record<string, Check>): Check {
  return value => plain(value) && Object.keys(value).every(key => Object.hasOwn(fields, key))
    && Object.entries(fields).every(([key, check]) => check(Object.hasOwn(value, key) ? value[key] : undefined));
}
const date: Check = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const uuid = match(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
const hash = match(/^[a-f0-9]{64}$/);
const version = nullable(match(/^\d{1,4}(?:\.\d{1,4}){2,3}$/));
const sourceFields = { importId: uuid, sourceLabel: safeName, importedAt: date, productVersion: version, repositoryVersion: version };
const sources = (approved: boolean) => array(shape(approved
  ? { ...sourceFields, attestation: oneOf('approved-export') } : sourceFields), 1024);
const flags = match(/^(?:yes|no|true|false|0|1)$/i);
const dim = nullable(match(/^-?\d{1,20}$/));
const fields = array(shape({ name: safeName, datatype: nullable(safeName), size: dim, scale: dim, precision: dim,
  nullable: nullable(flags), key: nullable(value => value === 'Primary' || flags(value)), parameter: optional(nullable(safeName)) }));
const properties = (allowIndex: boolean) => array(value => plain(value) && Object.keys(value).length === 2
  && typeof value.name === 'string' && typeof value.value === 'string' &&
  (value.value.length <= 64 && (isKnownSetting(value.name, value.value) || isTableSetting(value.name, value.value))
    || allowIndex && value.value.length <= 512 && catalogIndexName.test(value.name) && value.value.split(', ').every(safeName)));
const coverage = oneOf(...coverageStates);
const qualified = { owner: nullable(safeName), datastore: nullable(safeName), databaseWithheld: bool };
const referenceNamed = shape({ kind: oneOf('job', 'workflow', 'dataflow', 'fileFormat', 'datastore'), name: nullable(safeName) });
const referenceTable = shape({ kind: oneOf('table'), name: nullable(safeName), ...qualified });
const reference: Check = value => referenceNamed(value) || referenceTable(value);
const id = match(/^(?:node|step|block)-[1-9]\d{0,6}(?:-(?:Input|Output|catch)-[1-9]\d{0,6})?$/);
const stepBase = { id, block: optional(id) };
const call = shape({ ...stepBase, kind: oneOf('call'), reference: nullable(value =>
  plain(value) && oneOf('workflow', 'dataflow')(value.kind) && referenceNamed(value)) });
const action = shape({ ...stepBase, kind: oneOf('unknown', 'script'), actions: optional(array(oneOf('Assignment', 'Function call'))) });
function checkSteps(value: unknown, depth = 0): boolean {
  return depth <= 14 && array(step => call(step) || action(step) || shape({ ...stepBase, kind: oneOf('try', 'catch'),
    tryId: optional(id), steps: children => checkSteps(children, depth + 1),
  })(step))(value);
}

const safeText = (text: Check): Check => value => shape({ state: oneOf('visible'), text })(value)
  || shape({ state: oneOf('missing', 'protected') })(value);
const mappingText = safeText(s => typeof s === 'string' && !!expressionColumns(s));
const clause = (name: string) => shape({
  state: oneOf('present', 'absent', 'unsupported'),
  entries: array(shape({
    text: name === 'FROM' ? safeText(safeName) : name === 'WHERE' ? safeText(s => typeof s === 'string' && !!expressionColumns(s, true))
      : name === 'GROUP BY' ? safeText(() => false) : mappingText,
    direction: optional(name === 'ORDER BY' ? match(/^(?:ASC|DESC)$/i) : () => false),
  })),
});
const query = shape({ paired: bool, clauses: shape(Object.fromEntries(clauseNames.map(name => [name, clause(name)]))),
  mappings: array(shape({ ui: mappingText, projection: optional(mappingText), inconsistent: bool })) });
const port = { id, label: safeName };
const node = shape({ id, kind: oneOf(...Object.keys(nodeLabels)), label: safeName, tag: safeTag,
  outputs: array(shape(port)), inputs: array(shape({ ...port, status: oneOf('resolved', 'missing', 'ambiguous'), sourceId: optional(id) })),
  fields, properties: properties(false), query: optional(query), reference: optional(reference) });
const edge = shape({ id, source: id, target: id, inputId: id, outputId: id });
const contentShape = shape({
  kind: oneOf(...catalogKinds), name: safeName, tag: safeTag, table: optional(shape(qualified)),
  fields, properties: properties(true), steps: checkSteps, nodes: array(node), edges: array(edge), members: array(reference),
  coverage: shape({ structure: coverage, fields: coverage, types: coverage, keys: coverage, nullability: coverage, expressions: coverage }),
});
const tags = new Map([
  ['project', ['DIProject']], ['job', ['DIJob']], ['workflow', ['DIWorkflow']], ['dataflow', ['DIDataflow']],
  ['table', ['DITable']], ['datastore', ['DIDatabaseDatastore']], ['fileFormat', ['DIFlatFileDatastore']],
  ['scriptFunction', ['DIScriptFunction']],
]);

function validQuery(item: CatalogNode): boolean {
  const q = item.query;
  if (!q) return item.kind !== 'query';
  if (item.kind !== 'query' || q.mappings.length !== item.fields.length
      || q.paired && (q.clauses.SELECT.state !== 'present' || q.clauses.SELECT.entries.length !== item.fields.length)) return false;
  const aliases = new Set(q.clauses.FROM.entries.flatMap(({ text }) => text.state === 'visible' ? [text.text] : []));
  const scoped = (value: string, predicate = false) => expressionColumns(value, predicate)?.every(s => aliases.has(s.split('.')[0]!));
  for (const [i, mapping] of q.mappings.entries()) {
    if (!!mapping.projection !== q.paired) return false;
    const projection = q.clauses.SELECT.entries[i]?.text;
    if (q.paired && JSON.stringify(mapping.projection) !== JSON.stringify(projection)) {
      // Canonical equality is independent of object key order.
      if (mapping.projection?.state !== projection?.state || mapping.projection?.state === 'visible'
        && (projection?.state !== 'visible' || mapping.projection.text !== projection.text)) return false;
    }
    for (const text of [mapping.ui, mapping.projection]) {
      if (text?.state === 'visible' && (!q.paired || mapping.inconsistent || !scoped(text.text))) return false;
    }
    if (mapping.ui.state === 'visible' && mapping.projection?.state === 'visible' && mapping.ui.text !== mapping.projection.text) return false;
  }
  return clauseNames.every(name => {
    const clause = q.clauses[name];
    return (clause.state !== 'absent' || !clause.entries.length) && clause.entries.every(({ text }) =>
      text.state !== 'visible' || name === 'FROM' || (name !== 'SELECT' || q.paired) && scoped(text.text, name === 'WHERE'));
  });
}

function validContent(value: unknown): value is Content {
  if (!contentShape(value)) return false;
  const c = value as Content;
  const fieldNames = new Set(c.fields.map(f => f.name));
  if (c.properties.some(property => catalogIndexName.test(property.name)
    && (c.kind !== 'table' || property.value.split(', ').some(name => !fieldNames.has(name))))) return false;
  if (c.kind !== 'unknown' && !tags.get(c.kind)?.includes(c.tag)) return false;
  if (c.kind === 'unknown' && (/Ref$/.test(c.tag) || [...tags.values()].some(known => known.includes(c.tag)))) return false;
  if ((c.kind === 'table') !== !!c.table || c.kind !== 'dataflow' && (c.nodes.length || c.edges.length)
    || c.kind !== 'job' && c.kind !== 'workflow' && c.steps.length
    || c.kind !== 'project' && c.members.length || c.members.some(ref => ref.kind !== 'job')) return false;
  const steps = new Set<string>();
  function control(block: readonly CatalogStep[]) {
    const tries = new Set<string>();
    for (const step of block) {
      if (!/^step-/.test(step.id) || steps.has(step.id) || step.block && !/^block-[1-9]\d*$/.test(step.block)) return false;
      steps.add(step.id);
      if (step.kind === 'try') tries.add(step.id);
      if (step.kind === 'catch' && (!step.tryId || !tries.has(step.tryId))) return false;
      if ((step.kind === 'try' || step.kind === 'catch') && !control(step.steps)) return false;
    }
    return true;
  }
  if (!control(c.steps)) return false;
  const inputs = new Map<string, { owner: string; port: CatalogNode['inputs'][number] }>();
  const outputs = new Map<string, { owner: string; port: CatalogNode['outputs'][number] }>();
  for (const [index, n] of c.nodes.entries()) {
    if (n.id !== `node-${index + 1}` || !validQuery(n)) return false;
    const ref = n.kind === 'source' || n.kind === 'databaseTarget' ? 'table'
      : n.kind === 'fileSource' || n.kind === 'fileTarget' ? 'fileFormat' : undefined;
    if (n.reference?.kind !== ref) return false;
    for (const [i, port] of n.outputs.entries()) {
      if (port.id !== `${n.id}-Output-${i + 1}`) return false;
      outputs.set(port.id, { owner: n.id, port });
    }
    for (const [i, port] of n.inputs.entries()) {
      if (port.id !== `${n.id}-Input-${i + 1}` || (port.status === 'resolved') !== !!port.sourceId) return false;
      inputs.set(port.id, { owner: n.id, port });
    }
  }
  const used = new Set<string>();
  for (const e of c.edges) {
    const input = inputs.get(e.inputId);
    const output = outputs.get(e.outputId);
    if (e.id !== e.inputId || used.has(e.id) || !input || !output || input.owner !== e.target || output.owner !== e.source
      || input.port.sourceId !== e.source || (input.port.label !== 'Withheld input' && output.port.label !== 'Withheld output'
        && input.port.label !== output.port.label)) return false;
    used.add(e.id);
  }
  return [...inputs].every(([key, { port }]) => (port.status === 'resolved') === used.has(key));
}

const candidateShape = (approved: boolean) => shape({ content: validContent, fingerprint: hash, sources: sources(approved) });
const candidate = candidateShape(false);
const record = candidateShape(true);
function identityKey(value: unknown) {
  if (typeof value !== 'string' || value.length > 700) return false;
  try {
    const parts: unknown = JSON.parse(value);
    if (!Array.isArray(parts) || JSON.stringify(parts) !== value || !oneOf(...catalogKinds)(parts[0])) return false;
    if (parts[0] === 'table') return parts.length === 4 && nullable(safeName)(parts[1]) && nullable(safeName)(parts[2]) && safeName(parts[3]);
    if (parts[0] === 'unknown') return parts.length === 3 && safeTag(parts[1]) && safeName(parts[2]);
    return parts.length === 2 && safeName(parts[1]);
  } catch { return false; }
}
const conflict = shape({ key: identityKey,
  ambiguous: bool, alternatives: array(shape({ fingerprint: hash, sources: sources(true) }), 1024) });
const envelope = shape({ schemaVersion: value => value === 1, profileId: uuid, profileLabel: safeName, updatedAt: date,
  revision: value => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER,
  records: array(record), conflicts: array(conflict) });

const invalid = () => new Error('Catalog data is invalid, corrupted, or exceeds the supported structure limits.');
function budget(value: unknown, depth = 0, count = { value: 0 }): void {
  if (depth > MAX_DEPTH || ++count.value > 5_000_000) throw invalid();
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (key === '__proto__' || key === 'prototype' || key === 'constructor') throw invalid();
      budget(child, depth + 1, count);
    }
  }
}
export async function validateCandidate(entry: Candidate) {
  budget(entry);
  if (!candidate(entry) || !entry.sources.length || await fingerprint(entry.content) !== entry.fingerprint) throw invalid();
}
export async function validateSnapshot(value: unknown): Promise<Snapshot> {
  budget(value);
  if (plain(value) && value.schemaVersion !== 1) throw new Error('This catalog schema version is unsupported.');
  if (!envelope(value)) throw invalid();
  const snapshot = value as Snapshot;
  const keys = new Map<string, string>();
  for (const entry of snapshot.records) {
    const key = identity(entry.content);
    if (keys.has(key) || !entry.sources.length) throw invalid();
    keys.set(key, entry.fingerprint);
  }
  // Batch digests to avoid unbounded concurrent work on large catalogs.
  for (let i = 0; i < snapshot.records.length; i += 64) {
    const checked = await Promise.all(snapshot.records.slice(i, i + 64).map(async entry => await fingerprint(entry.content) === entry.fingerprint));
    if (checked.includes(false)) throw invalid();
  }
  const conflicts = new Set<string>();
  for (const group of snapshot.conflicts) {
    const active = keys.get(group.key);
    if (conflicts.has(group.key) || !group.ambiguous && !group.alternatives.length) throw invalid();
    conflicts.add(group.key);
    const fingerprints = new Set([active]);
    for (const alternative of group.alternatives) {
      if (fingerprints.has(alternative.fingerprint) || !alternative.sources.length) throw invalid();
      fingerprints.add(alternative.fingerprint);
    }
  }
  return snapshot;
}
export function readSnapshot(json: string) {
  if (new TextEncoder().encode(json).length > MAX_JSON_BYTES) throw new Error('The JSON exceeds the catalog size limit.');
  let value: unknown;
  try { value = JSON.parse(json); }
  catch { throw new Error('The selected file does not contain valid catalog JSON.'); }
  if (plain(value) && value.packageKind === 'bods-reference-context') {
    throw new Error('This is a reference context package. Select an approved catalog snapshot.');
  }
  return validateSnapshot(value);
}
export async function serializeSnapshot(snapshot: Snapshot) {
  await validateSnapshot(snapshot);
  const json = JSON.stringify(snapshot);
  await readSnapshot(json);
  return json;
}
