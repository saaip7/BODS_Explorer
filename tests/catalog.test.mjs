import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import { performance } from 'node:perf_hooks';
import { JSDOM } from 'jsdom';
import { extractCatalog } from '../src/catalog/extract.ts';
import { catalogView } from '../src/catalog/browse.ts';
import { fingerprint, MAX_XML_BYTES } from '../src/catalog/safety.ts';
import { readSnapshot, serializeSnapshot, validateSnapshot } from '../src/catalog/schema.ts';
import { clearCatalog, commitReview, newCatalog, prepareReview, removeDefinition } from '../src/catalog/store.ts';
import { identity } from '../src/catalog/types.ts';
import { makeDiagram } from '../src/layout.ts';
import { parseWorkspace } from '../src/bods/parse.ts';

globalThis.DOMParser = new JSDOM().window.DOMParser;
const timestamp = '2026-12-13T00:00:00.000Z';
const encode = text => new TextEncoder().encode(text);
const root = body => '<DataIntegratorExport>' + body + '</DataIntegratorExport>';
const source = () => ({ importId: randomUUID(), importedAt: timestamp, sourceLabel: 'Approved source' });
const extract = body => extractCatalog(encode(root(body)), source());
const table = (owner = 'PUBLIC', datastore = 'DS_SAFE', columns = '<DIColumn name="ORDER_ID" datatype="INT" nullable="false"/>', database = '') =>
  `<DITable name="ORDERS" owner="${owner}" datastore="${datastore}" ${database}>${columns}</DITable>`;
const approved = async (base, result) => commitReview(base, await prepareReview(base, result.candidates, result.ambiguous), new Map(), true);
const flow = await readFile(new URL('./fixtures/reference-only.xml', import.meta.url), 'utf8');

test('catalog extracts approved structural content and reconstructs exact graph edges/mappings from JSON', async () => {
  const result = await extractCatalog(encode(flow), source());
  const base = newCatalog('Synthetic DEV');
  const review = await prepareReview(base, result.candidates);
  await assert.rejects(commitReview(base, review, new Map(), false), /Confirm/);
  const snapshot = await commitReview(base, review, new Map(), true);
  const json = await serializeSnapshot(snapshot);
  assert.doesNotMatch(json, /DataIntegratorExport|ui_mapping_text|DIExpression|SHORT_NAME <|<DITable/);
  const loaded = await readSnapshot(json);
  assert.deepEqual(loaded, JSON.parse(JSON.stringify(snapshot)));
  const view = catalogView(loaded);
  const definition = [...view.definitions.values()].find(d => d.kind === 'dataflow');
  assert.deepEqual(definition.edges.map(e => [e.source.split('/').at(-1), e.target.split('/').at(-1),
    e.outputId.split('/').at(-1), e.inputId.split('/').at(-1)]), [
    ['node-1', 'node-2', 'node-1-Output-1', 'node-2-Input-1'],
    ['node-2', 'node-3', 'node-2-Output-1', 'node-3-Input-1'],
  ]);
  assert.equal(makeDiagram(definition, view.definitions).nodes.length, 3);
  const query = definition.nodes.find(node => node.query).query;
  assert.deepEqual(query.mappings[0].projection, { state: 'visible', text: 'ITEM.SHORT_NAME' });
  assert.deepEqual(query.clauses.WHERE.entries[0].text, { state: 'protected' });
  const safeCondition = flow.replace("ITEM.SHORT_NAME &lt;&gt; '  '", 'ITEM.SHORT_NAME &lt;&gt; ITEM.FULL_NAME');
  const filtered = await approved(base, await extractCatalog(encode(safeCondition), source()));
  const condition = [...catalogView(filtered).definitions.values()].find(d => d.kind === 'dataflow')
    .nodes.find(n => n.query).query.clauses.WHERE.entries[0].text;
  assert.deepEqual(condition, { state: 'visible', text: 'ITEM.SHORT_NAME <> ITEM.FULL_NAME' });
  assert.equal(view.hits.find(hit => hit.label === 'DISPLAY_NAME').field, 0);
});

test('exact scoped cross-file reference resolution, removal, backup merge and profile isolation', async () => {
  const base = newCatalog('DEV');
  const calls = await extract('<DIProject name="DEMO"><DIJobRef name="JB"/></DIProject><DIJobRef name="JB"/><DIJob name="JB"><DISteps><DICallStep calledObjectType="Workflow" name="WF"/></DISteps></DIJob>');
  const targets = await extract('<DIWorkflow name="WF"><DISteps><DICallStep calledObjectType="Dataflow" name="DF"/></DISteps></DIWorkflow><DIDataflow name="DF"/><DIDatabaseDatastore name="DS_SAFE"/>' +
    table() + table('ARCHIVE') + table('PUBLIC', 'DS_2') + '<DIScriptFunction name="F"><DIVariables><DIElement name="P" datatype="INT"/></DIVariables></DIScriptFunction>');
  const first = await approved(base, calls);
  assert.equal(first.records.length, 2);
  assert.equal(catalogView(first).resolve({ kind: 'workflow', name: 'WF' }).status, 'missing');
  const second = await approved(first, targets);
  const view = catalogView(second);
  const definition = [...view.definitions.values()].find(def => def.kind === 'job');
  assert.equal(definition.steps[0].outcome.status, 'resolved');
  assert.equal(view.resolve({ kind: 'workflow', name: 'wf' }).status, 'missing');
  assert.equal(view.resolve({ kind: 'table', name: 'ORDERS', owner: null, datastore: 'DS_SAFE', databaseWithheld: false }).status, 'unknown');
  const tableRef = { kind: 'table', name: 'ORDERS', owner: 'PUBLIC', datastore: 'DS_SAFE', databaseWithheld: false };
  const target = view.resolve(tableRef);
  assert.equal(target.status, 'available');
  assert.equal(view.definitions.get(target.id).fields[0].nullable, 'false');
  assert.equal(view.definitions.get(JSON.stringify(['datastore', 'DS_SAFE'])).tableIds.length, 2);
  assert.equal(view.resolve({ ...tableRef, databaseWithheld: true }).status, 'unknown');
  const removed = await removeDefinition(second, target.id);
  assert.equal(catalogView(removed).resolve(tableRef).status, 'missing');
  const backup = await readSnapshot(await serializeSnapshot(second));
  const merge = await prepareReview(removed, [], new Set(), backup);
  assert.equal((await commitReview(removed, merge, new Map(), true)).records.length, second.records.length);
  await assert.rejects(prepareReview(newCatalog('TEST'), [], new Set(), backup), /different profile/);
  const cleared = await clearCatalog(second);
  assert.equal((await readSnapshot(await serializeSnapshot(cleared))).records.length, 0);
  assert.equal(backup.records.length, second.records.length);
});

test('duplicate, partial, changed, conflicting and ambiguous definitions require review', async () => {
  const a = await extract(table());
  const base = await approved(newCatalog('DEV'), a);
  const same = await approved(base, a);
  assert.equal(same, base);
  const extra = '<DIColumn name="ORDER_ID" datatype="BIGINT" nullable="false"/><DIColumn name="NAME" datatype="VARCHAR" size="20"/>';
  const newer = await extract(table('PUBLIC', 'DS_SAFE', extra));
  const review = await prepareReview(base, newer.candidates);
  const key = identity(newer.candidates[0].content);
  assert.equal(review.groups[0].status, 'changed');
  const defer = await commitReview(base, review, new Map(), true);
  assert.equal(defer.records[0].content.fields[0].datatype, 'INT');
  assert.equal(defer.conflicts.length, 1);
  const ref = { kind: 'table', name: 'ORDERS', owner: 'PUBLIC', datastore: 'DS_SAFE', databaseWithheld: false };
  assert.equal(catalogView(await readSnapshot(await serializeSnapshot(defer))).resolve(ref).status, 'conflict');
  const replace = await commitReview(base, review, new Map([[key, 'use:' + newer.candidates[0].fingerprint]]), true);
  assert.equal(replace.records[0].content.fields.length, 2);
  await assert.rejects(commitReview(replace, review, new Map(), true), /changed during review/);
  const partial = await prepareReview(replace, a.candidates);
  await assert.rejects(commitReview(replace, partial, new Map([[key, 'use:' + a.candidates[0].fingerprint]]), true), /cannot safely/);
  const batch = await approved(newCatalog('TEST'), { candidates: [...a.candidates, ...newer.candidates], ambiguous: new Set() });
  assert.equal(batch.records.length, 0);
  assert.equal(batch.conflicts[0].alternatives.length, 2);
  const dbs = await extract(table('PUBLIC', 'DS_SAFE', undefined, 'database="INTERNAL_A"') +
    table('PUBLIC', 'DS_SAFE', undefined, 'database="INTERNAL_B"'));
  const ambiguous = await approved(newCatalog('TEST'), dbs);
  assert.equal(catalogView(ambiguous).resolve(ref).status, 'ambiguous');
  assert.doesNotMatch(await serializeSnapshot(ambiguous), /INTERNAL_A|INTERNAL_B/);
});

test('rejects unsafe input, spoofed schema, stale edges and tampered hashes', async () => {
  for (const xml of ['<!DOCTYPE DataIntegratorExport><DataIntegratorExport/>', '<DataIntegratorExport>', '<other/>']) {
    await assert.rejects(extractCatalog(encode(xml), source()));
  }
  await assert.rejects(extractCatalog(new Uint8Array(MAX_XML_BYTES + 1), source()), /size limit/);
  const protectedXml = '<DIDatabaseDatastore name="DS_SAFE" password="PRIVATE_MARKER" server="INTERNAL_ENDPOINT"/>' +
    '<DIScriptFunction name="F"><DIScript>PRIVATE_MARKER;</DIScript></DIScriptFunction>' +
    '<DITable name="PRIVATE_MARKER" datastore="DS_SAFE" owner="PUBLIC" database="INTERNAL_DB"/>' +
    '<DIJob name="JOB"><DIVariables><DIElement name="SAFE_VAR" datatype="INT" value="BUSINESS_DATA"/></DIVariables></DIJob>';
  const snap = await approved(newCatalog('DEV'), await extract(protectedXml));
  assert.doesNotMatch(await serializeSnapshot(snap), /PRIVATE_MARKER|INTERNAL_ENDPOINT|INTERNAL_DB|BUSINESS_DATA|password|<DIScript/);
  const base = await approved(newCatalog('DEV'), await extractCatalog(encode(flow), source()));
  for (const value of [
    '{broken',
    JSON.stringify({ ...base, schemaVersion: 99 }),
    JSON.stringify({ ...base, rawXml: '<x/>' }),
    JSON.stringify(base).replace('"schemaVersion":1', '"__proto__":{"polluted":true},"schemaVersion":1'),
    JSON.stringify(base).replace('"revision":1', '"revision":-1'),
    JSON.stringify(base).replace('"datatype":"VARCHAR"', '"datatype":"TEXT"'),
    '['.repeat(54) + '0' + ']'.repeat(54),
  ]) await assert.rejects(async () => readSnapshot(value));
  const copy = structuredClone(base);
  const flowEntry = copy.records.find(e => e.content.kind === 'dataflow');
  flowEntry.content.edges[0].target = 'node-99';
  flowEntry.fingerprint = await fingerprint(flowEntry.content);
  await assert.rejects(validateSnapshot(copy));
  assert.equal({}.polluted, undefined);
});

test('large synthetic imports, save/reopen, indexed search and graph timings', { timeout: 90_000 }, async t => {
  const raw = ['<DIDatabaseDatastore name="LARGE_SAFE"/>'];
  const columns = Array.from({ length: 42 }, (_, i) => `<DIColumn name="FIELD_${i}" datatype="VARCHAR" size="32" nullable="true"/>`).join('');
  for (let i = 0; i < 730; i++) raw.push(`<DITable name="TABLE_${i}" datastore="LARGE_SAFE" owner="PUBLIC">${columns}</DITable>`);
  const sample = flow.match(/<DIDataflow\b[\s\S]*?<\/DIDataflow>/)[0];
  for (let i = 0; i < 231; i++) raw.push(sample.replace('DF_CATALOG', 'DF_LARGE_' + i));
  const bytes = encode(root(raw.join('') + '<!--' + '.'.repeat(10 * 1024 * 1024) + '-->'));
  const start = performance.now();
  const memory = process.memoryUsage().heapUsed;
  const extraction = await extractCatalog(bytes, source());
  const extracted = performance.now();
  const snapshot = await approved(newCatalog('Load Test'), extraction);
  const imported = performance.now();
  const json = await serializeSnapshot(snapshot);
  const saved = performance.now();
  const reopened = await readSnapshot(json);
  const opened = performance.now();
  const view = catalogView(reopened);
  const indexed = performance.now();
  assert.equal(view.entries.size, 962);
  assert.equal(view.hits.filter(hit => hit.search.includes('field_41')).length, 730);
  const searched = performance.now();
  const diagram = makeDiagram([...view.definitions.values()].find(def => def.kind === 'dataflow'), view.definitions);
  assert.equal(diagram.edges.length, 2);
  const elapsed = value => Math.round(value);
  t.diagnostic(`Synthetic XML ${bytes.length} bytes, JSON ${Buffer.byteLength(json)} bytes. Extraction ${elapsed(extracted - start)} ms, review/commit ${elapsed(imported - extracted)} ms, JSON export ${elapsed(saved - imported)} ms, JSON reopen ${elapsed(opened - saved)} ms, index ${elapsed(indexed - opened)} ms, search ${elapsed(searched - indexed)} ms, diagram ${elapsed(performance.now() - searched)} ms. Heap delta ${elapsed((process.memoryUsage().heapUsed - memory) / 1024 ** 2)} MiB (Node/jsdom).`);
});

test('authorized catalog reference preserves all primary flow edges across JSON reopen', {
  skip: !process.env.BODS_REFERENCE_DIR, timeout: 90_000,
}, async () => {
  const input = await readFile(join(process.env.BODS_REFERENCE_DIR, 'CHARACTERISTICS_ALL.xml'));
  const parse = parseWorkspace(input).model;
  const snapshot = await approved(newCatalog('Authorized local reference'), await extractCatalog(input, source()));
  const reopened = catalogView(await readSnapshot(await serializeSnapshot(snapshot)));
  let edgeCount = 0;
  let nodeCount = 0;
  const roles = definition => definition.edges.map(edge => [edge.source, edge.target, edge.inputId, edge.outputId]
    .map(id => id.slice(definition.id.length + 1)));
  for (const original of parse.definitions.filter(def => def.kind === 'dataflow')) {
    const current = [...reopened.definitions.values()].find(def => def.kind === 'dataflow' && def.label === original.label);
    assert.ok(current, 'The reference flow survived projection and reopen.');
    const before = roles(original);
    const after = roles(current);
    assert.equal(JSON.stringify(after), JSON.stringify(before), 'Exact scoped edge identities match.');
    edgeCount += after.length;
    nodeCount += current.nodes.length;
  }
  assert.equal(nodeCount, 56);
  assert.equal(edgeCount, 48);
});
