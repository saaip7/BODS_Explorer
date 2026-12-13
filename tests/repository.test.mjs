import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { parseWorkspace } from '../src/bods/parse.ts';
import { openMappingEditor } from '../src/bods/editor.ts';
import { extractCatalog } from '../src/catalog/extract.ts';
import { catalogView } from '../src/catalog/browse.ts';
import { fingerprint } from '../src/catalog/safety.ts';
import { readSnapshot, serializeSnapshot } from '../src/catalog/schema.ts';
import { clearCatalog, commitReview, newCatalog, prepareReview, removeDefinition } from '../src/catalog/store.ts';
import { checkWorkspace } from '../src/repository/checks.ts';
import { exportContext, previewContext, suggestedDependencies } from '../src/repository/context.ts';

const { window } = new JSDOM();
globalThis.DOMParser = window.DOMParser;
globalThis.XMLSerializer = window.XMLSerializer;
const original = await readFile(new URL('fixtures/reference-only.xml', import.meta.url), 'utf8');
const table = original.match(/<DITable\b[\s\S]*?<\/DITable>/)[0];
const working = original.replace(table, '');
const root = value => '<DataIntegratorExport>' + value + '</DataIntegratorExport>';
const bytes = text => new TextEncoder().encode(text);
const parse = text => parseWorkspace(bytes(text));
const provenance = () => ({ importId: randomUUID(), importedAt: '2026-12-13T00:00:00.000Z', sourceLabel: 'Approved synthetic export' });
const extract = xml => extractCatalog(bytes(xml), provenance());
const refs = '<DIDatabaseDatastore name="DS_EXAMPLE"/>' + table;
const key = (kind, ...parts) => JSON.stringify([kind, ...parts]);
const tableKey = key('table', 'DS_EXAMPLE', 'LAB', 'ITEMS');

async function register(base, xml) {
  const added = await extract(xml);
  return commitReview(base, await prepareReview(base, added.candidates, added.ambiguous), new Map(), true);
}

test('RR-01: v0.2.0 snapshot keeps its schema, revision, provenance and unresolved alternatives', async () => {
  const legacy = await readFile(new URL('fixtures/catalog-v1.json', import.meta.url), 'utf8');
  const active = await readSnapshot(legacy);
  assert.deepEqual(JSON.parse(await serializeSnapshot(active)), JSON.parse(legacy));
  assert.equal(active.schemaVersion, 1);
  assert.equal(active.revision, 2);
  assert.equal(active.conflicts.length, 1);
  assert.equal(active.records.find(entry => entry.content.kind === 'table').content.fields[0].name, 'ID');
  assert.equal(catalogView(active).resolve({ kind: 'table', datastore: 'DS_DEMO', owner: 'LAB', name: 'ITEMS', databaseWithheld: false }).status, 'conflict');
});

test('RR-01,04,06–11,18: scoped checks, schema provenance, complete versus partial evidence and edit separation', async () => {
  const workspace = parse(working);
  const initialBytes = Buffer.from(workspace.originalBytes);
  const initialDom = new XMLSerializer().serializeToString(workspace.document);
  const repo = await register(newCatalog('DEV'), root(refs + table.replace('owner="LAB"', 'owner="OTHER"').replace('SHORT_NAME', 'FOREIGN_ONLY')));
  const reopened = await readSnapshot(await serializeSnapshot(repo));
  const result = checkWorkspace(workspace, reopened);
  assert.ok(result.issues.some(i => i.title === 'Table · DS_EXAMPLE / LAB / ITEMS' && i.status === 'matched'));
  assert.ok(result.issues.some(i => i.title === 'Table · DS_EXAMPLE / LAB / LISTING' && i.status === 'not registered'));
  assert.ok(result.issues.some(i => i.title === 'ITEM.SHORT_NAME' && i.location.clause === 'ORDER BY' && i.status === 'matched'));
  assert.ok(result.issues.some(i => i.title === 'DF_CATALOG' && i.status === 'new'));
  assert.equal(result.overlays.size, 1);
  assert.equal([...result.overlays.values()][0].record, tableKey);
  const flow = workspace.model.definitions.find(d => d.kind === 'dataflow');
  const query = flow.nodes.find(n => n.query);
  const field = { flow: flow.id, query: query.id, index: 0 };
  const editor = await openMappingEditor(workspace);
  assert.match(editor.fieldIssue(field), /missing/i);
  assert.throws(() => editor.apply([{ ...field, replacement: 'ITEM.FULL_NAME' }]), /missing/i);
  const missing = parse(working.replaceAll('SHORT_NAME', 'FOREIGN_ONLY'));
  const partial = checkWorkspace(missing, reopened);
  assert.ok(partial.issues.some(i => i.title === 'ITEM.FOREIGN_ONLY' && i.status === 'unverified'));
  assert.ok(!partial.issues.some(i => i.title === 'ITEM.FOREIGN_ONLY' && i.status === 'matched'));
  const complete = structuredClone(reopened);
  const stored = complete.records.find(r => r.content.table?.owner === 'LAB');
  stored.content.coverage.fields = 'complete';
  stored.fingerprint = await fingerprint(stored.content);
  const completeRepo = await readSnapshot(await serializeSnapshot(complete));
  const absent = checkWorkspace(missing, completeRepo);
  assert.ok(absent.issues.some(i => i.title === 'ITEM.FOREIGN_ONLY' && i.status === 'invalid' && i.location.field === 0));
  const narrow = checkWorkspace(parse(working.replace('size="40" nullable="true"', 'size="10" nullable="false"')), repo);
  assert.ok(narrow.issues.some(i => i.status === 'invalid' && /length/.test(i.detail)));
  const predicate = working.replace(/<DIWhere>[\s\S]*?<\/DIWhere>/,
    '<DIWhere><DIExpression expr="ITEM.SHORT_NAME = ITEM.FULL_NAME"><LOGICAL_OP op="EQ"><COLUMN_REFERENCE qualifier1="ITEM" column="SHORT_NAME"/><COLUMN_REFERENCE qualifier1="ITEM" column="FULL_NAME"/></LOGICAL_OP></DIExpression></DIWhere>');
  assert.equal(checkWorkspace(parse(predicate), repo).issues.filter(i => i.location.clause === 'WHERE' && i.status === 'matched').length, 2);
  const explicit = checkWorkspace(parse(working.replace('<DIOutputView name="ITEM"/>',
    '<DIOutputView name="ITEM"><DIElement name="SHORT_NAME" datatype="INT"/></DIOutputView>')), repo);
  assert.equal(explicit.overlays.size, 0);
  assert.ok(explicit.issues.some(i => i.title === 'Local schema differs' && i.status === 'changed'));
  assert.equal(checkWorkspace(workspace, await removeDefinition(repo, tableKey)).overlays.size, 0);
  assert.equal(checkWorkspace(workspace, await clearCatalog(repo)).overlays.size, 0);
  assert.equal(new XMLSerializer().serializeToString(workspace.document), initialDom);
  assert.deepEqual(Buffer.from(workspace.originalBytes), initialBytes);
  assert.equal(flow.edges.length, 2);
  const editable = parse(original);
  const edit = (await openMappingEditor(editable)).apply([{ ...field, replacement: 'ITEM.FULL_NAME' }]);
  assert.ok(edit.workspace, 'A checked static edit supplies its own current source document.');
  assert.ok(checkWorkspace(edit.workspace, reopened).issues.some(i => i.title === 'ITEM.FULL_NAME' && i.location.field === 0));
  assert.ok(!checkWorkspace(edit.workspace, reopened).issues.some(i => i.title === 'ITEM.SHORT_NAME' && i.location.field === 0));
});

test('RR-03,05,08,09,13,17: typed calls, conflicts, approved updates and independent working definitions', async () => {
  const xml = root('<DIJob name="JB"><DISteps><DICallStep name="WF" calledObjectType="Workflow"/><DICallStep name="DF" calledObjectType="Dataflow"/></DISteps></DIJob>' +
    '<DIDataflow name="DF"/><DIProject name="PROJECT"><DIJobRef/></DIProject>');
  const workspace = parse(xml);
  const base = await register(newCatalog('DEV'), root('<DIWorkflow name="DF"/>'));
  assert.ok(checkWorkspace(workspace, base).issues.some(i => i.title === 'Call · DF' && i.status === 'not registered' && /resolves locally/.test(i.detail)));
  assert.ok(checkWorkspace(workspace, base).issues.some(i => i.title === 'Project job membership · Unavailable name' && i.status === 'unverified'));
  const updated = await register(base, root('<DIWorkflow name="WF"/><DIDataflow name="DF"/>'));
  const saved = await readSnapshot(await serializeSnapshot(updated));
  assert.equal(saved.revision, base.revision + 1);
  assert.ok(checkWorkspace(workspace, saved).issues.some(i => i.title === 'Call · WF' && i.status === 'matched'));
  assert.ok(checkWorkspace(workspace, saved).issues.some(i => i.title === 'DF' && i.status === 'matched'));
  const changed = parse(xml.replace('<DIDataflow name="DF"/>', '<DIDataflow name="DF"><DITransforms><DIQuery/></DITransforms></DIDataflow>'));
  assert.ok(checkWorkspace(changed, saved).issues.some(i => i.title === 'DF' && i.status === 'changed'));
  const duplicate = parse(xml.replace('<DIDataflow name="DF"/>', '<DIDataflow name="DF"/><DIDataflow name="DF"/>'));
  assert.ok(checkWorkspace(duplicate, saved).issues.some(i => i.title === 'Local call' && i.status === 'ambiguous'));
  const incoming = await extract(root('<DIWorkflow name="WF"><DISteps><DICallStep name="DF" calledObjectType="Dataflow"/></DISteps></DIWorkflow>'));
  const conflicts = await commitReview(saved, await prepareReview(saved, incoming.candidates), new Map(), true);
  assert.ok(checkWorkspace(workspace, conflicts).issues.some(i => i.title === 'Call · WF' && i.status === 'conflicting'));
  assert.equal(saved.conflicts.length, 0);
  assert.equal(base.records.length, 1);
  const alternate = await register(newCatalog('TEST'), root('<DIWorkflow name="WF"/>'));
  assert.ok(checkWorkspace(workspace, alternate).issues.some(i => i.title === 'Call · DF' && i.status === 'not registered'));
});

test('RR-14–16: selected, bounded context, cycles, safe JSON, tamper and stale rejection', async () => {
  const xml = root('<DIDatabaseDatastore name="DS_EXAMPLE" password="WITHHELD_PASSWORD_MARKER"/>' + table +
    '<DIWorkflow name="W1"><DISteps><DICallStep name="W2" calledObjectType="Workflow"/></DISteps></DIWorkflow>' +
    '<DIWorkflow name="W2"><DISteps><DICallStep name="W1" calledObjectType="Workflow"/><DICallStep name="ABSENT" calledObjectType="Dataflow"/></DISteps></DIWorkflow>' +
    '<DIScriptFunction name="F_SAFE"><DIScript>WITHHELD_SCRIPT_MARKER</DIScript></DIScriptFunction>');
  const snapshot = await register(newCatalog('DEV'), xml);
  const view = catalogView(snapshot);
  const selected = new Set([key('workflow', 'W1'), tableKey]);
  const extras = suggestedDependencies(view, selected);
  assert.deepEqual(extras.additions.sort(), [key('datastore', 'DS_EXAMPLE'), key('workflow', 'W2')].sort());
  const draft = previewContext(snapshot, selected, new Set([key('workflow', 'W2')]), view);
  const data = JSON.parse(draft.text);
  assert.equal(data.definitions.length, 3);
  assert.equal(data.definitions[1].fields[0].name, 'SHORT_NAME');
  assert.equal(data.definitions[1].sources[0].label, 'Approved synthetic export');
  assert.ok(data.unresolvedReferences.some(item => item.name === 'ABSENT'));
  assert.ok(data.unresolvedReferences.some(item => /omitted/.test(item.status)));
  assert.doesNotMatch(draft.text, /WITHHELD_PASSWORD_MARKER|WITHHELD_SCRIPT_MARKER|<DataIntegratorExport|F_SAFE|importId|profileId/);
  assert.equal(await exportContext(snapshot, draft, true), draft.text);
  await assert.rejects(exportContext(snapshot, draft, false), /authorization/i);
  await assert.rejects(exportContext(snapshot, { ...draft, text: '{}' }, true), /changed/i);
  await assert.rejects(exportContext(await clearCatalog(snapshot), draft, true), /revision changed/i);
  assert.throws(() => readSnapshot(draft.text), /context package/);
  assert.throws(() => previewContext(snapshot, selected, new Set([key('scriptFunction', 'F_SAFE')])), /suggested/);
  const some = await register(newCatalog('Limited'), root(Array.from({ length: 120 }, (_, i) =>
    `<DIWorkflow name="WF_${i}"><DISteps><DICallStep calledObjectType="Workflow" name="WF_${i + 1}"/></DISteps></DIWorkflow>`).join('')));
  const bounded = suggestedDependencies(catalogView(some), new Set([key('workflow', 'WF_0')]));
  assert.equal(bounded.additions.length, 99);
  assert.equal(bounded.limited, true);
});

test('vetted file-format references use exact identity and unknown native function bindings stay unverified', async () => {
  const repo = await register(newCatalog('DEV'), root('<DIFlatFileDatastore name="FORMAT"><DISchema><DIElement name="ID" datatype="INT"/></DISchema></DIFlatFileDatastore><DIScriptFunction name="FN_DEMO"/>'));
  const xml = root('<DIDataflow name="DF"><DITransforms><DIFileSource formatName="FORMAT"><DIOutputView name="SRC"/></DIFileSource><DIFileTarget formatName="format"><DIInputView name="SRC"/></DIFileTarget>' +
    '<DIQuery><DISchema name="Q"><DIElement name="ID"><DIAttributes><DIAttribute name="ui_mapping_text" value="FN_DEMO()"/></DIAttributes></DIElement></DISchema><DISelect><DIProjection><DIExpression expr="FN_DEMO()"><FUNCTION_CALL name="FN_DEMO" type="DI"/></DIExpression></DIProjection><DIFrom><DITableSpec name="SRC"/></DIFrom></DISelect></DIQuery></DITransforms></DIDataflow>');
  const result = checkWorkspace(parse(xml), repo);
  assert.ok(result.issues.some(i => i.title === 'File format · FORMAT' && i.status === 'matched'));
  assert.ok(result.issues.some(i => i.title === 'File format · format' && i.status === 'not registered'));
  assert.ok(result.issues.some(i => i.title === 'Function · FN_DEMO' && i.status === 'unverified' && i.record === key('scriptFunction','FN_DEMO')));
  assert.equal(result.overlays.size, 1);
});

test('RR-19: index, context and scoped validation across two working XML files', async t => {
  const mem = process.memoryUsage().heapUsed;
  let start = performance.now();
  const repo = await register(newCatalog('Performance'), root(refs + Array.from({ length: 1000 }, (_, i) =>
    table.replace('name="ITEMS"', `name="TABLE_${i}"`).replace('</DITable>', Array.from({ length: 30 }, (_, c) =>
      `<DIColumn name="F_${c}" datatype="INT"/>`).join('') + '</DITable>')).join('')));
  const imported = performance.now() - start;
  start = performance.now();
  const view = catalogView(repo);
  const index = performance.now() - start;
  start = performance.now();
  const results = view.hits.filter(hit => hit.search.includes('table_499') && hit.search.includes('f_15'));
  assert.equal(results.length, 1);
  const search = performance.now() - start;
  start = performance.now();
  const first = checkWorkspace(parse(working), repo);
  const second = checkWorkspace(parse(working.replace('tableName="ITEMS"', 'tableName="ABSENT"')), repo);
  const validation = performance.now() - start;
  assert.equal(first.overlays.size, 1);
  assert.equal(second.overlays.size, 0);
  start = performance.now();
  const draft = previewContext(repo, new Set([tableKey]), new Set([key('datastore', 'DS_EXAMPLE')]), view);
  const context = performance.now() - start;
  t.diagnostic(`1002 synthetic records, 2 working documents. Import ${Math.round(imported)} ms, index ${Math.round(index)} ms, search ${search.toFixed(1)} ms, validation ${Math.round(validation)} ms, context ${context.toFixed(1)} ms (${draft.bytes} bytes), sampled heap delta ${Math.round((process.memoryUsage().heapUsed - mem) / 1024 ** 2)} MiB.`);
});

test('local authorized primary compatibility checks retain graph and report protected coverage', {
  skip: !process.env.BODS_REFERENCE_DIR, timeout: 90_000,
}, async () => {
  const input = await readFile(join(process.env.BODS_REFERENCE_DIR, 'CHARACTERISTICS_ALL.xml'));
  const snapshot = await register(newCatalog('Authorized reference'), input.toString('utf8'));
  const workspace = parseWorkspace(input);
  const result = checkWorkspace(workspace, snapshot);
  assert.equal(workspace.model.inventory.nodeCount, 56);
  assert.equal(workspace.model.definitions.reduce((count, def) => count + def.edges.length, 0), 48);
  assert.ok(result.issues.some(issue => issue.status === 'unverified'));
  assert.ok(result.issues.some(issue => issue.status === 'not registered'));
});
