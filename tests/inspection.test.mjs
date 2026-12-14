import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { parseWorkspace } from '../src/bods/parse.ts';
import { inspectWorking } from '../src/bods/inspection.ts';
import { makeDiagram } from '../src/layout.ts';
import { exportIssue } from '../src/bods/exportPolicy.ts';
import { extractCatalog } from '../src/catalog/extract.ts';

globalThis.DOMParser = new JSDOM().window.DOMParser;
const fixture = await readFile(new URL('./fixtures/extended-viewer.xml', import.meta.url));
const workspace = parseWorkspace(fixture);
const view = inspectWorking(workspace);
const lookup = label => [...view.details.values()].find(d => d.title === label);

test('original scripts retain line breaks and indentation, with structured fallback and function declarations', () => {
  assert.equal(lookup('Setup').script.source, '$count = 1;\n  $next = $count + 1;');
  const derived = lookup('Derived task').script;
  assert.equal(derived.source, null);
  assert.deepEqual(derived.statements.map(s => [s.kind, s.text.text, s.variables, s.functions]), [
    ['Assignment', '$count = $seed + 1', ['$count', '$seed'], []],
    ['Function call', 'calculate($count)', ['$count'], ['calculate']],
  ]);
  assert.equal(lookup('Workflow script').script.statements.length, 1);
  const fn = lookup('FN_EXTENDED').script;
  assert.equal(fn.source, 'return $arg;');
  assert.equal(fn.returnType, 'INT');
  assert.equal(fn.parameters[0].name, '$arg');
  assert.equal(fn.variables[0].datatype, 'VARCHAR');
  assert.doesNotMatch(JSON.stringify([...view.details.values()]), /WITHHELD_.*_MARKER/);
});

test('script source preserves comments, literals, SQL and incomplete expressions exactly as decoded from XML', () => {
  const xml = source => '<DataIntegratorExport><DIJob name="JOB"><DISteps><DIScript><DIUIOptions><DIAttribute name="ui_script_text" value="'
    + source + '"/></DIUIOptions></DIScript></DISteps></DIJob></DataIntegratorExport>';
  const detail = source => [...inspectWorking(parseWorkspace(new TextEncoder().encode(xml(source)))).details.values()][0].script;
  const lines = [
    '/* Review this script */',
    String.raw`$DETAIL = substr(replace_substr(error_message(), '\'', ' '), 1, 3900);`,
    String.raw`  $FINISH = to_char(sysdate(), 'YYYY-MM-DD HH24:MI:SS'); sql('DS_SYNTHETIC', 'UPDATE LAB.SCRIPT_REVIEW SET STATUS = \'DONE\'');`,
    "  print('unclosed);",
    '',
  ];
  assert.equal(detail(lines.join('&#xD;&#xA;')).source, lines.join('\r\n'));
  assert.equal(detail('').source, '');
});

test('structured statements retain redaction when the original script text is absent', () => {
  const xml = String.raw`<DataIntegratorExport>
    <DIDatabaseDatastore name="LAB"><DIAttributes><DIAttribute name="database" value="PROTECTED_SCOPE"/></DIAttributes></DIDatabaseDatastore>
    <DIJob name="JOB"><DISteps><DIScript>
      <DIAssignmentStep variable="$ERR"><DIExpression expr="replace_substr(error_message(), '\'', ' ')"/></DIAssignmentStep>
      <DIAssignmentStep variable="$END"><DIExpression expr="to_char(sysdate(), 'YYYY-MM-DD')"/></DIAssignmentStep>
      <DIFunctionCallStep><DIExpression expr="sql('PROTECTED_SCOPE', 'UPDATE DEMO.LOG SET STATUS = \'FAIL\'')"/></DIFunctionCallStep>
      <DIFunctionCallStep><DIExpression expr="raise_exception($ERR)"/></DIFunctionCallStep>
    </DIScript></DISteps></DIJob>
  </DataIntegratorExport>`;
  const inspect = source => [...inspectWorking(parseWorkspace(new TextEncoder().encode(source))).details.values()]
    .find(entry => entry.script).script;
  const script = inspect(xml);
  assert.equal(script.source, null);
  assert.deepEqual(script.statements.map(statement => statement.text.text), [
    '$ERR = replace_substr(error_message(), WITHHELD_LITERAL, WITHHELD_LITERAL)',
    '$END = to_char(sysdate(), WITHHELD_LITERAL)',
    'WITHHELD_SQL_CALL',
    'raise_exception($ERR)',
  ]);
  assert.doesNotMatch(JSON.stringify(script), /PROTECTED_SCOPE|DEMO\.LOG|UPDATE DEMO|YYYY-MM-DD/);
});

test('nested Try, Catch, Parallel and If preserve membership and avoid sequential branch chaining', () => {
  const job = view.model.definitions.find(d => d.kind === 'job');
  const graph = makeDiagram(job, view.model.definitionsById, view.details);
  const id = label => graph.nodes.find(node => node.label === label)?.id;
  assert.ok(id('Derived task') && id('Else task') && id('Recovery task') && id('DF_EXTENDED'));
  assert.deepEqual(graph.edges.filter(edge => edge.source === id('Parallel')).map(edge => [edge.target, edge.branch]),
    [[id('Derived task'), 'Member'], [id('If'), 'Member']]);
  assert.ok(!graph.edges.some(e => e.source === id('Derived task') && e.target === id('If')));
  assert.ok(graph.edges.some(e => e.source === id('Try') && e.target === id('Catch') && e.branch === 'Catch'));
  assert.ok(graph.edges.some(e => e.source === id('If') && e.target === id('DIThen') && e.branch === 'Member'));
  assert.deepEqual(lookup('If').conditions, [{ state: 'visible', text: '$count > 0' }]);
  assert.ok(graph.nodes.every(node => node.openId), 'Every displayed control node can open an inspection or definition.');
});

test('recognized transforms use explicit scoped ports and never invent Merge output columns or mappings', async () => {
  const flow = view.model.definitions.find(d => d.kind === 'dataflow');
  assert.deepEqual(flow.nodes.slice(3, 9).map(node => view.details.get(node.id).transform),
    ['Pivot','Case Operation','Map Operation','Table Comparison','Key Generation','Map CDC Operation']);
  const merge = flow.nodes[0];
  assert.deepEqual(merge.inputs.map(port => port.label), ['LEFT', 'RIGHT']);
  assert.equal(merge.inputs.every(port => port.status === 'resolved'), true);
  assert.equal(merge.query, undefined);
  assert.deepEqual(view.details.get(merge.id).schemas, [{ label: 'MERGED', fields: [] }]);
  const [, , , pivot, op, map] = flow.nodes;
  assert.ok(flow.edges.some(edge => edge.source === pivot.id && edge.target === op.id));
  assert.ok(flow.edges.some(edge => edge.source === op.id && edge.outputId === op.outputs[1].id && edge.target === map.id));
  assert.equal(lookup('Case Operation').schemas[1].fields[0].name, 'NAME');
  assert.deepEqual(lookup('Case Operation').conditions, [{ state: 'visible', text: 'PIVOTED.ID > 0' }]);
  assert.ok(lookup('Key Generation').properties.some(p => p.name === 'start_value'));
  assert.equal(lookup('DIUnknownTransform').properties[0].value, '7');
  const base = workspace.model.definitions.find(d => d.kind === 'dataflow');
  assert.ok(base.edges.length < flow.edges.length, 'Expanded resolution applies to working inspection only.');
  assert.ok(exportIssue(workspace.document), 'The extended input cannot bypass native XML export policy.');
  const catalog = await extractCatalog(fixture, { importId: crypto.randomUUID(), sourceLabel: 'Synthetic export', importedAt: '2026-12-14T00:00:00.000Z' });
  assert.doesNotMatch(JSON.stringify(catalog.candidates), /WITHHELD_.*_MARKER|SCRIPT_REVIEW|scriptSourceExecuted|\$count = 1/);
});

test('authorized primary extended viewer retains exact flow edges and actual Merge declarations', { skip: !process.env.BODS_REFERENCE_DIR }, async () => {
  const source = parseWorkspace(await readFile(join(process.env.BODS_REFERENCE_DIR, 'CHARACTERISTICS_ALL.xml')));
  const inspected = inspectWorking(source);
  const flows = source.model.definitions.filter(entry => entry.kind === 'dataflow');
  let edges = 0;
  for (const flow of flows) {
    const updated = inspected.model.definitionsById.get(flow.id);
    assert.ok(JSON.stringify(updated.edges) === JSON.stringify(flow.edges));
    edges += updated.edges.length;
  }
  assert.equal(edges, 48);
  const merge = inspected.model.definitions.flatMap(def => def.nodes).find(node => node.kind === 'merge');
  assert.equal(merge.inputs.filter(port => port.status === 'resolved').length, 2);
  assert.equal(inspected.details.get(merge.id).schemas[0].fields.length, 0);
});
