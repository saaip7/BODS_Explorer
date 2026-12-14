import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { parseWorkspace } from '../src/bods/parse.ts';
import { inspectWorking } from '../src/bods/inspection.ts';
import { exportIssue } from '../src/bods/exportPolicy.ts';
import { extractCatalog } from '../src/catalog/extract.ts';
import { annotationSize, layoutAnnotations, layoutDiagram, makeDiagram } from '../src/layout.ts';

globalThis.DOMParser = new JSDOM().window.DOMParser;
const fixture = await readFile(new URL('./fixtures/sql-case-viewer.xml', import.meta.url));
const view = inspectWorking(parseWorkspace(fixture));
const [mergeFlow, caseFlow] = view.model.definitions.filter(d => d.kind === 'dataflow');
const edited = xml => inspectWorking(parseWorkspace(Buffer.from(xml)));
const original = fixture.toString('utf8');
const shapes = flow => new Map(flow.nodes.map(node => [node.id, node.label]));

test('SQL output declarations bind five exact inputs to Merge and preserve qualified target metadata', () => {
  const [first, ...others] = mergeFlow.nodes;
  const [merge, query, target] = others.slice(4);
  assert.equal(first.label, 'SQL_ONE');
  for (const node of [first, ...others.slice(0, 4)]) {
    assert.ok(view.details.get(node.id).sql);
    assert.equal(node.query, undefined);
    assert.deepEqual(node.fields.map(field => field.name), ['ITEM_ID', 'FLAG']);
  }
  assert.deepEqual(merge.inputs.map(port => [port.label, port.sourceId, port.status]), [first, ...others.slice(0, 4)].map((node, i) => [
    ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE'][i], node.id, 'resolved',
  ]));
  assert.deepEqual(merge.fields, []);
  assert.deepEqual(mergeFlow.edges.map(edge => [edge.source, edge.target]), [
    ...[first, ...others.slice(0, 4)].map(node => [node.id, merge.id]), [merge.id, query.id], [query.id, target.id],
  ]);
  const metadata = view.model.definitionsById.get(target.metadata.targetId);
  assert.equal(metadata.owner, 'LAB_TRANSFORM');
  assert.deepEqual(metadata.fields.map(field => field.name), ['ITEM_ID', 'FLAG']);
});

test('SQL configurations retain exact text, XML line breaks, delimiters and database properties', () => {
  const { sql } = view.details.get(mergeFlow.nodes[0].id);
  assert.deepEqual(sql.configurations, [
    { databaseType: 'SQL Server', databaseVersion: '16.0', statement: { state: 'visible', text: "SELECT ITEM_ID, 'Y' AS FLAG\r\n  FROM LAB.ITEMS\n WHERE SCORE >= 5 AND SCORE < 9;  " } },
    { databaseType: 'PostgreSQL', databaseVersion: '15', statement: { state: 'visible', text: "SELECT ITEM_ID, 'N' AS FLAG\n  FROM LAB.ITEMS" } },
  ]);
  assert.deepEqual(Object.fromEntries(sql.properties.map(({ name, value }) => [name, value])), {
    Datastore: 'DS_SYNTHETIC', sql_transform_configuration_enabled: 'yes', array_fetch_size: '1000', cache: 'no',
  });
  const changed = edited(original.replace('name="SQL" typeId="24"', 'name="Other_Transform" typeId="24"'));
  assert.equal(changed.details.get(mergeFlow.nodes[0].id).sql, undefined);
});

test('annotation scope, multiline decoding, explicit positions and non-overlapping fallback layout', () => {
  const notes = view.annotations.get(mergeFlow.id);
  assert.equal(notes.length, 1);
  assert.deepEqual(notes[0].text, { state: 'visible', text: 'Review & confirm.\r\n  Keep all five inputs < 1 day old.' });
  assert.equal(mergeFlow.nodes.length, 8);
  const caseNotes = view.annotations.get(caseFlow.id);
  assert.equal(caseNotes.length, 3);
  const diagram = makeDiagram(caseFlow, view.model.definitionsById, view.details);
  const { positions } = layoutDiagram(diagram);
  const placed = layoutAnnotations(caseNotes, diagram, positions);
  assert.deepEqual(placed.get(caseNotes[2].id), { x: 24, y: -180 });
  const [first, second] = caseNotes.map(note => placed.get(note.id));
  assert.ok(second.x >= first.x + annotationSize.width);
  assert.ok(first.y >= Math.max(...[...positions.values()].map(point => point.y + 64)));
  assert.ok(!diagram.nodes.some(node => placed.has(node.id)));
});

test('Case uses switch declarations, labels exact branch connections and reports UI discrepancies', () => {
  const [sql, node] = caseFlow.nodes;
  const detail = view.details.get(node.id);
  assert.equal(sql.fields.length, 3);
  assert.deepEqual(detail.schemas, [{ label: 'CASE_DECLARATION', fields: [] }]);
  const branches = detail.caseDetail.branches;
  assert.deepEqual(branches.map(branch => [branch.label, branch.isDefault, branch.discrepancy]), [
    ['CREATE', false, true], ['EXTEND', false, false], ['DROPPED', true, false],
  ]);
  assert.deepEqual(branches[0].condition, { state: 'visible', text: 'COMPARE.SCORE < 5' });
  assert.equal(branches[0].tree.label, '<');
  assert.deepEqual(branches[0].tree.children.map(child => child.label), ['Column · COMPARE.SCORE', 'Constant · 5']);
  assert.equal(branches[2].condition.state, 'missing');
  assert.deepEqual(detail.caseDetail.properties.map(property => property.value), ['yes', 'no']);
  const diagram = makeDiagram(caseFlow, view.model.definitionsById, view.details);
  const names = shapes(caseFlow);
  assert.deepEqual(diagram.edges.map(edge => [names.get(edge.source), names.get(edge.target), edge.label]), [
    ['SQL_COMPARE', 'Case Operation', undefined], ['Case Operation', 'QR_CREATE', 'Case_CREATE'], ['QR_CREATE', 'T_CREATE', undefined],
    ['Case Operation', 'QR_EXTEND', 'Case_EXTEND'], ['QR_EXTEND', 'T_EXTEND', undefined],
    ['Case Operation', 'QR_DROPPED', 'Case_DROPPED'], ['QR_DROPPED', 'T_DROPPED', undefined],
  ]);
});

test('ambiguous ports, absent default flags and protected text fail closed', () => {
  const altered = edited(original.replace('outputView="Case_EXTEND" isDefault="false"', 'outputView="Case_CREATE"')
    .replace('SELECT ITEM_ID, FLAG, SCORE FROM LAB.ITEMS', "SELECT 'https://example.invalid/HIDDEN_SQL_MARKER'")
    .replace('Review the three distinct outputs.', 'password=HIDDEN_NOTE_MARKER'));
  const flow = altered.model.definitionsById.get(caseFlow.id);
  assert.equal(flow.nodes[2].inputs[0].status, 'ambiguous');
  assert.equal(flow.nodes[4].inputs[0].status, 'missing');
  assert.equal(altered.details.get(flow.nodes[1].id).caseDetail.branches[1].isDefault, null);
  assert.equal(altered.details.get(flow.nodes[0].id).sql.configurations[0].statement.state, 'protected');
  assert.equal(altered.annotations.get(flow.id)[0].text.state, 'protected');
  assert.ok(altered.model.diagnostics.some(item => item.code === 'PORT_AMBIGUOUS'));
});

test('trusted catalog and native export gates remain separate from the working SQL view', async () => {
  const workspace = parseWorkspace(fixture);
  assert.ok(exportIssue(workspace.document));
  const catalog = await extractCatalog(fixture, { importId: crypto.randomUUID(), sourceLabel: 'Synthetic', importedAt: '2026-12-14T00:00:00Z' });
  assert.doesNotMatch(JSON.stringify(catalog.candidates), /SELECT ITEM_ID|Keep all five inputs|Review the three distinct outputs/);
});

test('authorized local SQL and Case samples preserve exact text and all seven edges in each flow', { skip: !process.env.BODS_TRANSFORM_REFERENCE_DIR }, async () => {
  const inspect = async file => {
    const workspace = parseWorkspace(await readFile(join(process.env.BODS_TRANSFORM_REFERENCE_DIR, file)));
    const inspection = inspectWorking(workspace);
    return { workspace, inspection, flow: inspection.model.definitions.find(def => def.kind === 'dataflow') };
  };
  const merge = await inspect('DF_MDG_MATNONFG_INSCOPE.xml');
  const caseSample = await inspect('Download DF_MDG_MATNONFG_SCOPE_CASE_CANDIDATE.xml');
  for (const [entry, notes, expected] of [[merge, 1, [[0,5],[1,5],[2,5],[3,5],[4,5],[5,6],[6,7]]],
    [caseSample, 3, [[0,1],[1,2],[2,3],[1,4],[4,5],[1,6],[6,7]]]]) {
    const { workspace, inspection, flow } = entry;
    assert.equal(inspection.annotations.get(flow.id).length, notes);
    const indexes = new Map(flow.nodes.map((node, i) => [node.id, i]));
    assert.deepEqual(flow.edges.map(edge => [indexes.get(edge.source), indexes.get(edge.target)]), expected);
    const xmlSql = [...workspace.document.querySelectorAll('DITransformCall[name="SQL"]')];
    const nodes = flow.nodes.filter(node => inspection.details.get(node.id)?.sql);
    assert.equal(nodes.length, entry === merge ? 5 : 1);
    nodes.forEach((node, i) => {
      const statement = inspection.details.get(node.id).sql.configurations[0].statement;
      assert.ok(statement.state === 'visible' && statement.text === xmlSql[i].querySelector('sql_text').textContent, 'Exact original SQL text differs');
      assert.equal(node.fields.length, entry === merge ? 2 : 3);
      assert.ok(node.fields.every((field, column) => field.name === xmlSql[i].querySelectorAll('DISchema > DIElement')[column].getAttribute('name')));
      if (entry === merge) assert.ok(node.fields[0].name === 'MATNR' && node.fields[1].name === 'FLAG');
    });
  }
  const branchNode = caseSample.flow.nodes[1];
  const branches = caseSample.inspection.details.get(branchNode.id).caseDetail.branches;
  assert.ok(branches[0].condition.state === 'visible' && branches[1].condition.state === 'visible' && branches[2].isDefault === true);
  assert.ok(caseSample.flow.edges.filter(edge => edge.source === branchNode.id).every((edge, i) => edge.outputId === branchNode.outputs[i].id));
});
